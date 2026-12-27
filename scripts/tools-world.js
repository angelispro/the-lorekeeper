globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The table tools, world side: export and import of the record, the
// self-check, the session recap, the timeline to a journal page.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const warn = (what, err) => console.warn(`${L.ID} | ${what}`, err);
  const gmIds = () => (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
  const stamp = () => new Date().toISOString().slice(0, 10);

  // ---- export and import ----
  L.exportRecordNow = () => {
    const data = L.exportRecord(L.getRecord(), { version: game.modules?.get?.(L.ID)?.version ?? "", at: new Date().toISOString() });
    const name = `lorekeeper-${L.slug(game.world?.id ?? "world")}-${stamp()}.json`;
    foundry.utils.saveDataToFile(JSON.stringify(data, null, 2), "application/json", name);
    ui.notifications?.info?.(t("LOREKEEPER.Tools.Exported", { name }));
    return name;
  };

  const readFileText = (file) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result ?? "")); r.onerror = () => reject(r.error); r.readAsText(file); });

  /** Import an export file: remapped onto this world's actors, merged into the record (or replacing it), the old record kept as a backup setting. */
  L.importRecordNow = async () => {
    const picked = await foundry.applications.api.DialogV2.prompt({
      window: { title: t("LOREKEEPER.Tools.Import") },
      content: `<p>${L.escape(t("LOREKEEPER.Tools.ImportHint"))}</p><input type="file" name="file" accept="application/json,.json" /><p><label><input type="radio" name="mode" value="merge" checked /> ${L.escape(t("LOREKEEPER.Tools.Merge"))}</label><br/><label><input type="radio" name="mode" value="replace" /> ${L.escape(t("LOREKEEPER.Tools.Replace"))}</label></p>`,
      ok: { label: t("LOREKEEPER.Tools.ImportGo"), callback: (event, button) => ({ file: button.form.elements.file.files?.[0] ?? null, mode: button.form.elements.mode.value }) },
      rejectClose: false
    });
    if (!picked?.file) return null;
    let text;
    try { text = await readFileText(picked.file); } catch (err) { warn("import read", err); ui.notifications?.warn?.(t("LOREKEEPER.Tools.ImportBad")); return null; }
    const data = L.readExport(text);
    if (!data) { ui.notifications?.warn?.(t("LOREKEEPER.Tools.ImportBad")); return null; }
    const remapped = L.remapRecord(L.migrateRecord(data.record), game.actors?.contents ?? []);
    const current = L.getRecord();
    const next = picked.mode === "replace" ? remapped : L.mergeRecords(current, remapped);
    const faces = Object.keys(next.subjects).length, before = Object.keys(current.subjects).length;
    const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Tools.Import") }, content: `<p>${L.escape(t(picked.mode === "replace" ? "LOREKEEPER.Tools.ConfirmReplace" : "LOREKEEPER.Tools.ConfirmMerge", { before, after: faces, from: data.exportedAt ?? "?" }))}</p>`, rejectClose: false });
    if (!yes) return null;
    // Worked out again in turn, after the question (review): anything recorded while it was open is kept in a merge, and backed up.
    const saved = await L.serial(async () => {
      const current = L.getRecord();
      const next = picked.mode === "replace" ? remapped : L.mergeRecords(current, remapped);
      // Nothing imported when the backup could not be kept (final review): a replace would leave no way back.
      const kept = await L.backupRecord("LOREKEEPER.Tools.Import", current, { quiet: true });
      if (!kept) return false;
      await L.saveRecord(next);
      return true;
    });
    if (!saved) { ui.notifications?.error?.(t("LOREKEEPER.Restore.SaveFailedStopped")); return null; }
    try { await L.rebuildLore(); } catch (err) { warn("rebuild after import", err); }
    L.refreshCard?.(); L.refreshWeb?.(); L.refreshDossiers?.(); L.refreshTimeline?.(); L.refreshGallery?.();
    ui.notifications?.info?.(t("LOREKEEPER.Tools.Imported", { faces }));
    return next;
  };

  // ---- the self-check ----
  /** The page against this build's own list (0.48.0): Foundry's version and file list are the server's, which may be an older version's. */
  L.installNow = () => L.installFacts({ build: L.BUILD, reported: game.modules?.get?.(L.ID)?.version ?? "",
    loaded: [...(globalThis.document?.querySelectorAll?.("script[src]") ?? [])].map((s) => s.src ?? s.getAttribute?.("src") ?? ""),
    ran: (file) => (file === "scripts/kit-vault.js" ? !!globalThis.KitVault : !!globalThis.LK_RAN?.has(file)), self: "scripts/tools-world.js" });

  /** The self-check's facts, gathered (0.95.0: the health window reads them too, nothing posted). */
  L.selfCheckFactsNow = async () => {
    const mod = game.modules?.get?.(L.ID);
    const expected = mod?.scripts?.size ?? mod?.scripts?.length ?? 0;
    const loaded = [...(globalThis.document?.querySelectorAll?.(`script[src*="modules/${L.ID}/scripts/"]`) ?? [])].length;
    const record = L.getRecord();
    const faces = Object.values(record.subjects ?? {}).filter((e) => !e.extra).length;
    const dj = L.dramatisJournal?.();
    const pages = dj ? (dj.pages?.contents ?? []).filter((p) => p.getFlag?.(L.ID, L.FLAGS.subjectKey)) : [];
    const complete = pages.filter((p) => L.profileComplete(p.text?.content ?? "")).length;
    const voice = L.voiceNow();
    const book = voice ? await L.loadMonsterBook(voice) : null;
    const facts = { install: L.installNow(), version: mod?.version ?? "?", scripts: loaded, scriptsExpected: expected, sources: L.sourceRoots?.() ?? [], faces, profiles: pages.length, profilesComplete: complete, voice, bookLoaded: !!book, bookSize: book ? Object.keys(book).length : 0,
      midi: !!game.modules?.get?.("midi-qol")?.active, gms: (game.users?.contents ?? []).filter((u) => u.isGM && u.active).length, playersWeb: !!L.setting("playersWeb"), record: record.version, recordBytes: L.recordSize(record) };
    // The creatures on this scene the Lorekeeper has nothing on: no ruling, no source page with lore, no book entry. Mysteries are meant to be blank.
    const scene = globalThis.canvas?.scene ?? game.scenes?.current ?? null;
    if (scene) {
      const seen = new Map();
      for (const tok of scene.tokens?.contents ?? []) { if (!tok.actor || !L.isNpcActor(tok.actor) || L.isMystery?.({ actor: tok.actor, tokenName: tok.name }, L.setting("mysteries") ?? [])) continue; const s = L.subjectFromToken(tok); if (s && !seen.has(s.key)) seen.set(s.key, s); }
      const found = [];
      for (const s of seen.values()) {
        let lore = false; try { const { harvested } = await L.loreFor(s); lore = L.BANDS.some((b) => harvested[b]?.length); } catch { lore = false; }
        const profile = Object.values(L.pageSections?.(s.key) ?? {}).some((v) => String(v ?? "").trim());
        found.push({ name: s.name, kind: s.kind, lore, profile });
      }
      facts.unknownHere = L.unknownOnScene(found);
    }
    facts.oldAliases = L.oldAliases?.(record, { t }).length ?? 0;
    facts.currentChapter = L.currentChapter?.() ?? "";
    facts.chapterPinned = !!L.chapterPin?.();
    // A book world says whether its example profiles are on (0.90.0).
    const pack = L.packById?.(L.campaignNow?.());
    // 0.127.0 (review): with its version, so one older than the people's lore is said.
    if (pack && L.isExamplesFile(pack.profiles)) facts.examples = { title: L.packTitle?.(pack.id, t) ?? pack.title, on: L.examplesOn(), installed: L.examplesInstalled(), version: game.modules?.get?.(L.EXAMPLES_ID)?.version ?? "" };
    // 0.127.0 (review): the companion module on, and no campaign found by the sources (not the GM's own "none"): said, with the book the world's name gives.
    else if (!pack && L.examplesOn() && L.setting("campaign") !== "none") {
      const guess = L.campaignFromWorld?.(game.world?.id, game.world?.title) ?? null;
      facts.examplesUnused = { guess: guess && L.isExamplesFile(L.packById(guess)?.profiles) ? L.packTitle?.(guess, t) ?? guess : "" };
    }
    let kinds = [null, null]; try { kinds = await Promise.all([L.loadMonsterBook("skald"), L.loadMonsterBook("vanrichten")]); } catch { kinds = [null, null]; }
    facts.tokenMixups = L.tokenNameMixups(L.getRecord(), (game.actors?.contents ?? []).filter((a) => L.isNpcActor(a)).map((a) => ({ id: a.id, name: a.name, tokenName: a.prototypeToken?.name ?? "", flags: a.flags })), { isCreature: (n) => L.sharedCreature(kinds[0], kinds[1], n) });
    return facts;
  };
  L.runSelfCheck = async () => {
    const facts = await L.selfCheckFactsNow();
    const check = L.selfCheck(facts, { t });
    const html = `<div class="lk-whisper lk-check"><h4>${L.escape(t("LOREKEEPER.Check.Title"))}</h4>${check.lines.map((l) => `<p>${L.escape(l)}</p>`).join("")}${check.warnings.length ? `<h4>${L.escape(t("LOREKEEPER.Check.Warnings"))}</h4>${check.warnings.map((w) => `<p class="lk-check-warn">${L.escape(w)}</p>`).join("")}` : `<p class="lk-check-ok">${L.escape(t("LOREKEEPER.Check.Well"))}</p>`}</div>`;
    console.log(`${L.ID} | self-check`, facts, check);
    try { await ChatMessage.create({ content: html, speaker: L.speaker(), whisper: [...new Set([game.user?.id, ...gmIds()])].filter(Boolean), flags: { [L.ID]: { check: true } } }); } catch (err) { warn("self-check card", err); }
    return check;
  };
  /** 0.127.0 (review): a book world without its the companion module (installed but off, or too old for its people's lore) is told once at login, by the active GM. */
  L.examplesAtLogin = () => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf) || !L.examplesInstalled() || !L.examplesMissingFor()) return false;
    const title = L.packTitle?.(L.campaignNow(), t) ?? "";
    ui.notifications?.warn?.(L.examplesOn() ? t("LOREKEEPER.Check.ExamplesOld", { title, version: game.modules?.get?.(L.EXAMPLES_ID)?.version ?? "", needed: L.EXAMPLES_LORE })
      : t("LOREKEEPER.Check.ExamplesOffWarn", { title }));
    return true;
  };

  // ---- the session recap ----
  /** Ask how far back and where, build the recap, post it, and mark the moment. */
  /**
   * Shown before it goes (0.65.0, the audit: Recap, Session end and Tell posted at once): the words in a box the GM can change;
   * Post, or Cancel (a button of its own, found live: only the window's close was there) and nothing goes. The edited html, or null.
   */
  L.previewBeforePost = async ({ title, html, ok = null }) => {
    const out = await foundry.applications.api.DialogV2.wait({ window: { title, resizable: true }, position: { width: 560 },
      content: `<p class="hint">${L.escape(t("LOREKEEPER.Preview.Hint"))}</p><div class="lk-preview" contenteditable="true">${html}</div>`,
      buttons: [{ action: "post", label: ok ?? t("LOREKEEPER.Preview.Post"), icon: "fa-solid fa-check", default: true, callback: (ev, button) => ({ html: button?.form?.querySelector?.(".lk-preview")?.innerHTML ?? html }) },
        { action: "cancel", label: t("LOREKEEPER.Preview.Cancel"), icon: "fa-solid fa-xmark" }],
      rejectClose: false });
    return out && typeof out === "object" && typeof out.html === "string" ? out.html : null;
  };
  /** The words of each tier in a box before they are told: { band: [paragraphs] } back, or null for Cancel. */
  L.editTexts = async ({ title, texts }) => {
    const bands = L.BANDS.filter((b) => texts?.[b]?.length);
    const out = await foundry.applications.api.DialogV2.wait({ window: { title, resizable: true }, position: { width: 520 },
      content: `<p class="hint">${L.escape(t("LOREKEEPER.Preview.Hint"))}</p>${bands.map((b) => `<label class="lk-preview-band"><b>${L.escape(t(`LOREKEEPER.Tier.${b}`))}</b><textarea name="${b}" rows="4">${L.escape(texts[b].join("\n\n"))}</textarea></label>`).join("")}`,
      buttons: [{ action: "send", label: t("LOREKEEPER.Preview.Send"), icon: "fa-solid fa-paper-plane", default: true,
        callback: (ev, button) => ({ texts: Object.fromEntries(bands.map((b) => [b, L.paragraphsOf(button?.form?.elements?.[b]?.value ?? texts[b].join("\n\n"))]).filter(([, lines]) => lines.length)) }) },
        { action: "cancel", label: t("LOREKEEPER.Preview.Cancel"), icon: "fa-solid fa-xmark" }],
      rejectClose: false });
    return out && typeof out === "object" && out.texts && Object.keys(out.texts).length ? out.texts : null;
  };
  L.postRecap = async () => {
    const last = L.setting("lastRecapAt") || null;
    const choice = await foundry.applications.api.DialogV2.wait({
      window: { title: t("LOREKEEPER.Recap.Title") },
      content: `<p>${L.escape(last ? t("LOREKEEPER.Recap.SinceLast", { date: new Date(last).toLocaleString() }) : t("LOREKEEPER.Recap.NoLast"))}</p><p><label>${L.escape(t("LOREKEEPER.Recap.Days"))} <input type="number" name="days" min="1" value="7" style="width:5em" /></label></p>`,
      buttons: [
        { action: "last", label: t("LOREKEEPER.Recap.FromLast"), disabled: !last, callback: (event, button) => ({ since: last, where: "chat" }) },
        { action: "days", label: t("LOREKEEPER.Recap.FromDays"), callback: (event, button) => ({ since: new Date(Date.now() - Number(button.form.elements.days.value || 7) * 86400000).toISOString(), where: "chat" }) },
        { action: "journal", label: t("LOREKEEPER.Recap.ToJournal"), callback: (event, button) => ({ since: last ?? new Date(Date.now() - Number(button.form.elements.days.value || 7) * 86400000).toISOString(), where: "journal" }) }
      ],
      rejectClose: false
    });
    if (!choice || typeof choice !== "object") return null;
    const model = L.recapModel(L.getRecord(), { since: choice.since, t });
    const title = t("LOREKEEPER.Recap.Heading", { date: stamp() });
    const html = await L.previewBeforePost({ title, html: L.recapHtml(model, { t, title, cliff: L.cliffNow?.() ?? null }) });
    if (html === null) return null;
    if (choice.where === "journal") {
      const journal = await L.ensureLoreJournal();
      await journal.createEmbeddedDocuments("JournalEntryPage", [{ name: title, type: "text", text: { content: html, format: 1 }, flags: { [L.ID]: { recap: true } } }]);
    } else {
      await ChatMessage.create({ content: html, speaker: L.speaker(), flags: { [L.ID]: { recap: true } } });
    }
    try { await game.settings.set(L.ID, "lastRecapAt", new Date().toISOString()); } catch (err) { warn("recap stamp", err); }
    ui.notifications?.info?.(t("LOREKEEPER.Recap.Posted", { count: model.count }));
    return model;
  };

  /**
   * Previously from Begin tonight (1.19.2, found live): no chooser, its words straight to the preview, from L.previouslySince. The
   * model when posted, null when the GM cancels.
   */
  L.postPreviouslyNow = async () => {
    if (!game.user?.isGM) return null;
    const since = L.previouslySince({ last: L.setting("lastRecapAt") || "", marks: L.setting("sagaMarks") ?? {}, now: Date.now() });
    const model = L.recapModel(L.getRecord(), { since, t });
    const title = t("LOREKEEPER.Recap.Heading", { date: stamp() });
    const html = await L.previewBeforePost({ title, html: L.recapHtml(model, { t, title, cliff: L.cliffNow?.() ?? null }) });
    if (html === null) return null;
    await ChatMessage.create({ content: html, speaker: L.speaker(), flags: { [L.ID]: { recap: true } } });
    try { await game.settings.set(L.ID, "lastRecapAt", new Date().toISOString()); } catch (err) { warn("recap stamp", err); }
    ui.notifications?.info?.(t("LOREKEEPER.Recap.Posted", { count: model.count }));
    return model;
  };

  // ---- The Lore as a compendium ----
  // For the GM alone (0.65.0, the audit): Foundry lets every player read a new world pack, and this one holds the Dramatis Personae.
  const GM_ONLY_PACK = Object.freeze({ PLAYER: "NONE", TRUSTED: "NONE", ASSISTANT: "OWNER" });
  /** A copy for the pack with none of the Lorekeeper's own markers: imported into another world, it is never taken for that world's own. */
  const unmarked = (journal) => {
    const data = journal.toCompendium ? journal.toCompendium() : structuredClone(journal);
    if (data.flags) delete data.flags[L.ID];
    for (const p of data.pages ?? []) if (p.flags) delete p.flags[L.ID];
    return data;
  };
  /** Copy The Lore and the Dramatis Personae into a world compendium of journals, made once and refreshed each time. */
  L.loreToCompendium = async () => {
    if (!game.user?.isGM) return null;
    const label = t("LOREKEEPER.Compendium.Label", { world: game.world?.title ?? game.world?.id ?? "" });
    const name = L.packId(game.world?.id ?? "world");
    let pack = game.packs?.get?.(`world.${name}`) ?? null;
    if (!pack) {
      try { pack = await foundry.documents.collections.CompendiumCollection.createCompendium({ label, name, type: "JournalEntry", package: "world", ownership: { ...GM_ONLY_PACK } }); }
      catch (err) { warn("could not make the compendium", err); ui.notifications?.warn?.(t("LOREKEEPER.Compendium.Failed")); return null; }
    } else {
      // Made before 0.65.0, players could read it: the GM's alone from now on.
      try { await pack.configure?.({ ownership: { ...GM_ONLY_PACK } }); } catch (err) { warn("could not close the compendium to players", err); }
    }
    const index = await pack.getIndex();
    const plan = L.compendiumPlan({ lore: L.loreJournal?.(), dramatis: L.dramatisJournal?.(), existing: [...index] });
    let copied = 0;
    for (const { source, replaces } of plan.copy) {
      try {
        if (replaces) { const old = await pack.getDocument(replaces); await old?.delete?.(); }
        await JournalEntry.implementation.create(unmarked(source), { pack: pack.collection });
        copied += 1;
      } catch (err) { warn(`could not copy ${source.name}`, err); }
    }
    ui.notifications?.info?.(t("LOREKEEPER.Compendium.DoneGm", { copied, label }));
    try { pack.render?.(true); } catch { /* fine */ }
    return pack;
  };

  // ---- pruning ----
  L.pruneNow = async () => {
    if (!game.user?.isGM) return null;
    const keep = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Prune.Title") }, content: `<p>${L.escape(t("LOREKEEPER.Prune.Hint", { kb: Math.round(L.recordSize(L.getRecord()) / 1024) }))}</p><input type="number" name="keep" min="5" value="30" style="width:6em" />`, ok: { label: t("LOREKEEPER.Prune.Go"), callback: (ev, b) => Number(b.form.elements.keep.value) || 30 }, rejectClose: false });
    if (!keep) return null;
    // Its Timeline page (a full copy of what it folds) only when something will fold (0.65.0, the audit: every press wrote one).
    if (!L.pruneBefell(L.getRecord(), { keep, t }).folded.length) { ui.notifications?.info?.(t("LOREKEEPER.Prune.Nothing")); return []; }
    await L.timelineToJournal({ chapter: "" });
    // Worked out in turn (review), so a meeting or read written meanwhile is never lost; the record before it into the backups.
    let folded = [], stopped = false;
    await L.serial(async () => {
      const now = L.getRecord();
      const { record, folded: f } = L.pruneBefell(now, { keep, t });
      folded = f;
      if (!folded.length) return;
      // Nothing pruned when the backup could not be kept (final review): what it folds away would have no way back.
      const kept = await L.backupRecord("LOREKEEPER.Prune.Title", now, { quiet: true });
      if (!kept) { stopped = true; return; }
      await L.saveRecord(record);
    });
    if (stopped) { ui.notifications?.error?.(t("LOREKEEPER.Restore.SaveFailedStopped")); return []; }
    if (!folded.length) { ui.notifications?.info?.(t("LOREKEEPER.Prune.Nothing")); return []; }
    try { await L.rebuildLore(); } catch (err) { warn("prune lore", err); }
    ui.notifications?.info?.(t("LOREKEEPER.Prune.Done", { faces: folded.length, lines: folded.reduce((n, f) => n + f.count, 0), kb: Math.round(L.recordSize(L.getRecord()) / 1024) }));
    return folded;
  };

  // ---- the session end ----
  /** 1.8.0 (S1A): one way to end the night. The old one-press (recap, timeline, backup, self-check) is a tick each in End the session. */
  L.sessionEnd = async () => (game.user?.isGM ? L.openSagaEnd?.() ?? null : null);

  // ---- the timeline to a page ----
  L.timelineToJournal = async ({ chapter = "", open = true } = {}) => {
    if (!game.user?.isGM) return null;
    const rows = L.timelineModel(L.getRecord(), { isGM: true, chapter: chapter || null, t });
    const title = chapter ? `${t("LOREKEEPER.Timeline.Title")}: ${chapter} (${stamp()})` : `${t("LOREKEEPER.Timeline.Title")} (${stamp()})`;
    const journal = await L.ensureDramatisJournal();
    const [page] = await journal.createEmbeddedDocuments("JournalEntryPage", [{ name: title, type: "text", text: { content: L.timelineHtml(rows, { t, title, chapter }), format: 1 }, flags: { [L.ID]: { timeline: true } } }]);
    ui.notifications?.info?.(t("LOREKEEPER.Timeline.Written", { count: rows.length }));
    if (page && open) L.openPage(page);
    return page;
  };

  // ---- every suggestion in one list (0.52.0) ----
  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
  let review = null;
  /** A sentence with the name it suggested picked out, escaped. */
  const markIn = (text, name) => {
    const s = L.escape(text ?? ""), n = L.escape(name ?? "");
    const i = n ? s.toLowerCase().indexOf(n.toLowerCase()) : -1;
    return i < 0 ? s : `${s.slice(0, i)}<mark>${s.slice(i, i + n.length)}</mark>${s.slice(i + n.length)}`;
  };

  /**
   * Every tie the Relationships sections suggest and every faction the profiles name, for every face at once: who, the
   * sentence, the kind (guessed, to change), Confirm or Dismiss; filters for ties or factions; Confirm all shown, asked in place.
   */
  class LorekeeperTieReview extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-lorekeeper-ties", tag: "div", classes: ["lorekeeper", "lorekeeper-ties"],
      window: { title: "LOREKEEPER.Review.Title", icon: "fa-solid fa-people-arrows", resizable: true },
      position: { width: 640, height: 660 },
      actions: { filter: LorekeeperTieReview.#onFilter, confirmRow: LorekeeperTieReview.#onConfirmRow, dismissRow: LorekeeperTieReview.#onDismissRow,
        confirmAll: LorekeeperTieReview.#onConfirmAll, confirmAllYes: LorekeeperTieReview.#onConfirmAllYes, confirmAllNo: LorekeeperTieReview.#onConfirmAllNo, lookAgain: LorekeeperTieReview.#onLookAgain,
        makeFaction: LorekeeperTieReview.#onMakeFaction, makeAllFactions: LorekeeperTieReview.#onMakeAllFactions,
        everyFace: LorekeeperTieReview.#onEveryFace, factionWords: LorekeeperTieReview.#onFactionWords, toggleFeud: LorekeeperTieReview.#onToggleFeud, removeFeud: LorekeeperTieReview.#onRemoveFeud, addFeud: LorekeeperTieReview.#onAddFeud, addBookFeuds: LorekeeperTieReview.#onAddBookFeuds }
    };
    static PARTS = { body: { template: "modules/the-lorekeeper/templates/review.hbs" } };

    filter = "all";
    /** One face only, from its hover card (0.58.0); null for every face. */
    face = null;
    choices = {};
    asking = false;
    shown = [];
    confirmable = [];
    // Read once when the window opens (review: every click read every Dramatis page again); Look again reads afresh.
    rows = null;

    async _prepareContext() {
      // The factions the campaign's book names, to make with a press (0.53.0); members follow in the list below.
      const book = await L.factionBookNow();
      this.bookList = book.list;
      this.bookFeuds = book.feuds ?? [];
      const starter = L.starterFactions(book.list, L.getRecord());
      // Between factions (0.54.0): each feud's kind, its eye, remove; the book's added; one of the GM's own.
      const rec = L.getRecord();
      const byId = new Map((rec.factions ?? []).map((x) => [x.id, x]));
      const pill = (x) => ({ name: x.name, colour: x.colour, ink: L.factionInk(x.colour) });
      const kinds = (bond) => L.FEUD_KINDS.map((k) => ({ value: k, label: t(`LOREKEEPER.Feud.${k}`), selected: k === bond }));
      const missing = L.missingBookFeuds(rec, this.bookFeuds).length;
      const between = { show: byId.size >= 2, missing, missingText: t("LOREKEEPER.Review.BookFeuds", { n: missing }), kinds: kinds("enemy"),
        factions: [...byId.values()].map((x, i) => ({ id: x.id, name: x.name, second: i === 1 })),
        feuds: (rec.feuds ?? []).filter((x) => byId.has(x.a) && byId.has(x.b)).map((x) => ({ id: x.id, a: pill(byId.get(x.a)), b: pill(byId.get(x.b)), label: x.label, shown: !!x.shown, options: kinds(x.bond) })) };
      const toMake = starter.filter((f) => !f.made).length;
      if (this.face && !rec.subjects?.[this.face]) this.face = null;
      const view = L.tieReviewView(this.rows ??= L.tieReviewNow(), { filter: this.filter, t, choices: this.choices, face: this.face });
      // On one face: who, and every faction they are not in to put them in, the ones their page suggests first (0.58.0).
      const fe = this.face ? rec.subjects?.[this.face] ?? null : null;
      const sugIds = new Set((this.rows ?? []).filter((r) => r.type === "faction" && r.key === this.face).map((r) => r.faction.id));
      const worn = new Set(fe?.factions ?? []);
      const face = fe ? { key: this.face, only: t("LOREKEEPER.Review.OnlyFace", { name: fe.mask?.realName || fe.name }), empty: t("LOREKEEPER.Review.FaceEmpty", { name: fe.mask?.realName || fe.name }),
        put: [...byId.values()].filter((x) => !worn.has(x.id)).sort((a, b) => sugIds.has(b.id) - sugIds.has(a.id)).map((x) => ({ id: x.id, label: sugIds.has(x.id) ? t("LOREKEEPER.Factions.PutSuggested", { name: x.name }) : x.name })) } : null;
      // Clear ones first, a line, then those that only name a faction (0.55.0, pick B); Confirm takes what is above the line.
      const split = L.reviewSplit(view.rows);
      this.shown = view.rows;
      this.confirmable = split.clear;
      const dress = (r, weak = false) => ({ ...r, weak, isTie: r.type === "tie", saidHtml: markIn(r.label, r.type === "tie" ? r.bName : r.faction.name) });
      const hasNamed = split.named.length > 0;
      const rows = [...split.clear.map((r) => dress(r)), ...(hasNamed ? [{ divider: true }] : []), ...split.named.map((r) => dress(r, true))];
      const f = (id, key) => ({ id, label: t(key, { n: view.counts[id] }), active: this.filter === id });
      if (face) between.show = false;
      // 0.127.0 (review): a book whose factions are in the companion module that is off says why it has none, as a campaign not found does.
      const examplesOff = !!book.campaign && L.packById?.(book.campaign)?.factionsFrom === "book" && L.examplesMissingFor?.(book.campaign) && !L.examplesOn();
      const noBook = face ? "" : examplesOff ? t("LOREKEEPER.Review.NoBookExamples", { title: L.packTitle?.(book.campaign, t) ?? book.campaign }) : book.campaign ? "" : L.noBookLine(L.sourceRoots?.() ?? []);
      return { face, between, bookFactions: starter, hasBook: !face && starter.length > 0, noBook, toMake, makeAllText: t("LOREKEEPER.Review.MakeAll", { n: toMake }),
        empty: !view.counts.all, none: !view.rows.length, rows, hasNamed, hasClear: split.clear.length > 0, namedText: t("LOREKEEPER.Review.NamedOnly", { n: split.named.length }), filters: [f("all", "LOREKEEPER.Review.All"), f("ties", "LOREKEEPER.Review.Ties"), f("factions", "LOREKEEPER.Review.Factions")],
        and: t("LOREKEEPER.Review.And"), joins: t("LOREKEEPER.Review.Joins"), hiddenNote: t("LOREKEEPER.Review.HiddenFaction"), kindLabel: t("LOREKEEPER.Review.Kind"),
        asking: this.asking, askText: t(hasNamed ? (this.filter === "factions" ? "LOREKEEPER.Review.ConfirmClearAskFactions" : "LOREKEEPER.Review.ConfirmClearAsk") : (this.filter === "factions" ? "LOREKEEPER.Review.ConfirmAllAskFactions" : "LOREKEEPER.Review.ConfirmAllAsk"), { n: split.clear.length }), confirmAllText: t(hasNamed ? "LOREKEEPER.Review.ConfirmClear" : "LOREKEEPER.Review.ConfirmAll", { n: split.clear.length }) };
    }

    _onRender() {
      // A kind picked is kept without a redraw, and used when the row is confirmed.
      for (const sel of this.element?.querySelectorAll?.("select[data-row]") ?? []) sel.addEventListener("change", () => { this.choices[sel.dataset.row] = sel.value; });
      // Put in a faction from the one face's header (0.58.0), then the profiles read again.
      for (const sel of this.element?.querySelectorAll?.(".lk-review-put") ?? []) sel.addEventListener("change", async () => {
        if (!sel.value) return;
        try { await L.confirmFactionSuggestionNow(sel.dataset.key, sel.value); } catch (err) { warn("put in a faction", err); }
        this.rows = null; this.render();
      });
      // A feud's kind is saved as it is picked (0.54.0).
      for (const sel of this.element?.querySelectorAll?.("select[data-feud]") ?? []) sel.addEventListener("change", () => { L.setFeudNow(sel.dataset.feud, { bond: sel.value }).catch((err) => warn("feud", err)); });
    }

    #row(id) { return this.shown.find((r) => r.id === id) ?? null; }
    /** Rows decided here leave the list at once, a tie's pair however it was suggested. */
    #drop(done) {
      const ties = new Set(done.filter((r) => r.type === "tie").map((r) => L.tieKey(r.a, r.b)));
      const ids = new Set(done.map((r) => r.id));
      this.rows = (this.rows ?? []).filter((r) => !ids.has(r.id ?? (r.type === "tie" ? `tie:${r.a}|${r.b}` : `faction:${r.key}|${r.faction.id}`)) && !(r.type === "tie" && ties.has(L.tieKey(r.a, r.b))));
      for (const r of done) delete this.choices[r.id];
    }
    /** Confirmed in one save, each with the kind picked; one decided elsewhere meanwhile is left alone (L.applySuggestions). */
    async #confirm(rows) {
      if (!rows.length) return;
      await L.applySuggestionsNow(rows, this.choices);
      this.#drop(rows);
    }

    static #onFilter(event, target) { this.filter = target?.dataset?.filter ?? "all"; this.asking = false; this.render(); }
    static async #onConfirmRow(event, target) {
      this.asking = false;
      const r = this.#row(target?.dataset?.row);
      if (!r) return;
      // A tie opens a small card first (0.81.0): its kind, who serves, and short words the players can read.
      if (r.type === "tie") { const made = await L.tieCardNow(r, this.choices[r.id]); if (made) this.#drop([r]); this.render(); return; }
      await this.#confirm([r]); this.render();
    }
    static async #onDismissRow(event, target) {
      this.asking = false;
      const r = this.#row(target?.dataset?.row);
      if (r?.type === "tie") await L.dismissTieNow(r.a, r.b);
      else if (r) await L.dismissFactionSuggestionNow(r.key, r.faction.id);
      if (r) this.#drop([r]);
      this.render();
    }
    static #onConfirmAll() { this.asking = true; this.render(); }
    static #onConfirmAllNo() { this.asking = false; this.render(); }
    static async #onConfirmAllYes() { await this.#confirm([...this.confirmable]); this.asking = false; this.render(); }
    static #onEveryFace() { this.face = null; this.asking = false; this.render(); }
    static #onLookAgain() { this.rows = null; this.asking = false; this.render(); }
    /** One of the book's factions made (hidden), then the profiles read again for its members. */
    static async #onMakeFaction(event, target) {
      const f = (this.bookList ?? [])[Number(target?.dataset?.index)];
      if (f) await L.makeStarterFactionsNow([f], this.bookFeuds ?? []);
      this.rows = null; this.asking = false; this.filter = "factions"; this.render();
    }
    /** A faction's line of what anyone knows of it, in the GM's words (0.55.0); shown on its page in The Lore once known. */
    static async #onFactionWords(event, target) {
      // Starting from the book's line when the faction has none of its own (made before 0.55.0, review).
      const bookLine = (f) => { const row = L.starterFactions(this.bookList ?? [], { factions: [f] }).find((x) => x.made); return row ? (this.bookList ?? [])[row.index]?.about ?? null : null; };
      const id = target?.dataset?.id;
      const f = (L.getRecord().factions ?? []).find((x) => x.id === id);
      if (!f) return;
      const text = await foundry.applications.api.DialogV2.prompt({
        window: { title: t("LOREKEEPER.Review.WordsTitle", { name: f.name }) },
        content: `<p class="hint">${L.escape(t("LOREKEEPER.Review.WordsHint"))}</p><textarea name="about" rows="5" style="width: 100%">${L.escape(f.about ?? bookLine(f) ?? "")}</textarea>`,
        ok: { label: t("LOREKEEPER.Review.WordsSave"), callback: (ev, button) => button.form.elements.about.value },
        rejectClose: false
      });
      if (typeof text === "string") await L.setFactionAboutNow(id, text);
      this.render();
    }
    /** A feud shown to the players, or hidden again. */
    static async #onToggleFeud(event, target) {
      const f = (L.getRecord().feuds ?? []).find((x) => x.id === target?.dataset?.feud);
      if (f) await L.setFeudNow(f.id, { shown: !f.shown });
      this.render();
    }
    static async #onRemoveFeud(event, target) { if (target?.dataset?.feud) await L.removeFeudNow(target.dataset.feud); this.render(); }
    /** One of the GM's own: two factions and a kind; two the same, or a pair tied already, is refused with a word. */
    static async #onAddFeud() {
      const val = (n) => this.element?.querySelector?.(`select[name="${n}"]`)?.value ?? "";
      const added = await L.addFeudNow({ a: val("feudA"), b: val("feudB"), bond: val("feudKind") || "enemy" });
      if (!added) ui.notifications?.warn?.(t("LOREKEEPER.Review.FeudRefused"));
      this.render();
    }
    static async #onAddBookFeuds() { await L.addBookFeudsNow(this.bookFeuds ?? []); this.render(); }
    static async #onMakeAllFactions() { await L.makeStarterFactionsNow(this.bookList ?? [], this.bookFeuds ?? []); this.rows = null; this.asking = false; this.filter = "factions"; this.render(); }
  }
  L.TieReview = LorekeeperTieReview;
  // ---- What's new (0.58.0): its own window, with ticks. What changed since this world last ran the
  // Lorekeeper (data/whats-new.json), each change with Show me and a tick once tried; Run them all ticks what it checks. ----
  let whatsNewBook = null;
  L.whatsNewBookNow = async () => {
    try {
      whatsNewBook ??= globalThis.fetch(`modules/${L.ID}/data/whats-new.json`, { cache: "no-store" }).then((res) => { if (!res?.ok) throw new Error(`whats-new.json ${res?.status}`); return res.json(); });
      return await whatsNewBook;
    } catch (err) { whatsNewBook = null; warn("what's new", err); return { floor: "", versions: [] }; }
  };
  // The version these files are (as the install check reads it): the server's list can be a launch behind.
  const builtVersion = () => L.BUILD?.version ?? game.modules.get(L.ID)?.version ?? "";
  /** Where each change's Show me goes. */
  const SHOWS = {
    factions: () => L.openFactions(null),
    // 1.52.0: the ring of every faction (2A), and Start here (1A).
    factionChart: () => L.openFactionPage(null, { chart: true }),
    startHere: () => L.openCard({ tab: "settings", section: "start" }),
    ties: () => L.openTieReview(),
    rehearsal: () => L.openRehearsal?.(),
    web: () => L.openWeb({ mode: "web" }),
    settings: (group, setting) => L.openCard({ tab: "settings", group: group ?? L.settingHeadingOf?.(setting)?.group ?? null, lit: setting ?? null }),
    faces: () => L.openCard({ tab: "faces" }),
    scene: () => L.openCard({ tab: "scene" }),
    lore: () => { const j = L.loreJournal?.(); if (!j) return ui.notifications?.info?.(t("LOREKEEPER.WhatsNew.NoLore")); return j.sheet?.render(true); },
    timeline: () => L.openTimeline?.(),
    start: () => L.openGettingStarted?.(),
    aliases: () => L.tidyOldAliasesAsked?.(),
    // The Session tab (0.129.0).
    session: () => L.openCard({ tab: "session" }),
    // 1.38.0: the tables the players roll.
    tables: () => L.openTables?.(),
    // 1.47.0: the Size Up voices.
    sizeUpVoices: () => L.openSizeUpVoices?.(),
    voiceLines: () => L.openVoiceLines?.()
  };
  L.whatsNewShow = async (show, group = null, setting = null) => { try { await SHOWS[show]?.(group, setting); } catch (err) { warn("show me", err); } };
  const ticksNow = () => { const v = L.setting("whatsNewTicks"); return Array.isArray(v) ? v : []; };
  // Ticks saved one at a time (review: two quick ticks, or a run ticking meanwhile, overwrote each other).
  let ticking = Promise.resolve();
  /** A change ticked as tried, or not. */
  L.setWhatsNewTickNow = (id, on) => (ticking = ticking.then(async () => {
    const set = new Set(ticksNow());
    if (on) set.add(id); else set.delete(id);
    await game.settings.set(L.ID, "whatsNewTicks", [...set]);
  }).catch((err) => warn("what's new tick", err)));

  class LorekeeperWhatsNew extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      id: "the-lorekeeper-whats-new", tag: "div", classes: ["lorekeeper", "lorekeeper-whats-new"],
      window: { title: "LOREKEEPER.WhatsNew.Title", icon: "fa-solid fa-star", resizable: true },
      position: { width: 640, height: 560 }
    };
    selected = null;
    async _renderHTML() {
      const book = await L.whatsNewBookNow();
      const current = builtVersion();
      const since = L.setting("whatsNewFrom") || book.floor || "";
      const versions = L.whatsNewSince(book, { since, current });
      return L.whatsNewHtml(L.whatsNewView(versions, { ticks: ticksNow(), selected: this.selected, since, book, current }), { t });
    }
    _replaceHTML(result, content) {
      L.keepScroll(content, [".lk-wn-main", ".lk-wn-side"], () => { content.innerHTML = result; });
      const on = (sel, type, fn) => content.querySelectorAll(sel).forEach((el) => el.addEventListener(type, () => fn(el)));
      on('[data-lk-wn="version"]', "click", (el) => { this.selected = el.dataset.version; this.render(); });
      on('[data-lk-wn="tick"]', "change", (el) => { L.setWhatsNewTickNow(el.dataset.id, el.checked).then(() => this.render()); });
      on('[data-lk-wn="show"]', "click", (el) => L.whatsNewShow(el.dataset.show, el.dataset.group ?? null, el.dataset.setting ?? null));
      on('[data-lk-wn="rehearse"]', "click", () => L.openRehearsal?.());
      on('[data-lk-wn="since"]', "change", (el) => { game.settings.set(L.ID, "whatsNewFrom", el.value).then(() => { this.selected = null; this.render(); }).catch((err) => warn("what's new since", err)); });
      on('[data-lk-wn="done"]', "click", () => this.close());
    }
  }
  let whatsNew = null;
  /** What's new, the Gamemaster's alone; render({ force: true }) raises it once drawn. */
  L.openWhatsNew = () => {
    if (!game.user?.isGM) return null;
    whatsNew ??= new LorekeeperWhatsNew();
    whatsNew.render({ force: true });
    return whatsNew;
  };
  L.refreshWhatsNew = () => { if (whatsNew?.rendered) whatsNew.render(); };
  // ---- Getting started (0.59.0): four short steps for a world new to the Lorekeeper. ----
  /** This world's likely lore (item 6): its biggest folders and loose journals of text, never the Lorekeeper's own, nor a folder inside one offered. */
  L.sourceCandidatesNow = () => {
    // The module's own folder and what is in it (its Handouts too) are never lore (review).
    const ownFolder = L.ownFolder();
    const own = new Set([L.loreJournal?.()?.id, L.rulingsJournal?.()?.id, L.dramatisJournal?.()?.id, ...game.journal.contents.filter((j) => ownFolder && (j.folder?.id === ownFolder.id || (j.folder?.ancestors ?? []).some((a) => a.id === ownFolder.id))).map((j) => j.id),
      // Its other journals too (runtime audit): Your lore, a pack journal, the guide.
      ...game.journal.contents.filter((j) => ["ownLore", "packJournal", "guide"].some((k) => j.getFlag?.(L.ID, k))).map((j) => j.id)].filter(Boolean));
    const textPages = (j) => (j.pages?.contents ?? []).filter((p) => p.type === "text").length;
    const pages = new Map();
    const journals = game.journal.contents.map((j) => {
      const n = own.has(j.id) ? 0 : textPages(j);
      // Each folder counts the pages of every journal under it, at any depth.
      for (const f of [j.folder, ...(j.folder?.ancestors ?? [])].filter(Boolean)) pages.set(f.id, (pages.get(f.id) ?? 0) + n);
      return { id: j.id, name: j.name, folder: j.folder?.id ?? null, pages: n, own: own.has(j.id) };
    });
    const folders = game.folders.contents.filter((f) => f.type === "JournalEntry").map((f) => ({ id: f.id, name: f.name, pages: pages.get(f.id) ?? 0, own: f.id === ownFolder?.id, ancestors: (f.ancestors ?? []).map((a) => a.id) }));
    return L.sourceCandidates({ folders, journals });
  };
  /** The voices to choose from: by the campaign, the module's, the GM's own, none. */
  const voiceChoices = () => [["auto", t("LOREKEEPER.Voice.autoPack")], ...(L.MODULE_VOICES ?? ["skald", "vanrichten"]).map((v) => [v, t(`LOREKEEPER.Voice.${v}`)]),
    ...(L.installedVoices?.() ?? []).map((v) => [`custom:${v.id}`, v.name]), ["off", t("LOREKEEPER.Voice.off")]].map(([id, label]) => ({ id, label }));
  /** One step's answer saved the moment the GM moves on. */
  L.saveGettingStartedStep = async (step, values) => {
    if (!game.user?.isGM) return;
    if (step === "campaign") {
      const v = values[0] ?? "none";
      const detected = L.activePackId({ setting: "auto", roots: L.sourceRoots?.() ?? [] });
      // My own campaign kept as none (review: saved as auto, a folder ticked next could switch a pack on).
      await game.settings.set(L.ID, "campaign", v === "none" ? "none" : v === (detected ?? "none") ? "auto" : v);
    } else if (step === "sources") {
      // Those offered here as ticked; any other source the world already had is kept.
      const offered = new Set(L.sourceCandidatesNow().map((c) => `${c.type}:${c.id}`));
      const keep = (L.setting("sources") ?? []).filter((x) => !offered.has(`${x.type}:${x.id}`));
      const picked = values.map((v) => { const at = v.indexOf(":"); return { type: v.slice(0, at), id: v.slice(at + 1) }; });
      await game.settings.set(L.ID, "sources", [...keep, ...picked]);
      // A choice only when there was something to choose (review: Next on an empty step stopped the login looking for good).
      if (offered.size) await game.settings.set(L.ID, "sourcesChosen", true);
      try { await L.loadSourcePages?.(); } catch (err) { warn("lore sources", err); }
    } else if (step === "voice") {
      await game.settings.set(L.ID, "monsterVoice", values[0] ?? "auto");
    } else if (step === "look") {
      // The table colour (window frame); a look's name from an older page still sets the look.
      if (L.TABLE_COLOURS?.[values[0]] || values[0] === "own") { if (values[0] !== L.tableNow?.().id || L.tableNow?.().source !== "set") await game.settings.set(L.ID, "tableColour", values[0]); }
      else if (values[0] && values[0] !== L.lookOf(L.setting("look") ?? {}).preset) await L.setLookPresetNow?.(values[0]);
    } else if (step === "personas") {
      await game.settings.set(L.ID, "personas", values[0] !== "off");
      await game.settings.set(L.ID, "setupPending", false);
    }
  };
  /** Finished or skipped: tokens may become someone by themselves again (as personas are set). */
  L.finishGettingStarted = async () => {
    if (!game.user?.isGM) return;
    await game.settings.set(L.ID, "setupPending", false);
  };

  class LorekeeperGettingStarted extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      id: "the-lorekeeper-getting-started", tag: "div", classes: ["lorekeeper", "lorekeeper-getting-started"],
      window: { title: "LOREKEEPER.GettingStarted.Title", icon: "fa-solid fa-compass", resizable: true },
      position: { width: 560, height: "auto" }
    };
    at = 0;
    // Closed on All set: finished (review: the X there left the wait on for good).
    async close(options) { if (L.GETTING_STARTED_STEPS[this.at] === "done") await L.finishGettingStarted(); return super.close(options); }
    async _renderHTML() {
      const step = L.GETTING_STARTED_STEPS[this.at];
      const model = L.gettingStartedModel({
        step, packs: L.packs().map((p) => ({ id: p.id, title: L.packTitle?.(p.id) ?? p.title, profiles: p.profiles })), examples: L.examplesOn(), style: !!L.byStyle?.(), detected: L.activePackId({ setting: "auto", roots: L.sourceRoots?.() ?? [] }),
        sources: L.setting("sources") ?? [], candidates: step === "sources" ? L.sourceCandidatesNow() : [], voices: voiceChoices(),
        settings: { look: L.setting("look") ?? {}, tableColour: L.setting("tableColour") ?? "", tableColourOwn: L.setting("tableColourOwn") ?? {}, tableSuggested: L.tableNow?.().id, campaign: L.setting("campaign") ?? "auto", monsterVoice: L.setting("monsterVoice") ?? "auto", personas: L.setting("personas") }
      });
      return L.gettingStartedHtml(model, { t, style: !!L.byStyle?.() });
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      const values = () => [...content.querySelectorAll('input[name="lk-gs"]:checked')].map((i) => i.value);
      const go = (el, fn) => el?.addEventListener("click", () => Promise.resolve(fn()).catch((err) => warn("getting started", err)));
      go(content.querySelector('[data-lk-gs="next"]'), async () => { await L.saveGettingStartedStep(L.GETTING_STARTED_STEPS[this.at], values()); this.at = Math.min(this.at + 1, L.GETTING_STARTED_STEPS.length - 1); this.render(); });
      go(content.querySelector('[data-lk-gs="back"]'), () => { this.at = Math.max(0, this.at - 1); this.render(); });
      go(content.querySelector('[data-lk-gs="skip"]'), async () => { await L.finishGettingStarted(); this.close(); });
      go(content.querySelector('[data-lk-gs="finish"]'), async () => { await L.finishGettingStarted(); this.close(); });
      go(content.querySelector('[data-lk-gs="guide"]'), () => L.addGuideNow());
      go(content.querySelector('[data-lk-gs="rehearse"]'), async () => { await L.finishGettingStarted(); L.openRehearsal?.(); this.close(); });
      // A choice shows as chosen at once (a radio's ring, a box's tick).
      for (const i of content.querySelectorAll('input[name="lk-gs"]')) i.addEventListener("change", () => { for (const x of content.querySelectorAll(".lk-gs-choice, .lk-gs-look, .lk-table-tile")) x.classList.toggle("on", !!x.querySelector("input")?.checked); });
    }
  }
  let gettingStarted = null;
  /** Getting started, the Gamemaster's alone, from its first step. */
  L.openGettingStarted = () => {
    if (!game.user?.isGM) return null;
    gettingStarted ??= new LorekeeperGettingStarted();
    gettingStarted.at = 0;
    gettingStarted.render({ force: true });
    return gettingStarted;
  };

  // ---- Settings to another world (0.60.0) ----
  /** This world's Lorekeeper choices saved as a file. */
  L.exportSettingsNow = () => {
    if (!game.user?.isGM) return null;
    const file = L.settingsFile({ get: (k) => L.setting(k), version: L.BUILD?.version ?? "" });
    foundry.utils.saveDataToFile(JSON.stringify(file, null, 2), "application/json", `lorekeeper-settings-${game.world?.id ?? "world"}.json`);
    return file;
  };
  const pickFile = (accept) => new Promise((resolve) => {
    const input = globalThis.document.createElement("input");
    input.type = "file"; input.accept = accept;
    input.addEventListener("change", () => resolve(input.files?.[0] ?? null));
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
  /** A settings file from another world loaded here, after a question that says how many it replaces. */
  L.importSettingsNow = async () => {
    if (!game.user?.isGM) return 0;
    const file = await pickFile(".json,application/json");
    if (!file) return 0;
    const read = L.settingsFromFile(await file.text(), { voices: L.installedVoices?.().map((v) => v.id) ?? [], packs: (L.packs?.() ?? []).map((p) => p.id) });
    if (read.problem) { ui.notifications?.error?.(t(read.problemKey)); return 0; }
    // Each change said, this world's value to the file's (player audit); nothing that would not change is set.
    const changes = L.settingsChanges(read.settings, (k) => L.setting(k));
    if (!changes.length) { ui.notifications?.info?.(t("LOREKEEPER.SettingsCopy.NoChanges")); return 0; }
    const n = changes.length;
    const name = (k) => (game.i18n.has?.(`LOREKEEPER.Settings.${k}`) ? t(`LOREKEEPER.Settings.${k}`) : k);
    const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.SettingsCopy.Import") }, rejectClose: false,
      content: `<p>${L.escape(t("LOREKEEPER.SettingsCopy.ImportAsk", { n, file: file.name }))}</p><ul>${changes.map((c) => `<li><b>${L.escape(name(c.key))}</b>: ${L.escape(L.settingShown(c.from, t))} &rarr; ${L.escape(L.settingShown(c.to, t))}</li>`).join("")}</ul>` });
    if (!yes) return 0;
    // What it replaces, kept first (0.65.0, the audit: a load could not be undone).
    await game.settings.set(L.ID, "settingsUndo", L.settingsUndoOf(changes, { file: file.name, at: new Date().toISOString() }));
    for (const { key: k, to: v } of changes) { try { await game.settings.set(L.ID, k, v); } catch (err) { warn(`setting ${k}`, err); } }
    ui.notifications?.info?.(read.skipped.length ? t("LOREKEEPER.SettingsCopy.LoadedSkipped", { n, m: read.skipped.length }) : t("LOREKEEPER.SettingsCopy.Loaded", { n }));
    ui.notifications?.info?.(t("LOREKEEPER.SettingsCopy.LoadedUndo"));
    return n;
  };
  /** Undo the last load: every setting it changed put back as it was, asked first. */
  L.undoSettingsLoadNow = async () => {
    if (!game.user?.isGM) return 0;
    const u = L.setting("settingsUndo");
    if (!u?.values?.length) { ui.notifications?.info?.(t("LOREKEEPER.SettingsCopy.NothingToUndo")); return 0; }
    const n = u.values.length;
    const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.SettingsCopy.Undo") }, rejectClose: false,
      content: `<p>${L.escape(t("LOREKEEPER.SettingsCopy.UndoAsk", { n, file: u.file ?? "" }))}</p>` });
    if (!yes) return 0;
    for (const { key, value } of u.values) { try { await game.settings.set(L.ID, key, value); } catch (err) { warn(`setting ${key}`, err); } }
    await game.settings.set(L.ID, "settingsUndo", null);
    ui.notifications?.info?.(t("LOREKEEPER.SettingsCopy.Undone", { n, file: u.file ?? "" }));
    return n;
  };

  // ---- Campaign packs as a file (A) and as a journal (C) (0.60.0) ----
  const esc = (s) => L.escape(s);
  /** This world's own, gathered for a pack: profiles from the Dramatis pages, the record, the names, the voice. */
  const worldForPack = async () => {
    const record = L.getRecord();
    const profiles = {};
    for (const [key, e] of Object.entries(record.subjects ?? {})) {
      if (e?.rehearsal || e?.extra) continue;
      const sections = L.pageSections?.(key) ?? {};
      if (!Object.keys(sections).length && !String(e.quote ?? "").trim()) continue;
      profiles[e.mask?.realName || e.name] = { quote: String(e.quote ?? ""), aliases: [...(e.aliases ?? [])], sections };
    }
    const v = L.voiceNow?.() ?? null;
    let voice = null;
    if (v?.startsWith("custom:")) {
      const book = await L.loadMonsterBook?.(v);
      const name = L.installedVoices?.().find((x) => x.id === v.slice(7))?.name ?? v.slice(7);
      if (book && typeof book === "object") voice = { name, book };
    } else if (v && (L.MODULE_VOICES ?? []).includes(v)) voice = v;
    return { record, profiles, voice, names: L.setting("personaNames"), personas: L.personaCampaign?.() ?? "default", factionRolls: L.factionRollsOn?.() === false ? "off" : "on" };
  };
  const partLabel = (part, n, voice) => (part === "voice" ? t("LOREKEEPER.PackFile.PartVoice", { voice: voice ?? t("LOREKEEPER.PackFile.NoVoice") }) : t("LOREKEEPER.PackFile.PartCount", { part: t(`LOREKEEPER.PackFile.Part.${part}`), n }));
  const voiceLabel = (v) => (typeof v === "string" ? t(`LOREKEEPER.Voice.${v}`) : v?.name ?? null);
  /** Save this world as a pack (A): its name, the parts ticked, a file. */
  L.savePackNow = async () => {
    if (!game.user?.isGM) return null;
    const w = await worldForPack();
    const full = L.packFromWorld({ title: game.world?.title ?? "", parts: L.PACK_PARTS, ...w });
    const holds = L.packHolds(full);
    const counts = { profiles: holds.profiles, factions: holds.factions, names: holds.names, voice: holds.voice };
    const ticks = L.PACK_PARTS.map((p) => `<label class="lk-check"><input type="checkbox" name="part-${p}" ${counts[p] ? "checked" : "disabled"} /> ${esc(partLabel(p, counts[p], voiceLabel(full.voice)))}</label>`).join("");
    const got = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.PackFile.Save") }, rejectClose: false,
      content: `<p>${esc(t("LOREKEEPER.PackFile.SaveAsk"))}</p><label>${esc(t("LOREKEEPER.PackFile.Name"))} <input type="text" name="title" value="${esc(game.world?.title ?? "")}" /></label>${ticks}`,
      ok: { label: t("LOREKEEPER.PackFile.SaveButton"), callback: (ev, b) => ({ title: b.form.elements.title?.value ?? "", parts: L.PACK_PARTS.filter((p) => b.form.elements[`part-${p}`]?.checked) }) } });
    if (!got || !String(got.title).trim()) return null;
    const pack = L.packFromWorld({ title: got.title, parts: got.parts, ...w });
    if (!pack.id) return null;
    foundry.utils.saveDataToFile(JSON.stringify(pack, null, 2), "application/json", `lorekeeper-pack-${pack.id}.json`);
    return pack;
  };
  /** The installed packs registered again from the setting, on every client when it changes (review: only the installing GM's did). */
  L.reloadInstalledPacks = () => {
    for (const p of L.packs?.() ?? []) if (p.installed) { L.unregisterPack(p.id); L.forgetProfileBook?.(p.id); }
    for (const p of L.setting("installedPacks") ?? []) { L.registerPack({ ...p, installed: true }); L.forgetProfileBook?.(p.id); }
    L.resetMonsterBooks?.();
    L.refreshCard?.();
  };
  /** What a pack holds, as the install question says it. */
  const holdsHtml = (pack) => {
    const h = L.packHolds(pack);
    return `<ul>${["profiles", "factions", "feuds", "names"].filter((p) => h[p]).map((p) => `<li>${esc(partLabel(p, h[p]))}</li>`).join("")}${h.voice ? `<li>${esc(t("LOREKEEPER.PackFile.PartVoice", { voice: voiceLabel(pack.voice) }))}${h.creatures ? ` (${esc(t("LOREKEEPER.PackFile.Creatures", { n: h.creatures }))})` : ""}</li>` : ""}</ul>`;
  };
  /** Install a pack from a file (A): what it holds shown, its voice installed with it, then on the pack list (and in use, if ticked). */
  L.installPackNow = async () => {
    if (!game.user?.isGM) return null;
    const file = await pickFile(".json,application/json");
    if (!file) return null;
    const read = L.packFromFile(await file.text());
    if (read.problem) { ui.notifications?.error?.(t(read.problemKey)); return null; }
    const pack = read.pack;
    const there = L.packById(pack.id);
    if (there && !there.installed) { ui.notifications?.warn?.(t("LOREKEEPER.PackFile.Taken", { title: L.packTitle(pack.id) })); return null; }
    // "Use it here" starts ticked only in a world with no pack in use (review ruling): a book world keeps its book's pack unless the GM says.
    const got = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.PackFile.Install") }, rejectClose: false,
      content: `<p>${esc(t(there ? "LOREKEEPER.PackFile.ReplaceAsk" : "LOREKEEPER.PackFile.InstallAsk", { title: pack.title, file: file.name }))}</p>${holdsHtml(pack)}<label class="lk-check"><input type="checkbox" name="use"${L.campaignNow?.() ? "" : " checked"} /> ${esc(t("LOREKEEPER.PackFile.UseHere"))}</label>`,
      ok: { label: t("LOREKEEPER.PackFile.InstallButton"), callback: (ev, b) => ({ use: !!b.form.elements.use?.checked }) } });
    if (!got) return null;
    let voice = typeof pack.voice === "string" ? pack.voice : null;
    if (pack.voice && typeof pack.voice === "object") {
      const done = await L.installVoiceBook(pack.voice.name, pack.voice.book);
      if (done?.id) voice = `custom:${done.id}`;
      else ui.notifications?.warn?.(t("LOREKEEPER.PackFile.VoiceSkipped", { voice: pack.voice.name }));
    }
    const kept = { ...pack, voice };
    const list = (L.setting("installedPacks") ?? []).filter((p) => p.id !== pack.id);
    await game.settings.set(L.ID, "installedPacks", [...list, kept]);
    L.unregisterPack(pack.id);
    L.registerPack({ ...kept, installed: true });
    L.forgetProfileBook?.(pack.id);
    if (got.use) await game.settings.set(L.ID, "campaign", pack.id);
    ui.notifications?.info?.(t("LOREKEEPER.PackFile.Installed", { title: pack.title }));
    return kept;
  };
  /** An installed pack taken off the list; its voice stays with the voices. */
  L.removePackNow = async () => {
    if (!game.user?.isGM) return null;
    const list = L.setting("installedPacks") ?? [];
    if (!list.length) { ui.notifications?.info?.(t("LOREKEEPER.PackFile.NoneInstalled")); return null; }
    const id = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.PackFile.Remove") }, rejectClose: false,
      content: `<p>${esc(t("LOREKEEPER.PackFile.RemoveAsk"))}</p><select name="pack">${list.map((p) => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join("")}</select>`,
      ok: { label: t("LOREKEEPER.PackFile.Remove"), callback: (ev, b) => b.form.elements.pack?.value ?? null } });
    if (!id) return null;
    await game.settings.set(L.ID, "installedPacks", list.filter((p) => p.id !== id));
    L.unregisterPack(id);
    L.forgetProfileBook?.(id);
    if (L.setting("campaign") === id) await game.settings.set(L.ID, "campaign", "auto");
    ui.notifications?.info?.(t("LOREKEEPER.PackFile.Removed", { title: list.find((p) => p.id === id)?.title ?? id }));
    return id;
  };
  /** A pack as a journal (C): this world's own written out a page a part, GM only, to edit in Foundry. */
  L.makePackJournalNow = async () => {
    if (!game.user?.isGM) return null;
    const title = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.PackFile.MakeJournal") }, rejectClose: false,
      content: `<p>${esc(t("LOREKEEPER.PackFile.MakeJournalAsk"))}</p><input type="text" name="title" value="${esc(game.world?.title ?? "")}" autofocus />`,
      ok: { label: t("LOREKEEPER.PackFile.MakeJournal"), callback: (ev, b) => b.form.elements.title?.value ?? "" } });
    if (!String(title ?? "").trim()) return null;
    const pack = L.packFromWorld({ title, parts: L.PACK_PARTS, ...(await worldForPack()) });
    const pages = L.packJournalPages(pack, { t }).map((p, i) => ({ name: p.name, type: "text", text: { content: p.html, format: 1 }, sort: (i + 1) * 10, flags: { [L.ID]: { packPart: p.part } } }));
    const journal = await JournalEntry.create({ name: t("LOREKEEPER.PackFile.JournalName", { title: pack.title }), ownership: { default: 0 }, flags: { [L.ID]: { packJournal: true } }, pages });
    journal?.sheet?.render?.({ force: true });
    return journal;
  };
  /** A pack journal read back and saved as a pack file (C); lines it could not read are said first. */
  L.exportPackJournalNow = async () => {
    if (!game.user?.isGM) return null;
    const journals = (game.journal?.contents ?? []).filter((j) => j.getFlag?.(L.ID, "packJournal"));
    if (!journals.length) { ui.notifications?.info?.(t("LOREKEEPER.PackFile.NoJournal")); return null; }
    let journal = journals[0];
    if (journals.length > 1) {
      const id = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.PackFile.Export") }, rejectClose: false,
        content: `<p>${esc(t("LOREKEEPER.PackFile.ExportWhich"))}</p><select name="j">${journals.map((j) => `<option value="${esc(j.id)}">${esc(j.name)}</option>`).join("")}</select>`,
        ok: { label: t("LOREKEEPER.PackFile.Export"), callback: (ev, b) => b.form.elements.j?.value ?? null } });
      journal = journals.find((j) => j.id === id);
      if (!journal) return null;
    }
    const pages = (journal.pages?.contents ?? []).map((p) => ({ part: p.getFlag?.(L.ID, "packPart") ?? null, html: p.text?.content ?? "" }));
    const prefix = t("LOREKEEPER.PackFile.JournalName", { title: "" }).trim();
    const title = journal.name.startsWith(prefix) ? journal.name.slice(prefix.length).trim() : journal.name;
    const { pack, problems } = L.packFromJournal(pages, { title });
    if (problems.length) {
      const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: journal.name }, rejectClose: false,
        content: `<p>${esc(t("LOREKEEPER.PackFile.Problems", { n: problems.length }))}</p><ul>${problems.slice(0, 8).map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` });
      if (!yes) return null;
    }
    if (!pack.id) { ui.notifications?.error?.(t("LOREKEEPER.PackFile.NoTitle")); return null; }
    foundry.utils.saveDataToFile(JSON.stringify(pack, null, 2), "application/json", `lorekeeper-pack-${pack.id}.json`);
    return pack;
  };

  // ---- The guide (0.60.0): a GM-only journal, an example of each thing the Lorekeeper reads. ----
  /** The guide added to this world, or brought up to date (its pages written afresh from the module's own), then opened. */
  /**
   * One guide journal written or brought up to date from its pages (its own pages written afresh in place, so links to them hold;
   * a page that differs is asked about first; a page the GM added stays). `flag` names it, `ownership` who reads it.
   */
  const writeGuide = async (spec, { flag, ownership }) => {
    const pages = (spec?.pages ?? []).map((p, i) => ({ name: p.name, type: "text", text: { content: L.guidePageHtml(p), format: 1 }, sort: (i + 1) * 100 }));
    if (!pages.length) return null;
    let journal = game.journal.find((j) => j.getFlag?.(L.ID, flag));
    if (journal) {
      const byName = new Map(journal.pages.contents.map((p) => [p.name, p]));
      const differ = pages.filter((p) => byName.has(p.name) && byName.get(p.name).text?.content !== p.text.content);
      if (differ.length && !(await foundry.applications.api.DialogV2.confirm({ window: { title: journal.name }, rejectClose: false, content: `<p>${L.escape(t("LOREKEEPER.Guide.Rewrite", { n: differ.length }))}</p>` }))) return journal;
      const updates = pages.filter((p) => byName.has(p.name)).map((p) => ({ _id: byName.get(p.name).id, "text.content": p.text.content, sort: p.sort }));
      if (updates.length) await journal.updateEmbeddedDocuments("JournalEntryPage", updates);
      const missing = pages.filter((p) => !byName.has(p.name));
      if (missing.length) await journal.createEmbeddedDocuments("JournalEntryPage", missing);
    } else {
      const folder = await L.ensureFolder?.();
      // In the module's folder, so it is never offered as lore.
      journal = await JournalEntry.create({ name: spec.title ?? t("LOREKEEPER.Guide.Button"), folder: folder?.id ?? null, ownership: { default: ownership }, flags: { [L.ID]: { [flag]: true } }, pages });
    }
    return journal;
  };
  /**
   * The guide added to this world, or brought up to date, then opened: the GM's (players see nothing of it) with a page for every
   * window (0.134.0), and the players' own, which they can read.
   */
  L.addGuideNow = async () => {
    if (!game.user?.isGM) return null;
    let guide = null;
    try { const res = await globalThis.fetch(`modules/${L.ID}/data/guide.json`, { cache: "no-store" }); guide = res?.ok ? await res.json() : null; } catch (err) { warn("guide", err); }
    if (!guide?.pages?.length) { ui.notifications?.warn?.(t("LOREKEEPER.Guide.Failed")); return null; }
    const journal = await writeGuide(guide, { flag: "guide", ownership: 0 });
    let players = null;
    if (guide.players?.pages?.length) { try { players = await writeGuide(guide.players, { flag: "playersGuide", ownership: CONST.DOCUMENT_OWNERSHIP_LEVELS?.OBSERVER ?? 2 }); } catch (err) { warn("players' guide", err); } }
    journal?.sheet?.render(true);
    ui.notifications?.info?.(t(players ? "LOREKEEPER.Guide.AddedBoth" : "LOREKEEPER.Guide.Added", { name: journal?.name ?? "", players: players?.name ?? "" }));
    return journal;
  };

  // ---- The example NPC (0.91.0) ----
  /**
   * Maren Holloway, the guide's example, made in this world: her actor (from the Commoner), her Dramatis profile and her page
   * in Your lore, from the guide's own words; and her circle (0.92.0): Pip and Reeve Halden, a tie to each, and the Grey
   * Water Smugglers with her in it, so the Web, Ties and the Factions board have something on the first press. Each part
   * is made once: pressed again, only what is missing is added (a world given her in 0.91.0 gets her circle), then her
   * dossier opens. The party has met none of them, and every tie and the faction start hidden.
   */
  L.addExampleFaceNow = async () => {
    if (!game.user?.isGM) return null;
    let example = null;
    try { const res = await globalThis.fetch(`modules/${L.ID}/data/guide.json`, { cache: "no-store" }); example = res?.ok ? (await res.json())?.example ?? null : null; } catch (err) { warn("example face", err); }
    if (!example?.profile || !example?.lore) { ui.notifications?.warn?.(t("LOREKEEPER.Example.Failed")); return null; }
    const keyOf = (name) => L.subjectKeyByName(L.getRecord(), name);
    let key = keyOf(example.name);
    const had = !!key;
    let report = null;
    if (!key) {
      report = await L.importProfiles(example.profile);
      key = keyOf(example.name);
      if (!key) { ui.notifications?.warn?.(t("LOREKEEPER.Example.Failed")); return null; }
      await L.saveOwnLore(key, L.loreProseToHtml(example.lore));
    }
    let added = 0;
    const circle = example.circle ?? null;
    if (circle) {
      // The others, only those not here yet.
      const wanted = String(circle.profiles ?? "").split(/\n\s*\n(?=Profile:)/).filter((block) => { const [p] = L.parseProfilesText(block); return p && !keyOf(p.name); });
      if (wanted.length) { await L.importProfiles(wanted.join("\n\n")); added += wanted.length; }
      for (const tie of circle.ties ?? []) {
        const a = keyOf(tie.a), b = keyOf(tie.b);
        if (!a || !b || (L.getRecord().ties ?? []).some((x) => L.tieKey(x.a, x.b) === L.tieKey(a, b))) continue;
        await L.serial(async () => { await L.saveRecord(L.confirmTie(L.getRecord(), { a, b, bond: tie.bond ?? "", words: tie.words ?? "", source: "example" })); });
        added += 1;
      }
      const f = circle.faction;
      if (f?.name) {
        let id = (L.getRecord().factions ?? []).find((x) => L.normName(x.name) === L.normName(f.name))?.id ?? null;
        if (!id) {
          id = await L.addFactionNow({ name: f.name, colour: f.colour });
          if (id && f.about) await L.setFactionAboutNow(id, f.about);
          added += 1;
        }
        for (const name of f.members ?? []) {
          const k = keyOf(name);
          const e = k ? L.getRecord().subjects[k] : null;
          if (!id || !e || (e.factions ?? []).includes(id)) continue;
          await L.setFactionsNow(k, [...(e.factions ?? []), id]);
          const clues = f.clues?.[name] ?? [];
          if (clues.length) await L.setCluesNow(k, id, clues);
        }
      }
      L.refreshWeb?.(); L.refreshCorks?.();
    }
    // Their tokens show their names on hover (0.92.0, the player's-eye pass: a stat block's tokens hide the name, so meeting
    // the example masked her as "the stranger at ..."). Mask her by hand to try masking.
    const shows = CONST.TOKEN_DISPLAY_MODES?.HOVER ?? 30;
    const names = [example.name, ...(circle ? L.parseProfilesText(circle.profiles ?? "").map((p) => p.name) : [])];
    for (const name of names) {
      const k = keyOf(name);
      const actor = k?.startsWith("Actor.") ? game.actors?.get(k.slice(6)) : null;
      if (actor && actor.prototypeToken?.displayName !== shows && actor.prototypeToken?.displayName !== (CONST.TOKEN_DISPLAY_MODES?.ALWAYS ?? 50)) {
        try { await actor.update({ "prototypeToken.displayName": shows }); } catch (err) { warn(`example token name for ${name}`, err); }
      }
    }
    if (had && !added) ui.notifications?.info?.(t("LOREKEEPER.Example.Exists", { name: example.name }));
    else if (had) ui.notifications?.info?.(t("LOREKEEPER.Example.Circle", { name: example.name }));
    else ui.notifications?.info?.(t(report?.made || report?.matched ? (circle ? "LOREKEEPER.Example.AddedAll" : "LOREKEEPER.Example.Added") : "LOREKEEPER.Example.AddedNoActor", { name: example.name }));
    L.openDossier?.({ key });
    return key;
  };

  // ---- What each band reveals (0.101.0): the table, each choice saved as it is made ----
  let factsWin = null;
  const factsClass = () => class LorekeeperFacts extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-facts", tag: "div", classes: ["lorekeeper", "lorekeeper-facts", "lorekeeper-draft-lore"],
      window: { title: "LOREKEEPER.Facts.Title", icon: "fa-solid fa-table-list", resizable: true }, position: { width: 560, height: 640 } };
    async _renderHTML() { return L.factsTableHtml(L.factConfig(L.setting("sizeUpFacts") ?? {}), { fightOnly: L.setting("sizeUpFightOnly") !== false, t }); }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      content.addEventListener("change", async (ev) => {
        const f = ev.target;
        try {
          if (f.matches?.("[data-lk-fact]")) await game.settings.set(L.ID, "sizeUpFacts", { ...L.factConfig(L.setting("sizeUpFacts") ?? {}), [f.dataset.lkFact]: f.value });
          else if (f.matches?.("[data-lk-fightonly]")) await game.settings.set(L.ID, "sizeUpFightOnly", !!f.checked);
          else return;
          this.render();
        } catch (err) { warn("what each band reveals", err); }
      });
      for (const b of content.querySelectorAll("[data-lk-preset]")) b.addEventListener("click", async () => { try { await game.settings.set(L.ID, "sizeUpFacts", { ...L.SIZEUP_PRESETS[b.dataset.lkPreset] }); this.render(); } catch (err) { warn("what each band reveals", err); } });
    }
  };
  L.openFactsTable = () => { if (!game.user?.isGM) return null; factsWin ??= new (factsClass())(); factsWin.render({ force: true }); return factsWin; };

  // ---- What the bands are called (0.101.0) ----
  /** This world's band words, read from its setting. */
  L.bandWordsNow = () => L.bandWordsOf(L.setting("bandWords") ?? {});
  /**
   * People's names stand in for the saga's everywhere at once: the language file's band words are swapped in this
   * client's translations (kept, to swap back), so every screen that names a band says the world's words. Beasts' own
   * names are used where a face's kind is known (whispers, The Lore, the dossier).
   */
  const keptWords = {};
  L.applyBandWords = () => {
    const tr = game.i18n?.translations;
    if (!tr || !foundry?.utils?.setProperty) return;
    const people = L.bandWordsNow().people;
    for (const b of L.BANDS) for (const key of [`LOREKEEPER.Tier.${b}`, `LOREKEEPER.Glimpse.Band.${b}`]) {
      if (!(key in keptWords)) keptWords[key] = foundry.utils.getProperty(tr, key);
      foundry.utils.setProperty(tr, key, people?.[b] ?? keptWords[key]);
    }
  };
  if (typeof Hooks !== "undefined") {
    Hooks.once("ready", () => { try { L.applyBandWords(); } catch (err) { warn("band words", err); } });
    // A world's first save of it is a created setting, every later one an updated one (found live).
    for (const hook of ["createSetting", "updateSetting"]) Hooks.on(hook, (st) => { if (st?.key === `${L.ID}.bandWords`) { try { L.applyBandWords(); L.refreshCard?.(); L.refreshDossiers?.(); } catch (err) { warn("band words", err); } } });
  }
  let wordsWin = null;
  const wordsClass = () => class LorekeeperBandWords extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-band-words", tag: "div", classes: ["lorekeeper", "lorekeeper-band-words", "lorekeeper-draft-lore"],
      window: { title: "LOREKEEPER.BandWords.Title", icon: "fa-solid fa-signature", resizable: true }, position: { width: 460, height: "auto" } };
    async _renderHTML() {
      const saved = L.setting("bandWords") ?? {}, esc = L.escape;
      const saga = Object.fromEntries(L.BANDS.map((b) => [b, keptWords[`LOREKEEPER.Tier.${b}`] ?? t(`LOREKEEPER.Tier.${b}`)]));
      const fields = (who) => L.BANDS.map((b) => `<label class="lk-bw-row"><span class="lk-tier-${b}">${esc(saga[b])}</span><input type="text" maxlength="40" data-lk-bw="${who}.${b}" value="${esc(saved?.[who]?.[b] ?? "")}" placeholder="${esc(saga[b])}" /></label>`).join("");
      const presets = Object.keys(L.BAND_PRESETS).map((p) => `<button type="button" data-lk-bw-preset="${p}">${esc(t(BW_PRESET[p]))}</button>`).join("");
      return `<div class="lk-bw"><p class="lk-muted">${esc(t("LOREKEEPER.BandWords.Lead"))}</p><div class="lk-facts-presets">${presets}</div>`
        + `<h4>${esc(t("LOREKEEPER.BandWords.People"))}</h4>${fields("people")}`
        // What each band is in this world (0.103.0): shown beside its colour in Look and feel and to players in their legend.
        + `<h4>${esc(t("LOREKEEPER.BandWords.Meaning"))}</h4>` + L.BANDS.map((b) => `<label class="lk-bw-row"><span class="lk-tier-${b}">${esc(L.bandName(b, { words: L.bandWordsOf(saved), t }))}</span><input type="text" maxlength="120" data-lk-bw="meaning.${b}" value="${esc(saved?.meaning?.[b] ?? "")}" placeholder="${esc(L.bandMeaning(b, { t }))}" /></label>`).join("")
        + `<label class="lk-check"><input type="checkbox" data-lk-bw-beasts${saved?.beastsOwn ? " checked" : ""} /> ${esc(t("LOREKEEPER.BandWords.BeastsOwn"))}</label>`
        + (saved?.beastsOwn ? `<h4>${esc(t("LOREKEEPER.BandWords.Beasts"))}</h4>${fields("beasts")}` : "") + `<p class="lk-muted">${esc(t("LOREKEEPER.BandWords.Note"))}</p></div>`;
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      const save = async (next) => { try { await game.settings.set(L.ID, "bandWords", next); this.render(); } catch (err) { warn("band words", err); } };
      content.addEventListener("change", (ev) => {
        const f = ev.target, saved = foundry.utils.deepClone(L.setting("bandWords") ?? {});
        if (f.matches?.("[data-lk-bw]")) { const [who, b] = f.dataset.lkBw.split("."); saved[who] = { ...(saved[who] ?? {}), [b]: f.value }; return save(saved); }
        if (f.matches?.("[data-lk-bw-beasts]")) return save({ ...saved, beastsOwn: !!f.checked });
      });
      for (const b of content.querySelectorAll("[data-lk-bw-preset]")) b.addEventListener("click", () => {
        const p = L.BAND_PRESETS[b.dataset.lkBwPreset], saved = foundry.utils.deepClone(L.setting("bandWords") ?? {});
        save({ ...saved, people: p ? { ...p } : {} });
      });
    }
  };
  const BW_PRESET = { norse: "LOREKEEPER.BandWords.Preset.norse", gothic: "LOREKEEPER.BandWords.Preset.gothic", city: "LOREKEEPER.BandWords.Preset.city", plain: "LOREKEEPER.BandWords.Preset.plain" };
  L.openBandWords = () => { if (!game.user?.isGM) return null; wordsWin ??= new (wordsClass())(); wordsWin.render({ force: true }); return wordsWin; };

  // ---- Hero lines (0.140.0, the 4; 0.141.0 the B1: the whole party on one page, a skill at a time, Folk,
  // Hunters and Few across, who plays each hero, and lines that import from a file) ----
  /**
   * The party: each player's own character (User Configuration) with who picked it, then any other levelled character a
   * player owns, with its owners, so a world where no one has picked still has its heroes; by name within each.
   */
  L.partyHeroesNow = () => {
    const players = (game.users?.contents ?? []).filter((u) => !u.isGM), picked = new Map();
    for (const u of players) {
      const a = u.character;
      if (a?.type !== "character") continue;
      const h = picked.get(a.id) ?? { actor: a, players: [], picked: true };
      h.players.push(u.name);
      picked.set(a.id, h);
    }
    const rest = (game.actors?.contents ?? []).filter((a) => a.type === "character" && a.hasPlayerOwner && (Number(a.system?.details?.level) || 0) > 0 && !picked.has(a.id))
      .map((a) => ({ actor: a, players: players.filter((u) => a.testUserPermission?.(u, "OWNER")).map((u) => u.name), picked: false }));
    const byName = (x, y) => x.actor.name.localeCompare(y.actor.name);
    // A player's account named for their hero (as at the table) is not said twice.
    return [...[...picked.values()].sort(byName), ...rest.sort(byName)].map((h) => ({ ...h, player: h.players.filter((p) => p !== h.actor.name).join(", ") }));
  };
  const heroesNow = () => L.partyHeroesNow().map((h) => h.actor);
  /** The hero a whisper's roll was made by: the roller's own character by that name, else a hero of that name with lines. */
  L.heroActorOf = (row) => {
    const name = row?.actorName;
    if (!name) return null;
    const own = game.users?.get?.(row.userId)?.character;
    if (own?.name === name) return own;
    const named = heroesNow().filter((a) => a.name === name);
    return named.find((a) => a.getFlag?.(L.ID, "heroLines")) ?? named[0] ?? null;
  };
  /** This whisper's hero line, or null: the roller's lines for this tier, as often as Hero lines says. */
  L.heroOpenerNow = ({ row = null, skill = "any", key = "", band = "", used = null } = {}) => {
    const share = L.HERO_SHARES[L.setting("heroLinesShare") ?? "some"] ?? L.HERO_SHARES.some;
    if (!share) return null;
    const text = L.heroActorOf(row)?.getFlag?.(L.ID, "heroLines");
    return text ? L.heroOpener({ lines: L.heroLinesOf(text), skill, key, band, share, used }) : null;
  };
  let heroDrafts = null;
  const heroDraftsNow = async () => {
    if (heroDrafts) return heroDrafts;
    // 1.0.0: a table's own drafted lines come with the companion module (they name one table's heroes); none in the module itself.
    try { const res = await globalThis.fetch(`${L.EXAMPLES_DATA}/hero-lines.json`, { cache: "no-store" }); heroDrafts = res?.ok ? await res.json() : {}; } catch (err) { warn("hero lines", err); heroDrafts = {}; }
    return heroDrafts;
  };
  /** The same lines with their tiers taken off: 0.140.0's drafts, to know a hero still has them untouched. */
  const untiered = (lines) => L.heroLinesOf((lines ?? []).join("\n")).map((l) => L.heroLineText({ ...l, tier: null })).sort().join("\n");
  /**
   * Each hero with no lines yet given the lines drafted for them, and a hero still holding 0.140.0's drafts word for word
   * given them again sorted into tiers; how many were. Lines a GM wrote are left alone.
   */
  L.putHeroDraftsNow = async () => {
    if (!game.user?.isGM) return 0;
    const drafts = await heroDraftsNow(), campaign = L.campaignNow?.() ?? null;
    let n = 0;
    for (const a of heroesNow()) {
      const d = L.heroDraftFor(drafts, a.name, campaign);
      if (!d?.lines?.length) continue;
      const had = String(a.getFlag(L.ID, "heroLines") ?? "").trim();
      if (had && !(L.heroLinesOf(had).every((l) => !l.tier) && untiered(had.split(/\r?\n/)) === untiered(d.lines))) continue;
      try { await a.setFlag(L.ID, "heroLines", d.lines.join("\n")); n += 1; } catch (err) { warn(`hero lines for ${a.name}`, err); }
    }
    return n;
  };
  /** The party's lines as a file for another world or GM. */
  L.exportHeroLinesNow = () => {
    const text = L.heroLinesFile(heroesNow().map((a) => ({ name: a.name, text: a.getFlag(L.ID, "heroLines") ?? "" })), { head: t("LOREKEEPER.HeroLines.FileHead").split("\n") });
    const name = `lorekeeper-hero-lines-${String(game.world?.id ?? "world").replace(/[^a-z0-9-]+/gi, "-")}.txt`;
    try { foundry.utils.saveDataToFile(text, "text/plain", name); } catch (err) { warn("hero lines", err); }
    return text;
  };
  /** Lines put in from a file: added to each hero's own, or in place of them; what each had is kept for Undo. */
  L.importHeroLinesNow = async (text, { replace = false } = {}) => {
    if (!game.user?.isGM) return { hits: [], missing: [] };
    const heroes = heroesNow(), plan = L.heroImportPlan(L.heroLinesFromFile(text), heroes);
    for (const hit of plan.hits) {
      const a = game.actors?.get?.(hit.id), had = String(a?.getFlag(L.ID, "heroLines") ?? "");
      if (!a) continue;
      try {
        await a.setFlag(L.ID, "heroLinesBefore", { text: had });
        await a.setFlag(L.ID, "heroLines", replace ? L.heroCellsText(L.heroCells(hit.lines.join("\n"))) : L.heroLinesAdd(had, hit.lines));
      } catch (err) { warn(`hero lines for ${a.name}`, err); }
    }
    return plan;
  };
  /** The lines each hero had before the last import, put back; how many were. */
  L.undoHeroImportNow = async () => {
    let n = 0;
    for (const a of heroesNow()) {
      const before = a.getFlag(L.ID, "heroLinesBefore");
      if (!before || typeof before.text !== "string") continue;
      try { await a.setFlag(L.ID, "heroLines", before.text); await a.unsetFlag(L.ID, "heroLinesBefore"); n += 1; } catch (err) { warn(`hero lines for ${a.name}`, err); }
    }
    return n;
  };
  /** The import window: paste or pick a file, see who it finds, then add or replace. */
  const heroImportDialog = async () => {
    const esc = L.escape, heroes = heroesNow();
    const found = (text) => {
      const plan = L.heroImportPlan(L.heroLinesFromFile(text), heroes);
      if (!plan.hits.length) return String(text ?? "").trim() ? esc(t("LOREKEEPER.HeroLines.ImportNone")) : "";
      return plan.hits.map((h) => esc(t("LOREKEEPER.HeroLines.ImportFound", { name: h.name, n: h.lines.length }))).join("<br>")
        + (plan.missing.length ? `<br><span class="lk-muted">${esc(t("LOREKEEPER.HeroLines.ImportMissing", { names: plan.missing.join(", ") }))}</span>` : "");
    };
    const pick = (mode) => (event, button) => ({ mode, text: button.form?.elements?.lkHeroImport?.value ?? "" });
    const got = await foundry.applications.api.DialogV2.wait({
      window: { title: "LOREKEEPER.HeroLines.ImportTitle" }, classes: ["lorekeeper", "lorekeeper-hero-import"], position: { width: 520 },
      content: `<p class="lk-muted">${esc(t("LOREKEEPER.HeroLines.ImportLead"))}</p><textarea name="lkHeroImport" rows="12" placeholder="${esc(t("LOREKEEPER.HeroLines.ImportPlaceholder"))}"></textarea>`
        + `<label class="lk-hl-file">${esc(t("LOREKEEPER.HeroLines.ImportFile"))} <input type="file" accept=".txt,.md,.json,text/plain,application/json" data-lk-hl-file /></label><p data-lk-hl-found></p>`,
      buttons: [{ action: "add", label: "LOREKEEPER.HeroLines.ImportAdd", icon: "fa-solid fa-plus", default: true, callback: pick("add") },
        { action: "replace", label: "LOREKEEPER.HeroLines.ImportReplace", icon: "fa-solid fa-right-left", callback: pick("replace") }],
      render: (event, dialog) => {
        const root = dialog.element, area = root?.querySelector("[name=lkHeroImport]"), out = root?.querySelector("[data-lk-hl-found]");
        const show = () => { if (out) out.innerHTML = found(area?.value); };
        area?.addEventListener("input", show);
        root?.querySelector("[data-lk-hl-file]")?.addEventListener("change", async (ev) => {
          const file = ev.target.files?.[0];
          if (!file || !area) return;
          try { area.value = await file.text(); } catch (err) { warn("hero lines", err); }
          show();
        });
      }
    });
    if (!got?.text?.trim()) return null;
    const plan = await L.importHeroLinesNow(got.text, { replace: got.mode === "replace" });
    ui.notifications?.info?.(plan.hits.length ? t("LOREKEEPER.HeroLines.ImportDone", { n: plan.hits.length }) : t("LOREKEEPER.HeroLines.ImportNone"));
    return plan;
  };
  let heroWin = null;
  const heroClass = () => class LorekeeperHeroLines extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-hero-lines", tag: "div", classes: ["lorekeeper", "lorekeeper-hero-lines"],
      window: { title: "LOREKEEPER.HeroLines.Title", icon: "fa-solid fa-feather-pointed", resizable: true }, position: { width: 780, height: "auto" } };
    skill = "any";
    async _renderHTML() {
      const esc = L.escape, party = L.partyHeroesNow();
      if (!party.length) return `<div class="lk-hl"><p class="lk-muted">${esc(t("LOREKEEPER.HeroLines.None"))}</p></div>`;
      const skill = L.HERO_SKILLS.includes(this.skill) ? this.skill : "any", words = L.bandWordsNow?.() ?? null;
      const texts = party.map((h) => String(h.actor.getFlag(L.ID, "heroLines") ?? ""));
      const counts = L.heroSkillCounts(texts);
      const chips = L.HERO_SKILLS.map((s) => `<button type="button" data-lk-hl-skill="${s}" aria-pressed="${s === skill}" class="${s === skill ? "on" : ""}">${esc(t(`LOREKEEPER.HeroLines.Skill.${s}`))} <small data-lk-hl-count="${s}">${counts[s]}</small></button>`).join("");
      const head = L.HERO_TIERS.map((b) => `<th scope="col" class="lk-hl-${b}" title="${esc(L.bandMeaning?.(b, { words, t }) ?? "")}">${esc(L.bandName?.(b, { words, t }) ?? t(`LOREKEEPER.Tier.${b}`))}</th>`).join("");
      const rows = party.map((h, i) => {
        const cells = L.heroCells(texts[i]);
        const boxes = L.HERO_TIERS.map((b) => {
          const own = cells[skill][b], anyLine = cells.any[b][0];
          const ph = skill !== "any" && skill !== "people" && anyLine ? t("LOREKEEPER.HeroLines.UsesAny", { line: anyLine }) : t("LOREKEEPER.HeroLines.UsesCampaign");
          return `<td><textarea data-lk-hl-cell="${esc(h.actor.id)}|${b}" rows="${Math.max(2, own.length + 1)}" placeholder="${esc(ph)}">${esc(own.join("\n"))}</textarea></td>`;
        }).join("");
        const who = h.player ? `<small>${esc(h.picked ? h.player : t("LOREKEEPER.HeroLines.Owns", { player: h.player }))}</small>` : "";
        return `<tr class="${h.picked ? "" : "lk-hl-unpicked"}"${h.picked ? "" : ` title="${esc(t("LOREKEEPER.HeroLines.NotPicked"))}"`}><th scope="row"><div class="lk-hl-who"><img src="${esc(h.actor.img)}" alt="" /><span><b>${esc(h.actor.name)}</b>${who}</span></div></th>${boxes}</tr>`;
      }).join("");
      const share = L.setting("heroLinesShare") ?? "some";
      const often = Object.keys(L.HERO_SHARES).map((k) => `<option value="${k}"${k === share ? " selected" : ""}>${esc(t(`LOREKEEPER.HeroLines.Often.${k}`))}</option>`).join("");
      const undo = party.some((h) => h.actor.getFlag(L.ID, "heroLinesBefore")) ? `<button type="button" data-lk-hl-undo><i class="fa-solid fa-rotate-left"></i> ${esc(t("LOREKEEPER.HeroLines.Undo"))}</button>` : "";
      return `<div class="lk-hl"><p class="lk-muted">${esc(t("LOREKEEPER.HeroLines.LeadTiers"))}</p><div class="lk-hl-chips">${chips}</div>`
        + `<div class="lk-hl-scroll"><table class="lk-hl-table"><thead><tr><th scope="col">${esc(t("LOREKEEPER.HeroLines.Playing"))}</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>`
        + `<div class="lk-hl-foot"><label>${esc(t("LOREKEEPER.HeroLines.ShareLabel"))} <select data-lk-hl-share>${often}</select></label><span class="lk-hl-acts">`
        // 1.74.2: the drafts are the companion module'; without it installed there are none to put in.
        + (L.byStyle?.() ? "" : `<button type="button" data-lk-hl-drafts title="${esc(t("LOREKEEPER.HeroLines.DraftsHint"))}"><i class="fa-solid fa-wand-magic-sparkles"></i> ${esc(t("LOREKEEPER.HeroLines.Drafts"))}</button>`)
        + `<button type="button" data-lk-hl-import title="${esc(t("LOREKEEPER.HeroLines.ImportHint"))}"><i class="fa-solid fa-file-import"></i> ${esc(t("LOREKEEPER.HeroLines.Import"))}</button>`
        + `<button type="button" data-lk-hl-export title="${esc(t("LOREKEEPER.HeroLines.ExportHint"))}"><i class="fa-solid fa-file-export"></i> ${esc(t("LOREKEEPER.HeroLines.Export"))}</button>${undo}</span></div></div>`;
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      // A box saves when you leave it; the skill buttons' counts follow without redrawing, so Tab keeps its place.
      const saveBox = async (area) => {
        const [id, band] = area.dataset.lkHlCell.split("|"), hero = game.actors?.get?.(id);
        if (!hero) return;
        const had = String(hero.getFlag(L.ID, "heroLines") ?? ""), next = L.heroCellPut(had, this.skill, band, area.value);
        if (next === had) return;
        try { await hero.setFlag(L.ID, "heroLines", next); } catch (err) { warn("hero lines", err); return; }
        const counts = L.heroSkillCounts(heroesNow().map((a) => String(a.getFlag(L.ID, "heroLines") ?? "")));
        for (const el of content.querySelectorAll("[data-lk-hl-count]")) el.textContent = String(counts[el.dataset.lkHlCount] ?? 0);
      };
      // The box being typed in is saved before anything that redraws or reads the lines: a button press blurs it first, so its
      // save is already under way and is waited for.
      let saving = Promise.resolve();
      for (const area of content.querySelectorAll("[data-lk-hl-cell]")) area.addEventListener("change", () => { saving = saving.then(() => saveBox(area)); });
      const leave = async () => { const at = content.querySelector("[data-lk-hl-cell]:focus"); if (at) saving = saving.then(() => saveBox(at)); await saving; };
      for (const b of content.querySelectorAll("[data-lk-hl-skill]")) b.addEventListener("click", async () => { await leave(); this.skill = b.dataset.lkHlSkill; this.render(); });
      content.querySelector("[data-lk-hl-share]")?.addEventListener("change", (ev) => game.settings.set(L.ID, "heroLinesShare", ev.target.value).catch((err) => warn("hero lines", err)));
      content.querySelector("[data-lk-hl-drafts]")?.addEventListener("click", async () => {
        await leave();
        const n = await L.putHeroDraftsNow();
        ui.notifications?.info?.(n ? t("LOREKEEPER.HeroLines.DraftsDone", { n }) : t("LOREKEEPER.HeroLines.DraftsNone"));
        this.render();
      });
      content.querySelector("[data-lk-hl-import]")?.addEventListener("click", async () => { await leave(); if (await heroImportDialog()) this.render(); });
      content.querySelector("[data-lk-hl-export]")?.addEventListener("click", async () => { await leave(); L.exportHeroLinesNow(); });
      content.querySelector("[data-lk-hl-undo]")?.addEventListener("click", async () => {
        const n = await L.undoHeroImportNow();
        ui.notifications?.info?.(t("LOREKEEPER.HeroLines.UndoDone", { n }));
        this.render();
      });
    }
  };
  L.openHeroLines = () => { if (!game.user?.isGM) return null; heroWin ??= new (heroClass())(); heroWin.render({ force: true }); return heroWin; };

  // ---- Try Size Up on Maren (0.100.0) ----
  /** A hero to roll with: the one selected, else a player's character on this scene, else any character. */
  const heroForTry = () => (globalThis.canvas?.tokens?.controlled ?? []).find((x) => x.actor?.type === "character")?.actor
    ?? (globalThis.canvas?.tokens?.placeables ?? []).find((x) => x.actor?.type === "character" && x.actor.hasPlayerOwner)?.actor
    ?? (game.actors?.contents ?? []).find((a) => a.type === "character") ?? null;
  let tryWin = null;
  const tryClass = () => class LorekeeperTry extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-try", tag: "div", classes: ["lorekeeper", "lorekeeper-try", "lorekeeper-draft-lore"],
      window: { title: "LOREKEEPER.Try.Title", icon: "fa-solid fa-magnifying-glass", resizable: true }, position: { width: 440, height: "auto" } };
    key = null; tokenId = null; sceneId = null; placed = false; heroId = null; rolled = false; saw = false; three = ""; before = null;
    async _renderHTML() {
      const e = L.getRecord().subjects?.[this.key];
      const name = e?.mask?.realName || e?.name || "";
      const hero = game.actors?.get?.(this.heroId) ?? null;
      const scene = game.scenes?.get?.(this.sceneId)?.name ?? "";
      const step = (done, cur, text) => `<div class="lk-try-step${done ? " done" : cur ? " cur" : ""}"><i>${done ? "✓" : ""}</i><span>${text}</span></div>`;
      const esc = L.escape;
      return `<div class="lk-try"><p class="lk-muted">${esc(t("LOREKEEPER.Try.Lead", { name }))}</p>`
        + step(true, false, esc(t("LOREKEEPER.Try.StepPlaced", { name, scene })))
        + step(this.rolled, !this.rolled, hero ? esc(t("LOREKEEPER.Try.StepRoll", { hero: hero.name })) : esc(t("LOREKEEPER.Try.NoHero")))
        + step(this.saw, this.rolled && !this.saw, esc(t("LOREKEEPER.Try.StepRead")))
        + `<div class="lk-try-acts">${hero ? `<button type="button" data-action="tryRoll"><i class="fa-solid fa-dice-d20"></i> ${esc(t("LOREKEEPER.Try.Roll", { hero: hero.name }))}</button>` : ""}`
        + `<button type="button" data-action="tryThree"><i class="fa-solid fa-layer-group"></i> ${esc(t("LOREKEEPER.Try.Three"))}</button></div>`
        + (this.three ? `<h4>${esc(t("LOREKEEPER.Try.ThreeTitle"))}</h4>${this.three}<p class="lk-muted">${esc(t("LOREKEEPER.Try.ThreeNote"))}</p>` : "")
        + `<footer class="lk-try-foot"><button type="button" data-action="tryTidy"><i class="fa-solid fa-broom"></i> ${esc(t("LOREKEEPER.Try.Tidy"))}</button></footer></div>`;
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      const go = (action, fn) => { for (const el of content.querySelectorAll(`[data-action="${action}"]`)) el.addEventListener("click", (ev) => { ev.preventDefault(); Promise.resolve(fn(el)).catch((err) => warn("try size up", err)); }); };
      go("tryRoll", () => this.#roll());
      go("tryThree", () => this.#three());
      go("tryTidy", () => this.#tidy());
    }
    #target() { const tok = globalThis.canvas?.tokens?.get?.(this.tokenId); tok?.setTarget?.(true, { releaseOthers: true }); return tok; }
    async #roll() {
      const hero = game.actors?.get?.(this.heroId);
      if (!hero) return;
      this.#target();
      this.rolled = true; this.render();
      await L.sizeUp(null, { character: hero, trial: true });
    }
    async #three() {
      const subject = L.recordSubject?.(this.key);
      if (!subject) return;
      const { harvested } = await L.loreFor(subject);
      const dcs = L.faceDcs(L.getRecord(), this.key, L.dcsSetting());
      const e = L.getRecord().subjects?.[this.key];
      this.three = L.sizeUpSamplesHtml(L.sizeUpSamples({ harvested, dcs }), { name: e?.mask?.realName || e?.name || "", t });
      this.render();
    }
    /** Back as it was: the token placed for the try gone, and the face's record (what was learned, met, read) as before it. */
    async #tidy() {
      if (this.placed) { try { await game.scenes?.get?.(this.sceneId)?.deleteEmbeddedDocuments?.("Token", [this.tokenId]); } catch (err) { warn("try size up", err); } }
      if (this.before) {
        await L.serial(async () => { const r = structuredClone(L.getRecord()); r.subjects[this.key] = structuredClone(this.before); await L.saveRecord(r); });
        try { await L.syncSubject(L.getRecord(), this.key); } catch (err) { warn("try size up", err); }
      }
      game.user?.targets?.forEach?.((tk) => tk.setTarget(false, { releaseOthers: false }));
      ui.notifications?.info?.(t("LOREKEEPER.Try.Tidied"));
      this.close();
    }
    /** A size-up's whisper arrived after the roll: step 3 is done. */
    heard() { if (this.rolled && !this.saw) { this.saw = true; this.render(); } }
  };
  /**
   * Try Size Up on the example face: Maren made if she is not here, her token put in the middle of the view on this scene
   * (or the one there used), targeted, and a small window that walks the GM through the roll; Show all three lays a low,
   * a middle and a high roll side by side, and Tidy up puts everything back.
   */
  L.trySizeUpNow = async () => {
    if (!game.user?.isGM) return null;
    const scene = globalThis.canvas?.scene ?? null;
    if (!scene) { ui.notifications?.warn?.(t("LOREKEEPER.Try.NoScene")); return null; }
    let key = L.subjectKeyByName(L.getRecord(), "Maren Holloway");
    if (!key) key = await L.addExampleFaceNow();
    const actor = String(key ?? "").startsWith("Actor.") ? game.actors?.get?.(String(key).slice(6)) : null;
    if (!actor) { ui.notifications?.warn?.(t("LOREKEEPER.Try.NoActor")); return null; }
    const before = structuredClone(L.getRecord().subjects?.[key] ?? null);
    let tok = scene.tokens?.contents?.find?.((x) => x.actorId === actor.id) ?? null;
    let placed = false;
    if (!tok) {
      const size = scene.grid?.size ?? 100, view = globalThis.canvas?.stage?.pivot ?? { x: scene.width / 2, y: scene.height / 2 };
      const data = (await actor.getTokenDocument({ x: Math.round(view.x - size / 2), y: Math.round(view.y - size / 2) })).toObject();
      data.flags = { ...(data.flags ?? {}), [L.ID]: { ...(data.flags?.[L.ID] ?? {}), trial: true } };
      [tok] = await scene.createEmbeddedDocuments("Token", [data]);
      placed = true;
    }
    tryWin?.close?.();
    tryWin = new (tryClass())();
    Object.assign(tryWin, { key, tokenId: tok?.id ?? null, sceneId: scene.id, placed, heroId: heroForTry()?.id ?? null, before });
    globalThis.canvas?.tokens?.get?.(tok?.id)?.setTarget?.(true, { releaseOthers: true });
    // Beside the view's middle, where Maren stands, not over her.
    tryWin.render({ force: true, position: { left: 90, top: 80 } });
    return tryWin;
  };
  if (typeof Hooks !== "undefined") Hooks.on("createChatMessage", (m) => { const f = m?.flags?.[L.ID]; if (tryWin?.rendered && (f?.glimpse || f?.reveal)) tryWin.heard(); });

  /** How many tokens in this world wear a persona: a world that has them is in play, whatever its record says. */
  L.personaTokenCount = () => (game.scenes?.contents ?? []).reduce((n, s) => n + (s.tokens?.contents ?? []).filter((tk) => tk.flags?.[L.ID]?.persona).length, 0);
  /** At the active GM's login: once per update, What's new opens on what changed since the version this world last ran. */
  L.whatsNewAtLogin = async () => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return false;
    // A new world's setup not finished: Getting started again, until it is (0.59.0).
    if (L.setting("setupPending")) { L.openGettingStarted(); return true; }
    const book = await L.whatsNewBookNow();
    // Its list not loaded: this update's opening is kept for the next login (review).
    if (!book.versions?.length) return false;
    const current = builtVersion();
    // A world new to the Lorekeeper (0.59.0): Getting started, not ten versions of history; tokens wait to be renamed until it is done.
    if (L.isFreshWorld({ record: L.getRecord(), personaTokens: L.personaTokenCount(), seen: L.setting("whatsNewSeen") ?? "" })) {
      if (!current) return false;
      await game.settings.set(L.ID, "whatsNewFrom", current);
      await game.settings.set(L.ID, "whatsNewSeen", current);
      await game.settings.set(L.ID, "setupPending", true);
      L.openGettingStarted?.();
      return true;
    }
    // An update since this world last ran (0.138.0): the card with its three steps, once for this version.
    if ((L.setting("whatsNewSeen") ?? "") !== current && current) L.updateCardNow?.(current).catch((err) => warn("after the update", err));
    const plan = L.whatsNewPlan({ seen: L.setting("whatsNewSeen") ?? "", current, floor: book.floor });
    if (!plan.open || !current) return false;
    await game.settings.set(L.ID, "whatsNewFrom", plan.from);
    await game.settings.set(L.ID, "whatsNewSeen", current);
    if (!L.whatsNewSince(book, { since: plan.from, current }).length) return false;
    L.openWhatsNew();
    return true;
  };
  /**
   * The first login after an update keeps the notes as a backup (0.138.0), once per version, before the login's own fixes run:
   * Settings, Backups lists it as "Before updating Lorekeeper", and the card after the update puts it back. The active GM alone.
   */
  L.updateBackupNow = async () => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return null;
    const current = builtVersion(), record = L.getRecord(), faces = Object.keys(record?.subjects ?? {}).length;
    if (!L.updateBackupDue({ current, seen: L.setting("whatsNewSeen") ?? "", done: L.setting("updateBackup")?.version ?? "", faces })) return null;
    const kept = await L.backupRecord("LOREKEEPER.Update.BackupTool", record, { quiet: true });
    if (!kept) return null;
    await game.settings.set(L.ID, "updateBackup", { version: current, at: kept.at, faces });
    return kept;
  };
  /** The card after an update (0.138.0), whispered to the GMs once for this version. */
  L.updateCardNow = async (version = builtVersion()) => {
    if (!game.user?.isGM || !version || L.setting("updateCardFor") === version) return null;
    await game.settings.set(L.ID, "updateCardFor", version);
    const sagaNames = (game.journal?.contents ?? []).filter((j) => L.isSagaJournal?.(j)).flatMap((j) => j.pages?.contents ?? []).map((p) => p.name);
    const { guess, notes } = L.sessionNumberGuess(L.getRecord(), { count: L.sessionNumberNow?.() ?? 1, sagaNames });
    const saved = L.setting("updateBackup") ?? {};
    const backup = saved.version === version ? saved : null;
    const gms = (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
    const stale = L.staleUpdateCards(game.messages?.contents ?? [], version).map((m) => m.id);
    if (stale.length) await ChatMessage.deleteDocuments(stale).catch((err) => warn("older update cards", err));
    return ChatMessage.create({ speaker: L.speaker?.() ?? {}, whisper: gms, flags: { [L.ID]: { updateCard: { version, guess, notes, backup, done: [] } } },
      content: L.updateCardHtml({ version, guess, notes, guide: hasGuide(), backup, t }) });
  };
  const hasGuide = () => !!game.journal?.find?.((j) => j.getFlag?.(L.ID, "guide"));
  /** One step of the card done: kept on the message, which is drawn again with that button greyed. */
  const updateStepDone = async (message, step) => {
    const card = message?.flags?.[L.ID]?.updateCard;
    if (!card || (card.done ?? []).includes(step)) return;
    const done = [...(card.done ?? []), step];
    await message.update({ [`flags.${L.ID}.updateCard.done`]: done, content: L.updateCardHtml({ ...card, done, guide: hasGuide(), t }) });
  };
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const card = message?.flags?.[L.ID]?.updateCard;
    if (!card || !html?.querySelector) return;
    if (!game.user?.isGM) { html.querySelector(".lk-update-card")?.remove(); return; }
    for (const el of html.querySelectorAll("[data-lk-update]")) {
      el.addEventListener("click", async (ev) => {
        ev.preventDefault();
        const step = el.dataset.lkUpdate;
        try {
          if (step === "guide") { if (await L.addGuideNow()) await updateStepDone(message, step); }
          else if (step === "session") { if (await L.setSessionNumberNow(html.querySelector("[data-lk-update-number]")?.value)) await updateStepDone(message, step); }
          else if (step === "tour") { await updateStepDone(message, step); await L.startTourNow("card"); }
          else if (step === "restore") {
            // The backup this update took, wherever the ring now holds it; gone (five newer since): the picker of them all.
            const list = L.backupList?.() ?? [];
            const i = list.findIndex((e) => e.tool === "LOREKEEPER.Update.BackupTool" && e.at === card.backup?.at);
            await L.restoreBackupNow(i >= 0 ? { index: i } : {});
          }
        } catch (err) { warn("after the update", err); }
      });
    }
  });
  /** After Run them all: every change a run checked with every step ok is ticked as tried. */
  L.tickRehearsedNow = async (results) => {
    if (!game.user?.isGM) return 0;
    const passed = new Set(L.whatsNewRunsPassed(results));
    if (!passed.size) return 0;
    const book = await L.whatsNewBookNow();
    const ids = L.whatsNewSince(book, { since: book.floor, current: builtVersion() }).flatMap((v) => v.items).filter((x) => x.run && passed.has(x.run)).map((x) => x.id);
    let added = 0;
    await (ticking = ticking.then(async () => {
      const set = new Set(ticksNow());
      const before = set.size;
      for (const id of ids) set.add(id);
      added = set.size - before;
      if (added) await game.settings.set(L.ID, "whatsNewTicks", [...set]);
    }).catch((err) => warn("what's new ticks", err)));
    L.refreshWhatsNew();
    return added;
  };

  // Opened, it reads the profiles afresh; on one face when a hover card's link opens it (0.58.0), else every face.
  // ---- Ties and the party (0.80.0) ----
  let partyWin = null;
  const partyClass = () => class LorekeeperPartyTies extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-party-ties", tag: "div", classes: ["lorekeeper", "lorekeeper-party-ties"],
      window: { title: "LOREKEEPER.TieDesk.Title", icon: "fa-solid fa-link", resizable: true }, position: { width: 820, height: 620 } };
    // Ties (0.95.0): to confirm and in play side by side (step 1); who the party met behind a button (step 2).
    step = 1;
    ticks = {};
    suggestions = null;
    async _renderHTML() {
      const rec = L.getRecord();
      const model = L.partyTiesModel(rec);
      this.model = model;
      // The old step rail goes: who they met is one view behind the ties now.
      if (this.step === 2) return L.partyStepHtml(model, { step: 2, ticks: this.ticks, t }).replace(/<nav class="lk-pt-rail">[\s\S]*?<\/nav>/, "").replace('<div class="lk-pt">', '<div class="lk-pt lk-pt-norail">').replace('<footer class="lk-pt-foot">', `<footer class="lk-pt-foot"><button type="button" data-action="partyStep" data-step="1">${L.escape(t("LOREKEEPER.TieDesk.BackToTies"))}</button>`);
      // The Relationships' suggestions read once a visit (they read every Dramatis page), the decided ones dropped as they go.
      this.suggestions ??= L.tieReviewNow();
      return L.tiesHtml(model, { suggested: this.suggestions, ticks: this.ticks, t });
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      for (const box of content.querySelectorAll("[data-pt-met], [data-pt-tie]")) box.addEventListener("change", () => { this.ticks[box.dataset.ptMet ?? box.dataset.ptTie] = box.checked; if (box.dataset.ptTie) this.#count(content); });
      const go = (action, fn) => { for (const el of content.querySelectorAll(`[data-action="${action}"]`)) el.addEventListener("click", (ev) => { ev.preventDefault(); Promise.resolve(fn(el)).catch((err) => warn("ties and the party", err)); }); };
      go("partyStep", (el) => this.#goTo(Number(el.dataset.step)));
      go("tiesConfirm", (el) => this.#decide(el.dataset.row, true));
      go("tiesDismiss", (el) => this.#decide(el.dataset.row, false));
      go("partyOpenReview", () => L.openTieReview());
      go("partyUnmeet", () => this.#unmeet());
      go("partyTickAll", () => this.#tick(() => true));
      go("partyTickSafe", () => this.#tick((r) => !r.hint));
      go("partyTickNone", () => this.#tick(() => false));
      go("partyReveal", () => this.#reveal());
      go("partySaveWords", () => this.#saveWords(content));
      go("tiesEdit", (el) => { const [a] = String(el.dataset.tie ?? "").split("|"); if (a) L.openWeb?.({ focus: a, tie: el.dataset.tie }); });
      go("partyDone", () => this.close());
    }
    #count(content) {
      const n = content.querySelectorAll("[data-pt-tie]:checked").length;
      const b = content.querySelector('[data-action="partyReveal"]');
      if (b) b.textContent = t("LOREKEEPER.Party.Reveal", { n });
    }
    #tick(fn) { for (const r of this.model.rows.filter((x) => !x.known && x.canReveal)) this.ticks[r.id] = fn(r); this.render(); }
    /** Leaving the ties marks what they listed as looked at: the Web button's count starts again from what is new. */
    async #goTo(step) {
      if (this.step === 1 && step !== 1) await this.#seen();
      this.step = step === 2 ? 2 : 1;
      this.render();
    }
    /** A suggestion confirmed (a tie through its small card, for its kind and words) or dismissed; it leaves the list. */
    async #decide(id, yes) {
      const r = (this.suggestions ?? []).find((x) => (x.type === "tie" ? `tie:${x.a}|${x.b}` : `faction:${x.key}|${x.faction.id}`) === id);
      if (!r) return;
      if (yes) {
        if (r.type === "tie") { const made = await L.tieCardNow(r); if (!made) return; }
        else await L.applySuggestionsNow([r]);
      } else if (r.type === "tie") await L.dismissTieNow(r.a, r.b);
      else await L.dismissFactionSuggestionNow(r.key, r.faction.id);
      this.suggestions = (this.suggestions ?? []).filter((x) => x !== r && !(r.type === "tie" && x.type === "tie" && L.tieKey(x.a, x.b) === L.tieKey(r.a, r.b)));
      this.render();
    }
    async #seen() {
      const ids = (this.model?.rows ?? []).filter((r) => !r.known && r.canReveal).map((r) => r.id);
      if (ids.length) await L.serial(async () => { const next = L.markTiesReviewed(L.getRecord(), ids); await L.saveRecord(next); });
      L.refreshPartyCount?.();
    }
    async #unmeet() {
      const keys = Object.entries(this.ticks).filter(([k, v]) => v && L.getRecord().subjects?.[k]).map(([k]) => k);
      if (!keys.length) return;
      const names = keys.map((k) => L.getRecord().subjects[k].name).join(", ");
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Party.StepMet") }, rejectClose: false, content: `<p>${L.escape(t("LOREKEEPER.Party.UnmeetAsk", { names }))}</p>` });
      if (!ok) return;
      await L.backupRecord?.("partyUnmeet");
      await L.serial(async () => { let r = L.getRecord(); for (const k of keys) r = L.forgetAllMeetings(r, k); await L.saveRecord(r); });
      for (const k of keys) { delete this.ticks[k]; try { await L.syncSubject?.(L.getRecord(), k); } catch (err) { warn("ties and the party", err); } }
      ui.notifications?.info?.(t("LOREKEEPER.Party.Unmet", { n: keys.length }));
      this.render();
    }
    async #reveal() {
      const ids = this.model.rows.filter((r) => !r.known && r.canReveal && (this.ticks[r.id] ?? !r.hint)).map((r) => r.id);
      if (!ids.length) return;
      await L.backupRecord?.("partyReveal");
      const before = L.getRecord();
      await L.serial(async () => { await L.saveRecord(L.markTiesReviewed(L.revealTiesQuiet(L.getRecord(), ids), this.model.rows.filter((r) => !r.known).map((r) => r.id))); });
      const touched = new Set((before.ties ?? []).filter((x) => ids.includes(L.tieKey(x.a, x.b))).flatMap((x) => [x.a, x.b]));
      for (const k of touched) { try { await L.syncSubject?.(L.getRecord(), k); } catch (err) { warn("ties and the party", err); } }
      ui.notifications?.info?.(t("LOREKEEPER.Party.Revealed", { n: ids.length }));
      L.refreshWeb?.(); L.refreshDossiers?.(); L.refreshPartyCount?.();
      this.ticks = {}; this.step = 1; this.render();
    }
    async #saveWords(content) {
      const edits = [...content.querySelectorAll("[data-pt-words]")].map((i) => [i.dataset.ptWords, i.value]);
      const rec = L.getRecord();
      let next = rec;
      for (const [id, w] of edits) next = L.setTieWords(next, id, w);
      if (next === rec) return;
      await L.serial(async () => { let r = L.getRecord(); for (const [id, w] of edits) r = L.setTieWords(r, id, w); await L.saveRecord(r); });
      const touched = new Set((next.ties ?? []).filter((x) => x.revealed).flatMap((x) => [x.a, x.b]));
      for (const k of touched) { try { await L.syncSubject?.(L.getRecord(), k); } catch (err) { warn("ties and the party", err); } }
      ui.notifications?.info?.(t("LOREKEEPER.Party.WordsSaved"));
      L.refreshWeb?.(); this.render();
    }
  };
  /** Opens Ties and the party, at step 3 when asked from the Web button's count. */
  L.openPartyTies = ({ step = 1 } = {}) => {
    if (!game.user?.isGM) return null;
    partyWin ??= new (partyClass())();
    // The old steps land where they live now: 2 is who the party met, the rest the ties.
    partyWin.step = step === 2 ? 2 : 1; partyWin.ticks = {}; partyWin.suggestions = null;
    partyWin.render({ force: true });
    return partyWin;
  };
  // ---- Fill in the gaps (0.95.0) ----
  // One window, three steps, in the order the work goes: 1 profiles (from the book, or pasted), 2 lore drafted from them, 3 the
  // faces a roll would still hand nothing. It takes the place of Fill from the book, Read profiles from text, Draft lore from
  // profiles (0.87.0) and Pages with nothing for a band (0.86.0); their own steps are kept as they were.
  /** The book of profiles this world reads, or a GM's pick when the campaign names none; null when there is none to fill from. */
  L.fillFromBookNow = async () => {
    if (!game.user?.isGM) return null;
    // Only a pack with profiles fills them (review: one without was handed in and failed).
    let book = L.packById(L.campaignNow())?.profiles ? L.campaignNow() : null;
    if (!book && !L.PROFILE_BOOKS.length) { ui.notifications?.info?.(t("LOREKEEPER.Gaps.NoBooks")); return null; }
    if (!book) {
      // The three built in keep their button words; another module's pack shows its title (0.59.0, never a raw key).
      const label = (b) => (game.i18n.has?.(`LOREKEEPER.Fill.Book.${b}`) ? t(`LOREKEEPER.Fill.Book.${b}`) : L.packTitle(b));
      book = await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.Fill.Title") }, content: `<p>${L.escape(t("LOREKEEPER.Fill.WhichBook"))}</p>`,
        buttons: L.PROFILE_BOOKS.map((b) => ({ action: b, label: label(b) })), rejectClose: false });
      if (!book) return null;
    }
    // 0.127.0 (review): a book in the companion module that is off has nothing to fill from: the cause, not "could not be read".
    if (L.examplesMissingFor?.(book) && !L.examplesOn()) { ui.notifications?.warn?.(t("LOREKEEPER.Fill.ExamplesOff", { book: L.packTitle(book) })); return null; }
    try { const r = await L.fillProfiles({ book }); ui.notifications?.info?.(t("LOREKEEPER.Fill.Done", { filled: r.filled, quotes: r.quotes, remaining: r.remaining })); return r; }
    catch (err) { console.warn(`${L.ID} | fill`, err); ui.notifications?.warn?.(t("LOREKEEPER.Fill.Failed")); return null; }
  };
  /** Profiles pasted as text: each a face with its page, and an actor when it names a stat block. */
  L.importProfilesNow = async ({ text: start = "" } = {}) => {
    if (!game.user?.isGM) return null;
    const { DialogV2 } = foundry.applications.api;
    const read = (event, button) => button.form.elements.text.value;
    // Check first (0.120.0): what the paste will do, before it does it.
    const got = await DialogV2.wait({
      window: { title: t("LOREKEEPER.Import.Title") }, position: { width: 640 },
      // A short lead and the how-to folded away (0.122.0, the look-over: the whole hint pushed the box down).
      content: `<p>${L.escape(t("LOREKEEPER.Import.LeadCheck"))}</p><details class="lk-import-how"><summary>${L.escape(t("LOREKEEPER.Import.How"))}</summary><p>${L.escape(t("LOREKEEPER.Import.HintAi"))}</p></details><textarea name="text" rows="18" style="width:100%" placeholder="${L.escape(t("LOREKEEPER.Import.Placeholder"))}">${L.escape(start)}</textarea>`,
      buttons: [{ action: "check", label: t("LOREKEEPER.PasteCheck.Button"), icon: "fa-solid fa-list-check", callback: (e, b) => ({ check: true, text: read(e, b) }) },
        { action: "ok", label: t("LOREKEEPER.Import.Button"), default: true, callback: (e, b) => ({ text: read(e, b) }) }],
      rejectClose: false
    });
    const text = got?.text;
    if (!text?.trim()) return null;
    let blocks = {};
    if (got.check) {
      let plan;
      try { plan = await L.planProfiles(text); } catch (err) { console.warn(`${L.ID} | check paste`, err); ui.notifications?.warn?.(t("LOREKEEPER.Import.Failed")); return null; }
      if (!plan.total) { ui.notifications?.warn?.(t("LOREKEEPER.Import.None")); return L.importProfilesNow({ text }); }
      const names = plan.missing.length ? await L.statBlockNames() : [];
      const ans = await DialogV2.wait({
        window: { title: t("LOREKEEPER.PasteCheck.Title", { n: plan.total }) }, position: { width: 640 }, classes: ["lk-pc-dialog"],
        content: L.pasteCheckHtml(plan, { names, t }),
        buttons: [{ action: "back", label: t("LOREKEEPER.PasteCheck.Back"), callback: () => ({ back: true }) },
          { action: "paste", label: t("LOREKEEPER.PasteCheck.Paste", { n: plan.total }), default: true,
            callback: (e, b) => ({ blocks: Object.fromEntries([...b.form.querySelectorAll("input[data-name]")].map((i) => [i.dataset.name, i.value.trim()]).filter(([, v]) => v)) }) }],
        rejectClose: false
      });
      if (!ans) return null;
      if (ans.back) return L.importProfilesNow({ text });
      blocks = ans.blocks ?? {};
    }
    try {
      const r = await L.importProfiles(text, { blocks });
      if (!r.total) ui.notifications?.warn?.(t("LOREKEEPER.Import.None"));
      else ui.notifications?.info?.(t("LOREKEEPER.Import.Done", { total: r.total, matched: r.matched, made: r.made, named: r.named }));
      // The same person under two faces, or a face and its forms (0.119.0): folded now, so no Fold duplicates is owed after.
      if (r.total) {
        try {
          const tokenNameOf = (key) => (key.startsWith("Actor.") ? game.actors?.get?.(key.slice(6))?.prototypeToken?.name ?? "" : "");
          const groups = L.importFoldGroups(L.getRecord(), L.likelySameFaces(L.getRecord(), { tokenNameOf }), r.keys ?? []);
          if (groups.length) {
            const out = await L.foldFacesNow(groups);
            if (out.folded) ui.notifications?.info?.(t("LOREKEEPER.Import.Folded", { n: out.folded, list: groups.map((g) => g.base).join(", ") }));
          } else await L.linkSameNamesNow?.();
          r.folded = groups;
        } catch (err) { console.warn(`${L.ID} | fold after import`, err); }
      }
      if (r.missing.length) ui.notifications?.warn?.(t("LOREKEEPER.Import.Missing", { list: r.missing.join(", ") }), { permanent: true });
      return r;
    } catch (err) { console.warn(`${L.ID} | import`, err); ui.notifications?.warn?.(t("LOREKEEPER.Import.Failed")); return null; }
  };
  /**
   * Profiles with your AI (0.117.0): the formula as a GM reads it, and a file for any AI (ChatGPT, Claude,
   * Gemini, a model of their own) with, as ticked, the example, the campaign voice and the faces still owing a profile.
   * Save as .json to upload, Copy as text to paste; Paste the answer opens Read profiles from text. No keys, nothing sent.
   */
  L.openAiProfiles = async () => {
    if (!game.user?.isGM) return null;
    let formula = null;
    try { const res = await globalThis.fetch(`modules/${L.ID}/data/profile-formula.json`, { cache: "no-store" }); formula = res?.ok ? await res.json() : null; } catch (err) { console.warn(`${L.ID} | formula`, err); }
    if (!formula?.output_shape) { ui.notifications?.warn?.(t("LOREKEEPER.AiFile.NoFormula")); return null; }
    try { await L.readyProfileBook?.(); } catch { /* counted without the book */ }
    const faces = L.profilesOwedList?.(L.getRecord()) ?? [];
    const pack = L.packById?.(L.campaignNow?.());
    const campaign = pack ? (pack.titleKey ? t(pack.titleKey) : pack.title) : "";
    const voice = L.campaignVoiceNow?.() ?? null;
    const e = L.escape;
    const rows = L.aiFormulaRows(formula).map((r) => `<div class="lk-ai-sec"><b>${e(r.name)}</b><span>${e(r.how)}</span></div>`).join("");
    const tick = (name, label, on, off = false) => `<label class="lk-ai-tick"><input type="checkbox" name="${name}"${on ? " checked" : ""}${off ? " disabled" : ""}> ${e(label)}</label>`;
    const exampleName = Object.keys(formula.example ?? {})[0] ?? "";
    const content = `<p class="lk-muted">${e(t("LOREKEEPER.AiFile.Lead"))}</p><div class="lk-ai">`
      + `<section class="lk-ai-formula"><h4>${e(t("LOREKEEPER.AiFile.Formula"))}</h4>${rows}<p class="lk-muted lk-ai-rules">${e(t("LOREKEEPER.AiFile.Rules"))}</p></section>`
      + `<section class="lk-ai-out"><h4>${e(t("LOREKEEPER.AiFile.Put"))}</h4><p class="lk-ai-always"><i class="fa-solid fa-check"></i> ${e(t("LOREKEEPER.AiFile.TickFormula"))}</p>`
      + `${tick("example", t("LOREKEEPER.AiFile.TickExample", { name: exampleName }), true)}`
      + `${tick("voice", campaign ? t("LOREKEEPER.AiFile.TickVoice", { campaign }) : t("LOREKEEPER.AiFile.TickVoiceWorld"), true)}`
      + `${tick("faces", t("LOREKEEPER.AiFile.TickFaces", { n: faces.length }), false, !faces.length)}`
      + `<p class="lk-muted">${e(t("LOREKEEPER.AiFile.Notes"))}</p>`
      + `<h4>${e(t("LOREKEEPER.AiFile.Then"))}</h4><div class="lk-ai-acts"><button type="button" data-lk-ai="save"><i class="fa-solid fa-download"></i> ${e(t("LOREKEEPER.AiFile.Save"))}</button>`
      + `<button type="button" data-lk-ai="copy"><i class="fa-solid fa-copy"></i> ${e(t("LOREKEEPER.AiFile.Copy"))}</button>`
      + `<button type="button" data-lk-ai="paste"><i class="fa-solid fa-file-import"></i> ${e(t("LOREKEEPER.AiFile.Paste"))}</button></div>`
      + `<p class="lk-ai-note" role="status"></p><textarea class="lk-ai-copybox" name="copybox" rows="4" hidden></textarea>`
      + `<p class="lk-muted">${e(t("LOREKEEPER.AiFile.Any"))}</p></section></div>`;
    const fileOf = (form) => L.aiProfileFile(formula, { example: form.elements.example.checked, voice: form.elements.voice.checked ? voice : null, campaign: form.elements.voice.checked ? campaign : "",
      faces: form.elements.faces.checked ? faces : [], t });
    let pasting = false;
    await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.AiFile.Title") }, content, classes: ["lk-ai-dialog"], position: { width: 820 }, rejectClose: false,
      render: (event, dialog) => {
        const root = dialog?.element ?? event?.target?.element;
        const form = root?.querySelector?.("form");
        const note = (key, d = {}) => { const el = root.querySelector(".lk-ai-note"); if (el) el.textContent = t(key, d); };
        root?.querySelectorAll?.("[data-lk-ai]")?.forEach((b) => b.addEventListener("click", async (ev) => {
          ev.preventDefault();
          const act = b.dataset.lkAi;
          if (act === "save") {
            foundry.utils.saveDataToFile(JSON.stringify(fileOf(form), null, 2), "application/json", `${L.slug(campaign) || "lorekeeper"}-profile-formula.json`);
            note("LOREKEEPER.AiFile.Saved");
            return;
          }
          if (act === "copy") {
            const text = L.aiProfileText(fileOf(form));
            try { await navigator.clipboard.writeText(text); note("LOREKEEPER.AiFile.Copied"); }
            catch {
              // The clipboard refused (as in some browsers): the older copy of a selected box, else the box left open to copy by hand.
              const box = form.elements.copybox; box.hidden = false; box.value = text; box.focus(); box.select();
              let done = false; try { done = !!globalThis.document.execCommand?.("copy"); } catch { done = false; }
              if (done) { box.value = ""; box.hidden = true; note("LOREKEEPER.AiFile.Copied"); } else note("LOREKEEPER.AiFile.CopyFailed");
            }
            return;
          }
          if (act === "paste") { pasting = true; dialog.close(); }
        }));
      },
      buttons: [{ action: "close", label: t("LOREKEEPER.AiFile.Close"), default: true }] });
    return pasting ? L.importProfilesNow() : null;
  };
  /** How many faces still owe a profile, by the world's book (read first). */
  L.profilesOwedNow = async () => { try { await L.readyProfileBook?.(); return L.profilesOwed?.(L.getRecord()) ?? 0; } catch { return 0; } };

  let gapsWin = null;
  const gapsClass = () => class LorekeeperGaps extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-gaps", tag: "div", classes: ["lorekeeper", "lorekeeper-gaps", "lorekeeper-thin-pages", "lorekeeper-draft-lore"],
      window: { title: "LOREKEEPER.Gaps.Title", icon: "fa-solid fa-puzzle-piece", resizable: true }, position: { width: 660, height: 600 } };
    step = 1;
    // Step 1: how many owe a profile (null while it is counted).
    owed = null;
    // Step 2, the drafts (0.87.0): one face at a time.
    queue = null;
    at = 0;
    written = 0;
    // Step 3, the faces a roll hands nothing (0.86.0): met, all or this chapter's.
    show = "met";
    rows = null;
    async _renderHTML() {
      const bar = L.gapsStepsHtml(this.step, { t });
      if (this.step === 1) {
        if (this.owed === null) { L.profilesOwedNow().then((n) => { this.owed = n; this.render(); }); }
        const book = L.packById?.(L.campaignNow?.())?.profiles ? L.packTitle?.(L.campaignNow()) : null;
        // 0.127.0 (review): the step says the book's profiles wait on the companion module, instead of promising them.
        return bar + L.gapsProfilesHtml({ owed: this.owed, book, off: !!book && !!L.examplesMissingFor?.() && !L.examplesOn(), books: L.PROFILE_BOOKS.length > 0, t });
      }
      if (this.step === 2) {
        if (!this.queue) { this.#gather(); return bar + L.draftHtml(null, { reading: true, t }); }
        return bar + L.draftHtml(this.queue[this.at] ?? null, { at: this.at, total: this.queue.length, written: this.written ?? 0, t });
      }
      const rec = L.getRecord();
      const chapter = L.currentChapter?.() ?? "";
      const faces = Object.entries(rec.subjects ?? {}).filter(([, e]) => e && !e.extra && e.kind !== "Places" && e.kind !== "Lore");
      const pick = faces.filter(([, e]) => this.show === "all" || (this.show === "chapter" ? e.chapter === chapter : (e.met?.count ?? 0) > 0));
      if (!this.rows) { this.#read(); return bar + L.thinPagesHtml([], { show: this.show, total: pick.length, chapter, reading: true, t }); }
      return bar + L.thinPagesHtml(this.rows.filter((r) => pick.some(([k]) => k === r.key)), { show: this.show, total: pick.length, chapter, t });
    }
    /** Every face read as a roll reads it, once a window: met or not, so a filter needs no second read. */
    async #read() {
      const rec = L.getRecord();
      const base = L.dcsSetting();
      const out = [];
      for (const [key, e] of Object.entries(rec.subjects ?? {}).filter(([, x]) => x && !x.extra && x.kind !== "Places" && x.kind !== "Lore")) {
        const subject = L.recordSubject?.(key);
        if (!subject) continue;
        let own = null;
        try { own = await L.ownLoreFor(subject); } catch (err) { warn("pages with nothing", err); continue; }
        out.push({ key, name: e.mask?.realName || e.name, met: (e.met?.count ?? 0) > 0, ruling: !!own.ruling, bands: own.harvested, dcs: own.parsed?.dcs ?? L.faceDcs(rec, key, base) });
      }
      this.rows = L.thinPages(out);
      this.render();
    }
    /** The faces to draft: a profile, a band empty, no ruling and no page of the GM's own; met first. */
    async #gather() {
      const rec = L.getRecord();
      const out = [];
      for (const [key, e] of Object.entries(rec.subjects ?? {}).filter(([, x]) => x && !x.extra && x.kind !== "Places" && x.kind !== "Lore")) {
        const sections = L.pageSections?.(key) ?? {};
        if (!Object.keys(sections).length) continue;
        const subject = L.recordSubject?.(key);
        if (!subject) continue;
        let own = null;
        try { own = await L.ownLoreFor(subject); } catch (err) { warn("draft lore", err); continue; }
        const empty = L.BANDS.filter((b) => !own.harvested?.[b]?.length);
        if (!empty.length) continue;
        // A page of the GM's own blocks the write only when a roll reads lore from it: the writer's blank template (found live,
        // Athils Vestemb: "[What anyone would say of ...]" and nothing else) is replaced (0.87.1).
        const ownPage = L.ownLorePage(await L.ownLoreJournal?.({ create: false }), key);
        const ownLore = !!ownPage && own.sourceUuid === ownPage.uuid;
        const lines = L.draftLore(sections, { bands: empty, masked: !!e.mask?.masked && !e.mask?.revealed });
        if (!lines.length) continue;
        out.push({ key, name: e.mask?.realName || e.name, met: (e.met?.count ?? 0) > 0, empty, have: own.harvested, lines, ruling: !!own.ruling, ownPage: ownLore });
      }
      this.queue = out.sort((a, b) => (Number(b.met) - Number(a.met)) || a.name.localeCompare(b.name));
      this.at = 0; this.written = 0;
      this.render();
    }
    /** A step picked: what it shows is read afresh. */
    goStep(n) {
      this.step = [1, 2, 3].includes(Number(n)) ? Number(n) : 1;
      if (this.step === 1) this.owed = null;
      if (this.step === 2) this.queue = null;
      if (this.step === 3) this.rows = null;
      this.render();
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      const go = (action, fn) => { for (const el of content.querySelectorAll(`[data-action="${action}"]`)) el.addEventListener("click", (ev) => { ev.preventDefault(); Promise.resolve(fn(el)).catch((err) => warn("fill in the gaps", err)); }); };
      go("gapsStep", (el) => this.goStep(el.dataset.step));
      go("gapsFill", async () => { await L.fillFromBookNow(); this.owed = null; this.render(); });
      go("gapsPaste", async () => { await L.importProfilesNow(); this.owed = null; this.render(); });
      go("gapsAi", async () => { await L.openAiProfiles(); this.owed = null; this.render(); });
      go("thinShow", (el) => { this.show = el.dataset.show; this.render(); });
      go("thinAgain", () => { this.rows = null; this.render(); });
      go("thinDraft", () => this.goStep(2));
      go("thinOpen", (el) => L.openDossier?.({ key: el.dataset.key }));
      // A ruling decides its face: its page is opened, not the writer.
      go("thinWrite", (el) => (el.dataset.ruling ? L.openDossier?.({ key: el.dataset.key }) : L.openLoreWriter(el.dataset.key)));
      go("draftWrite", () => this.#write(content));
      go("draftSkip", () => { this.at += 1; this.render(); });
      go("draftBack", () => { this.at = Math.max(0, this.at - 1); this.render(); });
      go("draftOpen", (el) => L.openDossier?.({ key: el.dataset.key }));
      go("draftWriter", (el) => L.openLoreWriter(el.dataset.key));
    }
    async #write(content) {
      const face = this.queue?.[this.at];
      if (!face || face.ruling || face.ownPage) return;
      const lines = [...content.querySelectorAll("[data-draft-line]")].map((row) => ({ band: row.dataset.band, tick: !!row.querySelector("input[type=checkbox]")?.checked, text: row.querySelector("textarea")?.value ?? "" }))
        .filter((x) => x.tick && x.text.trim());
      if (!lines.length) { this.at += 1; this.render(); return; }
      const page = await L.saveOwnLore(face.key, L.loreProseToHtml(L.draftProse(face.have, lines)));
      if (page) { this.written = (this.written ?? 0) + 1; ui.notifications?.info?.(t("LOREKEEPER.Draft.Written", { name: face.name, n: lines.length })); }
      else ui.notifications?.warn?.(t("LOREKEEPER.WriteLore.NotSaved"));
      this.at += 1;
      this.render();
    }
  };
  /** Fill in the gaps, on a step: 1 profiles, 2 lore drafted, 3 still empty. */
  L.openGaps = ({ step = 1 } = {}) => {
    if (!game.user?.isGM) return null;
    gapsWin ??= new (gapsClass())();
    gapsWin.step = [1, 2, 3].includes(step) ? step : 1;
    gapsWin.owed = null; gapsWin.queue = null; gapsWin.rows = null;
    gapsWin.render({ force: true });
    return gapsWin;
  };
  // ---- A session wrapped (0.96.0): opened when its saga is written, by the clock or End the session ----
  let wrapWin = null;
  const wrapClass = () => class LorekeeperWrapUp extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-wrap-up", tag: "div", classes: ["lorekeeper", "lorekeeper-wrap-up", "lorekeeper-draft-lore"],
      window: { title: "LOREKEEPER.WrapUp.Title", icon: "fa-solid fa-book-skull", resizable: true }, position: { width: 560, height: "auto" } };
    page = null; since = 0; until = 0; empty = null;
    /** 1.23.0 (the Scroll): the saga's bleed-in, kept through this window's redraws so it plays once; `storyMax` for the demo's long text. */
    bleed = null; storyMax = 420;
    async _renderHTML() {
      // 1.19.3: the saga's blocks kept apart, with a stop and a space between them, and a short story keeps its last word.
      const story = L.wrapUpStory(this.page?.text?.content ?? "");
      const m = L.wrapUpModel(L.getRecord(), { since: this.since, until: this.until, title: this.page?.name ?? "", story });
      // 1.23.0: the seal at the story's foot; the demo's own long text is shown whole.
      if (this.storyMax > 420) m.story = L.wrapUpStory(this.page?.text?.content ?? "", { max: this.storyMax });
      m.seal = L.sagaSealOf?.(this.page) ?? 0;
      m.journals = L.journalsRecap?.(this.since, this.until) ?? [];
      // 1.68.0: the light tonight, from Table Dock (api 4 or later). GM only, like this window.
      m.light = L.lightTonight?.() ?? "";
      if (this.empty === null) this.#readEmpty(m.metKeys);
      // The Web shifts (1.7.0, 6A): ties tonight may have changed, ticked to apply.
      const record = L.getRecord();
      this.shifts ??= L.webShiftSuggestions(record, { since: this.since, until: this.until, t });
      const nameOf = (k) => record.subjects?.[k]?.mask?.realName || record.subjects?.[k]?.name || k;
      const shift = L.webShiftHtml(this.shifts, { applied: this.shiftApplied ?? null, t, name: nameOf });
      const html = L.wrapUpHtml(m, { empty: this.empty, t });
      return shift ? html.replace(/<div class="lk-draft-actions"><button type="button" class="lk-draft-go" data-action="wrapSaga">/, `<section class="lk-shift">${shift}</section>$&`) : html;
    }
    /** The faces met this session with a band a roll would hand nothing. */
    async #readEmpty(keys) {
      const out = [];
      for (const key of keys) {
        const subject = L.recordSubject?.(key);
        if (!subject) continue;
        try { const own = await L.ownLoreFor(subject); if (L.BANDS.some((b) => !own.harvested?.[b]?.length)) out.push(subject.name); } catch (err) { warn("wrap up", err); }
      }
      this.empty = out;
      this.render();
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      if (this.bleed) try { L.bleedIn?.(content.querySelector(".lk-saga-told"), this.bleed); } catch (err) { warn("wrap up: bleed", err); }
      const go = (action, fn) => { for (const el of content.querySelectorAll(`[data-action="${action}"]`)) el.addEventListener("click", (ev) => { ev.preventDefault(); Promise.resolve(fn(el)).catch((err) => warn("wrap up", err)); }); };
      go("wrapSaga", () => this.page?.sheet?.render?.(true));
      go("wrapGaps", () => L.openGaps({ step: 3 }));
      go("wrapTies", () => L.openPartyTies());
      go("wrapNotes", () => L.readNotesDialog?.());
      for (const box of content.querySelectorAll("[data-lk-shift-tick]")) box.addEventListener("change", () => { const row = this.shifts?.find((r) => r.id === box.closest("[data-shift]")?.dataset.shift); if (row) row.tick = box.checked; const b = content.querySelector('[data-action="wrapShift"]'); if (b) b.lastChild.textContent = ` ${t("LOREKEEPER.WebShift.Apply", { n: this.shifts.filter((r) => r.tick).length })}`; });
      for (const box of content.querySelectorAll("[data-lk-shift-words]")) box.addEventListener("input", () => { const row = this.shifts?.find((r) => r.id === box.closest("[data-shift]")?.dataset.shift); if (row) row.words = box.value; });
      go("wrapShift", async () => {
        const chosen = (this.shifts ?? []).filter((r) => r.tick && String(r.words ?? "").trim());
        await L.serial(async () => { let next = L.getRecord(); const at = new Date().toISOString(); for (const r of chosen) next = L.applyWebShift(next, r, { at }); await L.saveRecord(next); });
        this.shiftApplied = chosen.length;
        L.refreshWeb?.();
        this.render();
      });
    }
  };
  // 1.23.0 (the Scroll): a saga written on this screen bleeds in here once; `replay` (the demo) plays it again.
  L.openWrapUp = ({ page = null, since = 0, until = Date.now(), replay = false, storyMax = 420 } = {}) => {
    if (!game.user?.isGM || !page || L.rehearsing) return null;
    wrapWin ??= new (wrapClass())();
    Object.assign(wrapWin, { page, since: Number(since) || 0, until: Number(until) || Date.now(), empty: null, shifts: null, shiftApplied: null,
      bleed: replay ? {} : L.sagaBleedTake?.("wrap", page) ?? null, storyMax: Number(storyMax) || 420 });
    wrapWin.render({ force: true });
    return wrapWin;
  };
  /**
   * The demo (1.23.0): The session, wrapped on the newest saga, its words bleeding in under the seal again. With no saga yet, or
   * with `text`, a stand-in page that is never saved (`n` its seal's number). Nothing is written. GM only.
   */
  L.demoSagaBleed = ({ text = "", n = null } = {}) => {
    if (!game.user?.isGM) return null;
    const own = String(text ?? "").trim();
    const newest = own ? null : (L.sagaPages?.() ?? []).filter((p) => p?.flags?.[L.ID]?.saga && Number(p.flags[L.ID].until)).sort((a, b) => Number(b.flags[L.ID].until) - Number(a.flags[L.ID].until))[0] ?? null;
    if (newest) return L.openWrapUp({ page: newest, since: Number(newest.flags[L.ID].since) || 0, until: Number(newest.flags[L.ID].until), replay: true });
    const number = L.sagaSealNumber?.({ number: n }) ?? L.sessionNumberNow?.() ?? 1, now = Date.now();
    const page = { name: t("LOREKEEPER.Saga.SessionN", { n: number }), uuid: "", sheet: null, flags: { [L.ID]: { saga: true, number, since: now, until: now } },
      text: { content: `<p>${L.escape(own || t("LOREKEEPER.Scroll.DemoSaga"))}</p>` } };
    return L.openWrapUp({ page, since: now, until: now, replay: true, storyMax: own ? 6000 : 420 });
  };

  // ---- Is it working? (0.95.0): the self-check's lines and Run them all in one window ----
  let healthWin = null;
  const healthClass = () => class LorekeeperHealth extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-health", tag: "div", classes: ["lorekeeper", "lorekeeper-health", "lorekeeper-draft-lore"],
      window: { title: "LOREKEEPER.Health.Title", icon: "fa-solid fa-stethoscope", resizable: true }, position: { width: 580, height: "auto" } };
    check = null;
    async _renderHTML() {
      if (!this.check) { L.selfCheckFactsNow().then((facts) => { this.check = L.selfCheck(facts, { t }); this.render(); }).catch((err) => { warn("is it working", err); this.check = { lines: [], warnings: [String(err?.message ?? err)], well: false }; this.render(); }); }
      return L.healthHtml(this.check, { t });
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      const go = (action, fn) => { for (const el of content.querySelectorAll(`[data-action="${action}"]`)) el.addEventListener("click", (ev) => { ev.preventDefault(); Promise.resolve(fn(el)).catch((err) => warn("is it working", err)); }); };
      go("healthAgain", () => { this.check = null; this.render(); });
      go("healthRun", () => L.openRehearsal?.());
      go("healthPost", () => L.runSelfCheck());
      go("healthAliases", () => L.tidyOldAliasesAsked().then((n) => { if (n) { this.check = null; this.render(); } }));
    }
  };
  L.openHealth = () => {
    if (!game.user?.isGM) return null;
    healthWin ??= new (healthClass())();
    healthWin.check = null;
    healthWin.render({ force: true });
    return healthWin;
  };

  // ---- Backups and moving (0.95.0): the backups first, a Restore each; saving, loading, the compendium and Prune above ----
  let backupsWin = null;
  const backupsClass = () => class LorekeeperBackups extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-backups", tag: "div", classes: ["lorekeeper", "lorekeeper-backups", "lorekeeper-draft-lore"],
      window: { title: "LOREKEEPER.Backups.Title", icon: "fa-solid fa-box-archive", resizable: true }, position: { width: 600, height: "auto" } };
    async _renderHTML() {
      const list = L.backupList?.() ?? [];
      return L.backupsHtml(list.map((e) => ({ label: L.backupLabel(e, t) })), { kb: Math.round((L.recordSize?.(L.getRecord()) ?? 0) / 1024), t });
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      const go = (action, fn) => { for (const el of content.querySelectorAll(`[data-action="${action}"]`)) el.addEventListener("click", (ev) => { ev.preventDefault(); Promise.resolve(fn(el)).then(() => this.render()).catch((err) => warn("backups", err)); }); };
      go("backupRestore", (el) => L.restoreBackupNow({ index: Number(el.dataset.index) }));
      go("backupSave", () => L.exportRecordNow());
      go("backupLoad", () => L.importRecordNow());
      go("backupCompendium", () => L.loreToCompendium?.());
      go("backupPrune", () => L.pruneNow());
    }
  };
  L.openBackups = () => {
    if (!game.user?.isGM) return null;
    backupsWin ??= new (backupsClass())();
    backupsWin.render({ force: true });
    return backupsWin;
  };

  // ---- Catch up (0.95.0): one review list in place of Story so far, Read the chapters, Read the chat log ----
  let catchWin = null;
  const catchClass = () => class LorekeeperCatchUp extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-catch-up", tag: "div", classes: ["lorekeeper", "lorekeeper-catch-up", "lorekeeper-draft-lore"],
      window: { title: "LOREKEEPER.CatchUp.Title", icon: "fa-solid fa-clock-rotate-left", resizable: true }, position: { width: 620, height: 580 } };
    model = null;
    async _renderHTML() {
      if (!this.model) { this.#look(); return L.catchUpHtml({ reading: true }, { t }); }
      return L.catchUpHtml(this.model, { t });
    }
    /** Every source looked in at once, nothing saved. */
    async #look() {
      let chat = [], books = [], chapters = [], skips = null;
      try { chat = L.chatPreviewNow(); } catch (err) { warn("catch up: chat", err); }
      try { const x = L.chatSkipsNow(); skips = { aliases: x.aliases, asCharacter: x.asCharacter, gone: x.gone }; } catch (err) { warn("catch up: chat skips", err); }
      try { books = await L.castPreviewNow(); } catch (err) { warn("catch up: books", err); }
      try { chapters = L.storyGroups(L.storyCandidatesNow()); } catch (err) { warn("catch up: chapters", err); }
      this.model = { chat, books, chapters, skips };
      this.render();
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      const go = (action, fn) => { for (const el of content.querySelectorAll(`[data-action="${action}"]`)) el.addEventListener("click", (ev) => { ev.preventDefault(); Promise.resolve(fn(el)).catch((err) => warn("catch up", err)); }); };
      go("catchAgain", () => { this.model = null; this.render(); });
      go("catchNotes", () => L.readNotesDialog?.());
      go("catchApply", () => this.#apply(content));
      // The books' row ticks or unticks every face under it; a face ticked alone ticks the row (1.19.0).
      const all = content.querySelector('input[data-catch="books"]'), each = [...content.querySelectorAll('input[data-catch="book"]')];
      all?.addEventListener("change", () => { for (const b of each) b.checked = all.checked; });
      for (const b of each) b.addEventListener("change", () => { if (all) { all.checked = each.some((x) => x.checked); all.indeterminate = all.checked && !each.every((x) => x.checked); } });
    }
    /** What was ticked, in the order that keeps faces whole: the books' new faces, then the chapters played, then the chat's meetings. */
    async #apply(content) {
      const ticked = (kind) => [...content.querySelectorAll(`input[data-catch="${kind}"]:checked`)].map((i) => i.value);
      const chat = ticked("chat"), chapters = ticked("chapter"), keep = new Set(ticked("book"));
      // The faces left unticked stay out; the books' other work (chapters, pages of faces already known) is done all the same.
      const skip = new Set((this.model?.books ?? []).map((b) => b.key).filter((k) => !keep.has(k)));
      const books = keep.size > 0;
      const done = [];
      if (books) { const r = await L.prepareCast({ skip }); done.push(t("LOREKEEPER.Faces.ReadBooksDone", { added: r.added, total: r.total })); }
      if (chapters.length) { const r = await L.applyStory({ chapters }); done.push(t("LOREKEEPER.Story.Done", { count: r.marked.length })); }
      if (chat.length) { const r = await L.backfillChat({ only: chat }); done.push(t("LOREKEEPER.Faces.ReadChatDone", { meetings: r.meetings, faces: r.faces })); }
      const named = ticked("alias");
      if (named.length) { const r = await L.backfillAliases(named); done.push(t("LOREKEEPER.Faces.ReadChatDone", { meetings: r.meetings, faces: r.faces })); }
      if (done.length) ui.notifications?.info?.(done.join(" "));
      L.refreshCard?.();
      this.model = null;
      this.render();
    }
  };
  L.openCatchUp = () => {
    if (!game.user?.isGM) return null;
    catchWin ??= new (catchClass())();
    catchWin.model = null;
    catchWin.render({ force: true });
    return catchWin;
  };

  // The tools it took the place of open their step (other windows and the guide still name them).
  L.openThinPages = () => L.openGaps({ step: 3 });
  L.openDraftLore = () => L.openGaps({ step: 2 });

  // ---- Where the heroes are from (0.86.0) ----
  let homesWin = null;
  const homesClass = () => class LorekeeperHomes extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-homes", tag: "div", classes: ["lorekeeper", "lorekeeper-homes"],
      window: { title: "LOREKEEPER.Home.Title", icon: "fa-solid fa-house-flag", resizable: true }, position: { width: 520, height: "auto" } };
    async _renderHTML() {
      const rec = L.getRecord();
      const factions = (rec.factions ?? []).map((f) => ({ id: f.id, name: f.name }));
      const label = (h) => { const [kind, ...rest] = String(h).split(":"); const v = rest.join(":"); return kind === "faction" ? (factions.find((f) => f.id === v)?.name ?? v) : v; };
      const heroes = (L.partyCharacters?.() ?? []).map((c) => ({ id: c.id, name: c.name, homes: (rec.homes?.[c.id] ?? []).map((h) => ({ id: h, label: label(h) })) }));
      // The faces' own places first (0.86.1), then the chapters, then the factions.
      const places = [...new Set(Object.values(rec.subjects ?? {}).filter((e) => e && !e.extra && e.place).map((e) => e.place))].sort(L.chapterSort ?? ((a, b) => a.localeCompare(b)));
      return L.homesHtml({ heroes, places, chapters: L.timelineChapters?.(rec) ?? [], factions }, { t });
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      const save = async (hero, list) => { await L.serial(async () => { await L.saveRecord(L.setHomes(L.getRecord(), hero, list)); }); this.render(); };
      for (const sel of content.querySelectorAll(".lk-home-add")) sel.addEventListener("change", () => { if (sel.value) save(sel.dataset.hero, [...(L.getRecord().homes?.[sel.dataset.hero] ?? []), sel.value]).catch((err) => warn("home ground", err)); });
      for (const el of content.querySelectorAll('[data-action="homeDrop"]')) el.addEventListener("click", (ev) => { ev.preventDefault(); save(el.dataset.hero, (L.getRecord().homes?.[el.dataset.hero] ?? []).filter((h) => h !== el.dataset.home)).catch((err) => warn("home ground", err)); });
    }
  };
  L.openHeroHomes = () => {
    if (!game.user?.isGM) return null;
    homesWin ??= new (homesClass())();
    homesWin.render({ force: true });
    return homesWin;
  };

  /** The count of ties ready and not looked at, on the card's Web button and the Web's own (0.80.0). */
  L.partyReadyCount = () => (game.user?.isGM ? L.tiesReadyUnseen(L.getRecord()).length : 0);
  L.refreshPartyCount = () => {
    const n = L.partyReadyCount();
    for (const b of document.querySelectorAll('#the-lorekeeper-card .lk-view[data-action="openWeb"]')) {
      b.querySelector(".lk-pt-badge")?.remove();
      if (n) b.insertAdjacentHTML("beforeend", `<span class="lk-pt-badge" title="${L.escape(t(n === 1 ? "LOREKEEPER.Party.ReadyOne" : "LOREKEEPER.Party.Ready", { n }))}">${n}</span>`);
    }
    for (const b of document.querySelectorAll('.lorekeeper-web [data-lk-pt-ready]')) { b.hidden = !n; const s = b.querySelector("span"); if (s) s.textContent = t(n === 1 ? "LOREKEEPER.Party.ReadyOne" : "LOREKEEPER.Party.Ready", { n }); }
  };
  /**
   * The card a suggested tie opens on Confirm (0.81.0): the kind (sworn to either way round), the words the players will read,
   * started from L.shortTieWords, and the book's sentence beneath. True when the tie was made.
   */
  L.tieCardNow = async (row, choice = null) => {
    const rec = L.getRecord();
    const pick = L.parseBondChoice(choice ?? (row.bond === "sworn" && row.from ? `sworn:${row.from}` : row.bond ?? ""));
    const esc = (x) => L.escape(x);
    const value = (bond, from) => (bond === "sworn" ? `sworn:${from}` : bond);
    const opts = [["", t("LOREKEEPER.WebEdit.NoKind")], ...L.BOND_KINDS.filter((k) => k !== "sworn").map((k) => [k, t(`LOREKEEPER.Bond.${k}`)]),
      [`sworn:${row.a}`, `${row.aName} → ${row.bName}`], [`sworn:${row.b}`, `${row.bName} → ${row.aName}`]];
    const now = value(pick.bond, pick.from);
    const words = L.shortTieWords(rec, { a: row.a, b: row.b, bond: pick.bond, from: pick.from, sentence: row.label });
    const got = await foundry.applications.api.DialogV2.wait({
      window: { title: t("LOREKEEPER.TieCard.Title", { a: row.aName, b: row.bName }), icon: "fa-solid fa-link" }, position: { width: 460 },
      content: `<div class="lk-tiecard"><label>${esc(t("LOREKEEPER.WebEdit.Kind"))} <select name="kind">${opts.map(([v, l]) => `<option value="${esc(v)}"${v === now ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`
        + `<label>${esc(t("LOREKEEPER.TieCard.Words"))} <input type="text" name="words" maxlength="200" value="${esc(words)}" /></label>`
        + `<p class="lk-muted">${esc(t("LOREKEEPER.TieCard.Book", { sentence: row.label ?? "" }))}</p></div>`,
      buttons: [{ action: "make", label: t("LOREKEEPER.TieCard.Make"), icon: "fa-solid fa-check", default: true,
        callback: (ev, button) => ({ kind: button.form.elements.kind.value, words: button.form.elements.words.value }) },
        { action: "cancel", label: t("LOREKEEPER.Preview.Cancel") }],
      rejectClose: false
    });
    if (!got || typeof got !== "object") return false;
    const chosen = L.parseBondChoice(got.kind);
    await L.serial(async () => { await L.saveRecord(L.confirmTie(L.getRecord(), { a: row.a, b: row.b, label: row.label, bond: chosen.bond, from: chosen.from, words: got.words })); });
    L.refreshWeb?.(); L.refreshPartyCount?.();
    return true;
  };
  L.openTieReview = ({ face = null } = {}) => {
    if (!game.user?.isGM) return null;
    review ??= new LorekeeperTieReview();
    Object.assign(review, { rows: null, face, asking: false, ...(face ? { filter: "all" } : {}) });
    // render({ force: true }) raises it once drawn; raising it before that threw (review, 0.58.0).
    review.render({ force: true });
    return review;
  };

  // ---- 0.133.0 (the spoiler check): one window over every face's lines, the GM deciding each ----
  /** The faces a party has not met, to flag a line that names one. */
  const unmetOf = (rec) => {
    const S = Object.entries(rec.subjects ?? {}).filter(([, e]) => e && !e.extra && (e.kind ?? "People") === "People");
    const known = (e) => ((e.met?.count ?? 0) > 0) || !!e.backstory?.userId;
    // A second entry of someone the party has met is not someone unmet (found on Strahd: "Ismark Antonovich" beside the met Ismark).
    const own = (n) => String(n ?? "").split(/\s+/).find((w) => w.length > 2 && !/^(?:king|queen|jarl|lady|lord|sir|mother|father|sister|brother|the|old|young|baron|baroness|count|countess|abbot)$/i.test(w))?.toLowerCase() ?? "";
    const metNames = new Set(S.filter(([, e]) => known(e)).flatMap(([, e]) => [e.mask?.realName, e.name, ...(e.aliases ?? [])].filter(Boolean).flatMap((n) => [String(n).toLowerCase(), own(n)])).filter(Boolean));
    return S.filter(([, e]) => !known(e)).map(([key, e]) => ({ key, name: e.mask?.realName || e.name }))
      .filter((u) => String(u.name ?? "").length >= 4 && !metNames.has(String(u.name).toLowerCase()) && !metNames.has(own(u.name)));
  };
  L.spoilerUnmet = (rec = L.getRecord()) => unmetOf(rec);
  /**
   * A face's lore as Lorekeeper may tell it by itself (0.134.0): with the setting on (Settings, What players learn), the lines the
   * spoiler check would flag left out, unless you said they are fine. A ruling is your own word and is told as written.
   */
  L.spoilerSafeNow = (key, lore, { sourceUuid = null, ruling = false, rec = L.getRecord() } = {}) => {
    if (!key || !lore || ruling || L.setting("spoilerGuard") === false) return lore;
    const e = rec.subjects?.[key];
    if (!e) return lore;
    const page = sourceUuid ? (L.sourcePages?.() ?? []).find((p) => p.uuid === sourceUuid) : null;
    const names = [e.mask?.realName, e.name, ...(e.aliases ?? [])].filter(Boolean);
    const foreign = !!page && page.writtenFor !== key && !L.pageIsTheirs(L.displayName?.(page.name) ?? page.name, names);
    return L.spoilerSafe(lore, { key, unmet: unmetOf(rec), ok: rec.spoilerOk?.[key] ?? [], foreign }).lore;
  };
  /** Where a face's lore is read from, as the spoiler check names it. */
  const loreSourceOf = (key, got) => {
    if (got.ruling) return { kind: "ruling", name: L.displayName?.(got.ruling.name) ?? got.ruling.name ?? "" };
    const page = got.sourceUuid ? (L.sourcePages?.() ?? []).find((p) => p.uuid === got.sourceUuid) : null;
    if (page) return { kind: page.writtenFor === key ? "own" : "page", name: L.displayName?.(page.name) ?? page.name, uuid: page.uuid };
    return L.BANDS.some((b) => got.harvested?.[b]?.length) ? { kind: "book", name: L.packTitle?.(L.campaignNow?.(), t) ?? "" } : null;
  };
  /** One face read as a roll reads it: the Insight read from the profile (people only) and the knowledge roll's lore. */
  L.spoilerFaceNow = async (key, { rec = L.getRecord(), unmet = unmetOf(rec) } = {}) => {
    const e = rec.subjects?.[key];
    if (!e || e.extra) return null;
    await L.readyProfileBook?.();
    const sections = (e.kind ?? "People") === "People" ? L.withGlance(L.pageSections?.(key) ?? {}, L.profileFor?.(L.currentProfileBook?.() ?? {}, [e.mask?.realName, e.name, ...(e.aliases ?? [])].filter(Boolean))?.profile) : {};
    // Anyone with no lines of their own reads in the moment (0.162.0): their details, never the Persona's Only sentence.
    const composed = (e.kind ?? "People") === "People" && L.setting("momentReads") !== false && !L.ownReadLines(sections)
      ? (() => { const use = L.setting("aspectsOn") !== false ? L.aspectsFor?.({ key }) : null; return L.composeRead({ name: e.name, sections, aspects: use?.aspects ?? null, traits: use?.traits ?? [], seed: key, t }); })() : null;
    const insight = composed ?? (Object.keys(sections).length ? L.socialRead(sections, { t }) : null);
    const from = t("LOREKEEPER.Moment.From");
    const insightFrom = composed ? { common: from, learned: from, secret: from } : { common: sections.Glance ? "Glance" : "Emotions", learned: String(sections.Tells ?? "").trim() ? "Tells" : "Motivations", secret: String(sections.Heart ?? "").trim() ? "Heart" : "Persona" };
    const subject = L.recordSubject?.(key);
    let got = { harvested: {}, sourceUuid: null, ruling: null };
    if (subject) { try { got = await L.loreFor(subject); } catch (err) { warn("spoiler check", err); } }
    // Read for want of Tells or a Heart: what the GM's own sections say, not lines written for players.
    const fallback = composed ? {} : { learned: !!insight?.learned?.length && !String(sections.Tells ?? "").trim(), secret: !!insight?.secret?.length && !String(sections.Heart ?? "").trim() };
    return L.spoilerFace({ key, name: e.mask?.realName || e.name, names: subject?.names ?? [], insight, insightFrom, fallback, lore: got.harvested, source: loreSourceOf(key, got),
      dcs: L.faceDcs?.(rec, key, L.dcsSetting()) ?? {}, unmet, ok: rec.spoilerOk?.[key] ?? [] });
  };
  /** "It's fine", or taken back: kept on the record by the line's id. */
  L.spoilerOkNow = (key, id, on = true) => L.serial(async () => {
    if (!game.user?.isGM) return false;
    const before = L.getRecord();
    const list = new Set(before.spoilerOk?.[key] ?? []);
    if (on) list.add(id); else list.delete(id);
    const spoilerOk = { ...(before.spoilerOk ?? {}) };
    if (list.size) spoilerOk[key] = [...list]; else delete spoilerOk[key];
    await L.saveRecord({ ...before, spoilerOk });
    return true;
  });
  /** Every flagged line of a face said fine at once. */
  L.spoilerAllOkNow = (key, ids = []) => L.serial(async () => {
    if (!game.user?.isGM || !ids.length) return false;
    const before = L.getRecord();
    const spoilerOk = { ...(before.spoilerOk ?? {}), [key]: [...new Set([...(before.spoilerOk?.[key] ?? []), ...ids])] };
    await L.saveRecord({ ...before, spoilerOk });
    return true;
  });
  /** Each text node of a page's HTML, changed by `fn` (a node's new text, or null to leave it); the new HTML, or null when none changed. */
  const editText = (html, fn) => {
    const box = document.createElement("div");
    box.innerHTML = String(html ?? "");
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const next = fn(n.nodeValue.replace(/ /g, " "));
      if (next !== null && next !== undefined) { n.nodeValue = next; return box.innerHTML; }
    }
    return null;
  };
  /** The sentences an Insight line holds that a flag is about: those with a hit of their own, else all of them. */
  const flaggedSentences = (text, key, unmet) => {
    const all = L.clueSentences(text).map((s) => s.trim()).filter(Boolean);
    const hit = all.filter((s) => L.spoilerHitsOf(s, { key, unmet }).length);
    return hit.length ? hit : all;
  };
  /** The sentences kept from players on a face's profile page, newest last: {start, text, at}. */
  L.spoilerKeptOf = (key) => L.dramatisPage?.(key)?.getFlag?.(L.ID, "spoilerKept") ?? [];
  /**
   * Keep from players (0.133.0): each flagged sentence of an Insight line marked "In truth," on the face's profile page, so a read
   * and Draft lore skip it and the GM still reads it; each kept on the page for Undo. False with no page or nothing found.
   */
  L.keepFromPlayersNow = async (key, text) => {
    if (!game.user?.isGM) return false;
    const page = L.dramatisPage?.(key);
    if (!page) return false;
    let html = page.text?.content ?? "";
    const kept = [...L.spoilerKeptOf(key)];
    for (const s of flaggedSentences(text, key, unmetOf(L.getRecord()))) {
      const start = s.slice(0, 48);
      const next = editText(html, (v) => (v.includes(start) && !v.includes(`In truth, ${start}`) ? L.markInTruth(v, start) : null));
      if (next === null) continue;
      html = next;
      kept.push({ start, text: s, at: new Date().toISOString() });
    }
    if (html === (page.text?.content ?? "")) { ui.notifications?.warn?.(t("LOREKEEPER.Spoiler.NotFound")); return false; }
    await page.update({ "text.content": html, [`flags.${L.ID}.spoilerKept`]: kept });
    return true;
  };
  /** Undo: one kept sentence told again. */
  L.unkeepNow = async (key, start) => {
    if (!game.user?.isGM) return false;
    const page = L.dramatisPage?.(key);
    if (!page) return false;
    const next = editText(page.text?.content ?? "", (v) => L.unmarkInTruth(v, start));
    const kept = L.spoilerKeptOf(key).filter((k) => k.start !== start);
    await page.update({ ...(next !== null ? { "text.content": next } : {}), [`flags.${L.ID}.spoilerKept`]: kept });
    return next !== null;
  };
  /** Give them a page of their own: the writer, seeded with lore drafted from their profile (only the lines written for players). */
  L.ownPageFromProfileNow = (key) => {
    const e = L.getRecord().subjects?.[key];
    const sections = L.pageSections?.(key) ?? {};
    const lines = Object.keys(sections).length ? L.draftLore(sections, { masked: !!e?.mask?.masked && !e?.mask?.revealed }).filter((x) => x.tick) : [];
    return L.openLoreWriter(key, { seed: lines.length ? L.draftProse({}, lines) : null });
  };

  let spoilerWin = null;
  const spoilerClass = () => class LorekeeperSpoilers extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-spoilers", tag: "div", classes: ["lorekeeper", "lorekeeper-spoilers"],
      window: { title: "LOREKEEPER.Spoiler.Title", icon: "fa-solid fa-shield-halved", resizable: true }, position: { width: 920, height: 660 } };
    show = "look";
    faces = null;
    reading = false;
    read = 0;
    of = 0;
    selected = null;
    async _renderHTML() {
      if (!this.faces && !this.reading) this.#readAll();
      const list = this.faces ? L.spoilerList([...this.faces.values()], { show: this.show }) : null;
      if (list && (!this.selected || !this.faces.get(this.selected))) this.selected = list.faces[0]?.key ?? null;
      const face = this.selected ? this.faces?.get(this.selected) ?? null : null;
      const e = face ? L.getRecord().subjects?.[face.key] : null;
      return L.spoilerCheckHtml(list, { face, show: this.show, reading: this.reading, read: this.read, of: this.of, t,
        bandLabel: (b) => L.bandName(b, { kind: e?.kind ?? "People", words: L.bandWordsNow?.() ?? null, t }),
        kept: face ? L.spoilerKeptOf(face.key) : [], canKeep: !!(face && L.dramatisPage?.(face.key)) });
    }
    /** Every face read, a few at a time, the count shown as it goes. */
    async #readAll() {
      this.reading = true;
      const rec = L.getRecord();
      const unmet = unmetOf(rec);
      const keys = Object.entries(rec.subjects ?? {}).filter(([, e]) => e && !e.extra).map(([k]) => k);
      this.of = keys.length; this.read = 0;
      const faces = new Map();
      for (const key of keys) {
        const f = await L.spoilerFaceNow(key, { rec, unmet });
        if (f && f.rows.length) faces.set(key, f);
        this.read += 1;
        if (this.read % 15 === 0) this.render();
      }
      this.faces = faces;
      this.reading = false;
      this.render();
    }
    /** One face read again, after a fix. */
    async again(key) {
      if (!this.faces || !key) return;
      const f = await L.spoilerFaceNow(key);
      if (f && f.rows.length) this.faces.set(key, f); else this.faces.delete(key);
      this.render();
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      const go = (action, fn) => { for (const el of content.querySelectorAll(`[data-action="${action}"]`)) el.addEventListener("click", (ev) => { ev.preventDefault(); Promise.resolve(fn(el)).catch((err) => warn("spoiler check", err)); }); };
      go("spoilerShow", (el) => { this.show = el.dataset.show; this.selected = null; this.render(); });
      go("spoilerAgain", () => { this.faces = null; this.render(); });
      go("spoilerFace", (el) => { this.selected = el.dataset.key; this.again(el.dataset.key); });
      go("spoilerOpen", (el) => L.openDossier?.({ key: el.dataset.key }));
      go("spoilerOk", async (el) => { await L.spoilerOkNow(el.dataset.key, el.dataset.id, true); await this.again(el.dataset.key); });
      go("spoilerUnok", async (el) => { await L.spoilerOkNow(el.dataset.key, el.dataset.id, false); await this.again(el.dataset.key); });
      go("spoilerKeep", async (el) => {
        const r = this.faces?.get(el.dataset.key)?.rows.find((x) => x.id === el.dataset.id);
        if (r && (await L.keepFromPlayersNow(el.dataset.key, r.text))) await this.again(el.dataset.key);
      });
      go("spoilerUndo", async (el) => { await L.unkeepNow(el.dataset.key, el.dataset.start); await this.again(el.dataset.key); });
      go("spoilerEdit", (el) => L.openLoreWriter(el.dataset.key));
      go("spoilerTells", (el) => L.openTellsWriter?.(el.dataset.key));
      go("spoilerAllOk", async (el) => { const f = this.faces?.get(el.dataset.key); await L.spoilerAllOkNow(el.dataset.key, (f?.rows ?? []).filter((r) => r.hits.length && !r.ok).map((r) => r.id)); await this.again(el.dataset.key); });
      go("spoilerOwn", (el) => L.ownPageFromProfileNow(el.dataset.key));
      go("spoilerProfile", (el) => { const page = L.dramatisPage?.(el.dataset.key); if (page) page.parent?.sheet?.render(true, { pageId: page.id }); else L.openDossier?.({ key: el.dataset.key }); });
    }
    async close(options) { spoilerWin = null; return super.close(options); }
  };
  /** The spoiler check (0.133.0): every line a roll could tell, flagged where it may give a secret away. GM only. `key`: opened on that face. */
  L.openSpoilerCheck = ({ key = null } = {}) => {
    if (!game.user?.isGM) return null;
    spoilerWin ??= new (spoilerClass())();
    if (key) { spoilerWin.selected = key; spoilerWin.show = "all"; }
    spoilerWin.render({ force: true });
    return spoilerWin;
  };
  /**
   * Met for the first time (0.134.0): a note to the GMs alone when a roll on them could tell something the spoiler check flags, with
   * a button that opens the check on them. Nothing when all is well, or with the setting off (Settings, What players learn).
   */
  L.spoilerFirstMeetNow = async (key) => {
    if (!game.user?.isGM || L.setting("spoilerMeet") === false) return null;
    const f = await L.spoilerFaceNow(key);
    if (!f?.count) return null;
    const gms = (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
    return ChatMessage.create({ speaker: L.speaker?.() ?? {}, whisper: gms, flags: { [L.ID]: { spoilerMeet: key } },
      content: `<div class="lk-whisper lk-spoil-note"><p>${L.escape(t("LOREKEEPER.Spoiler.MeetNote", { name: f.name, n: f.count }))}</p><button type="button" data-lk-spoil-open="${L.escape(key)}"><i class="fa-solid fa-shield-halved"></i> ${L.escape(t("LOREKEEPER.Spoiler.MeetLook"))}</button></div>` });
  };
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const btn = html?.querySelector?.("[data-lk-spoil-open]");
    if (!btn) return;
    if (!game.user?.isGM) { btn.remove(); return; }
    btn.addEventListener("click", () => L.openSpoilerCheck({ key: btn.dataset.lkSpoilOpen }));
  });
  // A page written or changed while the window is open: the face it was chosen on is read again, so a fix shows (the writer saves
  // elsewhere). After a moment: the lore sources are read again after the page lands, and a read before that finds the old page (found live).
  let spoilerSoon = null;
  const spoilerReread = () => { clearTimeout(spoilerSoon); spoilerSoon = setTimeout(() => { if (spoilerWin?.selected) spoilerWin.again(spoilerWin.selected).catch((err) => warn("spoiler check", err)); }, 1500); };
  Hooks.on("updateJournalEntryPage", spoilerReread);
  Hooks.on("createJournalEntryPage", spoilerReread);

  // ---- Help on every window and guided tours (0.135.0) ----
  /**
   * The guide's page named `pageName` opened: the GM's guide, or the players' (`players`). A guide not in this world yet: the GM
   * is asked to add it (L.addGuideNow), then the page opens; a player is told the GM has not added theirs.
   */
  L.openGuidePageNow = async (pageName, { players = !game.user?.isGM } = {}) => {
    const flag = players ? "playersGuide" : "guide";
    const find = () => game.journal?.find?.((j) => j.getFlag?.(L.ID, flag)) ?? null;
    let journal = find();
    if (!journal) {
      if (!game.user?.isGM) { ui.notifications?.info?.(t("LOREKEEPER.HelpMenu.NoPlayersGuide")); return null; }
      const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Guide.Button") }, content: `<p>${L.escape(t("LOREKEEPER.HelpMenu.AddAsk"))}</p>`, rejectClose: false });
      if (!yes) return null;
      await L.addGuideNow();
      journal = find();
      if (!journal) return null;
    }
    const page = journal.pages?.find?.((p) => p.name === pageName) ?? null;
    if (!page) { ui.notifications?.info?.(t("LOREKEEPER.HelpMenu.NoPage", { page: pageName })); journal.sheet?.render(true); return journal; }
    L.openPage(page);
    return page;
  };

  // The tours: Foundry's own (foundry.nue.Tour), each step first opening the window it points at and waiting for its element.
  const shown = (el) => !!el?.isConnected && el.getClientRects().length > 0;
  const findIn = (scope, selector) => { try { return [...(scope ?? globalThis.document).querySelectorAll(selector)].find(shown) ?? null; } catch { return null; } };
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  /** The next render of a window `match` picks, or nothing after `ms`. */
  const renderedSoon = (match, ms = 2500) => new Promise((resolve) => {
    let id = null;
    const done = (app) => { Hooks.off("renderApplicationV2", id); clearTimeout(timer); resolve(app); };
    const timer = setTimeout(() => done(null), ms);
    id = Hooks.on("renderApplicationV2", (app) => { try { if (match(app)) done(app); } catch { /* not ours */ } });
  });
  const isDossier = (app) => !!app?.options?.classes?.includes?.("lorekeeper-dossier");
  let tourClass = null;
  const tourCls = () => (tourClass ??= class LorekeeperTour extends foundry.nue.Tour {
    /** The window the tour was started from (the ? on it), and the dossier it opened. */
    lkApp = null;
    lkDossier = null;
    lkTarget = null;
    /** Any step's trouble ends the tour with a notice, never an error; an optional step not there is passed over. */
    async progress(stepIndex) {
      const from = Number.isFinite(this.stepIndex) ? this.stepIndex : -1;
      try {
        const active = foundry.nue.Tour.activeTour;
        if (active && active !== this && stepIndex >= 0 && stepIndex < this.steps.length) active.exit();
        return await super.progress(stepIndex);
      } catch (err) {
        const step = this.steps[stepIndex];
        try { this.exit(); } catch { /* already down */ }
        if (err?.lkMissing) {
          const next = L.tourSkip(this.steps, from, stepIndex);
          if (next !== null) return this.progress(next);
          ui.notifications?.warn?.(err.lkNotice ? t(err.lkNotice) : t("LOREKEEPER.Tours.Lost", { what: step ? game.i18n.localize(step.title) : "" }));
        } else {
          warn(`tour ${this.id}`, err);
          ui.notifications?.warn?.(t("LOREKEEPER.Tours.Stopped"));
        }
        return null;
      }
    }
    /** The window the step names, open (on its tab or view), and the element it points at, found. */
    async _preStep() {
      await super._preStep();
      const step = this.currentStep;
      this.lkTarget = null;
      let app = null;
      if (L.TOUR_WINDOWS[step?.win]) {
        app = this.#appOf(step.win);
        const stale = !app?.rendered || (step.tab && app.state?.tab !== step.tab) || (step.mode && app.mode !== step.mode);
        if (stale) app = await this.#open(step);
        else { if (app.minimized) await app.maximize?.(); app.bringToFront?.(); }
      }
      const scope = app?.element ?? null;
      const end = Date.now() + (step?.wait ?? (step?.optional ? L.TOUR_WAIT.optional : L.TOUR_WAIT.must));
      let el = findIn(scope, step?.selector);
      // A wait of more than a moment says so (0.136.0): the Spoiler check, for one, reads every face first.
      const started = Date.now();
      let said = null;
      while (!el && Date.now() < end) {
        await pause(120);
        el = findIn(scope, step?.selector);
        if (!el && !said && Date.now() - started > 1200) said = ui.notifications?.info?.(t("LOREKEEPER.Tours.Waiting", { what: game.i18n.localize(step?.title ?? "") }), { permanent: true }) ?? true;
      }
      if (said && typeof said === "object") { try { ui.notifications?.remove?.(said); } catch { /* gone already */ } }
      if (!el) throw Object.assign(new Error(`Lorekeeper tour ${this.id}: ${step?.selector} not found`), { lkMissing: true, lkNotice: (!app && step?.win === "dossier") ? "LOREKEEPER.Tours.NoFace" : null });
      this.lkTarget = el;
    }
    _getTargetElement(selector) { return this.lkTarget?.isConnected ? this.lkTarget : findIn(null, selector); }
    #appOf(win) {
      const w = L.TOUR_WINDOWS[win];
      if (w?.id) return foundry.applications.instances.get(w.id) ?? null;
      if (win !== "dossier") return null;
      if (isDossier(this.lkApp) && this.lkApp.rendered) return this.lkApp;
      if (this.lkDossier?.rendered) return this.lkDossier;
      return [...foundry.applications.instances.values()].find((a) => isDossier(a) && a.rendered) ?? null;
    }
    async #open(step) {
      const w = L.TOUR_WINDOWS[step.win];
      const soon = renderedSoon((a) => (w.id ? a.id === w.id : isDossier(a)));
      let app = null;
      if (step.win === "card") app = L.openCard?.({ tab: step.tab ?? null });
      else if (step.win === "night") app = L.openNight?.();
      else if (step.win === "web") app = L.openWeb?.({ mode: step.mode ?? null });
      else if (step.win === "saga") app = L.openSagaEnd?.();
      else if (step.win === "spoilers") app = L.openSpoilerCheck?.();
      else if (step.win === "dossier") { const key = await this.#faceKey(); app = key ? L.openDossier?.({ key }) : null; this.lkDossier = app ?? null; }
      if (!(app instanceof foundry.applications.api.ApplicationV2)) return null;
      await soon;
      return app;
    }
    /** A face for the dossier tour: the example NPC when the viewer may open her, else the face last looked at, else the first one. */
    async #faceKey() {
      const rec = L.getRecord();
      const isGM = !!game.user?.isGM;
      const can = (k) => { try { return !!k && !!L.dossierModel(rec, k, { isGM, t, viewerId: game.user?.id ?? null }); } catch { return false; } };
      let name = null;
      try { const res = await globalThis.fetch(`modules/${L.ID}/data/guide.json`); name = res?.ok ? (await res.json())?.example?.name ?? null : null; } catch { /* no example */ }
      const example = name ? L.subjectKeyByName?.(rec, name) : null;
      if (can(example)) return example;
      const last = isGM ? null : L.lastWebFace?.();
      if (can(last)) return last;
      return Object.keys(rec.subjects ?? {}).find((k) => !rec.subjects[k]?.extra && can(k)) ?? null;
    }
  });
  /** A Lorekeeper tour started (from a window's ?, `app` that window), any other tour ended first. */
  L.startTourNow = async (id, { app = null } = {}) => {
    const tour = game.tours?.get?.(`${L.ID}.${id}`);
    if (!tour) return null;
    tour.lkApp = app;
    try {
      const active = foundry.nue?.Tour?.activeTour;
      if (active && active !== tour) active.exit();
      await tour.start();
    } catch (err) { warn("tour", err); ui.notifications?.warn?.(t("LOREKEEPER.Tours.Stopped")); }
    return tour;
  };
  // Registered as the-lorekeeper.<id>, so they show in Foundry's own Tours list too: the GM's to the GM, the players' to players.
  Hooks.once("ready", () => {
    if (!foundry.nue?.Tour || !game.tours) return;
    const isGM = !!game.user?.isGM;
    for (const [id, def] of Object.entries(L.TOURS)) {
      try {
        if (game.tours.has(`${L.ID}.${id}`)) continue;
        const Tour = tourCls();
        game.tours.register(L.ID, id, new Tour({ namespace: L.ID, id, title: def.title, description: def.description, restricted: !!def.gm, display: !!def.gm === isGM, canBeResumed: false, steps: def.steps.map((s) => ({ ...s })) }));
      } catch (err) { warn(`tour ${id}`, err); }
    }
  });

  // The ? in every Lorekeeper window's title bar, left of the close button: Show me around (when the window has a tour) and
  // Read the guide page. A menu of buttons: arrow keys move, Escape closes it, a click elsewhere too.
  /** What the ? on `app` offers now (its tab or view counts): L.helpFor's answer. */
  L.helpOfApp = (app) => L.helpFor({ title: app?.options?.window?.title ?? "", isGM: !!game.user?.isGM, tab: app?.state?.tab ?? null, mode: app?.mode ?? null });
  const closeHelpMenus = () => {
    for (const m of globalThis.document?.querySelectorAll?.(".lk-help-menu") ?? []) m.remove();
    for (const b of globalThis.document?.querySelectorAll?.('.lk-help-button[aria-expanded="true"]') ?? []) b.setAttribute("aria-expanded", "false");
  };
  globalThis.document?.addEventListener?.("pointerdown", (ev) => { if (!ev.target?.closest?.(".lk-help-menu, .lk-help-button")) closeHelpMenus(); }, true);
  const openHelpMenu = (app, frame, btn) => {
    const help = L.helpOfApp(app);
    closeHelpMenus();
    if (!help) return;
    const menu = globalThis.document.createElement("div");
    // Floated over the page, not inside the window's frame, which clips it in a short window (0.136.0); "lorekeeper" for its colours.
    menu.className = "lorekeeper lk-help-menu lk-help-float";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", t("LOREKEEPER.HelpMenu.Button"));
    const item = (icon, label, fn) => {
      const b = globalThis.document.createElement("button");
      b.type = "button";
      b.className = "lk-help-item";
      b.setAttribute("role", "menuitem");
      b.innerHTML = `<i class="fa-solid ${icon}" aria-hidden="true"></i> ${L.escape(label)}`;
      b.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); closeHelpMenus(); Promise.resolve(fn()).catch((err) => warn("help", err)); });
      return b;
    };
    if (help.tour && game.tours?.get?.(`${L.ID}.${help.tour}`)) menu.append(item("fa-route", t("LOREKEEPER.HelpMenu.Tour"), () => L.startTourNow(help.tour, { app })));
    menu.append(item("fa-book-open", t("LOREKEEPER.HelpMenu.Page"), () => L.openGuidePageNow(help.page, { players: help.journal === "playersGuide" })));
    globalThis.document.body.append(menu);
    const br = btn.getBoundingClientRect(), vw = globalThis.innerWidth || 0, vh = globalThis.innerHeight || 0;
    const h = menu.getBoundingClientRect().height || 0;
    // Below the ?, or above it when the screen has no room below.
    menu.style.top = `${Math.round(br.bottom + 2 + h > vh ? Math.max(4, br.top - h - 2) : br.bottom + 2)}px`;
    menu.style.right = `${Math.round(Math.max(4, vw - br.right))}px`;
    btn.setAttribute("aria-expanded", "true");
    const items = [...menu.querySelectorAll('[role="menuitem"]')];
    menu.addEventListener("keydown", (ev) => {
      const at = items.indexOf(globalThis.document.activeElement);
      if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); closeHelpMenus(); btn.focus(); }
      else if (ev.key === "ArrowDown" || ev.key === "ArrowUp") { ev.preventDefault(); ev.stopPropagation(); items[(at + (ev.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus(); }
      else if (ev.key === "Home" || ev.key === "End") { ev.preventDefault(); items[ev.key === "Home" ? 0 : items.length - 1]?.focus(); }
      else if (ev.key === "Tab") closeHelpMenus();
    });
    items[0]?.focus();
  };
  /** The ? put in a Lorekeeper window's title bar, once (the frame outlives each render). */
  L.addHelpButton = (app, frame) => {
    if (!frame?.classList?.contains?.("lorekeeper") || !app?.hasFrame) return null;
    const header = frame.querySelector(":scope > .window-header");
    if (!header || header.querySelector(".lk-help-button") || !L.helpOfApp(app)) return null;
    const btn = globalThis.document.createElement("button");
    btn.type = "button";
    btn.className = "header-control icon fa-solid fa-circle-question lk-help-button";
    const label = t("LOREKEEPER.HelpMenu.Button");
    btn.dataset.tooltip = label;
    btn.setAttribute("aria-label", label);
    btn.setAttribute("aria-haspopup", "menu");
    btn.setAttribute("aria-expanded", "false");
    header.insertBefore(btn, header.querySelector(':scope > [data-action="close"]'));
    btn.addEventListener("click", (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      if (btn.getAttribute("aria-expanded") === "true") return closeHelpMenus();
      openHelpMenu(app, frame, btn);
    });
    // A double click on the ? never folds the window (Foundry folds it on a double click in the title bar).
    btn.addEventListener("dblclick", (ev) => ev.stopPropagation());
    return btn;
  };
  Hooks.on("renderApplicationV2", (app, frame) => { try { L.addHelpButton(app, frame); } catch (err) { warn("help button", err); } });
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/tools-world.js");
