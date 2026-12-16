globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The cast (1.10.0, the owner's picks D1A, D2A, D3A, D6A, D7A, with D4 what is missing, D5 several at once and D8 their
// story): the Dramatis Personae in a window of its own. Pure: the rows a GM scans, the plate and tabs of one character,
// the truth beside what the party knows, what each still lacks, their story so far, the card to play them from, and
// tonight's personas. The world side (cast-book-world.js) hands in the record, the pages and the lore.
(() => {
  const L = globalThis.Lorekeeper;

  const esc = (s) => L.escape(String(s ?? ""));
  const FACE_KINDS = ["People", "Beasts"];
  const TIER = { common: "LOREKEEPER.Tier.common", learned: "LOREKEEPER.Tier.learned", secret: "LOREKEEPER.Tier.secret" };
  const realOf = (e) => (e?.mask?.masked ? (e.mask.realName || e.name) : e?.name) || "";
  const artOf = (e) => { const src = e?.mask?.realImg || e?.img || null; return src && !L.isDefaultArt(src) ? src : null; };
  const norm = (s) => L.normName(s);
  const knownSet = (held) => new Set((held?.text ?? []).flatMap((l) => L.clueSentences(l)).map(norm));
  const touches = (x, key) => x.a === key || x.b === key;
  const timeOf = (at) => Date.parse(at ?? "") || 0;

  // ---- D4: what a character still lacks ----
  /** What a gap is called on a row, and what its button on the plate says. */
  const GAP_WORDS = {
    portrait: ["LOREKEEPER.CastBook.Gap.portrait", "LOREKEEPER.CastBook.Fix.portrait"],
    profile: ["LOREKEEPER.CastBook.Gap.profile", "LOREKEEPER.CastBook.Fix.profile"],
    lines: ["LOREKEEPER.CastBook.Gap.lines", "LOREKEEPER.CastBook.Fix.lines"],
    lore: ["LOREKEEPER.CastBook.Gap.lore", "LOREKEEPER.CastBook.Fix.lore"],
    ties: ["LOREKEEPER.CastBook.Gap.ties", "LOREKEEPER.CastBook.Fix.ties"],
    chapter: ["LOREKEEPER.CastBook.Gap.chapter", "LOREKEEPER.CastBook.Fix.chapter"]
  };
  L.CAST_GAPS = Object.freeze(Object.keys(GAP_WORDS));
  /**
   * What one character lacks, in the order a GM would fill it: a portrait, the profile's core sections, lines to say, lore the party
   * could learn (only when `lore` is handed in: it is read from the pages), ties, a chapter. An extra lacks nothing, and a
   * plain stat block (a wolf, a guard) only a portrait and lore.
   * @returns {Array<{id, label, fix, n?}>}
   */
  L.castGaps = (record, key, { sections = {}, lore = null, t = (k) => k } = {}) => {
    const e = record?.subjects?.[key];
    if (!e || e.extra) return [];
    const plain = !!L.plainFace?.(record, key);
    const out = [];
    const add = (id, data = {}) => out.push({ id, label: t(GAP_WORDS[id][0], data), fix: t(GAP_WORDS[id][1], data), ...data });
    if (!artOf(e)) add("portrait");
    if (!plain) {
      // The profile's core only (found live on Raiders: Tells and Heart, which have a tool of their own, called 57 of 79 unfinished).
      const left = L.CORE_SECTIONS.filter((s) => !String(sections?.[s] ?? "").trim()).length;
      if (left) add("profile", { n: left });
      if (!L.quotesOf(e).length) add("lines");
    }
    if (lore) {
      const empty = L.BANDS.filter((b) => !(lore[b] ?? []).length);
      if (empty.length) add("lore", { bands: empty.map((b) => t(TIER[b])).join(", ") });
    }
    if (!plain) {
      if (!(record.ties ?? []).some((x) => touches(x, key))) add("ties");
      if (!e.chapter) add("chapter");
    }
    return out;
  };

  // ---- D2A: a cast you can scan ----
  L.CAST_FILTERS = Object.freeze(["tonight", "all", "met", "unmet", "masked", "gaps", "extras"]);
  /** How the rows are ordered inside a group (1.11.0). */
  L.CAST_SORTS = Object.freeze(["name", "recent", "unknown", "missing"]);
  const SORT_WORDS = { name: "LOREKEEPER.CastBook.Sort.name", recent: "LOREKEEPER.CastBook.Sort.recent", unknown: "LOREKEEPER.CastBook.Sort.unknown", missing: "LOREKEEPER.CastBook.Sort.missing" };
  const FILTER_WORDS = { tonight: "LOREKEEPER.CastBook.Filter.tonight", all: "LOREKEEPER.CastBook.Filter.all", met: "LOREKEEPER.CastBook.Filter.met", unmet: "LOREKEEPER.CastBook.Filter.unmet",
    masked: "LOREKEEPER.CastBook.Filter.masked", gaps: "LOREKEEPER.CastBook.Filter.gaps", extras: "LOREKEEPER.CastBook.Filter.extras" };
  const passes = (row, filter) => (filter === "tonight" ? row.here || row.near : filter === "extras" ? row.extra : row.extra ? false
    : filter === "met" ? row.met > 0 : filter === "unmet" ? row.met === 0 : filter === "masked" ? row.masked : filter === "gaps" ? row.gaps.length > 0 : true);
  /**
   * Every character as a row under its chapter (Elsewhere last): portrait, the bands the party holds as seals, and what
   * is still missing. A chip narrows the list (extras only under their own chip), the find box matches any of a
   * character's names, and `picked` are the ticked rows, for changing several at once.
   * `sectionsOf(key)` gives a character's written profile sections; `loreOf(key)` its lore by band, or null while unread.
   */
  L.castListModel = (record, { query = "", filter = "all", selected = null, picked = [], sectionsOf = () => ({}), loreOf = () => null, t = (k) => k, sort = "name", tonight = null } = {}) => {
    // Tonight (1.11.0, TA): who stands on the scene in play, then the rest of the current chapter.
    const here = new Set(tonight?.scene ?? []), nearChapter = String(tonight?.chapter ?? "");
    const order2 = L.CAST_SORTS.includes(sort) ? sort : "name";
    const subjects = record?.subjects ?? {};
    const want = L.CAST_FILTERS.includes(filter) ? filter : "all";
    const q = norm(query), ticked = new Set(picked);
    const all = [];
    for (const [key, e] of Object.entries(subjects)) {
      if (!e || !FACE_KINDS.includes(e.kind ?? "People")) continue;
      const name = realOf(e), met = e.met?.count ?? 0, masked = !!e.mask?.masked && !e.mask.revealed;
      const gaps = L.castGaps(record, key, { sections: sectionsOf(key) ?? {}, lore: loreOf(key), t });
      const standing = L.standingOf(e);
      const sub = [masked ? t("LOREKEEPER.Dramatis.As", { alias: e.mask.alias ?? "" }) : "", met ? t("LOREKEEPER.Dramatis.Met", { count: met }) : t("LOREKEEPER.Dramatis.NotMet"),
        met && standing ? t(`LOREKEEPER.StandingLow.${L.standingWord(standing)}`) : ""].filter(Boolean).join(" · ");
      all.push({ key, name, img: artOf(e), chapter: String(e.chapter ?? ""), sub, met, masked, extra: !!e.extra, gaps,
        seals: L.BANDS.map((b) => ({ band: b, on: !!e.bands?.[b], label: t(TIER[b]) })),
        miss: gaps.map((g) => g.label).join(" · "), on: key === selected, picked: ticked.has(key),
        found: !q || L.allFaceNames(e).some((n) => norm(n).includes(q)),
        here: here.has(key), near: !e.extra && !!nearChapter && String(e.chapter ?? "") === nearChapter && !here.has(key),
        lastAt: timeOf(e.met?.last?.at ?? e.met?.first?.at), held: L.BANDS.filter((b) => e.bands?.[b]).length });
    }
    const chips = L.CAST_FILTERS.map((id) => ({ id, label: t(FILTER_WORDS[id]), count: all.filter((r) => passes(r, id)).length, on: id === want }));
    const shown = all.filter((r) => r.found && passes(r, want));
    const byName = (a, b) => a.name.localeCompare(b.name);
    const sorter = order2 === "recent" ? (a, b) => b.lastAt - a.lastAt || byName(a, b)
      : order2 === "unknown" ? (a, b) => Number(b.met > 0) - Number(a.met > 0) || a.held - b.held || byName(a, b)
        : order2 === "missing" ? (a, b) => b.gaps.length - a.gaps.length || byName(a, b) : byName;
    let groups;
    if (want === "tonight") {
      groups = [{ label: t("LOREKEEPER.CastBook.OnScene"), rows: shown.filter((r) => r.here).sort(sorter) },
        { label: t("LOREKEEPER.CastBook.AlsoIn", { chapter: nearChapter }), rows: shown.filter((r) => !r.here).sort(sorter) }].filter((g) => g.rows.length);
    } else {
      const byChapter = new Map();
      for (const r of shown) { if (!byChapter.has(r.chapter)) byChapter.set(r.chapter, []); byChapter.get(r.chapter).push(r); }
      const order = [...[...byChapter.keys()].filter(Boolean).sort(L.chapterSort), ...(byChapter.has("") ? [""] : [])];
      groups = order.map((ch) => ({ label: ch || t("LOREKEEPER.Faces.Elsewhere"), rows: byChapter.get(ch).sort(sorter) }));
    }
    const pickedKeys = [...ticked].filter((k) => subjects[k]);
    return { sort: order2, sorts: L.CAST_SORTS.map((id) => ({ id, label: t(SORT_WORDS[id]), on: id === order2 })), query: String(query ?? ""), filter: want, chips, groups, shown: shown.length, total: all.length, picked: pickedKeys,
      chapters: L.chaptersOf(record), factions: (record?.factions ?? []).map((f) => ({ id: f.id, name: f.name })) };
  };
  const portrait = (r, cls) => (r.img ? `<img class="${cls}" src="${esc(r.img)}" alt="" />` : `<span class="${cls} lk-cast-noart">${esc(L.initialsOf(r.name))}</span>`);
  /** The list drawn: find, chips, the bar for several at once when any are ticked, then a row a character. */
  L.castListHtml = (model, { t = (k) => k } = {}) => {
    const chips = model.chips.map((c) => `<button type="button" class="lk-cast-chip${c.on ? " on" : ""}" data-action="castFilter" data-filter="${esc(c.id)}"${c.on ? ' aria-pressed="true"' : ""}>${esc(c.label)} <small>${c.count}</small></button>`).join("");
    const n = model.picked.length;
    const bulk = !n ? "" : `<div class="lk-cast-bulk" role="group" aria-label="${esc(t("LOREKEEPER.CastBook.Bulk.Head", { n }))}"><b>${esc(t("LOREKEEPER.CastBook.Bulk.Head", { n }))}</b>`
      + `<select data-cast-bulk="chapter" aria-label="${esc(t("LOREKEEPER.CastBook.Bulk.Chapter"))}"><option value="">${esc(t("LOREKEEPER.CastBook.Bulk.Chapter"))}</option>${model.chapters.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("")}<option value="__elsewhere">${esc(t("LOREKEEPER.Faces.Elsewhere"))}</option></select>`
      + (model.factions.length ? `<select data-cast-bulk="faction" aria-label="${esc(t("LOREKEEPER.CastBook.Bulk.Faction"))}"><option value="">${esc(t("LOREKEEPER.CastBook.Bulk.Faction"))}</option>${model.factions.map((f) => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join("")}</select>` : "")
      + `<button type="button" data-action="castBulk" data-what="extra">${esc(t("LOREKEEPER.CastBook.Bulk.Extra"))}</button>`
      + `<button type="button" data-action="castBulk" data-what="notExtra">${esc(t("LOREKEEPER.CastBook.Bulk.NotExtra"))}</button>`
      + `<button type="button" data-action="castBulk" data-what="mask">${esc(t("LOREKEEPER.CastBook.Bulk.Mask"))}</button>`
      + `<button type="button" class="lk-link-button" data-action="castBulkClear">${esc(t("LOREKEEPER.CastBook.Bulk.Clear"))}</button></div>`;
    const row = (r) => `<div class="lk-cast-row${r.on ? " on" : ""}${r.met ? "" : " unmet"}${r.extra ? " extra" : ""}">`
      + `<input type="checkbox" data-cast-pick="${esc(r.key)}"${r.picked ? " checked" : ""} aria-label="${esc(t("LOREKEEPER.CastBook.Bulk.Tick", { name: r.name }))}" />`
      + `<button type="button" class="lk-cast-open" data-action="castPick" data-key="${esc(r.key)}"${r.on ? ' aria-current="true"' : ""}>${portrait(r, "lk-cast-port")}`
      + `<span class="lk-cast-who"><b>${esc(r.name)}</b><small>${esc(r.sub)}</small>${r.miss ? `<small class="lk-cast-miss">${esc(r.miss)}</small>` : ""}</span>`
      + `<span class="lk-cast-seals" aria-label="${esc(r.seals.filter((s) => s.on).map((s) => s.label).join(", ") || t("LOREKEEPER.CastBook.NoBands"))}">${r.seals.map((s) => `<i class="lk-cast-seal lk-cast-seal-${s.band}${s.on ? " on" : ""}" title="${esc(s.label)}"></i>`).join("")}</span></button></div>`;
    const rows = model.groups.length ? model.groups.map((g) => `<h5>${esc(g.label)} <small>${g.rows.length}</small></h5>${g.rows.map(row).join("")}`).join("")
      : `<p class="lk-muted">${esc(t(model.filter === "tonight" && model.total ? "LOREKEEPER.CastBook.NoneTonight" : model.total ? "LOREKEEPER.CastBook.NoneShown" : "LOREKEEPER.CastBook.NoneYet"))}</p>`;
    const sort = `<label class="lk-cast-sort"><span>${esc(t("LOREKEEPER.CastBook.Sort.Label"))}</span><select data-cast-sort aria-label="${esc(t("LOREKEEPER.CastBook.Sort.Label"))}">${(model.sorts ?? []).map((x) => `<option value="${esc(x.id)}"${x.on ? " selected" : ""}>${esc(x.label)}</option>`).join("")}</select></label>`;
    return `<div class="lk-cast-list"><input type="search" class="lk-cast-find" data-cast-find value="${esc(model.query)}" placeholder="${esc(t("LOREKEEPER.Dramatis.Find"))}" aria-label="${esc(t("LOREKEEPER.Dramatis.Find"))}" />`
      + `<div class="lk-cast-chips">${chips}</div>${sort}${bulk}<div class="lk-cast-rows">${rows}</div></div>`;
  };

  // ---- D3A: the truth beside what the party knows ----
  /**
   * One character's truth, row by row, with what the party holds of it: their name (and the alias a mask shows), each
   * band of their lore a clue at a time (a whole band at a time in a world that learns band by band: `clueMode` off), and
   * their ties. `lore` is their lore by band as a roll would read it; null while it is being read.
   */
  L.castTruth = (record, key, { lore = null, clueMode = true, t = (k) => k } = {}) => {
    const e = record?.subjects?.[key];
    if (!e) return null;
    const masked = !!e.mask?.masked && !e.mask.revealed;
    const nameOf = (k) => realOf(record.subjects?.[k]) || k;
    const bands = L.BANDS.map((b) => {
      const held = e.bands?.[b] ?? null;
      const truth = clueMode ? (L.clueList(lore ?? {})[b] ?? []) : [...(lore?.[b] ?? [])];
      const kn = knownSet(held), whole = !!held && !held.partial;
      const has = (s) => (clueMode ? kn.has(norm(s)) : false);
      const items = truth.map((text, i) => ({ text, i, known: whole || has(text) }));
      // What the party holds that the pages no longer say (the GM's own edit, or lore rewritten since): theirs all the same.
      const kept = (held?.text ?? []).flatMap((l) => (clueMode ? L.clueSentences(l) : [l])).filter((s) => !truth.some((x) => norm(x) === norm(s))).map((text) => ({ text, i: -1, known: true, kept: true }));
      const all = [...items, ...kept];
      return { band: b, label: t(TIER[b]), items: all, known: all.filter((x) => x.known).length, total: all.length, private: !!held?.privateTo?.length,
        // A whole band told at once, where the world learns band by band.
        tellBand: !clueMode && !held && truth.length > 0 };
    });
    const ties = (record.ties ?? []).filter((x) => touches(x, key)).map((x) => {
      const other = x.a === key ? x.b : x.a;
      const words = String(x.label ?? "").trim() || (x.bond ? t(`LOREKEEPER.Bond.${x.bond}`) : "");
      return { a: x.a, b: x.b, other, otherName: nameOf(other), words, known: !!x.revealed, can: !x.revealed && L.canRevealTie(record, x.a, x.b) };
    }).sort((p, q) => p.otherName.localeCompare(q.otherName));
    const known = bands.reduce((n, b) => n + b.known, 0) + ties.filter((x) => x.known).length + (masked ? 0 : 1);
    const total = bands.reduce((n, b) => n + b.total, 0) + ties.length + 1;
    return { key, name: realOf(e), alias: masked ? String(e.mask.alias ?? "") : "", masked, met: e.met?.count ?? 0, bands, ties, known, total, reading: lore === null,
      noLore: lore !== null && !bands.some((b) => b.total) };
  };
  /** The two columns drawn: the truth left, what the party knows right, a Tell on what they have not learned. */
  L.castTruthHtml = (model, { t = (k) => k, tellTo = "all", players = [] } = {}) => {
    if (!model) return "";
    // Who a Tell reaches (1.11.0): everyone, one player alone, or the whole table as a rumour that marks nothing known.
    const to = tellTo === "rumour" || players.some((p) => p.id === tellTo) ? tellTo : "all";
    const whom = `<label class="lk-truth-to"><span>${esc(t("LOREKEEPER.CastBook.TellTo"))}</span><select data-cast-tellto aria-label="${esc(t("LOREKEEPER.CastBook.TellTo"))}">`
      + `<option value="all"${to === "all" ? " selected" : ""}>${esc(t("LOREKEEPER.CastBook.TellAll"))}</option>${players.map((p) => `<option value="${esc(p.id)}"${to === p.id ? " selected" : ""}>${esc(t("LOREKEEPER.CastBook.TellOne", { name: p.name }))}</option>`).join("")}`
      + `<option value="rumour"${to === "rumour" ? " selected" : ""}>${esc(t("LOREKEEPER.CastBook.TellRumour"))}</option></select>${to !== "all" && model.ties.length ? `<small class="lk-muted">${esc(t(to === "rumour" ? "LOREKEEPER.CastBook.TieRumour" : "LOREKEEPER.CastBook.TieAll"))}</small>` : ""}</label>`;
    const back = (data) => ` <button type="button" class="lk-link-button lk-truth-back" ${data} title="${esc(t("LOREKEEPER.CastBook.TakeBackHint"))}">${esc(t("LOREKEEPER.CastBook.TakeBack"))}</button>`;
    const tell = (data, label = "LOREKEEPER.CastBook.Tell") => `<button type="button" class="lk-truth-tell" ${data}>${esc(t(label))}</button>`;
    const pair = (left, right, cls = "") => `<div class="lk-truth-row${cls ? ` ${cls}` : ""}"><div class="lk-truth-mine">${left}</div><div class="lk-truth-theirs">${right}</div></div>`;
    const unknown = (word, button = "") => `<span class="lk-muted">${esc(t(word))}</span>${button}`;
    const out = [whom, `<div class="lk-truth-head"><b>${esc(t("LOREKEEPER.CastBook.Truth"))}</b><b>${esc(t("LOREKEEPER.CastBook.PartyKnows"))}</b></div>`];
    out.push(pair(`<small>${esc(t("LOREKEEPER.Dramatis.Name"))}</small> ${esc(model.name)}`,
      model.masked ? `${esc(model.alias)} ${tell('data-action="castReveal"', "LOREKEEPER.Faces.RevealDots")}` : model.met ? esc(model.name) : unknown("LOREKEEPER.Dramatis.NotMet")));
    if (model.reading) out.push(`<p class="lk-muted">${esc(t("LOREKEEPER.CastBook.Reading"))}</p>`);
    else if (model.noLore) out.push(`<p class="lk-muted">${esc(t("LOREKEEPER.CastBook.NoLore"))} <button type="button" data-action="castFix" data-gap="lore">${esc(t("LOREKEEPER.CastBook.Fix.lore"))}</button></p>`);
    for (const b of model.bands) {
      if (!b.total) continue;
      out.push(`<h5 class="lk-truth-band lk-truth-band-${b.band}">${esc(b.label)} <small>${esc(t("LOREKEEPER.CastBook.Of", { known: b.known, total: b.total }))}${b.private ? ` · ${esc(t("LOREKEEPER.CastBook.HeldByOne"))}` : ""}</small>`
        + (b.tellBand ? tell(`data-action="castTell" data-band="${b.band}" data-i="-1"`, "LOREKEEPER.CastBook.TellBand") : "") + "</h5>");
      for (const x of b.items) out.push(pair(`<em>${esc(x.text)}</em>`, x.known ? `<em>${esc(x.text)}</em>${back(`data-action="castTakeBack" data-band="${b.band}" data-text="${esc(x.text)}"`)}`
        : unknown("LOREKEEPER.CastBook.NotLearned", b.tellBand ? "" : tell(`data-action="castTell" data-band="${b.band}" data-i="${x.i}"`)), x.known ? "known" : "secret"));
    }
    if (model.ties.length) {
      out.push(`<h5 class="lk-truth-band">${esc(t("LOREKEEPER.CastBook.Tab.ties"))} <small>${esc(t("LOREKEEPER.CastBook.Of", { known: model.ties.filter((x) => x.known).length, total: model.ties.length }))}</small></h5>`);
      for (const x of model.ties) {
        const line = `<b>${esc(x.otherName)}</b>${x.words ? `: ${esc(x.words)}` : ""}`;
        out.push(pair(line, x.known ? line : unknown("LOREKEEPER.CastBook.NotTold", x.can ? tell(`data-action="castTellTie" data-a="${esc(x.a)}" data-b="${esc(x.b)}"`) : ` <small class="lk-muted">${esc(t("LOREKEEPER.CastBook.TieWaits"))}</small>`), x.known ? "known" : "secret"));
      }
    }
    out.push(`<p class="lk-truth-sum">${esc(t("LOREKEEPER.CastBook.Known", { known: model.known, total: model.total }))}</p>`);
    return `<div class="lk-truth">${out.join("")}</div>`;
  };

  // ---- D8: their story so far ----
  /**
   * One character's story, oldest first: each meeting, each line of what befell them, each band the party learned and
   * each read of them, every move of their standing, each tie told and their fate (an unmasking is a line of what befell them).
   * @returns {Array<{at, kind, text, when}>}
   */
  L.castStory = (record, key, { t = (k) => k, dates = null } = {}) => {
    const e = record?.subjects?.[key];
    if (!e) return [];
    const rows = [];
    const add = (kind, stamp, text) => { if (String(text ?? "").trim()) rows.push({ kind, at: stamp?.at ?? null, gameDate: stamp?.gameDate ?? null, text: String(text) }); };
    const befellAt = new Set((e.befell ?? []).map((b) => b.at).filter(Boolean));
    (e.met?.meetings ?? []).forEach((m, i) => { if (!befellAt.has(m.at)) add(i === 0 ? "first" : "met", m, L.meetingLine(m, t)); });
    for (const b of e.befell ?? []) add(L.isMeetingLine(b) ? "met" : "befell", b, b.text);
    for (const band of L.BANDS) {
      const x = e.bands?.[band];
      if (x?.at) add("learned", x, x.actor ? t("LOREKEEPER.CastBook.Story.LearnedBy", { band: t(TIER[band]), actor: x.actor }) : t("LOREKEEPER.CastBook.Story.Learned", { band: t(TIER[band]) }));
      const r = e.reads?.[band];
      if (r?.at) add("read", r, r.byName ? t("LOREKEEPER.CastBook.Story.ReadBy", { actor: r.byName }) : t("LOREKEEPER.CastBook.Story.Read"));
    }
    for (const s of e.standingLog ?? []) if (s?.at) add("standing", s, t("LOREKEEPER.CastBook.Story.Standing", { from: t(`LOREKEEPER.Standing.${L.standingWord(s.from)}`), to: t(`LOREKEEPER.StandingLow.${L.standingWord(s.to)}`) }));
    for (const x of record.ties ?? []) {
      if (!touches(x, key)) continue;
      const other = realOf(record.subjects?.[x.a === key ? x.b : x.a]);
      const words = String(x.label ?? "").trim() || (x.bond ? t(`LOREKEEPER.Bond.${x.bond}`) : "");
      if (x.revealed && x.revealedAt) add("tie", { at: x.revealedAt }, t("LOREKEEPER.CastBook.Story.Tie", { other, words }));
    }
    // An unmasking wrote its own line into what befell them, so it is here already.
    if (e.fate?.kind) add("fate", { at: e.fateAt ?? e.fate.at ?? null }, [t(`LOREKEEPER.Cork.Fate.${e.fate.kind}`), e.fate.note].filter(Boolean).join(": "));
    // Oldest first; a line with no date keeps its place at the end, as written.
    // One row a thing: a read of three bands at one moment is one read.
    const seen = new Set();
    return rows.filter((r) => { const id = `${r.kind}|${r.at}|${r.text}`; if (seen.has(id)) return false; seen.add(id); return true; }).map((r, i) => ({ ...r, i })).sort((a, b) => (timeOf(a.at) || Infinity) - (timeOf(b.at) || Infinity) || a.i - b.i)
      .map(({ i, ...r }) => ({ ...r, when: r.at || r.gameDate ? (L.dateWords?.(r, dates) ?? "") : "" }));
  };
  const STORY_ICON = { first: "fa-handshake", met: "fa-handshake", befell: "fa-feather", learned: "fa-scroll", read: "fa-eye", standing: "fa-scale-balanced", tie: "fa-link", fate: "fa-skull" };
  L.castStoryHtml = (rows = [], { t = (k) => k } = {}) => (rows.length
    ? `<ol class="lk-cast-story">${rows.map((r) => `<li class="lk-cast-story-${esc(r.kind)}"><i class="fa-solid ${STORY_ICON[r.kind] ?? "fa-circle"}" aria-hidden="true"></i><span>${r.when ? `<small>${esc(r.when)}</small> ` : ""}${esc(r.text)}</span></li>`).join("")}</ol>`
    : `<p class="lk-muted">${esc(t("LOREKEEPER.CastBook.Story.None"))}</p>`);

  // ---- D1A: one character on a plate, with tabs ----
  L.CAST_TABS = Object.freeze(["who", "know", "ties", "lines", "story"]);
  const TAB_WORDS = { who: "LOREKEEPER.CastBook.Tab.who", know: "LOREKEEPER.CastBook.Tab.know", ties: "LOREKEEPER.CastBook.Tab.ties", lines: "LOREKEEPER.CastBook.Tab.lines", story: "LOREKEEPER.CastBook.Tab.story" };
  /**
   * The picked character: the plate (portrait, name, where and how they stand, the seals, what is missing) and the open
   * tab. `face` is the editor's own model of them (L.dramatisEditorModel), so the settings and profile save as they always did.
   */
  L.castFaceModel = (record, key, { face = null, sections = {}, lore = null, tab = "who", clueMode = true, t = (k) => k, dates = null, bookLines = 0, bookAll = 0 } = {}) => {
    const e = record?.subjects?.[key];
    if (!e || !face) return null;
    const open = L.CAST_TABS.includes(tab) ? tab : "who";
    const met = e.met?.count ?? 0, standing = L.standingOf(e);
    const truth = L.castTruth(record, key, { lore, clueMode, t });
    const sub = [e.chapter || t("LOREKEEPER.Faces.Elsewhere"), met ? t("LOREKEEPER.Dramatis.Met", { count: met }) : t("LOREKEEPER.Dramatis.NotMet"),
      t(`LOREKEEPER.StandingLow.${L.standingWord(standing)}`)].join(" · ");
    const ties = truth.ties;
    return { key, name: realOf(e), img: artOf(e), sub, alias: truth.masked ? truth.alias : "", extra: !!e.extra,
      seals: L.BANDS.map((b) => ({ band: b, on: !!e.bands?.[b], label: t(TIER[b]) })),
      gaps: L.castGaps(record, key, { sections, lore, t }),
      // Tells and Heart have a tool of their own (1.11.0): offered quietly while either is unwritten, never counted as missing.
      tellsOwed: !e.extra && !L.plainFace?.(record, key) && L.CORE_SECTIONS.every((s) => String(sections?.[s] ?? "").trim()) && ["Tells", "Heart"].some((s) => !String(sections?.[s] ?? "").trim()),
      tabs: L.CAST_TABS.map((id) => ({ id, label: t(TAB_WORDS[id]), on: id === open,
        count: id === "know" ? t("LOREKEEPER.CastBook.Of", { known: truth.known, total: truth.total }) : id === "ties" ? String(ties.length) : id === "lines" ? String(L.quotesOf(e).length) : "" })),
      tab: open, face, truth, ties, lines: L.quotesOf(e), lineGroups: L.linesByUse(e, { t }), linesText: L.linesText(e, { t }), bookLines, bookAll, story: open === "story" ? L.castStory(record, key, { t, dates }) : [] };
  };
  /** The plate and the open tab drawn. `whoHtml` is the editor's own settings and profile (L.dramatisFieldsHtml). */
  L.castFaceHtml = (model, { t = (k) => k, saved = "", whoHtml = "", tellTo = "all", players = [] } = {}) => {
    if (!model) return `<div class="lk-cast-face"><p class="lk-muted">${esc(t("LOREKEEPER.CastBook.Pick"))}</p></div>`;
    const seals = model.seals.map((s) => `<span class="lk-cast-seal lk-cast-seal-${s.band}${s.on ? " on" : ""}" title="${esc(s.label)}">${esc(s.label)}</span>`).join("");
    const gaps = model.gaps.length
      ? `<div class="lk-cast-gaps"><small>${esc(t("LOREKEEPER.CastBook.Missing"))}</small>${model.gaps.map((g) => `<button type="button" class="lk-cast-gap" data-action="castFix" data-gap="${esc(g.id)}" title="${esc(g.label)}">${esc(g.fix)}</button>`).join("")}</div>`
      : model.extra ? "" : `<div class="lk-cast-gaps done"><small><i class="fa-solid fa-check" aria-hidden="true"></i> ${esc(t("LOREKEEPER.CastBook.Complete"))}</small></div>`;
    const tells = model.tellsOwed ? `<button type="button" class="lk-link-button lk-cast-tells" data-action="castTells">${esc(t("LOREKEEPER.CastBook.DraftTells"))}</button>` : "";
    // The pencil on the portrait (1.11.0, PA): the picture browser, and the picture chosen is theirs.
    const pencil = `<button type="button" class="lk-cast-pencil" data-action="castPortrait" title="${esc(t("LOREKEEPER.CastBook.PortraitHint"))}" aria-label="${esc(t("LOREKEEPER.CastBook.PortraitHint"))}"><i class="fa-solid fa-pencil" aria-hidden="true"></i></button>`;
    const plate = `<header class="lk-cast-plate"><span class="lk-cast-archwrap">${portrait(model, "lk-cast-arch")}${pencil}</span><div class="lk-cast-plate-words"><h3>${esc(model.name)}</h3>`
      + `<p class="lk-cast-sub">${esc(model.sub)}${model.alias ? ` · ${esc(t("LOREKEEPER.Dramatis.As", { alias: model.alias }))}` : ""}</p><div class="lk-cast-seals wide">${seals}</div>${gaps}${tells}</div>`
      + `<div class="lk-cast-acts"><button type="button" data-action="castPlay"><i class="fa-solid fa-comment-dots" aria-hidden="true"></i> ${esc(t("LOREKEEPER.PlayCard.Open"))}</button>`
      + `<button type="button" data-action="castDossier">${esc(t("LOREKEEPER.Dramatis.Dossier"))}</button><button type="button" data-action="castPage">${esc(t("LOREKEEPER.Dramatis.Page"))}</button></div></header>`;
    const tabs = `<nav class="lk-cast-tabs" role="tablist">${model.tabs.map((x) => `<button type="button" role="tab" class="${x.on ? "on" : ""}" aria-selected="${x.on ? "true" : "false"}" data-action="castTab" data-tab="${esc(x.id)}">${esc(x.label)}${x.count ? ` <small>${esc(x.count)}</small>` : ""}</button>`).join("")}</nav>`;
    let body = "";
    if (model.tab === "who") body = whoHtml;
    else if (model.tab === "know") body = L.castTruthHtml(model.truth, { t, tellTo, players });
    else if (model.tab === "ties") {
      body = (model.ties.length ? `<ul class="lk-cast-ties">${model.ties.map((x) => `<li><button type="button" class="lk-link-button" data-action="castPick" data-key="${esc(x.other)}">${esc(x.otherName)}</button>${x.words ? ` <span>${esc(x.words)}</span>` : ""}`
        + ` <small class="${x.known ? "lk-cast-told" : "lk-muted"}">${esc(t(x.known ? "LOREKEEPER.CastBook.TieKnown" : "LOREKEEPER.CastBook.NotTold"))}</small></li>`).join("")}</ul>` : `<p class="lk-muted">${esc(t("LOREKEEPER.CastBook.NoTies"))}</p>`)
        + `<p class="lk-cast-foot"><button type="button" data-action="castFix" data-gap="ties">${esc(t("LOREKEEPER.CastBook.Fix.ties"))}</button><button type="button" data-action="castWeb">${esc(t("LOREKEEPER.CastBook.OnWeb"))}</button></p>`;
    } else if (model.tab === "lines") {
      const say = (x) => `<li><em>\u201C${esc(x.text)}\u201D</em> <button type="button" data-action="castSay" data-i="${x.i}">${esc(t("LOREKEEPER.PlayCard.Say"))}</button></li>`;
      body = (model.lineGroups.length ? model.lineGroups.map((g) => `<h5 class="lk-cast-use">${esc(g.label)}</h5><ul class="lk-cast-lines">${g.lines.map(say).join("")}</ul>`).join("") : `<p class="lk-muted">${esc(t("LOREKEEPER.Lines.None"))}</p>`)
        // More lines (1.13.0): the book's, a draft with no AI, or your own AI; each is shown first and added beside what they have.
        + `<p class="lk-cast-foot lk-cast-more"><b>${esc(t("LOREKEEPER.Lines.More"))}</b>${model.bookLines ? `<button type="button" data-action="castLinesBook">${esc(t("LOREKEEPER.Lines.FromBook", { n: model.bookLines }))}</button>` : ""}`
        + `<button type="button" data-action="castLinesDraft">${esc(t("LOREKEEPER.Lines.Draft"))}</button><button type="button" data-action="castLinesAi">${esc(t("LOREKEEPER.Lines.Ai.Open"))}</button></p>`
        + `<label class="lk-dp-block"><span>${esc(t("LOREKEEPER.Dramatis.Lines"))}<small>${esc(t("LOREKEEPER.Lines.TextHint"))}</small></span><textarea data-lk-dp="lines" rows="7">${esc(model.linesText)}</textarea></label>`
        + (model.bookAll ? `<p class="lk-cast-foot"><button type="button" class="lk-link-button lk-cast-tells" data-action="castLinesBookAll">${esc(t("LOREKEEPER.Lines.BookAll", { n: model.bookAll }))}</button></p>` : "");
    } else body = L.castStoryHtml(model.story, { t });
    return `<div class="lk-cast-face" data-key="${esc(model.key)}">${plate}${tabs}${saved ? `<p class="lk-dp-saved" role="status">${esc(saved)}</p>` : ""}<div class="lk-cast-body lk-cast-body-${model.tab}" role="tabpanel">${body}</div></div>`;
  };

  // ---- 1.11.0: a clue taken back, a portrait set ----
  /**
   * One clue taken back from the party: gone from the band, which is then known in part; the band itself goes with its last
   * clue. The whisper already read stays in chat.
   */
  L.takeBackClue = (record, key, band, text) => {
    const held = record?.subjects?.[key]?.bands?.[band];
    const want = norm(text);
    if (!held || !want || !knownSet(held).has(want)) return record;
    const next = structuredClone(record);
    const h = next.subjects[key].bands[band];
    h.text = (h.text ?? []).map((line) => L.clueSentences(line).filter((s) => norm(s) !== want).join(" ")).filter((line) => line.trim());
    if (!h.text.length) delete next.subjects[key].bands[band]; else h.partial = true;
    // 1.66.1 (the owner: a tell taken back stayed on the combat tracker): its fight notes go as a tier's do.
    L.dropFightNotesAt?.(next.subjects[key], band);
    return next;
  };
  /** A character's picture set by the GM: the real one under a mask, and the one the players see when the mask shows the face. */
  L.setFaceImg = (record, key, src) => {
    const e = record?.subjects?.[key], path = String(src ?? "").trim();
    if (!e || !path) return record;
    if (e.mask?.masked ? e.mask.realImg === path : e.img === path) return record;
    const next = structuredClone(record);
    const f = next.subjects[key];
    if (f.mask?.masked) { f.mask.realImg = path; if (f.mask.showFace) f.img = path; } else { f.img = path; if (f.mask) f.mask.realImg = path; }
    return next;
  };

  // ---- D5: several at once ----
  /** The ticked characters a change would touch, and what it would do to each, said before it is done. */
  L.castBulkPlan = (record, keys = [], { what = "", value = "" } = {}) => {
    const subjects = record?.subjects ?? {};
    const rows = [];
    for (const key of keys) {
      const e = subjects[key];
      if (!e) continue;
      const masked = !!e.mask?.masked;
      const change = what === "chapter" ? String(e.chapter ?? "") !== value
        : what === "faction" ? !(e.factions ?? []).includes(value)
          : what === "extra" ? !e.extra : what === "notExtra" ? !!e.extra
            : what === "mask" ? !masked : false;
      if (change) rows.push({ key, name: realOf(e) });
    }
    return rows;
  };

  // ---- 1.13.0: more lines, sorted by use ----
  /** What a line is for: said on meeting, when pressed, when threatened, on parting. A line with no use is said any time. */
  L.LINE_USES = Object.freeze(["greeting", "pressed", "threatened", "parting"]);
  const USE_WORDS = { greeting: "LOREKEEPER.Lines.Use.greeting", pressed: "LOREKEEPER.Lines.Use.pressed", threatened: "LOREKEEPER.Lines.Use.threatened", parting: "LOREKEEPER.Lines.Use.parting", "": "LOREKEEPER.Lines.Use.any" };
  L.lineUseOf = (entry, line) => { const u = entry?.lineUses?.[norm(line)]; return L.LINE_USES.includes(u) ? u : ""; };
  /** A character's lines grouped by use, in the order of L.LINE_USES then any time; `i` is the line's place among L.quotesOf. */
  L.linesByUse = (entry, { t = (k) => k, lines = null } = {}) => {
    const all = (lines ?? L.quotesOf(entry)).map((text, i) => ({ text, i, use: L.lineUseOf(entry, text) }));
    return [...L.LINE_USES, ""].map((use) => ({ use, label: t(USE_WORDS[use]), lines: all.filter((x) => x.use === use) })).filter((g) => g.lines.length);
  };
  /** The lines as the GM types them: one a line, a use in front where it has one ("Greeting: Well met."). */
  L.linesText = (entry, { t = (k) => k } = {}) => L.quotesOf(entry).map((q) => { const u = L.lineUseOf(entry, q); return u ? `${t(USE_WORDS[u])}: ${q}` : q; }).join("\n");
  /**
   * Typed or pasted lines read back: one a line, the use taken from a word in front (in English or this language, any case,
   * with a bullet, a number or quotation marks around the line forgiven). The same line twice is kept once.
   * @returns {Array<{text, use}>}
   */
  L.parseLinesText = (text, { t = (k) => k } = {}) => {
    const names = new Map();
    for (const u of L.LINE_USES) { names.set(u, u); names.set(norm(t(USE_WORDS[u])), u); }
    const out = [], seen = new Set();
    for (const raw of String(text ?? "").split(/\r?\n/)) {
      let line = raw.trim().replace(/^(?:[-*•]|\d+[.)])\s*/, "");
      let use = "";
      const m = line.match(/^([\p{L} ]{3,24}?)\s*:\s*(.+)$/u);
      if (m && names.has(norm(m[1]))) { use = names.get(norm(m[1])); line = m[2]; }
      line = line.trim().replace(/^["“”']+|["“”']+$/g, "").trim();
      // A heading an AI puts first ("Here are the lines:") is no line (found live).
      if (!line || /:$/.test(line) || seen.has(norm(line))) continue;
      seen.add(norm(line));
      out.push({ text: line, use });
    }
    return out;
  };
  /** Each line's use kept on the character, by the line's own words; a line no longer there loses its use. */
  L.setLineUses = (record, key, list = []) => {
    const e = record?.subjects?.[key];
    if (!e) return record;
    const have = new Set(L.quotesOf(e).map(norm));
    const uses = Object.fromEntries((list ?? []).filter((x) => L.LINE_USES.includes(x.use) && have.has(norm(x.text))).map((x) => [norm(x.text), x.use]));
    if (JSON.stringify(uses) === JSON.stringify(e.lineUses ?? {})) return record;
    const next = structuredClone(record);
    if (Object.keys(uses).length) next.subjects[key].lineUses = uses; else delete next.subjects[key].lineUses;
    return next;
  };
  /** New lines added beside the ones they have: nothing they already say is changed, moved or said twice; a use is set only where there was none. */
  L.addLines = (record, key, lines = []) => {
    const e = record?.subjects?.[key];
    if (!e) return record;
    const had = L.quotesOf(e), have = new Set(had.map(norm));
    const fresh = [], uses = { ...(e.lineUses ?? {}) };
    for (const x of lines ?? []) {
      const text = String(x?.text ?? "").trim();
      if (!text) continue;
      if (!have.has(norm(text))) { have.add(norm(text)); fresh.push(text); }
      if (L.LINE_USES.includes(x.use) && !uses[norm(text)]) uses[norm(text)] = x.use;
    }
    if (!fresh.length && JSON.stringify(uses) === JSON.stringify(e.lineUses ?? {})) return record;
    const next = L.setQuotes(record, key, [...had, ...fresh]);
    if (Object.keys(uses).length) next.subjects[key].lineUses = uses;
    return next;
  };
  /** The lines a campaign's book writes for a character, by use. */
  L.bookLinesOf = (profile) => L.LINE_USES.flatMap((use) => [profile?.lines?.[use]].flat().filter((x) => String(x ?? "").trim()).map((text) => ({ use, text: String(text).trim() })));
  /** Which temper of the line bank fits a profile: the temper most of the words for how they feel and sound belong to; plain with none. */
  L.lineTemper = (sections = {}, bank = null) => {
    const words = `${sections?.Emotions ?? ""} ${L.clueSentences(sections?.Persona ?? "")[0] ?? ""}`.toLowerCase().match(/[a-z]+/g) ?? [];
    let best = "plain", most = 0;
    for (const [temper, list] of Object.entries(bank?.words ?? {})) {
      const set = new Set(list), n = words.filter((w) => set.has(w)).length;
      if (n > most) { most = n; best = temper; }
    }
    return best;
  };
  /**
   * Lines drafted for a character with no AI at hand: one for each use from the bank's lines for their temper, picked by
   * `seed` so the same press gives the same lines until `again` moves it on; never a line they already have.
   */
  L.draftLines = (sections = {}, { bank = null, seed = "", have = [], again = 0 } = {}) => {
    const temper = L.lineTemper(sections, bank);
    const had = new Set((have ?? []).map(norm));
    const rnd = L.seededRandom(`${seed}|lines|${again}`);
    const out = [];
    for (const use of L.LINE_USES) {
      const pool = [...(bank?.lines?.[temper]?.[use] ?? []), ...(temper === "plain" ? [] : [])].filter((x) => !had.has(norm(x)));
      if (!pool.length) continue;
      out.push({ use, text: pool[Math.floor(rnd() * pool.length) % pool.length] });
    }
    return { temper, lines: out };
  };
  /** What to hand an AI for one character's lines: who they are, how they sound, the lines they have, and the shape to answer in. */
  L.linesAiPrompt = ({ name = "", sections = {}, lines = [], campaign = "", t = (k) => k } = {}) => {
    const parts = [t("LOREKEEPER.Lines.Ai.Ask", { name, campaign: campaign || t("LOREKEEPER.Lines.Ai.AnyCampaign") })];
    for (const s of ["Persona", "Emotions", "Motivations", "Morale", "Relationships"]) if (String(sections?.[s] ?? "").trim()) parts.push(`${s}: ${String(sections[s]).trim()}`);
    if (lines.length) parts.push(`${t("LOREKEEPER.Lines.Ai.Have")}\n${lines.map((q) => `- ${q}`).join("\n")}`);
    parts.push(t("LOREKEEPER.Lines.Ai.Rules"));
    parts.push(L.LINE_USES.map((u) => `${t(USE_WORDS[u])}: ...`).join("\n"));
    return parts.join("\n\n");
  };
  /** The lines offered, each with a tick and a box to change it, under its use; a line they already have is left out. */
  L.linesReviewHtml = (proposals = [], { t = (k) => k, note = "" } = {}) => {
    if (!proposals.length) return `<p class="lk-muted">${esc(t("LOREKEEPER.Lines.NoneNew"))}</p>`;
    const rows = [...L.LINE_USES, ""].map((use) => {
      const list = proposals.map((x, i) => ({ ...x, i })).filter((x) => (L.LINE_USES.includes(x.use) ? x.use : "") === use);
      return list.length ? `<h5>${esc(t(USE_WORDS[use]))}</h5>${list.map((x) => `<label class="lk-lines-row"><input type="checkbox" name="line-on-${x.i}" checked /><input type="text" name="line-text-${x.i}" data-use="${esc(use)}" value="${esc(x.text)}" /></label>`).join("")}` : "";
    }).join("");
    return `<div class="lk-lines-review">${note ? `<p class="lk-muted">${esc(note)}</p>` : ""}${rows}<p class="lk-muted">${esc(t("LOREKEEPER.Lines.ReviewHint"))}</p></div>`;
  };
  /** The ticked lines read back from the review. */
  L.linesReviewPicked = (form, count = 0) => Array.from({ length: count }, (_, i) => ({ on: !!form?.elements?.[`line-on-${i}`]?.checked, text: String(form?.elements?.[`line-text-${i}`]?.value ?? "").trim(), use: form?.elements?.[`line-text-${i}`]?.dataset?.use ?? "" })).filter((x) => x.on && x.text).map(({ text, use }) => ({ text, use }));

  // ---- D6A, then 1.11.0 (G1A a tall card that scrolls, G2A voice first): a card to play them from ----
  /**
   * How they sound in at most three short words, for the chips at the top of the card: from the Persona's sentence about their
   * voice ("She speaks low and carefully"), then how they most often feel (Emotions), each word or pair as written.
   */
  L.voiceWords = (sections = {}, most = 3) => {
    const first = (text, re) => L.clueSentences(text ?? "").map((x) => String(x).trim()).find((x) => re.test(x) && !/^only\b/i.test(x) && !/^\(/.test(x)) ?? "";
    const listOf = (sentence, re) => {
      const m = sentence.match(re);
      if (!m) return [];
      return m[1].replace(/[.!?]+$/, "").split(/\s*,\s*(?:and\s+)?|\s+and\s+|\s*;\s*/i).map((w) => w.trim().replace(/^(?:a|an|the|very|often|most often)\s+/i, "")).filter((w) => w && w.split(/\s+/).length <= 2 && w.length <= 22);
    };
    const voice = listOf(first(sections?.Persona, /\b(?:speaks?|voice|talks?)\b/i), /\b(?:speaks?|talks?|voice is|voice,)\s+(?:in\s+(?:a|an)\s+)?(.+)$/i);
    const feel = listOf(first(sections?.Emotions, /\b(?:feels?|is|seems?)\b/i), /\b(?:feels?|seems?|is)\s+(.+)$/i);
    const out = [];
    for (const w of [...voice, ...feel]) if (!out.some((x) => x.toLowerCase() === w.toLowerCase())) out.push(w);
    return out.slice(0, most);
  };
  L.PLAY_PARTS = Object.freeze(["voice", "wants", "say", "tell", "keep", "party"]);
  const PART_WORDS = { voice: "LOREKEEPER.PlayCard.Voice", wants: "LOREKEEPER.PlayCard.Wants", say: "LOREKEEPER.PlayCard.Say", tell: "LOREKEEPER.PlayCard.Tell", keep: "LOREKEEPER.PlayCard.Keep", party: "LOREKEEPER.PlayCard.Party" };
  /**
   * The card beside a token: how they sound (three words, then the sentence), the one line to say first, what they want, every
   * line to say (shortest first), their tells, the one thing to keep back, and the party: how each hero stands with them and how
   * much the party knows. Built on the dossier's face in a hurry. Null with nothing to play from.
   */
  L.playCardModel = (record, key, { sections = {}, t = (k) => k, characters = [], use = null, said = null, remember = [] } = {}) => {
    const h = L.hurryModel(record, key, { sections, t, characters });
    if (!h) return null;
    const e = record.subjects[key];
    // 1.20.0: lines that remember come after the face's own, under a heading of their own.
    const own = L.quotesOf(e).sort((a, b) => a.length - b.length);
    const lines = [...own, ...(remember ?? []).map((r) => r.text).filter((x) => x && !own.includes(x))];
    const tells = L.clueSentences(sections?.Tells ?? "").map((s) => String(s).trim()).filter(Boolean);
    // 1.13.0: the big line is a greeting when they have one (the first thing said), else their shortest; the rest by use.
    // 1.20.0: the big line is the one this moment wants (a greeting, a threat, a parting), not yet said tonight.
    const fresh = (q) => !said || !said.has(q);
    const want = use === null || use === undefined ? "greeting" : use;
    const at = (test) => own.findIndex((q, i) => test(q, i) && fresh(q));
    const fits = (q) => [want, ""].includes(L.lineUseOf(e, q));
    const firstAt = Math.max(0, [at((q) => L.lineUseOf(e, q) === want), at((q) => L.lineUseOf(e, q) === ""), own.findIndex((q) => L.lineUseOf(e, q) === want), own.findIndex(fits), own.findIndex((q) => L.lineUseOf(e, q) === "greeting")].find((i) => i >= 0) ?? 0);
    const cc = L.clueCount?.(e) ?? null;
    return { key, name: h.name, img: artOf({ img: h.img }), alias: e.mask?.masked && !e.mask.revealed ? String(e.mask.alias ?? "") : "", speak: h.speak, voice: L.voiceWords(sections), want: h.want, lines, first: lines.length ? firstAt : -1,
      groups: [...L.linesByUse(e, { t, lines: own }).map((g) => ({ ...g, lines: g.lines.filter((x) => x.i !== firstAt) })).filter((g) => g.lines.length),
        ...(lines.length > own.length ? [{ use: "remember", label: t("LOREKEEPER.Lines.Use.remember"), lines: lines.slice(own.length).map((text, j) => ({ text, i: own.length + j, use: "remember" })) }] : [])],
      use: want,
      tell: tells.length ? L.hurryShort(tells[0], 14) : "", tells, keep: h.secret, standing: h.standing, heroes: h.heroes ?? [],
      seals: L.BANDS.map((b) => ({ band: b, on: !!e.bands?.[b], label: t(TIER[b]) })), knows: cc && cc.total ? { known: cc.known, total: cc.total } : null,
      met: e.met?.count ?? 0, empty: h.empty && !lines.length && !tells.length };
  };
  /** `said`: the lines already said tonight, ticked; `meet`: whether a line said counts as meeting them; `follow`: the card follows the token picked. */
  L.playCardHtml = (model, { t = (k) => k, persona = false, said = [], meet = true, follow = true } = {}) => {
    if (!model) return "";
    const head = `<header class="lk-play-head">${portrait(model, "lk-play-port")}<div><b>${esc(model.name)}</b>${model.alias ? `<small>${esc(t("LOREKEEPER.Dramatis.As", { alias: model.alias }))}</small>` : ""}`
      + `${persona ? "" : `<small>${esc(model.met ? t("LOREKEEPER.Dramatis.Met", { count: model.met }) : t("LOREKEEPER.Dramatis.NotMet"))}</small>`}</div>${persona ? "" : `<span class="lk-standing-pill lk-standing-${esc(model.standing.word)}">${esc(model.standing.label)}</span>`}</header>`;
    const foot = `<footer class="lk-play-foot"><label class="lk-play-opt" title="${esc(t("LOREKEEPER.PlayCard.FollowHint"))}"><input type="checkbox" data-play-opt="follow"${follow ? " checked" : ""} /> ${esc(t("LOREKEEPER.PlayCard.Follow"))}</label>`
      + (persona ? "" : `<label class="lk-play-opt" title="${esc(t("LOREKEEPER.PlayCard.MeetHint"))}"><input type="checkbox" data-play-opt="meet"${meet ? " checked" : ""} /> ${esc(t("LOREKEEPER.PlayCard.Meet"))}</label>`)
      + `<span class="lk-play-go"><button type="button" data-action="playDossier">${esc(t("LOREKEEPER.Dramatis.Dossier"))}</button>${persona ? "" : `<button type="button" data-action="playCast">${esc(t("LOREKEEPER.PlayCard.Cast"))}</button>`}</span></footer>`;
    if (model.empty) return `<div class="lk-play lk-play-tall">${head}<div class="lk-play-scroll"><p class="lk-muted">${esc(t("LOREKEEPER.PlayCard.Empty"))}</p></div>${foot}</div>`;
    const was = new Set(said);
    const line = (q, i, big = false) => `<button type="button" class="lk-play-line${big ? " big" : ""}${was.has(q) ? " said" : ""}" data-action="playSay" data-i="${i}" title="${esc(t(was.has(q) ? "LOREKEEPER.PlayCard.SaidHint" : "LOREKEEPER.PlayCard.SayHint"))}">“${esc(q)}”${was.has(q) ? ` <i class="fa-solid fa-check" aria-hidden="true"></i>` : ""}</button>`;
    const parts = {
      voice: (model.voice.length ? `<p class="lk-play-chips">${model.voice.map((w) => `<span class="lk-play-chip">${esc(w)}</span>`).join("")}</p>` : "")
        + (model.speak ? `<p class="lk-play-voice">${esc(model.speak)}</p>` : "") + (model.lines.length ? line(model.lines[model.first ?? 0], model.first ?? 0, true) : ""),
      wants: model.want ? `<p class="lk-play-big">${esc(model.want)}</p>` : "",
      say: (model.groups ?? []).map((g) => `${model.groups.length > 1 || g.use ? `<h5 class="lk-play-use">${esc(g.label)}</h5>` : ""}${g.lines.map((x) => line(x.text, x.i)).join("")}`).join(""),
      tell: model.tells.length ? `<ul class="lk-play-tells">${model.tells.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "",
      keep: model.keep ? `<p class="lk-play-big lk-play-keep">${esc(model.keep)}</p>` : "",
      party: persona ? "" : (model.heroes.length ? `<p class="lk-play-heroes">${model.heroes.map((x) => `<span class="lk-standing-pill lk-standing-${esc(x.word)}">${esc(x.short || x.name)} ${esc(x.label)}</span>`).join("")}</p>` : "")
        + `<p class="lk-play-knows"><span class="lk-cast-seals">${model.seals.map((x) => `<i class="lk-cast-seal lk-cast-seal-${x.band}${x.on ? " on" : ""}" title="${esc(x.label)}"></i>`).join("")}</span> ${esc(model.knows ? t("LOREKEEPER.PlayCard.Knows", model.knows) : t(model.seals.some((x) => x.on) ? "LOREKEEPER.PlayCard.KnowsSome" : "LOREKEEPER.PlayCard.KnowsNone"))}</p>`
    };
    const shown = L.PLAY_PARTS.filter((id) => parts[id]);
    const jump = `<nav class="lk-play-jump" aria-label="${esc(t("LOREKEEPER.PlayCard.Jump"))}">${shown.map((id) => `<button type="button" data-action="playJump" data-part="${id}" title="${esc(t(PART_WORDS[id]))}">${esc(String(t(PART_WORDS[id])).charAt(0).toUpperCase())}</button>`).join("")}</nav>`;
    const body = shown.map((id) => `<section class="lk-play-sec lk-play-sec-${id}" data-part="${id}"><h4>${esc(t(PART_WORDS[id]))}</h4>${parts[id]}</section>`).join("");
    return `<div class="lk-play lk-play-tall">${head}<div class="lk-play-mid"><div class="lk-play-scroll">${body}</div>${jump}</div>${foot}</div>`;
  };

  // ---- D7A: tonight's personas ----
  /**
   * The personas worth a decision as the night ends: rolled since the last session ended, or spoken as since then, or read
   * by the party and standing on the scene in play (found live: a prepared scene's twelve guards were all listed); never
   * one already made a character. Those the party read or heard come first, then by name; twelve at most.
   * @param {Array<{id, uuid, sceneId, scene, name, role, at, face, read, spoke}>} tokens
   */
  L.tonightPersonas = (tokens = [], { since = 0, sceneId = null, max = 12 } = {}) => (tokens ?? [])
    .filter((x) => x && !x.face && x.name && ((timeOf(x.at) && timeOf(x.at) >= Number(since || 0)) || x.spoke || (x.read && sceneId && x.sceneId === sceneId)))
    .sort((a, b) => Number(!!(b.read || b.spoke)) - Number(!!(a.read || a.spoke)) || String(a.name).localeCompare(String(b.name)))
    .slice(0, max)
    .map((x) => ({ id: x.id, uuid: x.uuid ?? x.id, name: String(x.name), role: String(x.role ?? ""), scene: String(x.scene ?? ""), read: !!x.read, spoke: !!x.spoke }));
  /** What the GM chose for each, read from the window: keep, go, or nothing (left on its token as it is). */
  L.personaChoices = (ids = [], valueOf = () => "") => Object.fromEntries((ids ?? []).map((id) => [id, valueOf(id)]).filter(([, v]) => v === "keep" || v === "go"));
  /** Settings keeps the door (1.10.0): how many characters there are, and the button that opens the cast. */
  L.castDoorHtml = (record, { t = (k) => k } = {}) => {
    const faces = Object.values(record?.subjects ?? {}).filter((e) => e && FACE_KINDS.includes(e.kind ?? "People"));
    const n = faces.filter((e) => !e.extra).length, extras = faces.length - n;
    return `<div class="lk-cast-door"><p>${esc(t("LOREKEEPER.CastBook.Door", { n, extras }))}</p><p><button type="button" class="lk-cast-door-go" data-lk="castOpen"><i class="fa-solid fa-masks-theater" aria-hidden="true"></i> ${esc(t("LOREKEEPER.CastBook.Open"))}</button></p>`
      + `<p class="lk-muted">${esc(t("LOREKEEPER.CastBook.DoorHint"))}</p></div>`;
  };
})();


(globalThis.LK_RAN ??= new Set()).add("scripts/cast-book.js");
