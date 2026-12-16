globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// What a scene holds and refers to. Pure: the world side hands in the
// scene's tokens, its entry's text, the pinned pages' text, its chapter and
// the hour's chat; this decides the rows the Scene tab shows.
(() => {
  const L = globalThis.Lorekeeper;
  const HOUR_MS = 60 * 60 * 1000;
  const MIN = 4;
  const SOURCES = ["entry", "pinned", "chapter", "spoken"];
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  /** A face's names: its shown name, its real name under a mask, and any aliases the record keeps. */
  L.faceNames = (entry) => [...new Set([entry?.name, entry?.mask?.realName, ...(entry?.names ?? [])].map((n) => String(n ?? "").trim()).filter(Boolean))];

  /** Whether any of the names stands as whole words in the text (tags stripped), four characters at least. */
  L.nameInText = (names, text) => {
    const hay = L.normName(L.stripTags(text));
    if (!hay) return false;
    return (names ?? []).some((n) => {
      const needle = L.normName(n);
      return needle.length >= MIN && new RegExp(`(^|[^a-z0-9])${escapeRe(needle)}(?=$|[^a-z0-9])`, "i").test(hay);
    });
  };

  /**
   * 1.15.0 (usability C5): ask to move the pinned chapter when the scene the party is on names another; once a scene.
   * Null when nothing is pinned (the chapter follows the scene by itself), the scene names none, they agree, or it was asked.
   */
  L.chapterMoveAsk = ({ pin = "", sceneChapter = "", sceneId = null, asked = new Set() } = {}) => {
    const from = String(pin ?? ""), to = String(sceneChapter ?? "");
    if (!from || !to || L.normName(from) === L.normName(to) || (sceneId && asked.has?.(sceneId))) return null;
    return { from, to };
  };
  /**
   * 1.16.0 (usability E3): Lorekeeper's token HUD buttons as one book. `found` holds each button's class key (lk-hud-dossier ->
   * "dossier"); the items come back in a steady order with a letter each, the favourite first and starred. An unknown key goes last.
   */
  L.HUD_BOOK = Object.freeze([
    { key: "dossier", letter: "D" }, { key: "sizeup", letter: "S" }, { key: "play", letter: "P" }, { key: "say", letter: "L" },
    { key: "lore", letter: "R" }, { key: "face", letter: "M" }, { key: "preview", letter: "V" }, { key: "mood", letter: "O" }, { key: "persona", letter: "N" },
    { key: "rename", letter: "E" }
  ]);
  L.hudBookKey = (className = "") => { const m = String(className).match(/\blk-hud(?:-([a-z]+))?\b/); return m ? (m[1] ?? "face") : null; };
  L.hudBookItems = (found = [], { favourite = "dossier" } = {}) => {
    const order = L.HUD_BOOK.map((x) => x.key);
    const items = found.filter((f) => f?.key).map((f) => ({ ...f, letter: L.HUD_BOOK.find((x) => x.key === f.key)?.letter ?? "" }))
      .sort((a, b) => (order.indexOf(a.key) + 1 || 99) - (order.indexOf(b.key) + 1 || 99));
    const fav = items.find((x) => x.key === favourite) ?? items[0] ?? null;
    return { items: items.map((x) => ({ ...x, fav: x === fav })), fav };
  };

  /** The empty choice of a chapter picker: it follows the scene, and says which chapter that is now. */
  L.chapterFollowLabel = (sceneChapter = "", { t = (k) => k } = {}) => (sceneChapter
    ? t("LOREKEEPER.ChapterFollow.FollowingNamed", { chapter: sceneChapter }) : t("LOREKEEPER.ChapterFollow.Following"));

  /**
   * The scene's chapter: its entry page's, else a chapter whose name its folder carries, else none. 1.19.2 (found live: a scene's
   * chapter was "USDM #018 - Journal Entries", the folder its journal sat in): only a name that reads as a chapter (Chapter 7,
   * Act 1, Arc E, Ch. 4, Prologue, "02 - Death House") is one; a plain folder or journal name is not.
   */
  L.sceneChapter = ({ entryPages = [], folderName = "", chapters = [], roots = [] } = {}) => {
    const chapterLike = (c) => (typeof L.readsAsChapter === "function" ? L.readsAsChapter(c) : true);
    for (const page of entryPages) {
      const c = L.chapterOf(page, { roots });
      if (c && chapterLike(c)) return c;
    }
    const folder = L.normName(folderName);
    if (folder) {
      const hit = [...chapters].filter(chapterLike).sort((a, b) => b.length - a.length).find((c) => new RegExp(`(^|[^a-z0-9])${escapeRe(L.normName(c))}(?=$|[^a-z0-9])`).test(folder));
      if (hit) return hit;
    }
    return "";
  };

  /**
   * The faces a scene refers to without showing: named in its entry, on a
   * pinned page, in its chapter's cast, or in the hour's chat. One row per
   * face under its first source; extras never.
   */
  L.sceneReferences = ({ record, entryText = "", pinnedTexts = [], chapter = "", messages = [], now = Date.now() } = {}) => {
    const faces = Object.entries(record?.subjects ?? {}).filter(([, e]) => !e.extra && ["People", "Beasts"].includes(e.kind ?? "People"));
    const found = new Map();
    const add = (key, source) => { if (!found.has(key)) found.set(key, source); };
    for (const [key, e] of faces) if (L.nameInText(L.faceNames(e), entryText)) add(key, "entry");
    for (const text of pinnedTexts) for (const [key, e] of faces) if (L.nameInText(L.faceNames(e), text)) add(key, "pinned");
    if (chapter) for (const [key, e] of faces) if (String(e.chapter ?? "") === chapter) add(key, "chapter");
    for (const m of messages) {
      if (!(Number(m?.at) > now - HOUR_MS && Number(m.at) <= now)) continue;
      if (m.speakerKey && record?.subjects?.[m.speakerKey] && !record.subjects[m.speakerKey].extra) add(m.speakerKey, "spoken");
      for (const [key, e] of faces) if (L.nameInText(L.faceNames(e), m.content ?? "")) add(key, "spoken");
    }
    return [...found.entries()].map(([key, source]) => ({ key, source })).sort((a, b) => SOURCES.indexOf(a.source) - SOURCES.indexOf(b.source));
  };

  const metLineOf = (e) => ((e?.met?.count ?? 0) > 0 ? { count: e.met.count, lastScene: e.met.last?.scene ?? e.met.first?.scene ?? "" } : null);

  /**
   * The Scene tab's rows: one per NPC token's actor (numbered tokens fold),
   * nearest the party first, then the referenced faces that stand on no
   * token. A masked face shows its alias and silhouette from the record.
   */
  L.sceneRows = ({ record, tokens = [], partyTokens = [], gridSize = 100, references = [] } = {}) => {
    const subjects = record?.subjects ?? {};
    const dist = (tk) => {
      if (!partyTokens.length || !Number.isFinite(tk?.x) || !Number.isFinite(tk?.y)) return null;
      const d = Math.min(...partyTokens.map((p) => Math.hypot(tk.x - p.x, tk.y - p.y)));
      return Math.round(d / (gridSize || 100) * 10) / 10;
    };
    const shape = (key, subject, { onMap, distance, hidden, source }) => {
      const e = subjects[key] ?? null;
      return { key, name: e?.name || subject?.name || "", img: e?.img || subject?.img || L.SILHOUETTE, chapter: e?.chapter ?? "", metLine: metLineOf(e), onMap, distance, hidden, source, masked: !!e?.mask?.masked };
    };
    const byKey = new Map();
    for (const tk of tokens) {
      const s = L.subjectFromToken(tk);
      if (!s?.key || !L.isNpcActor(tk.actor)) continue;
      const d = dist(tk);
      const have = byKey.get(s.key);
      if (!have) byKey.set(s.key, shape(s.key, s, { onMap: true, distance: d, hidden: !!tk.hidden, source: null }));
      else {
        if (d !== null && (have.distance === null || d < have.distance)) have.distance = d;
        if (!tk.hidden) have.hidden = false;
      }
    }
    const onMap = [...byKey.values()].sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity) || a.name.localeCompare(b.name));
    const referred = [];
    for (const ref of references) {
      if (byKey.has(ref.key) || !subjects[ref.key] || subjects[ref.key].extra) continue;
      byKey.set(ref.key, true);
      referred.push(shape(ref.key, null, { onMap: false, distance: null, hidden: false, source: ref.source }));
    }
    return [...onMap, ...referred];
  };

  /** 0.130.0 (findability): the token a scene row stands for, for its mood: an NPC token of that face, a seen one first. */
  L.sceneTokenOf = (tokens = [], key) => {
    const mine = tokens.filter((tk) => L.isNpcActor(tk.actor) && L.subjectFromToken(tk)?.key === key);
    return mine.find((tk) => !tk.hidden) ?? mine[0] ?? null;
  };

  // ---- 0.133.0 (lore on the map): pins on the scene for the places and people the party knows; grey ones for the GM alone ----
  /** A place's spot on a scene, put by the GM: record.mapPins[sceneId][key] = { x, y }. Only a face the record holds. */
  L.setMapPin = (record, sceneId, key, { x, y } = {}) => {
    if (!sceneId || !record?.subjects?.[key] || !Number.isFinite(Number(x)) || !Number.isFinite(Number(y))) return record;
    const at = { x: Math.round(Number(x)), y: Math.round(Number(y)) };
    const was = record.mapPins?.[sceneId]?.[key];
    if (was && was.x === at.x && was.y === at.y) return record;
    const next = structuredClone(record);
    next.mapPins = { ...(next.mapPins ?? {}), [sceneId]: { ...(next.mapPins?.[sceneId] ?? {}), [key]: at } };
    return next;
  };
  /** A pin the GM put taken away; a scene left with none is dropped, and the list with no scene. */
  L.removeMapPin = (record, sceneId, key) => {
    if (!record?.mapPins?.[sceneId]?.[key]) return record;
    const next = structuredClone(record);
    delete next.mapPins[sceneId][key];
    if (!Object.keys(next.mapPins[sceneId]).length) delete next.mapPins[sceneId];
    if (!Object.keys(next.mapPins).length) delete next.mapPins;
    return next;
  };
  /** Whether a map Note's page is this place's: its source page, the page written for it, or a page of one of its names. */
  const noteIsFace = (note, key, e) => {
    if (!note) return false;
    if (note.writtenFor && note.writtenFor === key) return true;
    if (note.pageUuid && e.sourceUuid && note.pageUuid === e.sourceUuid) return true;
    const names = new Set(L.faceNames(e).map((n) => L.normName(n)));
    const page = L.normName(typeof L.displayName === "function" ? L.displayName(note.pageName ?? "") : note.pageName);
    return !!page && names.has(page);
  };
  /** 0.135.0: the shown clocks of a face's factions for its pin card: a player's only for a membership they know, as L.clockView gives them. */
  const pinClocks = (record, key, e, { isGM, viewerId, t, playersSee }) => {
    if (typeof L.clockViews !== "function") return [];
    const out = [];
    for (const id of e?.factions ?? []) {
      const f = (record?.factions ?? []).find((x) => x.id === id);
      if (!f || (!isGM && !L.factionSeenOn(record, f, key, viewerId))) continue;
      for (const v of L.clockViews(record, id, { isGM, viewerId, playersSee, t })) if (v.shown) out.push({ ...v, faction: f.name });
    }
    return out.slice(0, 3);
  };
  /**
   * The pins on one scene (0.133.0, the look: small pins for what the party knows, grey GM-only pins for the rest, a card
   * on hover). `scene`: { id, tokens: [{ key, x, y, hidden }] (each NPC token's face key and centre), notes: [{ x, y, pageUuid,
   * pageName, writtenFor }] (the scene's map Notes and their linked pages) }. A person or beast stands where its token does (a
   * seen one first; a player never gets a hidden token's), else where the GM pinned it; a place where the GM pinned it, else at a
   * map Note whose page is its own. `known`: the party knows them (the GM's view), or this player may see them; a player gets only
   * known pins, under the shown name, with what the party knows (held bands, theirs privately, masked names masked). Never an extra
   * or a plain stat block.
   * 0.135.0 (faction clocks): `clocks`, the shown clocks of the factions this face is in (at most three), each a clock view
   * (L.clockView) with its faction's name; a player gets one only for a membership they know, and only as L.clockView gives it
   * (the setting `playersSee` on, the clock shown, the faction known).
   * @returns {Array<{key, x, y, name, img, kind, known, masked, lines: string[], learnedWhen: string, from: "token"|"pin"|"note", clocks: object[]}>}
   */
  L.mapPinsModel = (record, scene, { isGM = false, viewerId = null, t = (k) => k, dateMode = null, playersSee = true } = {}) => {
    const subjects = record?.subjects ?? {};
    const sceneId = scene?.id ?? null;
    const pins = sceneId ? record?.mapPins?.[sceneId] ?? {} : {};
    const tokens = (scene?.tokens ?? []).filter((tk) => tk?.key && Number.isFinite(Number(tk.x)) && Number.isFinite(Number(tk.y)));
    const dates = typeof L.dateCtx === "function" ? L.dateCtx(record, { t, mode: dateMode }) : null;
    const mask = (s) => (isGM ? String(s ?? "") : L.maskLabel(record, s));
    const out = [];
    for (const [key, e] of Object.entries(subjects)) {
      if (!e || e.extra || (typeof L.plainFace === "function" && L.plainFace(record, key))) continue;
      const known = isGM ? L.isPlayerVisible(e) : L.mayView(e, viewerId);
      if (!isGM && !known) continue;
      const kind = e.kind ?? "People";
      const mine = tokens.filter((tk) => tk.key === key && (isGM || !tk.hidden));
      const token = mine.find((tk) => !tk.hidden) ?? mine[0] ?? null;
      const pinned = pins[key] && Number.isFinite(Number(pins[key].x)) ? pins[key] : null;
      const note = (scene?.notes ?? []).find((n) => Number.isFinite(Number(n?.x)) && noteIsFace(n, key, e)) ?? null;
      const person = kind === "People" || kind === "Beasts";
      const spot = person ? (token ? ["token", token] : pinned ? ["pin", pinned] : null) : (pinned ? ["pin", pinned] : note ? ["note", note] : null);
      if (!spot) continue;
      const held = L.heldBands(record, key, { viewerId: isGM ? null : viewerId }).filter((b) => isGM ? !e.bands[b].privateTo : true);
      const lines = held.flatMap((b) => e.bands[b].text ?? []).map(mask).filter((l) => String(l).trim()).slice(0, 4);
      const stamps = [e.met?.first, ...held.map((b) => e.bands[b])].filter((s) => s?.at || s?.gameDate)
        .sort((a, b) => (Date.parse(a.at ?? "") || 0) - (Date.parse(b.at ?? "") || 0));
      const learnedWhen = known && stamps.length && typeof L.dateWords === "function" ? L.dateWords(stamps[0], dates) : "";
      out.push({ key, x: Math.round(Number(spot[1].x)), y: Math.round(Number(spot[1].y)), name: isGM ? (e.mask?.realName || e.name) : e.name,
        img: (isGM ? (e.mask?.realImg || e.img) : e.img) || null, kind, known: !!known, masked: !!e.mask?.masked && !e.mask?.revealed, lines, learnedWhen, from: spot[0],
        clocks: pinClocks(record, key, e, { isGM, viewerId, t, playersSee }) });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  };
  /** 0.132.0 (lore on the map, look A): the pin nearest a canvas point within `radius`, of those drawn and seen; or null. Pure. */
  L.mapPinAt = (pins, { x, y } = {}, radius = 16) => {
    let best = null, bestD = Infinity;
    for (const p of pins ?? []) {
      if (!p || p.visible === false || !Number.isFinite(Number(p.x)) || !Number.isFinite(Number(p.y))) continue;
      const d = Math.hypot(Number(p.x) - Number(x), Number(p.y) - Number(y));
      if (d <= radius && d < bestD) { best = p; bestD = d; }
    }
    return best;
  };
  /** 0.132.0: what the GM may pin on a scene, places first, then people and beasts, each by the name the GM knows; never an extra or a plain stat block (no pin would show). `pinned` marks those already pinned there. Pure. */
  L.mapPinChoices = (record, sceneId = null) => {
    const order = ["Places", "People", "Beasts", "Lore"];
    const pins = sceneId ? record?.mapPins?.[sceneId] ?? {} : {};
    return Object.entries(record?.subjects ?? {}).filter(([key, e]) => e && !e.extra && e.name && !(typeof L.plainFace === "function" && L.plainFace(record, key)))
      .map(([key, e]) => ({ key, name: e.mask?.realName || e.name, kind: e.kind ?? "People", pinned: !!pins[key] }))
      .sort((a, b) => ((order.indexOf(a.kind) + 9) % 9) - ((order.indexOf(b.kind) + 9) % 9) || a.name.localeCompare(b.name));
  };

  /** What a row has ready: a source page, a ruling, a complete Dramatis Personae. */
  L.rowMarks = ({ subject, pages = [], hasRuling = false, dramatisHtml = null } = {}) => ({
    book: L.matchPages(subject, pages).length > 0,
    gavel: !!hasRuling,
    scroll: L.profileComplete(dramatisHtml)
  });
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/scene.js");
