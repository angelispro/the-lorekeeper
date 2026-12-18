globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The GM's night view, the current chapter, and handouts: the world side.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const warn = (what, err) => console.warn(`${L.ID} | ${what}`, err);
  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

  /** The scene's faces, as the Scene tab gathers them: tokens on the map, then faces the scene's pages, pins and the last hour of chat refer to. */
  L.gatherScene = (scene) => {
    if (!scene) return { rows: [], sceneName: "", sceneId: null, chapter: "" };
    const record = L.getRecord();
    const tokens = scene.tokens?.contents ?? [];
    const partyTokens = tokens.filter((tk) => tk.actor?.type === "character" || tk.actor?.hasPlayerOwner);
    const roots = L.sourceRoots?.() ?? [];
    const entryPage = scene.journalEntryPage ? scene.journal?.pages?.get?.(scene.journalEntryPage) ?? null : null;
    const entryPages = entryPage ? [entryPage] : (scene.journal?.pages?.contents ?? []);
    const pageOf = (p) => ({ uuid: p.uuid, name: p.name, journalName: p.parent?.name ?? "", folderName: p.parent?.folder?.name ?? "", html: p.text?.content ?? "" });
    const entryText = entryPages.map((p) => p.text?.content ?? "").join("\n");
    const pinnedTexts = (scene.notes?.contents ?? []).map((n) => n.page?.text?.content ?? "").filter(Boolean);
    const chapter = L.sceneChapter({ entryPages: entryPages.map(pageOf), folderName: scene.folder?.name ?? "", chapters: L.chaptersOf(record), roots });
    const keyOfSpeaker = (m) => {
      const tk = m.speaker?.scene && m.speaker?.token ? game.scenes?.get?.(m.speaker.scene)?.tokens?.get?.(m.speaker.token) : null;
      const subject = tk ? L.subjectFromToken(tk) : m.speaker?.actor ? L.subjectFromActor(game.actors?.get?.(m.speaker.actor) ?? { id: m.speaker.actor }) : null;
      return subject?.key ?? null;
    };
    const now = Date.now();
    const messages = (game.messages?.contents ?? []).filter((m) => Number(m.timestamp) > now - 60 * 60 * 1000).map((m) => ({ at: Number(m.timestamp), content: m.content ?? "", speakerKey: keyOfSpeaker(m) }));
    const references = L.sceneReferences({ record, entryText, pinnedTexts, chapter, messages, now });
    return { rows: L.sceneRows({ record, tokens, partyTokens, gridSize: scene.grid?.size ?? 100, references }), sceneName: scene.name ?? "", sceneId: scene.id ?? null, chapter };
  };

  /**
   * The current chapter (1.15.0, usability C5): a chapter the GM pinned, else the chapter of the scene the players are on (its
   * entry page's, else its folder's), so nobody has to set it every night. The setting holds only the pin; empty follows the scene.
   */
  L.chapterPin = () => String(L.setting("currentChapter") ?? "");
  L.sceneChapterOf = (scene) => {
    if (!scene) return "";
    try {
      const roots = L.sourceRoots?.() ?? [];
      const entryPage = scene.journalEntryPage ? scene.journal?.pages?.get?.(scene.journalEntryPage) ?? null : null;
      const entryPages = entryPage ? [entryPage] : (scene.journal?.pages?.contents ?? []);
      const pageOf = (p) => ({ uuid: p.uuid, name: p.name, journalName: p.parent?.name ?? "", folderName: p.parent?.folder?.name ?? "", html: p.text?.content ?? "" });
      return L.sceneChapter({ entryPages: entryPages.map(pageOf), folderName: scene.folder?.name ?? "", chapters: L.chaptersOf(L.getRecord()), roots }) || "";
    } catch (err) { warn("scene chapter", err); return ""; }
  };
  /** The scene the party is on: the active one, else the one this client views. */
  L.partySceneNow = () => game.scenes?.active ?? globalThis.canvas?.scene ?? game.scenes?.current ?? null;
  L.sceneChapterNow = () => L.sceneChapterOf(L.partySceneNow());
  L.currentChapter = () => L.chapterPin() || L.sceneChapterNow();
  /** Pin a chapter; "" follows the scene again. */
  L.setCurrentChapter = async (chapter) => { await game.settings.set(L.ID, "currentChapter", String(chapter ?? "")); L.refreshNight?.(); L.refreshCard?.(); };

  // 1.15.0 (C5): a new scene in another chapter while one is pinned asks the GM once a scene a session: move, or keep the pin.
  const chapterAsked = new Set();
  L.askChapterMoveNow = async (scene = L.partySceneNow()) => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf) || !scene) return null;
    const ask = L.chapterMoveAsk({ pin: L.chapterPin(), sceneChapter: L.sceneChapterOf(scene), sceneId: scene.id, asked: chapterAsked });
    if (!ask) return null;
    chapterAsked.add(scene.id);
    const content = `<div class="lk-chapter-ask"><p>${L.escape(t("LOREKEEPER.ChapterFollow.Ask", { scene: scene.name ?? "", chapter: ask.to, pin: ask.from }))}</p>`
      + `<p><button type="button" data-lk-chapter="move" data-chapter="${L.escape(ask.to)}">${L.escape(t("LOREKEEPER.ChapterFollow.Move", { chapter: ask.to }))}</button> `
      + `<button type="button" data-lk-chapter="follow">${L.escape(t("LOREKEEPER.ChapterFollow.Follow"))}</button> `
      + `<button type="button" data-lk-chapter="keep">${L.escape(t("LOREKEEPER.ChapterFollow.Keep", { chapter: ask.from }))}</button></p></div>`;
    return ChatMessage.create({ content, whisper: (game.users?.filter?.((u) => u.isGM) ?? []).map((u) => u.id), speaker: { alias: "Lorekeeper" }, flags: { [L.ID]: { chapterAsk: { sceneId: scene.id, to: ask.to } } } });
  };
  Hooks.on("updateScene", (scene, changes) => { if (changes?.active === true) { L.refreshCard?.(); L.refreshNight?.(); L.askChapterMoveNow(scene).catch((err) => warn("chapter ask", err)); } });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    if (!message?.flags?.[L.ID]?.chapterAsk || !game.user?.isGM) return;
    html?.querySelectorAll?.("[data-lk-chapter]")?.forEach((b) => b.addEventListener("click", async (ev) => {
      ev.preventDefault();
      const what = b.dataset.lkChapter;
      if (what === "move") await L.setCurrentChapter(b.dataset.chapter ?? "");
      else if (what === "follow") await L.setCurrentChapter("");
      try { await message.delete(); } catch (err) { warn("chapter ask", err); }
    }));
  });

  const fightIdOf = (scene) => {
    const combats = [game.combat, ...(game.combats?.contents ?? [])].filter(Boolean);
    return combats.find((c) => c.started !== false && (!scene || c.scene?.id === scene.id || !c.scene))?.id ?? null;
  };

  let instance = null;
  class LorekeeperNight extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-lorekeeper-night", tag: "div", classes: ["lorekeeper", "lorekeeper-night"],
      // 0.130.0 (findability): Scene at a glance, not a second "Tonight" beside the Session tab's.
      window: { title: "LOREKEEPER.Night.Glance", icon: "fa-solid fa-moon", resizable: true },
      position: { width: 720, height: 600 },
      actions: { say: LorekeeperNight.#onSay, dossier: LorekeeperNight.#onDossier, met: LorekeeperNight.#onMet, warmer: LorekeeperNight.#onWarmer, colder: LorekeeperNight.#onColder, handout: LorekeeperNight.#onHandout, refresh: LorekeeperNight.#onRefresh, rumours: () => L.rumoursDialog() }
    };
    static PARTS = { body: { template: "modules/the-lorekeeper/templates/night.hbs" } };

    async _prepareContext() {
      const scene = globalThis.canvas?.scene ?? game.scenes?.current ?? null;
      const gathered = L.gatherScene(scene);
      const pin = L.chapterPin();
      const chapter = pin || gathered.chapter || L.sceneChapterNow() || "";
      const record = L.getRecord();
      const model = L.nightModel(record, { sceneRows: gathered.rows, chapter, sectionsOf: (key) => L.pageSections?.(key) ?? {}, combatId: fightIdOf(scene), t });
      // 1.15.0 (C5): the empty choice follows the scene and says which chapter that is; a chapter picked is a pin.
      const chapters = L.chaptersOf(record).map((c) => ({ value: c, label: c, selected: c === pin }));
      const followLabel = L.chapterFollowLabel(gathered.chapter || L.sceneChapterNow(), { t });
      const nameOf = (key) => game.actors?.get?.(key.slice(6))?.name ?? key;
      const scene2 = model.scene.map((r) => ({ ...r, readByNames: r.readBy.map(nameOf).join(", ") }));
      return { ...model, scene: scene2, chapters, followLabel, sceneName: gathered.sceneName, hasScene: scene2.length > 0, hasChapterFaces: model.chapterFaces.length > 0, hasRecent: model.recent.length > 0 };
    }

    _onRender() {
      this.element?.querySelector?.(".lk-night-chapter")?.addEventListener("change", (ev) => L.setCurrentChapter(ev.target.value).catch((err) => warn("chapter", err)));
    }

    static async #onSay(event, target) { const key = target?.dataset?.key; if (key) await L.sayQuote(key); }
    static #onDossier(event, target) { const key = target?.dataset?.key; if (key) L.openDossier({ key }); }
    static async #onMet(event, target) { const subject = L.subjectOfKey?.(target?.dataset?.key); if (subject) await L.meetNow(subject); }
    static async #onWarmer(event, target) { const key = target?.dataset?.key; if (key) await L.setStandingNow(key, L.standingOf(L.getRecord().subjects[key]) + 1); }
    static async #onColder(event, target) { const key = target?.dataset?.key; if (key) await L.setStandingNow(key, L.standingOf(L.getRecord().subjects[key]) - 1); }
    static async #onHandout(event, target) { await L.handoutDialog({ key: target?.dataset?.key ?? null }); }
    static #onRefresh() { this.render(); }
  }
  L.Night = LorekeeperNight;
  L.openNight = () => { if (!game.user?.isGM) return null; instance ??= new LorekeeperNight(); instance.render({ force: true }); return instance; };
  L.refreshNight = () => { if (instance?.rendered) instance.render(); };

  // ---- handouts ----
  const handoutsJournal = async () => {
    const name = t("LOREKEEPER.Handout.Journal");
    const existing = game.journal?.find?.((j) => j.getFlag?.(L.ID, "handouts")) ?? null;
    if (existing) return existing;
    const folder = await L.ensureFolder?.();
    return JournalEntry.create({ name, folder: folder?.id ?? null, ownership: { default: 0 }, flags: { [L.ID]: { handouts: true } } });
  };

  /** A handout page for the named players: a letter, poster or page in the Handouts journal, each player an observer of that page, shown to them at once. */
  L.sendHandout = async ({ style = "page", title = "", text = "", from = "", userIds = [] } = {}) => {
    if (!game.user?.isGM) return null;
    const journal = await handoutsJournal();
    const ownership = Object.fromEntries(userIds.map((id) => [id, CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER]));
    const name = String(title ?? "").trim() || t("LOREKEEPER.Handout.Untitled");
    const [page] = await journal.createEmbeddedDocuments("JournalEntryPage", [{ name, type: "text", text: { content: L.handoutHtml({ style, title, text, from, t }), format: 1 }, ownership: { default: 0, ...ownership }, flags: { [L.ID]: { handout: true, style } } }]);
    if (page && userIds.length) L.showPage(page, null, userIds);
    // 0.132.0 (secrets for tonight): a planted line written into a handout the players got ticks itself.
    if (page && userIds.length && typeof L.secretsInHandout === "function") {
      const byName = userIds.map((id) => game.users?.get?.(id)?.character?.name || game.users?.get?.(id)?.name || "").filter(Boolean).join(", ");
      try { await L.serial(async () => { const before = L.getRecord(); const next = L.secretsInHandout(before, { text: `${title ?? ""}\n${text ?? ""}`, by: userIds[0], byName, at: new Date().toISOString() }); if (next !== before) await L.saveRecord(next); }); } catch (err) { warn("secrets in a handout", err); }
    }
    return page;
  };

  /** Ask what to send and to whom, prefilled from a face when one is named. */
  L.handoutDialog = async ({ key = null } = {}) => {
    const e = key ? L.getRecord().subjects[key] : null;
    const players = (game.users?.contents ?? []).filter((u) => !u.isGM);
    const html = await foundry.applications.handlebars.renderTemplate(`modules/${L.ID}/templates/handout.hbs`, {
      styles: L.HANDOUT_STYLES.map((s) => ({ value: s, label: t(`LOREKEEPER.Handout.Style.${s}`), selected: s === "letter" })),
      title: "", text: e ? L.quotesOf(e)[0] ?? "" : "", from: e ? e.name : "",
      users: players.map((u) => ({ id: u.id, name: u.name, active: u.active }))
    });
    const picked = await foundry.applications.api.DialogV2.prompt({
      window: { title: t("LOREKEEPER.Handout.Title") }, content: html,
      ok: { label: t("LOREKEEPER.Handout.Send"), callback: (event, button) => ({ style: button.form.elements.style.value, title: button.form.elements.title.value, text: button.form.elements.text.value, from: button.form.elements.from.value, userIds: [...button.form.querySelectorAll('input[name="users"]:checked')].map((i) => i.value) }) },
      rejectClose: false
    });
    if (!picked || !String(picked.text ?? "").trim()) return null;
    const page = await L.sendHandout(picked);
    if (page) ui.notifications?.info?.(picked.userIds.length === 1 ? t("LOREKEEPER.Handout.SentOne") : t("LOREKEEPER.Handout.Sent", { count: picked.userIds.length }));
    return page;
  };

  // ---- Secrets for tonight (0.132.0): the world side; each saves through L.serial, GM only. ----
  const gmIds = () => (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
  const saveWith = (fn) => L.serial(async () => { const before = L.getRecord(); const next = fn(before); if (next !== before) await L.saveRecord(next); return next; });
  /** The secrets list as the GM's view draws it (L.secretsModel), dates worded as the table reads them. */
  L.secretsNow = () => { const record = L.getRecord(); const dates = L.dateCtx(record, { t }); return L.secretsModel(record, { t, when: (stamp) => L.dateWords(stamp, dates) }); };
  /** Plant a secret ({ text, key, band, line }); the record saved, or null off a GM's client. */
  L.addSecretNow = async (secret = {}) => (game.user?.isGM ? saveWith((r) => L.addSecret(r, secret)) : null);
  L.removeSecretNow = async (id) => (game.user?.isGM ? saveWith((r) => L.removeSecret(r, id)) : null);
  /** Tick (`found`: { by, byName, at, how }, or {} for the GM's own tick) or untick (null) a secret by hand. */
  L.markSecretNow = async (id, found = {}) => (game.user?.isGM ? saveWith((r) => L.markSecret(r, id, found)) : null);
  /** "+ From a face's lore": that face's Hunters and Few lines, from its lore as a roll reads it and what the party holds. */
  L.secretChoicesNow = async (key) => {
    const subject = L.recordSubject?.(key) ?? L.subjectOfKey?.(key) ?? null;
    let lore = null;
    try { if (subject) lore = (await L.loreFor(subject)).harvested; } catch (err) { warn("secret lines", err); }
    return L.secretLines(L.getRecord(), key, { lore });
  };

  // ---- Next session prep (0.132.0) ----
  /** The prep model for the next session, its inputs gathered: the current chapter (else the scene's), the saga's count. */
  L.prepNow = () => {
    const chapter = L.currentChapter();
    let sagaCount = 0;
    try { sagaCount = Number(L.sagaMarksFrom?.(L.setting("sagaMarks"), null)?.marks?.count) || 0; } catch { sagaCount = 0; }
    const model = L.prepModel(L.getRecord(), { chapter, now: Date.now(), t, sagaCount, number: L.sessionNumberNow?.() ?? null });
    // 1.8.0: the beats not reached yet, and where things stood (S5, S6).
    return { ...model, beats: (L.beatsNow?.() ?? []).filter((b) => !b.done), cliff: L.cliffNow?.()?.text ?? "" };
  };
  /** The GM's own prep journal (in the Lorekeeper's folder, no player may open it), made the first time. */
  const prepJournal = async () => {
    const existing = game.journal?.find?.((j) => j.getFlag?.(L.ID, "prep")) ?? null;
    if (existing) return existing;
    const folder = await L.ensureFolder?.();
    return JournalEntry.create({ name: t("LOREKEEPER.Prep.Journal"), folder: folder?.id ?? null, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS?.NONE ?? 0 }, flags: { [L.ID]: { prep: true } } });
  };
  /** Write "Before session N" into the prep journal, replacing that session's page when it is there. GM only; the page, or null. */
  L.writePrepPage = async () => {
    if (!game.user?.isGM) return null;
    const model = L.prepNow();
    const journal = await prepJournal();
    if (!journal) return null;
    const name = t("LOREKEEPER.Prep.PageName", { n: model.number });
    const content = L.prepPageHtml(model, { t });
    const had = (journal.pages?.contents ?? []).find((p) => p.getFlag?.(L.ID, "prepSession") === model.number) ?? null;
    if (had) { await had.update({ name, "text.content": content }); return had; }
    const [page] = await journal.createEmbeddedDocuments("JournalEntryPage", [{ name, type: "text", text: { content, format: 1 }, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS?.NONE ?? 0 }, flags: { [L.ID]: { prepSession: model.number } } }]);
    return page ?? null;
  };

  // ---- Rumours to hand out (0.132.0) ----
  /** The faces and places near a scene: its place, then the faces on its map (hidden tokens left out) and those it refers to. */
  const nearbyOf = (scene) => {
    if (!scene) return [];
    let rows = [];
    try { rows = L.gatherScene(scene).rows ?? []; } catch (err) { warn("rumours: the scene", err); }
    return [...new Set([`Scene.${scene.id}`, ...rows.filter((r) => r?.key && !r.hidden).map((r) => r.key)])];
  };
  /** Each key's lore as a roll reads it (all three bands, so a Folk line its Hunters or Few repeat is left out). */
  const loreOfKeys = async (keys, scene = null) => {
    const lore = {};
    for (const key of keys) {
      const subject = L.recordSubject?.(key) ?? (scene && key === `Scene.${scene.id}` ? L.subjectFromScene?.(scene) : null) ?? L.subjectOfKey?.(key) ?? null;
      if (!subject) continue;
      // 0.134.0: a rumour never carries what the spoiler check flags.
      try { const got = await L.loreFor(subject); lore[key] = L.spoilerSafeNow?.(key, got.harvested, { sourceUuid: got.sourceUuid, ruling: !!got.ruling }) ?? got.harvested; } catch (err) { warn("rumours: lore", err); }
    }
    return lore;
  };
  /**
   * Angel's Emporium's word travels, when it is on and offers it (api.wordApi 1 or later, with wordHeard); else null. One
   * that throws while asked reads as none.
   */
  L.bazaarWordApi = () => {
    try {
      const gb = game.modules?.get?.("grand-bazaar");
      return gb?.active && Number(gb.api?.wordApi) >= 1 && typeof gb.api.wordHeard === "function" ? gb.api : null;
    } catch (err) { warn("rumours: the Emporium's word", err); return null; }
  };
  /** What the town a scene is near has heard of the party, as the Emporium tells it; [] when it is off, older, or says nothing. */
  const wordOf = (scene) => {
    const api = L.bazaarWordApi();
    if (!api || !scene) return [];
    try { const got = api.wordHeard({ sceneId: scene.id }); return Array.isArray(got?.rumours) ? got.rumours : []; }
    catch (err) { warn("rumours: the Emporium's word", err); return []; }
  };
  /**
   * Three rumours for the scene (`sceneId`, else the one being viewed): L.drawRumours over its place and faces, with word about
   * the party (L.wordRumours, from the Emporium) drawn first. GM only.
   */
  L.drawRumoursNow = async ({ sceneId = null, n = 3 } = {}) => {
    if (!game.user?.isGM) return [];
    const scene = (sceneId ? game.scenes?.get?.(sceneId) : null) ?? globalThis.canvas?.scene ?? game.scenes?.current ?? null;
    return [...L.wordRumours(wordOf(scene), { record: L.getRecord() }), ...(await placeRumours(scene, n))];
  };
  /** The place's own rumours: L.drawRumours over the scene's place and faces; [] where none has Folk lore. */
  const placeRumours = async (scene, n) => {
    const keys = nearbyOf(scene);
    if (!keys.length) return [];
    const record = L.getRecord();
    return L.drawRumours(record, { keys, lore: await loreOfKeys(keys, scene), n, t, decoys: await decoysFor(record, keys) });
  };
  /**
   * Folk lines of a few faces met elsewhere, the same chapter first, for a false rumour when the party holds no Folk lore to
   * borrow (0.132.1, found on Raiders: a new campaign drew no false one). {key, name, line}, at most six faces.
   */
  const decoysFor = async (record, near = []) => {
    const S = record?.subjects ?? {};
    const chapters = new Set(near.map((k) => S[k]?.chapter).filter(Boolean));
    const faces = Object.entries(S).filter(([k, e]) => !near.includes(k) && !e.extra && (e.kind ?? "People") === "People" && (e.met?.count ?? 0) > 0 && !(e.mask?.masked && !e.mask?.revealed))
      .sort(([, a], [, b]) => Number(chapters.has(b.chapter)) - Number(chapters.has(a.chapter))).slice(0, 6);
    const out = [];
    for (const [key, e] of faces) {
      const subject = L.recordSubject?.(key) ?? null;
      if (!subject) continue;
      try {
        const got = await L.loreFor(subject);
        const h = L.spoilerSafeNow?.(key, got.harvested, { sourceUuid: got.sourceUuid, ruling: !!got.ruling }) ?? got.harvested;
        for (const line of (Array.isArray(h) ? h : h?.common ?? []).slice(0, 2)) out.push({ key, name: e.name, line });
      } catch (err) { warn("rumours: a false one", err); }
    }
    return out;
  };
  /**
   * A rumour whispered to the chosen players, as other Lorekeeper whispers are. A true one counts as that face's Folk learned for
   * them, a clue's worth (through L.reveal, so a planted secret ticks and The Lore follows); a false one records nothing.
   */
  L.handRumourNow = async (rumour, { userIds = [] } = {}) => {
    if (!game.user?.isGM || !rumour?.text || !userIds.length) return false;
    // Word about the party says so under it: about you to the one it is about, else about the party, and where it is heard.
    const you = rumour.word && userIds.length === 1 && !!rumour.actorUuid && game.users?.get?.(userIds[0])?.character?.uuid === rumour.actorUuid;
    const about = rumour.word ? `<p class="lk-rumour-about">${L.escape(L.wordNote(rumour, { you, t }))}</p>` : "";
    try {
      await ChatMessage.create({ content: `<div class="lk-whisper"><p class="lk-opener">${L.escape(t("LOREKEEPER.Rumours.Opener"))}</p><p class="lk-rumour">${L.escape(rumour.text)}</p>${about}</div>`,
        speaker: L.speaker(), whisper: [...new Set([...userIds, ...gmIds()])], flags: { [L.ID]: { rumour: true } } });
    } catch (err) { warn("could not send the rumour", err); }
    if (!rumour.true || !rumour.key || !rumour.line) return true;
    const subject = L.recordSubject?.(rumour.key) ?? L.subjectOfKey?.(rumour.key) ?? null;
    if (!subject) return true;
    const stamp = L.stampDate();
    const privateTo = L.privateRecipient({ mode: "roller", on: !!L.setting("privateKnowledge"), userIds, gmIds: gmIds() });
    const actorName = userIds.map((id) => game.users?.get?.(id)?.character?.name || "").filter(Boolean).join(", ");
    const record = await saveWith((r) => L.reveal(r, { subject, texts: { common: [rumour.line] }, by: { userId: userIds[0], actorName }, at: stamp.at, gameDate: stamp.gameDate, privateTo, partial: { common: true }, how: "told" }));
    try { await L.syncSubject?.(record, rumour.key); } catch (err) { warn("could not write The Lore", err); }
    return true;
  };
  /**
   * "Rumours: <place>", a GM-only RollTable of 1d8 (0.132.0): the place's true Folk lines (the place itself and, for a scene, the
   * faces on it) and one or two false ones, the false ones named in the table's description for the GM. The table, or null.
   */
  L.rumourTableNow = async (placeKey) => {
    if (!game.user?.isGM || !placeKey) return null;
    const scene = String(placeKey).startsWith("Scene.") ? game.scenes?.get?.(String(placeKey).slice(6)) ?? null : null;
    const keys = scene ? nearbyOf(scene) : [placeKey];
    const record = L.getRecord();
    const rows = L.drawRumours(record, { keys, lore: await loreOfKeys(keys, scene), n: 8, falses: 2, perKey: 8, t, decoys: await decoysFor(record, keys) });
    if (!rows.some((r) => r.true)) { ui.notifications?.info?.(t("LOREKEEPER.Rumours.None")); return null; }
    const place = record.subjects?.[placeKey]?.name || scene?.name || placeKey;
    // Eight faces of the die shared out as evenly as the rumours allow.
    const results = rows.map((r, i) => ({ type: CONST.TABLE_RESULT_TYPES?.TEXT ?? "text", name: "", description: L.escape(r.text), weight: 1,
      range: [Math.floor((i * 8) / rows.length) + 1, Math.floor(((i + 1) * 8) / rows.length)], flags: { [L.ID]: { rumour: { true: r.true, key: r.key, line: r.line } } } }));
    const falseRows = results.map((x, i) => (rows[i].true ? null : x.range[0] === x.range[1] ? String(x.range[0]) : `${x.range[0]}-${x.range[1]}`)).filter(Boolean);
    return RollTable.create({ name: t("LOREKEEPER.Rumours.TableName", { place }), formula: "1d8", replacement: true, displayRoll: true, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS?.NONE ?? 0 },
      description: L.escape(t("LOREKEEPER.Rumours.TableNote", { rolls: falseRows.join(", ") || "-" })), results, flags: { [L.ID]: { rumourTable: placeKey } } });
  };

  // ---- the GM's dialogs for secrets and rumours (0.132.0) ----
  /** A secret of the GM's own words, ticked by hand. */
  L.secretOwnDialog = async () => {
    if (!game.user?.isGM) return null;
    const text = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Secrets.Own") }, rejectClose: false,
      content: `<p>${L.escape(t("LOREKEEPER.Secrets.OwnLead"))}</p><input type="text" name="text" autocomplete="off" />`, ok: { label: t("LOREKEEPER.Secrets.Plant"), callback: (ev, b) => b.form.elements.text.value } });
    return String(text ?? "").trim() ? L.addSecretNow({ text: String(text).trim() }) : null;
  };
  /** A secret from a face's Hunters and Few lore: the face, then the line. */
  L.secretFromLoreDialog = async () => {
    if (!game.user?.isGM) return null;
    const rec = L.getRecord();
    const faces = Object.entries(rec.subjects ?? {}).filter(([, e]) => !e.extra && (e.kind ?? "People") !== "Lore").map(([key, e]) => ({ key, name: e.mask?.realName || e.name })).sort((a, b) => a.name.localeCompare(b.name));
    if (!faces.length) return null;
    const key = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Secrets.FromLore") }, rejectClose: false,
      content: `<p>${L.escape(t("LOREKEEPER.Secrets.WhoLead"))}</p><select name="key">${faces.map((f) => `<option value="${L.escape(f.key)}">${L.escape(f.name)}</option>`).join("")}</select>`,
      ok: { label: t("LOREKEEPER.Secrets.Next"), callback: (ev, b) => b.form.elements.key.value } });
    if (!key) return null;
    const lines = ((await L.secretChoicesNow?.(key)) ?? []).filter((x) => !x.planted);
    if (!lines.length) { ui.notifications?.info?.(t("LOREKEEPER.Secrets.NoLines")); return null; }
    const pick = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Secrets.FromLore") }, rejectClose: false, position: { width: 520 },
      content: `<p>${L.escape(t("LOREKEEPER.Secrets.LineLead"))}</p><div class="lk-secret-pick">${lines.map((x, i) => `<label><input type="radio" name="line" value="${i}"${i === 0 ? " checked" : ""} /> <span class="lk-muted">${L.escape(t(`LOREKEEPER.Tier.${x.band}`))}${x.held ? ` · ${L.escape(t("LOREKEEPER.Secrets.Held"))}` : ""}</span> ${L.escape(x.line)}</label>`).join("")}</div>`,
      ok: { label: t("LOREKEEPER.Secrets.Plant"), callback: (ev, b) => b.form.querySelector("input[name=line]:checked")?.value ?? null } });
    const x = pick === null || pick === undefined ? null : lines[Number(pick)];
    return x ? L.addSecretNow({ key, band: x.band, line: x.line }) : null;
  };
  /** Draw three rumours: the false one marked for the GM's eyes only; hand one to a player or everyone, or draw again. */
  L.rumoursDialog = async () => {
    if (!game.user?.isGM) return null;
    const players = (game.users?.contents ?? []).filter((u) => u.active && !u.isGM);
    for (;;) {
      const rumours = await L.drawRumoursNow();
      if (!rumours.length) { ui.notifications?.info?.(t("LOREKEEPER.Rumours.None")); return null; }
      // Word about the party (the Emporium's) first, marked as talk: neither true lore nor the false one.
      const label = (r) => (r.word ? t("LOREKEEPER.Rumours.Word.GM", { note: L.wordNote(r, { t }) }) : r.true ? t("LOREKEEPER.Rumours.TrueAbout", { about: r.about ?? "" }) : t("LOREKEEPER.Rumours.FalseGM"));
      const content = `<div class="lk-rumour-pick">${rumours.map((r, i) => `<label class="lk-rumour-card${r.word ? " word" : r.true ? "" : " false"}"><input type="radio" name="r" value="${i}"${i === 0 ? " checked" : ""} /> <span>${L.escape(r.text)}</span><small>${L.escape(label(r))}</small></label>`).join("")}</div>`;
      const buttons = [...players.map((u) => ({ action: `u:${u.id}`, label: u.character?.name ?? u.name })), { action: "all", label: t("LOREKEEPER.Rumours.Everyone") }, { action: "again", label: t("LOREKEEPER.Rumours.Again") }];
      let picked = 0;
      const action = await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.Rumours.Title") }, position: { width: 520 }, content, rejectClose: false,
        buttons: buttons.map((b) => ({ ...b, callback: (ev, button) => { picked = Number(button.form.querySelector("input[name=r]:checked")?.value ?? 0); return b.action; } })) });
      if (action === "again") continue;
      if (!action) return null;
      const userIds = action === "all" ? players.map((u) => u.id) : [String(action).slice(2)];
      return L.handRumourNow(rumours[picked], { userIds });
    }
  };

  // ---- Tables the players roll (1.4.0) ----
  // The GM picks a RollTable folder; a player rolls one of its tables from their window (the active GM's client rolls it, posted as
  // theirs, since a player may not see the table). 1.73.0 (the owner: "when you're rolling it it will not be rerolled again for
  // players"): an entry is crossed off (Foundry's own drawn mark) the moment it is rolled, here or from Foundry's Roll Tables tab; the
  // GM's Happened puts it in tonight's session, and Put it back returns it to the table. Once every entry is rolled the GM brings them
  // all back, or has Lorekeeper write new ones to check.
  const activeGMHere = () => !!game.user?.isGM && !(game.users?.activeGM && !game.users.activeGM.isSelf);
  const ownsActor = (actor, userId) => !!actor && actor.type === "character" && !!(actor.testUserPermission?.(game.users?.get?.(userId) ?? { id: userId }, "OWNER") ?? (actor.ownership?.[userId] >= 3));
  const myCharacter = () => game.user?.character ?? (globalThis.canvas?.tokens?.controlled ?? []).find((x) => x.actor?.type === "character" && x.actor.isOwner)?.actor
    ?? (game.actors?.contents ?? []).find((a) => a.type === "character" && a.isOwner && !game.user?.isGM) ?? null;
  /** The cards of a table's rolls drawn again, so their buttons follow the table (a crossed-off entry, a table filled again). */
  const rerenderCards = (tableId) => { for (const m of (game.messages?.contents ?? []).slice(-80)) if (m.flags?.[L.ID]?.trackedRoll?.tableId === tableId) ui.chat?.updateMessage?.(m); };
  const TEXT_TYPE = () => CONST.TABLE_RESULT_TYPES?.TEXT ?? "text";
  const resultsOf = (table) => [...(table?.results?.contents ?? table?.results ?? [])];
  /** The GM's folder (the setting) and the folders inside it; none when no folder is picked. */
  const trackedFolder = () => { const id = String(L.setting("trackedTables") ?? ""); const f = id ? game.folders?.get?.(id) ?? null : null; return f?.type === "RollTable" ? f : null; };
  L.trackedFolderIds = () => { const f = trackedFolder(); return new Set(f ? [f.id, ...(f.getSubfolders?.(true) ?? []).map((x) => x.id)] : []); };
  /** The tables players roll, by name: 1.38.0, the ones put on the Tables shelf and the GM's folder's (unless taken off). */
  L.trackedTablesNow = () => {
    const ids = L.trackedFolderIds();
    return (game.tables?.contents ?? []).filter((tb) => L.tableIsOut(tb, ids)).sort((a, b) => a.name.localeCompare(b.name));
  };
  L.isTrackedTable = (table) => !!table && L.trackedTablesNow().some((x) => x.id === table.id);
  /** The players' list of the tables (L.trackedTableRow each), kept by the active GM. */
  let syncWait = null;
  L.syncTrackedList = () => {
    if (!activeGMHere()) return;
    clearTimeout(syncWait);
    syncWait = setTimeout(async () => {
      const rows = L.trackedTablesNow().map(L.trackedTableRow);
      if (JSON.stringify(rows) === JSON.stringify(L.setting("trackedTablesList") ?? [])) return;
      try { await game.settings.set(L.ID, "trackedTablesList", rows); } catch (err) { warn("tables the players roll", err); }
    }, 250);
  };
  L.trackedTablesChanged = () => { L.syncTrackedList(); L.refreshWeb?.(); };

  /** A player's Roll a table: one of the GM's tables, how many entries are left on each. */
  L.rollTrackedDialog = async () => {
    const list = (game.user?.isGM ? L.trackedTablesNow().map(L.trackedTableRow) : L.setting("trackedTablesList") ?? []).filter((r) => r?.id && r.total > 0);
    if (!list.length) { ui.notifications?.info?.(t("LOREKEEPER.Tracked.NoTables")); return null; }
    const first = list.find((r) => !r.done);
    const content = `<p>${L.escape(t("LOREKEEPER.Tracked.Pick"))}</p><div class="lk-tracked-pick">${list.map((r) => `<label class="lk-tracked-choice${r.done ? " done" : ""}">`
      + `<input type="radio" name="table" value="${L.escape(r.id)}"${r.done ? " disabled" : ""}${r === first ? " checked" : ""} /> <b>${L.escape(r.name)}</b> `
      + `<small class="lk-muted">${L.escape(r.done ? t("LOREKEEPER.Tracked.AllDoneShort") : t("LOREKEEPER.Tracked.Left", { left: r.left, total: r.total }))}</small></label>`).join("")}</div>`;
    if (!first) { ui.notifications?.info?.(t("LOREKEEPER.Tracked.AllDoneAll")); return null; }
    const tableId = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Tracked.Button"), icon: "fa-solid fa-dice-d20" }, content, rejectClose: false,
      ok: { label: t("LOREKEEPER.Tracked.Roll"), icon: "fa-solid fa-dice-d20", callback: (ev, b) => b.form.querySelector("input[name=table]:checked")?.value ?? null } });
    return tableId ? L.requestTrackedRoll({ tableId }) : null;
  };
  /** The roll asked of the active GM (the GM's own made here). */
  L.requestTrackedRoll = async ({ tableId } = {}) => {
    const character = myCharacter();
    if (game.user?.isGM) return L.rollTrackedNow({ tableId, userId: game.user.id, characterId: character?.id ?? null });
    if (L.noGMHere()) return false;
    try { game.socket.emit(`module.${L.ID}`, { type: "trackedRoll", tableId, characterId: character?.id ?? null }); } catch (err) { warn("tables the players roll", err); return false; }
    return true;
  };
  const tellUser = (userId, key, data) => {
    if (!userId) return;
    if (userId === game.user?.id) { ui.notifications?.info?.(t(key, data)); return; }
    try { game.socket.emit(`module.${L.ID}`, { type: "trackedNote", userId, key, data: data ?? null }); } catch (err) { warn("tables the players roll", err); }
  };
  L.onTrackedSocket = (data, senderId = null) => {
    if (data?.type === "trackedNote") { if (data.userId === game.user?.id && data.key === "LOREKEEPER.Tracked.AllDone") ui.notifications?.info?.(t(data.key, data.data ?? undefined)); return; }
    if (data?.type !== "trackedRoll" || !activeGMHere() || !senderId) return;
    L.rollTrackedNow({ tableId: data.tableId, userId: senderId, characterId: data.characterId ?? null }).catch((err) => warn("tables the players roll", err));
  };
  /** The card a roll posts: who rolled what on which table, the entry's title when it has one, and the GM's row (off every other screen). */
  L.trackedCardHtml = ({ who = "", table = "", total = null, title = "", text = "" } = {}) => `<div class="lk-whisper lk-tracked-card">`
    + `<p class="lk-opener"><i class="fa-solid fa-dice-d20"></i> ${L.escape(t("LOREKEEPER.Tracked.Rolls", { who, table }))}${total !== null && total !== undefined ? ` <span class="lk-tracked-total">${L.escape(total)}</span>` : ""}</p>`
    + `${title ? `<p class="lk-tracked-title"><b>${L.escape(title)}</b></p>` : ""}<p class="lk-tracked-text">${L.escape(text)}</p><div class="lk-tracked-gm" data-lk-tracked-gm></div></div>`;
  /** 1.73.0: entries crossed off the table, or put back on it (only those that change). */
  const markDrawn = async (table, results, drawn) => {
    const ups = (results ?? []).filter((r) => r && !!r.drawn !== drawn).map((r) => ({ _id: r.id, drawn }));
    if (ups.length) await table.updateEmbeddedDocuments("TableResult", ups);
    return ups.length;
  };
  // One roll at a time: two players pressing together never get the same entry, since the first is crossed off before the next roll.
  let rollLine = Promise.resolve();
  L.rollTrackedNow = (ask) => { const next = rollLine.then(() => rollOne(ask)); rollLine = next.catch(() => null); return next; };
  /** The roll on the GM's client: Foundry's own draw of what is left on the table, crossed off, then posted as the player's (their dice). */
  const rollOne = async ({ tableId, userId, characterId = null } = {}) => {
    if (!game.user?.isGM) return null;
    const table = game.tables?.get?.(tableId) ?? null;
    if (!L.isTrackedTable(table)) return null;
    const user = game.users?.get?.(userId) ?? null;
    if (!user) return null;
    let character = characterId ? game.actors?.get?.(characterId) ?? null : null;
    if (character && !user.isGM && !ownsActor(character, userId)) character = null;
    character ??= user.character ?? null;
    if (!resultsOf(table).some((r) => !r.drawn)) { tellUser(userId, "LOREKEEPER.Tracked.AllDone", { table: table.name }); return null; }
    const { roll, results } = await table.roll();
    const result = results?.[0] ?? null;
    if (!result) return null;
    await markDrawn(table, [result], true);
    const text = L.tableResultText(result), title = L.tableResultTitle(result);
    const who = character?.name ?? user.name;
    const speaker = character ? ChatMessage.getSpeaker({ actor: character }) : { alias: user.name };
    return ChatMessage.create({ author: user.id, speaker, content: L.trackedCardHtml({ who, table: table.name, total: roll?.total ?? null, title, text }), rolls: roll ? [roll] : [], sound: CONFIG.sounds?.dice ?? null,
      flags: { [L.ID]: { trackedRoll: { tableId: table.id, tableName: table.name, resultId: result.id, text, by: user.id, byName: who, happened: null } } } });
  };
  /** The players' table a Foundry roll was made on and the entries it landed on. 1.80.0 (the owner: "lets me as a DM also have" it): a
   *  GM's private or blind roll crosses off too. */
  const coreHits = (message) => {
    const table = game.tables?.get?.(message?.flags?.core?.RollTable ?? "") ?? null;
    if (!L.isTrackedTable(table)) return { table, hits: [] };
    return { table, hits: L.tableHits(resultsOf(table), (message.rolls ?? []).flatMap(L.rollTotals)) };
  };
  // A player's own client skips a rolled entry at once (in memory only): the GM's mark takes a moment, and is late when no GM is here.
  const seenHere = (message) => { if (!game.user?.isGM) for (const r of coreHits(message).hits) r.updateSource?.({ drawn: true }); };
  /**
   * 1.73.0: a roll made from Foundry's own Roll Tables tab (or a macro) on a players' table, crossed off too, by the active GM's client
   * since a player may not change the table. The message gets the same mark as Lorekeeper's card, so it has the same GM row.
   */
  L.crossCoreRollNow = async (message) => {
    if (!activeGMHere() || message?.flags?.[L.ID]?.trackedRoll) return false;
    const { table, hits } = coreHits(message);
    if (!hits.length) return false;
    await markDrawn(table, hits, true);
    const who = message.speaker?.alias || message.author?.name || "";
    await message.setFlag(L.ID, "trackedRoll", { tableId: table.id, tableName: table.name, resultId: hits[0].id, ...(hits.length > 1 ? { more: hits.slice(1).map((r) => r.id) } : {}),
      text: hits.map(L.tableResultText).join(" "), by: message.author?.id ?? null, byName: who, happened: null });
    return true;
  };
  /** Rolls made from the tab while no GM was here, crossed off when one joins: only where the message still tells the entry it rolled. */
  L.crossMissedRollsNow = async () => {
    if (!activeGMHere()) return 0;
    let n = 0;
    for (const m of (game.messages?.contents ?? []).slice(-200)) {
      const table = game.tables?.get?.(m.flags?.core?.RollTable ?? "") ?? null;
      if (!table || m.flags?.[L.ID]?.trackedRoll) continue;
      const said = L.stripTags(m.content ?? ""), hits = L.tableHits(resultsOf(table), (m.rolls ?? []).flatMap(L.rollTotals));
      if (hits.length && hits.every((r) => said.includes(L.tableResultText(r))) && await L.crossCoreRollNow(m)) n++;
    }
    return n;
  };
  /** The entries a card rolled that are still on its table's list. */
  const cardResults = (f) => { const table = game.tables?.get?.(f?.tableId) ?? null; return [f?.resultId, ...(f?.more ?? [])].map((id) => table?.results?.get?.(id)).filter(Boolean); };
  /** The GM's Put it back (and Cross it off again): the card's entry on the table, or off it. */
  L.trackedCrossNow = async (message, drawn = true) => {
    const f = message?.flags?.[L.ID]?.trackedRoll, table = game.tables?.get?.(f?.tableId) ?? null;
    if (!game.user?.isGM || !table) return false;
    return (await markDrawn(table, cardResults(f), drawn)) > 0;
  };
  /** Every entry of a table put back on it, asked first while some are still to be rolled. */
  L.trackedAllBackNow = async (table) => {
    if (!game.user?.isGM || !table) return false;
    const { left, total, done } = L.trackedTableRow(table);
    if (left === total) return false;
    if (!done && !(await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Tracked.AllBack") }, content: `<p>${L.escape(t("LOREKEEPER.Tracked.AllBackAsk", { table: table.name, n: total - left }))}</p>`, rejectClose: false }))) return false;
    await markDrawn(table, resultsOf(table), false);
    ui.notifications?.info?.(t("LOREKEEPER.Tracked.AllBackDone", { table: table.name }));
    return true;
  };
  /** Happened: the entry kept in tonight's session (and crossed off, on a card from before 1.73.0); the card says so, with Undo. */
  L.trackedHappenedNow = async (message) => {
    const f = message?.flags?.[L.ID]?.trackedRoll;
    if (!game.user?.isGM || !f || f.happened) return false;
    const table = game.tables?.get?.(f.tableId) ?? null;
    const id = `table-${message.id}`, stamp = L.stampDate();
    // 1.33.0: an entry that names faces lands on their What befell too.
    const faces = (() => { try { return L.facesInText(L.getRecord(), f.text ?? ""); } catch { return []; } })();
    await saveWith((r) => L.addTableBefell(L.addTold(r, [{ ...L.tableToldItem({ id, tableId: f.tableId, tableName: f.tableName, text: f.text, by: f.by, byName: f.byName, at: stamp.at }), ...(stamp.gameDate ? { gameDate: stamp.gameDate } : {}) }]), { id, text: f.text, at: stamp.at, gameDate: stamp.gameDate ?? null, faces }));
    await message.setFlag(L.ID, "trackedRoll", { ...f, happened: { id, at: stamp.at } });
    await markDrawn(table, cardResults(f), true);
    L.refreshCard?.(); L.refreshTimeline?.();
    return true;
  };
  /** Undo: out of the session. The entry stays crossed off, since it was rolled; Put it back is the card's other button. */
  L.trackedUndoNow = async (message) => {
    const f = message?.flags?.[L.ID]?.trackedRoll;
    if (!game.user?.isGM || !f?.happened) return false;
    await saveWith((r) => L.removeTableBefell(L.removeTold(r, f.happened.id), f.happened.id));
    await message.setFlag(L.ID, "trackedRoll", { ...f, happened: null });
    L.refreshCard?.(); L.refreshTimeline?.();
    return true;
  };
  /**
   * 1.80.0 (the owner: "if i accidentally roll with another character in chat attach this to the right person"): the GM's Give to
   * moves a roll to another hero: the card's name, who Happened records, and the session line when it already happened.
   */
  L.trackedGiveNow = async (message, actorId) => {
    const f = message?.flags?.[L.ID]?.trackedRoll, actor = game.actors?.get?.(actorId) ?? null;
    if (!game.user?.isGM || !f || !actor) return false;
    const owner = (game.users?.contents ?? []).find((u) => !u.isGM && (u.character?.id === actor.id || (actor.ownership?.[u.id] ?? 0) >= 3)) ?? null;
    const update = { speaker: ChatMessage.getSpeaker({ actor }) };
    if (!message.flags?.core?.RollTable && typeof message.content === "string") {
      const box = document.createElement("div"); box.innerHTML = message.content;
      const opener = box.querySelector(".lk-opener");
      if (opener) {
        const total = opener.querySelector(".lk-tracked-total")?.outerHTML ?? "";
        opener.innerHTML = `<i class="fa-solid fa-dice-d20"></i> ${L.escape(t("LOREKEEPER.Tracked.Rolls", { who: actor.name, table: f.tableName ?? "" }))}${total ? ` ${total}` : ""}`;
        update.content = box.innerHTML;
      }
    }
    const was = f.happened;
    if (was) await L.trackedUndoNow(message);
    update[`flags.${L.ID}.trackedRoll`] = { ...(message.flags?.[L.ID]?.trackedRoll ?? f), by: owner?.id ?? f.by ?? null, byName: actor.name };
    await message.update(update);
    if (was) await L.trackedHappenedNow(message);
    ui.notifications?.info?.(t("LOREKEEPER.Tracked.GivenTo", { who: actor.name }));
    return true;
  };
  /** The Give to window: the party's heroes, the card's own marked. */
  L.trackedGiveDialog = async (message) => {
    const heroes = L.partyCharacters?.() ?? [];
    if (!heroes.length) { ui.notifications?.info?.(t("LOREKEEPER.Tracked.GiveNone")); return false; }
    const now = message?.speaker?.actor ?? null;
    const content = `<p>${L.escape(t("LOREKEEPER.Tracked.GiveAsk"))}</p><div class="lk-tracked-pick">${heroes.map((h, i) => `<label class="lk-tracked-choice">`
      + `<input type="radio" name="hero" value="${L.escape(h.id)}"${(now ? h.id === now : i === 0) ? " checked" : ""} /> <b>${L.escape(h.name)}</b></label>`).join("")}</div>`;
    const actorId = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Tracked.Give"), icon: "fa-solid fa-user-pen" }, content, rejectClose: false,
      ok: { label: t("LOREKEEPER.Tracked.Give"), icon: "fa-solid fa-user-pen", callback: (ev, b) => b.form.querySelector("input[name=hero]:checked")?.value ?? null } });
    if (!actorId || actorId === now) return false;
    return L.trackedGiveNow(message, actorId);
  };
  /**
   * The card's GM row: crossed off (Happened, Put it back), in tonight's session (Undo), or back on the table (Happened, Cross it off);
   * once the whole table is rolled, Bring them all back and Write new ones. None for players. Foundry's own table card gets the row too.
   */
  L.decorateTracked = (message, html) => {
    const f = message?.flags?.[L.ID]?.trackedRoll;
    let row = html?.querySelector?.("[data-lk-tracked-gm]") ?? null;
    if (f && !row && game.user?.isGM && message.flags?.core?.RollTable) {
      html?.querySelector?.(".message-content")?.insertAdjacentHTML("beforeend", `<div class="lk-tracked-card lk-tracked-core"><div class="lk-tracked-gm" data-lk-tracked-gm></div></div>`);
      row = html?.querySelector?.("[data-lk-tracked-gm]") ?? null;
    }
    if (!f || !row) return;
    const table = game.tables?.get?.(f.tableId) ?? null, results = resultsOf(table);
    const still = !!table?.results?.get?.(f.resultId);
    // 1.34.0: a card marked Happened folds to its one line (who rolled on which table, Happened); a click opens it again. Not
    // the GM's card that asks for new entries.
    const card = html.querySelector?.(".lk-tracked-card");
    const done = !!table && results.length > 0 && results.every((r) => r.drawn);
    const asksRefill = !!game.user?.isGM && !!f.happened && done && still;
    if (card && !message.flags?.core?.RollTable && L.trackedFolds(f, { asksRefill })) {
      card.classList.add("lk-tracked-folded");
      const opener = card.querySelector(".lk-opener");
      if (opener && !opener.querySelector(".lk-tracked-chip")) {
        opener.insertAdjacentHTML("beforeend", ` <span class="lk-tracked-chip"><i class="fa-solid fa-check"></i> ${L.escape(t("LOREKEEPER.Tracked.Happened"))}</span>`);
        opener.setAttribute("role", "button"); opener.tabIndex = 0;
        opener.title = t("LOREKEEPER.Tracked.FoldHint");
        const flip = () => card.classList.toggle("lk-tracked-folded");
        opener.addEventListener("click", flip);
        opener.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); flip(); } });
      }
    }
    if (!game.user?.isGM) { row.remove(); return; }
    const button = (what, icon, label, title = "") => `<button type="button" data-lk-tracked="${what}"${title ? ` title="${L.escape(title)}"` : ""}><i class="fa-solid ${icon}"></i> ${L.escape(label)}</button>`;
    const says = (icon, key) => `<span class="lk-tracked-crossed"><i class="fa-solid ${icon}"></i> ${L.escape(t(key))}</span>`;
    const happenedBtn = button("happened", "fa-check", t("LOREKEEPER.Tracked.Happened"), t("LOREKEEPER.Tracked.HappenedHint"));
    const off = cardResults(f).every((r) => r.drawn);
    row.innerHTML = (f.happened ? says("fa-check", "LOREKEEPER.Tracked.Crossed") + button("undo", "fa-rotate-left", t("LOREKEEPER.Tracked.Undo"))
      : !table ? happenedBtn
      : !still ? `<span class="lk-muted">${L.escape(t("LOREKEEPER.Tracked.Refilled"))}</span>`
      : off ? says("fa-strikethrough", "LOREKEEPER.Tracked.OffTable") + happenedBtn + button("back", "fa-rotate-left", t("LOREKEEPER.Tracked.PutBack"), t("LOREKEEPER.Tracked.PutBackHint"))
      : says("fa-table-list", "LOREKEEPER.Tracked.OnTable") + happenedBtn + button("cross", "fa-strikethrough", t("LOREKEEPER.Tracked.CrossOff")))
      + button("give", "fa-user-pen", t("LOREKEEPER.Tracked.Give"), t("LOREKEEPER.Tracked.GiveHint"))
      + (done && still ? button("allback", "fa-arrows-rotate", t("LOREKEEPER.Tracked.AllBack")) + button("refill", "fa-feather", t("LOREKEEPER.Tracked.Refill", { n: results.length })) : "");
    for (const b of row.querySelectorAll("[data-lk-tracked]")) b.addEventListener("click", async (ev) => {
      ev.preventDefault();
      b.disabled = true;
      try {
        const what = b.dataset.lkTracked;
        if (what === "happened") await L.trackedHappenedNow(message);
        else if (what === "undo") await L.trackedUndoNow(message);
        else if (what === "back" || what === "cross") await L.trackedCrossNow(message, what === "cross");
        else if (what === "allback") await L.trackedAllBackNow(table);
        else if (what === "refill") await L.refillTrackedDialog(table);
        else if (what === "give") await L.trackedGiveDialog(message);
      } catch (err) { warn("tables the players roll", err); } finally { b.disabled = false; }
    });
  };

  // ---- When every entry has been rolled: new ones written for the GM to check ----
  /** Who and where the party knows, for new entries: met or told faces and places, known factions; masks left out. */
  const knownForTables = (record) => {
    const out = [];
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      if (!e?.name || e.extra || (e.mask?.masked && !e.mask?.revealed) || !L.isPlayerVisible?.(e)) continue;
      const kind = e.kind === "Places" || key.startsWith("Scene.") ? "Places" : (e.kind ?? "People") === "People" ? "People" : null;
      if (kind) out.push({ key, name: e.name, kind, aliases: (e.aliases ?? []).filter((a) => typeof a === "string") });
    }
    for (const f of record?.factions ?? []) if (f?.name && (f.known || f.shown)) out.push({ key: null, name: f.name, kind: "Faction", aliases: f.aliases ?? [] });
    return out;
  };
  const openRefills = new Set();
  /** Draft new entries: the table's own told of others the party knows, and what is said of them (L.composeTableEntries). */
  L.trackedDraftNow = async (table, { n = null } = {}) => {
    const record = L.getRecord();
    const past = L.tablePastAfter(table?.getFlag?.(L.ID, "past") ?? [], resultsOf(table).map(L.tableResultText));
    const known = knownForTables(record);
    const want = Number(n) || resultsOf(table).length || 20;
    const keys = known.filter((k) => k.key).map((k) => k.key);
    for (let i = keys.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [keys[i], keys[j]] = [keys[j], keys[i]]; }
    let rumours = [];
    try { rumours = L.drawRumours(record, { keys: keys.slice(0, 30), lore: await loreOfKeys(keys.slice(0, 30)), n: want, falses: 0, perKey: 2, t }).map((r) => r.text); } catch (err) { warn("new entries: what is said", err); }
    return { past, known, want, ...L.composeTableEntries({ past, known, rumours, n: want }) };
  };
  /** The GM's check of the new entries: change any, write again, copy for their AI and paste its answer back, then fill. */
  L.refillTrackedDialog = async (table) => {
    if (!game.user?.isGM || !table || openRefills.has(table.id)) return null;
    openRefills.add(table.id);
    try {
      let draft = await L.trackedDraftNow(table);
      let lines = [...draft.lines], lead = t(lines.length >= draft.want ? "LOREKEEPER.Tracked.RefillLead" : "LOREKEEPER.Tracked.RefillShort", { table: table.name, n: draft.want, own: draft.own, said: draft.said, got: lines.length });
      for (;;) {
        const rows = Array.from({ length: draft.want }, (_, i) => `<li><input type="text" name="line${i}" value="${L.escape(lines[i] ?? "")}" placeholder="${L.escape(t("LOREKEEPER.Tracked.Blank"))}" /></li>`).join("");
        const content = `<p class="lk-tracked-lead">${L.escape(lead)}</p><ol class="lk-tracked-lines">${rows}</ol>`;
        const read = (form) => Array.from({ length: draft.want }, (_, i) => String(form.elements[`line${i}`]?.value ?? "").trim());
        let typed = lines;
        const action = await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.Tracked.RefillTitle", { table: table.name }), icon: "fa-solid fa-feather" }, position: { width: 640 }, content, rejectClose: false,
          buttons: [["fill", "fa-check", "LOREKEEPER.Tracked.Fill"], ["again", "fa-rotate", "LOREKEEPER.Tracked.Again"], ["ai", "fa-copy", "LOREKEEPER.Tracked.CopyAi"], ["paste", "fa-paste", "LOREKEEPER.Tracked.PasteBack"]]
            .map(([a, icon, label], i) => ({ action: a, icon: `fa-solid ${icon}`, label: t(label), default: i === 0, callback: (ev, b) => { typed = read(b.form); return a; } })) });
        lines = typed;
        if (!action) return null;
        if (action === "again") { draft = await L.trackedDraftNow(table, { n: draft.want }); lines = [...draft.lines]; lead = t(lines.length >= draft.want ? "LOREKEEPER.Tracked.RefillLead" : "LOREKEEPER.Tracked.RefillShort", { table: table.name, n: draft.want, own: draft.own, said: draft.said, got: lines.length }); continue; }
        if (action === "ai") {
          const text = L.tableAiPrompt({ name: table.name, campaign: L.promptCampaign?.() ?? "", past: draft.past, known: draft.known, n: draft.want, t });
          let copied = false;
          try { await navigator.clipboard.writeText(text); copied = true; ui.notifications?.info?.(t("LOREKEEPER.Tracked.Copied")); } catch { /* shown to copy by hand */ }
          if (!copied) await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Tracked.CopyAi") }, position: { width: 640 }, rejectClose: false,
            content: `<p>${L.escape(t("LOREKEEPER.Tracked.CopyHand"))}</p><textarea rows="14" readonly>${L.escape(text)}</textarea>`, ok: { label: t("LOREKEEPER.Tracked.Done") } });
          continue;
        }
        if (action === "paste") {
          const pasted = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Tracked.PasteBack") }, position: { width: 640 }, rejectClose: false,
            content: `<p>${L.escape(t("LOREKEEPER.Tracked.PasteLead", { n: draft.want }))}</p><textarea name="paste" rows="14"></textarea>`, ok: { label: t("LOREKEEPER.Tracked.PasteUse"), callback: (ev, b) => b.form.elements.paste.value } });
          const got = L.tableLinesFromPaste(pasted, draft.want);
          if (got.length) { lines = got; lead = t("LOREKEEPER.Tracked.PasteGot", { got: got.length, n: draft.want }); }
          continue;
        }
        const keep = lines.filter(Boolean);
        if (!keep.length) { ui.notifications?.warn?.(t("LOREKEEPER.Tracked.NoneToFill")); continue; }
        await L.fillTrackedTableNow(table, keep, { past: draft.past });
        ui.notifications?.info?.(t("LOREKEEPER.Tracked.Filled", { table: table.name, n: keep.length }));
        return keep;
      }
    } finally { openRefills.delete(table.id); }
  };
  /** The table's entries replaced by `lines` (none crossed off), the old ones kept in its flags as the voice of the next ones. */
  L.fillTrackedTableNow = async (table, lines, { past = null } = {}) => {
    if (!game.user?.isGM || !table) return null;
    const data = L.tableRefillData(lines, { type: TEXT_TYPE() });
    const before = past ?? L.tablePastAfter(table.getFlag?.(L.ID, "past") ?? [], resultsOf(table).map(L.tableResultText));
    const old = resultsOf(table).map((r) => r.id);
    if (old.length) await table.deleteEmbeddedDocuments("TableResult", old);
    await table.createEmbeddedDocuments("TableResult", data.results);
    await table.update({ formula: data.formula, [`flags.${L.ID}.past`]: before });
    L.syncTrackedList();
    rerenderCards(table.id);
    return table;
  };

  // ---- 1.38.0, the owner's A, A: the GM's Tables shelf (At the table, Tables) and the players' Tables pill above chat ----
  /** The last roll on a table in chat: who rolled and what came up. */
  const lastRoll = (tableId) => { const m = [...(game.messages?.contents ?? [])].reverse().find((x) => x.flags?.[L.ID]?.trackedRoll?.tableId === tableId); const f = m?.flags?.[L.ID]?.trackedRoll; return f ? { who: f.byName ?? "", text: f.text ?? "" } : null; };
  /** Where a made table goes: the GM's folder when one is picked, else a "Tables the players roll" folder made once. */
  const madeFolder = async () => {
    const picked = trackedFolder();
    if (picked) return picked;
    const name = t("LOREKEEPER.Tables.Folder");
    return (game.folders?.contents ?? []).find((f) => f.type === "RollTable" && f.name === name && !f.folder) ?? await Folder.create({ name, type: "RollTable" });
  };
  /** A table made from typed lines, on the shelf: one face of the die an entry, as Begin tonight's New entries makes them. */
  L.makePlayersTableNow = async ({ name = "", text = "" } = {}) => {
    if (!game.user?.isGM) return null;
    const lines = L.tableLines(text);
    if (!lines.length) { ui.notifications?.warn?.(t("LOREKEEPER.Tables.NoLines")); return null; }
    const data = L.tableRefillData(lines, { type: TEXT_TYPE() });
    const folder = await madeFolder();
    const table = await RollTable.create({ name: String(name ?? "").trim() || t("LOREKEEPER.Tables.Untitled"), folder: folder?.id ?? null, formula: data.formula, results: data.results,
      displayRoll: true, flags: { [L.ID]: { players: true } } });
    ui.notifications?.info?.(t("LOREKEEPER.Tables.Made", { table: table?.name ?? "", n: lines.length }));
    return table;
  };
  /** A table put on the shelf, or taken off it (it stays in Foundry's Roll Tables, and can be added again). */
  L.setTableOutNow = async (table, out = true) => { if (!game.user?.isGM || !table) return null; await table.setFlag(L.ID, "players", !!out); return table; };

  let tablesApp = null;
  L.openTables = () => {
    if (!game.user?.isGM) return null;
    if (!tablesApp) {
      const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
      const tableOf = (target) => game.tables?.get?.(target?.dataset?.table ?? target?.closest?.("[data-table]")?.dataset?.table ?? "") ?? null;
      class LorekeeperTables extends HandlebarsApplicationMixin(ApplicationV2) {
        static DEFAULT_OPTIONS = {
          id: "the-lorekeeper-tables", tag: "div", classes: ["lorekeeper", "lorekeeper-tables"],
          window: { title: "LOREKEEPER.Tables.Title", icon: "fa-solid fa-table-list", resizable: true },
          position: { width: 540, height: 640 },
          actions: {
            make: async function () {
              const el = this.element;
              const made = await L.makePlayersTableNow({ name: el.querySelector("[name=lkTableName]")?.value ?? "", text: el.querySelector("[name=lkTableLines]")?.value ?? "" });
              if (made) this.render();
            },
            add: async function () { const tb = game.tables?.get?.(this.element.querySelector("[name=lkTableAdd]")?.value ?? ""); if (tb) await L.setTableOutNow(tb, true); },
            off: async function (event, target) { await L.setTableOutNow(tableOf(target), false); },
            open: function (event, target) { tableOf(target)?.sheet?.render?.(true); },
            allback: async function (event, target) { const tb = tableOf(target); if (tb) await L.trackedAllBackNow(tb); },
            fresh: async function (event, target) { const tb = tableOf(target); if (tb) await L.refillTrackedDialog(tb); }
          }
        };
        static PARTS = { body: { template: "modules/the-lorekeeper/templates/tables.hbs", scrollable: [".lk-tables-list"] } };
        async _prepareContext() {
          const ids = L.trackedFolderIds(), folder = trackedFolder();
          const rows = L.trackedTablesNow().map((tb) => {
            const row = L.trackedTableRow(tb), last = lastRoll(tb.id);
            return { ...row, some: row.left < row.total, leftLabel: !row.total ? t("LOREKEEPER.Tables.Empty") : row.done ? t("LOREKEEPER.Tables.AllDone") : t("LOREKEEPER.Tracked.Left", { left: row.left, total: row.total }),
              last: last ? t("LOREKEEPER.Tables.Last", { who: last.who, text: last.text }) : "" };
          });
          // Add one I have: every other roll table, by its folder (a world can hold hundreds).
          const groups = new Map();
          for (const tb of (game.tables?.contents ?? []).filter((x) => !L.tableIsOut(x, ids))) {
            const folder = tb.folder?.name ?? t("LOREKEEPER.Tables.NoFolder");
            if (!groups.has(folder)) groups.set(folder, []);
            groups.get(folder).push({ id: tb.id, name: tb.name });
          }
          const others = [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([folder, list]) => ({ folder, tables: list.sort((a, b) => a.name.localeCompare(b.name)) }));
          return { rows, has: rows.length > 0, others, hasOthers: others.length > 0, folderNote: folder ? t("LOREKEEPER.Tables.FolderNote", { folder: folder.name }) : "" };
        }
      }
      tablesApp = new LorekeeperTables();
    }
    tablesApp.render({ force: true });
    return tablesApp;
  };
  L.refreshTables = () => { if (tablesApp?.rendered) tablesApp.render(); };

  /** The players' Tables pill, just above the chat box while any table has entries left; a press rolls through the GM. */
  L.tablesPillRedraw = () => {
    const doc = globalThis.document;
    if (!doc) return;
    doc.querySelectorAll?.(".lk-tables-pill")?.forEach((n) => n.remove());
    L.chatAboveFit?.();
    if (game.user?.isGM) return;
    const html = L.tablesPillHtml(L.setting("trackedTablesList") ?? [], { t });
    const input = doc.querySelector("#chat-message");
    if (!html || !input) return;
    const anchor = input.closest?.("form, .chat-form") ?? input;
    anchor.insertAdjacentHTML("beforebegin", html);
    L.chatAboveFit?.();
    const pill = anchor.previousElementSibling, btn = pill?.querySelector?.(".lk-tables-pill-btn"), menu = pill?.querySelector?.(".lk-tables-pill-menu");
    if (!btn || !menu) return;
    const close = (ev) => {
      if (ev?.type === "keydown" && ev.key !== "Escape") return;
      if (ev?.type === "click" && pill.contains(ev.target)) return;
      menu.hidden = true; btn.setAttribute("aria-expanded", "false");
      doc.removeEventListener("click", close); doc.removeEventListener("keydown", close);
    };
    btn.addEventListener("click", () => {
      if (!menu.hidden) { close(); return; }
      menu.hidden = false; btn.setAttribute("aria-expanded", "true");
      setTimeout(() => { doc.addEventListener("click", close); doc.addEventListener("keydown", close); }, 0);
      menu.querySelector("button:not([disabled])")?.focus?.();
    });
    menu.querySelectorAll("[data-lk-table]").forEach((b) => b.addEventListener("click", () => { close(); L.requestTrackedRoll({ tableId: b.dataset.lkTable }); }));
  };

  // The list kept for players, the card's buttons, and the GM told when a table's last entry is rolled.
  Hooks.once?.("ready", () => {
    try { game.socket?.on?.(`module.${L.ID}`, (data, senderId) => L.onTrackedSocket(data, senderId)); } catch (err) { warn("tables the players roll", err); }
    L.syncTrackedList();
    L.tablesPillRedraw();
    L.crossMissedRollsNow().catch((err) => warn("tables the players roll", err));
  });
  for (const hook of ["renderChatLog", "renderChatInput"]) Hooks.on?.(hook, () => { try { L.tablesPillRedraw(); } catch (err) { warn("the Tables pill", err); } });
  // The shelf's Last line follows the rolls.
  Hooks.on?.("createChatMessage", (message) => { if (message?.flags?.[L.ID]?.trackedRoll) L.refreshTables(); else if (message?.flags?.core?.RollTable) { seenHere(message); L.crossCoreRollNow(message).catch((err) => warn("tables the players roll", err)); } });
  Hooks.on?.("renderChatMessageHTML", (message, html) => { try { L.decorateTracked(message, html); } catch (err) { warn("tables the players roll", err); } });
  for (const hook of ["createRollTable", "updateRollTable", "deleteRollTable", "createFolder", "updateFolder", "deleteFolder", "createTableResult", "deleteTableResult"]) Hooks.on?.(hook, () => { L.syncTrackedList(); L.refreshTables(); });
  Hooks.on?.("updateTableResult", (result, change, options, userId) => {
    L.syncTrackedList();
    L.refreshTables();
    const table = result?.parent ?? null;
    if (!table || !("drawn" in (change ?? {})) || !L.isTrackedTable(table)) return;
    if (game.user?.isGM) rerenderCards(table.id);
    // 1.73.0: a player's roll can be the one that empties the table, mid-scene: the GM is told, and the card and the shelf hold the two ways on.
    if (userId === game.user?.id && game.user?.isGM && change.drawn && resultsOf(table).every((r) => r.drawn)) ui.notifications?.info?.(t("LOREKEEPER.Tracked.AllRolledGM", { table: table.name }));
  });
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/night-world.js");
