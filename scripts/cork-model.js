globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The corkboard (0.47.0): the Map as an investigation board. A column of pinned
// cards per place, strings for ties, faction tape, fate stamps, the party's
// suspicions as red yarn, and a replay by session day. `corkModel` decides what a
// viewer may see; it builds on `webModel`, so the board and the web never disagree.
(() => {
  const L = globalThis.Lorekeeper;
  const clone = (x) => structuredClone(x);
  L.FATES = ["dead", "missing", "imprisoned", "gone"];

  /** The day a meeting fell on, in the viewer's own calendar: one session. */
  const dayOf = (at) => { const d = new Date(at); if (Number.isNaN(d.getTime())) return null; return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

  /**
   * What one viewer sees of the board.
   * @param {object} record
   * @param {{isGM?: boolean, viewerId?: string|null, upTo?: number|null, t?: Function}} opts  upTo: the session (an index into `sessions`) to replay the board to
   * arrange: "place" (a row a place) or "faction" (a row a faction, 0.105.0). Replaying, a face met later
   * stays on the board greyed (`ghost`), one first met in that very session is `fresh`, and its pips, factions, strings and
   * marks are as they stood by the end of that session.
   */
  L.corkModel = (record, { isGM = false, viewerId = null, upTo = null, t = (k) => k, plain = null, dateMode = null, arrange = "place" } = {}) => {
    const web = L.webModel(record, { isGM, viewerId, plain });
    const people = web.nodes.filter((n) => !n.question && n.kind !== "question");
    const subjects = record?.subjects ?? {};
    // A faction the players know of (0.54.0): shown, or one membership of it learned by a roll.
    const factions = (record?.factions ?? []).filter((f) => isGM || L.factionKnown(record, f, viewerId));
    const factionById = new Map(factions.map((f) => [f.id, f]));
    // The sessions: every day the party met anyone this viewer can see.
    const days = new Set();
    for (const n of people) for (const m of subjects[n.key]?.met?.meetings ?? []) { const d = dayOf(m.at); if (d) days.add(d); }
    // Labelled as every other date is (0.49.0): by session, the real day left out, unless the GM chose real dates.
    // By session when dates read so (review, 0.49.0): a night past the viewer's midnight is one step, not two of one name.
    const dates = L.dateCtx(record, { t, mode: dateMode });
    const bySession = dates.mode !== "real" && (dates.clock.moments ?? []).length > 0;
    let sessions, onBoard, replay = false, inSpan = () => true, inThat = () => false, sessionOf = () => -1;
    if (bySession) {
      const nums = new Set();
      for (const n of people) for (const m of subjects[n.key]?.met?.meetings ?? []) { const s = dates.clock(m.at); if (s) nums.add(s); }
      sessions = [...nums].sort((a, b) => a - b).map((n, i) => ({ index: i, n, label: t("LOREKEEPER.Cork.SessionOnly", { n }) }));
      const upToN = upTo === null || upTo === undefined || !sessions[upTo] ? null : sessions[upTo].n;
      replay = upToN !== null;
      inSpan = (at) => upToN === null || !at || (dates.clock(at) ?? 0) <= upToN;
      inThat = (at) => upToN !== null && !!at && dates.clock(at) === upToN;
      sessionOf = (at) => { const n = at ? dates.clock(at) : null; return n ? sessions.findIndex((x) => x.n >= n) : -1; };
    } else {
      sessions = [...days].sort().map((day, i) => ({ index: i, day, label: t("LOREKEEPER.Cork.Session", { n: i + 1, day }) }));
      const cutoff = upTo === null || upTo === undefined || !sessions[upTo] ? null : sessions[upTo].day;
      replay = !!cutoff;
      inSpan = (at) => !cutoff || !at || (dayOf(at) ?? "") <= cutoff;
      inThat = (at) => !!cutoff && !!at && dayOf(at) === cutoff;
      sessionOf = (at) => { const d = at ? dayOf(at) : null; return d ? sessions.findIndex((x) => x.day >= d) : -1; };
    }
    onBoard = people.filter((n) => inSpan(n.firstAt));
    // Replaying (10D): a face met later stays where it will be, greyed, so the board does not jump about.
    const later = replay ? people.filter((n) => !inSpan(n.firstAt)) : [];
    const keys = new Set(onBoard.map((n) => n.key));
    /** A band's pips as they stood then: a band learned after the session replayed is not yet known. */
    const heldThen = (e, band) => !replay || inSpan(e?.bands?.[band]?.at ?? null);
    // The GM's cast not yet met (0.66.1),
    // a column a chapter, after everyone met; a player's board never holds them.
    const notMetChapter = new Map();
    const notMetColumn = (e) => {
      if (!isGM || (e?.met?.count ?? 0) > 0) return "";
      const chapter = String(e?.chapter ?? "").trim();
      const label = chapter ? t("LOREKEEPER.Cork.NotMetIn", { chapter }) : t("LOREKEEPER.Cork.NotMet");
      notMetChapter.set(label, chapter);
      return label;
    };
    // What the party knows of each, band by band, as the home list's pips (0.104.0, the index cards of 6C): a player's own.
    const pipsOf = (key, e) => {
      const cc = typeof L.clueCount === "function" ? L.clueCount(e, { viewerId: isGM ? null : viewerId }) : null;
      return cc && cc.total ? cc.per.flatMap((x) => Array.from({ length: Math.min(x.total, 5) }, (_, i) => ({ band: x.band, on: i < x.known && heldThen(e, x.band) }))).slice(0, 12)
        : (L.heldBands?.(record, key, { viewerId: isGM ? null : viewerId }) ?? []).map((b) => ({ band: b, on: heldThen(e, b) }));
    };
    // A membership as it stood then: one the players learned after the session replayed is not yet theirs (the GM's, always).
    const factionThen = (e, id) => isGM || !replay || inSpan(e?.factionsLearnedAt?.[id]?.at ?? null);
    const cards = [...onBoard, ...later].map((n) => {
      const e = subjects[n.key] ?? {};
      const masked = !!e.mask?.masked && !e.mask?.revealed;
      const fate = e.fate && (isGM || e.fate.shown) ? { kind: e.fate.kind, note: e.fate.note ?? "", ...(isGM && !e.fate.shown ? { hidden: true } : {}) } : null;
      return {
        key: n.key, name: n.name, img: n.img, standing: n.standing, masked: n.masked, count: n.count, firstAt: n.firstAt,
        firstPlace: n.place || "", place: String(e.place ?? "").trim() || n.place || notMetColumn(e) || t("LOREKEEPER.Web.Before"),
        quote: isGM || !masked ? String(e.quote ?? "") : "", fate, pips: pipsOf(n.key, e),
        factions: (e.factions ?? []).map((id) => factionById.get(id)).filter((f) => f && (isGM || L.factionSeenOn(record, f, n.key, viewerId)) && factionThen(e, f.id)).map((f) => ({ id: f.id, name: f.name, colour: f.colour })),
        ...(keys.has(n.key) ? {} : { ghost: true }), ...(inThat(n.firstAt) ? { fresh: true } : {})
      };
    });
    // Columns in the order the party first went there; anyone with no meeting place last; cards in the order met.
    const at = (c) => Date.parse(c.firstAt ?? "") || Number.MAX_SAFE_INTEGER;
    const columns = new Map();
    // By faction (10D): a row a faction, by the first face met in it; a face in its first; those with none known last.
    const none = t("LOREKEEPER.Board.NoFaction");
    const rowOf = (c) => (arrange === "faction" ? (c.factions[0]?.name ?? none) : c.place);
    for (const c of [...cards].sort((a, b) => at(a) - at(b) || a.name.localeCompare(b.name))) {
      const k = rowOf(c);
      (columns.get(k) ?? columns.set(k, { place: k, cards: [], ...(arrange === "faction" && c.factions[0] ? { colour: c.factions[0].colour } : {}) }).get(k)).cards.push(c);
    }
    if (arrange === "faction") {
      const rows = [...columns.values()].sort((a, b) => (a.place === none) - (b.place === none));
      return finish(rows);
    }
    const before = t("LOREKEEPER.Web.Before");
    // Met places first, in the order the party went; then anyone met with no place; then the cast not yet met, in book order.
    const rank = (c) => (notMetChapter.has(c.place) ? 2 : c.place === before ? 1 : 0);
    const bookOrder = (a, b) => { const x = notMetChapter.get(a.place) ?? "", y = notMetChapter.get(b.place) ?? ""; return !x !== !y ? (!x ? 1 : -1) : (L.chapterSort ?? ((p, q) => p.localeCompare(q)))(x, y); };
    return finish([...columns.values()].sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? bookOrder(a, b) : 0)));
    function finish(ordered) {
      // A tie told after the session replayed is not yet a string (the GM's: made by then).
      const tieByKey = new Map((record?.ties ?? []).map((x) => [L.tieKey(x.a, x.b), x]));
      const toldThen = (th) => { if (!replay || th.kind !== "bond") return true; const tie = tieByKey.get(th.id); return !tie || inSpan(isGM ? (tie.revealedAt ?? tie.at) : tie.revealedAt); };
      const strings = web.threads.filter((x) => keys.has(x.a) && keys.has(x.b) && x.kind !== "chapter" && toldThen(x));
      // The party's suspicions are everyone's , between two cards this viewer can see; the GM's "not so" with them (9B).
      const suspicions = (record?.suspicions ?? []).filter((s) => keys.has(s.a) && keys.has(s.b) && inSpan(s.at)).map((s) => ({ id: s.id, a: s.a, b: s.b, label: s.label, by: s.by, ...(s.verdict === "no" ? { verdict: "no" } : {}) }));
      // How many faces wear each faction, for the GM's question before one is removed (0.48.0).
      const wearing = (id) => Object.values(subjects).filter((e) => (e.factions ?? []).includes(id)).length;
      return { columns: ordered, strings, suspicions, factions: factions.map((f) => ({ id: f.id, name: f.name, colour: f.colour, ...(isGM && L.factionRevealLevel(f) === "hidden" ? { hidden: true } : {}),
        ...(isGM ? { count: wearing(f.id), level: L.factionRevealLevel(f), ...L.factionNameable(record, f.id), kept: L.factionKept(record, f.id) } : {}) })), sessions,
        replay, inSpan, sessionOf, arrange };
    }
  };

  /** The GM moves a card to a place (empty: back to where the party first met them). */
  L.setPlace = (record, key, place) => {
    if (!record?.subjects?.[key]) return record;
    const next = clone(record);
    const p = String(place ?? "").trim();
    if (p) next.subjects[key].place = p; else delete next.subjects[key].place;
    return next;
  };

  /** A face's fate: dead, missing, imprisoned or gone, a note, and whether the party knows it; null clears it. */
  L.setFate = (record, key, fate) => {
    if (!record?.subjects?.[key]) return record;
    if (fate && !L.FATES.includes(fate.kind)) throw new Error(`no such fate: ${fate.kind}`);
    const next = clone(record);
    // When it befell (1.7.0): the Web's shifts at the session's end ask what changed tonight; a fate kept as it was keeps its moment.
    const was = record.subjects[key].fate;
    if (fate) next.subjects[key].fate = { kind: fate.kind, note: String(fate.note ?? "").trim(), shown: !!fate.shown };
    else delete next.subjects[key].fate;
    if (fate && was?.kind !== fate.kind) next.subjects[key].fateAt = fate.at ?? new Date().toISOString();
    if (!fate) delete next.subjects[key].fateAt;
    return next;
  };

  /** A new faction, secret until the GM shows it; with the other names a book uses for it (0.53.0), if any. */
  L.addFaction = (record, { name, colour = "#d4b25f", aliases = [], rehearsal = null, about = "", group = "" } = {}) => {
    const n = String(name ?? "").trim();
    if (!n) return { record, id: null };
    const next = clone(record);
    next.factions ??= [];
    const base = `f-${L.slug(n) || "faction"}`;
    let id = base; for (let i = 2; next.factions.some((f) => f.id === id); i += 1) id = `${base}-${i}`;
    const also = [...new Set((aliases ?? []).map((a) => String(a ?? "").trim()).filter(Boolean))];
    // A rehearsal's throwaway faction carries its run, so a sweep after an interrupted run finds it (review, 0.54.0).
    // What anyone knows of it, from the book (0.55.0), for its page in The Lore.
    const said = String(about ?? "").trim();
    next.factions.push({ id, name: n, colour, shown: false, ...(also.length ? { aliases: also } : {}), ...(said ? { about: said } : {}), ...(String(group ?? "").trim() ? { group: String(group).trim() } : {}), ...(rehearsal ? { rehearsal } : {}) });
    return { record: next, id };
  };

  // Only the words themselves: "her fellow Wizards Three", "the teacher of the Forest Folk" are the faction's own.
  // A suspicious eye is from outside too ("regards the Knattle with a jarl's suspicion", found live in Raiders).
  const OUTSIDER = /\b(?:all(?:y|ies|ied)|friends? (?:of|to)|suspicio(?:n|us)|wary|wariness)\b/i;
  // Words about it from outside, just before its name (0.54.0): "warn Cenric about the Whar", "rage toward the Lutan".
  const ABOUT_IT = /\b(?:about|toward|towards|against)\s+(?:the\s+)?$/i;
  // "and so is not among the Stone Court" (found live in Raiders); "not just one of the Whar but its heart" is hers (review).
  const NOT_AMONG = /\b(?:not|never|no longer|nor)\s+(?:(?:\w+\s+){0,2}among|one of|part of|of|in|with)\s+(?:the\s+)?$/i;
  // "led the Snow Cloaks defeated by the Whar": not the Whar's (review).
  const SUFFERED_BY = /\b(?:slain|killed|defeated|destroyed|beaten|broken|crushed|routed|massacred|murdered|betrayed|hunted|driven out)\s+by\s+(?:the\s+)?$/i;
  // Harm after a faction's name is no membership only when somebody wishes it ("wants the Örn broken"); "Oda of the Örn
  // lives in a ruined keep", "the dusk elves banished" are theirs (review). An island named for it never is.
  const WISHED = /\b(?:wants?|wanted|wish(?:es|ed)?|hopes?|hoped|seeks?|sought|plots?|plotted|schemes?|vows?|vowed|means? to|to see|would see)\b/i;
  const HARM_AFTER = /\b(?:broken|crushed|ruined|shamed|humbled|beaten|driven|erased|defeated|punished|exiled|banished|wiped out|stay buried|ablaze)\b/i;
  const ISLAND_AFTER = /^\s*(?:island|isle|isles)\b/i;
  // A clause read from its last "and" (as bondKindsIn reads a name): "a friend of Hrolf and a shieldmaiden of the Risa".
  // A bare tail ("... and the Vanir") belongs to the list before it: "an enemy of the raiders and the Vanir".
  const lastPart = (s) => {
    const parts = s.split(/\b(?:and|but|who|whose)\b/i);
    let i = parts.length - 1;
    while (i > 0 && /^\s*(?:the|a|an|his|her|their|its)?\s*$/i.test(parts[i])) i -= 1;
    return parts.slice(i).join(" and ");
  };
  const firstPart = (s) => s.split(/\b(?:and|but|who|whose)\b/i)[0];

  // How plainly a sentence says a face belongs to the faction it names (0.54.0: "pick the best sentence"):
  // 3 a role of it ("jarl of the Hallharn", "a wereraven of the Keepers"), 2 of it, leading or serving it ("Gulli of the Whar",
  // "leads the Hallharn"), 1 seen by it ("To the Keepers of the Feather, she is..."), 0 named only.
  const ROLE_OF = /\b(?:jarl|chief|chieftain|leader|lord|lady|king|queen|captain|patriarch|matriarch|member|one|last|son|daughter|warrior|raider|berserker|wereraven|werewolf|priest|priestess|cleric|druid|witch|knight|scout|spymaster|champion|elder|heir|thrall|servant|agent|herald|seer|mage|wizard|guard|soldier|sister|brother|mother|father|founder|head|master|mistress|matron)s?\s+of\s+(?:the\s+)?$/i;
  // A role noun alone, as a plain stat block is named ("Berserker"): never someone else's name (review, 0.54.0).
  const ROLE_WORD = /^(?:jarl|chief|chieftain|leader|lord|lady|king|queen|captain|patriarch|matriarch|member|warrior|raider|berserker|wereraven|werewolf|priest|priestess|cleric|druid|witch|knight|scout|spymaster|champion|elder|heir|thrall|servant|agent|herald|seer|mage|wizard|guard|soldier|keeper|maid|cook|steward|founder|head|master|mistress|matron)s?$/i;
  const OF_IT = /\b(?:leads?|led|rules?|ruled|commands?|commanded|serves?|served|joined|joins|belongs?\s+to|sworn\s+to|of)\s+(?:the\s+)?$/i;
  // "is a Baendur", "a mad Barovian witch", "the werewolf pack's leader" (0.54.0, the real books).
  const IS_ONE = /\b(?:is|are|was|were|as|being)\s+(?:a|an|the)\s+(?:[\w'-]+\s+){0,2}$/i;
  const ITS_ROLE = /^'s\s+(?:[\w-]+\s+){0,2}(?:leader|chief|chieftain|jarl|captain|mate|master|mistress|cleric|priest|priestess|seer|champion|founder|heir|spymaster|agent|matriarch|patriarch|steward|herald)\b/i;
  const membershipScore = (clause, hay, at, after = "") => {
    if (ROLE_OF.test(clause) || ITS_ROLE.test(after)) return 3;
    if (OF_IT.test(clause) || IS_ONE.test(clause)) return 2;
    const comma = hay.indexOf(",");
    return /^to the\b/.test(hay) && comma > at ? 1 : 0;
  };

  /** Every name a faction goes by, its own first: three letters for a book's faction (Örn), four for the GM's own (review). */
  const factionNames = (f) => [f?.name, ...(f?.aliases ?? [])].map((n) => L.normName(n)).filter((n) => n.length >= (f?.aliases?.length ? 3 : 4));
  /** A faction's names as one made by hand might spell them: no accents, no "the", "clan of the" or "clan", "&" as "and". */
  const handNames = (f) => [f?.name, ...(f?.aliases ?? [])].map((n) => L.normName(n).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, "and")
    .replace(/^(?:the\s+)?(?:clan\s+of\s+the\s+|clan\s+)?(?:the\s+)?/, "").replace(/\s+clan$/, "").replace(/\s+/g, " ").trim()).filter(Boolean);

  /** Which ink reads on a faction's colour (review): "dark" (the parchment text role) or "light" (the dark-window text role). */
  L.factionInk = (colour) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(colour ?? "").trim());
    if (!m) return "dark";
    const lum = (hex) => { const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const bg = lum(m[1]);
    return contrast(bg, lum("2b2215")) >= contrast(bg, lum("f1e6cf")) ? "dark" : "light";
  };

  /**
   * The factions the campaign's book names (0.53.0, data/factions.json), each marked made when the record already has a
   * faction by its name or any of its other names (the GM may have made it by hand, spelled their own way).
   */
  L.starterFactions = (list, record) => {
    const have = new Set((record?.factions ?? []).flatMap(handNames));
    // Which of the record's factions it is, when made, for its words (0.55.0).
    const madeAs = (f) => { const want = new Set(handNames(f)); return (record?.factions ?? []).find((x) => handNames(x).some((n) => want.has(n)))?.id ?? null; };
    return (list ?? []).map((f, i) => ({ index: i, name: f.name, colour: f.colour, ink: L.factionInk(f.colour), group: f.group ?? "", aliases: f.aliases ?? [], made: handNames(f).some((n) => have.has(n)), madeId: madeAs(f) }));
  };

  /** The book's factions not made yet, made: each hidden from players, with its other names; and the book's feuds (0.54.0) between factions made. */
  L.makeStarterFactions = (record, entries, { feuds = [] } = {}) => {
    let next = record;
    const made = [];
    for (const f of entries ?? []) {
      if (L.starterFactions([f], next)[0]?.made) continue;
      const out = L.addFaction(next, { name: f.name, colour: f.colour, aliases: f.aliases, about: f.about, group: f.group });
      if (out.id) { next = out.record; made.push(out.id); }
    }
    // Only the feuds of the factions made now (review): the rest wait for the GM's "Add the book's feuds".
    if (feuds?.length && made.length) next = L.addBookFeuds(next, feuds, { touching: new Set(made) });
    return { record: next, made };
  };
  // ---- Two controls (0.58.0): the hood reveals a faction with every member hooded, the red eye shows
  // everyone the party has met by name. One level on each faction: hidden, hooded or everyone. ----
  /** How far the players see a faction: "everyone" (shown whole), "hooded" (revealed), or "hidden". */
  L.factionRevealLevel = (f) => (f?.shown ? "everyone" : f?.known ? "hooded" : "hidden");
  /**
   * The hood or the eye pressed: the hood reveals a hidden faction hooded and hides one revealed (shown whole too); the
   * eye shows everyone, or hoods them again with the faction still revealed (an old world's "shown" too).
   */
  L.toggleFactionReveal = (record, id, which) => {
    const f = (record?.factions ?? []).find((x) => x.id === id);
    if (!f) return record;
    const level = L.factionRevealLevel(f);
    const to = which === "everyone" ? (level === "everyone" ? "hooded" : "everyone") : (level === "hidden" ? "hooded" : "hidden");
    const next = clone(record);
    const nf = next.factions.find((x) => x.id === id);
    Object.assign(nf, { known: to !== "hidden", shown: to === "everyone" });
    // When the party learned of it, and when it was shown whole, for its story (0.106.0, 13C); kept from the first time.
    const now = new Date().toISOString();
    if (to !== "hidden") nf.knownAt ??= now;
    if (to === "everyone") nf.shownAt ??= now;
    return next;
  };
  /** The eye's count: how many of a faction's members the board would name shown whole (met, or unmasked one by one), of all. */
  /** How many of a faction's members the players learned of one by one (the party, or one player): hiding the faction keeps them. */
  L.factionKept = (record, id) => Object.values(record?.subjects ?? {}).filter((e) => !e?.extra && (e?.factions ?? []).includes(id)
    && ((e.factionsKnown ?? []).includes(id) || Object.values(e.factionsKnownBy ?? {}).some((l) => (l ?? []).includes(id)))).length;
  L.factionNameable = (record, id) => {
    const visible = (e) => (typeof L.isPlayerVisible === "function" ? L.isPlayerVisible(e) : (e?.met?.count ?? 0) > 0);
    const members = Object.values(record?.subjects ?? {}).filter((e) => !e?.extra && (e?.factions ?? []).includes(id));
    return { named: members.filter((e) => visible(e) || (e.factionsKnown ?? []).includes(id)).length, total: members.length };
  };
  L.setFactionShown = (record, id, shown) => {
    if (!(record?.factions ?? []).some((f) => f.id === id)) return record;
    const next = clone(record);
    next.factions.find((f) => f.id === id).shown = !!shown;
    return next;
  };
  /**
   * The board's key: the factions (the GM shows or hides each, and removes one with its ✕ after a question
   * asked in place, naming how many faces wear it: , 0.48.0), then the threads.
   * `confirm` is the faction being asked about.
   */
  L.corkLegendHtml = ({ factions = [], isGM = false, layers = {}, t = (k) => k, confirm = null } = {}) => {
    const e = (s) => L.escape(s);
    const swatch = (f) => `<i style="background:${e(f.colour)}"></i>`;
    const facs = layers.factions ? factions.map((f) => {
      if (isGM && f.id === confirm) {
        const n = Number(f.count) || 0;
        const ask = n === 0 ? t("LOREKEEPER.Cork.RemoveFactionAskNone", { name: f.name }) : n === 1 ? t("LOREKEEPER.Cork.RemoveFactionAskOne", { name: f.name }) : t("LOREKEEPER.Cork.RemoveFactionAsk", { name: f.name, count: n });
        return `<span class="lk-cork-fac lk-cork-fac-asking" data-id="${e(f.id)}">${swatch(f)}${e(ask)} <a class="lk-cork-fac-yes" data-id="${e(f.id)}">${e(t("LOREKEEPER.Cork.RemoveYes"))}</a> <a class="lk-cork-fac-no">${e(t("LOREKEEPER.Cork.RemoveNo"))}</a></span>`;
      }
      // Two controls (0.58.0): the hood (revealed, hooded) and the red eye (everyone met, by name).
      const level = f.level ?? (f.hidden ? "hidden" : "everyone");
      const hood = `<a class="lk-cork-fac-hood${level !== "hidden" ? " on" : ""}" title="${e(level === "hidden" ? t("LOREKEEPER.Factions.RevealHint") : f.kept ? t("LOREKEEPER.Factions.HideHintKept", { n: f.kept }) : t("LOREKEEPER.Factions.HideHint"))}"><i class="fa-solid fa-user-secret"></i></a>`;
      const eye = `<a class="lk-cork-fac-eye lk-everyone${level === "everyone" ? " on" : ""}" title="${e(level === "everyone" ? t("LOREKEEPER.Factions.HoodAgainHint") : t("LOREKEEPER.Factions.EveryoneHint", { n: f.named ?? 0, total: f.total ?? 0 }))}"><i class="fa-solid fa-eye"></i></a>`;
      const tools = isGM ? ` <a class="lk-cork-fac-page" title="${e(t("LOREKEEPER.FactionHome.Open"))}"><i class="fa-solid fa-flag"></i></a> ${hood} ${eye} <a class="lk-cork-fac-remove" title="${e(t("LOREKEEPER.Cork.RemoveFaction"))}"><i class="fa-solid fa-xmark"></i></a>` : "";
      // Never the bare class "hidden": Foundry's stylesheet hides that outright, and the GM lost the chip (0.48.0).
      return `<span class="lk-cork-fac${f.hidden ? " lk-cork-fac-hidden" : ""}" data-id="${e(f.id)}">${swatch(f)}${e(f.name)}${tools}</span>`;
    }).join("") : "";
    return `${facs}<span><i class="lk-cork-line tie"></i>${e(t("LOREKEEPER.Cork.KeyTie"))}</span>${isGM ? `<span><i class="lk-cork-line tie dashed"></i>${e(t("LOREKEEPER.Web.KeyUnrevealed"))}</span>` : ""}<span><i class="lk-cork-line yarn"></i>${e(t("LOREKEEPER.Cork.KeySuspicion"))}</span>`;
  };

  L.removeFaction = (record, id) => {
    const next = clone(record);
    next.factions = (next.factions ?? []).filter((f) => f.id !== id);
    for (const e of Object.values(next.subjects ?? {})) {
      if (e.factions) e.factions = e.factions.filter((x) => x !== id);
      // What the players learned of it goes with it (review, 0.54.0): a faction made again is not known again unasked.
      if (e.factionsKnown) e.factionsKnown = e.factionsKnown.filter((x) => x !== id);
      for (const u of Object.keys(e.factionsKnownBy ?? {})) e.factionsKnownBy[u] = e.factionsKnownBy[u].filter((x) => x !== id);
      if (e.factionClues) delete e.factionClues[id];
    }
    if (next.feuds) next.feuds = next.feuds.filter((f) => f.a !== id && f.b !== id);
    return next;
  };
  /** A face's factions, only ones that exist. */
  L.setFactions = (record, key, ids = []) => {
    if (!record?.subjects?.[key]) return record;
    const known = new Set((record.factions ?? []).map((f) => f.id));
    const next = clone(record);
    const list = [...new Set(ids)].filter((id) => known.has(id));
    if (list.length) next.subjects[key].factions = list; else delete next.subjects[key].factions;
    // What the players knew of a membership taken away goes with it (review, 0.55.0): put back, it is not known unasked.
    const e = next.subjects[key];
    if (e.factionsKnown) e.factionsKnown = e.factionsKnown.filter((id) => list.includes(id));
    for (const u of Object.keys(e.factionsKnownBy ?? {})) e.factionsKnownBy[u] = e.factionsKnownBy[u].filter((id) => list.includes(id));
    for (const id of Object.keys(e.factionsLearnedAt ?? {})) if (!list.includes(id)) delete e.factionsLearnedAt[id];
    for (const id of Object.keys(e.factionClues ?? {})) if (!list.includes(id)) delete e.factionClues[id];
    // The head leaves with the membership (review, 0.56.0).
    for (const f of next.factions ?? []) if (f.head === key && !list.includes(f.id)) delete f.head;
    return next;
  };

  /** The campaign a world's own id or title names, for a world whose sources name no book (review, 0.54.0). */
  L.campaignFromWorld = (id, title) => {
    const s = `${id ?? ""} ${title ?? ""}`.toLowerCase();
    // The packs' own words for a world's name (0.59.0), Strahd's first as before.
    const packs = L.packs?.() ?? [];
    return [...packs.filter((p) => p.id === "strahd"), ...packs.filter((p) => p.id !== "strahd")].find((p) => p.world.some((w) => s.includes(w)))?.id ?? null;
  };
  /** Whether players may learn factions and feuds by rolling (0.54.0): the "for strahd that is hidden unless i change it". */
  L.factionRollsAllowed = (value, campaign) => value === "on" || (value !== "off" && (L.packById?.(campaign)?.factionRolls ?? "on") !== "off");

  // ---- Feuds between factions (0.54.0): a sworn to b, or a and b at feud, rivals or allies. ----
  L.FEUD_KINDS = Object.freeze(["enemy", "rival", "ally", "sworn"]);
  const samePair = (f, a, b) => (f.a === a && f.b === b) || (f.a === b && f.b === a);

  /** A feud between two factions, hidden until shown or learned; one per pair, whichever way round. */
  L.addFeud = (record, { a, b, bond = "enemy", label = "" } = {}) => {
    const has = (id) => (record?.factions ?? []).some((f) => f.id === id);
    if (!a || !b || a === b || !has(a) || !has(b) || !L.FEUD_KINDS.includes(bond) || (record.feuds ?? []).some((f) => samePair(f, a, b))) return { record, id: null };
    const next = clone(record);
    const id = `${a}|${b}`;
    next.feuds = [...(next.feuds ?? []), { id, a, b, bond, label: String(label ?? "").trim(), shown: false }];
    return { record: next, id };
  };
  /** A feud's kind changed, shown or hidden. */
  L.setFeud = (record, id, { bond, shown } = {}) => {
    const i = (record?.feuds ?? []).findIndex((f) => f.id === id);
    if (i < 0) return record;
    const next = clone(record);
    if (bond !== undefined && L.FEUD_KINDS.includes(bond)) next.feuds[i].bond = bond;
    if (shown !== undefined) next.feuds[i].shown = !!shown;
    if (shown) next.feuds[i].shownAt ??= new Date().toISOString();
    return next;
  };
  L.removeFeud = (record, id) => {
    if (!(record?.feuds ?? []).some((f) => f.id === id)) return record;
    const next = clone(record);
    next.feuds = next.feuds.filter((f) => f.id !== id);
    return next;
  };
  /** The record's faction going by a book faction's name, however the GM spelled it. */
  const factionByName = (record, name) => { const want = new Set(handNames({ name })); return (record?.factions ?? []).find((f) => handNames(f).some((n) => want.has(n))) ?? null; };
  /** The book's feuds whose two factions are both made and not yet tied (a world that made its factions before 0.54.0). */
  L.missingBookFeuds = (record, feuds) => (feuds ?? []).map((f) => ({ ...f, fa: factionByName(record, f.a), fb: factionByName(record, f.b) }))
    .filter((f) => f.fa && f.fb && f.fa.id !== f.fb.id && !(record?.feuds ?? []).some((x) => samePair(x, f.fa.id, f.fb.id)));
  L.addBookFeuds = (record, feuds, { touching = null } = {}) => {
    let next = record;
    for (const f of L.missingBookFeuds(record, feuds)) {
      if (touching && !touching.has(f.fa.id) && !touching.has(f.fb.id)) continue;
      next = L.addFeud(next, { a: f.fa.id, b: f.fb.id, bond: f.bond, label: f.label }).record;
    }
    return next;
  };

  // ---- What players know of factions (0.54.0): a faction shown, or a membership learned by a roll. ----
  /** Whether the players (or this player, learned privately) know this face wears this faction. */
  L.factionSeenOn = (record, f, key, viewerId = null) => {
    if (!f) return false;
    const e = record?.subjects?.[key];
    return !!f.shown || (e?.factionsKnown ?? []).includes(f.id) || (!!viewerId && (e?.factionsKnownBy?.[viewerId] ?? []).includes(f.id));
  };
  /** Whether a feud is known: shown, or learned by this player privately. */
  L.feudSeen = (f, viewerId = null) => !!f && (!!f.shown || (!!viewerId && (f.knownBy ?? []).some((k) => k.user === viewerId)));
  /** Whether the players know of this faction at all: shown, a member learned, or a feud of it learned (review: the feud names it). */
  L.factionKnown = (record, f, viewerId = null) => {
    if (!f) return false;
    if (f.shown || f.known) return true;
    if (Object.entries(record?.subjects ?? {}).some(([k, e]) => (e?.factions ?? []).includes(f.id) && L.factionSeenOn(record, f, k, viewerId))) return true;
    const ids = new Set((record?.factions ?? []).map((x) => x.id));
    return (record?.feuds ?? []).some((x) => (x.a === f.id || x.b === f.id) && ids.has(x.a) && ids.has(x.b) && L.feudSeen(x, viewerId));
  };
  /**
   * One face's membership shown to the players, or hidden again (0.55.0): as a roll would teach it,
   * the rest of the faction's roster left as it was. Only a faction this face wears.
   */
  L.setMembershipKnown = (record, key, id, known, { stamp = { at: new Date().toISOString(), gameDate: null } } = {}) => {
    const e = record?.subjects?.[key];
    if (!e || !(e.factions ?? []).includes(id)) return record;
    // Not of a stranger the party has not unmasked: it could tell them who this is (review, as a roll refuses it).
    if (known && e.mask?.masked && !e.mask?.revealed) return record;
    const has = (e.factionsKnown ?? []).includes(id);
    if (!!known === has) return record;
    const next = clone(record);
    const n = next.subjects[key];
    if (known) {
      n.factionsKnown = [...(n.factionsKnown ?? []), id];
      n.factionsLearnedAt ??= {};
      n.factionsLearnedAt[id] ??= stamp;
    } else {
      n.factionsKnown = (n.factionsKnown ?? []).filter((x) => x !== id);
      if (n.factionsLearnedAt) delete n.factionsLearnedAt[id];
    }
    return next;
  };
  /** A faction's line of what anyone knows of it, in the GM's own words (0.55.0); empty takes it away. */
  L.setFactionAbout = (record, id, text) => {
    const i = (record?.factions ?? []).findIndex((f) => f.id === id);
    if (i < 0) return record;
    const said = String(text ?? "").trim();
    // The same words save nothing; emptied, kept as "" so the book's line is not filled in again (review).
    if ((record.factions[i].about ?? null) === said) return record;
    const next = clone(record);
    next.factions[i].about = said;
    return next;
  };
  /** Factions made before 0.55.0 given the book's line, once; one the GM emptied ("") left as it is (review). */
  L.fillFactionAbout = (record, list) => {
    let next = record;
    for (const f of record?.factions ?? []) {
      const want = new Set(handNames(f));
      const book = (list ?? []).find((b) => handNames(b).some((n) => want.has(n)));
      if (!book?.about) continue;
      // None yet; or the book's own old words (0.56.0: the lines that named a member, reworded), never the GM's own.
      if (f.about !== undefined && !(book.aboutWas ?? []).includes(f.about)) continue;
      if (f.about === book.about) continue;
      if (next === record) next = clone(record);
      next.factions.find((x) => x.id === f.id).about = book.about;
    }
    return next;
  };

  // ---- The faction board (0.56.0: "how assassins creed reveals their factions", pick A): the faction
  // known to exist, every member a hood until unmasked, clues before names, the head on top, the fallen struck. ----
  /** A faction revealed to the players as one known to exist, its members all hooded; or hidden again. */
  L.setFactionKnown = (record, id, known) => {
    const i = (record?.factions ?? []).findIndex((f) => f.id === id);
    if (i < 0 || !!record.factions[i].known === !!known) return record;
    const next = clone(record);
    next.factions[i].known = !!known;
    return next;
  };
  /** One member marked the faction's head (null: none); unmasked whenever the GM chooses, like any other. */
  L.setFactionHead = (record, id, key) => {
    const i = (record?.factions ?? []).findIndex((f) => f.id === id);
    if (i < 0) return record;
    if (key && !(record.subjects?.[key]?.factions ?? []).includes(id)) return record;
    if ((record.factions[i].head ?? null) === (key ?? null)) return record;
    const next = clone(record);
    if (key) next.factions[i].head = key; else delete next.factions[i].head;
    return next;
  };

  // ---- 0.133.0 (faction clocks): a round clock beside each faction, its goal and how near it is; the GM fills its slices ----
  // 0.135.0 (faction clocks, the "A, a better pie"): sizes up to 12, several clocks on a faction (factions[].clocks, each
  // with an id; an old factions[].clock is read as the first, "c1"), when it fills the GM or the table is told and the faction's
  // story gets a line, a clock that moves by itself at each End the session, and a next clock that starts when one fills.
  L.FACTION_CLOCK_SIZES = Object.freeze([4, 6, 8, 10, 12]);
  /** Who is told when a clock fills: the GM only (a whisper) or the table (a chat line to all). */
  L.CLOCK_TELLS = Object.freeze(["gm", "table"]);
  const clockAt = (record, id) => (record?.factions ?? []).findIndex((f) => f.id === id);
  const clockTime = (x) => (typeof x === "number" ? x : Date.parse(x ?? "") || 0);
  const FIRST_CLOCK = "c1";
  /**
   * A faction's clocks, oldest first (0.135.0): factions[].clocks, an old factions[].clock (0.132.0 to 0.134.0) read as the
   * first, id "c1". A clock with no id gets "c" and its place. Pure; the faction is never changed.
   */
  L.factionClockList = (f) => {
    if (!f) return [];
    const list = (Array.isArray(f.clocks) ? f.clocks : []).filter((c) => c && typeof c === "object").map((c, i) => (c.id ? c : { ...c, id: `c${i + 1}` }));
    if (f.clock && typeof f.clock === "object") {
      const old = { ...f.clock, id: f.clock.id || FIRST_CLOCK };
      if (!list.some((c) => c.id === old.id)) return [old, ...list];
    }
    return list;
  };
  /** A new clock's id beside these: "c" and one more than the highest. */
  const newClockId = (list) => `c${Math.max(0, ...list.map((c) => Number(/^c(\d+)$/.exec(String(c.id))?.[1]) || 0)) + 1}`;
  /**
   * The record with every faction's old single clock moved into its clocks (0.135.0): factions[].clock becomes the first of
   * factions[].clocks (id "c1"), nothing lost. The same record when there is nothing to move. Pure.
   */
  L.migrateClocks = (record) => {
    const needs = (record?.factions ?? []).some((f) => (f?.clock && typeof f.clock === "object") || (Array.isArray(f?.clocks) && f.clocks.some((c) => c && !c.id)));
    if (!needs) return record;
    const next = clone(record);
    for (const f of next.factions) {
      if (!f) continue;
      const list = L.factionClockList(f);
      delete f.clock;
      if (list.length) f.clocks = list; else delete f.clocks;
    }
    return next;
  };
  const clocksOf = (record, factionId) => L.factionClockList((record?.factions ?? []).find((f) => f.id === factionId));
  const pickClock = (list, clockId) => (clockId === undefined || clockId === null || clockId === "" ? list[0] ?? null : list.find((c) => c.id === clockId) ?? null);
  /** The record with one faction's clocks replaced (every faction's old clock moved over too). */
  const putClocks = (record, factionId, list, edit = null) => {
    const next = L.migrateClocks(clone(record));
    const f = next.factions[clockAt(next, factionId)];
    if (list.length) f.clocks = list; else delete f.clocks;
    delete f.clock;
    edit?.(f);
    return next;
  };
  const canon = (c) => JSON.stringify(Object.keys(c ?? {}).sort().map((k) => [k, c[k]]));
  const cleanGoal = (x) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  // ---- While you were away (2026-11-27, the owner's look A): how a clock moves by itself, one choice so none moves twice ----
  /** Never (the GM's hand only), at each End the session (the old `auto`), or with time away: steady, or by chance. */
  L.CLOCK_MOVES = Object.freeze(["never", "session", "steady", "chance"]);
  /** Steady: days a step (a week, two weeks, four weeks). By chance: what a d6 must show (often 3+, sometimes 4+, rarely 6). */
  L.CLOCK_PACES = Object.freeze({ steady: Object.freeze([7, 14, 28]), chance: Object.freeze([3, 4, 6]) });
  L.CLOCK_PACE_DEFAULT = Object.freeze({ steady: 7, chance: 4 });
  /** How a clock moves by itself; an old clock's `auto` reads as "session", so nothing changes until the GM picks. Pure. */
  L.clockMoves = (c) => (c?.moves === "steady" || c?.moves === "chance" ? c.moves : c?.auto || c?.moves === "session" ? "session" : "never");
  /** A clock's pace for its way of moving (days a step, or the d6 it needs), null when it does not move with time away. */
  L.clockPace = (c) => { const m = L.clockMoves(c); const list = L.CLOCK_PACES[m]; if (!list) return null; return list.includes(Number(c?.pace)) ? Number(c.pace) : L.CLOCK_PACE_DEFAULT[m]; };
  /** The most steps a clock takes in one time away: 2 unless the GM said 1 to 4. */
  L.clockAwayMax = (c) => { const n = Math.round(Number(c?.awayMax)); return n >= 1 && n <= 4 ? n : 2; };
  const cleanHeard = (x) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  const cleanSize = (x, dflt = 6) => (L.FACTION_CLOCK_SIZES.includes(Number(x)) ? Number(x) : dflt);
  /** A next clock as typed in advance: its goal and size; null when it has no goal. */
  const cleanThen = (then) => {
    const goal = cleanGoal(then?.goal);
    return goal ? { goal, size: cleanSize(then?.size) } : null;
  };
  const writeClock = (record, factionId, { goal, size, shown, tell, auto, then, clockId, moves, pace, awayMax, heard } = {}, add = false) => {
    const i = clockAt(record, factionId);
    if (i < 0) return record;
    const list = clocksOf(record, factionId);
    const old = add ? null : pickClock(list, clockId);
    if (!add && !old && clockId) return record;
    if (goal === null) return add ? record : L.removeClock(record, factionId, old?.id);
    const g = cleanGoal(goal ?? old?.goal);
    if (!g) return record;
    const s = cleanSize(size, old?.size ?? 6);
    // One way of moving by itself (2026-11-27): `moves` wins; an `auto` tick alone still means "at each End the session".
    const was = old ? L.clockMoves(old) : "never";
    const mv = L.CLOCK_MOVES.includes(moves) ? moves : auto !== undefined ? (auto ? "session" : was === "session" ? "never" : was) : was;
    const clock = { id: old?.id ?? newClockId(list), goal: g, size: s, filled: Math.min(Math.max(0, Number(old?.filled) || 0), s),
      shown: shown === undefined ? !!old?.shown : !!shown, tell: L.CLOCK_TELLS.includes(tell) ? tell : L.CLOCK_TELLS.includes(old?.tell) ? old.tell : "gm",
      auto: mv === "session", log: [...(old?.log ?? [])] };
    if (mv === "steady" || mv === "chance") {
      clock.moves = mv;
      const p = Number(pace ?? old?.pace);
      if (L.CLOCK_PACES[mv].includes(p) && p !== L.CLOCK_PACE_DEFAULT[mv]) clock.pace = p;
      const most = Math.round(Number(awayMax ?? old?.awayMax));
      if (most >= 1 && most <= 4 && most !== 2) clock.awayMax = most;
    }
    const said = cleanHeard(heard === undefined ? old?.heard : heard);
    if (said) clock.heard = said;
    const nextOne = then === undefined ? (old?.then ? cleanThen(old.then) : null) : cleanThen(then);
    if (nextOne) clock.then = nextOne;
    if (old?.doneAt && clock.filled >= s) clock.doneAt = old.doneAt;
    if (old?.spawned && clock.filled >= s) clock.spawned = old.spawned;
    if (old?.from) clock.from = old.from;
    if (old && canon(old) === canon(clock) && !(record.factions[i].clock)) return record;
    return putClocks(record, factionId, old ? list.map((c) => (c.id === old.id ? clock : c)) : [...list, clock]);
  };
  /**
   * A faction's clock set or changed: its goal (trimmed, 120 letters at most), size (4, 6, 8, 10 or 12), who is told when it
   * fills (`tell` "gm" or "table"), whether it moves by itself at each End the session (`auto`), and the clock that starts when
   * it fills (`then` { goal, size }, null for none); what was filled kept, up to the new size. `clockId` picks one of the
   * faction's clocks (the first when none is given; a faction with none gets one). A goal of null takes the clock away. No
   * goal, no clock. Starts hidden from players (`shown` false). Stored on the faction: clocks [{ id, goal, size, filled, shown,
   * tell, auto, log: [{ from, to, at }], then?, doneAt?, spawned?, from? }].
   */
  L.setClock = (record, factionId, opts = {}) => writeClock(record, factionId, opts, false);
  /** 0.135.0: another clock on a faction, after those it has (same options as L.setClock). */
  L.addClock = (record, factionId, opts = {}) => writeClock(record, factionId, opts, true);
  /** A faction's clock taken away (the first when no id is given). */
  L.removeClock = (record, factionId, clockId = null) => {
    const i = clockAt(record, factionId);
    const list = clocksOf(record, factionId);
    const c = i < 0 ? null : pickClock(list, clockId);
    if (!c) return record;
    return putClocks(record, factionId, list.filter((x) => x.id !== c.id));
  };
  /**
   * A clock moved by `n` slices (back when negative), held between empty and full; each move kept (the last twenty) for the saga.
   * When it fills (0.135.0): a line kept for the faction's story and the telling (faction.clockFills [{ at, clock, goal, told }],
   * `told` "table" only when the GM chose it and the party knows the faction, else "gm"), and its next clock, if one was typed,
   * starts after it (same shown, tell and auto). Turned back from full: that line goes, and a next clock still untouched goes
   * back to being typed in advance.
   */
  // While you were away (2026-11-27): `away` { days, held } marks the move as made while the party was gone (the striped slice);
  // a fill held back is told to the GM only.
  L.tickClock = (record, factionId, n = 1, { at = new Date().toISOString(), clockId = null, away = null } = {}) => {
    const i = clockAt(record, factionId);
    const list = clocksOf(record, factionId);
    const c = i < 0 ? null : pickClock(list, clockId);
    if (!c) return record;
    const size = Number(c.size) || 6;
    const from = Math.max(0, Math.min(size, Number(c.filled) || 0));
    const to = Math.max(0, Math.min(size, from + (Math.round(Number(n)) || 0)));
    if (to === from) return record;
    const f = record.factions[i];
    const mark = away ? { away: true, days: Math.max(0, Math.round(Number(away.days) || 0)), ...(away.held ? { held: true } : {}) } : {};
    const nc = { ...c, filled: to, log: [...(c.log ?? []), { from, to, at, ...mark }].slice(-20) };
    let fills = [...(f.clockFills ?? [])];
    let out = list.map((x) => (x.id === c.id ? nc : x));
    if (to >= size && from < size) {
      nc.doneAt = at;
      const told = c.tell === "table" && !away?.held && L.factionKnown(record, f, null) ? "table" : "gm";
      fills = [...fills, { at, clock: c.id, goal: c.goal, told, ...(away ? { away: true } : {}) }].slice(-30);
      const then = c.then ? cleanThen(c.then) : null;
      if (then) {
        const id = newClockId(out);
        const fresh = { id, goal: then.goal, size: then.size, filled: 0, shown: !!c.shown, tell: L.CLOCK_TELLS.includes(c.tell) ? c.tell : "gm", auto: !!c.auto, log: [], from: c.id };
        // The next clock moves as this one did (2026-11-27), with time away too.
        if (c.moves === "steady" || c.moves === "chance") Object.assign(fresh, { moves: c.moves }, c.pace ? { pace: c.pace } : {}, c.awayMax ? { awayMax: c.awayMax } : {});
        delete nc.then;
        nc.spawned = id;
        const k = out.findIndex((x) => x.id === c.id);
        out = [...out.slice(0, k + 1), fresh, ...out.slice(k + 1)];
      }
    }
    if (to < size && from >= size) {
      const k = fills.map((x) => x.clock === c.id && x.at === c.doneAt).lastIndexOf(true);
      if (k >= 0) fills.splice(k, 1);
      const sp = c.spawned ? out.find((x) => x.id === c.spawned) : null;
      if (sp && !(Number(sp.filled) > 0) && !(sp.log ?? []).length) {
        out = out.filter((x) => x.id !== sp.id);
        nc.then = { goal: sp.goal, size: sp.size };
      }
      delete nc.spawned;
      delete nc.doneAt;
    }
    return putClocks(record, factionId, out, (nf) => { if (fills.length) nf.clockFills = fills; else delete nf.clockFills; });
  };
  /** A slice clicked (0-based): filled up to it; the last filled slice clicked again empties it. `opts.clockId` picks the clock. */
  L.clickClockSlice = (record, factionId, slice, opts = {}) => {
    const c = pickClock(clocksOf(record, factionId), opts.clockId);
    if (!c) return record;
    const want = Number(slice) + 1 === Number(c.filled) ? Number(slice) : Number(slice) + 1;
    return L.tickClock(record, factionId, want - (Number(c.filled) || 0), opts);
  };
  /** A clock shown to the players (while the world lets players see clocks), or hidden again. */
  L.showClock = (record, factionId, shown, clockId = null) => {
    const list = clocksOf(record, factionId);
    const c = pickClock(list, clockId);
    if (!c || !!c.shown === !!shown) return record;
    return putClocks(record, factionId, list.map((x) => (x.id === c.id ? { ...x, shown: !!shown } : x)));
  };
  /**
   * 0.135.0: one step on every clock that moves by itself (`auto`) and is not full, as at End the session. Fills happen as by
   * hand (told, its story line, its next clock). Pure; the same record when none moved.
   */
  L.autoTickClocks = (record, { at = new Date().toISOString() } = {}) => {
    let next = record;
    for (const f of record?.factions ?? []) for (const c of L.factionClockList(f)) {
      if (L.clockMoves(c) === "session" && (Number(c.filled) || 0) < (Number(c.size) || 6)) next = L.tickClock(next, f.id, 1, { at, clockId: c.id });
    }
    return next;
  };
  /**
   * 0.135.0: the clocks that filled between two records, for the telling: { factionId, name, clockId, goal (as the GM wrote it),
   * shownGoal (masked real names masked), told "gm" or "table", next (the goal of the clock that started after it, or "") }.
   */
  L.clockFillsBetween = (before, after) => {
    const out = [];
    for (const f of after?.factions ?? []) {
      const was = new Set(((before?.factions ?? []).find((x) => x.id === f.id)?.clockFills ?? []).map((x) => `${x.clock}|${x.at}`));
      const list = L.factionClockList(f);
      for (const x of f.clockFills ?? []) {
        if (was.has(`${x.clock}|${x.at}`)) continue;
        const c = list.find((y) => y.id === x.clock);
        const next = c?.spawned ? list.find((y) => y.id === c.spawned) : null;
        out.push({ factionId: f.id, name: f.name, clockId: x.clock, goal: x.goal, shownGoal: L.maskLabel(after, x.goal), told: x.told === "table" ? "table" : "gm", next: next?.goal ?? "" });
      }
    }
    return out;
  };
  /**
   * A faction's clock as a viewer sees it: every clock for the GM; for a player null unless the world lets players see clocks
   * (`playersSee`, the setting factionClocksShown), the GM showed this one, and the faction is known to them (L.factionKnown).
   * Masked real names in its goal are masked for players. `clockId` picks the clock (the first when none is given). A full
   * clock's `line` says "Filled: <goal>" (0.135.0); the GM's view also carries who is told, `auto` and the next clock.
   */
  L.clockView = (record, factionId, { isGM = false, viewerId = null, playersSee = true, t = (k) => k, clockId = null } = {}) => {
    const f = (record?.factions ?? []).find((x) => x.id === factionId);
    const c = pickClock(L.factionClockList(f), clockId);
    if (!c) return null;
    if (!isGM && (!playersSee || !c.shown || !L.factionKnown(record, f, viewerId))) return null;
    const size = Number(c.size) || 6;
    const filled = Math.max(0, Math.min(size, Number(c.filled) || 0));
    const goal = isGM ? c.goal : L.maskLabel(record, c.goal);
    const done = filled >= size;
    // 2026-11-27 (while you were away): the slices its last time away moved are striped, until the clock next moves; a player
    // sees the stripes only for a move the GM let stand.
    const away = L.clockAwayMoves(c);
    const striped = away && (isGM || !away.held) ? away.slices : new Set();
    const view = { id: f.id, clockId: c.id, name: f.name, colour: f.colour ?? null, goal, size, filled, done, shown: !!c.shown,
      slices: Array.from({ length: size }, (_, i) => (i < filled && striped.has(i) ? { i, on: true, away: true } : { i, on: i < filled })), fraction: size ? filled / size : 0,
      label: t("LOREKEEPER.FactionClock.Count", { filled, size }), line: done ? t("LOREKEEPER.FactionClock.Filled", { goal }) : goal };
    if (away && (isGM || !away.held) && [...striped].some((i) => i < filled)) view.away = isGM ? { days: away.days, held: away.held } : { days: away.days };
    if (isGM) Object.assign(view, { tell: c.tell === "table" ? "table" : "gm", auto: L.clockMoves(c) === "session", moves: L.clockMoves(c), pace: L.clockPace(c), awayMax: L.clockAwayMax(c), heard: c.heard ?? "", then: c.then ? cleanThen(c.then) : null });
    return view;
  };
  /**
   * 2026-11-27: the clock's last moves made while the party was away, when they are its latest: the slices they moved (a Set of
   * slice indexes), how many days, and whether the GM held them back. Null when its last move was by hand or at End the session.
   */
  L.clockAwayMoves = (c) => {
    const log = Array.isArray(c?.log) ? c.log : [];
    const last = log.at(-1);
    if (!last?.away) return null;
    const run = log.filter((m) => m?.away && m.at === last.at);
    const slices = new Set();
    for (const m of run) for (let i = Number(m.from); i < Number(m.to); i += 1) slices.add(i);
    for (const m of run) for (let i = Number(m.to); i < Number(m.from); i += 1) slices.delete(i);
    return { slices, days: Number(last.days) || 0, held: run.every((m) => !!m.held), at: last.at };
  };
  /** 0.135.0: every clock of one faction this viewer sees (L.clockView each), oldest first. */
  L.clockViews = (record, factionId, opts = {}) => {
    const f = (record?.factions ?? []).find((x) => x.id === factionId);
    return L.factionClockList(f).map((c) => L.clockView(record, factionId, { ...opts, clockId: c.id })).filter(Boolean);
  };
  /**
   * 0.132.0 (faction clocks, look A): every faction's clocks by id as this viewer sees them, for the board. 0.135.0: a list
   * for each faction (several clocks), empty where they see none.
   */
  L.factionClockViews = (record, { isGM = false, viewerId = null, playersSee = true, t = (k) => k } = {}) =>
    Object.fromEntries((record?.factions ?? []).map((f) => [f.id, L.clockViews(record, f.id, { isGM, viewerId, playersSee, t })]));
  /**
   * The clocks that moved in a span (since, until], as saga lines that name no hero: only clocks shown, of factions the party
   * knows, while players may see clocks. One line a clock: filled, moved on, or turned back, by its moves in the span.
   */
  L.clockSagaLines = (record, since = 0, until = Infinity, { t = (k) => k, playersSee = true } = {}) => {
    if (!playersSee) return [];
    const from = clockTime(since), to = until === Infinity ? Infinity : clockTime(until);
    const out = [];
    for (const f of record?.factions ?? []) {
      if (!L.factionKnown(record, f, null)) continue;
      for (const c of L.factionClockList(f)) {
        if (!c?.shown) continue;
        // 2026-11-27: a move held back while the party was away happened, but the players were not told: never in their saga.
        const moves = (c.log ?? []).filter((m) => !m?.held && clockTime(m.at) > from && clockTime(m.at) <= to);
        if (!moves.length) continue;
        const start = moves[0].from, end = moves.at(-1).to;
        if (start === end) continue;
        const goal = L.maskLabel(record, c.goal);
        const key = end >= c.size ? "LOREKEEPER.FactionClock.SagaDone" : end > start ? "LOREKEEPER.FactionClock.SagaMoved" : "LOREKEEPER.FactionClock.SagaBack";
        out.push({ hero: "", text: t(key, { name: f.name, goal, filled: end, size: c.size }), at: clockTime(moves.at(-1).at), faction: f.id, clock: c.id });
      }
    }
    return out.sort((a, b) => a.at - b.at);
  };
  /** Up to three clues from what the record knows of a face: where they are seen, how they look, who they are close to. */
  // Vague to telling (live in Raiders, a creature type was no clue): where seen, who they are close to, what the world says.
  L.makeClues = ({ place = "", look = "", tie = "", said = "" } = {}, t = (k) => k) => {
    const vague = [place ? t("LOREKEEPER.Clue.Place", { place }) : null, look || null, tie ? t("LOREKEEPER.Clue.Tie", { name: tie }) : null].filter(Boolean);
    // The telling one, what is said of them, always last when there is one.
    return [...vague.slice(0, said ? 2 : 3), ...(said ? [said] : [])].map((text) => ({ text: String(text), shown: false }));
  };
  const TITLE_WORD = /^(?:jarl|king|queen|lord|lady|sir|dame|father|mother|sister|brother|baron|baroness|count|countess|captain|chief|elder|the|old|young|saint)$/i;
  const ownWordsIn = (said, name) => String(name ?? "").split(/\s+/).filter((x) => x.length >= 4 && !TITLE_WORD.test(x)).some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(said));
  const shorten = (s) => { const x = s.trim().replace(/[.;:]+$/, ""); if (x.length <= 110) return x; const cut = x.lastIndexOf(",", 110); return cut > 40 ? x.slice(0, cut) : x.slice(0, 110); };
  /**
   * Clues from a profile's Persona (found live in Raiders, whose book writes "To the clans, Gulli ... carries"): how they
   * look ("He wears a wolf-fang necklace...") and what is said of them in public ("To the raiders, X is ..."), the
   * subject's name taken off, never a private perspective ("To those he trusts") nor an "In truth" line.
   */
  L.personaClues = (persona, name = "") => {
    const sentences = String(persona ?? "").split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
    let said = "", look = "", tried = false;
    for (const s of sentences) {
      if (/^in truth\b/i.test(s)) continue;
      // Only the first "To ..." line, the public one; a later one is another's view (review: "To Hel's own, Siddhe is Hel reborn").
      if (/^To\s/i.test(s)) { if (tried) continue; tried = true; }
      const pub = /^To (?!those\b|his\b|her\b|their\b|him\b|me\b)([^,]{2,40}),\s*(.+)$/i.exec(s);
      // A view from the inside is no public line: "to Hel's own", "those who know", "the few", "her trusted" (review).
      if (pub && /\b(?:own|trust\w*|know\w*|closest|inner|few|secret\w*|initiates?)\b/i.test(pub[1])) continue;
      if (pub && !said) {
        // The subject's name off the front ("Gulli Vestaskr of the Whar carries ..."), then "is" or "he is".
        const words = pub[2].split(/\s+/);
        let i = 0;
        while (i < words.length && (/^[A-ZÀ-Þ]/.test(words[i]) || /^(?:of|the|de|von|van)$/i.test(words[i]) || /^(?:he|she|they)$/i.test(words[i]))) i += 1;
        let rest = words.slice(i).join(" ").replace(/^(?:is|are|was|were|seems?)\s+/i, "");
        rest = shorten(rest);
        if (rest.length > 8 && !ownWordsIn(rest, name)) said = rest;
        continue;
      }
      const lk = /^(?:He|She|They)\s+((?:wears|carries|has|bears|keeps|dresses|walks|speaks|stands|smells|never)\b.+)$/.exec(s);
      if (lk && !look) { const x = shorten(lk[1]); if (!ownWordsIn(x, name)) look = x; }
    }
    return { look, said };
  };
  /**
   * What the world says of a face, from its profile's public line ("To the world, X is a ...", "To the raiders, ..."), for
   * a clue: never a private one ("To those he trusts"), the face's own name never in it, short.
   */
  const PUBLIC = /To (?:the world|the raiders|the clans|every clan|the gathering|the folk|most|the village|the town|the valley|the people[^,]{0,30}|the vistani|barovians?)\s*, [^.]*?\b(?:is|are|was|were|seems?)\s+((?:a|an|the)\s[^.]{5,170})\./i;
  L.publicLine = (text, name = "") => {
    const m = PUBLIC.exec(String(text ?? ""));
    if (!m) return "";
    let said = m[1].trim();
    // The name's own words, not its titles ("Jarl Hjordis" may be "the jarl of the Risa").
    const title = /^(?:jarl|king|queen|lord|lady|sir|dame|father|mother|sister|brother|baron|baroness|count|countess|captain|chief|elder|the|old|young|saint)$/i;
    for (const w of String(name ?? "").split(/\s+/).filter((x) => x.length >= 4 && !title.test(x))) if (new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(said)) return "";
    if (said.length > 110) { const cut = said.lastIndexOf(",", 110); said = cut > 40 ? said.slice(0, cut) : said.slice(0, 110); }
    return said;
  };
  /** A face's clues for a faction set (up to three, trimmed); one already shown with the same words stays shown. */
  L.setClues = (record, key, id, texts) => {
    const e = record?.subjects?.[key];
    if (!e || !(e.factions ?? []).includes(id)) return record;
    const was = e.factionClues?.[id] ?? [];
    // Shown stays shown in its place (review: a typo fixed in a shown clue hid it again), or by its words.
    const list = (texts ?? []).map((x, i) => ({ text: String((typeof x === "object" ? x?.text : x) ?? "").trim(), at: i })).filter((x) => x.text).slice(0, 3)
      .map(({ text, at }) => ({ text, shown: !!(was[at]?.shown || was.find((c) => c.text === text)?.shown) }));
    const next = clone(record);
    next.subjects[key].factionClues ??= {};
    next.subjects[key].factionClues[id] = list;
    return next;
  };
  /** The next of a face's clues for a faction shown to the players. */
  L.revealNextClue = (record, key, id) => {
    const i = (record?.subjects?.[key]?.factionClues?.[id] ?? []).findIndex((c) => !c.shown);
    if (i < 0) return record;
    const next = clone(record);
    next.subjects[key].factionClues[id][i].shown = true;
    next.subjects[key].factionClues[id][i].shownAt ??= new Date().toISOString();
    return next;
  };
  /**
   * The factions as the board draws them: for a player only those known to them (revealed, shown, or known by a
   * membership or feud learned); every member a card, hooded (no name, no face, only the clues shown) until unmasked:
   * by the GM's one eye, a roll, or the whole faction shown (then only those the party has met). For the GM, every
   * faction and every name, with which are hooded for the players.
   */
  L.factionBoard = (record, { isGM = false, viewerId = null } = {}) => {
    const out = [];
    const visible = (e) => (typeof L.isPlayerVisible === "function" ? L.isPlayerVisible(e) : (e?.met?.count ?? 0) > 0);
    // Unmasked for the party (or for this player, learned privately): the one eye, a roll; the whole faction shown, those met.
    const unmasked = (f, k, e, viewer) => (e?.factionsKnown ?? []).includes(f.id) || (!!viewer && (e?.factionsKnownBy?.[viewer] ?? []).includes(f.id)) || (!!f.shown && visible(e));
    for (const f of record?.factions ?? []) {
      // Only the factions the GM revealed ; a
      // membership learned by a roll puts no roster here (review, 0.56.0).
      if (!isGM && !(f.known || f.shown)) continue;
      // A player's board holds only people the party has met (0.77.0, the GM: "the player side should only show people they
      // have met", over the earlier hoods for strangers): no hood for someone never met, as on the Web. One the GM or a roll named to them
      // stays, by name, as the party learned it.
      const all = Object.entries(record?.subjects ?? {}).filter(([k, e]) => !e?.extra && (e?.factions ?? []).includes(f.id)
        && (isGM || (e?.met?.count ?? 0) > 0 || (!!viewerId && e?.backstory?.userId === viewerId) || ((e?.factionsKnown ?? []).includes(f.id) || (!!viewerId && (e?.factionsKnownBy?.[viewerId] ?? []).includes(f.id)))));
      const card = ([k, e]) => {
        const clues = e.factionClues?.[f.id] ?? [];
        const masked = !!e.mask?.masked && !e.mask?.revealed;
        const isHead = f.head === k;
        // Unmasked by the whole faction shown, not by the one eye: the GM is offered no Hood again that would do the opposite.
        const byAll = !!f.shown && visible(e) && !(e.factionsKnown ?? []).includes(f.id);
        if (isGM) return { key: k, name: e.mask?.realName || e.name, img: e.mask?.realImg ?? e.img ?? null, hooded: !unmasked(f, k, e, null), byAll, fallen: e.fate?.kind === "dead", masked, isHead, clues: clues.map((c) => ({ text: c.text, shown: !!c.shown })) };
        // A masked stranger's hood shows no clue: one could tell who they are (review).
        if (!unmasked(f, k, e, viewerId)) return { key: null, name: null, img: null, hooded: true, fallen: false, masked: false, isHead, clues: masked ? [] : clues.map((c) => (c.shown ? c.text : null)) };
        return { key: k, name: e.name, img: e.img ?? null, hooded: false, fallen: e.fate?.kind === "dead" && !!e.fate?.shown, masked, isHead, clues: [] };
      };
      const cards = all.map(card);
      const head = cards.find((c) => c.isHead) ?? null;
      const members = cards.filter((c) => !c.isHead).sort((a, b) => a.hooded - b.hooded);
      out.push({ id: f.id, name: f.name, colour: f.colour, ink: L.factionInk(f.colour), about: f.about ?? "", known: !!(f.known || f.shown), shown: !!f.shown,
        head, members, total: cards.length, unmasked: cards.filter((c) => !c.hooded).length, ...(isGM ? { named: L.factionNameable(record, f.id).named, kept: L.factionKept(record, f.id) } : {}) });
    }
    // The revealed first, then those with members, then the rest (found live: a dozen empty factions above the Whar).
    return out.map((f, i) => ({ f, i })).sort((a, b) => (b.f.known - a.f.known) || ((b.f.total > 0) - (a.f.total > 0)) || (a.i - b.i)).map((x) => x.f);
  };

  /**
   * A token's factions for its hover card (0.57.0): for the GM each faction the face wears, how many of
   * it are unmasked, whether this one is, and whether the faction is revealed; for a player only memberships they know,
   * with the count only for a faction revealed. Null when there is nothing to show. For the GM given the face's page
   * `texts` ({ relationships, all }), the factions that page suggests too (0.58.0), clear ones first.
   */
  L.tokenFactionCard = (record, key, { isGM = false, viewerId = null, texts = null } = {}) => {
    const e = record?.subjects?.[key];
    if (!e) return null;
    // A player: nothing of a face they cannot see (never met, an extra), review.
    if (!isGM && (e.extra || !(typeof L.isPlayerVisible === "function" ? L.isPlayerVisible(e) : (e.met?.count ?? 0) > 0))) return null;
    const board = L.factionBoard(record, { isGM, viewerId });
    const out = [];
    for (const id of e.factions ?? []) {
      const f = (record.factions ?? []).find((x) => x.id === id);
      if (!f) continue;
      const b = board.find((x) => x.id === id) ?? null;
      const mine = b ? [b.head, ...b.members].find((c) => c?.key === key) ?? null : null;
      // A player: only as the board unmasks them (a hooded card has no key), else a membership they know of a faction not revealed.
      if (!isGM && !(b ? (mine && !mine.hooded) : L.factionSeenOn(record, f, key, viewerId))) continue;
      out.push({ id, name: f.name, colour: f.colour, ink: L.factionInk(f.colour), known: !!(f.known || f.shown),
        unmasked: b ? b.unmasked : null, total: b ? b.total : null, thisUnmasked: isGM ? !!(mine && !mine.hooded) : true });
    }
    // As Ties and factions reads a page: People and Beasts, never an extra (0.58.0).
    const suggestions = isGM && texts && !e.extra && ["People", "Beasts"].includes(e.kind ?? "People")
      ? L.proposeFactions(record, key, `${texts.relationships ?? ""} ${texts.all ?? ""}`).map((s) => {
        const f = (record.factions ?? []).find((x) => x.id === s.faction);
        return f ? { id: f.id, name: f.name, colour: f.colour, ink: L.factionInk(f.colour), label: s.label, weak: s.score === 0 } : null;
      }).filter(Boolean).sort((a, b) => a.weak - b.weak) : [];
    if (!out.length && !suggestions.length) return null;
    const card = { key, name: isGM ? (e.mask?.realName || e.name) : e.name, factions: out, suggestions };
    // The right faction (0.58.0): every faction they
    // are not in, the suggested ones first, for the GM's picker.
    if (isGM) {
      const worn = new Set(e.factions ?? []), sug = new Set(suggestions.map((s) => s.id));
      card.put = [...(record.factions ?? []).filter((f) => !worn.has(f.id) && sug.has(f.id)), ...(record.factions ?? []).filter((f) => !worn.has(f.id) && !sug.has(f.id))]
        .map((f) => ({ id: f.id, name: f.name, suggested: sug.has(f.id), everyone: !!f.shown }));
    }
    return card;
  };

  /** The factions the party knows (The Lore's pages): shown, a membership or a feud learned by the party. */
  L.loreFactions = (record) => (record?.factions ?? []).filter((f) => L.factionKnown(record, f, null));
  /** Whether this player holds anything of this face's factions privately, to share (review, 0.54.0). */
  L.hasPrivateFactions = (record, key, userId) => {
    if (!userId) return false;
    if ((record?.subjects?.[key]?.factionsKnownBy?.[userId] ?? []).length) return true;
    return (record?.feuds ?? []).some((f) => !f.shown && (f.knownBy ?? []).some((k) => k.user === userId && k.key === key));
  };
  /** What a player held privately of a face's factions becomes the party's, into a record already cloned (L.shareRecord). */
  L.shareFactionsInto = (next, key, userId, stamp = { at: new Date().toISOString(), gameDate: null }) => {
    const e = next?.subjects?.[key];
    const mine = e?.factionsKnownBy?.[userId] ?? [];
    if (e && mine.length) {
      e.factionsKnown = [...new Set([...(e.factionsKnown ?? []), ...mine])];
      e.factionsLearnedAt ??= {};
      for (const id of mine) e.factionsLearnedAt[id] ??= stamp;
      delete e.factionsKnownBy[userId];
    }
    for (const f of next?.feuds ?? []) {
      if (!(f.knownBy ?? []).some((k) => k.user === userId && k.key === key)) continue;
      f.shown = true;
      f.learnedAt ??= stamp;
      f.knownBy = f.knownBy.filter((k) => !(k.user === userId && k.key === key));
    }
    return next;
  };

  /**
   * What a Size Up teaches of a face's factions (0.54.0): from the Learned band, each faction the GM confirmed it wears
   * that the players do not know of it yet (a shown one they know already); at the Secret band, one hidden feud of those factions.
   */
  L.factionLearning = (record, key, band, { viewerId = null } = {}) => {
    const e = record?.subjects?.[key];
    if (!e || !["learned", "secret"].includes(band)) return { memberships: [], feud: null };
    // A stranger not unmasked teaches nothing of their factions: it would say who they are (review, 0.54.0).
    if (e.mask?.masked && !e.mask?.revealed) return { memberships: [], feud: null };
    const byId = new Map((record.factions ?? []).map((f) => [f.id, f]));
    const worn = (e.factions ?? []).filter((id) => byId.has(id));
    const memberships = worn.filter((id) => !L.factionSeenOn(record, byId.get(id), key, viewerId));
    const feud = band === "secret" ? ((record.feuds ?? []).find((f) => byId.has(f.a) && byId.has(f.b) && !L.feudSeen(f, viewerId) && (worn.includes(f.a) || worn.includes(f.b)))?.id ?? null) : null;
    return { memberships, feud };
  };
  /** What was learned, kept: the memberships known to the party, the feud shown. */
  L.learnFactions = (record, key, { memberships = [], feud = null } = {}, { privateTo = null, stamp = { at: new Date().toISOString(), gameDate: null } } = {}) => {
    if (!memberships.length && !feud) return record;
    const next = clone(record);
    const e = next.subjects?.[key];
    // When each was learned, for The Lore's faction pages , with the campaign's date when it keeps one;
    // the party's learning only: a private read is stamped when it is shared (review).
    if (e && memberships.length && !privateTo) { e.factionsLearnedAt ??= {}; for (const id of memberships) e.factionsLearnedAt[id] ??= stamp; }
    // Kept by the learner alone when knowledge is private (review, 0.54.0), until they share it.
    if (e && memberships.length) {
      if (privateTo) { e.factionsKnownBy ??= {}; e.factionsKnownBy[privateTo] = [...new Set([...(e.factionsKnownBy[privateTo] ?? []), ...memberships])]; }
      else e.factionsKnown = [...new Set([...(e.factionsKnown ?? []), ...memberships])];
    }
    const f = feud ? (next.feuds ?? []).find((x) => x.id === feud) : null;
    if (f && !privateTo) f.learnedAt ??= stamp;
    if (f && privateTo) { if (!(f.knownBy ?? []).some((k) => k.user === privateTo)) f.knownBy = [...(f.knownBy ?? []), { user: privateTo, key }]; }
    else if (f) f.shown = true;
    return next;
  };
  /** "the Whar", "the Baendur", "Jilrog's Frost Giants": a faction's name after "of". */
  L.factionPhrase = (name) => { const n = String(name ?? "").trim(); return /'s\b/i.test(n) ? n : `the ${n.replace(/^the\s+/i, "")}`; };
  const factionPill = (f) => { const c = /^#[0-9a-f]{6}$/i.test(f?.colour ?? "") ? f.colour : "#d4b25f"; return `<span class="lk-fac-pill ink-${L.factionInk(c)}" style="--fac: ${c}">${L.escape(f?.name ?? "")}</span>`; };
  /**
   * The lines a Size Up adds after the lore : "Athils is of the Whar, as Gulli is." with the faction's
   * colour, and a feud as two pills. HTML, every name escaped.
   */
  L.factionLearnHtml = (record, key, { memberships = [], feud = null } = {}, { t = (k) => k, name = "", viewerId = null } = {}) => {
    const out = [];
    const byId = new Map((record?.factions ?? []).map((f) => [f.id, f]));
    const list = (names) => (names.length > 3 ? t("LOREKEEPER.Learn.List", { list: names.slice(0, 3).join(", "), last: t("LOREKEEPER.Learn.Others") }) : t("LOREKEEPER.Learn.List", { list: names.slice(0, -1).join(", "), last: names.at(-1) }));
    for (const id of memberships) {
      const f = byId.get(id);
      if (!f) continue;
      // Others of it the party knows: met, and their membership known (or the faction shown).
      const mates = Object.entries(record.subjects ?? {}).filter(([k, m]) => k !== key && !m?.extra && (m?.met?.count ?? 0) > 0 && (m?.factions ?? []).includes(id) && L.factionSeenOn(record, f, k, viewerId)).map(([, m]) => m.name);
      const faction = L.factionPhrase(f.name);
      const text = !mates.length ? t("LOREKEEPER.Learn.Of", { name, faction })
        : mates.length === 1 ? t("LOREKEEPER.Learn.OfAsOne", { name, faction, mate: mates[0] })
          : t("LOREKEEPER.Learn.OfAsMany", { name, faction, mates: list(mates) });
      out.push(`<p class="lk-learned">${factionPill(f)} ${L.escape(text)}</p>`);
    }
    const fd = feud ? (record?.feuds ?? []).find((x) => x.id === feud) : null;
    if (fd && byId.has(fd.a) && byId.has(fd.b)) out.push(`<p class="lk-learned">${factionPill(byId.get(fd.a))} ${L.escape(t(`LOREKEEPER.Feud.${fd.bond}`))} ${factionPill(byId.get(fd.b))}</p>`);
    return out;
  };

  /**
   * The factions a profile names (0.52.0), each with the sentence that names it, as a suggestion for the GM: one the
   * face wears, or the GM dismissed for this face, is not suggested again. Whole names only, four letters at least.
   */
  L.proposeFactions = (record, key, text) => {
    const e = record?.subjects?.[key];
    if (!e || !String(text ?? "").trim()) return [];
    const worn = new Set(e.factions ?? []);
    const dismissed = new Set(record.factionsDismissed ?? []);
    // By its name or any other name the book uses for it (0.53.0: "the Lutans", "the Wisest"), three letters at least (Örn).
    const facs = (record.factions ?? []).filter((f) => !worn.has(f.id) && !dismissed.has(`${key}|${f.id}`) && factionNames(f).length);
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const edge = "a-z0-9\\u00c0-\\u024f";
    // Another face's own "of the" ("faces Oda of the Örn"): theirs, not this face's (0.54.0, the real books).
    // Names, not titles: "Jarl Hjordis" lends "hjordis", never "jarl" ("is jarl of the Whar" is the face's own).
    const TITLE = /^(?:jarl|king|queen|lord|lady|sir|dame|father|mother|sister|brother|baron|baroness|count|countess|captain|chief|elder|the|old|young|saint|st\.?)$/i;
    // Never this face's own name words (a shared surname: "Urwin Martikov of the Keepers" beside Danika Martikov), nor a
    // role noun a plain stat block is named for ("Berserker", "Wereraven"), review 0.54.0.
    const ownWords = new Set([e.name, e.mask?.realName, ...(e.aliases ?? [])].filter(Boolean).flatMap((n) => L.normName(n).split(" ")));
    const others = new Set(Object.entries(record.subjects ?? {}).filter(([k, x]) => k !== key && x?.name).flatMap(([, x]) => { const n = L.normName(x.name); return [n, ...n.split(" ").filter((w) => !TITLE.test(w))]; })
      .filter((n) => n.length >= 3 && !ownWords.has(n) && !ROLE_WORD.test(n)));
    // A word after "the", "a" or "an" is a role ("the keeper of the völv's vault", "a maid of Wachterhaus"), not a person.
    const othersOf = (clause) => {
      const m = /(?:^|\s)([\p{L}\w'-]+)\s+([\p{L}\w'-]+)\s+of\s+(?:the\s+)?$/iu.exec(` ${clause}`) ?? /(?:^|\s)()([\p{L}\w'-]+)\s+of\s+(?:the\s+)?$/iu.exec(` ${clause}`);
      if (!m) return false;
      const [before, word] = [m[1].toLowerCase(), m[2].toLowerCase()];
      if (/^(?:the|a|an|his|her|their|its)$/.test(before) || TITLE.test(word)) return false;
      return others.has(word) || others.has(`${before} ${word}`);
    };
    // Every sentence that names it and passes, scored by how plainly it says membership; the best is offered (0.54.0).
    const best = new Map();
    L.sentencesOf(text).forEach((sentence, at) => {
      const hay = L.normName(sentence);
      for (const f of facs) {
        let m = null;
        for (const n of factionNames(f).sort((a, b) => b.length - a.length)) { if (!hay.includes(n)) continue; m = new RegExp(`(^|[^${edge}])${esc(n)}(?=$|[^${edge}])`, "i").exec(hay); if (m) break; }
        if (!m) continue;
        // "a sworn enemy of the Order", "a rival of the Keepers": named, but no member (review).
        const before = hay.slice(0, m.index + m[1].length);
        const clause = lastPart(before.slice(Math.max(before.lastIndexOf(","), before.lastIndexOf(";"), before.lastIndexOf(":")) + 1));
        // Nor "an ally of the Whar's petition", "counts the Risa as allies": a friend from outside (0.53.0, the real books).
        if (["enemy", "rival"].includes(L.bondWordKind?.(clause) ?? "") || OUTSIDER.test(clause) || NOT_AMONG.test(clause) || SUFFERED_BY.test(clause) || ABOUT_IT.test(clause) || othersOf(clause)) continue;
        // Nor "Baba Lysaga wants ... the Keepers of the Feather destroyed": enmity or harm after it, to the next comma, when
        // wished (found live in Strahd and Raiders); "led the Snow Cloaks slain by the Whar" leaves her theirs.
        const after = hay.slice(m.index + m[0].length).split(/[,;:]/)[0];
        if (ISLAND_AFTER.test(after) || OUTSIDER.test(firstPart(after))) continue;
        if (WISHED.test(hay.slice(0, m.index + m[1].length)) && (L.bondWordKind?.(after) === "enemy" || HARM_AFTER.test(after))) continue;
        const score = membershipScore(clause, hay, m.index + m[1].length, hay.slice(m.index + m[0].length));
        const was = best.get(f.id);
        if (!was || score > was.score) best.set(f.id, { key, faction: f.id, label: sentence, score, at });
      }
    });
    return [...best.values()].sort((x, y) => x.at - y.at).map(({ key: k, faction, label, score }) => ({ key: k, faction, label, score }));
  };
  /** A faction the book suggested, confirmed: the face wears it (and any dismissal of it is forgotten). */
  L.confirmFactionSuggestion = (record, key, id) => {
    const next = L.setFactions(record, key, [...(record?.subjects?.[key]?.factions ?? []), id]);
    if (next === record) return record;
    next.factionsDismissed = (next.factionsDismissed ?? []).filter((x) => x !== `${key}|${id}`);
    return next;
  };
  /** A faction the book suggested, dismissed for this face: never suggested for it again. */
  L.dismissFactionSuggestion = (record, key, id) => {
    const next = clone(record);
    next.factionsDismissed = [...new Set([...(next.factionsDismissed ?? []), `${key}|${id}`])];
    return next;
  };

  /**
   * Who wears each faction (0.52.0): every faction and member for the GM; for a player only the factions shown, only
   * members they may see, and only when two or more are known (one member links no one).
   */
  L.factionGroups = (record, { isGM = false, visibleKeys = null, viewerId = null } = {}) => {
    const cands = [];
    for (const f of record?.factions ?? []) {
      if (!isGM && !L.factionKnown(record, f, viewerId)) continue;
      // A player sees the members they know of it (0.54.0: shown, or learned, by the party or privately by them).
      const members = Object.entries(record?.subjects ?? {}).filter(([k, e]) => !e?.extra && (e?.factions ?? []).includes(f.id) && (isGM || (visibleKeys?.has?.(k) && L.factionSeenOn(record, f, k, viewerId)))).map(([k]) => k);
      if (members.length) cands.push({ f, members });
    }
    // One member alone links no one (0.52.0), unless a feud they know ties it to another banner of theirs (review, 0.54.0).
    const banner = new Set(cands.map((c) => c.f.id));
    const feuded = (id) => (record?.feuds ?? []).some((x) => (isGM || L.feudSeen(x, viewerId)) && ((x.a === id && banner.has(x.b)) || (x.b === id && banner.has(x.a))));
    const out = [];
    for (const { f, members } of cands) {
      if (!isGM && members.length < 2 && !feuded(f.id)) continue;
      out.push({ id: f.id, name: f.name, colour: f.colour, shown: !!f.shown, members });
    }
    return out;
  };


  /** The factions a face wears and who else wears each, by the same rules (0.52.0); the GM sees real names. */
  L.factionMatesOf = (record, key, { isGM = false, visibleKeys = null, viewerId = null } = {}) => {
    const e = record?.subjects?.[key];
    if (!e) return [];
    const out = [];
    for (const id of e.factions ?? []) {
      const f = (record.factions ?? []).find((x) => x.id === id);
      if (!f || (!isGM && !L.factionSeenOn(record, f, key, viewerId))) continue;
      const mates = Object.entries(record.subjects).filter(([k, m]) => k !== key && !m?.extra && (m?.factions ?? []).includes(id) && (isGM || (visibleKeys?.has?.(k) && L.factionSeenOn(record, f, k, viewerId))))
        .map(([k, m]) => ({ key: k, name: isGM ? (m.mask?.realName || m.name) : m.name, img: m.img ?? null }));
      // Its feuds : the GM's all, a hidden one faded; a player's as learned or shown.
      const feuds = (record.feuds ?? []).filter((x) => (x.a === f.id || x.b === f.id) && (isGM || L.feudSeen(x, viewerId))).map((x) => {
        const mine = x.a === f.id;
        const o = (record.factions ?? []).find((y) => y.id === (mine ? x.b : x.a));
        return o ? { id: x.id, bond: x.bond, mine, shown: !!x.shown, hidden: isGM && !x.shown, other: { id: o.id, name: o.name, colour: o.colour, ink: L.factionInk(o.colour) } } : null;
      }).filter(Boolean);
      // Whether the players learned this face wears it (0.54.0): the GM's note says so rather than "hidden from players".
      const learned = (e.factionsKnown ?? []).includes(id);
      // A player who learned it privately, for the GM's note (review, 0.55.0).
      const privately = !learned && Object.values(e.factionsKnownBy ?? {}).some((l) => (l ?? []).includes(id));
      const level = L.factionRevealLevel(f);
      out.push({ id: f.id, name: f.name, colour: f.colour, crest: f.crest ?? null, ink: L.factionInk(f.colour), shown: !!f.shown, learned, privately, mates, feuds,
        ...(isGM ? { level, revealed: level !== "hidden", hooded: level === "hooded", ...L.factionNameable(record, f.id), kept: L.factionKept(record, f.id) } : {}) });
    }
    return out;
  };

  /** A suspicion pinned between two cards, with its note. */
  L.addSuspicion = (record, { a, b, label = "", by = null, at = new Date().toISOString() } = {}) => {
    if (!a || !b || a === b || !record?.subjects?.[a] || !record?.subjects?.[b]) return { record, id: null };
    const next = clone(record);
    next.suspicions ??= [];
    const id = `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    next.suspicions.push({ id, a, b, label: String(label ?? "").trim().slice(0, 80), by, at });
    return { record: next, id };
  };
  // ---- The Pinboard as the GM's own board, and marks drawn on it (0.104.0) ----
  /** The boards to start from; any can take an image of the GM's own instead. */
  L.BOARD_PRESETS = Object.freeze(["cork", "wood", "velvet", "slate", "barovia", "map", "stone", "tavern"]);
  L.BOARD_PAPERS = Object.freeze(["index", "parchment", "plain", "vellum", "notice"]);
  // A path or URL as Foundry's file picker gives it (spaces and brackets allowed); never a quote, angle or backslash that could leave a style.
  const IMAGE = /^(?!\s*(javascript|data):)[^"'<>\\\n\r]{1,400}$/i;
  /** The board's look as saved, every part checked: an image only as a plain path, never one that could break out of a style. */
  // 0.105.0: a whole pack's pieces (pins, string, handwriting, a board image that tiles), and which pack it came from.
  L.boardLookOf = (saved = {}) => ({
    ...L.packPieces(saved),
    pack: typeof saved?.pack === "string" && /^[a-z0-9]{1,24}$/i.test(saved.pack) ? saved.pack : "",
    draw: saved?.draw !== false
  });
  /** The tools on the belt, the colours, and how much a board may hold. */
  L.MARK_TOOLS = Object.freeze(["pen", "circle", "arrow", "note"]);
  L.MARK_COLOURS = Object.freeze(["#5ec8ff", "#ff7a7a", "#ffe066", "#9cff9c"]);
  L.MARK_LIMITS = Object.freeze({ points: 240, perUser: 120, total: 600, text: 140 });
  /**
   * A mark as it may be kept: a known tool and colour, its points rounded and capped, a note's words cut short; `near` a
   * face's key it sits beside (its points measured from that card's pin, so it follows the card). Null when it is nothing.
   */
  L.cleanMark = (mark, { by = null, at = new Date().toISOString() } = {}) => {
    const tool = L.MARK_TOOLS.includes(mark?.tool) ? mark.tool : null;
    if (!tool) return null;
    const num = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(-6000, Math.min(6000, n)) : null; };
    let pts = (Array.isArray(mark?.pts) ? mark.pts : []).map((p) => [num(p?.[0]), num(p?.[1])]).filter((p) => p[0] !== null && p[1] !== null);
    if (pts.length > L.MARK_LIMITS.points) { const step = pts.length / L.MARK_LIMITS.points; pts = Array.from({ length: L.MARK_LIMITS.points }, (_, i) => pts[Math.floor(i * step)]); }
    const need = tool === "note" ? 1 : tool === "pen" ? 2 : 2;
    if (pts.length < need) return null;
    if (tool === "circle" || tool === "arrow") pts = [pts[0], pts[pts.length - 1]];
    if (tool === "note") pts = [pts[0]];
    const text = tool === "note" ? String(mark?.text ?? "").trim().slice(0, L.MARK_LIMITS.text) : "";
    if (tool === "note" && !text) return null;
    return { id: String(mark?.id ?? "").match(/^m[a-z0-9]{4,20}$/) ? mark.id : `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      tool, colour: L.MARK_COLOURS.includes(mark?.colour) ? mark.colour : L.MARK_COLOURS[0], near: typeof mark?.near === "string" && mark.near ? mark.near.slice(0, 200) : null, pts, text, by, at,
      // A note that asks the GM "is this right?" (12A); the answer is never the sender's to give.
      ...(tool === "note" && mark?.ask ? { ask: true } : {}) };
  };
  /** A mark kept on the record: its maker's oldest go past their share, the board's oldest past the whole. */
  L.addMark = (record, mark, { by = null } = {}) => {
    const m = L.cleanMark(mark, { by });
    if (!m || (m.near && !record?.subjects?.[m.near])) return { record, id: null };
    const next = clone(record);
    next.marks = (next.marks ?? []).filter((x) => x.id !== m.id);
    next.marks.push(m);
    const mine = next.marks.filter((x) => x.by === by);
    if (mine.length > L.MARK_LIMITS.perUser) { const drop = new Set(mine.slice(0, mine.length - L.MARK_LIMITS.perUser).map((x) => x.id)); next.marks = next.marks.filter((x) => !drop.has(x.id)); }
    if (next.marks.length > L.MARK_LIMITS.total) next.marks = next.marks.slice(-L.MARK_LIMITS.total);
    return { record: next, id: m.id };
  };
  /** Marks rubbed out: those `ids`, or every one of `by`'s, or all (the GM's Clear every mark); only `by`'s own unless `any`. */
  L.removeMarks = (record, { ids = null, by = null, all = false, any = false } = {}) => {
    const next = clone(record);
    const pick = new Set(ids ?? []);
    next.marks = (next.marks ?? []).filter((x) => {
      const target = all || (ids ? pick.has(x.id) : x.by === by);
      return !(target && (any || x.by === by));
    });
    return next;
  };
  /** The marks a viewer sees: any on the board, but one beside a face only where that face is on their board. */
  L.marksSeen = (record, cardKeys) => (record?.marks ?? []).filter((m) => !m.near || cardKeys.has(m.near));
  /** Which card a mark is beside: the pin nearest its middle, within reach, else none. */
  L.markNear = (pts, pins, reach = 260) => {
    if (!pts?.length) return null;
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    let best = null, d = reach;
    for (const [key, p] of pins) { const dd = Math.hypot(p.x - cx, p.y - cy); if (dd < d) { d = dd; best = key; } }
    return best;
  };

  L.removeSuspicion = (record, id) => {
    const next = clone(record);
    next.suspicions = (next.suspicions ?? []).filter((s) => s.id !== id);
    return next;
  };
  /**
   * The GM confirms a suspicion: the pair's tie, one only (0.65.0, the audit: a second tie for the pair was made, and edits
   * reached only the first). A tie the pair has keeps its kind and words (the suspicion's words fill none); otherwise a new one.
   * Told by L.revealTieNow, as every tie is: its What befell lines and Lore pages with it.
   */
  L.confirmSuspicion = (record, id) => {
    const s = (record?.suspicions ?? []).find((x) => x.id === id);
    if (!s) return record;
    const next = L.removeSuspicion(record, id);
    next.ties ??= [];
    const key = L.tieKey(s.a, s.b);
    const had = next.ties.find((x) => L.tieKey(x.a, x.b) === key);
    // Whose guess it was and when the GM took it up (0.106.0): the Answers tab and Tonight read them.
    // A tie the pair already had keeps its words, so the party's own are kept beside them (found live, 0.107.0).
    const took = { suspectedBy: s.by ?? null, confirmedAt: new Date().toISOString(), guess: String(s.label ?? "") };
    if (had) { if (!String(had.label ?? "").trim()) had.label = s.label; Object.assign(had, { ...took, suspectedBy: had.suspectedBy ?? took.suspectedBy }); }
    else { const [a, b] = s.a < s.b ? [s.a, s.b] : [s.b, s.a]; next.ties.push({ a, b, kind: "bond", label: s.label, revealed: false, source: "suspicion", at: s.at ?? new Date().toISOString(), ...took }); }
    next.tiesDismissed = (next.tiesDismissed ?? []).filter((k) => k !== key);
    return next;
  };

  /** A tie the GM made from the party's guess: one made new from it, or one the pair already had that a guess was confirmed onto. */
  L.tieFromGuess = (tie) => !!tie && (tie.source === "suspicion" || !!tie.confirmedAt);
  // ---- The party's threads (0.105.0): every suspicion listed beside the board, judged by the GM ----
  /** The GM's word on a suspicion: "no" (not so; it stays, greyed, so the party sees it), or null (a guess again). */
  L.judgeSuspicion = (record, id, verdict = null) => {
    const next = clone(record);
    const s = (next.suspicions ?? []).find((x) => x.id === id);
    if (!s) return record;
    if (verdict === "no") { s.verdict = "no"; s.judgedAt = new Date().toISOString(); } else { delete s.verdict; delete s.judgedAt; }
    return next;
  };
  /**
   * The threads list (9B): the party's guesses newest first, then those the GM made ties, then those the GM said were not so.
   * A tie made from a suspicion shows to a player once it is told, and only between two cards on their board.
   */
  L.threadsList = (record, model, { isGM = false, viewerId = null } = {}) => {
    const cards = new Map((model?.columns ?? []).flatMap((c) => c.cards).filter((c) => !c.ghost).map((c) => [c.key, c.name]));
    const at = (x) => Date.parse(x ?? "") || 0;
    const rows = (model?.suspicions ?? []).filter((s) => !L.isPracticeKey(s.a) && !L.isPracticeKey(s.b)).map((s) => ({ id: s.id, a: s.a, b: s.b, aName: cards.get(s.a) ?? "", bName: cards.get(s.b) ?? "", label: s.label ?? "", by: s.by ?? null,
      status: s.verdict === "no" ? "no" : "guess", mine: !!viewerId && s.by === viewerId, at: (record?.suspicions ?? []).find((x) => x.id === s.id)?.at ?? null }));
    for (const tie of record?.ties ?? []) {
      if (!L.tieFromGuess(tie) || !cards.has(tie.a) || !cards.has(tie.b) || (!isGM && !tie.revealed)) continue;
      rows.push({ id: L.tieKey(tie.a, tie.b), a: tie.a, b: tie.b, aName: cards.get(tie.a), bName: cards.get(tie.b), label: tie.guess || tie.label || "", by: null, status: "tie", told: !!tie.revealed, mine: false, at: tie.revealedAt ?? tie.at ?? null });
    }
    const rank = { guess: 0, tie: 1, no: 2 };
    return rows.sort((x, y) => rank[x.status] - rank[y.status] || at(y.at) - at(x.at));
  };

  // ---- Is this right? (0.105.0): a player's sticky note asks the GM, whose answer is stamped on it ----
  L.MARK_ANSWERS = Object.freeze(["right", "wrong", "warmer", "notyet"]);
  /** The GM's answer on a note that asks (null takes it off). */
  L.answerMark = (record, id, answer = null) => {
    const next = clone(record);
    const m = (next.marks ?? []).find((x) => x.id === id && x.tool === "note" && x.ask);
    if (!m) return record;
    if (L.MARK_ANSWERS.includes(answer)) { m.answer = answer; m.answeredAt = new Date().toISOString(); } else { delete m.answer; delete m.answeredAt; }
    return next;
  };
  /** The notes still waiting on the GM's answer. */
  L.marksAsking = (record) => (record?.marks ?? []).filter((m) => m.tool === "note" && m.ask && !m.answer);

  // ---- What the party learned of a face, and when (0.105.0) ----
  /**
   * A face's story for this viewer: each meeting and What befell line as the Timeline shows them, each band learned, each
   * faction learned, each tie told, grouped by the board's sessions (`model.sessionOf`), oldest first. Rows with no moment
   * gather first under `before`.
   */
  L.cardStory = (record, key, model, { isGM = false, viewerId = null, t = (k) => k, words = null } = {}) => {
    const e = record?.subjects?.[key];
    if (!e) return [];
    const rows = [];
    const lines = L.timelineRows(L.timelineModel(record, { isGM, t, viewerId }).filter((r) => r.key === key), record, { isGM, dates: L.dateCtx(record, { t }), t });
    for (const r of lines) rows.push({ at: r.at, text: r.text, kind: r.met ? "met" : "befell" });
    for (const b of L.BANDS) {
      const h = e.bands?.[b];
      if (!h || (!isGM && h.privateTo && !(viewerId && h.privateTo.includes(viewerId)))) continue;
      if (h.at) rows.push({ at: h.at, text: t("LOREKEEPER.Board.StoryBand", { band: L.bandName(b, { kind: e.kind, words, t, heading: true }) }), kind: "band", band: b });
    }
    for (const f of record?.factions ?? []) {
      if (!(e.factions ?? []).includes(f.id) || !(isGM || L.factionSeenOn(record, f, key, viewerId))) continue;
      const when = e.factionsLearnedAt?.[f.id]?.at;
      if (when) rows.push({ at: when, text: t("LOREKEEPER.Board.StoryFaction", { faction: f.name }), kind: "faction" });
    }
    const nameOf = (k) => { const o = record.subjects?.[k]; return !o ? "" : isGM ? (o.mask?.realName || o.name) : (L.mayView ? L.mayView(o, viewerId) : L.isPlayerVisible(o)) ? o.name : ""; };
    for (const tie of record?.ties ?? []) {
      if (tie.a !== key && tie.b !== key) continue;
      const when = tie.revealed ? tie.revealedAt : isGM ? tie.at : null;
      const other = nameOf(tie.a === key ? tie.b : tie.a);
      if (!when || !other) continue;
      rows.push({ at: when, text: t(String(tie.label ?? "").trim() ? "LOREKEEPER.Board.StoryTieSaid" : "LOREKEEPER.Board.StoryTie", { name: other, words: String(tie.label ?? "").trim() }), kind: "tie", told: !!tie.revealed });
    }
    const time = (x) => Date.parse(x ?? "") || 0;
    rows.sort((a, b) => time(a.at) - time(b.at));
    const groups = new Map();
    for (const r of rows) {
      const i = typeof model?.sessionOf === "function" ? model.sessionOf(r.at) : -1;
      (groups.get(i) ?? groups.set(i, { index: i, label: i >= 0 ? model.sessions[i]?.label ?? "" : t("LOREKEEPER.Web.Before"), rows: [] }).get(i)).rows.push(r);
    }
    return [...groups.values()].sort((a, b) => a.index - b.index);
  };

  // ---- A faction's story (0.106.0): its card and what the party learned of it, session by session ----
  /**
   * A faction for one viewer, from the board's (L.factionBoard) and the record's moments: the groups of what was learned, oldest
   * first (meetings with its known members, memberships learned, clues shown, the faction revealed or shown whole, its feuds, the
   * party's notes on it), and its card as it stood by `upTo` (a session index of `model`, null for now): members and feuds
   * learned later marked `later`. Null for a faction this viewer may not see.
   */
  L.factionStory = (record, id, model, { isGM = false, viewerId = null, t = (k) => k, userName = (x) => x ?? "", upTo = null } = {}) => {
    const f = (record?.factions ?? []).find((x) => x.id === id);
    const board = L.factionBoard(record, { isGM, viewerId }).find((x) => x.id === id);
    if (!f || !board) return null;
    const subjects = record?.subjects ?? {};
    const sessionOf = (at) => (typeof model?.sessionOf === "function" ? model.sessionOf(at) : -1);
    const cut = upTo === null || upTo === undefined ? null : upTo;
    const later = (at) => cut !== null && !!at && sessionOf(at) > cut;
    const rows = [];
    const named = [board.head, ...board.members].filter((c) => c && c.key && !c.hooded);
    for (const c of named) {
      const e = subjects[c.key];
      const met = e?.met?.first?.at ?? e?.met?.meetings?.[0]?.at ?? null;
      if (met) rows.push({ at: met, kind: "met", text: t("LOREKEEPER.Factions.StoryMet", { name: c.name }) });
      const learned = e?.factionsLearnedAt?.[id]?.at ?? null;
      if (learned) rows.push({ at: learned, kind: "member", text: t("LOREKEEPER.Factions.StoryMember", { name: c.name }) });
    }
    // Clues the party was shown on its hooded members, each in its own words.
    for (const [k, e] of Object.entries(subjects)) for (const c of e?.factionClues?.[id] ?? []) if (c.shown && c.shownAt && (isGM || !(e.mask?.masked && !e.mask?.revealed))) rows.push({ at: c.shownAt, kind: "clue", text: t("LOREKEEPER.Factions.StoryClue", { text: c.text }) });
    if (f.knownAt) rows.push({ at: f.knownAt, kind: "known", text: t("LOREKEEPER.Factions.StoryKnown") });
    if (f.shownAt) rows.push({ at: f.shownAt, kind: "shown", text: t("LOREKEEPER.Factions.StoryShown") });
    const facName = (x) => (record.factions ?? []).find((o) => o.id === x);
    const feuds = [];
    for (const fd of record?.feuds ?? []) {
      if (fd.a !== id && fd.b !== id) continue;
      const other = facName(fd.a === id ? fd.b : fd.a);
      if (!other || !(isGM || L.feudSeen(fd, viewerId))) continue;
      const at = fd.shown ? (fd.shownAt ?? fd.learnedAt?.at ?? null) : (fd.learnedAt?.at ?? null);
      feuds.push({ name: other.name, colour: other.colour, bond: fd.bond, at, later: later(at) });
      if (at) rows.push({ at, kind: "feud", text: t("LOREKEEPER.Factions.StoryFeud", { name: other.name }) });
    }
    for (const n of record?.partyNotes ?? []) if (n.about?.kind === "faction" && n.about.id === id && n.at) rows.push({ at: n.at, kind: "note", text: t("LOREKEEPER.Factions.StoryNote", { name: userName(n.by), text: n.text }) });
    // 0.135.0 (faction clocks): each clock that filled; a player reads only those told to the table, masked names masked.
    for (const x of f.clockFills ?? []) if (x?.at && (isGM || x.told === "table")) rows.push({ at: x.at, kind: "clock", text: t("LOREKEEPER.FactionClock.StoryFilled", { goal: isGM ? x.goal : L.maskLabel(record, x.goal) }) });
    // 2026-11-27 (while you were away): what the world heard of them while the party was gone; a player reads only what was told.
    for (const x of f.awayLines ?? []) if (x?.at && x.text && (isGM || x.told === "table")) rows.push({ at: x.at, kind: "away", text: t("LOREKEEPER.WhileAway.StoryRow", { text: isGM ? x.text : L.maskLabel(record, x.text) }) });
    const time = (x) => Date.parse(x ?? "") || 0;
    rows.sort((a, b) => time(a.at) - time(b.at));
    const groups = new Map();
    for (const r of rows) {
      const i = sessionOf(r.at);
      (groups.get(i) ?? groups.set(i, { index: i, label: i >= 0 ? model.sessions[i]?.label ?? "" : t("LOREKEEPER.Web.Before"), rows: [] }).get(i)).rows.push(r);
    }
    // The card as it stood: a member is "later" when the party learned of them (by name) after the session replayed.
    const memberThen = (c) => {
      if (!c.key || c.hooded) return { ...c, later: false };
      const e = subjects[c.key];
      const at = e?.factionsLearnedAt?.[id]?.at ?? (f.shown ? f.shownAt : null) ?? e?.met?.first?.at ?? null;
      return { ...c, later: later(at) };
    };
    return { id, name: board.name, colour: board.colour, ink: board.ink, about: board.about, total: board.total, unmasked: board.unmasked,
      head: board.head ? memberThen(board.head) : null, members: board.members.map(memberThen), feuds, groups: [...groups.values()].sort((a, b) => a.index - b.index) };
  };

  // ---- Answers (0.106.0): the GM's word on each thing a player asked, on their home ----
  /**
   * One player's asks: their notes that ask the GM, and their strings. Each with its state ("waiting", or the answer; a string's
   * "tie" once told, "no"), when it was answered, and whether that is since `seen` (ms). A string the GM took up but has not told
   * stays "waiting", so nothing is given away. Newest answers first, then those still waiting.
   */
  L.answersList = (record, { viewerId = null, seen = 0, names = (k) => k } = {}) => {
    if (!viewerId) return [];
    const time = (x) => Date.parse(x ?? "") || 0;
    const rows = [];
    for (const m of record?.marks ?? []) if (m.tool === "note" && m.ask && m.by === viewerId) rows.push({ id: m.id, kind: "note", text: m.text, state: m.answer ?? "waiting", at: m.answeredAt ?? null, asked: m.at ?? null });
    for (const x of record?.suspicions ?? []) if (x.by === viewerId) rows.push({ id: x.id, kind: "string", a: names(x.a), b: names(x.b), text: x.label ?? "", state: x.verdict === "no" ? "no" : "waiting", at: x.verdict === "no" ? x.judgedAt ?? null : null, asked: x.at ?? null });
    for (const tie of record?.ties ?? []) if (L.tieFromGuess(tie) && tie.suspectedBy === viewerId) {
      const told = !!tie.revealed;
      rows.push({ id: L.tieKey(tie.a, tie.b), kind: "string", a: names(tie.a), b: names(tie.b), text: tie.guess || tie.label || "", state: told ? "tie" : "waiting", at: told ? tie.revealedAt ?? null : null, asked: tie.at ?? null });
    }
    for (const r of rows) r.fresh = r.state !== "waiting" && time(r.at) > (Number(seen) || 0);
    return rows.sort((a, b) => (a.state === "waiting") - (b.state === "waiting") || time(b.at) - time(a.at) || time(b.asked) - time(a.asked));
  };

  // ---- Tonight (0.106.0): what changed on the Pinboard since this session began ----
  /**
   * Counted from `since` (ms, the session's start): faces first met, strings pulled (kept, made ties or refused), ties made from
   * them, notes answered and still asking; and the cards it touched, for Show only tonight. Null with no session begun.
   */
  L.tonightModel = (record, model, { since = null } = {}) => {
    if (!since) return null;
    const after = (x) => (Date.parse(x ?? "") || 0) >= since;
    const cards = (model?.columns ?? []).flatMap((c) => c.cards).filter((c) => !c.ghost);
    const onBoard = new Set(cards.map((c) => c.key));
    const touched = new Set(cards.filter((c) => after(c.firstAt)).map((c) => c.key));
    const faces = touched.size;
    const sus = (record?.suspicions ?? []).filter((x) => after(x.at) && onBoard.has(x.a) && onBoard.has(x.b));
    const tied = (record?.ties ?? []).filter((x) => L.tieFromGuess(x) && after(x.confirmedAt) && onBoard.has(x.a) && onBoard.has(x.b));
    for (const x of [...sus, ...tied]) { touched.add(x.a); touched.add(x.b); }
    const marks = (record?.marks ?? []).filter((m) => after(m.at) && (!m.near || onBoard.has(m.near)));
    for (const m of marks) if (m.near) touched.add(m.near);
    const answered = (record?.marks ?? []).filter((m) => m.ask && m.answer && after(m.answeredAt)).length;
    return { faces, strings: sus.length + tied.filter((x) => !sus.some((s) => after(s.at) && L.tieKey(s.a, s.b) === L.tieKey(x.a, x.b))).length, ties: tied.length,
      no: sus.filter((x) => x.verdict === "no").length, answered, asking: L.marksAsking(record).length, touched, since };
  };

  // ---- Our guesses on the Web (0.106.0): the party's open strings as a layer ----
  /** The party's open guesses between two faces this web shows (never one the GM said no to, nor to a folded group). */
  L.webGuesses = (record, model, { userName = (x) => x ?? "" } = {}) => {
    const faces = new Map((model?.nodes ?? []).filter((n) => !n.kind).map((n) => [n.key, n.name]));
    return (record?.suspicions ?? []).filter((s) => s.verdict !== "no" && faces.has(s.a) && faces.has(s.b))
      .map((s) => ({ id: s.id, a: s.a, b: s.b, aName: faces.get(s.a), bName: faces.get(s.b), label: s.label ?? "", by: userName(s.by) }));
  };

  // ---- The board's night (0.107.0): the saga's paragraph, the table's card, the journal page ----
  /**
   * What happened at the Pinboard between two moments (ms), as the whole table may hear it: strings pulled (a tie made from one
   * only once it is told, else it stays a guess), the GM's "not so", and notes that asked with their answers. `names` gives a
   * face's name as the players know it. Each list in the order it happened; empty lists when nothing did.
   */
  L.boardNight = (record, { since = 0, until = Date.now(), names = (k) => k } = {}) => {
    const ms = (x) => Date.parse(x ?? "") || 0;
    const inSpan = (x) => { const n = ms(x); return n > since && n <= until; };
    const strings = [];
    for (const x of record?.suspicions ?? []) if (inSpan(x.at) || (x.verdict === "no" && inSpan(x.judgedAt))) strings.push({ a: names(x.a), b: names(x.b), words: x.label ?? "", state: x.verdict === "no" ? "no" : "open", at: x.at });
    for (const x of record?.ties ?? []) if (L.tieFromGuess(x) && (inSpan(x.confirmedAt) || (x.source === "suspicion" && inSpan(x.at)) || inSpan(x.revealedAt))) strings.push({ a: names(x.a), b: names(x.b), words: x.guess || x.label || "", state: x.revealed ? "right" : "open", at: x.confirmedAt ?? x.at });
    const notes = (record?.marks ?? []).filter((m) => m.tool === "note" && m.ask && (inSpan(m.at) || inSpan(m.answeredAt))).map((m) => ({ text: m.text, answer: L.MARK_ANSWERS.includes(m.answer) ? m.answer : null, at: m.at }));
    // A string to a face the table does not know is left out of what the table hears (found live: it read "someone").
    const told = strings.filter((x) => x.a && x.b);
    told.sort((a, b) => ms(a.at) - ms(b.at)); notes.sort((a, b) => ms(a.at) - ms(b.at));
    return { strings: told, notes, empty: !told.length && !notes.length };
  };
  /** The saga's paragraph (17C): "At the board that night, ..." in sentences, the most telling first, at most six; "" for none. */
  L.boardParagraph = (night, { t = (k) => k, most = 6 } = {}) => {
    if (!night || night.empty) return "";
    const rank = { right: 0, no: 2, open: 3 };
    const said = [...night.strings].sort((a, b) => rank[a.state] - rank[b.state]).map((x) => t(`LOREKEEPER.Saga.BoardString.${x.state}`, { a: x.a, b: x.b, words: x.words || t("LOREKEEPER.Saga.BoardLinked") }))
      .concat(night.notes.map((n) => (n.answer ? t("LOREKEEPER.Saga.BoardAsked", { text: n.text, answer: t(`LOREKEEPER.Saga.BoardAnswer.${n.answer}`) }) : t("LOREKEEPER.Saga.BoardWaiting", { text: n.text }))));
    return `${t("LOREKEEPER.Saga.BoardLead")} ${said.slice(0, most).join(" ")}`.trim();
  };
  /** The night as a list (18A's card and 18C's page): each string with how it stands, each note with its answer. */
  L.boardNightHtml = (night, { t = (k) => k } = {}) => {
    const e = L.escape;
    const word = { right: "LOREKEEPER.Board.NightRight", no: "LOREKEEPER.Board.NightNo", open: "LOREKEEPER.Board.NightOpen" };
    const strings = night.strings.map((x) => `<li class="lk-night-${e(x.state)}"><i class="fa-solid fa-route"></i> <b>${e(x.a)} ↔ ${e(x.b)}</b>${x.words ? ` “${e(x.words)}”` : ""}: ${e(t(word[x.state]))}</li>`);
    const notes = night.notes.map((n) => `<li class="lk-night-note"><i class="fa-solid fa-note-sticky"></i> “${e(n.text)}”: ${e(n.answer ? t(`LOREKEEPER.Board.AnswerOf.${n.answer}`) : t("LOREKEEPER.Board.NightWaiting"))}</li>`);
    return `<ul class="lk-night">${[...strings, ...notes].join("")}</ul>`;
  };

  // ---- The party's guesses in a face's dossier (0.107.0: "19 should be all") ----
  /**
   * The party's strings that touch one face, each with the other face as this viewer knows it: open guesses and those the GM
   * said no to (a tie made from one is a tie by then). Only to faces on this viewer's web (`seen`: key to name).
   */
  L.faceGuesses = (record, key, { seen = new Map(), userName = (x) => x ?? "" } = {}) => (record?.suspicions ?? [])
    .filter((s) => (s.a === key || s.b === key) && seen.has(s.a === key ? s.b : s.a))
    .map((s) => { const other = s.a === key ? s.b : s.a; return { id: s.id, key: other, name: seen.get(other), words: s.label ?? "", by: userName(s.by), no: s.verdict === "no" }; })
    .sort((a, b) => a.no - b.no);

  // ---- Board packs (0.105.0: "all three together"): ready-made boards for a setting, one's own, shared as a file ----
  /** The pins and strings a pack may name, by colour. */
  L.PIN_COLOURS = Object.freeze({ red: "#c43030", brass: "#c9a227", iron: "#8a8f99", black: "#2b2b2b", bone: "#e8dcc0" });
  L.STRING_COLOURS = Object.freeze({ red: "#b3261e", black: "#1e1a1a", gold: "#d4b25f", blue: "#4a7fb5", chalk: "#ece6da" });
  /** The ready-made boards, each a whole look: the board, its paper, pins, string and handwriting (blank: the Lorekeeper's). */
  L.BOARD_PACKS = Object.freeze([
    { id: "cork", preset: "cork", paper: "index", pin: "red", string: "red" },
    { id: "longhouse", preset: "wood", paper: "parchment", pin: "iron", string: "red" },
    { id: "barovia", preset: "barovia", paper: "vellum", pin: "brass", string: "black" },
    { id: "map", preset: "map", paper: "parchment", pin: "black", string: "red" },
    { id: "stone", preset: "stone", paper: "plain", pin: "iron", string: "chalk" },
    { id: "tavern", preset: "tavern", paper: "notice", pin: "iron", string: "red" },
    { id: "velvet", preset: "velvet", paper: "plain", pin: "brass", string: "gold" },
    { id: "slate", preset: "slate", paper: "index", pin: "bone", string: "chalk" }
  ].map((p) => Object.freeze({ ...p, image: "", tile: false, paperImage: "", pinImage: "", hand: "" })));
  /** How light each ready-made board and paper reads (0 dark to 1 light), for the check that cards stand out. */
  L.BOARD_LIGHT = Object.freeze({ cork: 0.35, wood: 0.12, velvet: 0.08, slate: 0.13, barovia: 0.06, map: 0.55, stone: 0.18, tavern: 0.2 });
  L.PAPER_LIGHT = Object.freeze({ index: 0.9, parchment: 0.8, plain: 0.84, vellum: 0.88, notice: 0.74 });
  const HEX = /^#[0-9a-f]{6}$/i;
  // A font's family name as Foundry lists it (letters, digits, spaces, dashes, apostrophes): never anything that could leave a style.
  const FONT = /^[\w][\w '\-]{0,59}$/;
  const colourOf = (v, table) => (table[v] ? v : HEX.test(String(v ?? "")) ? String(v).toLowerCase() : null);
  /** One pack's pieces, each checked; unknown or unsafe ones fall back to the ready-made cork. */
  L.packPieces = (p = {}) => ({
    preset: L.BOARD_PRESETS.includes(p?.preset) ? p.preset : "cork",
    image: IMAGE.test(String(p?.image ?? "")) ? String(p.image) : "",
    tile: !!p?.tile,
    paper: L.BOARD_PAPERS.includes(p?.paper) ? p.paper : "index",
    paperImage: IMAGE.test(String(p?.paperImage ?? "")) ? String(p.paperImage) : "",
    pin: colourOf(p?.pin, L.PIN_COLOURS) ?? "red",
    pinImage: IMAGE.test(String(p?.pinImage ?? "")) ? String(p.pinImage) : "",
    string: colourOf(p?.string, L.STRING_COLOURS) ?? "red",
    hand: FONT.test(String(p?.hand ?? "")) ? String(p.hand) : ""
  });
  /** A pack of the GM's own (made here or imported): a name, an id, and its pieces. Null when it is not one. */
  L.cleanPack = (p = {}, { id = null } = {}) => {
    if (!p || typeof p !== "object") return null;
    const name = String(p.name ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (!name) return null;
    const own = id ?? (String(p.id ?? "").match(/^p[a-z0-9]{4,20}$/) ? p.id : `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`);
    return { id: own, name, ...L.packPieces(p) };
  };
  L.PACK_LIMIT = 24;
  /** The GM's own packs as saved, each checked, at most PACK_LIMIT. */
  L.ownPacksOf = (saved) => (Array.isArray(saved) ? saved : []).map((p) => L.cleanPack(p)).filter(Boolean).slice(0, L.PACK_LIMIT);
  /** A pack found by id: a ready-made one, or one of the GM's own. */
  L.boardPackById = (id, own = []) => L.BOARD_PACKS.find((p) => p.id === id) ?? (own ?? []).find((p) => p.id === id) ?? null;
  /** A pack as a file to share: its name and pieces, marked so an import knows it. Images go as their paths. */
  L.boardPackFile = (pack) => ({ lorekeeperBoardPack: 1, name: pack.name, ...L.packPieces(pack) });
  /** A shared file read back: a pack of one's own with a new id, or null when the file is not one. */
  L.boardPackFromFile = (data) => (data && typeof data === "object" && data.lorekeeperBoardPack === 1 ? L.cleanPack({ ...data, id: null }) : null);
  /**
   * Whether cards will read on a look (the standards' check): the paper light enough for dark ink, and cards apart from the board.
   * `boardLight` / `paperLight`: 0 dark to 1 light; an image's is measured where it is shown, a preset's known. Returns warning keys.
   */
  L.lookWarnings = ({ boardLight = null, paperLight = null } = {}) => {
    const out = [];
    if (Number.isFinite(paperLight) && paperLight < 0.55) out.push("LOREKEEPER.Board.WarnPaperDark");
    if (Number.isFinite(boardLight) && Number.isFinite(paperLight) && Math.abs(paperLight - boardLight) < 0.22) out.push("LOREKEEPER.Board.WarnBlend");
    return out;
  };
  /**
   * A look as the style sheet reads it: its images routed from the server (`route`), quoted so no path leaves its url;
   * the pin and string colours, and the handwriting only when the GM chose a font.
   */
  L.boardStyleVars = (look, route = (p) => p) => {
    const l = L.boardLookOf(look);
    const url = (p) => (p ? `url("${encodeURI(route(p)).replace(/"/g, "%22")}")` : "none");
    return { "--lk-board-img": url(l.image), "--lk-paper-img": url(l.paperImage), "--lk-pin-img": url(l.pinImage),
      "--lk-pin": L.PIN_COLOURS[l.pin] ?? l.pin, "--lk-yarn": L.STRING_COLOURS[l.string] ?? l.string, ...(l.hand ? { "--lk-hand": `"${l.hand}", "Caveat", cursive` } : {}) };
  };
  /** How light a look's board and paper read, for the presets (an image's: null, measured where it is shown). */
  L.lookLight = (look) => ({ boardLight: look?.image ? null : L.BOARD_LIGHT[look?.preset] ?? null, paperLight: look?.paperImage ? null : L.PAPER_LIGHT[look?.paper] ?? null });

  // ---- The Factions editor (0.60.0: "B and C"): the factions as cards, the one chosen edited beside them. ----
  /** A faction renamed or recoloured: a name no other faction has, a colour written as #rrggbb. */
  L.setFactionLook = (record, id, { name, colour } = {}) => {
    const i = (record?.factions ?? []).findIndex((f) => f.id === id);
    if (i < 0) return record;
    const n = name === undefined ? null : String(name ?? "").trim();
    const okName = n && !record.factions.some((f, j) => j !== i && L.normName(f.name) === L.normName(n));
    const okColour = colour !== undefined && /^#[0-9a-f]{6}$/i.test(String(colour));
    if (!okName && !okColour) return record;
    const next = clone(record);
    // The old name kept as another name (review, 0.60.0), so the book's faction and its feuds still find it.
    if (okName && L.normName(n) !== L.normName(record.factions[i].name)) {
      const was = record.factions[i].name;
      next.factions[i].aliases = [...new Set([...(next.factions[i].aliases ?? []).filter((a) => L.normName(a) !== L.normName(n)), was])];
    }
    if (okName) next.factions[i].name = n;
    if (okColour) next.factions[i].colour = String(colour).toLowerCase();
    return next;
  };
  /** What taking a face out of a faction would lose (data audit): its clues, what players learned of it, the head. */
  L.factionMemberLoss = (record, key, facId) => {
    const e = record?.subjects?.[key] ?? {};
    return { clues: (e.factionClues?.[facId] ?? []).length, learned: ((e.factionsKnown ?? []).includes(facId) ? 1 : 0) + Object.values(e.factionsKnownBy ?? {}).filter((list) => (list ?? []).includes(facId)).length,
      head: (record?.factions ?? []).some((f) => f.id === facId && f.head === key) };
  };
  /** Whether a feud holds anything a removal loses: its words, or what players learned of it. */
  L.feudLoss = (record, id) => { const f = (record?.feuds ?? []).find((x) => x.id === id); return !!f && (!!String(f.label ?? "").trim() || (f.knownBy ?? []).length > 0 || !!f.shown); };
  /** The one face going by a name: its name, any other name, or the real name behind its mask; null for none or two. */
  L.subjectKeysByName = (record, name) => {
    const n = L.normName(name);
    if (!n) return [];
    return Object.entries(record?.subjects ?? {}).filter(([, e]) => !e?.extra && [e?.name, e?.mask?.realName, ...(e?.aliases ?? [])].filter(Boolean).some((x) => L.normName(x) === n)).map(([k]) => k);
  };
  L.subjectKeyByName = (record, name) => { const hits = L.subjectKeysByName(record, name); return hits.length === 1 ? hits[0] : null; };
  /** The editor's model: a card a faction (its line, member count, feuds), the chosen one (else the first) with its members under real names. */
  L.factionsEditorModel = (record, { selected = null } = {}) => {
    const factions = record?.factions ?? [];
    const byId = new Map(factions.map((f) => [f.id, f]));
    const pick = byId.has(selected) ? selected : factions[0]?.id ?? null;
    const membersOf = (id) => Object.entries(record?.subjects ?? {}).filter(([, e]) => !e?.extra && (e?.factions ?? []).includes(id)).map(([k, e]) => ({ key: k, name: e.mask?.realName || e.name }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const feudsOf = (id) => (record?.feuds ?? []).filter((x) => (x.a === id || x.b === id) && byId.has(x.a) && byId.has(x.b)).map((x) => {
      const o = byId.get(x.a === id ? x.b : x.a);
      return { id: x.id, bond: x.bond, label: x.label ?? "", other: { id: o.id, name: o.name, colour: o.colour, crest: o.crest ?? null, ink: L.factionInk(o.colour) } };
    });
    const cards = factions.map((f) => ({ id: f.id, name: f.name, colour: f.colour, ink: L.factionInk(f.colour), about: f.about ?? "", members: membersOf(f.id).length, feuds: feudsOf(f.id), on: f.id === pick }));
    const f = byId.get(pick);
    return { cards, current: f ? { id: f.id, name: f.name, colour: /^#[0-9a-f]{6}$/i.test(f.colour ?? "") ? f.colour : "#d4b25f", about: f.about ?? "", members: membersOf(f.id), head: f.head ?? null,
      feuds: feudsOf(f.id), others: factions.filter((x) => x.id !== f.id).map((x) => ({ id: x.id, name: x.name })), known: !!(f.known || f.shown) } : null };
  };
  /** The editor drawn: the cards and Add a faction, then the chosen one's name, colour, line, members, head, feuds and Remove. */
  L.factionsEditorHtml = (model, { t = (k) => k } = {}) => {
    const e = L.escape;
    const pill = (f) => `<span class="lk-fac-pill ink-${f.ink ?? "dark"}" style="--fac:${e(f.colour)}">${e(f.name)}</span>`;
    const cards = model.cards.map((c) => `<button type="button" class="lk-fe-card${c.on ? " on" : ""}" data-lk="facPick" data-id="${e(c.id)}">${pill(c)}`
      + `${c.about ? `<small>${e(c.about)}</small>` : ""}<small class="lk-muted">${e(t("LOREKEEPER.FactionsEd.Count", { n: c.members }))}</small>`
      + `${c.feuds.map((x) => `<small>${e(t(`LOREKEEPER.Feud.${x.bond}`))} ${pill(x.other)}</small>`).join("")}</button>`).join("");
    const add = `<button type="button" class="lk-fe-add" data-lk="facAdd"><i class="fa-solid fa-plus"></i> ${e(t("LOREKEEPER.FactionsEd.Add"))}</button>`;
    const c = model.current;
    const kinds = (bond) => ["enemy", "rival", "ally", "sworn"].map((k) => `<option value="${k}"${k === bond ? " selected" : ""}>${e(t(`LOREKEEPER.Feud.${k}`))}</option>`).join("");
    const editor = !c ? `<p class="lk-muted">${e(t("LOREKEEPER.FactionsEd.Empty"))}</p>`
      : `<label class="lk-fe-row"><b>${e(t("LOREKEEPER.FactionsEd.Name"))}</b><input type="text" data-lk-fac="name" value="${e(c.name)}" /></label>`
      + `<label class="lk-fe-row"><b>${e(t("LOREKEEPER.FactionsEd.Colour"))}</b><input type="color" data-lk-fac="colour" value="${e(c.colour)}" /></label>`
      + `<label class="lk-fe-row lk-fe-col"><b>${e(t("LOREKEEPER.FactionsEd.Line"))}</b><textarea data-lk-fac="about" rows="3">${e(c.about)}</textarea></label>`
      + `<div class="lk-fe-col"><b>${e(t("LOREKEEPER.FactionsEd.Members"))}</b><ul class="lk-fe-members">${c.members.map((m) => `<li>${e(m.name)} <button type="button" data-lk="facMemberRemove" data-key="${e(m.key)}" title="${e(t("LOREKEEPER.FactionsEd.RemoveMember"))}" aria-label="${e(t("LOREKEEPER.FactionsEd.RemoveMember"))}">&times;</button></li>`).join("")}</ul>`
      + `<div class="lk-fe-line"><input type="text" data-lk-fac-member placeholder="${e(t("LOREKEEPER.FactionsEd.AddMemberHint"))}" /><button type="button" data-lk="facMemberAdd">${e(t("LOREKEEPER.FactionsEd.AddMember"))}</button></div></div>`
      + `<label class="lk-fe-row"><b>${e(t("LOREKEEPER.FactionsEd.Head"))}</b><select data-lk-fac="head"><option value="">${e(t("LOREKEEPER.FactionsEd.NoHead"))}</option>${c.members.map((m) => `<option value="${e(m.key)}"${m.key === c.head ? " selected" : ""}>${e(m.name)}</option>`).join("")}</select></label>`
      + `<div class="lk-fe-col"><b>${e(t("LOREKEEPER.FactionsEd.Feuds"))}</b>${c.feuds.map((x) => `<div class="lk-fe-line"><select data-lk-feud="bond" data-feud="${e(x.id)}">${kinds(x.bond)}</select>${pill(x.other)}<button type="button" data-lk="facFeudRemove" data-feud="${e(x.id)}" aria-label="${e(t("LOREKEEPER.FactionsEd.RemoveFeud"))}">&times;</button></div>`).join("")}`
      + (c.others.length ? `<div class="lk-fe-line"><select data-lk-fac-feud-kind>${kinds("enemy")}</select><select data-lk-fac-feud-other>${c.others.map((o) => `<option value="${e(o.id)}">${e(o.name)}</option>`).join("")}</select><button type="button" data-lk="facFeudAdd">${e(t("LOREKEEPER.FactionsEd.AddFeud"))}</button></div>` : "") + `</div>`
      + `<p class="lk-muted">${e(t(c.known ? "LOREKEEPER.FactionsEd.Known" : "LOREKEEPER.FactionsEd.Hidden"))}</p>`
      + `<button type="button" class="lk-fe-remove" data-lk="facRemove" data-id="${e(c.id)}">${e(t("LOREKEEPER.FactionsEd.Remove"))}</button>`;
    return `<div class="lk-fe"><div class="lk-fe-cards">${cards}${add}</div><div class="lk-fe-editor">${editor}</div></div>`;
  };

  // ---- A player's first look at the Pinboard (0.109.0): two practice cards to try each tool on ----
  /** The practice pair, Maren Holloway and Aldous Crane from the guide's example: never in the record, never sent. */
  L.PRACTICE_CARDS = Object.freeze([
    Object.freeze({ key: "lk-practice.maren", name: "Maren Holloway", sub: "LOREKEEPER.Practice.MarenSub", story: "LOREKEEPER.Practice.MarenStory" }),
    Object.freeze({ key: "lk-practice.aldous", name: "Aldous Crane", sub: "LOREKEEPER.Practice.AldousSub", story: "LOREKEEPER.Practice.AldousStory" })]);
  L.isPracticeKey = (key) => typeof key === "string" && key.startsWith("lk-practice.");
  /** The tools to try, in order: a card always, string always, a note and the pen only while players may draw. */
  L.practiceSteps = ({ draw = true } = {}) => (draw ? ["card", "string", "note", "pen"] : ["card", "string"]);
  /** The next step not yet tried, or null once every one has been. */
  L.practiceNext = (tried, { draw = true } = {}) => L.practiceSteps({ draw }).find((x) => !tried?.has?.(x)) ?? null;
  /** Which step a board action counts as: a card opened, a string pulled, a note pinned, any drawing. */
  L.practiceStepOf = (action) => ({ open: "card", string: "string", note: "note", pen: "pen", circle: "pen", arrow: "pen" })[action] ?? null;
  /** The practice column for a board: the two cards as the board draws a card. */
  L.practiceColumn = ({ t = (k) => k } = {}) => ({ place: t("LOREKEEPER.Practice.Place"), practice: true,
    cards: L.PRACTICE_CARDS.map((c) => ({ key: c.key, name: c.name, sub: t(c.sub), practice: true, factions: [], standing: 0, pips: [], fate: null, img: "" })) });
  /** The practice bar: the step to try now, and every step with whether it has been tried. */
  L.practiceBarHtml = (tried, { draw = true, t = (k) => k } = {}) => {
    const e = L.escape;
    const next = L.practiceNext(tried, { draw });
    const steps = L.practiceSteps({ draw }).map((x) => `<span class="lk-practice-step${tried?.has?.(x) ? " done" : ""}">${tried?.has?.(x) ? '<i class="fa-solid fa-check"></i> ' : ""}${e(t(`LOREKEEPER.Practice.Step.${x}`))}</span>`).join("");
    const head = next ? t(`LOREKEEPER.Practice.Try.${next}`) : t("LOREKEEPER.Practice.Done");
    const line = next ? t(`LOREKEEPER.Practice.TryLine.${next}`) : t("LOREKEEPER.Practice.DoneLine");
    return `<div class="lk-practice-words"><b>${e(head)}</b><span>${e(line)}</span></div><div class="lk-practice-steps"><span class="lk-muted">${e(t("LOREKEEPER.Practice.Tried"))}</span>${steps}</div>`
      + `<button type="button" data-lk-practice="${next ? "skip" : "finish"}">${e(t(next ? "LOREKEEPER.Practice.Skip" : "LOREKEEPER.Practice.Finish"))}</button>`;
  };

  // ---- A GM's first look at the Pinboard (0.110.0): a practice ask and a practice string from a pretend player ----
  /** The GM's steps: stamp the practice ask in the tray, judge the practice string in Threads, fold the tray. */
  L.GM_PRACTICE_STEPS = Object.freeze(["stamp", "thread", "fold"]);
  L.GM_PRACTICE_ASKS = Object.freeze(["first", "second", "third"]);
  L.gmPracticeNext = (tried) => L.GM_PRACTICE_STEPS.find((x) => !tried?.has?.(x)) ?? null;
  /** The pretend player's ask, n counting from 1; the three asks go round. Never in the record, never sent. */
  L.gmPracticeAsk = (n, { t = (k) => k } = {}) => ({ id: `lkp-ask-${n}`, practice: true, answer: null,
    text: t(`LOREKEEPER.GmPractice.Ask.${L.GM_PRACTICE_ASKS[(Math.max(n, 1) - 1) % L.GM_PRACTICE_ASKS.length]}`), by: t("LOREKEEPER.GmPractice.Player"), near: L.PRACTICE_CARDS[0].name, at: null });
  /** The pretend player's string, Maren to Aldous, waiting on the GM. */
  L.gmPracticeString = ({ t = (k) => k } = {}) => ({ id: "lkp-gm-string", a: L.PRACTICE_CARDS[0].key, b: L.PRACTICE_CARDS[1].key, label: t("LOREKEEPER.GmPractice.StringWords"), by: null, practice: true });
  /** The practice string as a threads row, judged on this screen only. */
  L.gmPracticeThreadRows = (strings) => (strings ?? []).map((s) => ({ id: s.id, a: s.a, b: s.b, label: s.label ?? "", practice: true,
    aName: L.PRACTICE_CARDS.find((c) => c.key === s.a)?.name ?? "", bName: L.PRACTICE_CARDS.find((c) => c.key === s.b)?.name ?? "", status: s.verdict === "tie" ? "tie" : s.verdict === "no" ? "no" : "guess" }));
  /** The GM's practice bar: the step to try now, the steps tried, Send another, and I know how (Finish once all are tried). */
  L.gmPracticeBarHtml = (tried, { t = (k) => k } = {}) => {
    const e = L.escape;
    const next = L.gmPracticeNext(tried);
    const steps = L.GM_PRACTICE_STEPS.map((x) => `<span class="lk-practice-step${tried?.has?.(x) ? " done" : ""}">${tried?.has?.(x) ? '<i class="fa-solid fa-check"></i> ' : ""}${e(t(`LOREKEEPER.GmPractice.Step.${x}`))}</span>`).join("");
    const head = next ? t(`LOREKEEPER.GmPractice.Try.${next}`) : t("LOREKEEPER.Practice.Done");
    const line = next ? t(`LOREKEEPER.GmPractice.TryLine.${next}`) : t("LOREKEEPER.GmPractice.DoneLine");
    return `<div class="lk-practice-words"><b>${e(head)}</b><span>${e(line)}</span></div><div class="lk-practice-steps"><span class="lk-muted">${e(t("LOREKEEPER.Practice.Tried"))}</span>${steps}</div>`
      + `<button type="button" data-lk-practice="another">${e(t("LOREKEEPER.GmPractice.Another"))}</button>`
      + `<button type="button" data-lk-practice="${next ? "skip" : "finish"}">${e(t(next ? "LOREKEEPER.Practice.Skip" : "LOREKEEPER.Practice.Finish"))}</button>`;
  };

  // ---- Last time at the board (0.109.0): a card to everyone as the session starts ----
  /**
   * What the table left at the board last session, as the players may hear it: the strings judged and the notes answered then,
   * and everything still open (asks with no answer, strings not judged, whenever pulled). Faces by the names the players know;
   * a string to a face they do not know is left out. `empty` when there is nothing to say.
   */
  L.lastTimeModel = (record, { since = 0, until = Date.now(), names = (k) => k, dreams = [], fights = [] } = {}) => {
    const night = L.boardNight(record, { since, until, names });
    const settled = night.strings.filter((x) => x.state !== "open");
    const answered = night.notes.filter((n) => n.answer);
    const ms = (x) => Date.parse(x ?? "") || 0;
    const openStrings = (record?.suspicions ?? []).filter((x) => !x.verdict && ms(x.at) <= until).map((x) => ({ a: names(x.a), b: names(x.b), words: x.label ?? "", at: x.at })).filter((x) => x.a && x.b);
    const openNotes = L.marksAsking(record).filter((m) => ms(m.at) <= until).map((m) => ({ text: m.text, at: m.at }));
    const byAt = (a, b) => ms(a.at) - ms(b.at);
    openStrings.sort(byAt); openNotes.sort(byAt);
    // 0.191.0 : what the party learned last session and who they met, by the names they know.
    const learned = (typeof L.learnedIn === "function" ? L.learnedIn(record, { since, until, max: 1, seen: (e, k) => !!names(k) }) : []).map((x) => ({ ...x, name: names(x.key) ?? x.name }));
    const met = (typeof L.sagaMeetings === "function" ? L.sagaMeetings(record, { since, until }) : []).map((m) => ({ ...m, name: names(m.key) })).filter((m) => m.name);
    // The night's dreams (the Raiders Suite's, gathered by L.postLastTime): who dreamt and of what, nothing more.
    const dreamt = typeof L.sagaDreamRecords === "function" ? L.sagaDreamRecords(dreams) : [];
    // The night's fights (Marshal's, gathered and made safe for players by L.postLastTime): told only when there is something to tell.
    const fought = (Array.isArray(fights) ? fights : []).filter((f) => f && Number(f.rounds) >= 1);
    return { settled, answered, openStrings, openNotes, learned, met, dreams: dreamt, fights: fought, until, empty: !settled.length && !answered.length && !openStrings.length && !openNotes.length && !learned.length && !met.length && !dreamt.length && !fought.length };
  };
  /** The card's fights paragraph: the saga's in short, the blows left out. */
  L.lastTimeFights = (m) => (m?.fights?.length && typeof L.sagaFights === "function" ? L.sagaFights(m.fights, String(m.until ?? ""), { short: true }) : "");
  /** The card's dreams paragraph: the saga's, without its opening when the card's own story is short (or none). */
  L.lastTimeDreams = (m, story = "") => (m?.dreams?.length && typeof L.sagaDreams === "function" ? L.sagaDreams(m.dreams, String(m.until ?? ""), { short: String(story ?? "").length < 100 }) : "");
  /** The card: where the table left it, then what is still open, and a button that opens the Pinboard. */
  L.lastTimeHtml = (m, { t = (k) => k, when = "" } = {}) => {
    const e = L.escape;
    const word = { right: "LOREKEEPER.LastTime.Right", no: "LOREKEEPER.LastTime.No" };
    const left = [...m.settled.map((x) => `<li class="lk-night-${e(x.state)}"><b>${e(t(word[x.state]))}</b> ${e(x.a)} ↔ ${e(x.b)}${x.words ? ` “${e(x.words)}”` : ""}</li>`),
      ...m.answered.map((n) => `<li class="lk-night-note"><b>${e(t(`LOREKEEPER.Board.AnswerOf.${n.answer}`))}:</b> “${e(n.text)}”</li>`)];
    const open = [...m.openNotes.map((n) => `<li>“${e(n.text)}”</li>`), ...m.openStrings.map((x) => `<li>${e(x.a)} ↔ ${e(x.b)}${x.words ? ` “${e(x.words)}”` : ""}</li>`)];
    // 0.191.0 : what was learned and who was met, told as one short paragraph, first.
    const story = L.lastTimeStory?.(m, { t, and: (l) => new Intl.ListFormat("en-GB", { type: "conjunction" }).format(l) }) ?? "";
    // The night's dreams, after the story.
    const dreams = L.lastTimeDreams(m, story);
    // The night's fights, between the two.
    const fights = L.lastTimeFights(m);
    return `<div class="lk-lasttime-card"><p class="lk-lasttime-when">${e(when ? t("LOREKEEPER.LastTime.When", { when }) : t("LOREKEEPER.LastTime.Pinboard"))}</p><h3>${e(t("LOREKEEPER.LastTime.Title"))}</h3>`
      + (story ? `<p class="lk-lasttime-story"><i>${e(story)}</i></p>` : "")
      + (fights ? `<p class="lk-lasttime-fights">${e(fights)}</p>` : "")
      + (dreams ? `<p class="lk-lasttime-dreams"><i>${e(dreams)}</i></p>` : "")
      + (left.length ? `<ul class="lk-night">${left.join("")}</ul>` : "")
      + (open.length ? `<p class="lk-lasttime-open">${e(t("LOREKEEPER.LastTime.Open"))}</p><ul class="lk-night">${open.join("")}</ul>` : "")
      + `<button type="button" data-lk-open-pinboard><i class="fa-solid fa-thumbtack"></i> ${e(t("LOREKEEPER.LastTime.OpenBoard"))}</button></div>`;
  };

  // ---- The asking tray (0.109.0): the GM's small tray over the scene while anyone is asking ----
  /** The asks waiting, oldest first, each with who asked and the face it sits beside (the GM's names). */
  L.askTrayModel = (record, { userName = (x) => x ?? "", faceName = (k) => k } = {}) => L.marksAsking(record)
    .map((m) => ({ id: m.id, text: m.text ?? "", by: userName(m.by), near: m.near ? faceName(m.near) || null : null, at: m.at }))
    .sort((a, b) => (Date.parse(a.at ?? "") || 0) - (Date.parse(b.at ?? "") || 0));
  L.askTrayHtml = (rows, { folded = false, t = (k) => k } = {}) => {
    const e = L.escape;
    if (!rows.length) return "";
    // A practice ask (23C) wears a dashed chip, stamps on this screen only, and once stamped shows what its player would see.
    const practice = rows.some((r) => r.practice);
    const n = rows.filter((r) => !r.answer).length;
    const head = `<div class="lk-asktray-head">${n ? `<b>${e(t("LOREKEEPER.Board.Asking", { n }))}</b>` : ""}${practice ? `<span class="lk-asktray-chip">${e(t("LOREKEEPER.GmPractice.Chip"))}</span>` : ""}<span class="lk-spacer"></span>`
      + `<button type="button" data-lk-tray="fold" aria-expanded="${!folded}" aria-label="${e(t(folded ? "LOREKEEPER.AskTray.Unfold" : "LOREKEEPER.AskTray.Fold"))}"><i class="fa-solid ${folded ? "fa-chevron-up" : "fa-minus"}"></i></button></div>`;
    if (folded) return head;
    const stamps = (r) => L.MARK_ANSWERS.map((a) => `<button type="button" class="lk-asktray-stamp ans-${e(a)}" data-lk-tray="${r.practice ? "practice" : "answer"}" data-id="${e(r.id)}" data-answer="${e(a)}">${e(t(`LOREKEEPER.Board.AnswerOf.${a}`))}</button>`).join("");
    const seen = (r) => `<div class="lk-asktray-seen"><small>${e(t("LOREKEEPER.GmPractice.Seen"))}</small><div class="lk-asktray-note stamped"><span class="lk-asktray-text">“${e(r.text)}”</span>`
      + `<span class="lk-asktray-mark ans-${e(r.answer)}">${e(t(`LOREKEEPER.Board.AnswerOf.${r.answer}`))}</span></div><small>${e(t(`LOREKEEPER.GmPractice.Meaning.${r.answer}`))}</small></div>`;
    return head + rows.map((r) => r.practice && r.answer ? seen(r) : `<div class="lk-asktray-note${r.practice ? " practice" : ""}"><span class="lk-asktray-text">“${e(r.text)}”</span>`
      + `<small>${e(r.near ? t("LOREKEEPER.AskTray.OnFace", { name: r.by, face: r.near }) : t("LOREKEEPER.AskTray.OnBoard", { name: r.by }))}</small><div class="lk-asktray-stamps">${stamps(r)}</div></div>`).join("");
  };

  /** Settings' Factions group since 1.28.0: no editor of its own, a banner a faction, each opening its page, and New. */
  L.factionsIndexHtml = (record, { t = (k) => k } = {}) => {
    const e = L.escape;
    const rows = (record?.factions ?? []).filter((f) => !f.rehearsal).map((f) => {
      const n = Object.values(record?.subjects ?? {}).filter((s) => !s?.extra && (s?.factions ?? []).includes(f.id)).length;
      return `<li><button type="button" class="lk-fp-row" data-action="openFactionPage" data-id="${e(f.id)}">${L.factionBannerHtml(f, "small")}`
        + `<b>${e(f.name)}</b><small>${e(t("LOREKEEPER.FactionsEd.Count", { n }))}</small></button></li>`;
    }).join("");
    return `<div class="lk-fp-index"><p class="lk-muted">${e(t("LOREKEEPER.FactionHome.MovedHere"))}</p>${rows ? `<ul>${rows}</ul>` : `<p class="lk-muted">${e(t("LOREKEEPER.FactionsEd.Empty"))}</p>`}`
      + `<button type="button" data-action="openFactionPage"><i class="fa-solid fa-flag" aria-hidden="true"></i> ${e(t("LOREKEEPER.FactionHome.Open"))}</button></div>`;
  };
  // ---- A faction's pictures (1.30.0, the owner's pick B): a crest that stands in for the letter on its banner everywhere, and a
  // few captioned pictures on its page, each shown to the players or kept for the GM. Paths only: the files live in the world's folder.
  const okPath = (p) => typeof p === "string" && p.trim().length > 0 && p.length < 600 && !/^(javascript|data):/i.test(p.trim());
  /** The faction's crest set, or cleared with an empty path (pure). */
  L.setFactionCrest = (record, id, path) => {
    const i = (record?.factions ?? []).findIndex((f) => f.id === id);
    if (i < 0) return record;
    const next = clone(record), f = next.factions[i];
    if (okPath(path)) f.crest = path.trim(); else delete f.crest;
    // 1.41.0: a crest the GM set or cleared is theirs: the book's crest never replaces it.
    f.crestChosen = true;
    return next;
  };
  /**
   * 1.41.0 (the clan shields): the book's crests given (pure). A faction with no crest whose name or other names match a book
   * faction that has one takes it, once: marked crestChosen, so one the GM clears later stays cleared. A crest the GM chose
   * is never touched. Returns { record, given: [ids] }.
   */
  L.giveBookCrests = (record, list) => {
    const book = (list ?? []).filter((b) => okPath(b?.crest));
    if (!book.length) return { record, given: [] };
    let next = null;
    const given = [];
    (record?.factions ?? []).forEach((f, i) => {
      if (f.crest || f.crestChosen || f.rehearsal) return;
      const names = new Set(handNames(f));
      const b = book.find((x) => handNames(x).some((n) => names.has(n)));
      if (!b) return;
      next ??= clone(record);
      Object.assign(next.factions[i], { crest: b.crest.trim(), crestChosen: true });
      given.push(f.id);
    });
    return { record: next ?? record, given };
  };
  /** A picture added to the faction's page (pure): hidden from the players until the GM shows it; at most 12. */
  L.addFactionPicture = (record, id, { path, caption = "" } = {}) => {
    const i = (record?.factions ?? []).findIndex((f) => f.id === id);
    if (i < 0 || !okPath(path)) return record;
    const next = clone(record), f = next.factions[i];
    f.pictures = [...(Array.isArray(f.pictures) ? f.pictures : []), { path: path.trim(), caption: String(caption ?? "").trim().slice(0, 120), shown: false }].slice(-12);
    return next;
  };
  /** One picture's caption or whether the players see it (pure). */
  L.setFactionPicture = (record, id, index, change = {}) => {
    const i = (record?.factions ?? []).findIndex((f) => f.id === id);
    const pics = record?.factions?.[i]?.pictures;
    if (i < 0 || !Array.isArray(pics) || !pics[index]) return record;
    const next = clone(record), pic = next.factions[i].pictures[index];
    if ("caption" in change) pic.caption = String(change.caption ?? "").trim().slice(0, 120);
    if ("shown" in change) pic.shown = !!change.shown;
    return next;
  };
  L.removeFactionPicture = (record, id, index) => {
    const i = (record?.factions ?? []).findIndex((f) => f.id === id);
    if (i < 0 || !record.factions[i].pictures?.[index]) return record;
    const next = clone(record);
    next.factions[i].pictures.splice(index, 1);
    if (!next.factions[i].pictures.length) delete next.factions[i].pictures;
    return next;
  };
  /** A faction's banner (pure HTML): its crest when it has one, else its initial on its colour. */
  L.factionBannerHtml = (f, cls = "") => {
    const e = L.escape, init = (String(f?.initial ?? f?.name ?? "").replace(/^(the|clan of the|clan)\s+/i, "")[0] ?? "?").toUpperCase();
    return f?.crest ? `<span class="lk-fp-banner lk-fp-crest ${cls}" style="--fac:${e(f.colour ?? "#d4b25f")}" aria-hidden="true"><img src="${e(f.crest)}" alt="" /></span>`
      : `<span class="lk-fp-banner ${cls}" style="--fac:${e(f?.colour ?? "#d4b25f")}" aria-hidden="true">${e(init)}</span>`;
  };

  // ---- A faction's page for the players (1.30.0, the owner's pick A): the GM's page cut to what this player knows ----
  /**
   * The page a player reads (pure), or null when they do not know the faction. Only what the party (or this player) learned:
   * a revealed faction's roster as its board shows it (hooded members with the clues found), else the members learned one by
   * one; the feuds heard of; the pictures the GM showed. The about line is what anyone could say once they know of it.
   */
  // 2026-11-27 (while you were away): `playersSee` (the setting factionClocksShown) adds the clocks the GM showed, the striped slice
  // marked; `story` is what the world heard of them while the party was away, as the party was told it.
  L.factionPlayerModel = (record, id, viewerId = null, { playersSee = false, t = (k) => k } = {}) => {
    const factions = record?.factions ?? [];
    const f = factions.find((x) => x.id === id);
    if (!f || f.rehearsal || !L.factionKnown(record, f, viewerId)) return null;
    const board = (f.known || f.shown) ? (L.factionBoard(record, { isGM: false, viewerId }).find((x) => x.id === id) ?? null) : null;
    let members;
    if (board) members = [board.head, ...board.members].filter(Boolean).map((c) => ({ key: c.key, name: c.name, img: c.img, hooded: !!c.hooded, head: !!c.isHead, fallen: !!c.fallen, clues: (c.clues ?? []).filter(Boolean) }));
    else members = Object.entries(record?.subjects ?? {}).filter(([k, e]) => !e?.extra && (e?.factions ?? []).includes(id) && L.factionSeenOn(record, f, k, viewerId) && (e?.met?.count ?? 0) > 0)
      .map(([k, e]) => ({ key: k, name: e.name, img: e.img ?? null, hooded: false, head: false, fallen: e.fate?.kind === "dead" && !!e.fate?.shown, clues: [] }));
    const ids = new Set(factions.map((x) => x.id));
    const feuds = (record?.feuds ?? []).filter((x) => (x.a === id || x.b === id) && ids.has(x.a) && ids.has(x.b) && L.feudSeen(x, viewerId)).map((x) => {
      const o = factions.find((y) => y.id === (x.a === id ? x.b : x.a));
      return { bond: x.bond, label: x.label ?? "", theirs: x.bond === "sworn" && x.b === id, other: { id: o.id, name: o.name, colour: o.colour, crest: o.crest ?? null, known: L.factionKnown(record, o, viewerId) } };
    });
    const roll = factions.filter((x) => !x.rehearsal && L.factionKnown(record, x, viewerId)).map((x) => ({ id: x.id, name: x.name, colour: x.colour, crest: x.crest ?? null, on: x.id === id }));
    return { id, name: f.name, colour: /^#[0-9a-f]{6}$/i.test(f.colour ?? "") ? f.colour : "#d4b25f", crest: f.crest ?? null, group: String(f.group ?? "").trim(), about: String(f.about ?? ""),
      members, hooded: members.filter((m) => m.hooded).length, feuds, roll, pictures: (f.pictures ?? []).filter((p) => p.shown).map((p) => ({ path: p.path, caption: p.caption ?? "" })),
      clocks: playersSee ? L.clockViews(record, id, { viewerId, playersSee, t }) : [], story: L.factionAwayStory(record, f, { isGM: false }) };
  };
  /**
   * 2026-11-27: a faction's lines from while the party was away, newest first (the last six): the session they came before and
   * the words. A player gets only those told to the table, masked names masked; the GM all, each marked when held back.
   */
  L.factionAwayStory = (record, f, { isGM = false } = {}) => (f?.awayLines ?? []).filter((x) => x?.text && (isGM || x.told === "table")).slice(-6).reverse()
    .map((x) => ({ session: Number(x.session) || null, days: Number(x.days) || 0, text: isGM ? x.text : L.maskLabel(record, x.text),
      // Found live: a line the party never heard because they do not know the faction read "(held back)" though the GM let it
      // stand. Held back is the GM's word; the rest that stayed with the GM read "(only you)". Older lines kept no held mark.
      held: isGM && x.told !== "table" && x.held !== false && !!x.held, quiet: isGM && x.told !== "table" && !x.held }));
  /** 2026-11-27: a faction page's Clocks and Their story (pure HTML): each clock's pie, the striped slice and its note. */
  L.factionAwayHtml = (clocks = [], story = [], { t = (k) => k, isGM = false } = {}) => {
    const e = L.escape;
    const sec = (key) => `<div class="lk-fp-sec" role="heading" aria-level="3">${e(t(key))}</div>`;
    const note = (v) => {
      if (!v.away) return "";
      const days = v.away.days > 1 ? t("LOREKEEPER.WhileAway.Days", { n: v.away.days }) : t("LOREKEEPER.WhileAway.OneDay");
      const key = !isGM ? "LOREKEEPER.WhileAway.PageNotePlayer" : v.away.held ? "LOREKEEPER.WhileAway.PageNoteHeld" : "LOREKEEPER.WhileAway.PageNoteStood";
      return `<p class="lk-fp-away-note">${e(t(key, { days }))}</p>`;
    };
    const clock = (v) => `<li class="lk-fp-clockrow${v.done ? " done" : ""}"${/^#[0-9a-f]{6}$/i.test(v.colour ?? "") ? ` style="--fac:${v.colour}"` : ""}>${typeof L.clockPieHtml === "function" ? L.clockPieHtml(v, { t }) : ""}`
      + `<span class="lk-fp-who"><b>${e(v.line ?? v.goal)}</b><small>${e(v.label)}</small>${note(v)}</span></li>`;
    const between = (x) => (x.session && x.session > 1 ? t("LOREKEEPER.WhileAway.Between", { a: x.session - 1, b: x.session }) : t("LOREKEEPER.WhileAway.Before"));
    const lines = story.map((x) => `<li><span class="lk-fp-when">${e(between(x))}</span>${e(x.text)}${x.held ? ` <em class="lk-fp-quiet">${e(t("LOREKEEPER.WhileAway.HeldMark"))}</em>` : x.quiet ? ` <em class="lk-fp-quiet">${e(t("LOREKEEPER.WhileAway.QuietMark"))}</em>` : ""}</li>`).join("");
    return (clocks.length ? sec("LOREKEEPER.WhileAway.Clocks") + `<ul class="lk-fp-list lk-fp-clocklist">${clocks.map(clock).join("")}</ul>` : "")
      + (lines ? sec("LOREKEEPER.WhileAway.TheirStory") + `<ul class="lk-fp-list lk-fp-story">${lines}</ul>` : "");
  };
  /** The player's page drawn (pure): the same two leaves, nothing to edit. */
  L.factionPlayerHtml = (m, { t = (k) => k } = {}) => {
    const e = L.escape, banner = (f, cls = "") => L.factionBannerHtml(f, cls);
    const strip = `<nav class="lk-fp-roll" aria-label="${e(t("LOREKEEPER.FactionHome.Roll"))}">${(m?.roll ?? []).map((f) => `<button type="button" data-lk-fp="go" data-id="${e(f.id)}" class="${f.on ? "on" : ""}" aria-pressed="${f.on}">${banner(f)}<span>${e(f.name)}</span></button>`).join("")}`
      + `<button type="button" class="lk-fp-new" data-lk-fp="chart"><i class="fa-solid fa-diagram-project" aria-hidden="true"></i> ${e(t("LOREKEEPER.FactionHome.Chart"))}</button></nav>`;
    if (!m) return `<div class="lk-fp lk-fp-player">${strip}<p class="lk-fp-empty">${e(t("LOREKEEPER.FactionHome.PlayerEmpty"))}</p></div>`;
    const sec = (key, extra = "") => `<div class="lk-fp-sec" role="heading" aria-level="3">${e(t(`LOREKEEPER.FactionHome.${key}`))}${extra}</div>`;
    const face = (x) => x.hooded ? `<span class="lk-fp-face lk-fp-mono lk-fp-hood" aria-hidden="true">?</span>` : x.img ? `<img class="lk-fp-face" src="${e(x.img)}" alt="" />` : `<span class="lk-fp-face lk-fp-mono" aria-hidden="true">${e(L.initialsOf?.(x.name) ?? String(x.name).slice(0, 2))}</span>`;
    const members = m.members.map((x) => `<li>${face(x)}<span class="lk-fp-who">${x.hooded ? `<i>${e(t(x.head ? "LOREKEEPER.FactionHome.HoodedHead" : "LOREKEEPER.FactionHome.Hooded"))}</i>${x.clues.length ? `<small>${e(x.clues.join("; "))}</small>` : ""}`
      : `${x.key ? `<button type="button" class="lk-fp-link" data-lk-fp="dossier" data-key="${e(x.key)}">${e(x.name)}</button>` : e(x.name)}<small>${e([x.head ? t("LOREKEEPER.FactionHome.IsHead") : "", x.fallen ? t("LOREKEEPER.FactionHome.Fallen") : ""].filter(Boolean).join(" · "))}</small>`}</span></li>`).join("");
    const feuds = m.feuds.map((x) => `<li>${banner(x.other, "small")}<span class="lk-fp-who">${x.other.known ? `<button type="button" class="lk-fp-link" data-lk-fp="go" data-id="${e(x.other.id)}">${e(x.other.name)}</button>` : e(x.other.name)}<small>${e([t(x.theirs ? "LOREKEEPER.FactionHome.SwornToThem" : `LOREKEEPER.Feud.Word.${x.bond}`), x.label].filter(Boolean).join(" · "))}</small></span></li>`).join("");
    const pics = m.pictures.length ? sec("Pictures") + `<ul class="lk-fp-pics">${m.pictures.map((p) => `<li><figure><img src="${e(p.path)}" alt="${e(p.caption)}" />${p.caption ? `<figcaption>${e(p.caption)}</figcaption>` : ""}</figure></li>`).join("")}</ul>` : "";
    const left = `<section class="lk-fp-page lk-fp-left"><header class="lk-fp-head">${banner(m, "big")}<div><div class="lk-fp-name lk-fp-name-read" role="heading" aria-level="2">${e(m.name)}</div>${m.group ? `<small>${e(m.group)}</small>` : ""}</div></header>`
      + sec("About") + (m.about ? `<p class="lk-fp-about-read">${e(m.about)}</p>` : `<p class="lk-fp-quiet">${e(t("LOREKEEPER.FactionHome.NoAbout"))}</p>`) + pics + `</section>`;
    const right = `<section class="lk-fp-page lk-fp-right">` + sec("KnownOf", m.hooded ? ` <em>${e(t("LOREKEEPER.FactionHome.StillHooded", { n: m.hooded }))}</em>` : "")
      + (members ? `<ul class="lk-fp-list">${members}</ul>` : `<p class="lk-fp-quiet">${e(t("LOREKEEPER.FactionHome.NoneKnown"))}</p>`)
      + sec("FeudsHeard") + (feuds ? `<ul class="lk-fp-list">${feuds}</ul>` : `<p class="lk-fp-quiet">${e(t("LOREKEEPER.FactionHome.NoFeudsHeard"))}</p>`)
      + L.factionAwayHtml(m.clocks ?? [], m.story ?? [], { t }) + `</section>`;
    return `<div class="lk-fp lk-fp-player" style="--fac:${e(m.colour)}">${strip}<div class="lk-fp-spread">${left}${right}</div></div>`;
  };

  // ---- All the factions on one chart (1.30.0, the owner's pick A: banners in a ring, feuds as lines) ----
  /**
   * The chart (pure): every faction this viewer may see round a circle, and the feuds between them they know of. The GM sees all,
   * an untold feud dashed; a player sees the factions they know of and the feuds they have heard of.
   */
  L.factionChartModel = (record, { isGM = false, viewerId = null, width = 660, height = 500 } = {}) => {
    const all = (record?.factions ?? []).filter((f) => !f.rehearsal && (isGM || L.factionKnown(record, f, viewerId)));
    // 1.52.0 (2A): the names sit outside the ring, so the ring is drawn smaller to leave them room.
    const n = all.length, cx = width / 2, cy = height / 2, r = Math.max(60, Math.min(width, height) / 2 - 80);
    const nodes = all.map((f, i) => {
      const a = n === 1 ? -Math.PI / 2 : (i / n) * 2 * Math.PI - Math.PI / 2;
      const cos = n === 1 ? 0 : Math.cos(a), sin = n === 1 ? -1 : Math.sin(a);
      // The name beyond its banner, away from the middle: right of the ring reads from the banner, left of it ends at the banner.
      const anchor = Math.abs(cos) < 0.2 ? "middle" : cos > 0 ? "start" : "end";
      const lx = Math.round(Math.abs(cos) < 0.2 ? 0 : cos * 28 + (cos > 0 ? 6 : -6)), ly = Math.round(Math.abs(cos) < 0.2 ? (sin < 0 ? -32 : 42) : sin * 26 + 5);
      return { id: f.id, name: f.name, colour: /^#[0-9a-f]{6}$/i.test(f.colour ?? "") ? f.colour : "#d4b25f", crest: f.crest ?? null, x: Math.round(cx + cos * (n === 1 ? 0 : r)), y: Math.round(cy + (n === 1 ? 0 : r * sin)), anchor, lx, ly, hidden: isGM && L.factionRevealLevel(f) === "hidden" };
    });
    const at = new Map(nodes.map((nd) => [nd.id, nd]));
    const edges = (record?.feuds ?? []).filter((x) => at.has(x.a) && at.has(x.b) && (isGM || L.feudSeen(x, viewerId)))
      .map((x) => ({ id: x.id, a: at.get(x.a), b: at.get(x.b), bond: x.bond, label: x.label ?? "", untold: isGM && !x.shown }));
    return { width, height, cx, cy, nodes, edges, bonds: [...new Set(edges.map((x) => x.bond))] };
  };
  const BOND_INK = { enemy: "var(--lk-bond-enemy, #b3392e)", rival: "var(--lk-bond-rival, #c57a2c)", ally: "var(--lk-bond-ally, #4f8a4a)", sworn: "var(--lk-bond-sworn, #4f7894)" };
  // 1.52.0 (2A): each kind of tie has its own line as well as its colour (enemy solid, ally dashed, rival dotted, sworn dash and dot).
  const BOND_DASH = { enemy: "", ally: "9 5", rival: "1.5 5", sworn: "12 4 2 4" };
  /** One faction's ties as sentences, for the side of the chart: "Enemy of the Örn: conspired to massacre them." */
  L.factionChartTies = (m, id, { t = (k) => k } = {}) => (m?.edges ?? []).filter((x) => x.a.id === id || x.b.id === id).map((x) => {
    const other = x.a.id === id ? x.b : x.a;
    return { bond: x.bond, other: other.name, otherId: other.id, label: x.label, untold: x.untold,
      text: t(`LOREKEEPER.FactionChart.Tie.${x.bond}`, { name: other.name }) };
  });
  /**
   * The chart drawn (pure SVG): ties first, curving through the middle, then each banner (its crest when it has one) with its name
   * outside the ring; a banner opens its page. 1.52.0 (the owner's pick 2A): pointing at a banner lights its ties and the factions
   * at their ends and fades the rest; the side lists that faction's ties in words.
   */
  L.factionChartHtml = (m, { t = (k) => k } = {}) => {
    const e = L.escape;
    if (!m?.nodes?.length) return `<p class="lk-fp-empty">${e(t("LOREKEEPER.FactionHome.ChartEmpty"))}</p>`;
    const cx = m.cx ?? m.width / 2, cy = m.cy ?? m.height / 2;
    const lines = m.edges.map((x) => {
      const dash = BOND_DASH[x.bond] ?? BOND_DASH.rival;
      return `<path d="M${x.a.x} ${x.a.y} Q${cx} ${cy} ${x.b.x} ${x.b.y}" class="lk-fc-line bond-${e(x.bond)}${x.untold ? " lk-fc-untold" : ""}" data-a="${e(x.a.id)}" data-b="${e(x.b.id)}" style="stroke:${BOND_INK[x.bond] ?? BOND_INK.rival}"${dash ? ` stroke-dasharray="${dash}"` : ""}>`
        + `<title>${e([x.a.name, t(`LOREKEEPER.Feud.${x.bond}`), x.b.name].join(" "))}${x.label ? `: ${e(x.label)}` : ""}${x.untold ? ` (${e(t("LOREKEEPER.FactionChart.Untold"))})` : ""}</title></path>`;
    }).join("");
    const banners = m.nodes.map((nd) => {
      const init = (String(nd.name).replace(/^(the|clan of the|clan)\s+/i, "")[0] ?? "?").toUpperCase();
      const shape = `<path d="M-17 -24 H17 V24 L0 15 L-17 24 Z" fill="${e(nd.colour)}" stroke="rgba(0,0,0,.35)" stroke-width="1.5"/>`;
      const mark = nd.crest ? `<image href="${e(nd.crest)}" x="-15" y="-22" width="30" height="36" preserveAspectRatio="xMidYMid slice" clip-path="url(#lk-fc-clip)"/>` : `<text y="5" text-anchor="middle" class="lk-fc-init">${e(init)}</text>`;
      const name = nd.name.length > 24 ? `${nd.name.slice(0, 22)}…` : nd.name;
      return `<g class="lk-fc-node${nd.hidden ? " lk-fc-hidden" : ""}" transform="translate(${nd.x} ${nd.y})" data-lk-fp="go" data-id="${e(nd.id)}" tabindex="0" role="button" aria-label="${e(nd.name)}">${shape}${mark}`
        + `<text x="${nd.lx ?? 0}" y="${nd.ly ?? 40}" text-anchor="${nd.anchor ?? "middle"}" class="lk-fc-name">${e(name)}</text></g>`;
    }).join("");
    const sample = (b) => `<svg class="lk-fc-sample" width="26" height="6" viewBox="0 0 26 6" aria-hidden="true"><line x1="1" y1="3" x2="25" y2="3" style="stroke:${BOND_INK[b] ?? BOND_INK.rival}"${BOND_DASH[b] ? ` stroke-dasharray="${BOND_DASH[b]}"` : ""}/></svg>`;
    const key = m.bonds.map((b) => `<li>${sample(b)}${e(t(`LOREKEEPER.Feud.Word.${b}`))}</li>`).join("");
    // What the side says of each faction, drawn now and shown when its banner is pointed at.
    const about = m.nodes.map((nd) => {
      const ties = L.factionChartTies(m, nd.id, { t });
      const list = ties.length ? `<ul class="lk-fc-ties">${ties.map((x) => `<li><b class="bond-${e(x.bond)}" style="color:${BOND_INK[x.bond] ?? BOND_INK.rival}">${e(x.text)}</b>${x.label ? `: ${e(x.label)}` : ""}${x.untold ? ` <em>${e(t("LOREKEEPER.FactionChart.Untold"))}</em>` : ""}</li>`).join("")}</ul>`
        : `<p class="lk-fc-none">${e(t("LOREKEEPER.FactionChart.NoTies"))}</p>`;
      return `<div class="lk-fc-about" data-for="${e(nd.id)}" hidden><div class="lk-fc-about-name" role="heading" aria-level="3">${e(nd.name)}</div>${list}</div>`;
    }).join("");
    const count = t("LOREKEEPER.FactionChart.Count", { factions: m.nodes.length, ties: m.edges.length });
    const side = `<aside class="lk-fc-side" aria-live="polite"><div class="lk-fc-count">${e(count)}</div><p class="lk-fc-lead" data-lk-fc-lead>${e(t("LOREKEEPER.FactionChart.Point"))}</p>${about}`
      + (key ? `<ul class="lk-fc-key">${key}</ul>` : "") + `</aside>`;
    return `<div class="lk-fc"><svg viewBox="0 0 ${m.width} ${m.height}" role="img" aria-label="${e(t("LOREKEEPER.FactionHome.Chart"))}"><defs><clipPath id="lk-fc-clip"><path d="M-15 -22 H15 V22 L0 14 L-15 22 Z"/></clipPath></defs><g class="lk-fc-lines">${lines}</g>${banners}</svg>`
      + side + `</div>`;
  };
  /** Which banners and ties to light for a faction (pure): the faction, its ties, and the factions at their ends. */
  L.factionChartLit = (m, id) => {
    const ties = (m?.edges ?? []).filter((x) => x.a.id === id || x.b.id === id);
    return { ties: ties.map((x) => x.id), near: [...new Set(ties.map((x) => (x.a.id === id ? x.b.id : x.a.id)))] };
  };

  // ---- The faction's page (1.28.0, the owner's pick A of "where a faction is defined") ----
  // One place a faction is defined and read: its name, colour, kind, line, head, standing, who the players see, its members and
  // what the players know of each, its feuds, its clues and clocks. The Settings editor, the review, the board, a dossier's pill,
  // the Pinboard key and the token card all open this page in place of editing a faction their own way.
  /** The levels the players can see a faction at, in order. */
  L.FACTION_LEVELS = Object.freeze(["hidden", "hooded", "everyone"]);
  /** The presses that take a faction from one level to another through L.toggleFactionReveal (pure): [] when already there. */
  L.factionLevelSteps = (from, to) => {
    if (from === to || !L.FACTION_LEVELS.includes(to)) return [];
    if (to === "everyone") return ["everyone"];
    if (to === "hidden") return ["hood"];
    return from === "hidden" ? ["hood"] : ["everyone"];
  };
  /** A faction's page as this GM reads it (pure). Null when there is no such faction. */
  L.factionPageModel = (record, id, { t = (k) => k } = {}) => {
    const factions = record?.factions ?? [];
    const f = factions.find((x) => x.id === id);
    if (!f) return null;
    const byId = new Map(factions.map((x) => [x.id, x]));
    const colour = /^#[0-9a-f]{6}$/i.test(f.colour ?? "") ? f.colour : "#d4b25f";
    const name = (e) => e?.mask?.realName || e?.name || "";
    const members = Object.entries(record?.subjects ?? {}).filter(([, e]) => !e?.extra && (e?.factions ?? []).includes(id)).map(([key, e]) => {
      const party = (e.factionsKnown ?? []).includes(id);
      const one = !party && Object.values(e.factionsKnownBy ?? {}).some((l) => (l ?? []).includes(id));
      return { key, name: name(e), img: e.mask?.realImg || e.img || null, met: (e.met?.count ?? 0) > 0, masked: !!(e.mask?.masked && !e.mask?.revealed), head: f.head === key,
        known: party ? "party" : one ? "one" : "none", clues: (e.factionClues?.[id] ?? []).length, cluesShown: (e.factionClues?.[id] ?? []).filter((c) => c?.shown).length };
    }).sort((a, b) => (b.head ? 1 : 0) - (a.head ? 1 : 0) || a.name.localeCompare(b.name));
    const feuds = (record?.feuds ?? []).filter((x) => (x.a === id || x.b === id) && byId.has(x.a) && byId.has(x.b)).map((x) => {
      const o = byId.get(x.a === id ? x.b : x.a);
      // "sworn" turns round: a sworn to b reads from b's side as b's sworn one.
      return { id: x.id, bond: x.bond, label: x.label ?? "", shown: !!x.shown, theirs: x.bond === "sworn" && x.b === id, other: { id: o.id, name: o.name, colour: o.colour, ink: L.factionInk(o.colour) } };
    });
    const feuding = new Set(feuds.map((x) => x.other.id));
    const clocks = (typeof L.factionClockList === "function" ? L.factionClockList(f) : []).map((c) => ({ name: c.goal ?? "", filled: Number(c.filled) || 0, size: Number(c.size) || 0 }));
    const head = members.find((m) => m.head) ?? null;
    return {
      id: f.id, name: f.name, colour, ink: L.factionInk(colour), initial: (String(f.name).replace(/^(the|clan of the|clan)\s+/i, "")[0] ?? "?").toUpperCase(),
      crest: f.crest ?? null, pictures: (f.pictures ?? []).map((p, i) => ({ index: i, path: p.path, caption: p.caption ?? "", shown: !!p.shown })),
      group: String(f.group ?? "").trim(), about: String(f.about ?? ""), aliases: f.aliases ?? [], level: L.factionRevealLevel(f), standing: L.factionStanding?.(f) ?? 0,
      head, members, feuds, clocks,
      // 2026-11-27 (while you were away): every clock drawn, its striped slice; what the world heard while the party was away.
      clockViews: typeof L.clockViews === "function" ? L.clockViews(record, id, { isGM: true, t }) : [], story: L.factionAwayStory(record, f, { isGM: true }),
      clues: { written: members.reduce((n, m) => n + m.clues, 0), shown: members.reduce((n, m) => n + m.cluesShown, 0) },
      known: { party: members.filter((m) => m.known === "party").length, all: members.length },
      others: factions.filter((x) => x.id !== id && !x.rehearsal).map((x) => ({ id: x.id, name: x.name, colour: x.colour, crest: x.crest ?? null, ink: L.factionInk(x.colour), feuding: feuding.has(x.id) })),
      roll: factions.filter((x) => !x.rehearsal).map((x) => ({ id: x.id, name: x.name, colour: x.colour, crest: x.crest ?? null, on: x.id === id }))
    };
  };
  /** The page drawn (pure): a strip of every banner, then two pages, the faction on the left, its people and feuds on the right. */
  L.factionPageHtml = (m, { t = (k) => k, faces = [] } = {}) => {
    const e = L.escape;
    const banner = (f, cls = "") => L.factionBannerHtml(f, cls);
    const strip = `<nav class="lk-fp-roll" aria-label="${e(t("LOREKEEPER.FactionHome.Roll"))}">${(m?.roll ?? []).map((f) => `<button type="button" data-lk-fp="go" data-id="${e(f.id)}" class="${f.on ? "on" : ""}" title="${e(f.name)}" aria-pressed="${f.on}">${banner(f)}<span>${e(f.name)}</span></button>`).join("")}`
      + `<button type="button" class="lk-fp-new" data-lk-fp="chart"><i class="fa-solid fa-diagram-project" aria-hidden="true"></i> ${e(t("LOREKEEPER.FactionHome.Chart"))}</button>`
      + `<button type="button" class="lk-fp-new" data-lk-fp="new"><i class="fa-solid fa-plus" aria-hidden="true"></i> ${e(t("LOREKEEPER.FactionHome.New"))}</button></nav>`;
    if (!m) return `<div class="lk-fp">${strip}<p class="lk-fp-empty">${e(t("LOREKEEPER.FactionHome.Empty"))}</p></div>`;
    const sec = (key, extra = "") => `<div class="lk-fp-sec" role="heading" aria-level="3">${e(t(`LOREKEEPER.FactionHome.${key}`))}${extra}</div>`;
    const levels = L.FACTION_LEVELS.map((lv) => `<button type="button" data-lk-fp="level" data-level="${lv}" aria-pressed="${m.level === lv}" title="${e(t(`LOREKEEPER.FactionHome.LevelHint.${lv}`))}">${e(t(`LOREKEEPER.FactionHome.Level.${lv}`))}</button>`).join("");
    const standing = `<span class="lk-fp-standing"><button type="button" data-lk-fp="standing" data-delta="-1" title="${e(t("LOREKEEPER.Standing.Colder"))}" aria-label="${e(t("LOREKEEPER.Standing.Colder"))}">−</button>`
      + `<b>${e(t(`LOREKEEPER.Standing.${L.standingWord?.(m.standing) ?? "neutral"}`))}</b><button type="button" data-lk-fp="standing" data-delta="1" title="${e(t("LOREKEEPER.Standing.Warmer"))}" aria-label="${e(t("LOREKEEPER.Standing.Warmer"))}">+</button></span>`;
    const face = (x) => x.img ? `<img class="lk-fp-face" src="${e(x.img)}" alt="" />` : `<span class="lk-fp-face lk-fp-mono" aria-hidden="true">${e(L.initialsOf?.(x.name) ?? x.name.slice(0, 2))}</span>`;
    const knownWord = (x) => `<button type="button" class="lk-fp-eye ${x.known}" data-lk-fp="memberKnown" data-key="${e(x.key)}" aria-pressed="${x.known === "party"}" title="${e(t(`LOREKEEPER.FactionHome.KnownHint.${x.known}`))}">${e(t(`LOREKEEPER.FactionHome.Known.${x.known}`))}</button>`;
    const members = m.members.map((x) => `<li>${face(x)}<span class="lk-fp-who"><button type="button" class="lk-fp-link" data-lk-fp="dossier" data-key="${e(x.key)}">${e(x.name)}</button>`
      + `<small>${e([x.head ? t("LOREKEEPER.FactionHome.IsHead") : "", x.met ? "" : t("LOREKEEPER.FactionHome.NotMet"), x.masked ? t("LOREKEEPER.FactionHome.Masked") : ""].filter(Boolean).join(" · "))}</small></span>`
      + `${knownWord(x)}<button type="button" class="lk-fp-x" data-lk-fp="memberRemove" data-key="${e(x.key)}" title="${e(t("LOREKEEPER.FactionsEd.RemoveMember"))}" aria-label="${e(t("LOREKEEPER.FactionsEd.RemoveMember"))}">✕</button></li>`).join("");
    const kinds = (bond) => ["enemy", "rival", "ally", "sworn"].map((k) => `<option value="${k}"${k === bond ? " selected" : ""}>${e(t(`LOREKEEPER.Feud.Word.${k}`))}</option>`).join("");
    const feuds = m.feuds.map((x) => `<li>${banner({ ...x.other, initial: undefined }, "small")}<span class="lk-fp-who"><button type="button" class="lk-fp-link" data-lk-fp="go" data-id="${e(x.other.id)}">${e(x.other.name)}</button>`
      + `${x.label ? `<small>${e(x.label)}</small>` : ""}</span><select data-lk-fp="feudBond" data-feud="${e(x.id)}" class="lk-fp-bond bond-${e(x.bond)}" aria-label="${e(t("LOREKEEPER.FactionHome.FeudKind"))}">${kinds(x.bond)}</select>`
      + `<button type="button" class="lk-fp-eye ${x.shown ? "party" : "none"}" data-lk-fp="feudShown" data-feud="${e(x.id)}" aria-pressed="${x.shown}">${e(t(x.shown ? "LOREKEEPER.FactionHome.Known.party" : "LOREKEEPER.FactionHome.Known.none"))}</button>`
      + `<button type="button" class="lk-fp-x" data-lk-fp="feudRemove" data-feud="${e(x.id)}" title="${e(t("LOREKEEPER.FactionsEd.RemoveFeud"))}" aria-label="${e(t("LOREKEEPER.FactionsEd.RemoveFeud"))}">✕</button></li>`).join("");
    const free = m.others.filter((o) => !o.feuding);
    const addFeud = free.length ? `<div class="lk-fp-add"><select data-lk-fp-feud-kind aria-label="${e(t("LOREKEEPER.FactionHome.FeudKind"))}">${kinds("enemy")}</select><select data-lk-fp-feud-other aria-label="${e(t("LOREKEEPER.FactionHome.FeudWith"))}">${free.map((o) => `<option value="${e(o.id)}">${e(o.name)}</option>`).join("")}</select><button type="button" data-lk-fp="feudAdd">${e(t("LOREKEEPER.FactionsEd.AddFeud"))}</button></div>` : "";
    const addMember = `<div class="lk-fp-add"><input type="text" list="lk-fp-faces" data-lk-fp-member placeholder="${e(t("LOREKEEPER.FactionsEd.AddMemberHint"))}" aria-label="${e(t("LOREKEEPER.FactionsEd.AddMemberHint"))}" /><datalist id="lk-fp-faces">${faces.map((n) => `<option value="${e(n)}"></option>`).join("")}</datalist><button type="button" data-lk-fp="memberAdd">${e(t("LOREKEEPER.FactionsEd.AddMember"))}</button></div>`;
    const heads = `<select data-lk-fp="head" aria-label="${e(t("LOREKEEPER.FactionsEd.Head"))}"><option value="">${e(t("LOREKEEPER.FactionsEd.NoHead"))}</option>${m.members.map((x) => `<option value="${e(x.key)}"${x.head ? " selected" : ""}>${e(x.name)}</option>`).join("")}</select>`;
    const clocks = m.clocks.length ? m.clocks.map((c) => `<span class="lk-fp-clock">${e(c.name || t("LOREKEEPER.FactionHome.Clock"))} <b>${c.filled}/${c.size}</b></span>`).join("") : `<span class="lk-fp-quiet">${e(t("LOREKEEPER.FactionHome.NoClocks"))}</span>`;
    const left = `<section class="lk-fp-page lk-fp-left">`
      + `<header class="lk-fp-head">${banner(m, "big")}<div><input type="text" class="lk-fp-name" data-lk-fp="name" value="${e(m.name)}" aria-label="${e(t("LOREKEEPER.FactionsEd.Name"))}" />`
      + `<small>${m.group ? `${e(m.group)} · ` : ""}<label class="lk-fp-colour">${e(t("LOREKEEPER.FactionsEd.Colour"))} <input type="color" data-lk-fp="colour" value="${e(m.colour)}" /></label></small>`
      // 1.30.0: the crest, uploaded or picked, in place of the letter on every banner.
      + `<span class="lk-fp-crest-acts"><button type="button" class="lk-fp-link" data-lk-fp="crestUpload">${e(t(m.crest ? "LOREKEEPER.FactionHome.CrestChange" : "LOREKEEPER.FactionHome.CrestUpload"))}</button>`
      + `<button type="button" class="lk-fp-link" data-lk-fp="crestPick">${e(t("LOREKEEPER.FactionHome.Pick"))}</button>${m.crest ? `<button type="button" class="lk-fp-link" data-lk-fp="crestClear">${e(t("LOREKEEPER.FactionHome.CrestClear"))}</button>` : ""}</span></div></header>`
      + sec("About") + `<textarea class="lk-fp-about" data-lk-fp="about" rows="4" placeholder="${e(t("LOREKEEPER.FactionHome.AboutHint"))}">${e(m.about)}</textarea>`
      + sec("Head") + heads
      + sec("Standing") + standing
      + sec("Players") + `<div class="lk-fp-levels" role="group" aria-label="${e(t("LOREKEEPER.FactionHome.Players"))}">${levels}</div><p class="lk-fp-quiet">${e(t(`LOREKEEPER.FactionHome.LevelHint.${m.level}`))}</p>`
      + `<footer class="lk-fp-foot"><button type="button" class="lk-fp-link" data-lk-fp="board">${e(t("LOREKEEPER.FactionHome.Board"))}</button><button type="button" class="lk-fp-link lk-fp-danger" data-lk-fp="remove">${e(t("LOREKEEPER.FactionsEd.Remove"))}</button></footer></section>`;
    const right = `<section class="lk-fp-page lk-fp-right">`
      + sec("Members", ` <em>${e(t("LOREKEEPER.FactionHome.MembersCount", { n: m.known.all, k: m.known.party }))}</em>`) + (members ? `<ul class="lk-fp-list">${members}</ul>` : `<p class="lk-fp-quiet">${e(t("LOREKEEPER.FactionHome.NoMembers"))}</p>`) + addMember
      + sec("Feuds") + (feuds ? `<ul class="lk-fp-list">${feuds}</ul>` : `<p class="lk-fp-quiet">${e(t("LOREKEEPER.FactionHome.NoFeuds"))}</p>`) + addFeud
      // 1.30.0: a few pictures, each with its caption and an eye for whether the players see it; drop files on the page to add them.
      + sec("Pictures", ` <em>${e(t("LOREKEEPER.FactionHome.PicturesHint"))}</em>`)
      + (m.pictures.length ? `<ul class="lk-fp-pics">${m.pictures.map((p) => `<li><figure><img src="${e(p.path)}" alt="${e(p.caption)}" />`
        + `<figcaption><textarea rows="1" maxlength="200" data-lk-fp="picCaption" data-index="${p.index}" placeholder="${e(t("LOREKEEPER.FactionHome.CaptionHint"))}" aria-label="${e(t("LOREKEEPER.FactionHome.CaptionHint"))}">${e(p.caption)}</textarea>`
        + `<button type="button" class="lk-fp-eye ${p.shown ? "party" : "none"}" data-lk-fp="picShown" data-index="${p.index}" aria-pressed="${p.shown}">${e(t(p.shown ? "LOREKEEPER.FactionHome.Shown" : "LOREKEEPER.FactionHome.Known.none"))}</button>`
        + `<button type="button" class="lk-fp-x" data-lk-fp="picRemove" data-index="${p.index}" title="${e(t("LOREKEEPER.FactionHome.PicRemove"))}" aria-label="${e(t("LOREKEEPER.FactionHome.PicRemove"))}">✕</button></figcaption></figure></li>`).join("")}</ul>` : "")
      + `<div class="lk-fp-drop" data-lk-fp-drop><button type="button" data-lk-fp="picUpload">${e(t("LOREKEEPER.FactionHome.PicUpload"))}</button><button type="button" data-lk-fp="picPick">${e(t("LOREKEEPER.FactionHome.Pick"))}</button><span>${e(t("LOREKEEPER.FactionHome.DropHint"))}</span></div>`
      + `<input type="file" accept="image/*" multiple hidden data-lk-fp-file />`
      + sec("Clues") + `<p class="lk-fp-quiet">${e(t("LOREKEEPER.FactionHome.CluesLine", { n: m.clues.written, k: m.clues.shown }))}</p>`
      + ((m.clockViews ?? []).length || (m.story ?? []).length ? L.factionAwayHtml(m.clockViews ?? [], m.story ?? [], { t, isGM: true }) : `<div class="lk-fp-clocks">${clocks}</div>`) + `</section>`;
    return `<div class="lk-fp" style="--fac:${e(m.colour)}">${strip}<div class="lk-fp-spread">${left}${right}</div></div>`;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/cork-model.js");
