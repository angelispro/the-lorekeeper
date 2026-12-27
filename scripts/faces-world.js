globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Faces, the world side: the hooks' bodies (speech, combat, the Met button),
// the mask and reveal acts, the Dramatis Personae pages and the token HUD.
// Every act is: record op, one save, then the pages.
(() => {
  const L = globalThis.Lorekeeper;

  /** The characters the table has assigned to its players (0.50.0): one of the party even before they have met anyone. */
  L.assignedCharacterNames = () => (game.users?.contents ?? []).filter((u) => !u.isGM && u.character?.name).map((u) => u.character.name);

  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const warn = (what, err) => console.warn(`${L.ID} | ${what}`, err);
  const facesOn = () => !!L.setting("facesOn");
  const activePlayers = () => game.users.filter((u) => !u.isGM && u.active);
  const actorOf = (subject) => game.actors?.get?.(String(subject?.key ?? "").split(".")[1]) ?? null;
  const flagOf = (actor, name) => foundry.utils.getProperty(actor, `flags.${L.ID}.${name}`);

  /** The player characters on a scene whose owner is at the table. */
  L.partyOnScene = (scene) => {
    const users = activePlayers();
    const names = [];
    for (const tk of scene?.tokens?.contents ?? []) {
      const a = tk.actor;
      if (a?.type !== "character") continue;
      const owned = users.some((u) => (a.ownership?.[u.id] ?? 0) >= 3 || (typeof a.testUserPermission === "function" && a.testUserPermission(u, "OWNER")));
      if (owned && !names.includes(a.name)) names.push(a.name);
    }
    return names;
  };

  const meetingNow = (how, scene, party) => {
    const stamp = L.stampDate();
    return { how, sceneId: scene?.id ?? null, scene: L.sceneLabel(scene), at: stamp.at, gameDate: stamp.gameDate, party };
  };

  /** Sync everything a face change can touch: its page, the overview pages, its entry. */
  const syncFace = async (record, key, dramatisOptions = {}) => {
    try {
      const journal = await L.ensureLoreJournal();
      await L.syncSubject(record, key);
      await L.syncOverview(journal, record);
    } catch (err) {
      warn("could not write The Lore", err);
    }
    try {
      await L.syncDramatis(record, key, dramatisOptions);
      await L.sortDramatis(record);
    } catch (err) {
      warn("could not write the Dramatis Personae", err);
    }
  };

  /**
   * Record a meeting unless the hour rule or an Extra says no. A new face is
   * masked when its token hides its name or the actor is flagged sensitive.
   * @returns {Promise<boolean>} whether a meeting was recorded
   */
  L.recordMeetingNow = (subject, meeting, { token = null } = {}) => L.serial(async () => {
    if (!facesOn() || !subject?.key) return false;
    // A persona is no one in the record until the GM makes them a character; the statblock's face is not who was met.
    if (L.isUnpromotedPersona?.(token)) return false;
    let record = L.getRecord();
    // A face the book writes for, or a chapter's cast, is a person whatever its stat block says (0.51.0).
    // Only a face not yet kept is looked up: a kept one keeps its kind, which the GM's login files (review: cost per meeting).
    const known = record.subjects[subject.key] ?? null;
    if (!known) {
      let inBook = false;
      try { inBook = !!L.bookWritesFor?.(subject.key, subject, (await L.readyProfileBook?.()) ?? L.currentProfileBook()); } catch (err) { warn("profile book", err); }
      subject = { ...subject, kind: L.faceKind(subject.kind, null, { inBook }) };
    }
    // A member the book prepared under a name becomes this actor's entry; its page follows once the meeting is kept.
    const adopted = L.adoptByName(record, subject);
    record = adopted.record;
    const existing = record.subjects[subject.key];
    if (!L.shouldRecord(existing, meeting.sceneId, meeting.at)) return false;
    const firstMeeting = !((existing?.met?.count ?? 0) > 0);
    record = L.maskForMeeting(record, subject, meeting, { token });
    record = L.recordMeeting(record, subject, meeting);
    record = L.addBefellEntry(record, subject, { text: L.meetingLine(meeting, t), at: meeting.at, gameDate: meeting.gameDate, by: game.user?.id ?? null, meeting: true });
    await L.saveRecord(record);
    if (adopted.from) await repointDramatis(adopted.from, subject.key);
    await syncFace(record, subject.key);
    // 0.134.0: met for the first time, the GM is told if a roll on them could spoil (never waited on: a meeting is not held up).
    if (firstMeeting) L.spoilerFirstMeetNow?.(subject.key).catch((err) => warn("spoiler note", err));
    if (firstMeeting) markFirstMeeting(record, subject, meeting, token);
    return true;
  });

  /**
   * The table sees someone met for the first time (0.157.0): a ring and a mark on their token, under the name the
   * party knows them by. Never for a token hidden from the players, never in a rehearsal; a crowd gets a few marks, a beat apart.
   */
  const meetBurst = [];
  const markFirstMeeting = (record, subject, meeting, token) => {
    if (L.rehearsing) return;
    const scene = token?.parent ?? game.scenes?.get?.(meeting.sceneId) ?? globalThis.canvas?.scene ?? null;
    const doc = token ?? scene?.tokens?.contents?.find?.((d) => d.actor && L.faceKeyOf(d.actor, d.actorId ?? d.actor.id) === subject.key) ?? null;
    if (!doc?.id || doc.hidden || !scene?.id) return;
    const now = Date.now(), wait = L.meetWait(meetBurst, now);
    if (wait === null) return;
    meetBurst.splice(0, meetBurst.length, ...meetBurst.filter((at) => now - at < L.MEET_MARKS.span), now);
    const text = record.subjects[subject.key]?.name || subject.name;
    globalThis.setTimeout?.(() => L.sendMoment({ kind: "met", tokenId: doc.id, sceneId: scene.id, text }), wait);
  };

  /**
   * A face the players know nothing of yet, met now, is masked when its token hides its name or its actor is flagged (the play
   * rule; 0.73.0: a face first met in the GM's notes too, the "secrets" fix). Never again on one the GM already masked.
   */
  L.maskForMeeting = (record, subject, meeting, { token = null } = {}) => {
    const existing = record.subjects[subject.key];
    if ((existing && L.isPlayerVisible(existing)) || existing?.mask?.masked) return record;
    const actor = actorOf(subject);
    const mode = token?.displayName ?? actor?.prototypeToken?.displayName ?? 50;
    if (!L.masksAsStranger({ flagged: flagOf(actor, "mask"), on: L.setting("maskStrangers"), displayName: mode, named: L.namedNpcForMask(actor, existing?.name ?? subject.name) })) return record;
    // Masked by itself, a face goes by a letter (0.101.0): short, and never "the stranger at ... (5)".
    return L.applyMask(record, subject, { alias: L.letterAlias(record, { t }), realImg: actor?.img ?? subject.img ?? null });
  };

  const resolveSpeaker = (speaker) => {
    const scene = speaker.scene ? game.scenes?.get?.(speaker.scene) : null;
    const token = speaker.token ? scene?.tokens?.get?.(speaker.token) ?? null : null;
    const actor = token?.actor ?? (speaker.actor ? game.actors?.get?.(speaker.actor) : null) ?? null;
    return { token, actor };
  };

  /** The one Gamemaster client that records: with a second GM window open, meetings and fights used to be kept twice (0.48.0). */
  const leadGM = () => !!game.user?.isGM && !(game.users?.activeGM && !game.users.activeGM.isSelf);

  /** A GM spoke as someone: the chat hook's body. */
  L.meetFromMessage = async (message) => {
    if (!leadGM() || !facesOn()) return false;
    const subject = L.readSpeech(message, {
      resolveSpeaker, activePlayers: activePlayers().length, isGM: (id) => !!game.users.get?.(id)?.isGM, speechOn: !!L.setting("speechCounts")
    });
    if (!subject) return false;
    const { token } = resolveSpeaker(message.speaker ?? {});
    const scene = (message.speaker?.scene && game.scenes?.get?.(message.speaker.scene)) || game.scenes?.current || globalThis.canvas?.scene || null;
    return L.recordMeetingNow(subject, meetingNow("spoke", scene, L.partyOnScene(scene)), { token });
  };

  /**
   * A fight with a player character in it: every NPC in it is met. Returns how
   * many were recorded. Foundry fires combatStart before the round becomes 1,
   * so that hook passes `starting`; a combatant created into a fight not yet
   * begun waits for the start.
   */
  L.meetFromCombat = async (combat, { starting = false } = {}) => {
    if (!leadGM() || !facesOn() || !L.setting("combatCounts") || !combat || (!combat.started && !starting)) return 0;
    const { faces, party } = L.combatFaces(combat);
    const scene = combat.scene ?? game.scenes?.current ?? null;
    let n = 0;
    for (const face of faces) {
      const token = [...(combat.combatants?.contents ?? combat.combatants ?? [])].find((c) => c.actor && L.faceKeyOf(c.actor, c.token?.actorId ?? c.actor.id) === face.key)?.token ?? null;
      if (await L.recordMeetingNow(face, { ...meetingNow("fought", scene, party), combatId: combat.id ?? null }, { token })) n += 1;
    }
    return n;
  };

  /** The Met button: a meeting now, on the current scene. */
  L.meetNow = async (subject) => {
    const scene = game.scenes?.current ?? globalThis.canvas?.scene ?? null;
    return L.recordMeetingNow(subject, meetingNow("marked", scene, L.partyOnScene(scene)));
  };

  /** Mask a face (or change its alias and whether the face shows), and remember on the actor that it is sensitive. */
  L.maskFace = (subject, { alias, showFace = false } = {}) => L.serial(async () => {
    const actor = actorOf(subject);
    const current = L.getRecord();
    const record = L.applyMask(current, subject, { alias: alias ?? L.letterAlias(current, { t }), showFace, realImg: actor?.img ?? subject.img ?? null });
    await L.saveRecord(record);
    try {
      await actor?.update?.({ [`flags.${L.ID}.mask`]: true });
    } catch (err) {
      warn("could not flag the actor", err);
    }
    await syncFace(record, subject.key);
  });

  /**
   * Mask from a button (0.101.0): asked what the players call them, with three suggestions (where they
   * were met, what they look like, a letter) and a box for a name of the GM's own. Cancelled, nothing is masked.
   */
  L.maskFaceAsked = async (subject) => {
    if (!game.user?.isGM || !subject?.key) return false;
    const record = L.getRecord(), e = record.subjects?.[subject.key];
    if (e?.mask?.masked) return L.maskFace(subject, { alias: e.mask.alias, showFace: !!e.mask.showFace });
    const actor = actorOf(subject);
    const table = (o) => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, game.i18n.localize(typeof v === "string" ? v : v?.label ?? k)]));
    const look = actor ? L.creatureLook(actor, { labels: { sizes: table(CONFIG.DND5E?.actorSizes), types: table(CONFIG.DND5E?.creatureTypes) }, t }) : "";
    const options = L.aliasSuggestions(record, { scene: L.aliasScene(e), look, t });
    const esc = L.escape;
    const content = `<p>${esc(t("LOREKEEPER.Alias.Ask"))}</p>${options.map((a, i) => `<label class="lk-alias-pick"><input type="radio" name="alias" value="${esc(a)}"${i === 0 ? " checked" : ""} /> ${esc(a)}</label>`).join("")}`
      + `<label class="lk-alias-own">${esc(t("LOREKEEPER.Alias.Own"))} <input type="text" name="own" maxlength="80" /></label>`;
    let alias = null;
    try {
      alias = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Alias.AskTitle", { name: subject.name ?? e?.name ?? "" }) }, content, rejectClose: false,
        ok: { label: t("LOREKEEPER.Alias.Mask"), icon: "fa-solid fa-mask", callback: (ev, button) => { const f = button.form; return String(f.elements.own?.value ?? "").trim() || f.querySelector('input[name="alias"]:checked')?.value || options[0]; } } });
    } catch (err) { warn("mask", err); }
    if (!alias) return false;
    await L.maskFace(subject, { alias });
    return true;
  };
  /**
   * Tidy old aliases (0.102.0): the long ones the Lorekeeper wrote before 0.101.0 listed, each ticked, with the letter it takes;
   * Switch renames those, their tokens and their lines, and writes The Lore again. Nothing picked, nothing changes.
   */
  L.tidyOldAliasesAsked = async () => {
    if (!game.user?.isGM) return 0;
    const swaps = L.oldAliases(L.getRecord(), { t });
    if (!swaps.length) { ui.notifications?.info?.(t("LOREKEEPER.OldAlias.None")); return 0; }
    const esc = L.escape;
    const content = `<p>${esc(t("LOREKEEPER.OldAlias.Lead"))}</p><div class="lk-old-aliases">${swaps.map((s, i) => `<label class="lk-old-alias"><input type="checkbox" name="swap" value="${i}" checked /><span><b>${esc(s.real || s.alias)}</b><small>${esc(t("LOREKEEPER.OldAlias.Row", { alias: s.alias, next: s.next }))}</small></span></label>`).join("")}</div>`;
    let picked = null;
    try {
      picked = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.OldAlias.Title") }, content, rejectClose: false,
        ok: { label: t("LOREKEEPER.OldAlias.Switch"), icon: "fa-solid fa-font", callback: (ev, button) => [...button.form.querySelectorAll('input[name="swap"]:checked')].map((el) => swaps[Number(el.value)]) } });
    } catch (err) { warn("old aliases", err); }
    if (!picked?.length) return 0;
    // The letters handed out again to the picked ones alone, so one left out leaves no gap.
    await L.serial(async () => { const record = L.getRecord(); await L.saveRecord(L.applyAliasSwaps(record, L.oldAliases(record, { t, only: picked.map((p) => p.key) }), { t })); });
    try { await L.rebuildLore(); } catch (err) { warn("could not rebuild The Lore", err); }
    ui.notifications?.info?.(t("LOREKEEPER.OldAlias.Done", { n: picked.length }));
    return picked.length;
  };
  /** Reveal a masked face to everyone at the table. */
  /**
   * Reveal from a button (0.65.0, the audit: one click told the table and could not be taken back, and it sat where Mask had
   * been): asked first, naming the line the table will read.
   */
  L.revealFaceAsked = async (subject) => {
    if (!game.user?.isGM || !subject?.key) return false;
    const e = L.getRecord().subjects?.[subject.key];
    if (!e?.mask?.masked || e.mask.revealed) return false;
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Faces.Reveal") }, rejectClose: false,
      content: `<p>${L.escape(t("LOREKEEPER.Reveal.Ask", { alias: e.mask.alias ?? e.name, name: e.mask.realName ?? "", line: L.revealLine(t, e.mask.alias ?? e.name, e.mask.realName ?? "") }))}</p>` });
    return ok ? L.revealFace(subject) : false;
  };
  /**
   * Unmask (0.67.0): asked
   * first, naming who the players will see; Yes takes the mask off quietly (nothing posted, no What befell line) and the
   * actor no longer masks at its next first meeting.
   */
  L.unmaskFaceAsked = async (subject) => {
    if (!game.user?.isGM || !subject?.key) return false;
    const e = L.getRecord().subjects?.[subject.key];
    if (!e?.mask?.masked) return false;
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Faces.Unmask") }, rejectClose: false,
      content: `<p>${L.escape(t("LOREKEEPER.Faces.UnmaskAsk", { alias: e.mask.alias || e.name, name: e.mask.realName || e.name }))}</p>` });
    if (!ok) return false;
    return L.serial(async () => {
      const before = L.getRecord(), record = L.applyUnmask(before, subject.key);
      if (record === before) return false;
      await L.saveRecord(record);
      try { await actorOf(subject)?.update?.({ [`flags.${L.ID}.mask`]: false }); } catch (err) { warn("could not unflag the actor", err); }
      await syncFace(record, subject.key);
      return true;
    });
  };
  L.revealFace = (subject) => L.serial(async () => {
    const stamp = L.stampDate();
    const { record, line } = L.applyReveal(L.getRecord(), subject, { at: stamp.at, gameDate: stamp.gameDate, by: game.user?.id ?? null }, t);
    if (!line) return false;
    await L.saveRecord(record);
    await syncFace(record, subject.key);
    const page = L.subjectPage(L.loreJournal(), subject.key);
    try {
      const used = L.openerHeard?.() ?? null;
      // 0.186.0: where the campaign's villain tells it (Vecna, in Eve of Ruin), the reveal is spoken in his words.
      const teller = L.tellerSet?.((k) => game.i18n.localize(k)) ?? null;
      const opener = teller
        ? L.opener("reveal", "reveal", subject.key, L.openerPool("reveal", (k) => game.i18n.localize(k), { set: teller }), { used })
        : L.opener("reveal", "reveal", subject.key, L.openerPool("reveal", (k) => game.i18n.localize(k), { set: L.openerSetNow?.() ?? "norse" }), { used });
      if (opener) used?.add(opener);
      const content = `<div class="lk-whisper">${opener ? `<p class="lk-opener">${L.escape(opener)}</p>` : ""}<p>${L.escape(line)}</p>${page ? `<p class="lk-link">@UUID[${page.uuid}]{${t("LOREKEEPER.Whisper.Page")}}</p>` : ""}</div>`;
      await ChatMessage.create({ content, speaker: L.speaker(), flags: { [L.ID]: { reveal: true } } });
    } catch (err) {
      warn("could not send the reveal", err);
    }
    if (!L.rehearsing) {
      // The table sees it (0.150.0): the mask falls from every token of this face on the scene, and the title lands.
      const scene = globalThis.canvas?.scene, name = record.subjects?.[subject.key]?.name ?? subject.name;
      // Never a hidden token's (0.175.0, audit): its fall would show players where it stands.
      for (const doc of scene?.tokens?.contents ?? []) if (!doc.hidden && L.sizeUpTokenMatches?.(doc, subject.key)) L.sendMoment?.({ kind: "mask", tokenId: doc.id, sceneId: scene.id, text: name });
      L.sendMoment?.({ kind: "banner", text: t("LOREKEEPER.Moment.Revealed", { name }) });
    }
    const users = activePlayers().map((u) => u.id);
    if (page && users.length && L.setting("popup")) L.showPage(page, null, users);
    return true;
  });

  L.setExtra = (subject, extra) => L.serial(async () => {
    const record = L.applyExtra(L.getRecord(), subject.key, extra);
    await L.saveRecord(record);
    await syncFace(record, subject.key);
  });

  L.setNote = (subject, note) => L.serial(async () => {
    const record = L.setGmNote(L.getRecord(), subject.key, note);
    await L.saveRecord(record);
    try {
      await L.syncDramatis(record, subject.key);
    } catch (err) {
      warn("could not write the Dramatis Personae", err);
    }
  });

  /** A prepared page moves with its entry when the party meets the actor. */
  /** A face's own lore page follows its key (data audit): merged, folded or first met, it is still read first. */
  const moveOwnLore = async (fromKey, toKey) => {
    const j = game.journal?.find?.((x) => x.getFlag?.(L.ID, "ownLore")) ?? null;
    const from = j ? L.ownLorePage?.(j, fromKey) : null;
    if (!from || L.ownLorePage?.(j, toKey)) return;
    try { await from.setFlag(L.ID, "writtenFor", toKey); } catch (err) { warn("move own lore", err); }
  };
  const repointDramatis = async (fromKey, toKey) => {
    if (fromKey === toKey) return;
    await moveOwnLore(fromKey, toKey);
    const journal = L.dramatisJournal();
    const page = L.subjectPage(journal, fromKey);
    if (!page) return;
    const target = L.subjectPage(journal, toKey);
    if (!target) return page.update({ [`flags.${L.ID}.${L.FLAGS.subjectKey}`]: toKey });
    // Both pages exist: the name page's filled sections and quote go onto the actor's page, which stays; the name page goes.
    // Sections read by run-in name, with no Profile-shape gate: a thin page (no Persona, no Motivations) still keeps what it has.
    const names = L.PROFILE_PARTS.flatMap((part) => part.sections);
    const sectionsOf = (html) => Object.fromEntries(L.blocks(html).map((b) => [names.find((n) => n.toLowerCase() === String(b.runIn ?? "").trim().toLowerCase()), String(b.text ?? "").trim()]).filter(([n, v]) => n && v));
    const blocks = L.blocks(page.text?.content ?? "");
    const sections = sectionsOf(page.text?.content ?? "");
    const targetSections = sectionsOf(target.text?.content ?? "");
    const fill = Object.fromEntries(Object.entries(sections).filter(([k]) => !targetSections[k]));
    const quote = L.quoteFromBlocks(blocks);
    const merged = L.mergeProfile(target.text?.content ?? "", { quote: quote && !L.quoteFromBlocks(L.blocks(target.text?.content ?? "")) ? quote : undefined, sections: fill });
    if (merged !== target.text?.content) await target.update({ "text.content": merged });
    await journal.deleteEmbeddedDocuments("JournalEntryPage", [page.id]);
  };

  /** The names of the source roots (folders and journals the GM listed), for chapterOf. */
  L.sourceRoots = () => (L.setting("sources") ?? []).map((s) => (s.type === "folder" ? game.folders?.get?.(s.id)?.name : s.type === "journal" ? game.journal?.get?.(s.id)?.name : game.packs?.get?.(s.id)?.title) ?? null).filter(Boolean);

  const CHAPTER_FOLDER = /^(Chapter|Arc|Act|Part|Book|Episode)\b/i;
  /** The pages the cast is read from: the lore sources, plus every journal folder named like a chapter. */
  const castPages = () => {
    const pages = [...L.sourcePages()];
    const seen = new Set(pages.map((p) => p.uuid));
    for (const folder of game.folders?.contents ?? []) {
      if (folder.type !== "JournalEntry" || !CHAPTER_FOLDER.test(folder.name ?? "")) continue;
      for (const j of folder.contents ?? game.journal.filter((x) => x.folder?.id === folder.id)) {
        for (const p of L.pagesFromJournal(j, folder.name)) if (!seen.has(p.uuid)) { seen.add(p.uuid); pages.push(p); }
      }
    }
    return pages;
  };

  /** Every Dramatis page in chapter order, and the Cast by chapter overview on top. */
  L.sortDramatis = async (record) => {
    const journal = await L.ensureDramatisJournal();
    const order = Object.entries(record.subjects).map(([key, e]) => ({ key, chapter: e.chapter ?? "", name: e.mask?.realName || e.name }))
      .sort((a, b) => L.chapterSort(a.chapter, b.chapter) || a.name.localeCompare(b.name));
    const updates = [];
    order.forEach((o, i) => { const page = L.subjectPage(journal, o.key); if (page && page.sort !== (i + 1) * 10) updates.push({ _id: page.id, sort: (i + 1) * 10 }); });
    if (updates.length) await journal.updateEmbeddedDocuments("JournalEntryPage", updates);
    const content = L.renderCastIndex(record, t, (key) => L.subjectPage(journal, key)?.uuid ?? null);
    const index = (journal.pages?.contents ?? []).find((p) => foundry.utils.getProperty(p, `flags.${L.ID}.castIndex`)) ?? null;
    if (!index) await journal.createEmbeddedDocuments("JournalEntryPage", [{ name: t("LOREKEEPER.Dramatis.Index"), type: "text", text: { content, format: 1 }, flags: { [L.ID]: { castIndex: true } }, sort: -1 }]);
    else if (index.text?.content !== content) await index.update({ "text.content": content });
  };

  /** The books of profiles the campaign packs bring (0.59.0: a pack another module adds brings its own). */
  Object.defineProperty(L, "PROFILE_BOOKS", { configurable: true, enumerable: true, get: () => Object.freeze((L.packs?.() ?? []).filter((p) => p.profiles).map((p) => p.id)) });
  /** A pack's title: the module's words for the three built in, a pack's own for another module's. */
  L.packTitle = (id, tr = t) => { const p = L.packById?.(id); return p?.titleKey ? tr(p.titleKey) : p?.title ?? String(id ?? ""); };

  const STYLE_PROMPT = { raiders: "LOREKEEPER.Style.Prompt.raiders", strahd: "LOREKEEPER.Style.Prompt.strahd", vecna: "LOREKEEPER.Style.Prompt.vecna" };
  /** The campaign as a writing prompt names it (1.74.2): a book by its title, a style as a kind of fantasy; "" for none. */
  L.promptCampaign = (tr = t) => { const p = L.packById?.(L.campaignNow?.()); return !p ? "" : p.style ? tr(STYLE_PROMPT[p.id]) : L.packTitle(p.id, tr); };

  /** Every campaign the world's sources name, in the books' order (0.58.0: to say why there is no book). */
  L.booksNamed = (roots) => L.packsNamed(roots);
  /** What a campaign pack brings, for Settings (0.59.0): its title and a word for each part (profiles counted once read). */
  L.packSummary = (id) => {
    const p = L.packById?.(id);
    if (!p) return null;
    const read = profileBooks.get(`ready:${id}`);
    const n = read && typeof read === "object" && !read.then ? Object.keys(read).length : 0;
    // A voice of the GM's own by its name (review: a raw key showed).
    const voice = !p.voice ? null : p.voice.startsWith("custom:") ? L.installedVoices?.()?.find((v) => v.id === p.voice.slice(7))?.name ?? p.voice.slice(7) : t(`LOREKEEPER.Voice.${p.voice}`);
    // 0.127.0 (review): profiles and factions in the companion module that is off are not listed as there; one tag says why.
    const off = !!L.examplesMissingFor?.(id) && !L.examplesOn();
    return { id, title: L.packTitle(id), tags: [off ? t("LOREKEEPER.Campaign.ExamplesOff") : null, p.profiles && !off ? (n ? t("LOREKEEPER.Campaign.Profiles", { n }) : t("LOREKEEPER.Campaign.ProfilesAny")) : null, p.factionsFrom && !(off && p.factionsFrom === "book") ? t("LOREKEEPER.Campaign.Factions") : null,
      voice ? t("LOREKEEPER.Campaign.Voice", { voice }) : null, p.personas ? t("LOREKEEPER.Campaign.Personas") : null].filter(Boolean) };
  };
  /** The campaign pack in use (0.59.0): the GM's choice in the setting, else the one the sources name; null for none. */
  /** The voice opening lines speak in (0.111.0, 24A): the GM's pick, else the campaign's. */
  L.openerSetNow = () => L.openerSetFor(L.setting("openerVoice") ?? "auto", L.packById(L.campaignNow?.()));
  L.campaignNow = () => L.activePackId({ setting: L.setting("campaign") ?? "auto", roots: L.sourceRoots?.() ?? [] });
  /** Which profile book the world's sources name: "strahd", "raiders", or null when neither or both (then ask). */
  L.bookFor = (roots) => { const found = L.booksNamed(roots); return found.length === 1 ? found[0] : null; };
  /**
   * Why Ties and factions has no book's factions (0.58.0): the sources name none of the campaigns, or
   * more than one; "" when they name one.
   */
  L.noBookLine = (roots, tr = t) => {
    const found = L.booksNamed(roots);
    if (found.length === 1) return "";
    if (!L.PROFILE_BOOKS.length) return tr("LOREKEEPER.Review.NoBookStyle");
    const title = (b) => L.packTitle(b, tr);
    if (!found.length) return tr("LOREKEEPER.Review.NoBookNone", { names: L.PROFILE_BOOKS.map(title).join(", ") });
    return tr("LOREKEEPER.Review.NoBookMany", { names: `${found.slice(0, -1).map(title).join(", ")} ${tr("LOREKEEPER.Review.And")} ${title(found.at(-1))}` });
  };

  /** The book of profiles, read once a session: name to profile, {} when the module ships none. */
  const profileBooks = new Map();
  L.loadProfileBook = async (book) => {
    if (!book) return {};
    if (!profileBooks.has(book)) {
      // A book the server says is not there stays not there for the session (0.45.0); a dropped connection is asked again.
      const read = (async () => {
        // A pack installed from a file carries its profiles inline (0.60.0).
        const inline = L.packById?.(book)?.profiles;
        if (inline && typeof inline === "object") return structuredClone(inline);
        // 1.74.2: a style has no book, so nothing is asked of the server.
        if (L.packById?.(book)?.style) throw Object.assign(new Error(`no profile book ${book}`), { missing: true });
        const url = L.packById?.(book)?.profiles ?? `modules/${L.ID}/data/${book}-profiles.json`;
        // A book's profiles live in the examples module (0.90.0): without it on, there is no book, and nothing is fetched.
        if (L.isExamplesFile(url) && !L.examplesOn()) throw Object.assign(new Error(`no profile book ${book}`), { missing: true });
        const res = await globalThis.fetch(url, { cache: "no-store" });
        if (!res?.ok) throw Object.assign(new Error(`no profile book ${book}`), { missing: true });
        return res.json();
      })();
      read.catch((err) => { if (!err?.missing) profileBooks.delete(book); });
      profileBooks.set(book, read);
    }
    return profileBooks.get(book);
  };
  /** A pack's book read again next time (review, 0.60.0): an installed pack replaced or removed. */
  L.forgetProfileBook = (id) => { profileBooks.delete(id); profileBooks.delete(`ready:${id}`); };
  /** The world's own book, already read, or {}: for the pure counters (the Faces tab, the owed count). */
  L.currentProfileBook = () => profileBooks.get(`ready:${L.campaignNow()}`) ?? {};
  /** Read the world's book now and keep it for currentProfileBook. */
  L.readyProfileBook = async () => {
    const book = L.campaignNow();
    if (!book) return {};
    try { const data = await L.loadProfileBook(book); profileBooks.set(`ready:${book}`, data); return data; } catch { return {}; }
  };

  /** Every face's actors in one pass: its own, and every one folded or linked into it. */
  L.actorsByFace = () => {
    const by = new Map();
    for (const a of game.actors?.contents ?? []) {
      for (const key of new Set([`Actor.${a.id}`, a.flags?.[L.ID]?.faceOf].filter(Boolean))) (by.get(key) ?? by.set(key, []).get(key)).push(a);
    }
    return by;
  };
  /** The actors tied to one face. */
  L.actorsOfFace = (key, index = L.actorsByFace()) => index.get(key) ?? [];

  /** Whether the book writes a profile for this face, by any of its names. */
  L.bookWritesFor = (key, entry, book = L.currentProfileBook(), index = L.actorsByFace()) => !!L.profileFor(book, L.allFaceNames(L.unmaskedEntry(entry), L.actorsOfFace(key, index)));

  /** The faces that owe a profile and have none complete (Fill in the gaps counts them, 0.95.0). */
  const owingProfiles = (record, book = L.currentProfileBook()) => {
    const index = L.actorsByFace();
    return Object.entries(record.subjects)
      .filter(([key, e]) => L.wantsProfile(key, e, { inBook: L.bookWritesFor(key, e, book, index) }) && !L.profileComplete(L.dramatisPage(key)?.text?.content ?? null));
  };
  L.profilesOwed = (record) => owingProfiles(record).length;
  /** Their names and chapters, for the file a GM hands their own AI (0.117.0): the real name of a masked face. */
  L.profilesOwedList = (record) => owingProfiles(record).map(([, e]) => ({ name: e.mask?.realName || e.name, chapter: e.chapter ?? "" })).filter((f) => f.name)
    .sort((a, b) => L.chapterSort(a.chapter, b.chapter) || a.name.localeCompare(b.name));

  /**
   * Fill from the book of profiles: every face matched by name or alias gets
   * the sections its page lacks and its quote when it has none. Nothing
   * written is touched.
   */
  /** The record saved as the backup (0.61.0): Restore a backup puts it back, and says which tool it undoes. */
  // The last five backups (0.61.0, after the review and the data audit: one slot let one Merge lose an Import's backup).
  // Each a file in the world's folder, never a world setting (every client loads those), with the actor links and Dramatis
  // pages its tool changed; their index in the world setting recordBackups. A rehearsal's stay in memory (L.rehearsalBackups).
  L.BACKUP_SLOTS = 5;
  L.backupDir = () => `worlds/${game.world?.id}/${L.ID}/backups`;
  const BFP = () => foundry.applications.apps.FilePicker.implementation;
  const ensureBackupDir = async () => {
    for (const dir of [`worlds/${game.world?.id}/${L.ID}`, L.backupDir()]) {
      try { await BFP().createDirectory("data", dir, {}); } catch (err) { if (!/exist/i.test(String(err?.message ?? err))) throw err; }
    }
  };
  /** Every actor's link to a face, by id. */
  const actorLinks = () => Object.fromEntries((game.actors?.contents ?? []).map((a) => [a.id, a.flags?.[L.ID]?.faceOf ?? null]));
  /** Every Dramatis page by its face: its words, place and flags, so one a tool removes can be made again. */
  /** Which face each page in Your lore is written for, by page id: a merge or fold moves a face's own page to the kept face. */
  const yourLoreFound = () => game.journal?.find?.((x) => x.getFlag?.(L.ID, "ownLore")) ?? null;
  const ownLoreLinks = () => Object.fromEntries((yourLoreFound()?.pages?.contents ?? []).map((p) => [p.id, p.getFlag?.(L.ID, "writtenFor") ?? null]));
  /** Every Dramatis page by its id (final review: by face, a page a merge re-keyed looked removed, and a restore copied it). */
  const dramatisById = () => { let j = null; try { j = L.dramatisJournal?.(); } catch { j = null; } return Object.fromEntries((j?.pages?.contents ?? []).map((p) => [p.id, { id: p.id, key: p.flags?.[L.ID]?.[L.FLAGS.subjectKey] ?? null, name: p.name, content: p.text?.content ?? "", sort: p.sort ?? 0, flags: structuredClone(p.flags?.[L.ID] ?? {}) }]).filter(([, p]) => p.key)); };
  L.rehearsalBackups = null;
  // One ring write at a time (final review): two tools finishing together read the same index and wrote one slot twice.
  let ringQueue = Promise.resolve();
  /**
   * `quiet`: the caller says what failed itself, for it stops (Restore, Import, Prune back up BEFORE they write, and write
   * nothing when the backup could not be kept); a tool backed up after its change only warns that it cannot be undone.
   */
  L.backupRecord = (tool, record = L.getRecord(), { at = new Date().toISOString(), links = {}, pages = [], edits = [], lore = {}, quiet = false } = {}) => {
    const entry = { at, tool, record, links, pages, edits, lore };
    L.lastBackup = { tool, at };
    if (Array.isArray(L.rehearsalBackups)) { L.rehearsalBackups.unshift(entry); return Promise.resolve(entry); }
    const run = ringQueue.then(async () => {
      try {
        const index = L.setting("recordBackups") ?? [];
        const slot = L.backupSlot(index, L.BACKUP_SLOTS);
        // 1.67.0: into the GM vault (a name no player can find); the old folder only where there is no vault.
        const vault = globalThis.KitVault?.usable?.() ? globalThis.KitVault : null;
        if (vault) await vault.write(`the-lorekeeper.backup-${slot}`, { v: 1, ...entry });
        else {
          await ensureBackupDir();
          const file = new File([JSON.stringify({ v: 1, ...entry })], `slot-${slot}.json`, { type: "application/json" });
          const res = await L.uploadAsIs(BFP(), "data", L.backupDir(), file, {}, { notify: false });
          if (!res?.path) throw new Error(res?.error ?? res?.message ?? "upload refused");
        }
        await game.settings.set(L.ID, "recordBackups", L.backupIndexAdd(index, { slot, at, tool, faces: Object.keys(record?.subjects ?? {}).length, ...(vault ? { vault: true } : {}) }, L.BACKUP_SLOTS));
        return entry;
      } catch (err) { warn("backup", err); if (!quiet) ui.notifications?.warn?.(t("LOREKEEPER.Restore.SaveFailed")); return null; }
    });
    ringQueue = run.then(() => {}, () => {});
    return run;
  };
  /**
   * The record as a tool found it (with every actor link and Dramatis page), kept as a backup only if the tool changed the
   * record: a tool that found nothing never takes a slot. Stamped when taken, as the question says "before it ran".
   */
  L.backupIfChanged = (tool, { edits = false } = {}) => {
    const before = L.getRecord(), was = JSON.stringify(before), at = new Date().toISOString();
    const linksBefore = actorLinks(), pagesBefore = dramatisById(), loreBefore = ownLoreLinks();
    return async () => {
      if (JSON.stringify(L.getRecord()) === was) return false;
      // The Your lore pages it moved too (live re-check: a restore brought a folded face back without its own page); the
      // Dramatis pages it removed, and those it re-keyed or (a merge or fold) rewrote, as they were (final review).
      const pages = L.pagesChanged(pagesBefore, dramatisById(), { edits });
      return !!(await L.backupRecord(tool, before, { at, links: L.linksChanged(linksBefore, actorLinks()), pages: pages.gone, edits: pages.changed, lore: L.linksChanged(loreBefore, ownLoreLinks()) }));
    };
  };
  /** The backups to pick from, newest first (one kept the old way included). */
  /** The slot the newest backup sits in (1.16.0), or null. */
  L.newestBackupSlot = () => { try { const list = [...(L.setting("recordBackups") ?? [])].sort((a, b) => String(b.at).localeCompare(String(a.at))); return list[0]?.slot ?? null; } catch { return null; } };
  L.backupList = () => L.backupEntries(L.setting("recordBackups") ?? [], L.setting("recordBackup"));
  const readBackup = async (entry) => {
    if (entry.legacy) return L.setting("recordBackup");
    try {
      if (entry.vault) return (await globalThis.KitVault?.read?.(`the-lorekeeper.backup-${entry.slot}`)) ?? null;
      const res = await globalThis.fetch(`${L.backupDir()}/slot-${entry.slot}.json`, { cache: "no-store" }); return res?.ok ? await res.json() : null;
    } catch (err) { warn("read backup", err); return null; }
  };
  // backup: false when run inside another tool (the fill offered after Read the chapters), so one restore undoes both.
  L.fillProfiles = ({ book } = {}) => L.serial(async () => {
    const data = await L.loadProfileBook(book);
    const names = L.PROFILE_PARTS.flatMap((p) => p.sections);
    const sectionsOf = (html) => Object.fromEntries(L.blocks(html ?? "").map((b) => [names.find((n) => n.toLowerCase() === String(b.runIn ?? "").trim().toLowerCase()), String(b.text ?? "").trim()]).filter(([n, v]) => n && v));
    let filled = 0, quotes = 0;
    const index = L.actorsByFace();
    for (const [key, e] of Object.entries(L.getRecord().subjects)) {
      if (e.extra) continue;
      // By any name the face goes by: a disguise, a short name, or the actor behind it (0.43.0).
      const p = L.profileFor(data, L.allFaceNames(e, L.actorsOfFace(key, index)))?.profile;
      if (!p) continue;
      const page = L.dramatisPage(key);
      const have = sectionsOf(page?.text?.content);
      // A section holding only an artwork credit counts as empty: the book's text replaces it.
      const fill = Object.fromEntries(Object.entries(p.sections ?? {}).filter(([k, v]) => (!have[k] || L.isCreditLine(have[k])) && String(v ?? "").trim()));
      const hasQuote = !!(e.quote || (page && L.quoteFromBlocks(L.blocks(page.text.content))));
      const args = { sections: fill };
      if (!hasQuote && p.quote) args.quote = p.quote;
      if (!Object.keys(fill).length && !args.quote) continue;
      try { await L.syncDramatis(L.getRecord(), key, args); } catch (err) { warn(`could not fill ${e.name}`, err); continue; }
      if (Object.keys(fill).length) filled += 1;
      if (args.quote) quotes += 1;
    }
    await L.sortDramatis(L.getRecord());
    L.refreshCard?.();
    return { filled, quotes, remaining: owingProfiles(L.getRecord(), data).length };
  });

  /** After a read: offer the fill when faces owe a profile and a book is known. */
  L.offerFill = async ({ owing, book }) => {
    if (!owing || !book || !L.packById?.(book)?.profiles) return false;
    // 0.127.0 (review): a book in the companion module that is off has nothing to fill from: the GM is told why, not offered a fill that fails.
    if (L.examplesMissingFor?.(book) && !L.examplesOn()) { ui.notifications?.warn?.(t("LOREKEEPER.Fill.ExamplesOff", { book: L.packTitle(book) })); return false; }
    const yes = await foundry.applications.api.DialogV2.confirm({
      window: { title: t("LOREKEEPER.Fill.Title") },
      content: `<p>${L.escape(t("LOREKEEPER.Fill.Offer", { owing, book: game.i18n.has?.(`LOREKEEPER.Fill.Book.${book}`) ? t(`LOREKEEPER.Fill.Book.${book}`) : L.packTitle(book) }))}</p>`,
      yes: { label: t("LOREKEEPER.Fill.Yes") }, no: { label: t("LOREKEEPER.Fill.No") }, rejectClose: false
    });
    if (!yes) return false;
    // One restore undoes Read the chapters and this fill, if that read just took a backup; else the fill keeps its own (review).
    const fresh = L.lastBackup?.tool === "LOREKEEPER.Faces.ReadBooks" && Date.now() - Date.parse(L.lastBackup.at) < 10 * 60 * 1000;
    // 0.127.0 (review): a fill that fails says so; it went nowhere before (Foundry's click handler drops the rejection).
    let r;
    try { r = await L.fillProfiles(fresh ? { book, backup: false } : { book }); }
    catch (err) { warn("fill", err); ui.notifications?.warn?.(t("LOREKEEPER.Fill.Failed")); return false; }
    ui.notifications?.info?.(t("LOREKEEPER.Fill.Done", { filled: r.filled, quotes: r.quotes, remaining: r.remaining }));
    return true;
  };

  /** Read the chapters: the books' cast into the Dramatis Personae, nothing to the players. */
  /** Everyone the books, the actors and the book of profiles name, as Read the chapters reads them; nothing saved. */
  const gatherCast = async () => {
    const actors = game.actors?.contents ?? [];
    const actorNames = new Set(actors.filter((a) => L.isNpcActor(a)).map((a) => L.normName(a.name)));
    const pages = castPages();
    const fromPages = L.resolveCast(L.castFromPages(pages, { roots: L.sourceRoots(), actorNames }), actors);
    // The named actors the books did not list, after the books' own cast so a page's chapter and sections win.
    const seenKeys = new Set(fromPages.map((m) => m.subject.key));
    const fromActors = L.castFromActors(actors, pages, { roots: L.sourceRoots() }).filter((m) => !seenKeys.has(m.subject.key));
    for (const m of fromActors) seenKeys.add(m.subject.key);
    // Names the books set in bold, last: a list's line or a profile's sections win over a bare mention.
    const fromBold = L.castFromBoldNames(pages, actors, { roots: L.sourceRoots() }).filter((m) => !seenKeys.has(m.subject.key));
    for (const m of fromBold) seenKeys.add(m.subject.key);
    // The book of profiles' own cast, last: every character it writes whose actor is here, under the book's chapter.
    const bookName = L.campaignNow();
    let book = {};
    try { book = bookName ? await L.loadProfileBook(bookName) : {}; } catch (err) { warn("could not read the book of profiles", err); }
    const known = new Set([...seenKeys, ...Object.keys(L.getRecord().subjects ?? {})]);
    const pageChapters = [...new Set(pages.map((pg) => L.chapterOf(pg, { roots: L.sourceRoots() })).filter(Boolean))];
    const chapters = [...new Set([...pageChapters, ...Object.values(L.getRecord().subjects ?? {}).map((e) => e.chapter)].filter(Boolean))];
    const fromBook = L.castFromBook(book, actors, { known, chapters }).filter((m) => !seenKeys.has(m.subject.key));
    return { cast: [...fromPages, ...fromActors, ...fromBold, ...fromBook], pageChapters, book, bookName };
  };
  /** How many faces Read the chapters would add (Catch up's preview, 0.95.0): named in the books, not yet in the record by key or name. */
  L.castPreviewNow = async () => {
    const { cast } = await gatherCast();
    const record = L.getRecord();
    const names = new Set(Object.values(record.subjects ?? {}).flatMap((e) => [e.name, e.mask?.realName]).filter(Boolean).map((n) => L.foldName(n)));
    return cast.filter((m) => !record.subjects?.[m.subject.key] && !names.has(L.foldName(m.name ?? m.subject?.name ?? ""))).map((m) => ({ key: m.subject.key, name: m.name ?? m.subject?.name ?? "" }));
  };
  L.prepareCast = ({ skip = null } = {}) => L.serial(async () => {
    const gathered = await gatherCast();
    const { pageChapters, book, bookName } = gathered;
    // Faces the GM left unticked in Catch up (1.19.0) are not added; one already in the record is never skipped.
    const known = L.getRecord().subjects ?? {};
    const cast = skip?.size ? gathered.cast.filter((m) => known[m.subject?.key] || !skip.has(m.subject?.key)) : gathered.cast;
    const prepared = L.prepareRecord(L.respellChapters(L.getRecord(), pageChapters), cast);
    const { added, adopted } = prepared;
    // A book page that is not a chapter gives none (0.63.0): its faces go to Elsewhere, as the Web already showed them.
    const tidy = L.tidyChapters(prepared.record, { book: pageChapters, keep: [L.currentChapter?.() ?? String(L.setting("currentChapter") ?? ""), ...L.chaptersKept()] });
    const record = tidy.record;
    await L.saveRecord(record);
    for (const [from, to] of adopted) await repointDramatis(from, to);
    // A folded name entry leaves a page under its old key in The Lore; the rebuild drops it.
    if (adopted.length) { try { await L.rebuildLore(); } catch (err) { warn("could not rebuild The Lore after a fold", err); } }
    for (const m of cast) {
      if (!record.subjects[m.subject.key]) continue;
      try {
        await L.syncDramatis(record, m.subject.key, L.dramatisPage(m.subject.key) ? {} : { sections: m.sections });
      } catch (err) {
        warn(`could not write the entry for ${m.name}`, err);
      }
    }
    await L.sortDramatis(record);
    return { added, total: cast.length, owing: owingProfiles(L.getRecord(), book).length, book: bookName };
  });

  /**
   * The GM opened the sheet of an NPC with no entry (1.14.0): an entry prepared under its name moves onto it, else a person the
   * campaign's book writes joins the cast as Read the chapters would add them, with the book's profile on their Dramatis page.
   * Nothing a player sees. Returns the key, or null when neither knows them.
   */
  L.castForSheetNow = (actor) => L.serial(async () => {
    if (!game.user?.isGM || !actor?.id || !L.isNpcActor(actor)) return null;
    const subject = L.subjectFromActor(actor);
    if (!subject?.key) return null;
    const record = L.getRecord();
    if (record.subjects?.[subject.key]) return subject.key;
    const tokenName = actor.prototypeToken?.name ?? "";
    const names = L.actorBookNames(actor.name, tokenName);
    let member = null;
    const bookName = L.campaignNow?.();
    if (bookName) {
      try {
        const book = await L.loadProfileBook(bookName);
        const chapters = [...new Set(Object.values(record.subjects ?? {}).map((e) => e.chapter).filter(Boolean))];
        member = L.sheetCastMember(book, { subject, tokenName, chapters });
      } catch (err) { warn("could not read the book of profiles", err); }
    }
    // Prepared under a name and no book profile: the name entry still moves onto the actor.
    if (!member) {
      const moved = L.adoptByName(record, { ...subject, names: [...new Set([...(subject.names ?? []), ...names])] });
      if (!moved.from) return null;
      member = { name: subject.name, chapter: "", sections: {}, quote: "", subject: { ...subject, names }, aliases: [] };
    }
    const { record: next, adopted } = L.prepareRecord(record, [member]);
    if (!next.subjects?.[subject.key]) return null;
    await L.saveRecord(next);
    for (const [from, to] of adopted) await repointDramatis(from, to);
    if (adopted.length) { try { await L.rebuildLore(); } catch (err) { warn("could not rebuild The Lore after a fold", err); } }
    try {
      const page = L.dramatisPage(subject.key);
      const have = page ? Object.keys(L.pageSections(subject.key)) : [];
      const sections = Object.fromEntries(Object.entries(member.sections ?? {}).filter(([k, v]) => !have.includes(k) && String(v ?? "").trim()));
      const args = { sections };
      if (member.quote && !L.getRecord().subjects[subject.key]?.quote) args.quote = member.quote;
      await L.syncDramatis(L.getRecord(), subject.key, args);
      await L.sortDramatis(L.getRecord());
    } catch (err) { warn(`could not write the entry for ${subject.name}`, err); }
    L.refreshCard?.();
    L.refreshCast?.();
    return subject.key;
  });

  // ---- What the players know, put right from the GM's dossier (0.65.0) ----
  const realNameOf = (key) => { const e = L.getRecord().subjects?.[key]; return e?.mask?.realName || e?.name || key; };
  const askToldOk = async (titleKey, contentHtml) => !!(await foundry.applications.api.DialogV2.confirm({ window: { title: t(titleKey) }, rejectClose: false, content: contentHtml }));
  /** One correction: in turn, saved only when it changed something, then the face's Lore page and its Dramatis line rewritten. */
  const toldChange = async (key, fn) => {
    const changed = await L.serial(async () => { const before = L.getRecord(); const next = fn(before); if (next === before) return false; await L.saveRecord(next); return true; });
    if (!changed) return false;
    const record = L.getRecord();
    try { await L.syncSubject(record, key); } catch (err) { warn("could not write The Lore", err); }
    try { if (L.dramatisPage?.(key)) await L.syncDramatis(record, key); } catch (err) { warn(`could not write the entry for ${key}`, err); }
    L.refreshCard?.();
    return true;
  };
  /** A tier taken back, asked first: the players' page and dossiers stop showing it; the whisper already read stays in chat. */
  L.takeBackTierNow = async (key, band) => {
    if (!game.user?.isGM || !L.getRecord().subjects?.[key]?.bands?.[band]) return false;
    if (!(await askToldOk("LOREKEEPER.Told.TakeBack", `<p>${L.escape(t("LOREKEEPER.Told.TakeBackAsk", { tier: t(`LOREKEEPER.Tier.${band}`), name: realNameOf(key) }))}</p>`))) return false;
    return toldChange(key, (r) => L.takeBackTier(r, key, band));
  };
  /** A kept read taken back, asked first (0.127.0, review); the players' word that no tales are told of them, at once. */
  L.takeBackReadNow = async (key, slot) => {
    const e = L.getRecord().subjects?.[key];
    if (!game.user?.isGM || !e) return false;
    if (slot !== "noLore") {
      const x = e.reads?.[slot];
      if (!x) return false;
      const what = slot === "last" ? t("LOREKEEPER.Told.Mood") : t(`LOREKEEPER.ReadBand.${slot}`);
      if (!(await askToldOk("LOREKEEPER.Told.TakeBack", `<p>${L.escape(t("LOREKEEPER.Told.TakeBackReadAsk", { who: x.byName || t("LOREKEEPER.ReadHalf.Someone"), name: realNameOf(key), what }))}</p>`))) return false;
    }
    return toldChange(key, (r) => L.takeBackRead(r, key, slot));
  };
  /** A tier's words changed (what the players read from now on). */
  L.editTierTextNow = async (key, band, lines) => (game.user?.isGM ? toldChange(key, (r) => L.editTierText(r, key, band, lines)) : false);
  /** A What befell line's words changed. */
  L.editBefellNow = async (key, index, text) => (game.user?.isGM ? toldChange(key, (r) => L.editBefellLine(r, key, index, text)) : false);
  /** A What befell line removed, asked first with its words. */
  L.removeBefellNow = async (key, index) => {
    const line = L.getRecord().subjects?.[key]?.befell?.[index];
    if (!game.user?.isGM || !line) return false;
    if (!(await askToldOk("LOREKEEPER.Told.Remove", `<p>${L.escape(t("LOREKEEPER.Told.RemoveAsk", { name: realNameOf(key) }))}</p><p class="lk-told-line">${L.escape(line.text)}</p>`))) return false;
    return toldChange(key, (r) => L.removeBefellLine(r, key, index));
  };
  /** A meeting forgotten, asked first: it leaves the Timeline, The Lore and the next Recap. */
  L.forgetMeetingNow = async (key, index) => {
    const m = L.getRecord().subjects?.[key]?.met?.meetings?.[index];
    if (!game.user?.isGM || !m) return false;
    const where = (typeof L.placeName === "function" ? L.placeName(m.scene ?? "") : "") || m.scene || "";
    if (!(await askToldOk("LOREKEEPER.Told.Forget", `<p>${L.escape(t("LOREKEEPER.Told.ForgetAsk", { name: realNameOf(key), where }))}</p>`))) return false;
    return toldChange(key, (r) => L.forgetMeeting(r, key, index));
  };

  /** Each moved face's own page says where it stands, and the Cast by chapter lists it: both rewritten (a face with no page gets none). */
  const rewriteChapterPages = async (keys) => {
    const record = L.getRecord();
    for (const key of keys) { try { if (L.dramatisPage(key)) await L.syncDramatis(record, key); } catch (err) { warn(`could not write the entry for ${key}`, err); } }
    try { await L.sortDramatis(record); } catch (err) { warn("could not sort the Dramatis Personae", err); }
  };
  /** The chapters the GM kept when the Faces tab asked (0.64.0): never asked about again, never tidied. */
  L.chaptersKept = () => { const v = L.setting("chaptersKept"); return Array.isArray(v) ? v.map(String) : []; };
  /**
   * "Not a chapter?" answered To Elsewhere (0.64.0): the chapter's faces moved to Elsewhere (never one the GM
   * put there by hand), their pages and the Cast by chapter rewritten; backed up (see the list below). The faces moved and their names.
   */
  L.chapterToElsewhereNow = async (chapter) => {
    if (!game.user?.isGM || !chapter) return { keys: [], names: [] };
    const keys = await L.serial(async () => {
      const before = L.getRecord();
      // Asked again here (review): a second GM's Keep, a chapter grown to three or now the current one, from a card still asking.
      if (!L.chaptersToAsk(before, { current: L.currentChapter?.() ?? String(L.setting("currentChapter") ?? ""), kept: L.chaptersKept() }).some((a) => a.chapter === chapter)) return [];
      const r = L.chapterToElsewhere(before, chapter);
      if (r.keys.length) await L.saveRecord(r.record);
      return r.keys;
    });
    if (keys.length) { await rewriteChapterPages(keys); L.refreshCard?.(); }
    const record = L.getRecord();
    return { keys, names: keys.filter((k) => !record.subjects[k]?.extra).map((k) => record.subjects[k]?.mask?.realName || record.subjects[k]?.name || k).sort() };
  };
  /**
   * Undo of To Elsewhere: the chapter back on those faces still in Elsewhere and not put somewhere by hand since. No backup of its
   * own (review: the move's holds the state before it; one under the same name read as the move and redid it, and filled the ring).
   */
  L.chapterBackNow = async (chapter, keys = []) => {
    if (!game.user?.isGM || !chapter) return false;
    const changed = await L.serial(async () => {
      const before = L.getRecord(), next = L.chapterBack(before, chapter, keys);
      if (next === before) return false;
      await L.saveRecord(next);
      return true;
    });
    if (changed) { await rewriteChapterPages(keys); L.refreshCard?.(); }
    return changed;
  };
  /** "Not a chapter?" answered Keep: remembered for the world, so it is never asked about or tidied again. */
  L.keepChapterNow = async (chapter) => {
    if (!game.user?.isGM || !chapter) return;
    // In the queue, so two Keeps in a row never lose one.
    await L.serial(async () => { const now = L.chaptersKept(); if (!now.includes(chapter)) await game.settings.set(L.ID, "chaptersKept", [...now, chapter]); });
    L.refreshCard?.();
  };

  /**
   * Once, at a GM's login (0.63.0): the chapters earlier reads gave from a book page that is not one (a book's title, "Order of
   * Major Events") cleared, by the rule Read the chapters now keeps; a backup first (see the list below). Not before the books
   * are found, so a world that adds its adventure later is tidied then.
   */
  L.tidyChaptersNow = async () => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf) || L.setting("chaptersTidied")) return [];
    const pageChapters = [...new Set(castPages().map((pg) => L.chapterOf(pg, { roots: L.sourceRoots() })).filter(Boolean))];
    if (!pageChapters.length) return [];
    const cleared = await L.serial(async () => {
      const tidy = L.tidyChapters(L.getRecord(), { book: pageChapters, keep: [L.currentChapter?.() ?? String(L.setting("currentChapter") ?? ""), ...L.chaptersKept()] });
      if (tidy.cleared.length) await L.saveRecord(tidy.record);
      return tidy.cleared;
    });
    await game.settings.set(L.ID, "chaptersTidied", true);
    if (cleared.length) {
      await rewriteChapterPages(cleared.map((c) => c.key));
      ui.notifications?.info?.(game.i18n.format("LOREKEEPER.Faces.TidiedChapters", { count: cleared.length, chapters: [...new Set(cleared.map((c) => c.chapter))].sort().join(", ") }));
      L.refreshCard?.();
    }
    return cleared;
  };

  // ---- where the story stands ----
  const folderPath = (actor) => { const f = actor?.folder; if (!f) return ""; return [...[...(f.ancestors ?? [])].reverse().map((a) => a.name), f.name].join(" / "); };
  /** Everyone the played chapters could have brought the party to, from the record and the actor folders. */
  L.storyCandidatesNow = ({ books = [null, null] } = {}) => {
    // For an actor the record lacks, the first chaptered book page that names it, by the books' own order.
    const pages = (castPages?.() ?? []).map((p) => ({ chapter: L.chapterOf(p, { roots: L.sourceRoots() }), text: L.stripTags(p.html ?? "").toLowerCase() })).filter((p) => p.chapter).sort((a, b) => L.chapterSort(a.chapter, b.chapter));
    const firstMention = (name) => { const n = L.normName(String(name).replace(/\s*[-,].*$/, "")); return n.length < 4 ? "" : (pages.find((p) => p.text.includes(n))?.chapter ?? ""); };
    const record = L.getRecord();
    const known = new Set(Object.keys(record.subjects ?? {}));
    return L.storyCandidates(record, (game.actors?.contents ?? []).filter((a) => L.isNpcActor(a)).map((actor) => { const path = folderPath(actor); return { actor, path, mentioned: !known.has(`Actor.${actor.id}`) && L.folderChapter(path) ? firstMention(actor.name) : "" }; }), { isCreature: (n) => L.sharedCreature(books[0], books[1], n) });
  };

  /**
   * Mark everyone from the played chapters met, but the faces the GM left out.
   * Quiet: no chat line and no What befell; the Dramatis pages are written.
   */
  L.applyStory = ({ chapters = [], skip = [], current = null } = {}) => L.serial(async () => {
    const out = new Set(skip);
    const picks = L.storyCandidatesNow().map((c) => ({ c, ch: L.storyChapterIn(c, chapters) })).filter(({ c, ch }) => ch && !c.met && !out.has(c.key)).map(({ c, ch }) => ({ subject: c.subject, chapter: ch }));
    const { record, marked } = L.markStoryMet(L.getRecord(), picks);
    if (marked.length) {
      await L.saveRecord(record);
      try { await L.rebuildLore(); } catch (err) { warn("could not rebuild The Lore", err); }
      for (const key of marked) { try { await L.syncDramatis(record, key); } catch (err) { warn(`could not write the entry for ${key}`, err); } }
      try { await L.sortDramatis(record); } catch (err) { warn("could not sort the Dramatis Personae", err); }
    }
    if (current !== null && current !== undefined) { if (L.setCurrentChapter) await L.setCurrentChapter(current); else await game.settings.set(L.ID, "currentChapter", String(current)); }
    await game.settings.set(L.ID, "storyAsked", true);
    try { await L.linkSameNamesNow(); } catch (err) { warn("link same names", err); }
    return { marked };
  });

  /** The two questions: which chapters are played, then who of them the party truly met. */
  L.storyDialog = async () => {
    if (!game.user?.isGM) return null;
    const DialogV2 = foundry.applications.api.DialogV2;
    let books = [null, null]; try { books = await Promise.all([L.loadMonsterBook("skald"), L.loadMonsterBook("vanrichten")]); } catch { books = [null, null]; }
    const cands = L.storyCandidatesNow({ books });
    const groups = L.storyGroups(cands);
    if (!groups.length) { ui.notifications?.info?.(t("LOREKEEPER.Story.NoChapters")); await game.settings.set(L.ID, "storyAsked", true); return null; }
    const cur = L.currentChapter?.() ?? "";
    const rows = groups.map((g) => `<li><label><input type="checkbox" name="ch" value="${L.escape(g.chapter)}" /> ${L.escape(g.chapter)} <span class="lk-muted">${L.escape(t("LOREKEEPER.Story.Count", { count: g.count, met: g.met }))}</span></label></li>`).join("");
    const opts = [`<option value="">${L.escape(t("LOREKEEPER.Story.KeepCurrent", { current: cur || t("LOREKEEPER.Story.NoCurrent") }))}</option>`, ...groups.map((g) => `<option value="${L.escape(g.chapter)}">${L.escape(g.chapter)}</option>`)].join("");
    const step1 = await DialogV2.prompt({ window: { title: t("LOREKEEPER.Story.Title") }, position: { width: 520 },
      content: `<p>${L.escape(t("LOREKEEPER.Story.Ask"))}</p><ul class="lk-story-list" style="max-height:22em;overflow:auto;list-style:none;padding:0">${rows}</ul><p><label>${L.escape(t("LOREKEEPER.Story.Current"))} <select name="current">${opts}</select></label></p>`,
      ok: { label: t("LOREKEEPER.Story.Next"), callback: (ev, b) => ({ chapters: [...b.form.querySelectorAll('input[name="ch"]:checked')].map((i) => i.value), current: b.form.elements.current.value }) }, rejectClose: false });
    if (!step1 || !step1.chapters.length) return null;
    const people = cands.filter((c) => L.storyChapterIn(c, step1.chapters) && !c.met);
    if (!people.length) { await L.applyStory({ chapters: step1.chapters, current: step1.current || null }); ui.notifications?.info?.(t("LOREKEEPER.Story.AllMet")); return { marked: [] }; }
    const list = step1.chapters.map((ch) => { const here = people.filter((c) => L.storyChapterIn(c, step1.chapters) === ch); return here.length ? `<h4>${L.escape(ch)}</h4>${here.map((c) => `<div><label><input type="checkbox" name="who" value="${L.escape(c.key)}"${c.monster || c.creature ? "" : " checked"} /> ${L.escape(c.name)}${c.monster || c.creature ? ` <span class="lk-muted">${L.escape(t(c.monster ? "LOREKEEPER.Story.Monster" : "LOREKEEPER.Story.Creature"))}</span>` : ""}</label></div>`).join("")}` : ""; }).join("");
    const keep = await DialogV2.prompt({ window: { title: t("LOREKEEPER.Story.Title") }, position: { width: 520 },
      content: `<p>${L.escape(t("LOREKEEPER.Story.Review"))}</p><div style="max-height:28em;overflow:auto">${list}</div>`,
      ok: { label: t("LOREKEEPER.Story.Mark"), callback: (ev, b) => [...b.form.querySelectorAll('input[name="who"]:checked')].map((i) => i.value) }, rejectClose: false });
    if (!keep) return null;
    const chosen = new Set(keep);
    const out = await L.applyStory({ chapters: step1.chapters, skip: people.filter((c) => !chosen.has(c.key)).map((c) => c.key), current: step1.current || null });
    ui.notifications?.info?.(t("LOREKEEPER.Story.Done", { count: out.marked.length }));
    return out;
  };

  /** Asked once, on a table that adds the Lorekeeper mid-campaign. */
  L.storyAskOnce = async () => {
    if (!game.user?.isGM || L.setting("storyAsked") || L.setting("setupPending") || !L.storyGroups(L.storyCandidatesNow()).length) return null;
    const choice = await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.Story.Title") }, content: `<p>${L.escape(t("LOREKEEPER.Story.FirstAsk"))}</p>`,
      buttons: [{ action: "tell", label: t("LOREKEEPER.Story.Tell"), icon: "fa-solid fa-book-open", default: true }, { action: "start", label: t("LOREKEEPER.Story.Starting") }, { action: "later", label: t("LOREKEEPER.Story.Later") }], rejectClose: false }).catch(() => "later");
    if (choice === "start") { await game.settings.set(L.ID, "storyAsked", true); return null; }
    if (choice === "tell") return L.storyDialog();
    return null;
  };

  /** The chat log read as meetings, nothing saved: each spoken line and surviving fight, as Read the chat log would record them. */
  const chatPlan = () => L.planBackfill(game.messages?.contents ?? [], game.combats?.contents ?? [], {
    actorById: (id) => game.actors?.get?.(id) ?? null, sceneName: (id) => L.sceneLabel(game.scenes?.get?.(id)), isGM: (id) => !!game.users?.get?.(id)?.isGM
  });
  /** Catch up's preview of the chat log (0.95.0): the faces it would record new meetings for, and how many. */
  L.chatPreviewNow = () => L.chatPreview(L.getRecord(), chatPlan());
  /** The chat lines Catch up passed over (1.19.0): as L.chatSkips reads the log now. */
  L.chatSkipsNow = () => L.chatSkips(game.messages?.contents ?? [], L.getRecord(), {
    actorById: (id) => game.actors?.get?.(id) ?? null, sceneName: (id) => L.sceneLabel(game.scenes?.get?.(id)), isGM: (id) => !!game.users?.get?.(id)?.isGM,
    // A module's or a user's name is no one the GM spoke as.
    notSpeech: (() => { const own = new Set([...(game.modules ?? [])].flatMap((m) => [m.title, m.id]).concat([...(game.users ?? [])].map((u) => u.name)).filter(Boolean).map((n) => L.foldName(n))); return (n) => own.has(L.foldName(n)); })()
  });
  /** Lines spoken as a name with no actor, kept for their matched faces (1.19.0, Catch up's ticks): meetings, as Read the chat log records them. */
  L.backfillAliases = (aliases = []) => L.serial(async () => {
    const keep = new Set(aliases);
    const plan = L.chatSkipsNow().plan.filter((p) => keep.has(p.alias)).map(({ subject, meeting }) => ({ subject, meeting }));
    if (!plan.length) return { meetings: 0, faces: 0 };
    const { record, meetings, faces } = L.applyBackfill(L.getRecord(), plan, t);
    await L.saveRecord(record);
    if (meetings) {
      await L.rebuildLore();
      for (const key of new Set(plan.map((p) => p.subject.key))) { if (!record.subjects[key]) continue; try { await L.syncDramatis(record, key); } catch (err) { warn(`could not write the entry for ${key}`, err); } }
      await L.sortDramatis(record);
    }
    return { meetings, faces };
  });
  /** Read the chat log: every GM line spoken as an NPC, and every surviving fight, as meetings; `only` keeps those faces' (Catch up's ticks). */
  L.backfillChat = ({ only = null } = {}) => L.serial(async () => {
    const keep = only ? new Set(only) : null;
    const plan = chatPlan().filter((p) => !keep || keep.has(p.subject.key));
    const { record, meetings, faces, adopted } = L.applyBackfill(L.getRecord(), plan, t);
    await L.saveRecord(record);
    for (const [from, to] of adopted ?? []) await repointDramatis(from, to);
    if (meetings) {
      await L.rebuildLore();
      for (const key of new Set(plan.map((p) => p.subject.key))) {
        if (!record.subjects[key]) continue;
        try { await L.syncDramatis(record, key); } catch (err) { warn(`could not write the entry for ${key}`, err); }
      }
      await L.sortDramatis(record);
    }
    return { meetings, faces, planned: plan.length };
  });

  /** The seven sections from the book, when a Profile page matches this face. */
  const sectionsFromBook = async (entry) => {
    const probe = { name: entry.mask?.realName || entry.name, names: [entry.mask?.realName || entry.name] };
    for (const page of L.matchPages(probe, L.sourcePages()).slice(0, 3)) {
      const found = L.profileFromBlocks(L.blocks(await L.pageHtml(page.uuid)));
      if (found) return found;
    }
    return null;
  };

  /** The face's Dramatis Personae page: created filled from the book or empty; later only the ledger and the given sections change. */
  // Not under L.serial: it runs inside other serial acts (meetings, Read the chapters), and a nested serial would wait on itself.
  L.syncDramatis = async (record, key, { sections = null, quote = null, clearQuote = false } = {}) => {
    const entry = record.subjects[key];
    if (!entry) return null;
    if (typeof quote === "string") {
      // The record may have moved since the caller read it; the quote goes onto the latest.
      record = L.setQuote(L.getRecord(), key, quote);
      await L.saveRecord(record);
      try { await L.syncSubject(record, key); } catch (err) { warn("could not write The Lore", err); }
    }
    const journal = await L.ensureDramatisJournal();
    const ledger = L.ledgerLine(entry, t);
    const existing = L.subjectPage(journal, key);
    const name = entry.mask?.realName || entry.name;
    if (existing) {
      const content = L.mergeProfile(existing.text?.content ?? "", { ledger, quote: typeof quote === "string" ? quote : undefined, sections: sections ?? {}, card: { name, img: entry.mask?.realImg || entry.img || null }, clearQuote });
      const update = {};
      if (content !== existing.text?.content) update["text.content"] = content;
      if (existing.name !== name) update.name = name;
      if (Object.keys(update).length) await existing.update(update);
      return existing;
    }
    const filled = sections ?? (await sectionsFromBook(entry)) ?? {};
    const [page] = await journal.createEmbeddedDocuments("JournalEntryPage", [{
      name, type: "text", text: { content: L.renderProfile({ ledger, quote: typeof quote === "string" ? quote : (entry.quote ?? ""), sections: filled, name, img: entry.mask?.realImg || entry.img || null }), format: 1 }, flags: { [L.ID]: { [L.FLAGS.subjectKey]: key } }
    }]);
    return page;
  };

  /** A pasted draft in the Profile shape goes into the face's entry, which then opens. */
  L.pasteProfile = (subject, text) => L.serial(async () => {
    const { sections, quote } = L.parseProfilePaste(text);
    const page = await L.syncDramatis(L.getRecord(), subject.key, { sections, quote: quote || undefined });
    L.openPage(page);
  });

  /** Fold one face into another, pages and The Lore following. */
  L.mergeFacesNow = async (fromKey, toKey) => {
    const merged = await L.serial(async () => {
      // The same record back means nothing to merge (review: getRecord gives a fresh copy each time, so compare with the one passed).
      const before = L.getRecord();
      const next = L.mergeFaces(before, fromKey, toKey);
      if (next === before) return false;

      await L.saveRecord(next);
      try { await repointDramatis(fromKey, toKey); } catch (err) { warn("merge pages", err); }
      try { await L.rebuildLore(); } catch (err) { warn("merge lore", err); }
      try { await L.syncDramatis(L.getRecord(), toKey); } catch (err) { warn("merge dramatis", err); }
      return true;
    });
    // The merged face's own actor, and any actor linked to it, now count as the kept face (live re-check: a fold did this and a
    // merge did not, so the merged actor's next meeting made a fresh duplicate). Outside the queue: an actor's update is its own write.
    if (merged) {
      const pointing = (game.actors?.contents ?? []).filter((a) => a.flags?.[L.ID]?.faceOf === fromKey);
      const own = fromKey.startsWith("Actor.") ? game.actors?.get?.(fromKey.slice(6)) : null;
      for (const actor of new Set([own, ...pointing].filter(Boolean))) { try { await actor.update({ [`flags.${L.ID}.faceOf`]: toKey }); } catch (err) { warn(`could not point ${actor.name} at its face`, err); } }
    }
    L.refreshCard?.();
    return merged;
  };

  /** Fold each group into its first face; every folded actor (and any actor that pointed at a folded face) now points at the kept one. */
  L.foldFacesNow = async (groups = []) => {
    if (!game.user?.isGM) return { folded: 0 };
    let folded = 0;
    for (const { keys = [], base = "" } of groups) {
      const [keep, ...rest] = keys;
      // A person's forms with no plain name among them ("Strahd The Mage", "Strahd The Soldier"): the kept face takes the person's name.
      const plain = keys.some((k) => { const e = L.getRecord().subjects?.[k]; return e && !L.baseName(e.mask?.realName || e.name).suffix; });
      for (const from of rest) {
        if (!L.getRecord().subjects?.[from] || !L.getRecord().subjects?.[keep]) continue;
        // The merge points the folded face's actors at the kept one.
        if (!(await L.mergeFacesNow(from, keep, { backup: false }))) continue;
        folded += 1;
      }
      if (!plain && base && L.getRecord().subjects?.[keep]) {
        await L.serial(async () => { await L.saveRecord(L.renameFace(L.getRecord(), keep, base)); });
        try { await L.syncDramatis(L.getRecord(), keep); await L.rebuildLore(); } catch (err) { warn("rename after fold", err); }
      }
    }
    try { await L.linkSameNamesNow(); } catch (err) { warn("link same names", err); }
    L.refreshCard?.();
    return { folded };
  };

  /** Point every actor named for a known person at that face, so meeting it never makes a second one. The active GM alone writes. */
  L.linkSameNamesNow = async () => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return 0;
    let books = [null, null]; try { books = await Promise.all([L.loadMonsterBook("skald"), L.loadMonsterBook("vanrichten")]); } catch { books = [null, null]; }
    const actors = (game.actors?.contents ?? []).filter((a) => L.isNpcActor(a));
    const links = L.sameNameLinks(L.readRecord(), actors, { isCreature: (n) => L.sharedCreature(books[0], books[1], n) });
    let n = 0;
    const byId = new Map(actors.map((a) => [a.id, a]));
    for (const [id, key] of links) { const a = byId.get(id); if (!a) continue; try { await a.update({ [`flags.${L.ID}.faceOf`]: key }); n += 1; } catch (err) { warn(`could not link ${a.name}`, err); } }
    return n;
  };

  /** The likely duplicates, sure ones ticked, for the GM to fold in one press. */
  L.foldDialog = async () => {
    if (!game.user?.isGM) return null;
    const tokenNameOf = (key) => (key.startsWith("Actor.") ? game.actors?.get?.(key.slice(6))?.prototypeToken?.name ?? "" : "");
    const groups = L.likelySameFaces(L.getRecord(), { tokenNameOf });
    if (!groups.length) { ui.notifications?.info?.(t("LOREKEEPER.Fold.None")); return null; }
    const rows = groups.map((g, i) => `<li><label><input type="checkbox" name="g" value="${i}"${g.sure ? " checked" : ""} /> <strong>${L.escape(g.names[0])}</strong> ${L.escape(t("LOREKEEPER.Fold.Takes", { list: g.names.slice(1).join("; ") }))}${g.sure ? "" : ` <span class="lk-muted">${L.escape(t("LOREKEEPER.Fold.Unsure"))}</span>`}</label></li>`).join("");
    // 0.130.0 (findability): titled as the tool that opens it.
    const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Fold.Merge") }, position: { width: 560 },
      content: `<p>${L.escape(t("LOREKEEPER.Fold.Hint"))}</p><ul style="max-height:28em;overflow:auto;list-style:none;padding:0">${rows}</ul><p class="hint">${L.escape(t("LOREKEEPER.Fold.WarnUndo"))}</p>`,
      ok: { label: t("LOREKEEPER.Fold.Go"), callback: (ev, b) => [...b.form.querySelectorAll('input[name="g"]:checked')].map((i) => Number(i.value)) }, rejectClose: false });
    if (!picked?.length) return null;
    const out = await L.foldFacesNow(picked.map((i) => groups[i]));
    ui.notifications?.info?.(t("LOREKEEPER.Fold.Done", { count: out.folded }));
    return out;
  };

  /** Put back the record pruning saved; the record it replaces becomes the backup, so the swap can be undone. */
  L.restoreBackupNow = async ({ confirm = true, index = null } = {}) => {
    if (!game.user?.isGM) return false;
    const list = L.backupList();
    if (!list.length) { ui.notifications?.info?.(t("LOREKEEPER.Restore.NoneAny")); return false; }
    // Which one: the last five, newest first, each with its tool, date and faces (0.61.0); or the one Backups' row named (0.95.0),
    // asked once more since everything after it goes too.
    let entry = list[0];
    if (index !== null && list[index]) {
      entry = list[index];
      if (confirm && !(await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Restore.TitleAny") }, rejectClose: false,
        content: `<p>${L.escape(L.backupLabel(entry, t))}</p><p class="hint">${L.escape(t("LOREKEEPER.Restore.Since"))}</p>` }))) return false;
    } else if (confirm) {
      const options = list.map((e, i) => `<label class="lk-check"><input type="radio" name="lk-backup" value="${i}"${i ? "" : " checked"} /> ${L.escape(L.backupLabel(e, t))}</label>`).join("");
      const choice = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Restore.TitleAny") }, rejectClose: false,
        content: `<p>${L.escape(t("LOREKEEPER.Restore.Pick"))}</p>${options}<p class="hint">${L.escape(t("LOREKEEPER.Restore.Since"))}</p>`,
        ok: { label: t("LOREKEEPER.Restore.Go"), callback: (ev, b) => Number(b.form.querySelector('input[name="lk-backup"]:checked')?.value ?? 0) } });
      if (choice === null || choice === undefined) return false;
      entry = list[choice] ?? list[0];
    }
    // Every backup from the newest down to the one picked (final review): each later tool's links, pages and lore are undone
    // too, newest first, so the picked one has the last word; the record is the picked one's.
    const picked = Math.max(0, list.indexOf(entry));
    const chain = [];
    for (const e of list.slice(0, picked + 1)) {
      const b = await readBackup(e);
      if (!b?.record?.subjects) { ui.notifications?.error?.(t("LOREKEEPER.Restore.ReadFailed")); return false; }
      chain.push(b);
    }
    const backup = chain.at(-1);
    const touched = { links: new Set(chain.flatMap((b) => Object.keys(b.links ?? {}))), lore: new Set(chain.flatMap((b) => Object.keys(b.lore ?? {}))), edits: new Set(chain.flatMap((b) => (b.edits ?? []).map((x) => x.id))) };
    // The record now becomes a backup too, with all this restore will move, so a second restore undoes it. Taken and saved in
    // one turn of the queue, and nothing saved when it could not be kept (final review: the record went with no way back).
    const saved = await L.serial(async () => {
      const linksNow = actorLinks(), loreNow = ownLoreLinks(), pagesNow = dramatisById();
      const kept = await L.backupRecord("LOREKEEPER.Restore.TitleAny", L.getRecord(), { quiet: true,
        links: Object.fromEntries([...touched.links].map((id) => [id, linksNow[id] ?? null])),
        lore: Object.fromEntries([...touched.lore].filter((id) => id in loreNow).map((id) => [id, loreNow[id]])),
        edits: [...touched.edits].filter((id) => pagesNow[id]).map((id) => ({ id, key: pagesNow[id].key, name: pagesNow[id].name, content: pagesNow[id].content })) });
      if (!kept) return false;
      await L.saveRecord(backup.record);
      return true;
    });
    if (!saved) { ui.notifications?.error?.(t("LOREKEEPER.Restore.SaveFailedStopped")); return false; }
    const own = yourLoreFound(), dj = L.dramatisJournal?.();
    for (const b of chain) {
      // The actor links the tool moved, as they were.
      for (const [id, faceOf] of Object.entries(b.links ?? {})) {
        const actor = game.actors?.get?.(id);
        if (!actor) continue;
        try { if (faceOf) await actor.update({ [`flags.${L.ID}.faceOf`]: faceOf }); else await actor.unsetFlag(L.ID, "faceOf"); } catch (err) { warn("restore a link", err); }
      }
      // The Your lore pages the tool moved, each written for its own face again.
      for (const [id, key] of Object.entries(b.lore ?? {})) {
        const page = (own?.pages?.contents ?? []).find((p) => p.id === id);
        if (!page) continue;
        try { if (key) await page.setFlag(L.ID, "writtenFor", key); else await page.unsetFlag(L.ID, "writtenFor"); } catch (err) { warn("restore a lore page", err); }
      }
      // The Dramatis pages it gave another face or (a merge or fold) rewrote, each its own face's again, in its own words.
      for (const x of b.edits ?? []) {
        const page = (dj?.pages?.contents ?? []).find((p) => p.id === x.id);
        if (!page || !backup.record.subjects?.[x.key]) continue;
        try { await page.update({ name: x.name, "text.content": x.content, [`flags.${L.ID}.${L.FLAGS.subjectKey}`]: x.key }); } catch (err) { warn("restore a page", err); }
      }
    }
    // The Dramatis pages the tools removed, made again (once, as the earliest backup had it) for the faces the record brings back.
    if (dj) {
      const have = new Set((dj.pages?.contents ?? []).map((p) => p.flags?.[L.ID]?.[L.FLAGS.subjectKey]));
      const make = new Map();
      for (const b of [...chain].reverse()) for (const p of b.pages ?? []) if (backup.record.subjects?.[p.key] && !have.has(p.key) && !make.has(p.key)) make.set(p.key, p);
      const docs = [...make.values()].map((p) => ({ name: p.name, type: "text", text: { content: p.content, format: 1 }, sort: p.sort, flags: { [L.ID]: { ...(p.flags ?? {}), [L.FLAGS.subjectKey]: p.key } } }));
      if (docs.length) { try { await dj.createEmbeddedDocuments("JournalEntryPage", docs); } catch (err) { warn("restore pages", err); } }
    }
    try { await L.rebuildLore(); } catch (err) { warn("restore lore", err); }
    L.refreshCard?.();
    ui.notifications?.info?.(t("LOREKEEPER.Restore.Done"));
    return true;
  };

  /** One actor kept a mystery, or no longer: its own flag, so every token of it follows. */
  L.toggleMysteryActor = async (given) => {
    let actor = given;
    if (!game.user?.isGM || !actor) return null;
    // An unlinked token's actor is the token's own copy: mark the world actor so every token of it follows.
    if (actor.isToken) actor = game.actors?.get?.(actor.token?.actorId ?? actor.id) ?? actor;
    const on = !actor.flags?.[L.ID]?.mystery;
    await actor.update({ [`flags.${L.ID}.mystery`]: on });
    ui.notifications?.info?.(t(on ? "LOREKEEPER.Mystery.Marked" : "LOREKEEPER.Mystery.Unmarked", { name: actor.name }));
    return on;
  };

  /** The written sections of a face's Dramatis page, by section name. */
  L.pageSections = (key) => {
    const page = L.dramatisPage?.(key);
    if (!page) return {};
    const names = L.PROFILE_PARTS.flatMap((p) => p.sections);
    return Object.fromEntries(L.blocks(page.text?.content ?? "").map((b) => [names.find((n) => n.toLowerCase() === String(b.runIn ?? "").trim().toLowerCase()), String(b.text ?? "").trim()]).filter(([n, v]) => n && v));
  };

  /**
   * The world's own NPC of that name, else the first compendium actor of that name; null when neither. Each looks by the exact
   * name, then by the same words in any order or singular ("dragon green adult", "Bandits"), then by a name holding every word
   * (0.119.0: "adult green dragon" was missed rehearsing the Raiders paste).
   */
  L.findStatBlock = async (name) => {
    const n = L.normName(name);
    if (!n) return null;
    const passes = L.statBlockPasses(name);
    const own = (game.actors?.contents ?? []).filter((a) => L.isNpcActor(a));
    const packs = (game.packs?.contents ?? []).filter((p) => (p.documentName ?? p.metadata?.type) === "Actor");
    const indexes = [];
    for (const pack of packs) {
      let index = pack.index?.contents ?? [...(pack.index ?? [])];
      if (!index.length && pack.getIndex) { try { index = [...(await pack.getIndex())]; } catch { index = []; } }
      indexes.push([pack, index]);
    }
    for (const pass of passes) {
      const mine = pass.pick(own.map((a) => ({ name: a.name, a })));
      if (mine) return mine.a;
      for (const [pack, index] of indexes) {
        const hit = pass.pick(index);
        if (!hit) continue;
        const doc = await pack.getDocument(hit._id ?? hit.id);
        if (doc) return doc;
      }
    }
    return null;
  };

  /** The actor folder the troupe is made into, by its name; made once. The folder name counts as an NPC folder for the cast readers. */
  const troupeFolder = async () => {
    const name = t("LOREKEEPER.Import.Folder");
    const found = (game.folders?.contents ?? []).find((f) => f.type === "Actor" && f.name === name);
    if (found) return found;
    return (globalThis.Folder ?? CONFIG.Folder?.documentClass).create({ name, type: "Actor" });
  };

  /** A new actor under the face's name, everything else the stat block's: its token shows the face's name over the block's art. */
  const actorFromBlock = async (name, block) => {
    const data = block.toObject();
    delete data._id;
    delete data.folder;
    data.name = name;
    data.prototypeToken = { ...(data.prototypeToken ?? {}), name };
    data.folder = (await troupeFolder()).id;
    const Cls = CONFIG.Actor?.documentClass ?? globalThis.Actor;
    return Cls.create(data);
  };

  /**
   * Read profiles from text: every profile in the document becomes a face
   * with its page. A name that is an actor's uses that actor; a name with a
   * stat block in parentheses and no actor of its own gets one made from the
   * block; a bare name with no actor is a face by name alone. Sections given
   * replace those on the page; the quote and chapter land only when the face
   * has none. Nothing reaches the players.
   */
  /** Of several actors with the face's name, the one that is already a face (never one set aside as an Extra: Sister Small's
   * copies took her profile from her masked face, found rehearsing the Raiders paste), then one folded into a face, then one on a scene. */
  const preferNow = () => {
    const placed = new Set((game.scenes?.contents ?? []).flatMap((s) => (s.tokens?.contents ?? [...(s.tokens ?? [])]).map((tk) => tk.actorId)));
    return (a) => { const e = L.getRecord().subjects?.[L.faceKeyOf(a)]; return (e && !e.extra ? 4 : e ? -4 : 0) + (a.flags?.[L.ID]?.faceOf ? 2 : 0) + (placed.has(a.id) ? 1 : 0); };
  };
  /**
   * Where one profile lands, written nowhere (0.120.0): an actor it joins, a stat block to make one from
   * (`blocks` names another for a profile, from Check first), a name alone, or a stat block not found.
   */
  const landing = async (p, prefer, blocks = {}) => {
    // A face the record already has by this name or an alias, on an actor of its own (0.121.0: Varushka's face sits on
    // "Varushka, Nightmare Maid"; the paste made her a second face by name and folded it back).
    const own = L.faceByNames(L.getRecord(), [p.name, ...(p.aliases ?? [])]);
    const ownActor = own?.startsWith("Actor.") ? game.actors?.get?.(own.slice(6)) : null;
    if (ownActor) return { subject: { ...L.subjectFromActor(ownActor), key: own }, how: "join" };
    const [{ subject }] = L.resolveCast([{ name: p.name, aliases: p.aliases ?? [] }], game.actors?.contents ?? [], { prefer, wide: true });
    if (subject.key.startsWith("Actor.")) return { subject, how: "join" };
    const want = String(blocks?.[p.name] ?? "").trim() || p.block;
    if (!want) return { subject, how: "name" };
    const block = await L.findStatBlock(want);
    return block ? { subject, how: "make", block, want } : { subject, how: "missing", want };
  };
  /**
   * Check first (35A): what a paste would do, with nothing written. Each profile's landing, the counts, the faces it would fold
   * (worked out on a copy of the record) and the stat blocks not found.
   */
  L.planProfiles = async (text, { blocks = {} } = {}) => {
    const profiles = L.parseProfilesText(text);
    const prefer = preferNow();
    const rows = [];
    for (const p of profiles) {
      const l = await landing(p, prefer, blocks);
      const e = L.getRecord().subjects?.[l.subject.key];
      rows.push({ name: p.name, how: l.how, face: e ? (e.mask?.masked && !e.mask?.revealed ? `${e.name} (${e.mask.realName})` : e.name) : "", block: l.block?.name ?? "", want: l.want ?? "", key: l.subject.key, subject: l.subject, aliases: p.aliases ?? [], chapter: p.chapter ?? null });
    }
    const { record } = L.prepareRecord(structuredClone(L.getRecord()), rows.map((r) => ({ name: r.name, aliases: r.aliases, subject: r.subject, chapter: r.chapter })));
    const tokenNameOf = (key) => (key.startsWith("Actor.") ? game.actors?.get?.(key.slice(6))?.prototypeToken?.name ?? "" : "");
    const folds = L.importFoldGroups(record, L.likelySameFaces(record, { tokenNameOf }), rows.map((r) => r.key)).map((g) => ({ base: g.base, names: g.names }));
    const count = (how) => rows.filter((r) => r.how === how).length;
    return { total: rows.length, rows: rows.map(({ subject, aliases, chapter, ...r }) => r), join: count("join"), make: count("make"), named: count("name"), missing: rows.filter((r) => r.how === "missing").map((r) => ({ name: r.name, want: r.want })), folds };
  };
  /** Every stat block's name a Check first can offer for one not found: the world's NPCs, then every compendium's actors. */
  L.statBlockNames = async () => {
    const names = new Set((game.actors?.contents ?? []).filter((a) => L.isNpcActor(a)).map((a) => a.name));
    for (const pack of (game.packs?.contents ?? []).filter((p) => (p.documentName ?? p.metadata?.type) === "Actor")) {
      try { for (const i of await pack.getIndex()) if (i?.name) names.add(i.name); } catch { /* a pack that will not open */ }
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  };

  L.importProfiles = (text, { blocks = {} } = {}) => L.serial(async () => {
    const profiles = L.parseProfilesText(text);
    const members = [];
    const missing = [];
    let matched = 0, made = 0, named = 0;
    const prefer = preferNow();
    for (const p of profiles) {
      const l = await landing(p, prefer, blocks);
      let subject = l.subject;
      if (l.how === "join") matched += 1;
      else if (l.how === "make") {
        try { subject = L.subjectFromActor(await actorFromBlock(p.name, l.block)); made += 1; }
        catch (err) { warn(`could not make ${p.name} from ${l.want}`, err); missing.push(`${p.name} (${l.want})`); named += 1; }
      } else if (l.how === "missing") { missing.push(`${p.name} (${l.want})`); named += 1; }
      else named += 1;
      members.push({ name: p.name, aliases: p.aliases ?? [], subject, chapter: p.chapter ?? null, sections: p.sections, quote: p.quote, quotes: p.quotes ?? [] });
    }
    const { record, adopted } = L.prepareRecord(L.getRecord(), members);
    for (const m of members) {
      const e = record.subjects[m.subject.key];
      if (e && m.chapter && !e.chapterSet && !e.chapter) e.chapter = m.chapter;
    }
    await L.saveRecord(record);
    for (const [from, to] of adopted) await repointDramatis(from, to);
    if (adopted.length) { try { await L.rebuildLore(); } catch (err) { warn("could not rebuild The Lore after a fold", err); } }
    for (const m of members) {
      const e = L.getRecord().subjects[m.subject.key];
      if (!e) continue;
      const args = { sections: m.sections };
      if (m.quote && !e.quote) args.quote = m.quote;
      try { await L.syncDramatis(L.getRecord(), m.subject.key, args); } catch (err) { warn(`could not write the entry for ${m.name}`, err); }
      // Further lines in the face's voice join the ones it has, for Say it.
      if (m.quotes?.length) { const cur = L.getRecord().subjects[m.subject.key]; await L.saveRecord(L.setQuotes(L.getRecord(), m.subject.key, [...L.quotesOf(cur), ...m.quotes])); }
    }
    await L.sortDramatis(L.getRecord());
    L.refreshCard?.();
    return { total: profiles.length, matched, made, named, missing, keys: members.map((m) => m.subject.key) };
  });

  /** A proposed bond, confirmed: stored, unrevealed, for the GM's web. */
  L.confirmTieNow = ({ a, b, label, bond = "", from = null }) => L.serial(async () => {
    await L.saveRecord(L.confirmTie(L.getRecord(), { a, b, label, bond, from }));
    L.refreshWeb?.();
  });
  /** A faction the book suggested for a face, confirmed or dismissed (0.52.0). */
  L.confirmFactionSuggestionNow = (key, id) => L.serial(async () => {
    await L.saveRecord(L.confirmFactionSuggestion(L.getRecord(), key, id));
    L.refreshWeb?.(); L.refreshCorks?.(); L.refreshDossiers?.();
  });
  L.dismissFactionSuggestionNow = (key, id) => L.serial(async () => {
    await L.saveRecord(L.dismissFactionSuggestion(L.getRecord(), key, id));
  });
  /** Every face's Relationships and whole Dramatis page, as the review of suggestions reads them. */
  L.tieReviewTexts = (key) => {
    const html = L.dramatisPage?.(key)?.text?.content ?? "";
    if (!html) return null;
    // Blocks read apart, so a faction's name at the end of one is not run into the next (review).
    const profile = L.profileFromBlocks(L.blocks(html));
    // Tells name the groups people talk of, not those they belong to (0.113.0): no faction is suggested from them.
    const tells = String(profile?.Tells ?? "").trim();
    const all = L.stripTags(html.replace(/<[^>]+>/g, " "));
    return { relationships: profile?.Relationships ?? "", all: tells ? all.replace(tells, " ") : all };
  };
  /** Suggestions confirmed in one save, each with its kind (review, 0.52.0: Confirm all saved once a row). */
  L.applySuggestionsNow = (rows, choices = {}) => L.serial(async () => {
    await L.saveRecord(L.applySuggestions(L.getRecord(), rows, choices));
    L.refreshWeb?.(); L.refreshCorks?.(); L.refreshDossiers?.();
  });
  /** The factions this world's book names (0.53.0, the examples module's data/factions.json since 0.90.0), read once: { campaign, list }. */
  let factionBook = null;
  L.factionBookNow = async () => {
    const campaign = L.campaignNow();
    if (!campaign) return { campaign: null, list: [], feuds: [] };
    // A pack that brings its factions with it (another module's), else the module's book of them (0.59.0).
    const pack = L.packById?.(campaign);
    if (pack?.factionsFrom === "pack") return { campaign, list: [...pack.factions], feuds: [...pack.feuds] };
    // The books' factions ship in the examples module (0.90.0); without it, none.
    if (!L.examplesOn()) return { campaign, list: [], feuds: [] };
    try {
      factionBook ??= globalThis.fetch(`${L.EXAMPLES_DATA}/factions.json`, { cache: "no-store" }).then((res) => { if (!res?.ok) throw new Error(`factions.json ${res?.status}`); return res.json(); });
      const book = await factionBook;
      return { campaign, list: Array.isArray(book?.[campaign]) ? book[campaign] : [], feuds: Array.isArray(book?.feuds?.[campaign]) ? book.feuds[campaign] : [] };
    } catch (err) { factionBook = null; warn("faction book", err); return { campaign, list: [], feuds: [] }; }
  };
  /** The book's factions made, each hidden from players, in one save. */
  L.makeStarterFactionsNow = (entries, feuds = []) => L.serial(async () => {
    const out = L.makeStarterFactions(L.getRecord(), entries, { feuds });
    if (out.made.length) await L.saveRecord(out.record);
    L.refreshWeb?.(); L.refreshCorks?.(); L.refreshDossiers?.();
    return out.made;
  }).then(async (made) => { if (made.length) await L.giveBookCrestsNow(); return made; });
  /**
   * 1.41.0 (the clan shields): the book's crests on the factions that have none, by the active GM when the world opens and
   * after the book's factions are made. A crest the GM chose or cleared stays as it is (L.giveBookCrests).
   */
  L.giveBookCrestsNow = async () => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return [];
    const { list } = await L.factionBookNow();
    if (!list.some((b) => b?.crest)) return [];
    return L.serial(async () => {
      const out = L.giveBookCrests(L.getRecord(), list);
      if (!out.given.length) return [];
      await L.saveRecord(out.record);
      L.refreshWeb?.(); L.refreshCorks?.(); L.refreshDossiers?.();
      return out.given;
    });
  };
  Hooks.once("ready", () => { setTimeout(() => L.giveBookCrestsNow().catch((err) => warn("book crests", err)), 1500); });
  /** Whether a Size Up teaches factions and feuds here (0.54.0): the setting, Auto off in Strahd. */
  // The campaign by the sources, else by the world's own name (review: a Strahd world whose sources name no book stays hidden).
  L.factionRollsOn = () => !!L.factionRollsAllowed?.(L.setting("factionRolls") ?? "auto", L.campaignNow() ?? (L.setting("campaign") === "none" ? null : L.campaignFromWorld?.(game.world?.id, game.world?.title)));
  /** Feuds changed in one save each, then every window showing them drawn again. */
  const saveFeuds = (fn) => L.serial(async () => {
    const before = L.getRecord();
    const next = fn(before);
    if (next === before) return false;
    await L.saveRecord(next);
    L.refreshWeb?.(); L.refreshCorks?.(); L.refreshDossiers?.();
    return true;
  });
  L.addFeudNow = (spec) => saveFeuds((r) => L.addFeud(r, spec).record);
  /** One face's membership shown to the players, or hidden again (0.55.0), with the campaign's date. */
  L.setMembershipKnownNow = (key, id, known) => saveFeuds((r) => L.setMembershipKnown(r, key, id, known, { stamp: L.stampDate?.() ?? undefined }));
  /** Factions made before 0.55.0 given the book's line, once, at the active GM's login (review). */
  L.fillFactionAboutNow = async () => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return false;
    if (!(L.getRecord().factions ?? []).some((f) => f.about === undefined)) return false;
    const book = await L.factionBookNow();
    if (!book.list.length) return false;
    return saveFeuds((r) => L.fillFactionAbout(r, book.list));
  };
  // ---- The faction board, the world side (0.56.0) ----
  /** Clues written for each member of a faction who has none: where they are seen, how they look, who they are close to. */
  L.ensureCluesNow = (id) => saveFeuds((r) => {
    let next = r;
    for (const [key, e] of Object.entries(r.subjects ?? {})) {
      // Once only: clues the GM deleted stay deleted, and one with nothing to say is not read again (review).
      if (e?.extra || !(e?.factions ?? []).includes(id) || e.factionClues?.[id] !== undefined) continue;
      // Never for a stranger not unmasked: a clue could tell who they are (review).
      if (e.mask?.masked && !e.mask?.revealed) continue;
      const first = e.met?.first;
      const place = String(e.place ?? "").trim() || (first && first.how !== "story" ? (L.placeName?.(first.scene ?? "") ?? first.scene ?? "") : "");
      // Someone they are close to whom the party has met, a revealed tie first.
      // A friend, never a rival or a foe ("close to"), review.
      const ties = (r.ties ?? []).filter((x) => (x.a === key || x.b === key) && !["enemy", "rival"].includes(x.bond)).sort((a, b) => (b.revealed ? 1 : 0) - (a.revealed ? 1 : 0));
      const other = ties.map((x) => r.subjects?.[x.a === key ? x.b : x.a]).find((o) => o && !o.extra && (o.met?.count ?? 0) > 0);
      // How they look and what is said of them in public, from their profile's Persona (else any public line in it).
      const html = L.dramatisPage?.(key)?.text?.content ?? "";
      const persona = html ? (L.profileFromBlocks(L.blocks(html))?.Persona ?? "") : "";
      const realName = e.mask?.realName || e.name;
      const fromPersona = L.personaClues(persona, realName);
      const said = fromPersona.said || L.publicLine(L.tieReviewTexts?.(key)?.all ?? "", realName);
      const clues = L.makeClues({ place, look: fromPersona.look, tie: other?.name ?? "", said }, t);
      next = L.setClues(next, key, id, clues);
    }
    return next;
  });
  /** A faction revealed to the players (its members all hooded, their clues written), or hidden again. */
  /** Clues for every revealed faction's members who have none, in one pass, by the active GM (review). */
  L.ensureAllCluesNow = async () => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return false;
    for (const f of (L.getRecord().factions ?? []).filter((x) => x.known || x.shown)) await L.ensureCluesNow(f.id);
    return true;
  };
  L.setFactionKnownNow = async (id, known) => { await saveFeuds((r) => L.setFactionKnown(r, id, known)); if (known) await L.ensureCluesNow(id); };
  L.setFactionHeadNow = (id, key) => saveFeuds((r) => L.setFactionHead(r, id, key));
  /** A faction renamed or recoloured (0.60.0, the Factions editor). */
  L.setFactionLookNow = (id, change) => saveFeuds((r) => L.setFactionLook(r, id, change));
  // 1.30.0: a faction's crest and pictures, saved like any other part of it.
  L.setFactionCrestNow = (id, path) => saveFeuds((r) => L.setFactionCrest(r, id, path));
  L.addFactionPictureNow = (id, pic) => saveFeuds((r) => L.addFactionPicture(r, id, pic));
  L.setFactionPictureNow = (id, index, change) => saveFeuds((r) => L.setFactionPicture(r, id, index, change));
  L.removeFactionPictureNow = (id, index) => saveFeuds((r) => L.removeFactionPicture(r, id, index));
  /** Where a faction's pictures are kept: the world's own folder, so they travel with the world. */
  L.factionPictureDir = () => `worlds/${game.world?.id}/${L.ID}/factions`;
  /** A file name safe to keep (pure): letters, digits and dashes, a stamp so two uploads never clash, the picture's own ending. */
  L.factionPictureName = (name, stamp = Date.now()) => {
    const m = /^(.*?)(\.(png|jpe?g|webp|gif|avif|svg))?$/i.exec(String(name ?? "picture"));
    const base = (m?.[1] ?? "picture").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "picture";
    return `${base}-${Number(stamp).toString(36)}${(m?.[2] ?? ".webp").toLowerCase()}`;
  };
  /** Upload one picture to the world's folder; its path, or an error said in words. GM only. */
  L.uploadFactionPicture = async (file) => {
    if (!game.user?.isGM) throw new Error("GM only");
    if (!file || !/^image\//.test(file.type ?? "")) throw new Error(t("LOREKEEPER.FactionHome.NotPicture"));
    const FP = foundry.applications.apps.FilePicker.implementation;
    for (const dir of [`worlds/${game.world?.id}/${L.ID}`, L.factionPictureDir()]) {
      try { await FP.createDirectory("data", dir, {}); } catch (err) { if (!/exist/i.test(String(err?.message ?? err))) throw err; }
    }
    const named = new File([file], L.factionPictureName(file.name), { type: file.type });
    const res = await FP.upload("data", L.factionPictureDir(), named, {}, { notify: false });
    // FilePicker answers a failed upload with an empty object: only a path means the file is there.
    if (!res?.path) throw new Error(res?.error ?? res?.message ?? "upload refused");
    return res.path;
  };
  // ---- 0.133.0 (faction clocks): the GM's hand only; each resolves true when the record changed ----
  // 0.135.0: each takes a clock id (the faction's first when none is given), and a clock that fills is told (L.tellClockFills).
  const gmClock = (fn) => {
    if (!game.user?.isGM) return Promise.resolve(false);
    let before = null, after = null;
    return saveFeuds((r) => { before = r; after = fn(r); return after; }).then(async (changed) => {
      if (changed) { try { await L.tellClockFills(before, after); } catch (err) { console.warn(`${L.ID} | faction clock filled`, err); } }
      return changed;
    });
  };
  const gmIds = () => (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
  /**
   * 0.135.0: the clocks that filled between two records told: to the table as a chat line to all (the goal as players may read
   * it) when the GM chose it and the party knows the faction, else whispered to the GM; the GM also hears of the next clock.
   */
  L.tellClockFills = async (before, after) => {
    const fills = L.clockFillsBetween(before, after);
    for (const fill of fills) {
      const speaker = L.speaker?.() ?? {};
      const flags = { [L.ID]: { clockFilled: true } };
      if (fill.told === "table") {
        await ChatMessage.create({ content: L.clockFillHtml(fill, { t, forTable: true }), speaker, flags, ...(L.rehearsalWhisper?.() ?? {}) });
        if (fill.next) await ChatMessage.create({ content: L.clockFillHtml(fill, { t, nextOnly: true }), speaker, whisper: gmIds(), flags });
      } else await ChatMessage.create({ content: L.clockFillHtml(fill, { t }), speaker, whisper: gmIds(), flags });
      // A title for whoever the fill was told to (0.150.0): the table, or the GM alone for a secret clock.
      if (!L.rehearsing) L.sendMoment?.({ kind: "banner", text: t("LOREKEEPER.Moment.ClockFull", { name: fill.name }), ...(fill.told === "table" ? {} : { userIds: gmIds() }) });
    }
    return fills.length;
  };
  L.setClockNow = (id, opts = {}) => gmClock((r) => L.setClock(r, id, opts));
  /** 0.135.0: another clock on a faction. */
  L.addClockNow = (id, opts = {}) => gmClock((r) => L.addClock(r, id, opts));
  L.removeClockNow = (id, clockId = null) => gmClock((r) => L.removeClock(r, id, clockId));
  L.tickClockNow = (id, n = 1, clockId = null) => gmClock((r) => L.tickClock(r, id, n, { at: new Date().toISOString(), clockId }));
  L.clickClockSliceNow = (id, slice, clockId = null) => gmClock((r) => L.clickClockSlice(r, id, slice, { at: new Date().toISOString(), clockId }));
  L.showClockNow = (id, shown, clockId = null) => gmClock((r) => L.showClock(r, id, shown, clockId));
  /** 0.135.0: one step on every clock that moves by itself, as at End the session (the active GM's hand only). */
  L.autoTickClocksNow = (at = new Date().toISOString()) => {
    if (game.users?.activeGM && !game.users.activeGM.isSelf) return Promise.resolve(false);
    return gmClock((r) => L.autoTickClocks(r, { at }));
  };
  /** Whether players see the clocks the GM shows (the world setting factionClocksShown, off by default). */
  L.setFactionClocksShownNow = async (on) => { if (!game.user?.isGM) return false; await game.settings.set(L.ID, "factionClocksShown", !!on); return true; };
  /** One faction's clock as this viewer sees it, or null. */
  L.clockViewNow = (id, clockId = null) => L.clockView(L.getRecord(), id, { isGM: !!game.user?.isGM, viewerId: game.user?.id ?? null, playersSee: !!L.setting("factionClocksShown"), t, clockId });
  /**
   * 0.132.0 (faction clocks, look A): a faction's clock given or changed in a dialog, its goal and its slices. 0.135.0: which
   * clock (`clockId`, the first when none), or another one (`add`); who is told when it fills, moves by itself, its next clock.
   */
  L.clockDialog = async (id, clockId = null, { add = false } = {}) => {
    const f = (L.getRecord().factions ?? []).find((x) => x.id === id);
    if (!f || !game.user?.isGM) return false;
    const list = L.factionClockList(f);
    const clock = add ? null : (clockId ? list.find((c) => c.id === clockId) : list[0]) ?? null;
    const got = await foundry.applications.api.DialogV2.prompt({
      window: { title: `${f.name}: ${t(clock ? "LOREKEEPER.FactionClock.Edit" : list.length ? "LOREKEEPER.FactionClock.AddAnother" : "LOREKEEPER.FactionClock.Add")}` },
      content: L.clockFormHtml(clock, { t }),
      ok: { label: t("LOREKEEPER.Review.WordsSave"), callback: (ev, button) => {
        const el = button.form.elements;
        // 2026-11-27 (while you were away): one choice for how it moves by itself, its pace, its most a time away, what is heard.
        const moves = el.moves?.value ?? "never";
        return { goal: el.goal.value, size: Number(el.size.value), tell: el.tell?.value, moves, pace: Number(moves === "chance" ? el.paceChance?.value : el.paceSteady?.value) || undefined,
          awayMax: Number(el.awayMax?.value) || undefined, heard: el.heard?.value ?? "", then: { goal: el.thenGoal?.value ?? "", size: Number(el.thenSize?.value) } };
      } },
      rejectClose: false
    });
    if (!got || !String(got.goal ?? "").trim()) return false;
    return clock ? L.setClockNow(id, { ...got, clockId: clock.id }) : list.length ? L.addClockNow(id, got) : L.setClockNow(id, got);
  };
  /**
   * 0.132.0: the clocks on a faction board, wired once for each board: a slice clicked (or Enter on it) fills up to it, the goal
   * and "+ Clock" open the dialog, Show players / Hide, and Take the clock away after a question. The GM's hand only.
   * 0.135.0: each names its clock (data-clock); "+ Clock" after a faction's clocks adds another.
   */
  L.wireFactionClocks = (host) => {
    if (!host || host.__lkClocks) return;
    host.__lkClocks = true;
    const act = async (el) => {
      if (!game.user?.isGM || !el) return;
      const id = el.dataset.id;
      const cid = el.dataset.clock || null;
      try {
        if (el.dataset.lkClockSlice !== undefined) { L.sound?.("tick"); return await L.clickClockSliceNow(id, Number(el.dataset.lkClockSlice), cid); }
        const what = el.dataset.lkClock;
        // 1.29.0: a segment filling ticks (the owner's pencil mark); emptying one is silent.
        if (what === "step" && (Number(el.dataset.step) || 0) > 0) L.sound?.("tick");
        if (what === "step") return await L.tickClockNow(id, Number(el.dataset.step) || 0, cid);
        if (what === "add") return await L.clockDialog(id);
        if (what === "addAnother") return await L.clockDialog(id, null, { add: true });
        if (what === "edit") return await L.clockDialog(id, cid);
        if (what === "show") return await L.showClockNow(id, el.dataset.shown !== "1", cid);
        if (what === "remove") {
          const f = (L.getRecord().factions ?? []).find((x) => x.id === id);
          const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.FactionClock.Remove") }, content: `<p>${L.escape(t("LOREKEEPER.FactionClock.RemoveAsk", { name: f?.name ?? "" }))}</p>`, rejectClose: false });
          if (yes) return await L.removeClockNow(id, cid);
        }
      } catch (err) { console.warn(`${L.ID} | faction clock`, err); }
      return false;
    };
    host.addEventListener("click", (ev) => {
      const el = ev.target?.closest?.("[data-lk-clock-slice], [data-lk-clock]");
      if (!el || !host.contains(el)) return;
      ev.preventDefault();
      act(el);
    });
    host.addEventListener("keydown", (ev) => {
      const el = ev.target?.closest?.("[data-lk-clock-slice]");
      if (!el || (ev.key !== "Enter" && ev.key !== " ")) return;
      ev.preventDefault();
      act(el);
    });
  };

  // ---- 0.133.0 (lore on the map): the GM puts a place's pin; anyone reads the scene's pins ----
  L.setMapPinNow = (key, { x, y } = {}, sceneId = globalThis.canvas?.scene?.id ?? null) => (game.user?.isGM ? saveFeuds((r) => L.setMapPin(r, sceneId, key, { x, y })) : Promise.resolve(false));
  L.removeMapPinNow = (key, sceneId = globalThis.canvas?.scene?.id ?? null) => (game.user?.isGM ? saveFeuds((r) => L.removeMapPin(r, sceneId, key)) : Promise.resolve(false));
  /**
   * A scene as the pins read it: each NPC token's face key and centre (and whether hidden), each map Note's linked page.
   * A note with no page of its own stands for its journal's first page.
   */
  L.mapSceneData = (scene = globalThis.canvas?.scene ?? null) => {
    if (!scene) return null;
    const grid = Number(scene.grid?.size ?? scene.dimensions?.size) || 100;
    const tokens = [];
    for (const tk of scene.tokens?.contents ?? scene.tokens ?? []) {
      try {
        if (!L.isNpcActor(tk.actor)) continue;
        const s = L.subjectFromToken(tk);
        if (s?.key) tokens.push({ key: s.key, x: Number(tk.x) + (Number(tk.width) || 1) * grid / 2, y: Number(tk.y) + (Number(tk.height) || 1) * grid / 2, hidden: !!tk.hidden });
      } catch (err) { console.warn(`${L.ID} | map pins`, err); }
    }
    const notes = [];
    for (const n of scene.notes?.contents ?? scene.notes ?? []) {
      const entry = n.entryId ? game.journal?.get?.(n.entryId) : null;
      const page = n.pageId ? entry?.pages?.get?.(n.pageId) : (entry?.pages?.contents?.[0] ?? null);
      if (!page && !entry) continue;
      notes.push({ x: Number(n.x), y: Number(n.y), pageUuid: page?.uuid ?? null, pageName: page?.name ?? entry?.name ?? "", writtenFor: page?.flags?.[L.ID]?.writtenFor ?? null });
    }
    return { id: scene.id, tokens, notes };
  };
  /** The pins on a scene for this viewer (the canvas's own by default). */
  L.mapPinsNow = (scene = globalThis.canvas?.scene ?? null) => {
    const data = L.mapSceneData(scene);
    return data ? L.mapPinsModel(L.readRecord(), data, { isGM: !!game.user?.isGM, viewerId: game.user?.id ?? null, t, playersSee: !!L.setting("factionClocksShown") }) : [];
  };
  /** The hood or the red eye pressed (0.58.0), saved once; a faction now revealed gets its hoods' clues. */
  L.toggleFactionRevealNow = async (id, which) => {
    if (!game.user?.isGM) return false;
    const changed = await saveFeuds((r) => L.toggleFactionReveal(r, id, which));
    const f = (L.getRecord().factions ?? []).find((x) => x.id === id);
    if (changed && f && L.factionRevealLevel(f) !== "hidden") await L.ensureCluesNow(id);
    return changed;
  };
  L.revealClueNow = (key, id) => saveFeuds((r) => L.revealNextClue(r, key, id));
  L.setCluesNow = (key, id, texts) => saveFeuds((r) => L.setClues(r, key, id, texts));
  /** A faction's line of what anyone knows of it, changed (0.55.0). */
  L.setFactionAboutNow = (id, text) => saveFeuds((r) => L.setFactionAbout(r, id, text));
  L.setFeudNow = (id, change) => saveFeuds((r) => L.setFeud(r, id, change));
  L.removeFeudNow = (id) => saveFeuds((r) => L.removeFeud(r, id));
  L.addBookFeudsNow = (feuds) => saveFeuds((r) => L.addBookFeuds(r, feuds));
  /** Every suggestion for every face (0.52.0): the ties the Relationships sections suggest and the factions the profiles name. */
  L.tieReviewNow = () => L.tieReviewModel(L.getRecord(), { textsFor: L.tieReviewTexts });
  L.dismissTieNow = (a, b) => L.serial(async () => {
    await L.saveRecord(L.dismissTie(L.getRecord(), a, b));
    L.refreshWeb?.();
  });
  // ---- The GM's own ties, from the Web (0.62.0) ----
  const tieOf = (record, a, b) => (record?.ties ?? []).find((x) => L.tieKey(x.a, x.b) === L.tieKey(a, b)) ?? null;
  // The record's own hook redraws the Web, the boards and the dossiers (review: refreshing them here too drew each twice).
  const tieRefresh = () => { L.refreshCard?.(); };
  const pagesOf = async (record, keys) => { for (const k of keys) { try { await L.syncSubject(record, k); } catch (err) { warn("could not write The Lore", err); } } };
  /** A tie the GM draws on the Web or adds from the ledger: its kind, words and way; one a pair. */
  L.makeTieNow = ({ a, b, bond = "", label = "", from = null } = {}) => L.serial(async () => {
    if (!game.user?.isGM) return false;
    const before = L.getRecord();
    const next = L.makeTie(before, { a, b, bond, label, from });
    if (next === before) return false;
    await L.saveRecord(next);
    tieRefresh();
    return true;
  });
  /** A tie's kind, words or way changed; a known tie's words are on the players' pages, so both are written again. */
  L.editTieNow = (a, b, patch = {}) => L.serial(async () => {
    if (!game.user?.isGM) return false;
    const before = L.getRecord();
    const next = L.editTie(before, a, b, patch);
    if (next === before) return false;
    await L.saveRecord(next);
    const tie = tieOf(next, a, b);
    if (tie?.revealed) await pagesOf(next, [tie.a, tie.b]);
    tieRefresh();
    return true;
  });
  /** Whether the players know a tie: told as Reveal tie tells it, or hidden again after asking (What befell keeps its line). */
  L.setTieKnownNow = async (a, b, known) => {
    if (!game.user?.isGM) return false;
    // Words typed and the tick pressed at once (0.99.0, found live): the words' save lands first, so the question shows them.
    await L.serial(async () => {});
    const tie = tieOf(L.getRecord(), a, b);
    if (!tie || !!tie.revealed === !!known) return false;
    if (known) {
      const line = L.tieToldLine(L.getRecord(), tie, { t });
      // Asked first, with the very line the table will read (0.65.0, the audit: one tick told the whole table).
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.WebEdit.TellTitle") }, rejectClose: false,
        content: `<p>${L.escape(t("LOREKEEPER.WebEdit.TellAsk"))}</p><p class="lk-told-line">${L.escape(line)}</p><p>${L.escape(t("LOREKEEPER.WebEdit.TellAfter"))}</p>` });
      if (!ok) { tieRefresh(); return false; }
      const told = await L.revealTieNow(a, b); tieRefresh(); return told;
    }
    const nameOf = (k) => L.getRecord().subjects?.[k]?.name ?? k;
    const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.WebEdit.HideTitle") }, rejectClose: false,
      content: `<p>${L.escape(t("LOREKEEPER.WebEdit.HideAsk", { a: nameOf(tie.a), b: nameOf(tie.b) }))}</p>` });
    if (!yes) return false;
    const hidden = await L.serial(async () => {
      const before = L.getRecord();
      const next = L.hideTie(before, a, b);
      if (next === before) return null;
      await L.saveRecord(next);
      return next;
    });
    if (!hidden) return false;
    await pagesOf(hidden, [tie.a, tie.b]);
    tieRefresh();
    return true;
  };
  /**
   * A tie cut from the Web (0.67.0): at once, no question; the players' pages follow when they knew it.
   * What Undo needs, or null.
   */
  L.cutTieNow = async (a, b) => {
    if (!game.user?.isGM) return null;
    const undo = await L.serial(async () => {
      const cut = L.cutTie(L.getRecord(), a, b);
      if (!cut.undo) return null;
      await L.saveRecord(cut.record);
      return cut.undo;
    });
    if (!undo) return null;
    if ((undo.ties ?? [undo.tie]).some((x) => x?.revealed)) await pagesOf(L.getRecord(), [undo.tie.a, undo.tie.b]);
    tieRefresh();
    return undo;
  };
  /** A met-together thread hidden on the Web for its pair (0.67.0); the meetings stay. */
  L.hideMetNow = async (a, b) => {
    if (!game.user?.isGM) return null;
    const done = await L.serial(async () => {
      const before = L.getRecord(), next = L.hideMet(before, a, b);
      if (next === before) return false;
      await L.saveRecord(next);
      return true;
    });
    return done ? { kind: "met", a, b } : null;
  };
  /** Undo of a cut: the tie back as it was (its pages too) or the met-together thread shown again. */
  L.uncutNow = async (undo) => {
    if (!game.user?.isGM || !undo) return false;
    const done = await L.serial(async () => {
      const before = L.getRecord(), next = undo.kind === "met" ? L.unhideMet(before, undo.a, undo.b) : L.uncutTie(before, undo);
      if (next === before) return false;
      await L.saveRecord(next);
      return true;
    });
    if (done && undo.kind !== "met" && (undo.ties ?? [undo.tie]).some((x) => x?.revealed)) await pagesOf(L.getRecord(), [undo.tie.a, undo.tie.b]);
    tieRefresh();
    return done;
  };
  /** A tie taken off; asked first when it has words or the players know it (they go with it). */
  L.removeTieNow = async (a, b) => {
    if (!game.user?.isGM) return false;
    const tie = tieOf(L.getRecord(), a, b);
    if (!tie) return false;
    if (tie.revealed || String(tie.label ?? "").trim()) {
      const nameOf = (k) => L.getRecord().subjects?.[k]?.name ?? k;
      const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.WebEdit.RemoveTitle") }, rejectClose: false,
        content: `<p>${L.escape(t("LOREKEEPER.WebEdit.RemoveAsk", { a: nameOf(tie.a), b: nameOf(tie.b) }))}</p>` });
      if (!yes) return false;
    }
    await L.dismissTieNow(a, b);
    if (tie.revealed) await pagesOf(L.getRecord(), [tie.a, tie.b]);
    tieRefresh();
    return true;
  };
  /** The players learn the tie: both faces remember it, both pages follow, and the table hears it. */
  // ---- Ties a read can turn up (1.7.0, 2B) ----
  const tieLine = (record, tie) => { const n = (k) => record.subjects?.[k]?.mask?.realName || record.subjects?.[k]?.name || ""; return tie.label ? `${n(tie.a)} – ${n(tie.b)}: ${tie.label}` : `${n(tie.a)} – ${n(tie.b)} (${t(`LOREKEEPER.Bond.${tie.bond || "none"}`)})`; };
  /** After a good read: a card to the GM with the face's untold ties to tell, tell as a rumour, or keep hidden. */
  L.offerEarnedTies = async ({ key, band = "learned", character = "", userId = null } = {}) => {
    if (!game.user?.isGM || L.rehearsing) return false;
    const record = L.getRecord();
    const ties = L.earnedTieChoices(record, key);
    if (!ties.length) return false;
    const rows = ties.map((tie) => ({ id: L.tieKey(tie.a, tie.b), bond: tie.bond ?? "", line: tieLine(record, tie) }));
    const name = record.subjects?.[key]?.mask?.realName || record.subjects?.[key]?.name || "";
    const gms = (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
    await ChatMessage.create({ content: L.earnedCardHtml({ name, character, band, rows }, { t }), speaker: L.speaker(), whisper: gms, flags: { [L.ID]: { earned: { key, userId, character, band, name, rows } } } });
    return true;
  };
  /** The GM's answer on that card: told to the party (and a line to the reader), told as a rumour, or kept hidden for good. */
  L.answerEarned = async (message, act, id) => {
    const q = message?.flags?.[L.ID]?.earned;
    if (!game.user?.isGM || !q || !id) return;
    const before = L.getRecord();
    const tie = (before.ties ?? []).find((x) => L.tieKey(x.a, x.b) === id);
    if (!tie) return;
    const line = tieLine(before, tie);
    const reader = q.userId ? [q.userId] : [];
    let said = "";
    if (act === "tell") {
      await L.revealTieNow(tie.a, tie.b);
      said = t("LOREKEEPER.Earned.Told", { line });
      if (reader.length) await ChatMessage.create({ content: `<div class="lk-whisper"><p class="lk-opener">${L.escape(t("LOREKEEPER.Earned.Whisper", { line: L.tieToldLine(L.getRecord(), tie, { t }) }))}</p></div>`, speaker: L.speaker(), whisper: [...new Set([...reader, game.user.id])] });
    } else if (act === "rumour") {
      const where = L.placeName?.(game.scenes?.current?.name ?? globalThis.canvas?.scene?.name ?? "") ?? "";
      await L.addHeardNow({ a: tie.a, b: tie.b, words: tie.label || t(`LOREKEEPER.Bond.${tie.bond || "ally"}`), where, source: q.character ? t("LOREKEEPER.Earned.Source", { character: q.character }) : "", by: q.character ?? "" });
      said = t("LOREKEEPER.Earned.Rumoured", { line });
      if (reader.length) await ChatMessage.create({ content: `<div class="lk-whisper"><p class="lk-opener">${L.escape(t("LOREKEEPER.Earned.WhisperHeard", { line: tie.label || line }))}</p></div>`, speaker: L.speaker(), whisper: [...new Set([...reader, game.user.id])] });
    } else if (act === "keep") {
      await L.serial(async () => { const next = structuredClone(L.getRecord()); const x = (next.ties ?? []).find((y) => L.tieKey(y.a, y.b) === id); if (x) { x.keepHidden = true; await L.saveRecord(next); } });
      said = t("LOREKEEPER.Earned.Kept");
    }
    const rows = (q.rows ?? []).map((r) => (r.id === id ? { ...r, done: said } : r));
    await message.update({ content: L.earnedCardHtml({ name: q.name ?? "", character: q.character ?? "", band: q.band ?? "learned", rows }, { t }), [`flags.${L.ID}.earned.rows`]: rows });
  };
  L.decorateEarned = (message, html) => {
    if (!message?.flags?.[L.ID]?.earned) return;
    html?.querySelectorAll?.("[data-lk-earned]")?.forEach((b) => b.addEventListener("click", () => { b.closest(".lk-truth-picks")?.querySelectorAll("button").forEach((x) => { x.disabled = true; }); L.answerEarned(message, b.dataset.lkEarned, b.dataset.id).catch((err) => warn("ties a read turned up", err)); }));
  };

  // ---- Heard, not sure (1.7.0, 3B) ----
  /** A rumoured tie told to the party: on their Web as something heard, with where it came from. The GM's. */
  L.addHeardNow = ({ a, b, words, where = "", source = "", by = "" } = {}) => L.serial(async () => {
    if (!game.user?.isGM) return false;
    const before = L.getRecord();
    const next = L.addHeard(before, { a, b, words, where, source, by, at: new Date().toISOString() });
    if (next === before) return false;
    await L.saveRecord(next);
    L.refreshWeb?.();
    return true;
  });
  /** Confirmed: a tie the players know, told in chat as any tie is. */
  L.confirmHeardNow = (id) => L.serial(async () => {
    if (!game.user?.isGM) return false;
    const before = L.getRecord();
    const h = (before.heard ?? []).find((x) => x.id === id);
    if (!h) return false;
    const record = L.confirmHeard(before, id, { t, stamp: L.stampDate() });
    await L.saveRecord(record);
    for (const key of [h.a, h.b]) { try { await L.syncSubject(record, key); } catch (err) { warn("could not write The Lore", err); } }
    const tie = (record.ties ?? []).find((x) => L.tieKey(x.a, x.b) === L.tieKey(h.a, h.b));
    if (tie?.revealed) { try { await ChatMessage.create({ content: `<p class="lk-tie-line">${L.escape(L.tieToldLine(record, tie, { t }))}</p>`, speaker: L.speaker(), flags: { [L.ID]: { tie: true, ...L.rehearsalFlag() } }, ...L.rehearsalWhisper() }); } catch (err) { warn("could not send the tie", err); } }
    L.refreshWeb?.();
    return true;
  });
  /** Denied: struck from everyone's Web, quietly. */
  L.denyHeardNow = (id) => L.serial(async () => {
    if (!game.user?.isGM) return false;
    const before = L.getRecord();
    const next = L.denyHeard(before, id);
    if (next === before) return false;
    await L.saveRecord(next);
    L.refreshWeb?.();
    return true;
  });

  L.revealTieNow = (a, b) => L.serial(async () => {
    const before = L.getRecord();
    const tie = (before.ties ?? []).find((x) => L.tieKey(x.a, x.b) === L.tieKey(a, b));
    if (!tie || tie.revealed) return false;
    if (!L.canRevealTie(before, a, b)) { ui.notifications?.warn?.(t("LOREKEEPER.Ties.Unmet")); return false; }
    const record = L.revealTie(before, a, b, { t, stamp: L.stampDate() });
    await L.saveRecord(record);
    for (const key of [tie.a, tie.b]) { try { await L.syncSubject(record, key); } catch (err) { warn("could not write The Lore", err); } }
    try {
      await ChatMessage.create({ content: `<p class="lk-tie-line">${L.escape(L.tieToldLine(record, tie, { t }))}</p>`, speaker: L.speaker(), flags: { [L.ID]: { tie: true, ...L.rehearsalFlag() } }, ...L.rehearsalWhisper() });
    } catch (err) { warn("could not send the tie", err); }
    L.refreshWeb?.();
    return true;
  });

  /**
   * One change from the Dramatis Personae editor (0.67.0): a field and its new value, saved, the Dramatis
   * page, the dossier and (where players see it) their Lore page following. False when nothing changed.
   */
  L.dramatisSetNow = async (key, field, value, { section = null } = {}) => {
    if (!game.user?.isGM) return false;
    const e0 = L.getRecord().subjects?.[key];
    if (!e0) return false;
    const subject = { key, name: e0.name ?? "", img: e0.img ?? null, kind: e0.kind ?? "People" };
    const text = typeof value === "string" ? value : "";
    // The settings that have their own act already: each keeps its own pages in step.
    if (field === "chapter") { await L.setChapterNow(subject, text.trim()); await L.serial(async () => { await L.syncDramatis(L.getRecord(), key); }); return true; }
    if (field === "extra") { await L.setExtra(subject, value === true); return true; }
    if (field === "standing") { await L.setStandingNow(key, Number(value)); return true; }
    if (field === "note") { await L.setNote(subject, text); return true; }
    if (field === "alias") { if (!e0.mask?.masked || !text.trim()) return false; await L.maskFace(subject, { alias: text.trim(), showFace: !!e0.mask.showFace }); return true; }
    const changed = await L.serial(async () => {
      const before = L.getRecord();
      if (field === "section") {
        if (!L.PROFILE_PARTS.some((p) => p.sections.includes(section))) return false;
        // A face with no page yet: the page made whole first, from the book (review: the rest of its profile was skipped).
        if (!L.dramatisPage(key)) await L.syncDramatis(before, key);
        await L.syncDramatis(L.getRecord(), key, { sections: { [section]: text.trim() } });
        return true;
      }
      const next = field === "name" ? L.renameFace(before, key, text)
        : field === "kind" ? L.setKind(before, key, text)
          : field === "aliases" ? L.setAliases(before, key, text.split(","))
            : field === "lines" ? L.setQuotes(before, key, text.split("\n")) : before;
      if (next === before) return false;
      await L.saveRecord(next);
      // The quote onto the page (a cleared one leaves it), the players' page with it; otherwise the page's head and ledger.
      const q = next.subjects[key].quote ?? "";
      // A page that cannot be written leaves the players' page still to follow (review).
      try {
        if (field === "lines") await L.syncDramatis(next, key, q ? { quote: q } : { clearQuote: true });
        else await L.syncDramatis(next, key);
      } catch (err) { warn(`could not write the entry for ${key}`, err); }
      if (field === "name" || field === "kind" || (field === "lines" && !q)) { try { await L.syncSubject(L.getRecord(), key); } catch (err) { warn("could not write The Lore", err); } }
      return true;
    });
    L.refreshCard?.();
    return changed;
  };

  /** The GM moves a face to a chapter (or Elsewhere, ""); the readers leave it there. */
  L.setChapterNow = (subject, chapter) => L.serial(async () => {
    const record = L.setChapter(L.getRecord(), subject.key, chapter);
    await L.saveRecord(record);
    await L.sortDramatis(record);
    L.refreshCard?.();
  });

  /**
   * A face's picture as a viewer should see it (0.100.0): a masked face the hood; else its own art, then
   * its actor's token art; null when there is none, for initials. `isGM` sees a masked face's real art.
   */
  L.faceArt = (key, { isGM = !!game.user?.isGM, record = L.getRecord() } = {}) => {
    const e = record?.subjects?.[key];
    if (e?.mask?.masked && !e.mask.revealed && !e.mask.showFace && !isGM) return L.SILHOUETTE;
    const own = isGM && e?.mask?.masked ? (e.mask.realImg ?? e.img) : e?.img;
    if (own && !L.isDefaultArt(own) && own !== L.SILHOUETTE) return own;
    const id = String(key ?? "").startsWith("Actor.") ? String(key).slice(6) : null;
    const actor = id ? game.actors?.get?.(id) : null;
    for (const src of [actor?.img, actor?.prototypeToken?.texture?.src]) if (src && !L.isDefaultArt(src)) return src;
    return e?.mask?.masked && !e.mask.revealed && !e.mask.showFace ? L.SILHOUETTE : null;
  };
  /** The name to make initials of, as this viewer knows the face. */
  const faceNameFor = (key, isGM) => { const e = L.getRecord().subjects?.[key]; return !e ? "" : isGM && e.mask?.masked ? (e.mask.realName || e.name) : e.name; };
  /**
   * Every face's picture in a Lorekeeper window dressed after it draws (0.100.0): a stock icon or an empty slot becomes the
   * face's token art, else its initials on a colour. The face is the nearest row's data-key, else the window's own `key`.
   */
  L.dressPortraits = (root, { key: own = null } = {}) => {
    if (!root?.querySelectorAll) return;
    const isGM = !!game.user?.isGM;
    for (const slot of root.querySelectorAll("img, .lk-home-pic > i.fa-user, span.lk-dossier-face, .lk-face > i.fa-user")) {
      if (slot.closest(".chat-message, .lk-mono, [data-lk-dressed]")) continue;
      const isImg = slot.tagName === "IMG";
      // The hood stands for a mask (0.100.0): on a face that is not masked it is only a stand-in, dressed like no art.
      const src = isImg ? slot.getAttribute("src") : "";
      if (isImg && !L.isDefaultArt(src) && src !== L.SILHOUETTE) continue;
      const key = slot.closest("[data-key]")?.dataset.key ?? own;
      if (!key || !L.getRecord().subjects?.[key]) continue;
      const art = L.faceArt(key, { isGM });
      if (art && isImg && art === src) continue;
      if (art) { if (isImg) slot.src = art; else { const img = globalThis.document.createElement("img"); img.src = art; img.alt = ""; img.className = slot.className; slot.replaceWith(img); } continue; }
      const tpl = globalThis.document.createElement("template");
      // The calling's device under the initial (0.181.0): read from the stat block, the mask for a masked face.
      const entry = L.getRecord().subjects[key], masked = !!entry?.mask?.masked && !entry?.mask?.revealed, name = faceNameFor(key, isGM);
      const actor = key.startsWith("Actor.") ? game.actors?.get?.(key.slice(6)) : null;
      let device = "";
      try { device = L.deviceOf?.({ role: masked || !actor ? null : L.composeRole?.(L.statTraits?.(actor, { name }) ?? [], name), masked, isGM }) ?? ""; } catch { device = ""; }
      tpl.innerHTML = L.monogramHtml(name, slot.className, device);
      slot.replaceWith(tpl.content.firstChild);
    }
  };

  /**
   * Masked faces' tokens wear the alias (0.98.0: "mask leak"): every token on every scene, and each actor's
   * prototype token, renamed by L.maskTokenName, its true name kept on a flag for the reveal. The active GM alone writes.
   * The setting off gives every token back the name it had.
   */
  const WORN = "worn";
  L.syncMaskedTokens = async () => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return 0;
    const record = L.getRecord(), on = L.setting("maskTokens") !== false;
    // 1.46.0: a player's token or character never wears a mask's name (one already wearing it gets its own back).
    const entryFor = (actor, actorId) => (on && actor && !L.ownedByPlayer?.(actor) ? record.subjects?.[L.faceKeyOf(actor, actorId)] ?? null : null);
    const flagPath = `flags.${L.ID}.${WORN}`, unset = `flags.${L.ID}.-=${WORN}`;
    const patch = (res) => ({ name: res.name, ...(res.worn ? { [flagPath]: res.worn } : { [unset]: null }) });
    // 1.83.3: asking an unlinked token for its actor builds the whole creature, thousands of them at every GM load. Its face
    // is read from what is saved instead (the token's own flag, else its actor's), and only a token whose name could change
    // is asked: one wearing a name already, or one whose face is masked under an alias.
    const faceSaved = (tok) => {
      const own = tok._source?.delta?.flags?.[L.ID]?.faceOf;
      return (own !== undefined ? own : game.actors?.get?.(tok.actorId)?.flags?.[L.ID]?.faceOf) || `Actor.${tok.actorId}`;
    };
    const mayChange = (tok) => {
      if (tok.actorLink !== false || !tok._source || tok.flags?.[L.ID]?.[WORN]) return true;
      const mask = on ? record.subjects?.[faceSaved(tok)]?.mask : null;
      return !!mask?.masked && !mask.revealed && !!String(mask.alias ?? "").trim();
    };
    let changed = 0;
    for (const scene of game.scenes?.contents ?? []) {
      const updates = [];
      for (const tok of scene.tokens?.contents ?? []) {
        if (!mayChange(tok)) continue;
        const res = L.maskTokenName(entryFor(tok.actor, tok.actorId), tok.name, tok.flags?.[L.ID]?.[WORN] ?? null);
        if (res) updates.push({ _id: tok.id, ...patch(res) });
      }
      // Marked as the sync's own (0.127.0, review), so promptAutoReveal never asks of it.
      if (updates.length) { try { await scene.updateEmbeddedDocuments("Token", updates, { lkMaskSync: true }); changed += updates.length; } catch (err) { warn(`could not rename the masked tokens on ${scene.name}`, err); } }
    }
    for (const actor of game.actors?.contents ?? []) {
      if (actor.type === "character") continue;
      const worn = actor.flags?.[L.ID]?.wornToken ?? null;
      const res = L.maskTokenName(entryFor(actor, actor.id), actor.prototypeToken?.name ?? "", worn);
      if (!res) continue;
      try { await actor.update({ "prototypeToken.name": res.name, ...(res.worn ? { [`flags.${L.ID}.wornToken`]: res.worn } : { [`flags.${L.ID}.-=wornToken`]: null }) }); changed += 1; } catch (err) { warn(`could not rename ${actor.name}'s token`, err); }
    }
    return changed;
  };
  let maskTimer = null;
  L.syncMaskedTokensSoon = () => { clearTimeout(maskTimer); maskTimer = setTimeout(() => { L.syncMaskedTokens().catch((err) => warn("masked tokens", err)); }, 400); };

  /** A masked token's name became visible: ask once whether that is a reveal. */
  L.promptAutoReveal = async (tokenDoc, change = {}, options = {}) => {
    const actor = tokenDoc?.actor;
    // 0.127.0 (review): a rename by syncMaskedTokens is the setting at work (turned off, it gives the real names back), never a reveal.
    if (!actor || options?.lkMaskSync) return;
    // 1.82.1: only a nameplate or a name changed can reveal anyone; a move no longer reads the record for it.
    if (change?.displayName === undefined && typeof change?.name !== "string") return;
    const key = L.faceKeyOf(actor, tokenDoc.actorId ?? actor.id);
    const entry = L.getRecord().subjects[key];
    if (!entry?.mask?.masked || entry.mask.revealed) return;
    // A token wearing the alias shows only the alias (0.98.0): its nameplate turned on reveals nothing.
    const wearsAlias = L.normName(tokenDoc.name) === L.normName(entry.mask.alias);
    const nameShown = change.displayName !== undefined && !L.maskedByToken(change.displayName) && !wearsAlias;
    const renamed = typeof change.name === "string" && L.normName(change.name) === L.normName(actor.name);
    if (!nameShown && !renamed) return;
    const yes = await foundry.applications.api.DialogV2.confirm({
      window: { title: t("LOREKEEPER.Faces.Reveal") },
      content: `<p>${L.escape(t("LOREKEEPER.Reveal.Prompt", { alias: entry.mask.alias, name: entry.mask.realName }))}</p>`,
      rejectClose: false
    });
    if (yes) await L.revealFace({ key, name: entry.mask.realName, img: entry.mask.realImg, kind: entry.kind });
  };

  /** The token HUD's masks button for GMs on NPC tokens: Met, Mask, Reveal. */
  /**
   * 1.16.0 (usability E3, the owner's A): the GM's Lorekeeper buttons on an NPC's HUD fold into one book. A plain click runs the
   * favourite (starred; set from the menu); a right click opens the short menu. Each button keeps its own click: the menu calls it.
   * Players keep their buttons as they are. Off with the client setting hudOneBook.
   */
  L.hudOneBook = (app, html) => {
    if (!game.user?.isGM || L.setting("hudOneBook") === false) return;
    const el = typeof html?.querySelector === "function" ? html : html?.[0];
    if (!el || el.querySelector(".lk-hud-book")) return;
    const buttons = [...el.querySelectorAll(".control-icon")].filter((b) => L.hudBookKey(b.className));
    if (buttons.length < 2) return;
    const found = buttons.map((b) => ({ key: L.hudBookKey(b.className), label: String(b.title || b.dataset?.tooltip || "").replace(/^Lorekeeper:\s*(.)/, (m, c) => c.toUpperCase()), icon: b.querySelector("i")?.className ?? "fa-solid fa-book", active: b.classList.contains("active"), el: b }));
    const { items, fav } = L.hudBookItems(found, { favourite: L.setting("hudFavourite") || "dossier" });
    for (const b of buttons) b.remove();
    const col = el.querySelector(".col.right") ?? el.querySelector(".col.left");
    if (!col) return;
    const book = globalThis.document.createElement("button");
    book.type = "button";
    book.className = "control-icon lk-hud-book";
    book.title = t("LOREKEEPER.HudBook.Title", { fav: fav?.label ?? "" });
    book.innerHTML = '<i class="fa-solid fa-book"></i>';
    const run = (item) => { try { item.el.click(); } catch (err) { warn("hud book", err); } };
    const closeMenu = () => el.querySelector(".lk-hud-book-menu")?.remove();
    const openMenu = () => {
      if (el.querySelector(".lk-hud-book-menu")) return closeMenu();
      const menu = globalThis.document.createElement("div");
      menu.className = "lk-hud-book-menu";
      menu.setAttribute("role", "menu");
      menu.innerHTML = items.map((x, i) => `<div class="lk-hud-book-row${x.fav ? " fav" : ""}" role="none"><button type="button" role="menuitem" data-i="${i}"><i class="${L.escape(x.icon)}"></i> ${L.escape(x.label)}<span class="lk-hud-book-key">${L.escape(x.letter)}</span></button>`
        + `<button type="button" class="lk-hud-book-star" data-star="${i}" title="${L.escape(t("LOREKEEPER.HudBook.Star"))}" aria-label="${L.escape(t("LOREKEEPER.HudBook.Star"))}" aria-pressed="${x.fav}"><i class="fa-${x.fav ? "solid" : "regular"} fa-star"></i></button></div>`).join("");
      menu.addEventListener("click", async (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const star = ev.target.closest("[data-star]");
        if (star) { await game.settings.set(L.ID, "hudFavourite", items[Number(star.dataset.star)].key); closeMenu(); app?.render?.(); return; }
        const pick = ev.target.closest("[data-i]");
        if (pick) { closeMenu(); run(items[Number(pick.dataset.i)]); }
      });
      menu.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape") { closeMenu(); book.focus(); return; }
        const hit = items.find((x) => x.letter && x.letter === ev.key.toUpperCase());
        if (hit) { ev.preventDefault(); closeMenu(); run(hit); }
      });
      col.appendChild(menu);
      // 1.51.0 (found in a rehearsal: on a token low on the screen the menu ran under the hotbar): lifted to stay on screen.
      const box = menu.getBoundingClientRect?.();
      const room = (globalThis.innerHeight || 0) - 8;
      if (box && room > 0 && box.bottom > room) {
        // Measured again after the first lift (a recheck: at the very foot of the screen it still ran 33 px under).
        // The HUD is scaled with the map's zoom, so a pixel of top is not a pixel on screen: corrected until it fits.
        let top = Math.round(room - box.bottom);
        menu.style.top = `${top}px`;
        for (let i = 0; i < 4; i++) {
          const again = menu.getBoundingClientRect?.();
          if (!again || again.bottom <= room) break;
          top -= Math.ceil((again.bottom - room) * Math.max(1, menu.offsetHeight / Math.max(1, again.height))) + 1;
          menu.style.top = `${top}px`;
        }
        const last = menu.getBoundingClientRect?.();
        if (last && last.top < 8) menu.style.top = `${top + Math.ceil(8 - last.top)}px`;
      }
      menu.querySelector("button")?.focus();
    };
    book.addEventListener("click", (ev) => { ev.preventDefault(); if (fav) run(fav); });
    book.addEventListener("contextmenu", (ev) => { ev.preventDefault(); ev.stopPropagation(); openMenu(); });
    col.appendChild(book);
  };
  L.hudMenu = (app, html) => {
    if (!game.user.isGM || !facesOn()) return;
    const tokenDoc = app?.object?.document ?? app?.document ?? null;
    if (!L.isNpcActor(tokenDoc?.actor)) return;
    const el = typeof html?.querySelector === "function" ? html : html?.[0];
    const col = el?.querySelector?.(".col.right");
    if (!col || col.querySelector(".lk-hud")) return;
    // Through globalThis so a harness can hand in a document after the script loaded.
    const button = globalThis.document.createElement("button");
    button.type = "button";
    button.className = "control-icon lk-hud";
    button.title = t("LOREKEEPER.Hud.Title");
    button.innerHTML = '<i class="fa-solid fa-masks-theater"></i>';
    button.addEventListener("click", async (ev) => {
      ev.preventDefault();
      const subject = L.subjectFromToken(tokenDoc);
      if (!subject) return;
      const choice = await foundry.applications.api.DialogV2.wait({
        window: { title: subject.name },
        content: `<p>${L.escape(t("LOREKEEPER.Hud.Hint"))}</p>`,
        buttons: [
          { action: "met", label: t("LOREKEEPER.Faces.Met"), icon: "fa-solid fa-handshake" },
          { action: "mask", label: t("LOREKEEPER.Faces.Mask"), icon: "fa-solid fa-mask" },
          { action: "reveal", label: t("LOREKEEPER.Faces.Reveal"), icon: "fa-solid fa-eye" },
          { action: "mystery", label: t(tokenDoc.actor?.flags?.[L.ID]?.mystery ? "LOREKEEPER.Mystery.Unmark" : "LOREKEEPER.Mystery.Mark"), icon: "fa-solid fa-question" }
        ],
        rejectClose: false
      });
      if (choice === "met") await L.meetNow(subject);
      else if (choice === "mask") await L.maskFaceAsked(subject);
      else if (choice === "reveal") { if (!(await L.revealFace(subject))) ui.notifications.info(t("LOREKEEPER.Faces.NothingToReveal")); }
      else if (choice === "mystery") await L.toggleMysteryActor(tokenDoc.actor);
    });
    col.appendChild(button);
    // The Lore button: the card on the Scene tab, this face's row picked.
    const lore = globalThis.document.createElement("button");
    lore.type = "button";
    lore.className = "control-icon lk-hud-lore";
    lore.title = t("LOREKEEPER.Hud.Lore");
    lore.innerHTML = '<i class="fa-solid fa-book-open-reader"></i>';
    lore.addEventListener("click", (ev) => {
      ev.preventDefault();
      const subject = L.subjectFromToken(tokenDoc);
      if (subject) L.openCard({ tab: "scene", key: subject.key });
    });
    col.appendChild(lore);
  };

  // ---- Lore written from a face's dossier (0.60.0: "A and C") ----
  /** The GM's lore journal: GM only, flagged, and one of the sources, so the pages in it are read. */
  L.ownLoreJournal = async ({ create = false } = {}) => {
    let j = game.journal?.find?.((x) => x.getFlag?.(L.ID, "ownLore")) ?? null;
    // Into the sources once, when made (review, 0.61.0): a GM who unticks it is never ticked again by writing lore.
    let made = false;
    if (!j && create && game.user?.isGM) { j = await JournalEntry.create({ name: t("LOREKEEPER.WriteLore.Journal"), ownership: { default: 0 }, flags: { [L.ID]: { ownLore: true } } }); made = true; }
    if (j && made) {
      const src = L.setting("sources") ?? [];
      if (!src.some((s) => s.type === "journal" && s.id === j.id)) await L.setSources([...src, { type: "journal", id: j.id }], { chosen: false });
    }
    return j;
  };
  /** The page written for one face in that journal, or null. */
  L.ownLorePage = (journal, key) => (journal?.pages?.contents ?? []).find((p) => p.getFlag?.(L.ID, "writtenFor") === key) ?? null;
  const faceName = (key) => { const e = L.getRecord().subjects?.[key]; return e ? (e.mask?.realName || e.name || "") : ""; };
  /** A face's page written (or made) in the GM's lore journal, the sources read again so the next roll reads it. */
  L.saveOwnLore = async (key, html) => {
    if (!game.user?.isGM || !L.getRecord().subjects?.[key]) return null;
    const journal = await L.ownLoreJournal({ create: true });
    if (!journal) return null;
    let page = L.ownLorePage(journal, key);
    if (page) await page.update({ "text.content": html });
    else [page] = await journal.createEmbeddedDocuments("JournalEntryPage", [{ name: faceName(key), type: "text", text: { content: html, format: 1 }, flags: { [L.ID]: { writtenFor: key } } }]);
    L.invalidateSources();
    await L.loadSourcePages();
    // Said when rolls will not read it: Your lore unticked in Lore sources (review).
    if (page && !L.sourcePages().some((p) => p.uuid === page.uuid)) ui.notifications?.info?.(t("LOREKEEPER.WriteLore.NotSource"));
    L.refreshDossiers?.();
    return page ?? null;
  };
  /** Foundry's own editor on the face's page; a new page starts from the template that says how it reads (C). */
  L.editLoreInFoundry = async (key) => {
    if (!game.user?.isGM) return null;
    const journal = await L.ownLoreJournal({ create: true });
    const page = L.ownLorePage(journal, key) ?? (await L.saveOwnLore(key, L.loreTemplateHtml({ name: faceName(key), dcs: L.dcsSetting(), t })));
    page?.sheet?.render?.({ force: true });
    return page;
  };

  // The writing window (A): one per face; what is typed is saved on Save, on close, and before Edit in Foundry.
  let LoreWriter = null;
  const loreWriters = new Map();
  const loreWriterClass = () => (LoreWriter ??= class LorekeeperLoreWriter extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { tag: "div", classes: ["lorekeeper", "lorekeeper-lore-writer"],
      window: { title: "LOREKEEPER.WriteLore.Write", icon: "fa-solid fa-pen-nib", resizable: true }, position: { width: 600, height: 660 } };
    constructor(key) { super({ id: `the-lorekeeper-lore-writer-${L.slug(key)}` }); this.key = key; this.pending = null; this.seed = null; }
    get title() { return t("LOREKEEPER.WriteLore.TitleFor", { name: faceName(this.key) }); }
    async saveIfDirty() { const p = this.pending; this.pending = null; return p ? p() : false; }
    async close(options) { if (this.richTyped?.()) ui.notifications?.warn?.(t("LOREKEEPER.WriteLore.RichNotSaved")); try { await this.saveIfDirty(); } catch (err) { warn("lore writer", err); } loreWriters.delete(this.key); return super.close(options); }
    async _renderHTML() {
      const page = L.ownLorePage(await L.ownLoreJournal(), this.key);
      const html = page?.text?.content ?? "";
      // The page as this window opened it: a save over words written since asks first (review, 0.60.0).
      this.loaded = html;
      this.rich = L.lorePageIsRich(html);
      const subject = L.recordSubject?.(this.key);
      const other = subject ? L.matchPages(subject, L.sourcePages()).find((p) => p.writtenFor !== this.key && !L.isHarvestPage({ journalName: p.journalName })) : null;
      // Make it mine (0.123.0) opens the window on its own words: the page as it was is what counts as unchanged, so they are kept.
      this.startProse = L.lorePageToProse(html);
      const prose = this.seed ?? this.startProse;
      this.seed = null;
      return L.loreWriterHtml({ name: faceName(this.key), prose, rich: this.rich, readFrom: !page && other ? `${L.displayName(other.name)} (${other.journalName})` : null,
        dcs: L.dcsSetting(), extraSecret: L.extraSecret(), t });
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      const q = (s) => content.querySelector(s);
      const area = q('[data-lk-lw="prose"]'), start = this.startProse ?? area?.value ?? "", key = this.key, rich = this.rich, loaded = this.loaded;
      const dirty = () => !!area && area.value !== start;
      // Typing on a rich page is never saved by a close: said when the window closes with some (data audit).
      this.richTyped = () => rich && dirty();
      // The page changed since this window opened (Foundry's editor, another GM): asked before writing over it.
      const fresh = async () => {
        const now = L.ownLorePage(await L.ownLoreJournal(), key)?.text?.content ?? "";
        if (now === loaded) return true;
        return !!(await foundry.applications.api.DialogV2.confirm({ window: { title: faceName(key) }, rejectClose: false, content: `<p>${L.escape(t("LOREKEEPER.WriteLore.Changed", { name: faceName(key) }))}</p>` }));
      };
      // A rich page is never flattened by a close: only Save, which asks first.
      this.pending = async () => (dirty() && !rich && (await fresh()) ? !!(await L.saveOwnLore(key, L.loreProseToHtml(area.value))) : false);
      const go = (el, type, fn) => el?.addEventListener(type, () => Promise.resolve(fn()).catch((err) => warn("lore writer", err)));
      go(area, "input", () => { const p = q("[data-lk-lw-preview]"); if (p) p.innerHTML = L.loreWriterPreview(area.value, { dcs: L.dcsSetting(), extraSecret: L.extraSecret(), t }); });
      go(q('[data-lk-lw="save"]'), "click", async () => {
        if (!dirty()) return;
        if (rich && !(await foundry.applications.api.DialogV2.confirm({ window: { title: faceName(key) }, rejectClose: false, content: `<p>${L.escape(t("LOREKEEPER.WriteLore.RichAsk", { name: faceName(key) }))}</p>` }))) return;
        if (!(await fresh())) return;
        this.pending = null;
        // Kept on screen when nothing was saved (the face merged away meanwhile): the words are not lost to a redraw.
        if (await L.saveOwnLore(key, L.loreProseToHtml(area.value))) { ui.notifications?.info?.(t("LOREKEEPER.WriteLore.Saved", { name: faceName(key) })); this.render(); } else ui.notifications?.warn?.(t("LOREKEEPER.WriteLore.NotSaved"));
      });
      // Then the window opens on the page again, so what is typed next is kept (review); a rich page's typing is said lost.
      go(q('[data-lk-lw="foundry"]'), "click", async () => { if (rich && dirty()) ui.notifications?.warn?.(t("LOREKEEPER.WriteLore.RichNotSaved")); await this.saveIfDirty(); await L.editLoreInFoundry(key); this.render(); });
    }
  });
  /** The writing window on one face's page (Write lore on the dossier). */
  L.openLoreWriter = async (key, { seed = null } = {}) => {
    if (!game.user?.isGM || !L.getRecord().subjects?.[key]) return null;
    let w = loreWriters.get(key);
    if (!w) { w = new (loreWriterClass())(key); loreWriters.set(key, w); }
    // Opened again: what is typed is saved first (data audit), as the voice writer does.
    else await w.saveIfDirty();
    if (seed != null) w.seed = String(seed);
    w.render({ force: true });
    return w;
  };

  // ---- An undo for every tool that rewrites the record (0.61.0: "Lets do them all", item 2) ----
  // Each keeps the record as it found it, if it changed anything; one run inside another ({ backup: false } last: the fill
  // offered after Read the chapters, the merges inside a fold) keeps the outer one's backup, so one restore undoes it all.
  // A merge or fold rewrites the kept face's Dramatis page: its words before are kept too (final review). Ties and factions,
  // confirmed a row at a time, keep one backup for a stretch of ten minutes, not one a row (final review: five confirms pushed a
  // Merge's backup out of the ring); restoring it undoes the whole stretch.
  const STRETCH_MS = 10 * 60 * 1000;
  const sameStretch = (tool) => {
    const top = Array.isArray(L.rehearsalBackups) ? L.rehearsalBackups[0] : L.backupList()[0];
    return !!top && top.tool === tool && Date.now() - Date.parse(top.at) < STRETCH_MS;
  };
  for (const [name, tool, opts = {}] of [["prepareCast", "LOREKEEPER.Faces.ReadBooks"], ["backfillChat", "LOREKEEPER.Faces.ReadChat"], ["fillProfiles", "LOREKEEPER.Fill.Button"],
    ["applyStory", "LOREKEEPER.Story.Button"], ["mergeFacesNow", "LOREKEEPER.Merge.Button", { edits: true }], ["foldFacesNow", "LOREKEEPER.Fold.Button", { edits: true }],
    // And the other tools that rewrite the record (review): Read profiles from text, and Ties and factions' Confirm all and Make.
    ["importProfiles", "LOREKEEPER.Import.Button"], ["applySuggestionsNow", "LOREKEEPER.Review.Title", { stretch: true }], ["makeStarterFactionsNow", "LOREKEEPER.Review.Title", { stretch: true }],
    // With the Dramatis pages it rewrites (review: a restore put the chapters back and left the pages saying Elsewhere).
    ["tidyChaptersNow", "LOREKEEPER.Faces.TidyChapters", { edits: true }],
    // A chapter moved to Elsewhere from the Faces tab (0.64.0), with the pages it rewrites.
    ["chapterToElsewhereNow", "LOREKEEPER.Faces.ChapterToElsewhere", { edits: true }]]) {
    const inner = L[name];
    L[name] = async (...args) => {
      if (args.at(-1)?.backup === false) return inner(...args);
      if (opts.stretch && sameStretch(tool)) return inner(...args);
      // Taken in turn (review): after any write already waiting, so it is the record the tool itself finds.
      const kept = await L.serial(async () => L.backupIfChanged(tool, { edits: !!opts.edits }));
      try { return await inner(...args); } finally { await kept(); }
    };
  }
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/faces-world.js");
