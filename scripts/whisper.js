globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The whisper card in the Skald's voice, and the send path: record first,
// then the page, then the chat card, then the popup. Each step after the
// record is wrapped on its own, so a failing popup or chat never loses what
// the party learned.
(() => {
  const L = globalThis.Lorekeeper;

  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const gmIds = () => game.users.filter((u) => u.isGM).map((u) => u.id);
  const activePlayerIds = () => game.users.filter((u) => !u.isGM && u.active).map((u) => u.id);
  const warn = (what, err) => console.warn(`${L.ID} | ${what}`, err);
  // The opening lines heard this session (0.140.0), on the GM's screen that writes the whispers: new when the session number moves on.
  const heard = { session: null, lines: new Set() };
  L.openerHeard = () => {
    let n = null;
    try { n = L.sessionNumberNow?.() ?? null; } catch { n = null; }
    if (heard.session !== n) { heard.session = n; heard.lines = new Set(); }
    return heard.lines;
  };

  /**
   * @param {{subjectName: string, bands: Array<{band: string, texts: string[]}>, opener: string, pageUuid: string|null, t: Function}} args
   * @returns {string} HTML
   */
  L.whisperHtml = ({ subjectName, bands, opener, pageUuid, intro = null, lead = [], extra = [], notes = [], plain = false, tiers = null, fold = false, face = null, kind = "People", words = null, toldBy = lead?.toldBy ?? null, t: tr }) => {
    // A beast's band words where the world gives beasts their own (0.101.0).
    const tierWord = (b) => L.bandName?.(b, { kind, words, t: tr }) ?? tr(`LOREKEEPER.Tier.${b}`);
    const bandHead = (b) => L.bandName?.(b, { kind, words, t: tr, heading: true }) ?? tr(`LOREKEEPER.Glimpse.Band.${b}`);
    const parts = ['<div class="lk-whisper">'];
    // Who it is about, the band it reached and how far along the party is (0.96.0): a reveal's head.
    if (face) {
      const band = face.band ? `<span class="lk-wf-band lk-tier-${L.escape(face.band)}">${L.escape(tierWord(face.band))}</span>` : "";
      const pips = face.total ? `<span class="lk-wf-pips" aria-label="${L.escape(tr("LOREKEEPER.Hub.PipsLabel", { known: face.known, total: face.total }))}">${Array.from({ length: Math.min(face.total, 8) }, (_, i) => `<i class="lk-wf-pip lk-tier-${L.escape(face.band)}${i < face.known ? " on" : ""}"></i>`).join("")}</span>` : "";
      // A size-up's head says how dangerous it is too (0.97.0).
      const danger = face.danger ? `<span class="lk-wf-danger lk-danger-${L.escape(face.dangerWord ?? "")}">${L.escape(face.danger)}</span>` : "";
      const look = face.look ? `<span class="lk-wf-look">${L.escape(face.look)}</span>` : "";
      parts.push(`<div class="lk-whisper-face">${face.img ? `<img class="lk-wf-img" src="${L.escape(face.img)}" alt="" />` : L.monogramHtml ? L.monogramHtml(face.name, "lk-wf-mono") : ""}<span class="lk-wf-who"><b>${L.escape(face.name)}</b>${look}<span class="lk-wf-line">${band}${pips}${danger}</span></span></div>`);
    }
    if (opener) parts.push(`<p class="lk-opener">${L.escape(opener)}</p>`);
    if (intro) parts.push(`<p class="lk-glimpse">${L.escape(intro)}</p>`);
    // How deep the read went: the folk, the hunters, the few; earned now, already known, or still locked.
    if (tiers) parts.push(`<div class="lk-tiers">${L.BANDS.map((b) => `<span class="lk-tier lk-tier-${b} ${tiers[b]}" title="${L.escape(tr(`LOREKEEPER.Tier.State.${tiers[b] === "earned" ? "earnedNow" : tiers[b]}`))}"><i>${tiers[b] === "locked" ? "◇" : "◆"}</i>${L.escape(tr(`LOREKEEPER.Tier.${b}`))}</span>`).join("")}</div>`);
    // What the reader saw for themselves comes before what they remember.
    // 1.47.0: with more than one Size Up voice on, a small line names who tells it.
    if ((lead?.length || extra?.length) && toldBy) parts.push(`<p class="lk-told-by">${L.escape(tr("LOREKEEPER.SizeLib.ToldBy", { name: toldBy }))}</p>`);
    if (lead?.length) parts.push(`<ul class="lk-observed">${lead.map((l) => `<li>${L.escape(l)}</li>`).join("")}</ul>`);
    // A size-up names its bands in plain words ("What the folk say"); other whispers keep the Skald's heading.
    const heading = (band) => (plain ? bandHead(band) : tr("LOREKEEPER.Whisper.HeadingTier", { subject: subjectName, tier: bandHead(band) }));
    const bandHtml = ({ band, texts }) => `<h4>${L.escape(heading(band))}</h4>${(texts ?? []).map((text) => `<p>${L.escape(text)}</p>`).join("")}`;
    const list = bands ?? [];
    // Several tiers learned at once : the deepest stays open, the rest fold into one
    // line a click opens. The slip and The Lore keep the whole text.
    if (fold && list.length > 1) {
      parts.push(bandHtml(list.at(-1)));
      const rest = list.slice(0, -1);
      parts.push(`<details class="lk-whisper-more"><summary>${L.escape(tr("LOREKEEPER.Whisper.AlsoLearned", { list: rest.map((b) => heading(b.band)).join(", ") }))}</summary>${rest.length === 1 ? (rest[0].texts ?? []).map((text) => `<p>${L.escape(text)}</p>`).join("") : rest.map(bandHtml).join("")}</details>`);
    } else for (const b of list) parts.push(bandHtml(b));
    // A size-up's fight notes as one short list (0.97.0); other whispers keep a line each.
    if (plain && face && (extra ?? []).length > 1) parts.push(`<ul class="lk-fight-list">${extra.map((line) => `<li>${L.escape(line)}</li>`).join("")}</ul>`);
    else for (const line of extra ?? []) parts.push(`<p class="lk-fight">${L.escape(line)}</p>`);
    // Another module's lines (the Grand Bazaar's), already html, after this module's own.
    for (const note of notes ?? []) parts.push(`<div class="lk-note">${note}</div>`);
    if (pageUuid) parts.push(`<p class="lk-link">@UUID[${pageUuid}]{${tr("LOREKEEPER.Whisper.Page")}}</p>`);
    parts.push("</div>");
    return parts.join("");
  };

  // Built literally: ChatMessage.getSpeaker would attach the GM's selected token, and dnd5e would then paint that actor's portrait on the card.
  const speaker = () => ({ alias: t("LOREKEEPER.Title"), scene: null, actor: null, token: null });
  L.speaker = speaker;

  // Every act that reads the record, changes it and saves it runs through one
  // chain, so two hooks firing together cannot both read the same stale record.
  let chain = Promise.resolve();
  L.serial = (fn) => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => {});
    return run;
  };

  /**
   * 0.127.0 (review): a player's roll or word that only the GM's client answers reaches no one while no Gamemaster is connected.
   * True then, with a warning; the caller sends and rolls nothing. A GM's own client always has one.
   */
  /** Words put back in the chat box after Foundry empties it (0.130.0): only when the box is still empty. */
  L.putBackInChat = (text, { wait = 60 } = {}) => setTimeout(() => {
    const box = document.querySelector?.("#chat-message") ?? ui.chat?.element?.querySelector?.("textarea");
    if (box && !box.value) { box.value = text; box.focus?.(); }
  }, wait);
  L.noGMHere = (key = "LOREKEEPER.NoGM.Send") => {
    if (game.user?.isGM || game.users?.activeGM) return false;
    ui.notifications?.warn?.(t(key));
    return true;
  };

  /**
   * Reveal bands to players. `texts` holds only the bands being sent now.
   * @param {{row: object|null, subject: object, texts: object, skill: string, mode: "roller"|"all"|"public", userIds: string[], sourceUuid: string|null}} args
   */
  L.sendReveal = ({ row = null, subject, texts, replace = [], skill, voice = null, mode = "roller", userIds = [], sourceUuid = null, intro = null, lead = [], extra = [], plain = false, withOpener = true, tiers = null, shown = null, notes = [], partial = null, totals = null, look = null, how = "lore" }) => L.serial(async () => {
    const toldBy = lead?.toldBy ?? null;
    const sent = L.BANDS.filter((b) => Array.isArray(texts?.[b]) && texts[b].length);
    if (!sent.length) return;
    const stamp = L.stampDate();
    const by = { userId: row?.userId ?? game.user?.id ?? null, actorName: row?.actorName ?? "" };
    // Knowledge that stays with whoever rolled (0.46.0, an option): a roller's whisper is theirs until they share it.
    const privateTo = L.privateRecipient({ mode, on: !!L.setting("privateKnowledge"), userIds, gmIds: gmIds() });
    // `how` (0.132.0): how it reached them, for a planted secret it ticks (lore, read, ask, told).
    const record = L.reveal(L.getRecord(), { subject, texts, by, at: stamp.at, gameDate: stamp.gameDate, sourceUuid, privateTo, replace, partial, totals, how });
    await L.saveRecord(record);

    let page = null;
    try {
      page = await L.syncSubject(record, subject.key);
    } catch (err) {
      warn("could not write The Lore", err);
    }

    try {
      // 0.140.0: the deepest tier sent picks the tier's lines; a line heard this session is passed over; a hero with lines of
      // their own speaks one now and then (Settings, What players learn, Hero lines).
      // 0.186.0: where the campaign's villain tells it (Vecna, in Eve of Ruin), every whisper opens in his words, an Insight read
      // of a person in his lines for reading people, and no hero's own line is put before his.
      const loc = (k) => game.i18n.localize(k), teller = L.tellerSet?.(loc) ?? null;
      const band = sent[sent.length - 1], used = L.openerHeard();
      let spoken = voice ?? skill;
      if (teller && how === "read") spoken = "ins";
      let opener = null;
      // A read told by the campaign's villain (0.185.0, Vecna in Eve of Ruin) opens in his words, never the campaign's or a hero's.
      if (withOpener && !(lead?.teller && lead?.sure)) {
        // A hero's own line still speaks under a narrator (1.5.0); only a campaign's villain keeps the opening to himself.
        if (!teller || !L.campaignTellerNow?.()) try { opener = L.heroOpenerNow?.({ row, skill: spoken, key: subject.key, band, used }) ?? null; } catch (err) { warn("hero lines", err); }
        opener ||= teller
          ? L.opener(spoken, band, subject.key, L.openerPool(spoken, loc, { set: teller, band }), { used })
          : L.opener(spoken, band, subject.key, L.openerPool(spoken, (k) => game.i18n.localize(k), { set: L.openerSetNow?.() ?? "norse", band }), { used });
        if (opener) used.add(opener);
      }
      // Two openings would say the same (0.170.0): a voiced read's own line of how sure the roll is gives way to the opener.
      if (opener && lead?.sure) lead = lead.filter((l) => l !== lead.sure);
      // 1.47.0: who tells it stays with the lines however they were cut.
      if (toldBy && Array.isArray(lead) && !Object.hasOwn(lead, "toldBy")) Object.defineProperty(lead, "toldBy", { value: toldBy });
      // The record's name, so a masked subject is whispered under its alias.
      const subjectName = L.cardName(subject, record.subjects[subject.key]);
      // A short read shows only what it was given to show; the record, the page and the slip keep the whole text.
      const showBands = shown ? L.BANDS.filter((b) => shown[b]?.length).map((band) => ({ band, texts: shown[band] })) : sent.map((band) => ({ band, texts: texts[band] }));
      if (subject.saidAs) for (const b of showBands) b.texts = b.texts.map((x) => L.kindSaidAs(x, subject.saidAs));
      // A private tier is not on the party's page yet: no link to it, and a word that it is theirs alone.
      // The face's head (0.96.0, D1): its portrait as the players see it, the deepest band sent, that band's clues known of all.
      const entry = record.subjects[subject.key];
      const deepest = sent[sent.length - 1];
      const count = L.clueCount?.(entry, { viewerId: by.userId })?.per?.find((x) => x.band === deepest) ?? null;
      const face = { name: subjectName, img: (L.faceArt?.(subject.key, { isGM: false, record }) ?? (L.isDefaultArt?.(entry?.img) ? null : entry?.img)) ?? null, band: deepest, known: count?.known ?? 0, total: count?.total ?? 0, ...(look ?? {}) };
      const content = L.whisperHtml({ kind: subject.kind ?? entry?.kind ?? "People", words: L.bandWordsNow?.() ?? null, face, subjectName, bands: showBands, opener, pageUuid: privateTo ? null : (page?.uuid ?? null), intro, lead, extra, notes: privateTo ? [...notes, `<p class="lk-private">${L.escape(t("LOREKEEPER.Share.Private"))}</p>`] : notes, plain, tiers, fold: true, t });
      const data = { content, speaker: speaker(), flags: { [L.ID]: { reveal: { key: subject.key, bands: sent, ...(privateTo ? { privateTo } : {}) } } } };
      if (mode !== "public") data.whisper = [...new Set([...userIds, ...gmIds()])];
      await ChatMessage.create(data);
    } catch (err) {
      warn("could not send the whisper", err);
    }

    if (page && L.setting("popup") && !privateTo) {
      const users = mode === "public" ? activePlayerIds() : userIds;
      // The player gets a slip of what was just learned beside the chat, not the whole Lore journal; the full page is one press away.
      if (users.length) L.showSlip({ page, name: L.cardName(subject, record.subjects[subject.key]), img: record.subjects[subject.key]?.img ?? null, bands: sent.map((band) => ({ band, texts: texts[band] })), tiers, users, notes });
    }
    // Ties a good read can turn up (1.7.0, the owner's pick 2B): the GM is offered this face's untold ties; nothing goes out by itself.
    if (row && how !== "told" && (sent.includes("learned") || sent.includes("secret"))) {
      try { await L.offerEarnedTies?.({ key: subject.key, band: sent.includes("secret") ? "secret" : "learned", character: row.actorName ?? "", userId: row.userId ?? null }); } catch (err) { warn("ties a read could turn up", err); }
    }
  });

  /** A private whisper carries Share with the party, for its learner (and the GM) while they still hold it alone. */
  L.decorateShare = (message, html) => {
    const r = message?.flags?.[L.ID]?.reveal;
    if (!r?.privateTo || !r.key) return;
    if (!game.user?.isGM && game.user?.id !== r.privateTo) return;
    // A read sent before its save (0.127.0, review): Share until a Size Up stamp on the face is as new as it.
    const pending = !!r.reads && !Object.values(L.getRecord().subjects?.[r.key]?.sizedUp ?? {}).some((at) => String(at) >= r.reads);
    if (!pending && !L.privateBandsOf(L.getRecord(), r.key, r.privateTo).length && !L.hasPrivateFactions?.(L.getRecord(), r.key, r.privateTo) && !L.privateReadsOf?.(L.getRecord(), r.key, r.privateTo).length) return;
    const el = html instanceof HTMLElement ? html : html?.[0];
    if (!el || el.querySelector(".lk-share-button")) return;
    (el.querySelector(".message-content") ?? el).insertAdjacentHTML("beforeend", `<button type="button" class="lk-share-button" data-lk-share="${L.escape(r.key)}"><i class="fa-solid fa-people-group"></i> ${L.escape(t("LOREKEEPER.Share.Button"))}</button>`);
    const button = el.querySelector(".lk-share-button");
    // With no GM to share it the button stays, to press again once one joins (0.127.0, review).
    button?.addEventListener("click", async () => { if (L.noGMHere()) return; button.disabled = true; await L.shareNow(r.key, r.privateTo); button.remove(); });
  };

  /** Share: the GM writes it; a player's press travels to the GM, who knows the sender. */
  L.shareNow = async (key, userId) => {
    if (game.user?.isGM) return L.shareKnowledge(key, userId);
    // 0.127.0 (review): no GM to share it, so not "Shared"; it stays private, to share again once one joins.
    if (L.noGMHere()) return false;
    try { L.sendToGM({ type: "share", key }); } catch (err) { warn("could not share", err); }
    ui.notifications?.info?.(t("LOREKEEPER.Share.Done"));
    return null;
  };
  L.onShareSocket = (data, senderId) => {
    if (data?.type !== "share" || !senderId || !game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf) || !L.gmHeard(data, senderId)) return;
    L.shareKnowledge(data.key, senderId).catch((err) => warn("could not share", err));
  };
  /** A learner's private tiers of a face become the party's: The Lore gets them, and a line says who told. */
  /**
   * A read being saved holds its face (final review): a Share pressed on its whisper before the save waits for it, so the read is
   * there to share. Let go when saved, or after 30 s if the save never comes.
   */
  const readsBeingSaved = new Map();
  L.holdRead = (key) => {
    let release = null;
    const held = new Promise((r) => { release = r; });
    readsBeingSaved.set(key, held);
    const done = () => { if (readsBeingSaved.get(key) === held) readsBeingSaved.delete(key); release(); };
    setTimeout(done, 30000)?.unref?.();
    return done;
  };
  L.shareKnowledge = async (key, userId) => { await readsBeingSaved.get(key); return L.shareKnowledgeNow(key, userId); };
  L.shareKnowledgeNow = (key, userId) => L.serial(async () => {
    const before = L.getRecord();
    const record = L.shareRecord(before, key, userId);
    if (record === before) return false;
    await L.saveRecord(record);
    try { await L.syncSubject(record, key); } catch (err) { warn("could not write The Lore", err); }
    const who = game.users?.get?.(userId)?.character?.name || game.users?.get?.(userId)?.name || "";
    try { await ChatMessage.create({ content: `<div class="lk-whisper"><p class="lk-opener">${L.escape(t("LOREKEEPER.Share.Line", { name: who, subject: record.subjects[key]?.name ?? "" }))}</p></div>`, speaker: speaker() }); } catch (err) { warn("could not post the share", err); }
    return true;
  });

  /** "Nothing comes to mind", so the roller is not left waiting. Writes nothing. */
  L.sendNothing = async (row) => {
    if (!row?.userId) return;
    try {
      await ChatMessage.create({ content: `<div class="lk-whisper"><p class="lk-opener">${L.escape(t("LOREKEEPER.Nothing"))}</p></div>`, speaker: speaker(), whisper: [...new Set([row.userId, ...gmIds()])] });
    } catch (err) {
      warn("could not send the whisper", err);
    }
  };

  /** What befell a subject, in the GM's words. The one entry point Faces will call. */
  L.addBefell = (subject, text) => L.serial(async () => {
    const line = String(text ?? "").trim();
    if (!line || !subject?.key) return;
    const stamp = L.stampDate();
    const record = L.addBefellEntry(L.getRecord(), subject, { text: line, at: stamp.at, gameDate: stamp.gameDate, by: game.user?.id ?? null });
    await L.saveRecord(record);
    try {
      await L.syncSubject(record, subject.key);
    } catch (err) {
      warn("could not write The Lore", err);
    }
  });
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/whisper.js");
