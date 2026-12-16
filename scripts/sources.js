globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Where lore comes from: journal folders, single journals and journal
// compendiums the GM lists in the `sources` setting. Their text pages are
// read once into a cache on the GM's client; page hooks clear it.
(() => {
  const L = globalThis.Lorekeeper;

  // The first run finds every campaign pack's folders and journals (0.59.0: from the packs, so another module's are found too).
  const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const anyOf = (list) => (list.length ? list.map(esc).join("|") : "(?!)");
  const folderWords = () => new RegExp(anyOf((L.packs?.() ?? []).flatMap((p) => p.folders)), "i");
  const bookNames = () => new RegExp(`^(${anyOf((L.packs?.() ?? []).flatMap((p) => p.journals))})$`, "i");
  const arcs = () => (L.packs?.() ?? []).map((p) => p.arcs).filter(Boolean).map((a) => new RegExp(a));

  /**
   * First-run detection over the world's folders and journals.
   * @param {{folders: Array<{id, name, type}>, journals: Array<{id, name, folder}>}} world
   * @returns {Array<{type: "folder"|"journal"|"pack", id: string}>}
   */
  L.detectSources = ({ folders = [], journals = [] } = {}) => {
    const out = [];
    const FOLDER_WORDS = folderWords(), BOOK_NAMES = bookNames(), ARCS = arcs();
    for (const f of folders) if (f.type === "JournalEntry" && FOLDER_WORDS.test(f.name ?? "")) out.push({ type: "folder", id: f.id });
    const matchedFolder = out.length > 0;
    for (const j of journals) if (BOOK_NAMES.test(String(j.name ?? "").trim())) out.push({ type: "journal", id: j.id });
    if (!matchedFolder) for (const j of journals) if (ARCS.some((a) => a.test(j.name ?? ""))) out.push({ type: "journal", id: j.id });
    return out;
  };

  /** A journal's text pages as source pages. */
  L.pagesFromJournal = (journal, folderName = null) => {
    const pages = journal?.pages?.contents ?? journal?.pages ?? [];
    return [...pages].filter((p) => p.type === "text").map((p) => {
      // A page the GM wrote for one face from its dossier (0.60.0): read for that face before any other.
      const writtenFor = p.flags?.[L.ID]?.writtenFor ?? null;
      return { uuid: p.uuid, name: p.name, journalName: journal.name, folderName, html: p.text?.content ?? "", ...(writtenFor ? { writtenFor } : {}) };
    });
  };

  let cache = null;

  const CHAPTER_FOLDER = /^(Chapter|Arc|Act|Part|Book|Episode|Session)\b/i;
  /**
   * Every journal in a source folder, each with the folder name its pages carry: the nearest folder named
   * like a chapter between it and the source, else the source's own name (0.49.0: a chapter folder inside a
   * source used to lose its name to the source's, so Read the chapters filed its cast under the wrong one).
   */
  const journalsInFolder = (folder, label = folder?.name ?? null) => {
    const own = [...(folder?.contents ?? game.journal?.filter?.((j) => j.folder?.id === folder.id) ?? [])].map((j) => [j, label]);
    const children = (folder?.children ?? []).map((c) => c.folder ?? c);
    return [...own, ...children.flatMap((c) => journalsInFolder(c, CHAPTER_FOLDER.test(String(c?.name ?? "")) ? c.name : label))];
  };

  /** Read every source into the cache. GM only; returns the pages. */
  L.loadSourcePages = () => {
    if (loading && loading.gen === generation) return loading.promise;
    const gen = generation;
    const promise = (async () => {
    const pages = [];
    for (const src of L.setting("sources") ?? []) {
      try {
        if (src.type === "folder") {
          const folder = game.folders?.get?.(src.id);
          if (folder) for (const [j, label] of journalsInFolder(folder)) pages.push(...L.pagesFromJournal(j, label));
        } else if (src.type === "journal") {
          const j = game.journal?.get?.(src.id);
          if (j) pages.push(...L.pagesFromJournal(j, j.folder?.name ?? null));
        } else if (src.type === "pack") {
          const pack = game.packs?.get?.(src.id);
          if (pack) for (const j of await pack.getDocuments()) pages.push(...L.pagesFromJournal(j, pack.title ?? pack.metadata?.label ?? null));
        }
      } catch (err) {
        console.warn(`${L.ID} | could not read source ${src.type} ${src.id}`, err);
      }
    }
    if (gen === generation) cache = pages;
    return pages;
    })().finally(() => { if (loading?.promise === promise) loading = null; });
    loading = { gen, promise };
    return promise;
  };

  L.sourcePages = () => cache ?? [];
  /** Whether the sources are read (they are emptied for a moment after any page changes, and read again). */
  L.sourcesReady = () => cache !== null;
  // One read at a time (review): a second ask while one is reading waits for it; a page changed meanwhile starts a fresh read.
  let loading = null, generation = 0;
  L.invalidateSources = () => { cache = null; generation += 1; };

  /** A page's HTML from the cache, else from the world. */
  L.pageHtml = async (uuid) => {
    const hit = (cache ?? []).find((p) => p.uuid === uuid);
    if (hit) return hit.html;
    const page = await fromUuid(uuid);
    return page?.text?.content ?? "";
  };

  /** Set the lore sources and read them again: the Settings tab's Lore sources (0.49.0), or the console: Lorekeeper.setSources([{type:"folder", id}]) */
  // Chosen only when the GM ticked or unticked them (0.65.0 review): Write lore adding Your lore and a rehearsal clearing up are not
  // a choice, and marking them one stopped the login from finding an adventure imported later.
  L.setSources = async (sources, { chosen = true } = {}) => {
    await game.settings.set(L.ID, "sources", sources);
    if (chosen) await game.settings.set(L.ID, "sourcesChosen", true);
    L.invalidateSources();
    return L.loadSourcePages();
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/sources.js");
