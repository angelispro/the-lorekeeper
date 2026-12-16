globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The Lore (the players' journal, rendered from the record) and Lore Rulings
// (the GM's), the popup that opens a page on a player's screen, and the
// parchment class on their sheets. `pageUpdates` is the pure diff the sync
// applies; everything else touches the world.
(() => {
  const L = globalThis.Lorekeeper;

  L.FLAGS = Object.freeze({ lore: "lore", rulings: "rulings", subjectKey: "subjectKey", index: "index", faces: "faces", dramatis: "dramatis", faction: "faction", between: "between" });
  const flag = (doc, name) => foundry.utils.getProperty(doc, `flags.${L.ID}.${name}`);
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const OBSERVER = () => CONST.DOCUMENT_OWNERSHIP_LEVELS?.OBSERVER ?? 2;

  /** Whether a journal is one of ours, for the parchment class. */
  L.isLoreJournal = (journal) => !!(journal && (flag(journal, L.FLAGS.lore) || flag(journal, L.FLAGS.rulings)));

  /**
   * The pages to create, update and remove so the journal matches the record.
   * @param {object} record
   * @param {Array<{id: string, key: string, name: string, content: string}>} existing  the subject pages as they are
   * @param {(key: string, data?: object) => string} tr
   */
  /**
   * 1.53.0 (finding your way): The Lore's pages in one fixed order, the same as the contents read: the contents, Faces,
   * Between the nights, the factions, then every subject by kind (People, Beasts, Places, Lore) and by name. Subjects were
   * all made at sort 0, so they sat in the order first met, before Faces. Pure.
   */
  L.LORE_SORT = Object.freeze({ index: 0, faces: 10, between: 20, faction: 100, subject: 1000, step: 10 });
  L.loreSubjectSorts = (record) => {
    const out = new Map();
    let i = 0;
    for (const entries of Object.values(L.subjectsByKind(record ?? {}))) for (const e of entries) out.set(e.key, L.LORE_SORT.subject + L.LORE_SORT.step * i++);
    return out;
  };
  /** The subject pages whose place in the book is not their kind-and-name place: [{ _id, sort }]. Pure. */
  L.loreSortUpdates = (record, existing) => {
    const want = L.loreSubjectSorts(record);
    return existing.filter((p) => want.has(p.key) && p.sort !== want.get(p.key)).map((p) => ({ _id: p.id, sort: want.get(p.key) }));
  };

  const visible = (entry) => (typeof L.isPlayerVisible === "function" ? L.isPlayerVisible(entry) : !!entry && !entry.extra);
  L.pageUpdates = (record, existing, tr, { full = null, dates = null, contentsUuid = null, pageUuidFor = null } = {}) => {
    const out = { create: [], update: [], remove: [] };
    // One count of sessions for every page (review, 0.49.0), from the whole record when the caller has it.
    const ctx = dates ?? L.dateCtx?.(full ?? record, { t: tr }) ?? null;
    const byKey = new Map(existing.map((p) => [p.key, p]));
    const whole = full ?? record;
    // An extra, a subject prepared but not yet known or met, or a plain stat block the party learned nothing of (0.50.0) has no page.
    const inLore = (key) => (typeof L.inTheLore === "function" ? L.inTheLore(whole, key) : visible(whole?.subjects?.[key]));
    const roster = typeof L.partyRoster === "function" ? L.partyRoster(whole) : [];
    const places = typeof L.placesOf === "function" ? L.placesOf(whole, tr) : [];
    const sorts = L.loreSubjectSorts(whole);
    // 1.65.0: which pages wear New, judged over the whole Lore (one page synced alone still knows the last session).
    const fresh = typeof L.loreNewKeys === "function" ? L.loreNewKeys(whole, ctx?.clock ?? null, new Set(Object.keys(whole?.subjects ?? {}).filter(inLore))) : new Set();
    for (const [key, entry] of Object.entries(record?.subjects ?? {})) {
      if (!inLore(key)) continue;
      const content = L.renderSubjectPage(entry, tr, { record: whole, key, dates: ctx, roster, places, contentsUuid, pageUuidFor, fresh: fresh.has(key) });
      const page = byKey.get(key);
      if (!page) {
        out.create.push({ name: entry.name, type: "text", src: entry.img ?? null, text: { content, format: 1 }, sort: sorts.get(key) ?? L.LORE_SORT.subject, flags: { [L.ID]: { [L.FLAGS.subjectKey]: key } } });
        continue;
      }
      const update = { _id: page.id };
      if (page.name !== entry.name) update.name = entry.name;
      // 1.53.0: a page out of its kind-and-name place moved (pages read without a sort are left where they are).
      if (typeof page.sort === "number" && sorts.has(key) && page.sort !== sorts.get(key)) update.sort = sorts.get(key);
      if ((page.src ?? null) !== (entry.img ?? null)) update.src = entry.img ?? null;
      if (page.content !== content) update["text.content"] = content;
      if (Object.keys(update).length > 1) out.update.push(update);
    }
    for (const p of existing) if (!record?.subjects?.[p.key] || !inLore(p.key)) out.remove.push(p.id);
    return out;
  };

  // The folder was "The Lorekeeper" before 0.108.0 (the GM: just Lorekeeper); a world's old one is renamed, never doubled.
  L.OLD_FOLDER_NAMES = ["The Lorekeeper"];
  L.isOwnFolderName = (name) => name === t("LOREKEEPER.Folder") || L.OLD_FOLDER_NAMES.includes(name);
  L.ownFolder = () => game.folders?.find((f) => f.type === "JournalEntry" && f.name === t("LOREKEEPER.Folder"))
    ?? game.folders?.find((f) => f.type === "JournalEntry" && L.isOwnFolderName(f.name)) ?? null;
  L.ensureFolder = async () => {
    const name = t("LOREKEEPER.Folder");
    const had = L.ownFolder();
    if (had && had.name !== name && game.user?.isGM) { try { await had.update({ name }); } catch (err) { console.warn("Lorekeeper | could not rename the folder", err); } }
    return had ?? Folder.create({ name, type: "JournalEntry" });
  };

  L.loreJournal = () => game.journal.find((j) => flag(j, L.FLAGS.lore)) ?? null;
  L.rulingsJournal = () => game.journal.find((j) => flag(j, L.FLAGS.rulings)) ?? null;

  L.ensureLoreJournal = async () => {
    const existing = L.loreJournal();
    if (existing) return existing;
    const folder = await L.ensureFolder();
    return JournalEntry.create({
      name: t("LOREKEEPER.Journal.Lore"), folder: folder?.id ?? null,
      ownership: { default: OBSERVER() },
      flags: { [L.ID]: { [L.FLAGS.lore]: true } },
      pages: [{ name: t("LOREKEEPER.Index.Title"), type: "text", text: { content: "", format: 1 }, flags: { [L.ID]: { [L.FLAGS.index]: true } }, sort: 0 }]
    });
  };

  L.ensureRulingsJournal = async () => {
    const existing = L.rulingsJournal();
    if (existing) return existing;
    const folder = await L.ensureFolder();
    return JournalEntry.create({ name: t("LOREKEEPER.Journal.Rulings"), folder: folder?.id ?? null, ownership: { default: 0 }, flags: { [L.ID]: { [L.FLAGS.rulings]: true } } });
  };

  L.dramatisJournal = () => game.journal.find((j) => flag(j, L.FLAGS.dramatis)) ?? null;

  /** The GM's Dramatis Personae: players never read it. */
  L.ensureDramatisJournal = async () => {
    const existing = L.dramatisJournal();
    if (existing) return existing;
    const folder = await L.ensureFolder();
    return JournalEntry.create({ name: t("LOREKEEPER.Journal.Dramatis"), folder: folder?.id ?? null, ownership: { default: 0 }, flags: { [L.ID]: { [L.FLAGS.dramatis]: true } } });
  };

  const pagesOf = (journal) => journal?.pages?.contents ?? [];
  L.subjectPage = (journal, key) => pagesOf(journal).find((p) => flag(p, L.FLAGS.subjectKey) === key) ?? null;
  L.dramatisPage = (key) => L.subjectPage(L.dramatisJournal(), key);
  const indexPage = (journal) => pagesOf(journal).find((p) => flag(p, L.FLAGS.index)) ?? null;
  const subjectPages = (journal) => pagesOf(journal).filter((p) => flag(p, L.FLAGS.subjectKey))
    .map((p) => ({ id: p.id, key: flag(p, L.FLAGS.subjectKey), name: p.name, src: p.src ?? null, sort: p.sort ?? 0, content: p.text?.content ?? "" }));
  /** 1.53.0: what every page of The Lore needs to link: the contents page and each subject's page. */
  const linksOf = (journal) => ({ contentsUuid: indexPage(journal)?.uuid ?? null, pageUuidFor: (key) => L.subjectPage(journal, key)?.uuid ?? null });
  /** 1.53.0: every subject page put in its kind-and-name place, in one write. */
  const resort = async (journal, record) => {
    const moves = L.loreSortUpdates(record, subjectPages(journal));
    if (moves.length) await journal.updateEmbeddedDocuments("JournalEntryPage", moves);
  };

  const applyDiff = async (journal, diff) => {
    if (diff.remove.length) await journal.deleteEmbeddedDocuments("JournalEntryPage", diff.remove);
    if (diff.update.length) await journal.updateEmbeddedDocuments("JournalEntryPage", diff.update);
    if (diff.create.length) await journal.createEmbeddedDocuments("JournalEntryPage", diff.create);
  };

  const facesPage = (journal) => pagesOf(journal).find((p) => flag(p, L.FLAGS.faces)) ?? null;

  // Compared by a hash of what was written, kept on the page (review, 0.54.0): Foundry's storage rewrites some HTML
  // ("--fac: #..." as "--fac:#...", "&" as "&amp;"), and a page compared by its stored text was written again every time.
  const syncFlagged = async (journal, page, flagName, name, content, sort) => {
    const hash = L.contentHash(content);
    if (!page) return journal.createEmbeddedDocuments("JournalEntryPage", [{ name, type: "text", text: { content, format: 1 }, flags: { [L.ID]: { [flagName]: true, hash } }, sort }]);
    const change = {};
    if (flag(page, "hash") !== hash) Object.assign(change, { "text.content": content, [`flags.${L.ID}.hash`]: hash });
    // 1.53.0: Faces and Between the nights shared sort 1; each now has its own place.
    if (page.sort !== sort) change.sort = sort;
    if (Object.keys(change).length) await page.update(change);
    return page;
  };

  /**
   * A page for each faction the party knows (0.54.0), after the Faces page; one it no longer knows
   * (hidden again, removed) taken out. Dates from the whole record, as every other page counts them.
   */
  // One at a time, each from the latest record as the party knows it (review: two at once made a page twice).
  let factionChain = Promise.resolve();
  const syncFactionPages = (journal) => (factionChain = factionChain.then(async () => {
    const record = L.publicRecord(L.getRecord());
    const uuidFor = (key) => L.subjectPage(journal, key)?.uuid ?? null;
    const dates = L.dateCtx(L.getRecord(), { t });
    const contentsUuid = indexPage(journal)?.uuid ?? null;
    const known = typeof L.loreFactions === "function" ? L.loreFactions(record) : [];
    const pages = pagesOf(journal).filter((p) => flag(p, L.FLAGS.faction));
    // A faction no longer known, and any second page of one faction, taken out.
    const keep = new Map();
    for (const p of pages) if (known.some((f) => f.id === flag(p, L.FLAGS.faction)) && !keep.has(flag(p, L.FLAGS.faction))) keep.set(flag(p, L.FLAGS.faction), p);
    const dupes = pages.filter((p) => keep.get(flag(p, L.FLAGS.faction)) !== p).map((p) => p.id);
    if (dupes.length) await journal.deleteEmbeddedDocuments("JournalEntryPage", dupes);
    for (const [i, f] of known.entries()) {
      const content = L.renderFactionPage(record, f, t, uuidFor, dates, { contentsUuid });
      const hash = L.contentHash(content);
      const page = keep.get(f.id);
      const sort = L.LORE_SORT.faction + i;
      if (!page) await journal.createEmbeddedDocuments("JournalEntryPage", [{ name: f.name, type: "text", text: { content, format: 1 }, flags: { [L.ID]: { [L.FLAGS.faction]: f.id, hash } }, sort }]);
      else if (flag(page, "hash") !== hash || page.name !== f.name || page.sort !== sort) await page.update({ name: f.name, "text.content": content, [`flags.${L.ID}.hash`]: hash, sort });
    }
  }));
  /** The faction pages brought up to date shortly after the record changes, by the active GM, when The Lore exists. */
  let factionTimer = null;
  L.syncFactionPagesSoon = () => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return;
    clearTimeout(factionTimer);
    factionTimer = setTimeout(() => {
      const journal = L.loreJournal();
      if (journal) L.syncOverview(journal, L.publicRecord(L.getRecord())).catch((err) => console.warn(`${L.ID} | faction pages`, err));
    }, 600);
  };

  /** The index page, the Faces page and the faction pages, all rendered from the record. */
  L.syncOverview = async (journal, record) => {
    // The party's whoever calls it (review: a caller with the whole record counted a player's private tiers).
    record = L.publicRecord(record);
    const uuidFor = (key) => L.subjectPage(journal, key)?.uuid ?? null;
    try { await syncFactionPages(journal); } catch (err) { console.warn(`${L.ID} | faction pages`, err); }
    const factionUuidFor = (id) => pagesOf(journal).find((p) => flag(p, L.FLAGS.faction) === id)?.uuid ?? null;
    const contentsUuid = indexPage(journal)?.uuid ?? null;
    if (typeof L.renderFacesPage === "function") {
      await syncFlagged(journal, facesPage(journal), L.FLAGS.faces, t("LOREKEEPER.Faces.Title"), L.renderFacesPage(record, t, uuidFor, { contentsUuid }), L.LORE_SORT.faces);
    }
    try { await syncBetween(journal, record, contentsUuid); } catch (err) { console.warn(`${L.ID} | between the nights`, err); }
    // 1.53.0: the contents last, so it can link Faces and Between the nights once they exist.
    const betweenUuid = pagesOf(journal).find((p) => flag(p, L.FLAGS.between))?.uuid ?? null;
    await syncFlagged(journal, indexPage(journal), L.FLAGS.index, t("LOREKEEPER.Index.Title"),
      L.renderIndexPage(record, t, uuidFor, factionUuidFor, { selfUuid: contentsUuid, facesUuid: facesPage(journal)?.uuid ?? null, betweenUuid }), L.LORE_SORT.index);
  };
  /**
   * Between the nights (the players' "The world moved" cards, kept): one page while the setting is on and a gap was told, after
   * the Faces page; taken out when it is turned off. Players read it as they read the rest of the Lore, and cannot edit it.
   */
  const syncBetween = async (journal, record, contentsUuid = null) => {
    const pages = pagesOf(journal).filter((p) => flag(p, L.FLAGS.between));
    const content = L.setting?.("whileAwayLore") === false || typeof L.renderBetweenPage !== "function" ? null : L.renderBetweenPage(record, t, { contentsUuid });
    const extra = (content ? pages.slice(1) : pages).map((p) => p.id);
    if (extra.length) await journal.deleteEmbeddedDocuments("JournalEntryPage", extra);
    if (content) await syncFlagged(journal, pages[0] ?? null, L.FLAGS.between, t("LOREKEEPER.Between.Title"), content, L.LORE_SORT.between);
  };
  const syncIndex = L.syncOverview;

  /** One subject's page brought up to date (created if needed), then the index. Returns the page. */
  L.syncSubject = async (record, key) => {
    const journal = await L.ensureLoreJournal();
    // Sessions counted from the whole record, before the private tiers are set aside, as every other view counts them.
    const dates = L.dateCtx(record, { t });
    // The Lore is the party's: a tier one player holds privately is left out until they share it (0.46.0).
    record = L.publicRecord(record);
    const only = { version: record.version, subjects: { [key]: record.subjects[key] } };
    const mine = subjectPages(journal).filter((p) => p.key === key);
    const diff = L.pageUpdates(only, mine, t, { full: record, dates, ...linksOf(journal) });
    await applyDiff(journal, diff);
    // 1.53.0: a new page takes its place among the rest, and the faces it shares a revealed thread with link to it.
    if (diff.create.length) {
      await resort(journal, record);
      const partners = new Set((record.ties ?? []).filter((x) => x.revealed && (x.a === key || x.b === key)).map((x) => (x.a === key ? x.b : x.a)));
      const theirs = subjectPages(journal).filter((p) => partners.has(p.key));
      if (theirs.length) await applyDiff(journal, L.pageUpdates({ version: record.version, subjects: Object.fromEntries([...partners].filter((k) => record.subjects?.[k]).map((k) => [k, record.subjects[k]])) }, theirs, t, { full: record, dates, ...linksOf(journal) }));
    }
    // 1.65.0: lore learned in a new session takes New off last session's pages (and a page that should wear it gets it).
    await refreshNew(journal, record, dates, key);
    await syncIndex(journal, record);
    return L.subjectPage(journal, key);
  };

  /** 1.65.0: the subject pages whose New tag no longer says what the record says, written again (`but`: the page just synced). */
  const refreshNew = async (journal, record, dates, but = null) => {
    const keys = new Set(Object.keys(record.subjects ?? {}).filter((k) => (typeof L.inTheLore === "function" ? L.inTheLore(record, k) : true)));
    const fresh = L.loreNewKeys(record, dates?.clock ?? null, keys);
    const wrong = new Set(L.loreNewStale(subjectPages(journal), fresh));
    const stale = subjectPages(journal).filter((p) => p.key !== but && record.subjects?.[p.key] && wrong.has(p.key));
    if (!stale.length) return;
    const subjects = Object.fromEntries(stale.map((p) => [p.key, record.subjects[p.key]]));
    await applyDiff(journal, L.pageUpdates({ version: record.version, subjects }, stale, t, { full: record, dates, ...linksOf(journal) }));
  };
  L.loreNewStale = (pages, fresh) => pages.filter((p) => String(p.content ?? "").includes('class="lk-new"') !== fresh.has(p.key)).map((p) => p.key);

  /** The Lore's pages rewritten when the date style they were written in is not the one chosen (0.49.0); the active GM writes. */
  L.rewriteLoreDates = async () => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return false;
    const mode = L.dateMode();
    if (L.setting("loreDates") === mode) return false;
    // A world that never kept The Lore gets none made for this; it is written in the chosen style when it first is.
    if (!L.loreJournal()) { await game.settings.set(L.ID, "loreDates", mode); return false; }
    await L.rebuildLore();
    await game.settings.set(L.ID, "loreDates", mode);
    return true;
  };

  /** A record from before 0.49.0 given its marks of play from the meetings it holds, once; the active GM writes. */
  L.seedPlayStampsNow = async () => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return false;
    return L.serial(async () => {
      const record = L.getRecord();
      if ((record.playStamps ?? []).length) return false;
      const next = L.seedPlayStamps(record);
      if (!next.playStamps.length) return false;
      await L.saveRecord(next);
      return true;
    });
  };

  /**
   * The style The Lore's pages are written in: 1 since 0.50.0 (the whole party, the date once, no map codes, no plain
   * stat blocks), 2 since 0.51.0 (no chapter of the book, strangers' aliases without map codes).
   */
  // 3 since 1.53.0 (every page leads back to the contents, threads link, pages in kind-and-name order).
  // 4 since 1.65.0 (New on last session's names, letter headings on a long kind).
  L.LORE_STYLE = 4;
  L.loreStyleDue = (stored) => (Number(stored) || 0) < L.LORE_STYLE;

  /** The Lore rewritten once when its pages were written in an older style (0.50.0); the active GM writes. */
  L.restyleLoreNow = async () => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return false;
    if (!L.loreStyleDue(L.setting("loreStyle"))) return false;
    // A world that never kept The Lore gets none made for this; it is written in this style when it first is.
    if (!L.loreJournal()) { await game.settings.set(L.ID, "loreStyle", L.LORE_STYLE); return false; }
    await L.rebuildLore();
    await game.settings.set(L.ID, "loreStyle", L.LORE_STYLE);
    return true;
  };

  /** Faces filed again from their actors at the GM's login (0.50.0), then The Lore's index; the active GM writes. */
  L.repairKindsNow = async () => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return [];
    // Judged by the actor, as a meeting judges it: every token of it shares the face, and a mask's alias is not its name.
    // A face the book writes for, or a chapter's cast, is a person whatever its stat block says (0.51.0).
    let book = {};
    try { book = (await L.readyProfileBook?.()) ?? L.currentProfileBook?.() ?? {}; } catch (err) { console.warn(`${L.ID} | profile book`, err); }
    const index = L.actorsByFace?.();
    const kindFor = (key, e) => {
      const actor = game.actors?.get?.(String(key).slice(6));
      return actor ? L.faceKind(L.kindForActor(actor), e, { inBook: !!L.bookWritesFor?.(key, e, book, index) }) : null;
    };
    const { all: changed, aliases } = await L.serial(async () => {
      const kinds = L.repairKinds(L.getRecord(), kindFor);
      // Strangers' aliases the Lorekeeper wrote with a map code, said as players read the place (0.51.0).
      const tidy = L.tidyAliases(kinds.record, t);
      const all = [...new Set([...kinds.changed, ...tidy.changed])];
      if (all.length) await L.saveRecord(tidy.record);
      return { all, aliases: tidy.changed };
    });
    const journal = L.loreJournal();
    if (changed.length && journal) await syncIndex(journal, L.publicRecord(L.getRecord()));
    // A renamed stranger's own page is renamed at once (review), not only at a rewrite of The Lore.
    if (journal) for (const key of aliases) { try { await L.syncSubject(L.getRecord(), key); } catch (err) { console.warn(`${L.ID} | stranger's page`, err); } }
    return changed;
  };

  /** Every page from the record, stale pages gone, index rebuilt. */
  L.rebuildLore = async () => {
    // Sessions counted once, from the whole record, before the private tiers are set aside.
    const dates = L.dateCtx(L.getRecord(), { t });
    const record = L.publicRecord(L.getRecord());
    const journal = await L.ensureLoreJournal();
    const pages = subjectPages(journal), links = linksOf(journal);
    const diff = L.pageUpdates(record, pages, t, { dates, ...links });
    await applyDiff(journal, diff);
    // 1.53.0: pages made just now are linked from the rest on a second pass (their uuids did not exist on the first).
    const again = diff.create.length ? subjectPages(journal) : null;
    if (again) await applyDiff(journal, L.pageUpdates(record, again, t, { dates, ...links }));
    await resort(journal, record);
    await syncIndex(journal, record);
  };

  /** Players must be able to read The Lore, or the popup fails silently. Returns whether it had to fix it. */
  L.repairOwnership = async () => {
    const journal = L.loreJournal();
    if (!journal || (journal.ownership?.default ?? 0) >= OBSERVER()) return false;
    await journal.update({ "ownership.default": OBSERVER() });
    return true;
  };

  /** Open a page on the named players' screens, scrolled to the band. Never throws into the send path. */
  /**
   * The check before Foundry's Show to players (0.81.0): a journal or page that names a masked face or has
   * tell-tale words asks first, each one quoted; Show anyway goes on, Cancel shows nothing. The Lorekeeper's own pages (already
   * written for the players) pass. Set up once on the GM's client; the setting turns it off. 0.127.0 (review): only the journals
   * written for the players pass (The Lore, The Saga, handouts); the GM's own (Dramatis Personae, Lore Rulings, Your lore, a
   * pack, the guide) are checked, and always asked about.
   */
  L.wrapShowToPlayers = () => {
    const J = foundry.documents?.collections?.Journal;
    if (!J || J.show?.lkWrapped) return false;
    const original = J.show;
    // Whether to go on: true when nothing needs asking or the GM said Show anyway.
    const ask = async (doc) => {
      try {
        const ours = (doc?.pages ? doc : (doc?.parent ?? doc))?.flags?.[L.ID] ?? null;
        const gmOnly = !!ours && !ours.lore && !ours.saga && !ours.handouts;
        if (game.user?.isGM && L.setting("spoilerCheck") !== false && (!ours || gmOnly)) {
          const pages = doc?.pages ? doc.pages.contents : [doc];
          const html = pages.map((p) => p?.text?.content ?? "").join(" ");
          const hits = L.pageSpoilerHits(L.getRecord(), html);
          if (hits.length || gmOnly) {
            const lines = hits.map((h) => `<li>${h.kind === "masked" ? L.escape(t("LOREKEEPER.SpoilerCheck.Masked", { name: h.what, alias: h.alias })) : `<b>${L.escape(h.what)}</b>${h.count > 1 ? ` ${L.escape(t("LOREKEEPER.SpoilerCheck.Times", { n: h.count }))}` : ""}`}: <i>${L.escape(h.snippet)}</i></li>`).join("");
            return !!(await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.SpoilerCheck.Title", { name: doc?.name ?? "" }) }, rejectClose: false, position: { width: 520 },
              content: `${gmOnly ? `<p>${L.escape(t("LOREKEEPER.SpoilerCheck.GmOnly"))}</p>` : ""}${hits.length ? `<p>${L.escape(t("LOREKEEPER.SpoilerCheck.Lead"))}</p><ul class="lk-spoilercheck">${lines}</ul>` : ""}`,
              yes: { label: t("LOREKEEPER.SpoilerCheck.ShowAnyway") }, no: { label: t("LOREKEEPER.Preview.Cancel"), default: true } }));
          }
        }
      } catch (err) { console.warn(`${L.ID} | spoiler check`, err); }
      return true;
    };
    // 0.127.0 (review): Foundry's own dialog gives the players ownership before it calls show, so ask before it opens; show then does not ask again.
    let approved = null;
    if (typeof J.showDialog === "function") {
      const dialog = J.showDialog;
      J.showDialog = async function (doc) {
        approved = null;
        if (!(await ask(doc))) return;
        // Good for this one show, and only while the GM is in Foundry's dialog (final review): a dialog closed unsent lets nothing through later.
        approved = { doc, until: Date.now() + 120000 };
        return dialog.call(this, doc);
      };
    }
    const wrapped = async function (doc, options = {}) {
      const asked = !!doc && approved?.doc === doc && Date.now() <= approved.until;
      approved = null;
      if (!asked && !(await ask(doc))) return doc;
      return original.call(this, doc, options);
    };
    wrapped.lkWrapped = true;
    J.show = wrapped;
    return true;
  };
  L.showPage = (page, band, userIds) => {
    try {
      game.socket.emit(`module.${L.ID}`, { type: "show", uuid: page.uuid, anchor: band ? L.bandAnchor(band) : null, users: [...userIds] });
    } catch (err) {
      console.warn(`${L.ID} | could not open the page for the players`, err);
    }
  };

  /** Every client: show the page when this user is named. */
  L.onSocket = async (data) => {
    if (data?.type !== "show" || !Array.isArray(data.users) || !data.users.includes(game.user?.id)) return;
    try {
      const page = await fromUuid(data.uuid);
      if (!page?.parent?.sheet) return;
      page.parent.sheet.render(true, { pageId: page.id, anchor: data.anchor ?? undefined });
    } catch (err) {
      console.warn(`${L.ID} | could not open the page`, err);
    }
  };

  /** One subject's page in The Lore re-synced from the record: for a module whose section changed. GM only. */
  L.refreshSubject = async (key) => {
    if (!L.getRecord()?.subjects?.[key]) return false;
    await L.serial(async () => { await L.syncSubject(L.getRecord(), key); });
    return true;
  };

  // ---- the Lore slip: what a read just taught, small, beside the chat ----
  /** The slip's content, player-safe: the record's name and face (an alias while masked), the newest tier, the marks, the new texts. */
  // The slip is the short version (0.47.1): a tier's opening, two sentences at most; the chat card and the page keep the rest.
  const opening = (texts = []) => {
    const first = String(texts[0] ?? "").trim();
    const sentences = first.match(/[^.!?]+[.!?]+["\u201D]?/g)?.map((x) => x.trim()) ?? [first];
    const short = sentences.slice(0, 2).join(" ");
    return { texts: short ? [short] : [], more: texts.length > 1 || sentences.length > 2 };
  };
  L.slipModel = ({ name = "", img = null, bands = [], tiers = null, notes = [] } = {}, tr = t) => {
    const newest = bands.at(-1)?.band ?? null;
    return {
      name, img: img || L.SILHOUETTE,
      lead: newest ? tr(`LOREKEEPER.Slip.Lead.${newest}`) : "",
      bands: bands.map((b) => ({ band: b.band, label: tr(`LOREKEEPER.Glimpse.Band.${b.band}`), ...opening(b.texts ?? []) })),
      tiers: tiers ? L.BANDS.map((b) => ({ band: b, state: tiers[b], label: tr(`LOREKEEPER.Tier.${b}`) })) : null,
      // Another module's lines (the Grand Bazaar's), already html: drawn after the bands.
      notes: [...(notes ?? [])]
    };
  };
  L.showSlip = ({ page, name, img, bands, tiers, users, notes = [] }) => {
    try { game.socket.emit(`module.${L.ID}`, { type: "slip", uuid: page?.uuid ?? null, name, img, bands, tiers, notes, users: [...users] }); } catch (err) { console.warn(`${L.ID} | could not send the slip`, err); }
  };
  // Another module's notes are html: drawn only when a GM's client sent the slip, never a player's.
  L.onSlipSocket = (data, senderId = null) => {
    if (data?.type !== "slip" || !Array.isArray(data.users) || !data.users.includes(game.user?.id)) return;
    L.openSlip(game.users?.get?.(senderId)?.isGM ? data : { ...data, notes: [] });
  };

  let slip = null;
  /** One slip window; a newer read replaces what it shows. */
  L.openSlip = (data) => {
    const { ApplicationV2 } = foundry.applications.api;
    if (!L.LoreSlip) {
      L.LoreSlip = class LoreSlip extends ApplicationV2 {
        static DEFAULT_OPTIONS = { id: "the-lorekeeper-slip", classes: ["lorekeeper", "lorekeeper-slip"], window: { title: "LOREKEEPER.Slip.Title", icon: "fa-solid fa-scroll" }, position: { width: 400, height: "auto" },
          actions: { fullPage: LoreSlip.#onFull, dismiss: LoreSlip.#onDismiss } };
        data = null;
        async _renderHTML() {
          const m = L.slipModel(this.data ?? {});
          const marks = m.tiers ? `<div class="lk-whisper"><div class="lk-tiers">${m.tiers.map((x) => `<span class="lk-tier lk-tier-${x.band} ${x.state}"><i>${x.state === "locked" ? "◇" : "◆"}</i>${L.escape(x.label)}</span>`).join("")}</div></div>` : "";
          return `<div class="lk-slip"><header><img src="${L.escape(m.img)}" alt="" /><div><h3>${L.escape(m.name)}</h3><p>${L.escape(m.lead)}</p></div></header>${marks}${m.bands.map((b) => `<h5 class="lk-slip-${b.band}">${L.escape(b.label)}</h5>${b.texts.map((x) => `<p>${L.escape(x)}${b.more ? " \u2026" : ""}</p>`).join("")}`).join("")}${m.notes.map((n) => `<div class="lk-slip-note">${n}</div>`).join("")}<footer>${this.data?.uuid ? `<button type="button" data-action="fullPage"><i class="fa-solid fa-book-open"></i> ${L.escape(t("LOREKEEPER.Slip.Full"))}</button>` : ""}<button type="button" data-action="dismiss">${L.escape(t("LOREKEEPER.Slip.Close"))}</button></footer></div>`;
        }
        _replaceHTML(result, content) { content.innerHTML = result; }
        static async #onFull() { try { const page = await fromUuid(this.data?.uuid); if (page) L.openPage(page); } catch (err) { console.warn(`${L.ID} | slip page`, err); } this.close(); }
        static #onDismiss() { this.close(); }
      };
    }
    slip ??= new L.LoreSlip();
    slip.data = data;
    // Beside the chat: left of the sidebar, near the top.
    const sidebar = globalThis.document?.getElementById?.("sidebar")?.getBoundingClientRect?.();
    const left = Math.max(10, (sidebar?.left ?? (globalThis.innerWidth ?? 1200) - 300) - 410);
    slip.render({ force: true, position: { left, top: 70 } });
    return slip;
  };

  /** Open a page the way Foundry does: its journal's sheet, turned to that page. */
  L.openPage = (page) => {
    if (!page) return;
    if (page.parent?.sheet) page.parent.sheet.render(true, { pageId: page.id });
    else page.sheet?.render?.(true);
  };

  /** The parchment on our journals' sheets (renderJournalEntrySheet). */
  L.markSheet = (app, element) => {
    const el = typeof element?.classList?.add === "function" ? element : app?.element;
    if (L.isLoreJournal(app?.document) || L.isSagaJournal?.(app?.document)) el?.classList?.add("lk-lore");
  };

  // ---- 1.65.0 (finding your way, pick A): a gold dot before each name on the contents this reader has not opened yet ----
  // Each reader's own: the pages they have opened are kept on their user (a flag, never the page), so the dots are drawn on
  // their screen only, after the sheet renders. The first time, every page already in The Lore counts as read, so only
  // what is learned afterwards shows a dot.
  const READ = "loreRead";
  const PAGE_OF = /^JournalEntry\.([^.#]+)\.JournalEntryPage\.([^.#]+)/;
  /** The pages (by id) these links open in `journalId` that `read` does not hold. */
  L.loreUnread = (uuids, read, journalId) => {
    const out = new Set();
    for (const uuid of uuids) {
      const m = PAGE_OF.exec(String(uuid ?? ""));
      if (m && m[1] === journalId && !read?.[m[2]]) out.add(m[2]);
    }
    return out;
  };
  /** What a reader has read once `pageId` is open: their kept pages, or every page there is on their first look. */
  L.loreReadNow = (kept, pageIds, pageId = null) => {
    const base = kept && typeof kept === "object" ? { ...kept } : Object.fromEntries(pageIds.map((id) => [id, 1]));
    if (pageId) base[pageId] = 1;
    return base;
  };
  /** The page now open counted as read for this user, and the dots drawn on the sheet. Never throws into a render. */
  L.markLoreRead = (app, element) => {
    try {
      const journal = app?.document;
      if (!journal || !flag(journal, L.FLAGS.lore) || !game.user) return;
      const el = typeof element?.querySelectorAll === "function" ? element : app?.element;
      const kept = game.user.getFlag?.(L.ID, READ);
      const ids = pagesOf(journal).map((p) => p.id);
      const pageId = app.pageId && ids.includes(app.pageId) ? app.pageId : null;
      const read = L.loreReadNow(kept, ids, pageId);
      if (!kept || typeof kept !== "object") game.user.setFlag(L.ID, READ, read).catch((err) => console.warn(`${L.ID} | lore read`, err));
      else if (pageId && !kept[pageId]) game.user.setFlag(L.ID, READ, { [pageId]: 1 }).catch((err) => console.warn(`${L.ID} | lore read`, err));
      if (!el) return;
      // the letter headings (pick B) jump within the contents; Foundry's page list beside it would list each one
      // ("A People", "B People"...), so they are kept out of that list
      const letters = new Set();
      for (const p of journal.pages ?? []) for (const m of String(p.text?.content ?? "").matchAll(/class="lk-letter" id="([^"]+)"/g)) letters.add(m[1]);
      for (const li of el.querySelectorAll("li.heading[data-anchor]")) if (letters.has(li.dataset.anchor)) li.hidden = true;
      for (const dot of el.querySelectorAll(".lk-unread")) dot.remove();
      const links = [...el.querySelectorAll("ul.lk-index-list a.content-link[data-uuid]")];
      const unread = L.loreUnread(links.map((a) => a.dataset.uuid), read, journal.id);
      for (const a of links) {
        const m = PAGE_OF.exec(a.dataset.uuid ?? "");
        if (!m || !unread.has(m[2])) continue;
        const dot = globalThis.document.createElement("span");
        dot.className = "lk-unread";
        dot.dataset.tooltip = t("LOREKEEPER.Index.Unread");
        dot.setAttribute("aria-label", t("LOREKEEPER.Index.Unread"));
        a.before(dot);
      }
    } catch (err) { console.warn(`${L.ID} | unread dots`, err); }
  };

  /** The Web button at the top of The Lore's sheet: for the GM always, for a player while the setting allows. */
  L.injectWebButton = (app, element) => {
    const el = typeof element?.querySelector === "function" ? element : app?.element;
    if (!el || !flag(app?.document, L.FLAGS.lore)) return;
    const host = el.querySelector(".journal-sidebar, .journal-header") ?? el;
    // Ink is every user's; it rides outside the web gate.
    if (!el.querySelector(".lk-ink-open")) {
      const ink = globalThis.document.createElement("button");
      ink.type = "button"; ink.className = "lk-ink-open";
      ink.innerHTML = `<i class="fa-solid fa-palette"></i> ${L.escape(game.i18n.localize("LOREKEEPER.Colours.Open"))}`;
      ink.addEventListener("click", (ev) => { ev.preventDefault(); L.openInk(); });
      host.prepend(ink);
    }
    if (!el.querySelector(".lk-board-open")) {
      const board = globalThis.document.createElement("button");
      board.type = "button"; board.className = "lk-board-open";
      // 0.130.0 (findability): the Questions board, never mixed up with the Pinboard.
      board.innerHTML = `<i class="fa-solid fa-thumbtack"></i> ${L.escape(game.i18n.localize("LOREKEEPER.Board.QuestionsTitle"))}`;
      board.addEventListener("click", (ev) => { ev.preventDefault(); L.openBoard?.(); });
      host.prepend(board);
    }
    if (!el.querySelector(".lk-gallery-open")) {
      const faces = globalThis.document.createElement("button");
      faces.type = "button"; faces.className = "lk-gallery-open";
      faces.innerHTML = `<i class="fa-solid fa-people-group"></i> ${L.escape(game.i18n.localize("LOREKEEPER.Gallery.Title"))}`;
      faces.addEventListener("click", (ev) => { ev.preventDefault(); L.openGallery?.(); });
      host.prepend(faces);
    }
    if (!game.user?.isGM && !L.setting("playersWeb")) return;
    if (el.querySelector(".lk-web-open")) return;
    const button = globalThis.document.createElement("button");
    button.type = "button";
    button.className = "lk-web-open";
    button.innerHTML = `<i class="fa-solid fa-circle-nodes"></i> ${L.escape(game.i18n.localize("LOREKEEPER.Web.Open"))}`;
    button.addEventListener("click", (ev) => { ev.preventDefault(); L.openWeb(); });
    host.prepend(button);
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/journal.js");
