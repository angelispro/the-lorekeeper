globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The Web's model and engine. `webModel` is the one function that decides
// what a viewer may see: the canvas code never reads the record itself.
// `webLayout` is the force layout ported from the Silver Screen star map,
// deterministic for a seed so a test can pin it.
(() => {
  const L = globalThis.Lorekeeper;
  /**
   * @param {object} record
   * @param {{isGM: boolean}} opts
   * @returns {{nodes: Array<{key, name, img, chapter, masked}>, threads: Array<{a, b, kind, label, dashed}>}}
   */
  L.webModel = (record, { isGM = false, viewerId = null, plain = null, factions = false } = {}) => {
    const subjects = record?.subjects ?? {};
    // A plain stat block met before personas named such tokens ("Raider") is nobody on the web or the board (0.48.0).
    const isPlain = plain ?? ((key) => L.plainFace(record, key));
    // Players see on the map only the faces the party has met (and their own backstory people); lore alone puts no one there.
    const sees = (e) => isGM || (!e.extra && (((e.met?.count ?? 0) > 0) || (!!viewerId && e.backstory?.userId === viewerId)));
    // Players never see a chapter: its name can say where a face belongs before the party learns it. Their web has no constellations.
    const shown = Object.entries(subjects).filter(([k, e]) => !e.extra && ["People", "Beasts"].includes(e.kind ?? "People") && sees(e) && !isPlain(k, e, record)).map(([k, e]) => [k, isGM ? e : { ...e, chapter: "" }]);
    const nodes = shown.map(([key, e]) => {
      const masked = !!e.mask?.masked && !e.mask?.revealed;
      // Where the party first met them, safe for a player: a scene's name without the GM's map code, never a chapter (a Story so far meeting carries one).
      const first = e.met?.first ?? null;
      // The face's own place, as the Pinboard's columns have it ("Chapter 3: Drifthall"), else where they were first met, a
      // Story so far meeting's chapter too (0.80.0, the GM: the players' list said "Before the Lorekeeper kept count").
      // Foundry's starting scene is no place (0.102.0); By chapter found it standing as a column (0.104.0).
      const place = String(e.place ?? "").trim() || (first && !L.isStockScene?.({ scene: first.scene, sceneId: first.sceneId }) ? L.placeName(first.scene) : "");
      // Whether it is a beast, and its first faction's colour for a ring coloured by faction (0.103.0, the View drawer); a player's
      // the first faction they know it wears (0.104.0), never one still hidden from them.
      const fac = (e.factions ?? []).map((id) => (record?.factions ?? []).find((f) => f.id === id)).find((f) => f && (isGM || L.factionSeenOn?.(record, f, key, viewerId))) ?? null;
      return { key, name: isGM ? (e.mask?.realName || e.name) : e.name, img: isGM ? (e.mask?.realImg || e.img || null) : (e.img || null), chapter: e.chapter ?? "", masked: !!e.mask?.masked, standing: L.standingOf(e),
        beast: (e.kind ?? "People") === "Beasts", factionColour: fac?.colour ?? null, faction: fac?.id ?? null, factionName: fac?.name ?? "",
        unknown: masked, place, firstAt: first?.at ?? null, lastAt: e.met?.last?.at ?? null, count: e.met?.count ?? 0, fromPast: !(e.met?.count > 0) && !!e.backstory };
    });
    // A chapter's area only where its name reads as one, or where it holds three faces or more (0.62.0): a page at the top of a
    // lore folder took its journal's name for a chapter, so a book's title or "Order of Major Events" stood as one.
    const counts = new Map();
    for (const n of nodes) if (n.chapter) counts.set(n.chapter, (counts.get(n.chapter) ?? 0) + 1);
    for (const n of nodes) if (n.chapter && !L.webChapterShown(n.chapter, counts.get(n.chapter))) n.chapter = "";
    const keys = new Set(nodes.map((n) => n.key));
    // On the players' side a masked face's real name never travels, even inside another face's label.
    const hide = (text) => (isGM ? String(text ?? "") : L.maskLabel(record, text));
    const threads = [];
    // Met together only (0.62.0): every face of a chapter threaded to every other said nothing and hid the ties; a chapter is an area now.
    // A pair whose met-together thread the GM cut stays without it (0.67.0); each has an id, for its ×.
    const metHidden = new Set(record?.metHidden ?? []);
    for (const d of L.derivedTies({ subjects: Object.fromEntries(shown) })) if (d.kind !== "chapter" && !metHidden.has(L.tieKey(d.a, d.b))) threads.push({ ...d, label: "", dashed: false, id: `met:${L.tieKey(d.a, d.b)}` });
    for (const tie of record?.ties ?? []) {
      if (!keys.has(tie.a) || !keys.has(tie.b)) continue;
      if (!isGM && !tie.revealed) continue;
      // Its kind with it (0.52.0), drawn in that kind's colour.
      // Which way it runs, any kind (0.62.0), and whether the players know it.
      threads.push({ a: tie.a, b: tie.b, kind: "bond", bond: tie.bond ?? "", label: hide(tie.label), dashed: !tie.revealed, known: !!tie.revealed,
        from: tie.from === tie.a || tie.from === tie.b ? tie.from : null, id: L.tieKey(tie.a, tie.b) });
    }
    // Heard, not sure (1.7.0, 3B): open rumours between faces this viewer sees.
    threads.push(...L.heardThreads(record, keys).map((h) => ({ ...h, label: hide(h.label) })));
    // The open questions, threaded to the faces this viewer may see.
    const q = L.questionNodes?.(record, { isGM, visibleKeys: keys }) ?? { nodes: [], threads: [] };
    nodes.push(...q.nodes);
    threads.push(...q.threads);
    // Factions as banners threaded to their members (0.52.0), only when asked for: the GM wants them hidden or hideable.
    if (factions) {
      const f = L.factionNodes(record, { isGM, visibleKeys: keys, viewerId });
      nodes.push(...f.nodes); threads.push(...f.threads);
      // Feuds between banners (0.54.0): a thick thread in the kind's colour.
      threads.push(...L.feudThreads(record, { isGM, banners: new Set(f.nodes.map((n) => n.key)), viewerId }));
    }
    return { nodes, threads };
  };

  // ---- The View drawer (0.103.0) ----
  /** How the Web is drawn, and what each part may be. */
  L.WEB_LOOK = Object.freeze({
    arrange: Object.freeze(["free", "rings", "factions", "chapters"]), faces: Object.freeze(["portraits", "initials", "dots"]), names: Object.freeze(["fit", "hover", "never"]),
    words: Object.freeze(["near", "all", "picked", "never"]), ties: Object.freeze(["kind", "one"]), rings: Object.freeze(["standing", "faction", "none"])
  });
  L.WEB_SHOW = Object.freeze(["people", "beasts", "masked", "unmet"]);
  /** A view as saved, every part checked: what is missing is as the Web was, with portraits for every face. */
  L.webLookOf = (saved = {}) => {
    const out = {};
    for (const [part, allowed] of Object.entries(L.WEB_LOOK)) out[part] = allowed.includes(saved?.[part]) ? saved[part] : allowed[0];
    out.show = Object.fromEntries(L.WEB_SHOW.map((k) => [k, saved?.show?.[k] !== false]));
    return out;
  };
  /** One change to a view. */
  L.webLookEdit = (look = {}, part, value) => {
    const l = L.webLookOf(look);
    if (L.WEB_LOOK[part]?.includes(value)) return { ...l, [part]: value };
    if (L.WEB_SHOW.includes(part)) return { ...l, show: { ...l.show, [part]: !!value } };
    return l;
  };
  /**
   * The model with only what the view shows: people, beasts, masked faces, faces never met; a thread goes with either end.
   * Banners, questions and groups of strangers stay while anything they hold does.
   */
  L.webFilter = (model, look = {}) => {
    const l = L.webLookOf(look);
    const keep = (n) => n.kind || ((n.beast ? l.show.beasts : l.show.people) && (l.show.masked || !n.masked) && (l.show.unmet || (n.count ?? 0) > 0 || n.fromPast));
    const nodes = (model?.nodes ?? []).filter(keep), keys = new Set(nodes.map((n) => n.key));
    return { ...model, nodes, threads: (model?.threads ?? []).filter((th) => keys.has(th.a) && keys.has(th.b)) };
  };
  /** Which ring a face stands on, arranged by standing (3B): 0 friends, 1 wary or neutral, 2 hostile. */
  L.webRingOf = (n) => { const s = Number(n?.standing) || 0; return n?.masked && !s ? 1 : s > 0 ? 0 : s < 0 ? 2 : 1; };
  /**
   * Where each node stands when the view arranges the Web (3B rings, or factions): a Map of key to {x, y}, and for rings the
   * three circles to draw; null for the free layout. Faces on a ring are spread evenly, kept beside their faction or chapter.
   */
  L.webArrange = (model, arrange = "free", { width = 900, height = 560, names = null, blank = "" } = {}) => {
    if (!["rings", "factions", "chapters"].includes(arrange)) return null;
    const cx = width / 2, cy = height / 2, R = Math.max(120, Math.min(width, height) / 2 - 40);
    const faces = (model?.nodes ?? []).filter((n) => !n.kind), others = (model?.nodes ?? []).filter((n) => n.kind);
    const group = (n) => n.faction ?? `~${n.chapter ?? ""}`;
    const order = (list) => [...list].sort((a, b) => group(a).localeCompare(group(b)) || a.name.localeCompare(b.name));
    const at = new Map();
    // Spread round a circle; `gap` leaves an opening at the top, where a ring's name is written.
    const round = (list, r, x = cx, y = cy, turn = 0, gap = 0) => list.forEach((n, i) => { const span = Math.PI * 2 - gap * 2, a = -Math.PI / 2 + gap + turn + (list.length === 1 && gap ? span / 2 : (i / Math.max(1, list.length - (gap ? 1 : 0))) * span); at.set(n.key, { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r }); });
    let guide = null;
    if (arrange === "rings") {
      const radii = [R * 0.3, R * 0.62, R * 0.94];
      for (const ring of [0, 1, 2]) round(order(faces.filter((n) => L.webRingOf(n) === ring)), radii[ring], cx, cy, 0, Math.min(0.9, 34 / radii[ring]));
      guide = { x: cx, y: cy, radii };
    } else if (arrange === "chapters") {
      // A column for each chapter in story order (0.104.0); a player's by where the party met them, as
      // their web never carries a chapter. A tall column wraps into a second beside it.
      const cols = L.webColumns(faces), STEP = 64, top = 56, rows = Math.max(1, Math.floor((height - top - 20) / STEP));
      const lanes = cols.map((c) => Math.max(1, Math.ceil(c.faces.length / rows)));
      const laneW = Math.min(150, Math.max(70, (width - 40) / Math.max(1, lanes.reduce((a, b) => a + b, 0))));
      let x = 20;
      const boxes = [];
      cols.forEach((c, i) => {
        const w = laneW * lanes[i];
        c.faces.forEach((n, j) => at.set(n.key, { x: x + laneW * (Math.floor(j / rows) + 0.5), y: top + STEP * (j % rows) + STEP / 2 }));
        boxes.push({ x: x + 4, y: top - 34, w: w - 8, h: Math.min(rows, c.faces.length) * STEP + 40, text: c.name || blank });
        x += w;
      });
      guide = { columns: boxes, labels: boxes.map((b) => ({ x: b.x + b.w / 2, y: b.y + 18, text: b.text, w: b.w - 12 })) };
    } else {
      // Each faction a cluster round the outside, packed ring within ring so no face sits on another; those with none in the middle.
      const STEP = 40;
      const pack = (list, x, y) => { let i = 0, ring = 0; while (i < list.length) { const r = ring * STEP, cap = ring ? Math.floor((2 * Math.PI * r) / STEP) : 1; round(list.slice(i, i + cap), r, x, y, ring * 0.4); i += cap; ring += 1; } return Math.max(STEP, ring * STEP); };
      const groups = new Map();
      for (const n of order(faces)) (groups.get(n.faction ?? "") ?? groups.set(n.faction ?? "", []).get(n.faction ?? "")).push(n);
      const named = [...groups.keys()].filter(Boolean);
      const middle = groups.has("") ? pack(groups.get(""), cx, cy) : 0;
      const labels = [];
      named.forEach((id, i) => { const a = -Math.PI / 2 + (i / Math.max(1, named.length)) * Math.PI * 2, list = groups.get(id);
        const own = Math.ceil(Math.sqrt(list.length)) * STEP * 0.6, d = middle + own + STEP;
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d, r = pack(list, x, y);
        labels.push({ x, y: y - r - 6, text: names?.[id] ?? "" }); });
      guide = { labels };
    }
    // A banner beside its members, a question or a group of strangers round the outside.
    const rest = others.filter((n) => !at.has(n.key));
    round(rest, R * 1.08, cx, cy, Math.PI);
    for (const n of others.filter((x) => x.kind === "faction")) {
      const members = faces.filter((f) => f.faction === n.key.replace(/^Faction\./, "")).map((f) => at.get(f.key)).filter(Boolean);
      if (members.length) at.set(n.key, { x: members.reduce((s, p) => s + p.x, 0) / members.length, y: members.reduce((s, p) => s + p.y, 0) / members.length - 26 });
    }
    return { at, guide };
  };

  /**
   * The Web's columns by chapter (0.104.0, 5A): each face under its chapter, else where it was met; chapters in story order, then
   * places in the order the party reached them, then those with neither. Names as the viewer may read them.
   */
  L.webColumns = (faces = []) => {
    const groups = new Map();
    for (const n of faces) { const k = n.chapter || n.place || ""; (groups.get(k) ?? groups.set(k, []).get(k)).push(n); }
    const first = (list) => list.reduce((m, n) => (n.firstAt && (!m || n.firstAt < m) ? n.firstAt : m), null);
    const isCh = (k) => !!k && (L.readsAsChapter ? L.readsAsChapter(k) : false);
    const sortCh = L.chapterSort ?? ((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const cols = [...groups.entries()].map(([name, list]) => ({ name, faces: list.sort((a, b) => String(a.firstAt ?? "~").localeCompare(String(b.firstAt ?? "~")) || a.name.localeCompare(b.name)), first: first(list) }));
    return cols.sort((a, b) => (!a.name) - (!b.name) || (isCh(b.name) - isCh(a.name)) || (isCh(a.name) && isCh(b.name) ? sortCh(a.name, b.name) : String(a.first ?? "~").localeCompare(String(b.first ?? "~")) || a.name.localeCompare(b.name)));
  };

  // The drawer's words, each a literal key (never built from a value).
  const LOOK_WORDS = {
    arrange: { free: "LOREKEEPER.WebLook.ArrangeOf.free", rings: "LOREKEEPER.WebLook.ArrangeOf.rings", factions: "LOREKEEPER.WebLook.ArrangeOf.factions", chapters: "LOREKEEPER.WebLook.ArrangeOf.chapters" },
    faces: { portraits: "LOREKEEPER.WebLook.FacesOf.portraits", initials: "LOREKEEPER.WebLook.FacesOf.initials", dots: "LOREKEEPER.WebLook.FacesOf.dots" },
    names: { fit: "LOREKEEPER.WebLook.NamesOf.fit", hover: "LOREKEEPER.WebLook.NamesOf.hover", never: "LOREKEEPER.WebLook.NamesOf.never" },
    words: { near: "LOREKEEPER.WebLook.WordsOf.near", all: "LOREKEEPER.WebLook.WordsOf.all", picked: "LOREKEEPER.WebLook.WordsOf.picked", never: "LOREKEEPER.WebLook.WordsOf.never" },
    ties: { kind: "LOREKEEPER.WebLook.TiesOf.kind", one: "LOREKEEPER.WebLook.TiesOf.one" },
    rings: { standing: "LOREKEEPER.WebLook.RingsOf.standing", faction: "LOREKEEPER.WebLook.RingsOf.faction", none: "LOREKEEPER.WebLook.RingsOf.none" }
  };
  const PART_WORDS = { arrange: "LOREKEEPER.WebLook.Arrange", faces: "LOREKEEPER.WebLook.Faces", names: "LOREKEEPER.WebLook.Names", words: "LOREKEEPER.WebLook.Words", ties: "LOREKEEPER.WebLook.Ties", rings: "LOREKEEPER.WebLook.Rings" };
  const SHOW_WORDS = { people: "LOREKEEPER.WebLook.ShowOf.people", beasts: "LOREKEEPER.WebLook.ShowOf.beasts", masked: "LOREKEEPER.WebLook.ShowOf.masked", unmet: "LOREKEEPER.WebLook.ShowOf.unmet" };
  /**
   * The View drawer (4B): how the faces stand, how they are drawn, which names and words, the colours, what shows. The GM's has
   * saved views and Players see this; a player's has Back to the table's view once they have changed their own.
   */
  L.webLookHtml = (look = {}, { isGM = false, saved = [], own = false, players = null, t = (k) => k } = {}) => {
    const esc = L.escape, l = L.webLookOf(look);
    // A player's factions are the ones they know (0.104.0): by faction and faction rings for everyone.
    const parts = Object.keys(L.WEB_LOOK);
    const row = (part) => `<div class="lk-wl-row"><span>${esc(t(PART_WORDS[part]))}</span><span class="lk-pills">${L.WEB_LOOK[part]
      .map((v) => `<button type="button" class="lk-pill${l[part] === v ? " on" : ""}" data-lk-wl="${part}" data-value="${v}" aria-pressed="${l[part] === v}">${esc(t(LOOK_WORDS[part][v]))}</button>`).join("")}</span></div>`;
    const show = `<div class="lk-wl-row"><span>${esc(t("LOREKEEPER.WebLook.Show"))}</span><span class="lk-wl-show">${L.WEB_SHOW.filter((k) => isGM || k !== "unmet")
      .map((k) => `<label><input type="checkbox" data-lk-wl-show="${k}"${l.show[k] ? " checked" : ""} /> ${esc(t(SHOW_WORDS[k]))}</label>`).join("")}</span></div>`;
    const views = isGM ? `<h4>${esc(t("LOREKEEPER.WebLook.Saved"))}</h4><div class="lk-wl-saved">${(saved ?? []).map((v) => `<span class="lk-wl-chip${players === v.id ? " lk-wl-players" : ""}"><button type="button" data-lk-wl-use="${esc(v.id)}">${esc(v.name)}</button>`
      + `<button type="button" class="lk-wl-x" data-lk-wl-drop="${esc(v.id)}" aria-label="${esc(t("LOREKEEPER.WebLook.Drop", { name: v.name }))}">&times;</button></span>`).join("") || `<span class="lk-muted">${esc(t("LOREKEEPER.WebLook.NoneSaved"))}</span>`}</div>`
      + `<div class="lk-wl-acts"><button type="button" data-lk-wl-save><i class="fa-solid fa-bookmark"></i> ${esc(t("LOREKEEPER.WebLook.Save"))}</button><button type="button" data-lk-wl-players><i class="fa-solid fa-users"></i> ${esc(t("LOREKEEPER.WebLook.Players"))}</button></div>`
      : own ? `<div class="lk-wl-acts"><button type="button" data-lk-wl-table><i class="fa-solid fa-rotate-left"></i> ${esc(t("LOREKEEPER.WebLook.Table"))}</button></div>` : "";
    return `<div class="lk-wl"><h3>${esc(t("LOREKEEPER.WebLook.Title"))}</h3>${parts.map(row).join("")}${show}${views}</div>`;
  };
  /** A saved view's id from its name, unique among the others. */
  L.webLookId = (name, taken = []) => { const base = L.normName(name).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "view"; let id = base, n = 2; while (taken.includes(id)) id = `${base}-${n++}`; return id; };

  /** Whether a chapter gets its area on the Web: a name that reads as a chapter, or three faces or more. */
  L.webChapterShown = (name, count = 0) => (L.readsAsChapter ? L.readsAsChapter(name) : (L.CHAPTERED ?? /^(Chapter|Arc|Act|Part|Book|Episode|Session)\b/i).test(String(name ?? ""))) || count >= 3;

  /**
   * One face's ties as the ledger beside the Web lists them (0.62.0), from the web this viewer may see:
   * the GM's every tie, a player's the known ones with masked names hidden. `way`: "both", "out" (from this face) or "in";
   * `addable`: the faces the GM could tie this one to. Null when the viewer's web does not hold the face. `model`: the
   * Web's own, already built for this viewer (0.63.0: each focus built a second one).
   */
  L.webLedger = (record, key, { isGM = false, viewerId = null, model: built = null } = {}) => {
    const model = built ?? L.webModel(record, { isGM, viewerId });
    const faces = model.nodes.filter((n) => !n.kind);
    const node = faces.find((n) => n.key === key);
    if (!node) return null;
    const nameOf = (k) => faces.find((n) => n.key === k)?.name ?? k;
    const rows = model.threads.filter((x) => x.kind === "bond" && (x.a === key || x.b === key)).map((x) => {
      const other = x.a === key ? x.b : x.a;
      // 1.7.0 (6A): what the tie said before the Web shifted, struck under its words.
      const tie = (record?.ties ?? []).find((y) => L.tieKey(y.a, y.b) === x.id);
      const was = tie?.was?.length ? (isGM ? tie.was.at(-1).label : L.maskLabel(record, tie.was.at(-1).label)) : "";
      return { id: x.id, other, otherName: nameOf(other), bond: x.bond || "", label: x.label ?? "", way: !x.from ? "both" : x.from === key ? "out" : "in", known: !!x.known,
        canReveal: isGM && !x.known && L.canRevealTie(record, x.a, x.b), was };
    }).sort((p, q) => p.otherName.localeCompare(q.otherName));
    // Heard, not sure (1.7.0, 3B): the rumours about this face.
    const heard = model.threads.filter((x) => x.kind === "heard" && (x.a === key || x.b === key)).map((x) => ({ id: x.id, otherName: nameOf(x.a === key ? x.b : x.a), label: x.label, where: x.where }));
    const tied = new Set(rows.map((x) => x.other));
    // What tells two faces of one name apart in "Tie to…" (0.99.0): their chapter, the alias a masked one goes by, met or not.
    const addable = isGM ? faces.filter((n) => n.key !== key && !tied.has(n.key)).map((n) => { const e = record?.subjects?.[n.key];
      return { key: n.key, name: n.name, chapter: e?.chapter ?? n.chapter ?? "", alias: e?.mask?.masked ? (e.mask.alias ?? "") : "", met: Number(e?.met?.count ?? 0) }; }).sort((p, q) => p.name.localeCompare(q.name)) : [];
    return { key, name: node.name, rows, addable, heard };
  };

  /** The kinds to choose from, the one a tie has selected, "No kind yet" first. */
  const kindOptions = (bond, t) => [["", t("LOREKEEPER.WebEdit.NoKind")], ...(L.BOND_KINDS ?? []).map((k) => [k, t(`LOREKEEPER.Bond.${k}`)])]
    .map(([v, label]) => `<option value="${v}"${v === (bond || "") ? " selected" : ""}>${L.escape(label)}</option>`).join("");

  /**
   * One tie's editor, the GM's (0.63.0: shared by the ledger beside the Web and the Faces panel's pencil, so a tie is changed
   * one way wherever it is): its words, its kind, which way it runs from `name`'s side, whether the players know it.
   */
  L.tieEditorHtml = (row, { name = "", t = (k) => k } = {}) => {
    const e = L.escape;
    const way = [["both", t("LOREKEEPER.WebEdit.Both")], ["out", `${name} \u2192 ${row.otherName}`], ["in", `${row.otherName} \u2192 ${name}`]]
      .map(([v, label]) => `<option value="${v}"${v === row.way ? " selected" : ""}>${e(label)}</option>`).join("");
    const known = `<label class="lk-check lk-wl-known"><input type="checkbox" data-lkw="known"${row.known ? " checked" : ""}${!row.known && !row.canReveal ? " disabled" : ""} /> ${e(t("LOREKEEPER.WebEdit.Known"))}</label>`
      + (!row.known && !row.canReveal ? ` <small class="lk-muted">${e(t("LOREKEEPER.Ties.UnmetShort"))}</small>` : "");
    return `<input type="text" class="lk-wl-words" data-lkw="words" value="${e(row.label ?? "")}" maxlength="600" placeholder="${e(t("LOREKEEPER.WebEdit.WordsHint"))}" aria-label="${e(t("LOREKEEPER.WebEdit.Words"))}" />`
      + `<div class="lk-wl-pick"><select data-lkw="bond" aria-label="${e(t("LOREKEEPER.WebEdit.Kind"))}">${kindOptions(row.bond, t)}</select><select data-lkw="way" aria-label="${e(t("LOREKEEPER.WebEdit.Way"))}">${way}</select></div>`
      + `<div class="lk-wl-foot">${known}</div>`;
  };

  /**
   * The Faces panel's ties (0.63.0): each tie one line, its colour, the other
   * face, its words, its arrow and whether the players know it, with a pencil that opens the line into the tie's editor
   * (`open`: the other face's key); the Relationships section's suggestions below with Confirm; + Add a tie, which becomes a
   * row to pick the face (`adding`: the faces that may be tied, or null).
   */
  L.faceTiesHtml = ({ name = "", rows = [], suggested = [], open = null, adding = null, pick = null, suggestPick = null } = {}, { t = (k) => k } = {}) => {
    const e = L.escape;
    const sw = (bond) => `<span class="lk-ft-sw bond-${e(bond || "none")}"${bond ? ` title="${e(t(`LOREKEEPER.Bond.${bond}`))}"` : ""}></span>`;
    const kept = rows.map((row) => {
      const isOpen = row.other === open;
      const arrow = row.way === "out" ? ["\u2192", `${name} \u2192 ${row.otherName}`] : row.way === "in" ? ["\u2190", `${row.otherName} \u2192 ${name}`] : null;
      const badge = row.known ? `<span class="lk-badge on">${e(t("LOREKEEPER.Ties.Known"))}</span>`
        : `<span class="lk-badge"${row.canReveal ? "" : ` title="${e(t("LOREKEEPER.Ties.Unmet"))}"`}>${e(t("LOREKEEPER.Ties.Hidden"))}</span>`;
      const editLabel = e(t("LOREKEEPER.Ties.Edit", { name: row.otherName }));
      const line = `<div class="lk-ft-line">${sw(row.bond)}<b>${e(row.otherName)}</b><span class="lk-ft-say">${e(row.label ?? "")}</span>`
        + (arrow ? `<span class="lk-ft-way" title="${e(arrow[1])}">${arrow[0]}</span>` : "") + badge
        + `<button type="button" class="lk-link-button lk-ft-pencil" data-lkw="pencil" aria-expanded="${isOpen}" title="${editLabel}" aria-label="${editLabel}"><i class="fa-solid fa-pen"></i></button></div>`;
      const editor = isOpen ? `<div class="lk-ft-edit">${L.tieEditorHtml(row, { name, t })}<div class="lk-ft-foot"><button type="button" class="lk-ft-remove" data-lkw="remove">${e(t("LOREKEEPER.WebEdit.Remove"))}</button>`
        + `<button type="button" class="lk-ft-done" data-lkw="done">${e(t("LOREKEEPER.WebEdit.Done"))}</button></div></div>` : "";
      return `<li class="lk-ft-row${isOpen ? " open" : ""}" data-other="${e(row.other)}">${line}${editor}</li>`;
    }).join("");
    const dismiss = e(t("LOREKEEPER.Ties.DismissHint"));
    // A suggestion's kind picked on its line before Confirm (0.64.0): the guess first, an oath's two ways kept.
    const sugg = suggested.map((s) => {
      const chosen = suggestPick?.[s.otherKey] ?? (s.options ?? []).find((o) => o.selected)?.value ?? s.bond ?? "";
      const picker = (s.options ?? []).length ? `<select class="lk-ft-kind" data-lkw="suggestKind" aria-label="${e(t("LOREKEEPER.WebEdit.Kind"))}">${s.options.map((o) => `<option value="${e(o.value)}"${o.value === chosen ? " selected" : ""}>${e(o.label)}</option>`).join("")}</select>` : "";
      return `<li class="lk-ft-sugg" data-other="${e(s.otherKey)}"><div class="lk-ft-line">${sw(String(chosen).split(":")[0])}<b>${e(s.otherName)}</b><span class="lk-ft-say">${e(s.label ?? "")}</span>${picker}`
      + `<button type="button" class="lk-link-button" data-action="confirmTie" data-key="${e(s.otherKey)}">${e(t("LOREKEEPER.Ties.Confirm"))}</button>`
      + `<button type="button" class="lk-link-button" data-action="dismissTie" data-key="${e(s.otherKey)}" title="${dismiss}" aria-label="${dismiss}"><i class="fa-solid fa-xmark"></i></button></div></li>`;
    }).join("");
    const none = rows.length || suggested.length ? "" : `<p class="lk-muted">${e(t("LOREKEEPER.Ties.NoneWeb"))}</p>`;
    const add = Array.isArray(adding)
      ? `<div class="lk-ft-add"><select data-lkw="addOther" aria-label="${e(t("LOREKEEPER.WebLedger.AddTo"))}">${adding.map((f) => `<option value="${e(f.key)}"${f.key === pick?.other ? " selected" : ""}>${e(f.name)}</option>`).join("")}</select>`
        + `<select data-lkw="addBond" aria-label="${e(t("LOREKEEPER.WebEdit.Kind"))}">${kindOptions(pick?.bond ?? "", t)}</select><button type="button" data-lkw="add"${adding.length ? "" : " disabled"}>${e(t("LOREKEEPER.WebLedger.Add"))}</button>`
        + `<button type="button" class="lk-link-button" data-lkw="addCancel">${e(t("LOREKEEPER.Ties.AddCancel"))}</button></div>`
      : `<div class="lk-ft-add"><button type="button" class="lk-link-button" data-lkw="addOpen"><i class="fa-solid fa-plus"></i> ${e(t("LOREKEEPER.Ties.AddOne"))}</button></div>`;
    return `${none}${rows.length ? `<ul class="lk-ft">${kept}</ul>` : ""}${suggested.length ? `<p class="lk-muted lk-ft-subhead">${e(t("LOREKEEPER.Ties.Suggested"))}</p><ul class="lk-ft">${sugg}</ul>` : ""}${add}`;
  };

  /**
   * The ledger beside the Web (0.62.0): the picked face's ties a row each. The GM changes each in place
   * (kind, words, which way, known, remove) and adds one by name; a player reads the ties they were told.
   */
  L.webLedgerHtml = (ledger, { isGM = false, t = (k) => k, lit = null } = {}) => {
    const e = L.escape;
    if (!ledger) return `<p class="lk-muted lk-wl-empty">${e(t("LOREKEEPER.WebLedger.Pick"))}</p>`;
    // A close in its head (found live: in a narrow window the ledger lies over the Web): back to the whole web.
    const head = `<div class="lk-wl-head"><h3 class="lk-wl-name">${e(ledger.name)}</h3><button type="button" class="lk-wl-close" data-lkw="unfocus" aria-label="${e(t("LOREKEEPER.WebLedger.Close"))}" title="${e(t("LOREKEEPER.WebLedger.Close"))}">&times;</button></div>`;
    const arrow = (row) => (row.way === "out" ? `${ledger.name} \u2192 ${row.otherName}` : row.way === "in" ? `${row.otherName} \u2192 ${ledger.name}` : "");
    const rows = ledger.rows.map((row) => {
      const top = `<div class="lk-wl-top"><span class="lk-wl-sw bond-${e(row.bond || "none")}"></span>`
        + (isGM ? `<button type="button" class="lk-link-button lk-wl-who" data-lkw="focus" data-key="${e(row.other)}">${e(row.otherName)}</button>`
          + `<button type="button" class="lk-wl-x" data-lkw="remove" title="${e(t("LOREKEEPER.WebLedger.Remove", { name: row.otherName }))}" aria-label="${e(t("LOREKEEPER.WebLedger.Remove", { name: row.otherName }))}">&times;</button>`
          : `<button type="button" class="lk-link-button lk-wl-who" data-lkw="focus" data-key="${e(row.other)}">${e(row.otherName)}</button>${row.bond ? ` <span class="lk-wl-kind">${e(t(`LOREKEEPER.Bond.${row.bond}`))}</span>` : ""}`) + `</div>`;
      const was = row.was && row.was !== row.label ? `<p class="lk-wl-was"><span class="lk-muted">${e(t("LOREKEEPER.WebShift.Was"))}</span> <s>${e(row.was)}</s></p>` : "";
      if (!isGM) return `<div class="lk-wl-row${row.id === lit ? " lit" : ""}" data-other="${e(row.other)}" data-tie="${e(row.id ?? "")}">${top}${row.label ? `<p class="lk-wl-said">${e(row.label)}</p>` : ""}${was}${row.way !== "both" ? `<p class="lk-wl-way">${e(arrow(row))}</p>` : ""}</div>`;
      // The GM's row is a line now (0.99.0): its words (else its kind), whether the players know it, and
      // Edit, which opens the tie's one editor, the card.
      const said = String(row.label ?? "").trim() || (row.bond ? t(`LOREKEEPER.Bond.${row.bond}`) : t("LOREKEEPER.WebLedger.NoWords"));
      return `<div class="lk-wl-row${row.id === lit ? " lit" : ""}" data-other="${e(row.other)}" data-tie="${e(row.id ?? "")}">${top}`
        + `<p class="lk-wl-said${String(row.label ?? "").trim() ? "" : " lk-muted"}">${e(said)}</p>${was}`
        + `<div class="lk-wl-foot"><span class="lk-wl-known${row.known ? " on" : ""}">${e(t(row.known ? "LOREKEEPER.WebLedger.Known" : "LOREKEEPER.WebLedger.NotTold"))}</span>`
        + `<button type="button" class="lk-link-button lk-wl-edit" data-lkw="card">${e(t("LOREKEEPER.WebLedger.Edit"))}</button></div></div>`;
    }).join("");
    const none = ledger.rows.length ? "" : `<p class="lk-muted">${e(isGM ? t("LOREKEEPER.WebLedger.None") : t("LOREKEEPER.WebLedger.PlayerNone", { name: ledger.name }))}</p>`;
    // "Tie to…" by name (0.99.0): typed, the faces that match, each told apart by its chapter, its alias
    // and whether it was met; picked, the tie is made and its card opens.
    const add = isGM && ledger.addable.length ? `<div class="lk-wl-add"><input type="text" class="lk-wl-find" data-lkw="addFind" autocomplete="off" placeholder="${e(t("LOREKEEPER.WebLedger.TieTo", { name: ledger.name }))}" aria-label="${e(t("LOREKEEPER.WebLedger.AddTo"))}" />`
      + `<ul class="lk-wl-found" hidden></ul></div>` : "";
    const heard = (ledger.heard ?? []).length ? `<h4 class="lk-wl-heard-head">${e(t("LOREKEEPER.Heard.Index"))}</h4><div class="lk-wl-rows">${ledger.heard.map((h) => `<div class="lk-wl-row lk-wl-heard" data-tie="${e(h.id)}"><div class="lk-wl-top"><span class="lk-heard-q" aria-hidden="true">?</span><button type="button" class="lk-link-button lk-wl-who" data-action="heardOpen" data-id="${e(h.id)}">${e(h.otherName)}</button></div><p class="lk-wl-said">“${e(h.label)}”</p>${h.where ? `<p class="lk-wl-way">${e(t("LOREKEEPER.Heard.Where", { where: h.where }))}</p>` : ""}</div>`).join("")}</div>` : "";
    return `${head}${none}<div class="lk-wl-rows">${rows}</div>${heard}${add}`;
  };

  /** The faces "Tie to…" offers for what was typed (0.99.0): names that hold it, those that start with it first; at most eight. */
  L.tieToMatches = (addable = [], query = "", { t = (k) => k } = {}) => {
    const q = L.normName(query);
    if (!q) return [];
    const hits = addable.filter((f) => L.normName(f.name).includes(q) || L.normName(f.alias).includes(q));
    hits.sort((p, r) => Number(!L.normName(p.name).startsWith(q)) - Number(!L.normName(r.name).startsWith(q)) || p.name.localeCompare(r.name));
    return hits.slice(0, 8).map((f) => ({ key: f.key, name: f.name, sub: [f.chapter, f.alias ? t("LOREKEEPER.WebLedger.MaskedAs", { alias: f.alias }) : "", f.met ? t("LOREKEEPER.WebLedger.MetN", { n: f.met }) : t("LOREKEEPER.WebLedger.NotMet")].filter(Boolean).join(" \u00b7 ") }));
  };
  L.tieToHtml = (matches = [], { t = (k) => k } = {}) => (matches.length ? matches.map((m, i) => `<li><button type="button" data-lkw="pickFace" data-key="${L.escape(m.key)}"${i === 0 ? ' class="first"' : ""}><b>${L.escape(m.name)}</b><small>${L.escape(m.sub)}</small></button></li>`).join("")
    : `<li class="lk-muted">${L.escape(t("LOREKEEPER.WebLedger.NoMatch"))}</li>`);

  /**
   * The card on a tie (0.62.0): its two faces, the six kinds as chips, its words, which way it runs, whether
   * the players know it, Remove and Done. `canReveal`: the party has met both, so the players can be told.
   */
  L.webTieCardHtml = (tie, { aName = "", bName = "", t = (k) => k, canReveal = false } = {}) => {
    const e = L.escape;
    const chips = (L.BOND_KINDS ?? []).map((k) => `<button type="button" class="lk-wc-chip bond-${k}" data-lkw="chip" data-bond="${k}" aria-pressed="${tie.bond === k}"><i></i>${e(t(`LOREKEEPER.Bond.${k}`))}</button>`).join("");
    const way = tie.from === tie.a ? "a" : tie.from === tie.b ? "b" : "both";
    const wayBtn = (v, label) => `<button type="button" data-lkw="wayBtn" data-way="${v}" aria-pressed="${way === v}">${e(label)}</button>`;
    return `<div class="lk-wc-head"><b>${e(aName)}</b> <span>${e(t("LOREKEEPER.WebEdit.And"))}</span> <b>${e(bName)}</b><button type="button" class="lk-wc-x" data-lkw="close" aria-label="${e(t("LOREKEEPER.WebEdit.Close"))}">&times;</button></div>`
      + `<div class="lk-wc-chips">${chips}</div>`
      + `<label class="lk-wc-words">${e(t("LOREKEEPER.WebEdit.Words"))}<input type="text" data-lkw="words" value="${e(tie.label ?? "")}" maxlength="600" placeholder="${e(t("LOREKEEPER.WebEdit.WordsHint"))}" /></label>`
      + `<div class="lk-wc-ways">${wayBtn("both", t("LOREKEEPER.WebEdit.Both"))}${wayBtn("a", `${aName} \u2192 ${bName}`)}${wayBtn("b", `${bName} \u2192 ${aName}`)}</div>`
      + `<label class="lk-check lk-wc-known"><input type="checkbox" data-lkw="known"${tie.revealed ? " checked" : ""}${!tie.revealed && !canReveal ? " disabled" : ""} /> ${e(t("LOREKEEPER.WebEdit.Known"))}</label>`
      + (!tie.revealed && !canReveal ? `<p class="lk-muted lk-wc-unmet">${e(t("LOREKEEPER.Ties.Unmet"))}</p>` : "")
      + `<div class="lk-wc-foot"><button type="button" class="lk-wc-rm" data-lkw="remove">${e(t("LOREKEEPER.WebEdit.Remove"))}</button><button type="button" class="lk-wc-done" data-lkw="close">${e(t("LOREKEEPER.WebEdit.Done"))}</button></div>`;
  };

  /** A name that is a kind of creature or a job, never someone's: "Raider", "Young White Dragon", "Guard". */
  L.genericName = (name) => {
    const words = L.normName(name ?? "").split(/\s+/).filter(Boolean);
    return words.length > 0 && (!!L.isSpeciesName?.(name) || words.every((w) => !!L.GENERIC_WORD?.test(w)));
  };

  /**
   * A face that is only a stat block (0.48.0): named for a kind of creature or a job ("Raider", a Young White
   * Dragon met before personas named such tokens), and the GM has done nothing with it: no quote, alias, note,
   * tie, faction, fate, place, mask or theory, no player's suspicion, not prepared from the chapters. Such a
   * face stays in the record and the Faces tab, off the web and the board. Read from the record alone, so
   * every screen agrees (review: the profile book loads only on the GM's, and called Strahd plain on players').
   */
  L.plainFace = (record, key) => {
    const e = record?.subjects?.[key];
    if (!e || !String(key).startsWith("Actor.") || e.fromPersona || e.cast) return false;
    if (String(e.quote ?? "").trim() || (e.quotes ?? []).length || (e.aliases ?? []).length || String(e.gmNote ?? "").trim()) return false;
    if ((e.factions ?? []).length || e.fate || e.place || e.mask?.masked || (e.theories ?? []).length) return false;
    if ((record?.ties ?? []).some((tie) => tie.a === key || tie.b === key)) return false;
    if ((record?.suspicions ?? []).some((s) => s.a === key || s.b === key)) return false;
    return L.genericName(e.mask?.realName || e.name);
  };

  /**
   * A face with a page in The Lore (0.50.0): one the players may see, unless it is a plain stat block ("Raider" had a
   * page saying only that they met one). Judged only by what players can see (review: a page appearing because the GM
   * wrote a note would tell them so): a tier learned, the party seeing it fight, a quote heard, a revealed tie, a mask,
   * a What befell line no meeting wrote, or a section another module writes on the page (the Grand Bazaar's recipes).
   */
  L.inTheLore = (record, key) => {
    const e = record?.subjects?.[key];
    if (!(typeof L.isPlayerVisible === "function" ? L.isPlayerVisible(e) : !!e && !e.extra)) return false;
    if (!String(key).startsWith("Actor.") || e.mask?.masked || !L.genericName(e.name)) return true;
    if (L.BANDS.some((b) => e.bands?.[b] && !e.bands[b].privateTo) || (e.seen?.lines ?? []).length > 0) return true;
    if (String(e.quote ?? "").trim() && (e.met?.count ?? 0) > 0) return true;
    if ((record?.ties ?? []).some((x) => x.revealed && (x.a === key || x.b === key))) return true;
    const metAt = new Set([...(e.met?.meetings ?? []), e.met?.first, e.met?.last].filter(Boolean).map((m) => m.at));
    if ((e.befell ?? []).some((b) => !metAt.has(b.at) && !(typeof L.isMeetingLine === "function" && L.isMeetingLine(b)))) return true;
    if (typeof Hooks !== "undefined") {
      const sections = [];
      Hooks.callAll("lorekeeper.subjectSections", { key, entry: e, sections });
      if (sections.some((x) => x?.title && x?.html)) return true;
    }
    return false;
  };

  /** "C12b - Blue Water Inn" is the Blue Water Inn: a scene's map code is the GM's. */
  L.placeName = (scene) => String(scene ?? "")
    // Joined codes, "R2+R3 Siege at Rockpike" (0.47.0), then a single one, "C12b - Blue Water Inn".
    .replace(/^\s*(?:[A-Z]{0,3}\d+[a-z]?\s*[+&,/]\s*)+[A-Z]{0,3}\d+[a-z]?\s*[-.:]?\s+/, "")
    .replace(/^\s*[A-Z]{0,3}\d+[a-z]?\s*[-.:]\s*/, "")
    // A code with no mark after it, "D14 Volv Helmskep" (0.66.1, found on the board): a letter and number, then a word.
    .replace(/^\s*[A-Z]{1,3}\d+[a-z]?\s+(?=[A-Z\u00C0-\u00DE])/, "").trim();

  /**
   * Each faction as a banner on the web, threaded to its members (0.52.0): every faction for the GM, a hidden one
   * dashed; for a player only shown factions with two or more members they know (L.factionGroups).
   */
  L.factionNodes = (record, { isGM = false, visibleKeys = new Set(), viewerId = null } = {}) => {
    const nodes = [], threads = [];
    for (const g of (typeof L.factionGroups === "function" ? L.factionGroups(record, { isGM, visibleKeys, viewerId }) : [])) {
      const key = `Faction.${g.id}`;
      const members = g.members.filter((k) => visibleKeys.has(k));
      if (!members.length) continue;
      // Dashed only for the GM, as hidden from players; a player's learned faction is plain (review, 0.54.0).
      nodes.push({ key, name: g.name, img: null, chapter: "", masked: false, standing: 0, kind: "faction", colour: g.colour, hidden: isGM && !g.shown });
      for (const m of members) threads.push({ a: key, b: m, kind: "faction", colour: g.colour, label: "", dashed: isGM && !g.shown });
    }
    return { nodes, threads };
  };

  /** Each feud between two banners on this web (0.54.0): every one for the GM, a hidden one dashed; a player's once shown. */
  L.feudThreads = (record, { isGM = false, banners = new Set(), viewerId = null } = {}) => (record?.feuds ?? [])
    .filter((f) => (isGM || L.feudSeen(f, viewerId)) && banners.has(`Faction.${f.a}`) && banners.has(`Faction.${f.b}`))
    .map((f) => ({ a: `Faction.${f.a}`, b: `Faction.${f.b}`, kind: "feud", bond: f.bond, colour: null, label: "", dashed: !f.shown, id: f.id }));

  /** The players' side list: people grouped by where the party first met them, in the order they were met. */
  /** How much of a thread is drawn as the Web opens: 0 to 1 of the way, the threads starting in turn over the first part of the time. */
  L.threadReveal = (progress, index, total) => {
    if (progress >= 1) return 1;
    const start = total > 1 ? (index / (total - 1)) * 0.55 : 0;
    return Math.max(0, Math.min(1, (progress - start) / 0.45));
  };

  // Ink moments : a tie newly known spreads in as wet ink and a knot seal lands on it.
  /**
   * What this client has not yet seen, and what it has seen after: `seen` is the ids it drew before (null: it never drew any, so
   * everything there now is taken as seen and nothing plays), `ids` those there now. Pure; never replays an id it has seen.
   */
  L.inkSeenTake = (seen, ids, { cap = 3000 } = {}) => {
    const now = [...new Set((ids ?? []).filter(Boolean).map(String))];
    if (!Array.isArray(seen)) return { fresh: [], seen: now.slice(-cap) };
    const had = new Set(seen.map(String));
    const fresh = now.filter((id) => !had.has(id));
    return { fresh, seen: fresh.length ? [...had, ...fresh].slice(-cap) : seen.map(String) };
  };
  /** The ties a viewer knows on this web: bond threads the players are told (a GM's dashed, untold ones are not yet a reveal). */
  L.tieInkIds = (model) => (model?.threads ?? []).filter((th) => th.kind === "bond" && th.id && th.known !== false && !th.dashed).map((th) => th.id);
  /** A CSS cubic-bezier as a function of time 0..1, so the canvas eases as the stylesheet does. */
  L.inkBezier = (x1, y1, x2, y2) => {
    const at = (a, b, s) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
    return (x) => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let lo = 0, hi = 1, s = x;
      for (let i = 0; i < 24; i += 1) { s = (lo + hi) / 2; if (at(x1, x2, s) < x) lo = s; else hi = s; }
      return at(y1, y2, s);
    };
  };
  const unroll = L.inkBezier(0.25, 0.8, 0.3, 1), sealEase = L.inkBezier(0.3, 0.05, 0.3, 1);
  /** The ink thread's timeline in ms: drawn along over 1.1 s (unroll), wet and thick, settling; the knot lands at 1 s (seal), holds, fades. */
  L.TIE_INK = Object.freeze({ draw: 1100, settle: 1500, seal: 1000, sealFor: 450, hold: 2200, end: 2600 });
  L.tieInkFrame = (ms) => {
    const T = L.TIE_INK, m = Math.max(0, Number(ms) || 0);
    if (m >= T.end) return { drawn: 1, width: 1, wet: 0, seal: null, done: true };
    const drawn = unroll(m / T.draw);
    const width = m <= T.draw ? 1.9 : 1 + 0.9 * (1 - unroll((m - T.draw) / (T.settle - T.draw)));
    const wet = 0.4 * (1 - Math.max(0, Math.min(1, (m - 800) / 800)));
    let seal = null;
    if (m >= T.seal) {
      const p = Math.min(1, (m - T.seal) / T.sealFor), e = sealEase(p);
      const fade = m > T.hold ? 1 - (m - T.hold) / (T.end - T.hold) : 1;
      seal = { scale: 1.7 - 0.7 * e, rot: (-14 + 6 * e) * Math.PI / 180, alpha: Math.min(1, p / 0.7) * fade };
    }
    return { drawn, width, wet, seal, done: false };
  };

  L.webPeople = (model, t = (k) => k) => {
    const people = (model?.nodes ?? []).filter((n) => !n.question && n.kind !== "question" && n.kind !== "faction");
    const groups = new Map();
    const at = (n) => Date.parse(n.firstAt ?? "") || Number.MAX_SAFE_INTEGER;
    for (const n of [...people].sort((a, b) => at(a) - at(b) || a.name.localeCompare(b.name))) {
      const label = n.fromPast ? t("LOREKEEPER.Web.Past") : (n.place || t("LOREKEEPER.Web.Before"));
      const g = groups.get(label) ?? groups.set(label, { label, people: [] }).get(label);
      // A group of strangers (0.93.0) is one row, its count in its name, nothing under it.
      g.people.push({ key: n.key, name: n.name, sub: n.fromPast || n.kind === "strangers" ? "" : t(n.count === 1 ? "LOREKEEPER.Web.MetOnce" : "LOREKEEPER.Web.MetTimes", { count: n.count }) });
    }
    // Places in a chapter first, in story order ("Act 1: ..." before "Arc E: ..."), as story-so-far meetings carry nearly one
    // moment (0.80.3, found live: Strahd's list ran Act 1, Arc E, Act 1); within a chapter and for the rest, the order the
    // party first met someone there; the past last.
    const CHAPTERED = /^((?:Chapter|Act|Arc|Part|Book|Episode)\s+[^:\s]+)/i;
    const chapterOf = (g) => CHAPTERED.exec(g.label)?.[1] ?? "";
    const sortChapter = L.chapterSort ?? ((x, y) => x.localeCompare(y, undefined, { numeric: true }));
    const order = [...groups.values()];
    const at0 = new Map(order.map((g, i) => [g, i]));
    return order.sort((a, b) => (a.label === t("LOREKEEPER.Web.Past")) - (b.label === t("LOREKEEPER.Web.Past"))
      || (!chapterOf(a)) - (!chapterOf(b))
      || (chapterOf(a) && chapterOf(b) ? sortChapter(chapterOf(a), chapterOf(b)) : 0)
      || at0.get(a) - at0.get(b));
  };

  /** The ring a face wears on the web: red for hostile, amber for wary, the plain ring for neutral, green for warm, gold for devoted. */
  L.standingColour = (n) => ({ "-2": "#e07870", "-1": "#d9a441", "0": null, "1": "#8fcf9a", "2": "#d4b25f" })[String(L.standingOf({ standing: n }))] ?? null;

  // ---- The players' Web, tidied and read one face at a time (0.93.0) ----
  /** Where a stranger group sits in a key, and back. */
  L.STRANGERS = "Strangers:";
  /**
   * A player's web tidied (look A): masked faces the party met in one place, with no tie the party knows, fold into one
   * "strangers" node there (two at least; one stays itself); met together is left out unless asked for. `unfold` holds the
   * groups opened. Returns the model, its strangers nodes carrying their place and members; a name is the window's to give.
   */
  L.tidyWeb = (model, { met = false, unfold = new Set() } = {}) => {
    const tied = new Set();
    for (const th of model?.threads ?? []) if (th.kind === "bond") { tied.add(th.a); tied.add(th.b); }
    const groups = new Map();
    for (const n of model?.nodes ?? []) {
      if (n.kind || !n.unknown || tied.has(n.key)) continue;
      const key = `${L.STRANGERS}${n.place ?? ""}`;
      if (unfold.has(key)) continue;
      (groups.get(key) ?? groups.set(key, { key, place: n.place ?? "", members: [] }).get(key)).members.push(n.key);
    }
    const folded = new Set();
    const stranger = [];
    for (const g of groups.values()) {
      if (g.members.length < 2) continue;
      for (const k of g.members) folded.add(k);
      stranger.push({ key: g.key, kind: "strangers", name: "", img: null, chapter: "", masked: true, place: g.place, members: g.members, count: g.members.length });
    }
    const nodes = [...(model?.nodes ?? []).filter((n) => !folded.has(n.key)), ...stranger];
    const threads = (model?.threads ?? []).filter((th) => !folded.has(th.a) && !folded.has(th.b) && (met || th.kind !== "met"));
    return { nodes, threads };
  };

  /**
   * One face's ring (look B): the face in the middle, the faces tied or threaded to it on a ring, their own others faint on an
   * outer ring beside them. A layout of fixed places in the box's own units, as webLayout.init's, with which faces are full
   * and which faint. Ties come first round the ring, then the best connected.
   */
  L.webRing = (model, focus, { width = 800, height = 600, inner = 16, outer = 24 } = {}) => {
    const adj = new Map(), kindOf = new Map();
    for (const th of model?.threads ?? []) {
      if (th.kind === "chapter") continue;
      (adj.get(th.a) ?? adj.set(th.a, new Set()).get(th.a)).add(th.b);
      (adj.get(th.b) ?? adj.set(th.b, new Set()).get(th.b)).add(th.a);
      if (th.kind === "bond") { kindOf.set(`${th.a}|${th.b}`, "bond"); kindOf.set(`${th.b}|${th.a}`, "bond"); }
    }
    const deg = (k) => adj.get(k)?.size ?? 0;
    const has = new Set((model?.nodes ?? []).map((n) => n.key));
    const cx = width / 2, cy = height / 2, small = Math.min(width, height);
    const r1 = Math.max(70, small * 0.3), r2 = Math.max(110, small * 0.46);
    const nodes = new Map();
    const put = (key, x, y) => nodes.set(key, { x, y, vx: 0, vy: 0, pinned: true, deg: deg(key) });
    if (!has.has(focus)) return { nodes, threads: [], width, height, centres: new Map(), alpha: 0, full: new Set(), faint: new Set() };
    put(focus, cx, cy);
    const first = [...(adj.get(focus) ?? [])].filter((k) => has.has(k))
      .sort((a, b) => (kindOf.get(`${focus}|${b}`) === "bond") - (kindOf.get(`${focus}|${a}`) === "bond") || deg(b) - deg(a)).slice(0, inner);
    const step = (Math.PI * 2) / Math.max(1, first.length);
    first.forEach((k, i) => { const a = -Math.PI / 2 + i * step; put(k, cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); });
    const faint = new Set();
    let left = outer;
    first.forEach((parent, i) => {
      if (left <= 0) return;
      const theirs = [...(adj.get(parent) ?? [])].filter((k) => has.has(k) && !nodes.has(k)).sort((a, b) => deg(b) - deg(a)).slice(0, Math.min(3, left));
      const spread = Math.min(step * 0.8, 0.9);
      theirs.forEach((k, j) => {
        const a = -Math.PI / 2 + i * step + (theirs.length === 1 ? 0 : (j / (theirs.length - 1) - 0.5) * spread);
        put(k, cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); faint.add(k); left -= 1;
      });
    });
    return { nodes, threads: [], width, height, centres: new Map(), alpha: 0, full: new Set([focus, ...first]), faint };
  };

  /**
   * The face a player's Web opens on (look B): the one they last looked at, while it is still on their web, else the face the
   * party met most recently; null for an empty web (it opens whole).
   */
  L.webStartFace = (model, { last = null } = {}) => {
    const faces = (model?.nodes ?? []).filter((n) => !n.kind);
    if (last && faces.some((n) => n.key === last)) return last;
    const at = (n) => Date.parse(n.lastAt ?? n.firstAt ?? "") || 0;
    return [...faces].sort((a, b) => at(b) - at(a))[0]?.key ?? null;
  };

  // ---- The players' home (0.94.0): one window, People first, then the Web, Factions and Our notes ----
  /**
   * The people tab: every face the player's party met, grouped by where, strangers folded as on their Web, each with its clues
   * as pips (a pip a clue, filled when known; a band held whole is one filled pip). `query` keeps the names that hold it.
   */
  /**
   * What is new to a player since the last session began (0.96.0): a face's bands learned from then on, and
   * its ties told from then on. `since`: that moment (ms), null for none (a world with no session written yet shows nothing new).
   */
  L.newSince = (record, key, { since = null, viewerId = null } = {}) => {
    if (!since) return { bands: 0, ties: 0 };
    const at = (x) => Date.parse(x ?? "") || 0;
    const e = record?.subjects?.[key];
    const bands = L.BANDS.filter((b) => { const h = e?.bands?.[b]; return h && (!h.privateTo || !viewerId || h.privateTo.includes(viewerId)) && at(h.lastAt ?? h.at) >= since; }).length;
    const ties = (record?.ties ?? []).filter((x) => x.revealed && (x.a === key || x.b === key) && at(x.revealedAt) >= since).length;
    return { bands, ties };
  };
  /**
   * What is new on the web since the last session began (0.97.0): the ties told since then (for the GM,
   * made or told) and the faces with a band learned or grown or a tie told. Empty with no session written.
   */
  L.webFresh = (record, model, { since = null, viewerId = null, isGM = false } = {}) => {
    const faces = new Set(), ties = new Set();
    if (!since) return { faces, ties };
    const at = (x) => Date.parse(x ?? "") || 0;
    const byId = new Map((record?.ties ?? []).map((x) => [L.tieKey(x.a, x.b), x]));
    for (const th of model?.threads ?? []) {
      const tie = th.kind === "bond" ? byId.get(th.id) : null;
      if (!tie) continue;
      if (Math.max(tie.revealed ? at(tie.revealedAt) : 0, isGM ? at(tie.at) : 0) >= since) { ties.add(th.id); faces.add(th.a); faces.add(th.b); }
    }
    for (const n of model?.nodes ?? []) if (!n.kind && L.newSince(record, n.key, { since, viewerId }).bands) faces.add(n.key);
    return { faces, ties };
  };
  /**
   * The Web's side list as a quiet index (0.183.0). `groups`: [{ label, open, people: [{ key, name, sub, on,
   * held: [band] }] }]. A chapter is a details with its count; a face is one line, its three bands as diamonds. Pure.
   */
  L.webIndexHtml = (groups = []) => {
    const e = L.escape;
    return groups.map((g) => `<details class="lk-web-chap"${g.open ? " open" : ""} data-chap="${e(g.label)}"><summary><span>${e(g.label)}</span><small>${g.people.length}</small></summary><ul>${g.people.map((p) =>
      `<li data-key="${e(p.key)}"${p.on ? ' class="on"' : ""}${p.sub ? ` title="${e(p.sub)}"` : ""}><b>${e(p.name)}</b><span class="lk-web-dia">${L.BANDS.map((b) => `<i class="lk-web-dia-${b}${(p.held ?? []).includes(b) ? " on" : ""}"></i>`).join("")}</span></li>`).join("")}</ul></details>`).join("");
  };
  /** The newest line this viewer's party learned of a subject (0.181.0): the last line of the band that grew last, cut short. Pure. */
  L.lastLearnedLine = (record, key, { viewerId = null, most = 14 } = {}) => {
    const e = record?.subjects?.[key];
    if (!e) return "";
    let best = null;
    for (const b of L.heldBands?.(record, key, { viewerId }) ?? []) {
      const x = e.bands?.[b], at = Date.parse(x?.lastAt ?? x?.at ?? "") || 0, line = Array.isArray(x?.text) ? x.text[x.text.length - 1] : "";
      if (line && (!best || at > best.at)) best = { at, line };
    }
    if (!best) return "";
    const plain = String(best.line).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return typeof L.hurryShort === "function" ? L.hurryShort(plain, most) : plain;
  };
  L.homePeople = (record, { viewerId = null, t = (k) => k, query = "", since = null } = {}) => {
    const model = L.tidyWeb(L.webModel(record, { isGM: false, viewerId }), { met: false });
    for (const n of model.nodes) if (n.kind === "strangers") n.name = t(n.place ? "LOREKEEPER.Web.Strangers" : "LOREKEEPER.Web.StrangersHere", { count: n.count, place: n.place });
    const byKey = new Map(model.nodes.map((n) => [n.key, n]));
    const q = L.normName(query ?? "");
    return L.webPeople(model, t).map((g) => ({ label: g.label, people: g.people.filter((p) => !q || L.normName(p.name).includes(q)).map((p) => {
      const n = byKey.get(p.key), e = record?.subjects?.[p.key];
      if (n?.kind === "strangers") return { ...p, img: null, strangers: true, pips: [] };
      const cc = typeof L.clueCount === "function" ? L.clueCount(e, { viewerId }) : null;
      const pips = cc && cc.total ? cc.per.flatMap((x) => Array.from({ length: Math.min(x.total, 6) }, (_, i) => ({ band: x.band, on: i < x.known })))
        : (L.heldBands?.(record, p.key, { viewerId }) ?? []).map((b) => ({ band: b, on: true }));
      const fresh = L.newSince(record, p.key, { since, viewerId });
      const news = [fresh.bands ? t(fresh.bands === 1 ? "LOREKEEPER.Hub.NewOne" : "LOREKEEPER.Hub.NewMany", { n: fresh.bands }) : "", fresh.ties ? t(fresh.ties === 1 ? "LOREKEEPER.Hub.NewTie" : "LOREKEEPER.Hub.NewTies", { n: fresh.ties }) : ""].filter(Boolean).join(", ");
      // Their standing toward the party beside the name, once it is more than neutral either way (0.97.0).
      const st = e && !(L.plainFace?.(record, p.key)) ? L.standingOf(e) : 0;
      const standing = st ? { word: L.standingWord(st), label: t(`LOREKEEPER.Standing.${L.standingWord(st)}`) } : null;
      // The three bands as seals and the newest thing learned under the name (0.181.0).
      const mine = L.heldBands?.(record, p.key, { viewerId }) ?? [];
      const seals = L.BANDS.map((b) => ({ band: b, on: mine.includes(b), label: t(`LOREKEEPER.Tier.${b}`) }));
      return { ...p, img: n?.img ?? null, strangers: false, pips, news, standing, seals, last: L.lastLearnedLine(record, p.key, { viewerId }) };
    }) })).filter((g) => g.people.length);
  };
  /** The people tab drawn: a search, then a row a face (its portrait, name, where and its pips); a group of strangers opens the Web. */
  L.homePeopleHtml = (groups, { t = (k) => k, query = "" } = {}) => {
    const e = L.escape;
    const rows = groups.map((g) => `<h4>${e(g.label)}</h4><ul class="lk-home-list">${g.people.map((p) => `<li><button type="button" class="lk-home-face${p.strangers ? " lk-home-strangers" : ""}" data-key="${e(p.key)}">`
      + `<span class="lk-home-pic">${p.img ? `<img src="${e(p.img)}" alt="" />` : `<i class="fa-solid ${p.strangers ? "fa-user-secret" : "fa-user"}" aria-hidden="true"></i>`}</span>`
      + `<span class="lk-home-who"><b>${e(p.name)}${p.news ? `<span class="lk-home-new" title="${e(t("LOREKEEPER.Hub.NewHint"))}"></span>` : ""}${p.standing ? ` <span class="lk-standing lk-home-standing lk-standing-${e(p.standing.word)}">${e(p.standing.label)}</span>` : ""}</b>${p.last || p.news || p.sub ? `<small${p.last && p.sub ? ` title="${e(p.sub)}"` : ""}>${p.news ? `<span class="lk-home-newtext">${e(p.news)}</span>${p.last || p.sub ? " \u00b7 " : ""}` : ""}${p.last ? `<span class="lk-home-last">${e(p.last)}</span>` : e(!p.strangers && p.seals && !p.seals.some((x) => x.on) ? [t("LOREKEEPER.Hub.NothingYet"), p.sub].filter(Boolean).join(" \u00b7 ") : (p.sub ?? ""))}</small>` : ""}</span>`
      + (p.seals ? `<span class="lk-seals">${p.seals.map((x) => `<i class="lk-seal lk-seal-${e(x.band)}${x.on ? " on" : ""}" title="${e(x.label)}"></i>`).join("")}</span>` : "")
      + `<span class="lk-pips" aria-label="${e(t("LOREKEEPER.Hub.PipsLabel", { known: p.pips.filter((x) => x.on).length, total: p.pips.length }))}">${p.pips.map((x) => `<i class="lk-pip lk-band-${e(x.band)}${x.on ? " on" : ""}"></i>`).join("")}</span>`
      + `</button></li>`).join("")}</ul>`).join("");
    return `<div class="lk-home-people"><input type="search" class="lk-home-search" placeholder="${e(t("LOREKEEPER.Web.Search"))}" value="${e(query)}" autocomplete="off" />`
      + (rows || `<p class="lk-muted">${e(t(query ? "LOREKEEPER.Hub.NoMatch" : "LOREKEEPER.Hub.NoOne"))}</p>`) + `</div>`;
  };
  /** Our notes: the party's notes, newest first, each about a face or a faction, and the theories on faces the party met. */
  L.homeNotesHtml = (notes = [], theories = [], { t = (k) => k } = {}) => {
    const e = L.escape;
    const note = (n) => `<li class="lk-home-note"><p>${e(n.text)}</p><small>${e([n.about, n.by, n.when].filter(Boolean).join(" \u00b7 "))}</small>${n.canRemove ? ` <button type="button" class="lk-link-button" data-action="removeNote" data-id="${e(n.id)}">${e(t("LOREKEEPER.Hub.Remove"))}</button>` : ""}</li>`;
    const theory = (x) => `<li class="lk-home-note"><p>${e(x.text)}</p><small>${e([x.name, x.by, x.verdictLabel].filter(Boolean).join(" \u00b7 "))}</small></li>`;
    return `<div class="lk-home-notes"><h4>${e(t("LOREKEEPER.Hub.Notes"))}</h4>${notes.length ? `<ul class="lk-home-list">${notes.map(note).join("")}</ul>` : `<p class="lk-muted">${e(t("LOREKEEPER.Hub.NoNotes"))}</p>`}`
      + `<h4>${e(t("LOREKEEPER.Hub.Theories"))}</h4>${theories.length ? `<ul class="lk-home-list">${theories.map(theory).join("")}</ul>` : `<p class="lk-muted">${e(t("LOREKEEPER.Hub.NoTheories"))}</p>`}</div>`;
  };

  /**
   * Answers (0.106.0): each thing this player asked, a note as its yellow slip or a string as its two names,
   * beside the GM's word on it; new ones marked; those waiting last. Rows from L.answersList.
   */
  L.answersHtml = (rows = [], { t = (k) => k } = {}) => {
    const e = L.escape;
    const word = (r) => (r.state === "waiting" ? t("LOREKEEPER.Hub.AnswerWaiting") : r.kind === "string" ? t(r.state === "tie" ? "LOREKEEPER.Hub.AnswerTie" : "LOREKEEPER.Hub.AnswerNo")
      : t("LOREKEEPER.Hub.AnswerSays", { answer: t(`LOREKEEPER.Board.AnswerOf.${r.state}`) }));
    const row = (r) => `<li class="lk-ans lk-ans-${e(r.state)}${r.fresh ? " fresh" : ""}">`
      + (r.kind === "note" ? `<span class="lk-ans-slip">${e(r.text)}</span>` : `<span class="lk-ans-string"><b>${e(r.a)} ↔ ${e(r.b)}</b>${r.text ? `<i>“${e(r.text)}”</i>` : ""}</span>`)
      + `<span class="lk-ans-word">${e(word(r))}</span>${r.fresh ? `<b class="lk-ans-new">${e(t("LOREKEEPER.Board.New"))}</b>` : ""}</li>`;
    return `<div class="lk-home-answers"><h4>${e(t("LOREKEEPER.Hub.AnswersTitle"))}</h4>`
      + (rows.length ? `<ul class="lk-home-list">${rows.map(row).join("")}</ul><button type="button" class="lk-link-button" data-lk-ans-board>${e(t("LOREKEEPER.Hub.AnswersBoard"))}</button>` : `<p class="lk-muted">${e(t("LOREKEEPER.Hub.AnswersNone"))}</p>`) + `</div>`;
  };

  // ---- 0.133.0 (the party's case file): a Case file tab in the players' home, every face and place this player may see ----
  /**
   * The case file for one player: every face and place they may see (L.mayView; never an extra or a plain stat block), grouped
   * by where the party knows them as their People list groups them (the GM's place, else where first met, never Foundry's
   * starting scene; their own backstory people under the past; places and lore apart), each with what the party knows (held
   * bands, this player's private ones only, the Seen lines, What befell), every masked real name masked; their theories and the
   * GM's verdicts, the party's hunches, and the open questions on the board this player can see. `chapterOf(key, entry)`, when
   * given, names a face's group instead and must be safe for players. Nothing the GM keeps reaches it: no note, no profile, no
   * real name, no face unmet, no hidden question.
   * @returns {{groups: Array<{label, faces: Array}>, questions: {open: Array, answered: Array}, count: number}}
   */
  L.caseFileModel = (record, { viewerId = null, t = (k) => k, chapterOf = null, userName = (id) => id ?? "" } = {}) => {
    const subjects = record?.subjects ?? {};
    const mask = (s) => L.maskLabel(record, String(s ?? ""));
    const past = t("LOREKEEPER.Web.Past"), before = t("LOREKEEPER.Web.Before"), places = t("LOREKEEPER.CaseFile.Places"), lore = t("LOREKEEPER.CaseFile.Lore");
    const board = typeof L.boardModel === "function" ? L.boardModel(record, { isGM: false, viewerId, userName, t }) : { open: [], resolved: [] };
    const question = (q) => ({ id: q.id, text: mask(q.text), at: q.at, askedBy: q.askedBy, faces: q.faces.map((f) => ({ key: f.key, name: f.name })),
      ...(q.resolved ? { answer: mask(q.resolved.answer), truth: !!q.resolved.truth } : {}) });
    const open = board.open.map(question), answered = board.resolved.map(question);
    const groups = new Map();
    let count = 0;
    for (const [key, e] of Object.entries(subjects)) {
      if (!e || e.extra || !L.mayView(e, viewerId) || L.plainFace(record, key)) continue;
      const kind = e.kind ?? "People";
      const first = e.met?.first ?? null;
      const metPlace = String(e.place ?? "").trim() || (first && !L.isStockScene?.({ scene: first.scene, sceneId: first.sceneId }) ? L.placeName(first.scene) : "");
      const given = typeof chapterOf === "function" ? String(chapterOf(key, e) ?? "").trim() : "";
      const label = given || (kind === "Places" ? places : kind === "Lore" ? lore : !(e.met?.count > 0) && e.backstory ? past : metPlace || before);
      const bands = L.heldBands(record, key, { viewerId }).map((b) => ({ band: b, label: L.bandName ? L.bandName(b, { kind, words: L.bandWordsNow?.() ?? null, t }) : t(`LOREKEEPER.Tier.${b}`),
        lines: (e.bands[b].text ?? []).map(mask).filter(Boolean), partial: !!e.bands[b].partial }));
      const seen = (typeof L.seenLinesFor === "function" ? L.seenLinesFor(e, { viewerId }) : (e.seen?.lines ?? [])).map(mask).filter((l) => l.trim());
      const befell = (e.befell ?? []).filter((b) => !(typeof L.isMeetingLine === "function" ? L.isMeetingLine(b) : b.meeting))
        .filter((b) => !b.session || (typeof L.notesLineShown === "function" && L.notesLineShown(record, b.faces ?? [key]))).map((b) => ({ text: mask(b.text), at: b.at ?? null }));
      const theories = (typeof L.theoriesOf === "function" ? L.theoriesOf(e, { userName, t }) : []).map((x) => ({ id: x.id, text: x.text, by: x.by, verdict: x.verdict, judged: x.judged, verdictLabel: x.verdictLabel }));
      const hunches = typeof L.hunchesFor === "function" ? L.hunchesFor(record, key, { viewerId }) : [];
      const st = L.standingOf(e);
      const face = { key, name: e.name, img: e.img || null, kind, masked: !!e.mask?.masked && !e.mask?.revealed, bands, seen, befell, theories, hunches,
        questions: open.filter((q) => q.faces.some((f) => f.key === key)).map((q) => ({ id: q.id, text: q.text })),
        standing: st ? { word: L.standingWord(st), label: t(`LOREKEEPER.Standing.${L.standingWord(st)}`) } : null,
        fate: e.fate?.shown ? e.fate.kind : null, firstAt: Date.parse(first?.at ?? "") || Number.MAX_SAFE_INTEGER };
      (groups.get(label) ?? groups.set(label, { label, faces: [] }).get(label)).faces.push(face);
      count += 1;
    }
    // People's places in the order the party first met someone there; then places, lore, and the past last.
    const rank = (g) => (g.label === past ? 3 : g.label === lore ? 2 : g.label === places ? 1 : 0);
    const firstOf = (g) => Math.min(...g.faces.map((f) => f.firstAt));
    const list = [...groups.values()].map((g) => ({ ...g, faces: g.faces.sort((a, b) => a.firstAt - b.firstAt || a.name.localeCompare(b.name)) }))
      .sort((a, b) => rank(a) - rank(b) || firstOf(a) - firstOf(b) || a.label.localeCompare(b.label));
    for (const g of list) for (const f of g.faces) delete f.firstAt;
    return { groups: list, questions: { open, answered }, count };
  };
  /** The case file drawn (0.132.0): each place, each face with what the party knows of it; every word escaped. */
  L.caseFileHtml = (model, { t = (k) => k } = {}) => {
    const e = (s) => L.escape(String(s ?? ""));
    if (!model?.count) return `<p class="lk-muted lk-case-empty">${e(t("LOREKEEPER.CaseFile.Empty"))}</p>`;
    const list = (items, fn) => (items?.length ? `<ul>${items.map((x) => `<li>${fn(x)}</li>`).join("")}</ul>` : "");
    const face = (f) => `<article class="lk-case-face"><h4><button type="button" class="lk-link-button lk-case-name" data-key="${e(f.key)}">${e(f.name)}</button>${f.standing ? ` <span class="lk-standing lk-standing-${e(f.standing.word)}">${e(f.standing.label)}</span>` : ""}</h4>`
      + (f.bands.length ? f.bands.map((b) => `<p><b>${e(b.label)}:</b> ${b.lines.map(e).join(" ")}</p>`).join("") : `<p class="lk-muted">${e(t("LOREKEEPER.CaseFile.Nothing"))}</p>`)
      + (f.seen.length ? `<p class="lk-muted">${f.seen.map(e).join(" ")}</p>` : "")
      + (f.befell.length ? `<h5>${e(t("LOREKEEPER.CaseFile.Befell"))}</h5>${list(f.befell, (b) => e(b.text))}` : "")
      + (f.theories.length ? `<h5>${e(t("LOREKEEPER.CaseFile.Theories"))}</h5>${list(f.theories, (x) => `${e(x.text)}${x.verdictLabel ? ` <span class="lk-muted">(${e(x.verdictLabel)})</span>` : ""}`)}` : "")
      + (f.hunches.length ? `<h5>${e(t("LOREKEEPER.CaseFile.Hunches"))}</h5>${list(f.hunches, (x) => `${e(x.text)} <span class="lk-muted">(${e(x.byName)}${x.ruled ? `, ${e(t(x.right ? "LOREKEEPER.Hunch.Right" : "LOREKEEPER.Hunch.Wrong"))}` : ""})</span>`)}` : "")
      + (f.questions.length ? `<h5>${e(t("LOREKEEPER.CaseFile.Questions"))}</h5>${list(f.questions, (q) => e(q.text))}` : "")
      + `</article>`;
    // Faces met with nothing known yet go on one line a chapter (0.132.1, found on Raiders: 37 met faces, most "Nothing known yet").
    const quiet = (f) => !f.bands.length && !f.seen.length && !f.befell.length && !f.theories.length && !f.hunches.length && !f.questions.length && !f.standing;
    const quietLine = (faces) => (faces.length ? `<p class="lk-case-quiet"><span class="lk-muted">${e(t("LOREKEEPER.CaseFile.Quiet"))}</span> ${faces.map((f) => `<button type="button" class="lk-link-button lk-case-name" data-key="${e(f.key)}">${e(f.name)}</button>`).join(", ")}</p>` : "");
    return `<div class="lk-case">${model.groups.map((g) => `<section class="lk-case-group"><h3>${e(g.label)}</h3>${g.faces.filter((f) => !quiet(f)).map(face).join("")}${quietLine(g.faces.filter(quiet))}</section>`).join("")}`
      + (model.questions.answered.length ? `<section class="lk-case-group"><h3>${e(t("LOREKEEPER.CaseFile.Answered"))}</h3>${list(model.questions.answered, (q) => `${e(q.text)}: ${e(q.answer)}`)}</section>` : "")
      + `</div>`;
  };

  // ---- the engine ----
  const mulberry32 = (seed) => {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  };

  // A faction's banner belongs to no chapter (0.52.0): it sits among its members, wherever they are.
  const facesOf = (model) => model.nodes.filter((n) => n.kind !== "faction");
  const chaptersOf = (model) => [...new Set(facesOf(model).map((n) => n.chapter || ""))].sort(L.chapterSort ?? ((a, b) => a.localeCompare(b)));

  /** How far a chapter of `n` faces reaches from its place, as the layout settles it. */
  const reachOf = (n) => 22 * Math.sqrt(Math.max(1, n)) + 30;
  /**
   * Where each chapter's constellation gathers: a ring about the middle, the unnamed in the middle itself. Sized by the
   * chapters (0.63.0): each takes an arc of the ring as wide as it reaches, and the ring clears the middle's faces; on the
   * box's own ring, evenly spaced, a big chapter sat on its neighbours (found live: six of the Raiders' eight areas
   * overlapped). The view fits the whole web, so a wide ring only zooms out. `sizes`: faces in each chapter, "" the unnamed.
   */
  const centresFor = (named, width, height, sizes = new Map()) => {
    const centres = new Map();
    const GAP = 24;
    const arcs = named.map((c) => 2 * reachOf(sizes.get(c) ?? 1) + GAP);
    const total = arcs.reduce((a, b) => a + b, 0);
    const middle = sizes.get("") ? reachOf(sizes.get("")) : 0;
    const R = Math.max(Math.min(width, height) * 0.36, total / (Math.PI * 2), named.length ? middle + Math.max(...named.map((c) => reachOf(sizes.get(c) ?? 1))) + GAP : 0);
    // The first chapter at the top, the rest round the ring in the books' order.
    let at = -Math.PI / 2 - ((arcs[0] ?? 0) / Math.max(1, total)) * Math.PI;
    named.forEach((c, i) => { const share = (arcs[i] / Math.max(1, total)) * Math.PI * 2; const ang = at + share / 2; at += share; centres.set(c, [width / 2 + Math.cos(ang) * R, height / 2 + Math.sin(ang) * R]); });
    centres.set("", [width / 2, height / 2]);
    return centres;
  };

  /** Each banner named in `keys` put at the middle of its members as they stand now (a fresh layout, or one kept through a toggle). */
  const placeBanners = (model, state, keys) => {
    for (const key of keys ?? []) {
      const at = state.nodes.get(key);
      const pts = model.threads.filter((t) => t.a === key && t.kind === "faction").map((t) => state.nodes.get(t.b)).filter(Boolean);
      if (at && pts.length) Object.assign(at, { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length, vx: 0, vy: 0 });
    }
    return state;
  };

  const init = (model, { width = 800, height = 600, seed = 1 } = {}) => {
    const rand = mulberry32(seed);
    const chapters = chaptersOf(model);
    const named = chapters.filter(Boolean);
    const sizes = new Map();
    for (const n of facesOf(model)) sizes.set(n.chapter || "", (sizes.get(n.chapter || "") ?? 0) + 1);
    const centres = centresFor(named, width, height, sizes);
    const deg = new Map();
    for (const t of model.threads) { deg.set(t.a, (deg.get(t.a) ?? 0) + 1); deg.set(t.b, (deg.get(t.b) ?? 0) + 1); }
    const nodes = new Map();
    for (const n of model.nodes) {
      const [cx, cy] = centres.get(n.chapter || "") ?? [width / 2, height / 2];
      const spread = reachOf(sizes.get(n.chapter || "") ?? 1) * 0.8;
      nodes.set(n.key, { x: cx + (rand() - 0.5) * 2 * spread, y: cy + (rand() - 0.5) * 2 * spread, vx: 0, vy: 0, pinned: false, deg: deg.get(n.key) ?? 0 });
    }
    // A banner starts among its members.
    placeBanners(model, { nodes }, new Set(model.nodes.filter((x) => x.kind === "faction").map((x) => x.key)));
    const chapterOf = new Map(model.nodes.map((n) => [n.key, n.chapter || ""]));
    // A feud pulls no banner toward its enemy (0.54.0): banners sit among their own.
    return { nodes, threads: model.threads.filter((t) => t.kind !== "feud").map((t) => ({ a: t.a, b: t.b, kind: t.kind })), width, height, centres, sizes, alpha: 1, chapterOf: (k) => chapterOf.get(k) ?? "" };
  };

  // The layout cools (0.63.0): every force is scaled by a heat that falls from 1 to ALPHA_MIN over about 300 steps, so
  // a web of any size comes to rest; before, 200 faces were still drifting after 2000 steps and the + and a tie's card
  // chased moving targets.
  const ALPHA_MIN = 0.005;
  const ALPHA_DECAY = 1 - Math.pow(ALPHA_MIN, 1 / 300);
  // Faces push apart only within REACH (a grid of REACH-wide cells): the chapters' places keep them apart beyond it,
  // and a step is no longer every pair (800 faces took 11 ms a step).
  const REACH = 160;

  /** The web has come to rest: cooled, or (a small web) still already. */
  const done = (state, energy) => (state?.alpha ?? 1) <= ALPHA_MIN || energy / Math.max(1, state?.nodes?.size ?? 1) < 1e-4;
  /** Two layouts hold the same faces in the same chapters and the same threads (a record change that moved nothing on the Web). */
  const sameShape = (a, b) => {
    if (!a || !b || a.nodes.size !== b.nodes.size || a.threads.length !== b.threads.length) return false;
    // A face moved to another chapter is a change (review: the Web never moved it, its new chapter's area stretched across to it).
    for (const k of b.nodes.keys()) if (!a.nodes.has(k) || (a.chapterOf?.(k) ?? "") !== (b.chapterOf?.(k) ?? "")) return false;
    const sig = (s) => s.threads.map((t) => `${t.kind}|${t.a}|${t.b}`).sort().join("\n");
    return sig(a) === sig(b);
  };
  /**
   * A rebuilt layout takes the places the old one had (0.63.0): each face still in the same chapter keeps its place, moved
   * with its chapter's, which shifts when the chapters change size; a face in another chapter starts afresh beside its new
   * one. Returns the faces kept.
   */
  const keepPlaces = (old, next) => {
    const kept = new Set();
    if (!old || !next) return kept;
    for (const [k, n] of old.nodes) {
      const to = next.nodes.get(k);
      if (!to) continue;
      const c = next.chapterOf?.(k) ?? "";
      if ((old.chapterOf?.(k) ?? "") !== c) continue;
      const [ox, oy] = old.centres?.get?.(c) ?? [0, 0], [nx, ny] = next.centres?.get?.(c) ?? [ox, oy];
      Object.assign(to, { x: n.x + nx - ox, y: n.y + ny - oy, vx: 0, vy: 0 });
      kept.add(k);
    }
    return kept;
  };
  /** Warm a layout again (a face dragged, the record changed) without starting it over: never cools it. */
  const reheat = (state, alpha = 0.3) => { if (state) state.alpha = Math.max(state.alpha ?? 0, alpha); return state; };

  /** One force step; returns the kinetic energy so a loop can tell when the web has settled (see done). */
  const step = (state, { repulse = 1200, spring = 0.02, length = 90, damping = 0.85, gravity = 0.008 } = {}) => {
    // Portraits need more room than dots (0.103.0): a web drawn with faces spreads by its `spread`.
    const spread = Math.max(1, Math.min(2, Number(state.spread) || 1));
    repulse *= spread * spread; length *= spread;
    const heat = state.alpha ?? 1;
    // A web with no chapters (a player's: chapters are the GM's) pulls to its middle gently, as roomy as 0.62.0's (review: the
    // pull that keeps chapters apart packed a chapterless web a third closer).
    const pull = [...(state.centres?.keys?.() ?? [])].some(Boolean) ? gravity : gravity / 8;
    const list = [...state.nodes.entries()];
    const at = new Map(list.map(([k], i) => [k, i]));
    const fx0 = new Float64Array(list.length), fy0 = new Float64Array(list.length);
    const cell = (v) => Math.floor(v / REACH);
    const grid = new Map();
    list.forEach(([, n], i) => { const key = `${cell(n.x)},${cell(n.y)}`; (grid.get(key) ?? grid.set(key, []).get(key)).push(i); });
    const floor = repulse / (REACH * REACH);
    for (let i = 0; i < list.length; i += 1) {
      const a = list[i][1]; const cx = cell(a.x), cy = cell(a.y);
      for (let gx = cx - 1; gx <= cx + 1; gx += 1) for (let gy = cy - 1; gy <= cy + 1; gy += 1) for (const j of grid.get(`${gx},${gy}`) ?? []) {
        if (j <= i) continue;
        const b = list[j][1];
        let dx = a.x - b.x, dy = a.y - b.y; let d2 = dx * dx + dy * dy;
        if (d2 >= REACH * REACH) continue;
        // Two faces on one spot part along a direction of their own, not all along one diagonal.
        if (d2 < 1) { const ang = (i * 2.399963) % (Math.PI * 2); dx = Math.cos(ang) * 0.7; dy = Math.sin(ang) * 0.7; d2 = 0.5; }
        // Falls to nothing at REACH, so a face crossing the edge of another's reach is not kicked.
        const f = repulse / d2 - floor; const d = Math.sqrt(d2);
        const fx = (dx / d) * f, fy = (dy / d) * f;
        fx0[i] += fx; fy0[i] += fy; fx0[j] -= fx; fy0[j] -= fy;
      }
    }
    for (const t of state.threads) {
      const ia = at.get(t.a), ib = at.get(t.b);
      if (ia === undefined || ib === undefined) continue;
      const a = list[ia][1], b = list[ib][1];
      const k = t.kind === "chapter" ? spring / 3 : spring;
      const dx = b.x - a.x, dy = b.y - a.y; const d = Math.max(1, Math.hypot(dx, dy));
      const f = (d - length) * k;
      const fx = (dx / d) * f, fy = (dy / d) * f;
      fx0[ia] += fx; fy0[ia] += fy; fx0[ib] -= fx; fy0[ib] -= fy;
    }
    let energy = 0;
    for (let i = 0; i < list.length; i += 1) {
      const [k, n] = list[i];
      if (n.pinned) { n.vx = 0; n.vy = 0; continue; }
      const [cx, cy] = state.centres?.get?.(state.chapterOf?.(k) ?? "") ?? [state.width / 2, state.height / 2];
      n.vx = (n.vx + heat * (fx0[i] + (cx - n.x) * pull)) * damping;
      n.vy = (n.vy + heat * (fy0[i] + (cy - n.y) * pull)) * damping;
      const speed = Math.hypot(n.vx, n.vy);
      if (speed > 40) { n.vx *= 40 / speed; n.vy *= 40 / speed; }
      n.x += n.vx; n.y += n.vy;
      energy += n.vx * n.vx + n.vy * n.vy;
    }
    state.alpha = heat * (1 - ALPHA_DECAY);
    return energy;
  };

  /** The focus and every node within `depth` real threads (chapter threads are not steps), at most 60 by degree; the rest of the focus's chapter faint. */
  const neighbourhood = (model, focusKey, depth = 2) => {
    const adj = new Map();
    for (const t of model.threads) {
      if (t.kind === "chapter") continue;
      (adj.get(t.a) ?? adj.set(t.a, new Set()).get(t.a)).add(t.b);
      (adj.get(t.b) ?? adj.set(t.b, new Set()).get(t.b)).add(t.a);
    }
    const deg = (k) => adj.get(k)?.size ?? 0;
    // A faction's banner is shown but not stepped through (review, 0.52.0): one member focused does not bring the whole
    // faction forward; the banner focused does.
    const banners = new Set(model.nodes.filter((n) => n.kind === "faction").map((n) => n.key));
    const full = new Set(focusKey ? [focusKey] : []);
    let frontier = focusKey ? [focusKey] : [];
    for (let d = 0; d < depth; d += 1) {
      const next = [];
      for (const k of frontier) for (const n of [...(adj.get(k) ?? [])].sort((x, y) => deg(y) - deg(x))) if (!full.has(n)) { full.add(n); if (!banners.has(n)) next.push(n); }
      frontier = next;
    }
    const capped = new Set([...full].slice(0, 60));
    const chapter = model.nodes.find((n) => n.key === focusKey)?.chapter ?? null;
    const faint = new Set(model.nodes.filter((n) => chapter !== null && n.chapter === chapter && !capped.has(n.key)).map((n) => n.key));
    return { full: capped, faint };
  };

  const constellations = (model) => chaptersOf(model).map((chapter) => ({ chapter, keys: facesOf(model).filter((n) => (n.chapter || "") === chapter).map((n) => n.key) })).filter((c) => c.keys.length);

  /**
   * The web's box changed size: each chapter's pull moves to its place in the
   * new box, and its faces move with it, so the web is laid out for the window
   * it is in rather than the one it first measured.
   */
  const resize = (state, width, height) => {
    if (!state || !(width > 0) || !(height > 0)) return state;
    const named = [...(state.centres?.keys?.() ?? [])].filter(Boolean);
    const next = centresFor(named, width, height, state.sizes ?? new Map());
    for (const [k, n] of state.nodes) {
      const c = state.chapterOf?.(k) ?? "";
      const [ox, oy] = state.centres?.get?.(c) ?? [state.width / 2, state.height / 2];
      const [nx, ny] = next.get(c) ?? [width / 2, height / 2];
      n.x += nx - ox; n.y += ny - oy;
    }
    state.centres = next; state.width = width; state.height = height;
    return state;
  };

  L.webLayout = { init, step, done, reheat, sameShape, keepPlaces, neighbourhood, constellations, resize, placeBanners, ALPHA_MIN };

  // ---- More to do on the Web (1.7.0, the owner's picks U3, 1A, 3B, 5B, 6A, 7C, 8A) ----
  /**
   * How two faces are connected (1A): the shortest chain of ties between them on this model (a player's model holds only told
   * ties), as faces and the threads between. Met-together threads count only when no chain of ties does. Pure.
   * @returns {{keys: string[], threads: object[]}|null}
   */
  L.webPath = (model, from, to, { maxDepth = 6 } = {}) => {
    if (!model || !from || !to || from === to) return null;
    const run = (kinds) => {
      const next = new Map();
      for (const th of model.threads ?? []) {
        if (!kinds.includes(th.kind)) continue;
        for (const [x, y] of [[th.a, th.b], [th.b, th.a]]) (next.get(x) ?? next.set(x, []).get(x)).push({ to: y, th });
      }
      const back = new Map([[from, null]]);
      let edge = [from];
      for (let d = 0; d < maxDepth && edge.length && !back.has(to); d += 1) {
        const out = [];
        for (const k of edge) for (const step of next.get(k) ?? []) if (!back.has(step.to)) { back.set(step.to, { from: k, th: step.th }); out.push(step.to); }
        edge = out;
      }
      if (!back.has(to)) return null;
      const keys = [to], threads = [];
      for (let k = to; back.get(k); k = back.get(k).from) { threads.unshift(back.get(k).th); keys.unshift(back.get(k).from); }
      return { keys, threads };
    };
    return run(["bond"]) ?? run(["bond", "met"]);
  };
  /** A chain said in words: "Olaf, brother to Signy, sworn to Jarl Ulfa". Each step its tie's words, else its kind. Pure. */
  L.webPathWords = (model, path, { t = (k) => k } = {}) => {
    if (!path?.keys?.length) return "";
    const name = (k) => (model.nodes ?? []).find((n) => n.key === k)?.name ?? "";
    const parts = [name(path.keys[0])];
    path.threads.forEach((th, i) => {
      const words = String(th.label ?? "").trim() || (th.kind === "met" ? t("LOREKEEPER.WebPath.Met") : th.bond ? t(`LOREKEEPER.Bond.${th.bond}`) : t("LOREKEEPER.WebPath.Tied"));
      parts.push(`(${words}) ${name(path.keys[i + 1])}`);
    });
    return parts.join(" → ");
  };

  // Who do we know who (7C): what a need asks for, in the words a face's lore would use.
  L.NEED_WORDS = Object.freeze({
    heal: ["heal", "healer", "cure", "fever", "sick", "wound", "herb", "medicine", "priest", "priestess", "temple", "cleric", "midwife"],
    ship: ["ship", "boat", "knarr", "longship", "sail", "captain", "crew", "harbour", "harbor", "sea", "row"],
    smith: ["smith", "forge", "anvil", "armour", "armor", "blade", "weapon", "steel", "iron"],
    way: ["guard", "gate", "door", "key", "keep", "servant", "steward", "inside", "wall", "watch", "secret", "tunnel"],
    coin: ["coin", "silver", "gold", "merchant", "trader", "trade", "rich", "wealth", "debt", "lend", "jarl", "lord"],
    magic: ["magic", "rune", "runes", "spell", "witch", "seer", "seeress", "mage", "wizard", "sorcer", "curse", "ritual"],
    fight: ["warrior", "soldier", "raider", "berserk", "fighter", "spear", "shield", "sword", "army", "war"],
    know: ["sage", "scholar", "skald", "lore", "history", "old", "remember", "story", "tale", "book"],
    hide: ["hide", "hidden", "smuggle", "thief", "spy", "secret", "shadow", "fence"],
    talk: ["envoy", "speaks", "tongue", "language", "translate", "word", "messenger"]
  });
  const NEED_CUES = [[/heal|cure|sick|fever|wound|poison/, "heal"], [/ship|boat|sail|sea|cross|voyage/, "ship"], [/smith|forge|armou?r|weapon|blade|repair/, "smith"],
    [/get (us )?in|into|inside|past the|through the|way in|gate|door|keep|castle|hall/, "way"], [/coin|money|silver|gold|pay|loan|buy|sell|trade/, "coin"],
    [/magic|rune|spell|curse|witch|seer|ritual|enchant/, "magic"], [/fight|army|warrior|muscle|guard us|protect|sword/, "fight"],
    [/know|lore|history|remember|read|old|legend|story/, "know"], [/hide|smuggle|steal|sneak|spy|fence/, "hide"], [/speak|talk|tongue|translate|word with|message/, "talk"]];
  const STOP = new Set(["who", "can", "could", "will", "would", "the", "a", "an", "us", "we", "our", "to", "of", "for", "and", "or", "someone", "anyone", "somebody", "who's", "with", "into", "in", "on", "at", "get", "help", "need", "knows", "know", "that", "this", "is", "be", "me", "my"]);
  /** The words a need asks for: its cues' words, then its own (names and nouns). Pure. */
  L.needWords = (query) => {
    const q = String(query ?? "").toLowerCase();
    const words = new Set();
    for (const [re, need] of NEED_CUES) if (re.test(q)) for (const w of L.NEED_WORDS[need]) words.add(w);
    for (const w of q.split(/[^a-zÀ-ɏ']+/)) if (w.length > 2 && !STOP.has(w)) words.add(w.replace(/'s$/, ""));
    return [...words];
  };
  /**
   * Who do we know who… (7C): the faces this viewer knows, ranked by how well what the party knows of them answers the need: the
   * bands they hold, what they saw, their place, factions, the ties told and the dossier's own words (`extra`, the GM's only).
   * Each with the line that fits best, and how they stand toward the party. Pure.
   */
  L.whoWeKnow = (record, query, { viewerId = null, isGM = false, extra = null, limit = 6, t = (k) => k } = {}) => {
    const words = L.needWords(query);
    if (!words.length) return [];
    const model = L.webModel(record, { isGM, viewerId });
    const hide = (s) => (isGM ? String(s ?? "") : L.maskLabel(record, s));
    const out = [];
    for (const n of model.nodes) {
      if (n.kind) continue;
      const e = record.subjects?.[n.key];
      if (!e) continue;
      const held = isGM ? L.BANDS.filter((b) => e.bands?.[b]?.text?.length) : (L.heldBands?.(record, n.key, { viewerId }) ?? []);
      const lines = [...held.flatMap((b) => e.bands[b].text ?? []), ...(L.seenLinesFor?.(e, { isGM, viewerId }) ?? []), ...(typeof extra === "function" ? [].concat(extra(n.key) ?? []) : [])]
        .map(hide).flatMap((l) => (L.sentencesOf ? L.sentencesOf(l) : [l]));
      const ties = (model.threads ?? []).filter((th) => th.kind === "bond" && (th.a === n.key || th.b === n.key) && th.label).map((th) => th.label);
      const facts = [n.name, n.place, n.factionName, ...ties, ...lines].filter(Boolean);
      let score = 0, best = "", bestScore = 0;
      for (const f of facts) {
        const low = String(f).toLowerCase();
        const hits = words.filter((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(low)).length;
        score += f === n.place || f === n.name ? hits * 0.5 : hits;
        if (hits > bestScore && f !== n.name && f !== n.place) { bestScore = hits; best = String(f); }
      }
      if (!score) continue;
      const standing = L.standingWord?.(n.standing) ?? "";
      out.push({ key: n.key, name: n.name, img: n.img, score: score + (n.standing > 0 ? 0.5 : n.standing < 0 ? -0.5 : 0), why: best.length > 110 ? `${best.slice(0, 107).replace(/\s\S*$/, "")}…` : best,
        standing, standingLabel: standing ? t(`LOREKEEPER.Standing.${standing}`) : "" });
    }
    return out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit);
  };

  // Leverage (8A): who a face would listen to, from the ties the viewer knows.
  const SWAY = { kin: 2, beloved: 3, ally: 1 };
  const SWAY_WORDS = [[/\b(owes|in (his|her|their) debt|indebted)\b/i, 2, "out"], [/\b(serves|sworn to|bows to|answers to|works for|obeys|vassal)\b/i, 3, "out"], [/\b(loves|adores|in love)\b/i, 3, "out"],
    [/\b(mother|father|sister|brother|son|daughter|wife|husband|cousin|uncle|aunt|kin)\b/i, 2, "both"], [/\b(friend|trusts|mentor|teacher|student)\b/i, 1, "both"]];
  /**
   * The people a face would listen to (8A), strongest first: kin and the beloved both ways, an oath or a debt toward the one it
   * runs to, a friend or ally a little. Only ties this viewer knows. Pure.
   * @returns {Array<{key, name, why, strength: 1|2|3}>}
   */
  L.swayOver = (record, key, { viewerId = null, isGM = false } = {}) => {
    const model = L.webModel(record, { isGM, viewerId });
    const name = (k) => model.nodes.find((n) => n.key === k)?.name ?? record.subjects?.[k]?.name ?? "";
    const out = new Map();
    for (const th of model.threads ?? []) {
      if (th.kind !== "bond" || (th.a !== key && th.b !== key) || (!isGM && th.known === false)) continue;
      const other = th.a === key ? th.b : th.a;
      let strength = 0;
      if (th.bond === "sworn") strength = th.from === other ? 0 : 3;
      else if (SWAY[th.bond]) strength = SWAY[th.bond];
      if (!strength && th.label) for (const [re, s, way] of SWAY_WORDS) if (re.test(th.label) && (way === "both" || th.from !== other)) { strength = s; break; }
      if (!strength || ["rival", "enemy"].includes(th.bond)) continue;
      const was = out.get(other);
      if (!was || was.strength < strength) out.set(other, { key: other, name: name(other), why: th.label || "", bond: th.bond ?? "", strength });
    }
    return [...out.values()].sort((a, b) => b.strength - a.strength || a.name.localeCompare(b.name));
  };

  // Heard, not sure (3B): a rumoured tie, told to the party as something heard, until the GM confirms or denies it.
  L.heardId = (a, b, at) => `heard-${L.tieKey(a, b)}-${String(at ?? "").replace(/\D/g, "").slice(0, 14)}`;
  /** The record with a heard tie added (pure). Two faces, some words, where and how it was heard. One open rumour a pair. */
  L.addHeard = (record, { a, b, words = "", where = "", source = "", by = "", at = new Date().toISOString() } = {}) => {
    if (!record?.subjects?.[a] || !record.subjects[b] || a === b || !String(words).trim()) return record;
    const key = L.tieKey(a, b);
    if ((record.heard ?? []).some((h) => h.status === "open" && L.tieKey(h.a, h.b) === key)) return record;
    const next = structuredClone(record);
    next.heard = [...(next.heard ?? []), { id: L.heardId(a, b, at), a, b, words: String(words).trim().slice(0, 140), where: String(where ?? ""), source: String(source ?? ""), by: String(by ?? ""), at, status: "open" }].slice(-300);
    return next;
  };
  /** Confirmed (pure): it becomes a tie the players know, in its words; a tie already there takes the words if it had none. */
  L.confirmHeard = (record, id, { t = (k) => k, stamp = {} } = {}) => {
    const h = (record?.heard ?? []).find((x) => x.id === id && x.status === "open");
    if (!h) return record;
    let next = structuredClone(record);
    next.heard = next.heard.map((x) => (x.id === id ? { ...x, status: "confirmed", settledAt: stamp.at ?? new Date().toISOString() } : x));
    const key = L.tieKey(h.a, h.b);
    if (!(next.ties ?? []).some((x) => L.tieKey(x.a, x.b) === key)) next = L.makeTie(next, { a: h.a, b: h.b, bond: L.bondWordKind?.(h.words) ?? "", label: h.words });
    else if (!(next.ties.find((x) => L.tieKey(x.a, x.b) === key).label)) next = L.editTie(next, h.a, h.b, { label: h.words });
    return L.revealTie(next, h.a, h.b, { t, stamp });
  };
  /** Denied (pure): struck, and gone from the Web; the party is told it was not so if `told`. */
  L.denyHeard = (record, id, { at = new Date().toISOString() } = {}) => {
    if (!(record?.heard ?? []).some((x) => x.id === id && x.status === "open")) return record;
    const next = structuredClone(record);
    next.heard = next.heard.map((x) => (x.id === id ? { ...x, status: "denied", settledAt: at } : x));
    return next;
  };
  /** The open rumours as threads for a model's faces (pure). Players see every open one: a rumour is something they heard. */
  L.heardThreads = (record, keys) => (record?.heard ?? []).filter((h) => h.status === "open" && keys.has(h.a) && keys.has(h.b))
    .map((h) => ({ a: h.a, b: h.b, kind: "heard", id: h.id, label: h.words, where: h.where, source: h.source, by: h.by, at: h.at }));

  // Replay (5B): the Web as it stood after a session.
  /** The sessions the Web can be replayed to: each session number in which a face was met or a tie told, oldest first. Pure. */
  L.webSessions = (record, { clock = null } = {}) => {
    if (typeof clock !== "function") return [];
    const nums = new Set();
    for (const e of Object.values(record?.subjects ?? {})) for (const m of e?.met?.meetings ?? []) { const n = clock(m.at); if (n) nums.add(n); }
    for (const tie of record?.ties ?? []) { const n = tie.revealedAt ? clock(tie.revealedAt) : null; if (n) nums.add(n); }
    return [...nums].sort((a, b) => a - b);
  };
  /**
   * The model as it stood at the end of session `n` (pure): faces first met later are left out, ties told later are left out (the
   * GM's untold ties by when they were made), met-together threads only between faces both there. `fresh` holds that night's.
   */
  L.webAsOf = (model, record, n, { clock } = {}) => {
    if (!n || typeof clock !== "function") return { model, fresh: null };
    const firstOf = (k) => { const ms = record?.subjects?.[k]?.met?.meetings ?? []; const ns = ms.map((m) => clock(m.at)).filter(Boolean); return ns.length ? Math.min(...ns) : null; };
    const faces = new Set(), freshFaces = new Set();
    for (const node of model.nodes) {
      if (node.kind) continue;
      const f = firstOf(node.key);
      if (f === null || f <= n) faces.add(node.key);
      if (f === n) freshFaces.add(node.key);
    }
    const tieAt = (th) => { const tie = (record?.ties ?? []).find((x) => L.tieKey(x.a, x.b) === th.id); return tie ? clock(tie.revealedAt ?? tie.at) : null; };
    const freshTies = new Set();
    const threads = model.threads.filter((th) => {
      if (!faces.has(th.a) || !faces.has(th.b)) return false;
      if (th.kind !== "bond") return th.kind === "met";
      const s = tieAt(th);
      if (s === n) freshTies.add(th.id);
      return s === null || s <= n;
    });
    return { model: { nodes: model.nodes.filter((x) => !x.kind && faces.has(x.key)), threads }, fresh: { faces: freshFaces, ties: freshTies } };
  };
  /** One line for the night replayed: faces met and ties learned that session (pure). */
  L.webNightLine = (asOf, model, { n, t = (k) => k } = {}) => {
    if (!asOf?.fresh) return "";
    const name = (k) => model.nodes.find((x) => x.key === k)?.name ?? "";
    const faces = [...asOf.fresh.faces].map(name).filter(Boolean);
    const ties = asOf.model.threads.filter((th) => asOf.fresh.ties.has(th.id)).map((th) => `${name(th.a)} – ${name(th.b)}`);
    const parts = [faces.length ? t("LOREKEEPER.WebReplay.Met", { names: faces.slice(0, 4).join(", ") + (faces.length > 4 ? ` +${faces.length - 4}` : "") }) : "",
      ties.length ? t("LOREKEEPER.WebReplay.Learned", { ties: ties.slice(0, 3).join(", ") + (ties.length > 3 ? ` +${ties.length - 3}` : "") }) : ""].filter(Boolean);
    return `${t("LOREKEEPER.WebReplay.Session", { n })}: ${parts.join(" · ") || t("LOREKEEPER.WebReplay.Quiet")}`;
  };

  // The Web shifts (6A): ties that what happened tonight may have changed.
  const DEAD = new Set(["dead", "slain", "killed", "fallen"]);
  /**
   * Suggested shifts after a session (pure): a face that died tonight changes every tie to it (kin and the beloved mourn, the
   * sworn lose their lord, rivals and enemies outlive them); a face whose standing toward the party moved far tonight is noted for
   * the faces sworn to or kin of it. Each { id, a, b, words, bond, why, tick }.
   */
  L.webShiftSuggestions = (record, { since = 0, until = Date.now(), t = (k) => k } = {}) => {
    const inSpan = (at) => { const ms = Date.parse(at ?? ""); return ms > since && ms <= until; };
    const out = [];
    const name = (k) => record?.subjects?.[k]?.mask?.realName || record?.subjects?.[k]?.name || "";
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      const died = e?.fate && DEAD.has(String(e.fate.kind ?? "").toLowerCase()) && (inSpan(e.fateAt ?? e.fate.at) || (!(e.fateAt ?? e.fate.at) && (e.befell ?? []).some((b) => inSpan(b.at))));
      const moved = (e?.standingLog ?? []).filter((x) => inSpan(x.at));
      const swing = moved.length ? (moved.at(-1).to - moved[0].from) : 0;
      for (const tie of record?.ties ?? []) {
        if (tie.a !== key && tie.b !== key) continue;
        if ((tie.was ?? []).some((w) => inSpan(w.at))) continue;
        const other = tie.a === key ? tie.b : tie.a;
        if (died) {
          const kind = tie.bond ?? "";
          const words = ["kin", "beloved"].includes(kind) ? t("LOREKEEPER.WebShift.Mourns", { name: name(key) }) : kind === "sworn" ? t("LOREKEEPER.WebShift.Lost", { name: name(key) })
            : ["rival", "enemy"].includes(kind) ? t("LOREKEEPER.WebShift.Outlived", { name: name(key) }) : t("LOREKEEPER.WebShift.Knew", { name: name(key) });
          out.push({ id: `${L.tieKey(tie.a, tie.b)}|dead`, a: tie.a, b: tie.b, from: other, words, bond: tie.bond ?? "", was: tie.label ?? "", why: t("LOREKEEPER.WebShift.WhyDied", { name: name(key) }), tick: true });
        } else if (Math.abs(swing) >= 2 && ["kin", "sworn", "ally"].includes(tie.bond)) {
          const words = t(swing > 0 ? "LOREKEEPER.WebShift.Warmer" : "LOREKEEPER.WebShift.Colder", { name: name(key), other: name(other) });
          out.push({ id: `${L.tieKey(tie.a, tie.b)}|swing`, a: tie.a, b: tie.b, from: null, words, bond: tie.bond ?? "", was: tie.label ?? "", why: t(swing > 0 ? "LOREKEEPER.WebShift.WhyWarmer" : "LOREKEEPER.WebShift.WhyColder", { name: name(key) }), tick: false });
        }
      }
    }
    const seen = new Set();
    return out.filter((s) => (seen.has(s.id) ? false : seen.add(s.id)));
  };
  /** The ties a read of `key` could turn up (pure): untold, not kept hidden by the GM, both faces met. At most three, kin and oaths first. */
  L.earnedTieChoices = (record, key) => {
    const rank = { sworn: 0, kin: 1, beloved: 2, enemy: 3, rival: 4, ally: 5 };
    return (record?.ties ?? []).filter((x) => (x.a === key || x.b === key) && !x.revealed && !x.keepHidden && L.canRevealTie(record, x.a, x.b))
      .sort((p, q) => (rank[p.bond] ?? 9) - (rank[q.bond] ?? 9)).slice(0, 3);
  };
  /** The GM's card (pure): each tie with Tell the party, Tell as a rumour and Keep hidden. */
  L.earnedCardHtml = ({ name = "", character = "", band = "learned", rows = [] } = {}, { t = (k) => k } = {}) => {
    const e = L.escape;
    return `<div class="lk-truth lk-earned-card"><p class="lk-truth-ask">${e(t("LOREKEEPER.Earned.Head", { character, name, band: t(`LOREKEEPER.Tier.${band}`) }))}</p><p>${e(t("LOREKEEPER.Earned.Intro"))}</p>`
      + rows.map((r) => r.done ? `<div class="lk-earned-row done"><p>${e(r.done)}</p></div>` : `<div class="lk-earned-row bond-${e(r.bond || "none")}"><p>${e(r.line)}</p><div class="lk-truth-picks"><button type="button" data-lk-earned="tell" data-id="${e(r.id)}">${e(t("LOREKEEPER.Earned.Tell"))}</button><button type="button" data-lk-earned="rumour" data-id="${e(r.id)}">${e(t("LOREKEEPER.Heard.AsRumour"))}</button><button type="button" data-lk-earned="keep" data-id="${e(r.id)}">${e(t("LOREKEEPER.Earned.Keep"))}</button></div></div>`).join("")
      + `</div>`;
  };
  /** The Web shifts, as a step of the session's wrap-up (1.7.0, 6A; pure): each suggestion a tick, its new words to change, why. */
  L.webShiftHtml = (rows = [], { applied = null, t = (k) => k, name = (k) => k } = {}) => {
    const e = L.escape;
    const head = `<h4>${e(t("LOREKEEPER.WebShift.Head"))}</h4>`;
    if (applied !== null) return `${head}<p class="lk-muted">${e(t("LOREKEEPER.WebShift.Applied", { n: applied }))}</p>`;
    if (!rows.length) return "";
    return `${head}<p class="lk-muted">${e(t("LOREKEEPER.WebShift.Intro"))}</p><div class="lk-shift-rows">`
      + rows.map((r) => `<div class="lk-shift-row" data-shift="${e(r.id)}"><label class="lk-check"><input type="checkbox" data-lk-shift-tick${r.tick ? " checked" : ""} /> <b>${e(name(r.a))} – ${e(name(r.b))}</b></label>`
        + (r.was ? `<p class="lk-shift-was"><span class="lk-muted">${e(t("LOREKEEPER.WebShift.Was"))}</span> <s>${e(r.was)}</s></p>` : "")
        + `<input type="text" data-lk-shift-words value="${e(r.words)}" maxlength="140" /><p class="lk-muted lk-shift-why">${e(r.why)}</p></div>`).join("")
      + `</div><div class="lk-draft-actions"><button type="button" data-action="wrapShift"><i class="fa-solid fa-diagram-project"></i> ${e(t("LOREKEEPER.WebShift.Apply", { n: rows.filter((r) => r.tick).length }))}</button></div>`;
  };
  /** A rumour's card (pure): its words, where and how it was heard; for the GM, Confirm and Deny. Every word escaped. */
  L.heardCardHtml = (h, { aName = "", bName = "", isGM = false, t = (k) => k } = {}) => {
    const e = L.escape;
    const where = [h.where, h.source].filter(Boolean).join(", ");
    return `<div class="lk-wc-head lk-heard-head"><span class="lk-heard-q" aria-hidden="true">?</span><b>${e(aName)}</b> <span>${e(t("LOREKEEPER.WebEdit.And"))}</span> <b>${e(bName)}</b><button type="button" class="lk-wc-x" data-action="heardClose" aria-label="${e(t("LOREKEEPER.WebEdit.Close"))}">&times;</button></div>`
      + `<p class="lk-heard-words">“${e(h.label ?? h.words ?? "")}”</p>`
      + `<p class="lk-muted">${e(t("LOREKEEPER.Heard.NotSure"))}${where ? ` · ${e(t("LOREKEEPER.Heard.Where", { where }))}` : ""}</p>`
      + (isGM ? `<div class="lk-wc-foot"><button type="button" class="lk-wc-rm" data-action="heardDeny" data-id="${e(h.id)}">${e(t("LOREKEEPER.Heard.Deny"))}</button><button type="button" class="lk-wc-done" data-action="heardConfirm" data-id="${e(h.id)}">${e(t("LOREKEEPER.Heard.Confirm"))}</button></div>` : "");
  };
  /** Who do we know who… drawn (pure): the box, then each face with why it fits and how it stands. */
  L.whoHtml = (rows, { query = "", t = (k) => k } = {}) => {
    const e = L.escape;
    const list = !String(query).trim() ? "" : rows.length ? `<ol class="lk-who-list">${rows.map((r) => `<li><button type="button" class="lk-who-face" data-action="whoFace" data-key="${e(r.key)}"><b>${e(r.name)}</b>${r.why ? `<span>${e(r.why)}</span>` : ""}</button>${r.standingLabel ? `<span class="lk-who-stand lk-standing-${e(r.standing)}">${e(r.standingLabel)}</span>` : ""}</li>`).join("")}</ol>`
      : `<p class="lk-muted">${e(t("LOREKEEPER.Who.None"))}</p>`;
    return `<div class="lk-who"><h3>${e(t("LOREKEEPER.Who.Title"))}<button type="button" class="lk-wc-x" data-action="whoOpen" aria-label="${e(t("LOREKEEPER.WebEdit.Close"))}">&times;</button></h3><input type="search" class="lk-who-input" value="${e(query)}" placeholder="${e(t("LOREKEEPER.Who.Placeholder"))}" autocomplete="off" />${list}</div>`;
  };
  /** The replay chips (pure): a chip a session, then Now; the line for the night picked. */
  L.webReplayHtml = (sessions, { at = null, line = "", t = (k) => k } = {}) => {
    const e = L.escape;
    const chip = (n, label) => `<button type="button" class="lk-replay-chip${(at ?? null) === n ? " on" : ""}" data-action="replayAt" data-n="${n ?? ""}" aria-pressed="${(at ?? null) === n}">${e(label)}</button>`;
    return `<div class="lk-replay-chips">${sessions.map((n) => chip(n, String(n))).join("")}${chip(null, t("LOREKEEPER.WebReplay.Now"))}</div>${line ? `<p class="lk-replay-line">${e(line)}</p>` : ""}`;
  };
  /** A shift applied (pure): the tie takes the new words (and kind), the old ones kept under `was` so the Web can strike them. */
  L.applyWebShift = (record, shift, { at = new Date().toISOString() } = {}) => {
    const key = L.tieKey(shift.a, shift.b);
    const at0 = (record?.ties ?? []).findIndex((x) => L.tieKey(x.a, x.b) === key);
    if (at0 < 0) return record;
    const next = structuredClone(record);
    const tie = next.ties[at0];
    tie.was = [...(tie.was ?? []), { label: tie.label ?? "", bond: tie.bond ?? "", at }].slice(-6);
    tie.label = String(shift.words ?? "").trim().slice(0, 140) || tie.label;
    if (shift.bond !== undefined && L.BOND_KINDS.includes(shift.bond)) tie.bond = shift.bond;
    tie.shiftedAt = at;
    return next;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/web-model.js");
