globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The Timeline: everything that befell every face, on one dated line. Pure.
(() => {
  const L = globalThis.Lorekeeper;

  const shownName = (e, isGM) => (isGM ? (e.mask?.realName || e.name) : e.name);
  const timeOf = (at) => { const n = Date.parse(at ?? ""); return Number.isFinite(n) ? n : 0; };

  /**
   * Every meeting and What befell line across the faces this viewer may see,
   * newest first. Players see shown names and no chapter. A chapter narrows
   * the GM's list.
   */
  L.timelineModel = (record, { isGM = false, chapter = null, t = (k) => k, viewerId = null } = {}) => {
    const rows = [];
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      if (e.extra) continue;
      if (!isGM && !(L.mayView ? L.mayView(e, viewerId) : L.isPlayerVisible(e))) continue;
      if (isGM && chapter && (e.chapter ?? "") !== chapter) continue;
      const name = shownName(e, isGM);
      const chap = isGM ? (e.chapter ?? "") : "";
      // A recorded meeting also wrote its line into What befell at the same moment; one row, not two.
      const befellAt = new Set((e.befell ?? []).map((b) => b.at).filter(Boolean));
      for (const m of e.met?.meetings ?? []) if (!befellAt.has(m.at)) rows.push({ kind: "met", key, name, chapter: chap, at: m.at ?? null, gameDate: m.gameDate ?? null, text: L.meetingLine(m, t) });
      for (const b of e.befell ?? []) if (!b.table && (isGM || !b.session || (typeof L.notesLineShown === "function" && L.notesLineShown(record, b.faces ?? [key])))) rows.push({ kind: "befell", key, name, chapter: chap, at: b.at ?? null, gameDate: b.gameDate ?? null, text: String(b.text ?? "") });
    }
    // 1.4.0: what happened on a table the players roll, each entry the GM crossed off, under the table's name (not in a chapter).
    if (!(isGM && chapter)) for (const x of record?.told ?? []) if (x?.kind === "table" && (typeof L.toldVisible !== "function" || L.toldVisible(x, { isGM, viewerId })))
      rows.push({ kind: "table", key: `Table.${x.table ?? x.name ?? ""}`, name: String(x.name ?? ""), chapter: "", at: x.at ?? null, gameDate: x.gameDate ?? null, text: (x.lines ?? []).join(" "), table: true, by: x.byName ?? "" });
    rows.sort((a, b) => timeOf(b.at) - timeOf(a.at) || a.name.localeCompare(b.name) || (a.kind === "befell" ? -1 : 1));
    return rows;
  };

  /**
   * Timeline rows as the window shows them: the date in front, and for a player the line read the way The Lore reads
   * it (0.50.0: the date once, the whole party, no map code). The GM's line stays as written.
   */
  L.timelineRows = (rows, record, { isGM = false, dates = null, t = (k) => k } = {}) => {
    const roster = isGM ? [] : L.partyRoster(record);
    const places = isGM ? [] : L.placesOf(record, t);
    const meetingOf = (r) => record?.subjects?.[r.key]?.met?.meetings?.find((m) => m.at === r.at) ?? null;
    return (rows ?? []).map((r) => {
      const when = L.dateWords(r, dates);
      const text = L.dateText(r.text, r, dates);
      return { ...r, when, text: isGM || r.table ? text : L.befellText(text, { label: when, meeting: meetingOf(r), roster, places, t }), met: r.kind === "met" };
    });
  };

  /**
   * The Sessions window (0.74.0): one card a session the GM's
   * notes recorded, newest first, with who was met in it (from its notes meetings) and what happened (its lines, the party's own
   * doings too). A player reads a face by the name they know, and a line only when they know everyone it names, none masked; a
   * session with nothing for them is left out.
   */
  L.sessionsModel = (record, { isGM = false, viewerId = null, charName = (id) => id } = {}) => {
    const subjects = record?.subjects ?? {};
    const seen = (key) => { const e = subjects[key]; return !!e && !e.extra && (isGM || (L.mayView ? L.mayView(e, viewerId) : L.isPlayerVisible(e))); };
    return [...(record?.sessions ?? [])].sort((a, b) => timeOf(b.at) - timeOf(a.at)).map((x) => {
      const met = Object.entries(subjects).filter(([key, e]) => seen(key) && (L.notesMetOf ? L.notesMetOf(e) : []).includes(x.key)).map(([key, e]) => ({ key, name: shownName(e, isGM) }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const events = (x.events ?? []).filter((ev) => isGM || (typeof L.notesLineShown === "function" && L.notesLineShown(record, ev.faces ?? [])))
        .map((ev) => ({ text: ev.text, chars: (ev.chars ?? []).map(charName).filter(Boolean) }));
      return { key: x.key, label: x.label, at: x.at, met, events, empty: !met.length && !events.length };
    }).filter((x) => isGM || !x.empty);
  };

  /**
   * The Deeds tally (0.75.0): each character's crits, natural 1s, killing blows and falls across the campaign,
   * and the deeds behind them, newest first. Caught in play and read from notes both count, a day's notes only beyond what play
   * caught that day ("Both from notes and live in play if not caught"). A player reads a victim by the name they know, else
   * `foe` (never met, masked, or named in a deed's words).
   */
  // 0.137.0: a gift is Inspiration a hero spent so another could throw again (The Second Throw tells it on its result card).
  L.DEED_KINDS = Object.freeze(["crit", "fumble", "kill", "fell", "gift"]);
  const COMMON = new Set(["lady", "lord", "king", "queen", "jarl", "goddess", "god", "great", "wolf", "serpent", "dead", "will", "wisdom", "battle", "trickery", "brave", "wisest", "stranger", "mother", "father", "sister", "brother", "elder", "young", "with", "from"]);
  /** A moment's day where the table sits ("2026-10-22"), as a deed caught in play keeps it. */
  const localDay = (at) => { const d = new Date(typeof at === "number" ? at : String(at ?? "")); return Number.isFinite(d.getTime()) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : ""; };
  /** An actor's id from the uuid the Grand Bazaar keeps ("Actor.abc", "Scene.x.Token.y.Actor.abc"). */
  const actorIdOf = (by) => String(by ?? "").split(".").pop() || "";
  /**
   * The Grand Bazaar's kills as the GM corrected them in the Deeds (0.85.0): `record.tallyFixes` keeps, by the kill's id, one
   * struck (`struck`) or counted for another character (`to`, `toName`). The Bazaar's own log is never cut, so a kill struck
   * can be put back. `keepStruck` keeps the struck ones, marked, for the GM's list.
   */
  L.tallyFixed = (kills = [], fixes = {}, { keepStruck = false } = {}) => (Array.isArray(kills) ? kills : []).flatMap((k) => {
    const f = (k?.id && fixes?.[k.id]) || null;
    if (!f) return [k];
    if (f.struck && !keepStruck) return [];
    return [{ ...k, ...(f.to ? { by: `Actor.${f.to}`, byName: f.toName || k.byName } : {}), ...(f.struck ? { struck: true } : {}) }];
  });

  /**
   * The deeds kept to a size (0.175.0, audit: they grew without end in the world record): past DEEDS_KEEP the oldest whole days are rolled
   * into `deedsRolled`, a count per character and kind (as the Deeds tally counts them: notes and what was heard of one night told once
   * beyond what play caught, struck ones not at all), with each character's rolled kills by day, so a Grand Bazaar kill of a rolled day
   * is not counted twice. A deed of a day already rolled is never added again.
   */
  L.DEEDS_KEEP = 1000;
  const deedDay = (d) => d?.day ?? String(d?.at ?? "").slice(0, 10);
  const keptOfGroups = (deeds) => {
    const groups = new Map();
    for (const d of deeds) {
      if (!d?.char || !L.DEED_KINDS.includes(d.kind)) continue;
      const g = `${d.char}|${d.kind}|${deedDay(d)}`;
      (groups.get(g) ?? groups.set(g, { play: [], notes: [], heard: [] }).get(g))[d.source === "play" ? "play" : d.source === "heard" ? "heard" : "notes"].push(d);
    }
    return [...groups.values()].flatMap((g) => { const told = g.notes.length >= g.heard.length ? g.notes : g.heard; return [...g.play, ...told.slice(g.play.length)]; });
  };
  /** Whether a deed falls on a day the record already rolled into counts. */
  L.deedRolledAway = (record, d) => !!record?.deedsRolled?.before && !!deedDay(d) && deedDay(d) < record.deedsRolled.before;
  L.capDeeds = (record, keep = L.DEEDS_KEEP) => {
    const list = record?.deeds ?? [];
    if (list.length <= keep) return record;
    const days = [...new Set(list.map(deedDay))].sort();
    // The newest days that hold `keep` deeds or fewer stay whole; every older day rolls.
    let held = 0, cut = null;
    for (const day of [...days].reverse()) { const n = list.filter((d) => deedDay(d) === day).length; if (held + n > keep) { cut = day; break; } held += n; }
    if (cut === null) return record;
    const before = days.find((d) => d > cut) ?? cut;
    const old = list.filter((d) => deedDay(d) < before);
    if (!old.length) return record;
    const next = structuredClone(record);
    const rolled = { before, counts: {}, names: {}, kills: {}, ...(structuredClone(record.deedsRolled ?? {})) };
    rolled.before = before > (record.deedsRolled?.before ?? "") ? before : record.deedsRolled.before;
    for (const d of keptOfGroups(old)) {
      if (d.struck) continue;
      const c = (rolled.counts[d.char] ??= {});
      c[d.kind] = (c[d.kind] ?? 0) + 1;
      if (d.charName && !rolled.names[d.char]) rolled.names[d.char] = d.charName;
      if (d.kind === "kill") rolled.kills[`${d.char}|${deedDay(d)}`] = (rolled.kills[`${d.char}|${deedDay(d)}`] ?? 0) + 1;
    }
    next.deeds = list.filter((d) => deedDay(d) >= before);
    next.deedsRolled = rolled;
    return next;
  };

  /**
   * The name a foe is told by, as a function of its target ({ key } of a face, or { name }): the Deeds' own rule, shared with
   * the saga's fights so both say the same. A face kept from the viewer (not theirs to see, or masked and not revealed) is
   * `foe`; so is a bare name holding any word of such a face's name. A GM reads the real name.
   */
  L.foeNamer = (record, { isGM = false, viewerId = null, foe = "a foe" } = {}) => {
    const subjects = record?.subjects ?? {};
    const hidden = (e) => !e || e.extra || (!isGM && (!(L.mayView ? L.mayView(e, viewerId) : L.isPlayerVisible(e)) || (e.mask?.masked && !e.mask?.revealed)));
    // A crowd entry ("Young White Dragon") is no secret: only a face kept from the players makes its words a secret (0.86.1, found
    // live: every dragon kill read "a foe").
    const secretNames = isGM ? [] : Object.values(subjects).filter((e) => e && !e.extra && hidden(e)).flatMap((e) => [e.mask?.realName, e.name].filter(Boolean)).filter((n) => n.length >= 3);
    return (t) => {
      if (!t) return null;
      if (t.key) { const e = subjects[t.key]; return hidden(e) ? foe : isGM ? (e.mask?.realName || e.name) : e.name; }
      const name = String(t.name ?? "").trim();
      // Any word of a name the players must not read ("Strahd's bride" while Strahd is masked).
      const words = new Set(name.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean));
      return name && secretNames.some((n) => n.toLowerCase().split(/[^\p{L}]+/u).some((w) => w.length >= 4 && !COMMON.has(w) && words.has(w))) ? foe : name || null;
    };
  };

  L.deedsModel = (record, { isGM = false, viewerId = null, characters = [], foe = "a foe", tally = [] } = {}) => {
    const groups = new Map();
    for (const d of record?.deeds ?? []) {
      if (!d?.char || !L.DEED_KINDS.includes(d.kind)) continue;
      const g = `${d.char}|${d.kind}|${d.day ?? String(d.at ?? "").slice(0, 10)}`;
      (groups.get(g) ?? groups.set(g, { play: [], notes: [], heard: [] }).get(g))[d.source === "play" ? "play" : d.source === "heard" ? "heard" : "notes"].push(d);
    }
    // What was written and what was heard tell of the same night: the fuller of the two, beyond what play caught (0.76.0).
    const kept = [...groups.values()].flatMap((g) => { const told = g.notes.length >= g.heard.length ? g.notes : g.heard; return [...g.play, ...told.slice(g.play.length)]; });
    const victim = L.foeNamer(record, { isGM, viewerId, foe });
    const names = new Map((characters ?? []).map((c) => [c.id, c.name]));
    const sessionOf = new Map((record?.sessions ?? []).map((x) => [String(x.at ?? "").slice(0, 10), x.label]));
    let items = kept.map((d) => ({ kind: d.kind, char: d.char, won: !!d.won, died: !!d.died || (d.kind === "fell" && /\bdied\b/i.test(String(d.text ?? ""))), charName: names.get(d.char) ?? d.charName ?? "", victim: victim(d.target), what: d.what ?? "", text: d.source === "notes" ? d.text : "",
      source: d.source === "play" ? "play" : d.source === "heard" ? "heard" : "notes", at: d.at, day: d.day ?? String(d.at ?? "").slice(0, 10), session: d.label || sessionOf.get(d.day ?? String(d.at ?? "").slice(0, 10)) || "",
      refs: d.id ? [`lk:${d.id}`] : [], struck: !!d.struck, tally: false }))
      .filter((x) => x.charName);
    // The Grand Bazaar's kills beside them (0.85.0), told once as the saga tells them (L.sagaTellOnce): one by the same
    // character on the same day of the same foe (or of one the deed does not name) and a kill deed are one kill, the tally's
    // foe kept. Struck with struck only, so a kill put back is never folded into one still struck.
    const base = (n) => L.normName(String(n ?? "").trim().replace(/\s*\([^)]*\)$/, "").replace(/\s+\d+$/, ""));
    const used = new Set();
    // A day rolled into counts (0.175.0) keeps its kill deeds as a number: a Grand Bazaar kill of that day by that character is one of them.
    const rolledKills = { ...(record?.deedsRolled?.kills ?? {}) };
    for (const k of L.tallyFixed(tally, record?.tallyFixes ?? {}, { keepStruck: true })) {
      const char = actorIdOf(k?.by);
      if (!k?.id || !char) continue;
      const day = localDay(Number(k.at) || 0);
      const struck = !!k.struck;
      if (!struck && rolledKills[`${char}|${day}`] > 0) { rolledKills[`${char}|${day}`] -= 1; continue; }
      const shown = victim(k.creature ? { key: null, name: String(k.creature) } : null);
      const twin = items.find((x, n) => !used.has(n) && x.kind === "kill" && !x.tally && x.char === char && x.day === day && x.struck === struck
        && (!x.victim || x.victim === foe || !k.creature || base(x.victim) === base(k.creature)) && (used.add(n), true));
      if (twin) { twin.tally = true; twin.refs = [`gb:${k.id}`, ...twin.refs]; if (shown && (!twin.victim || twin.victim === foe)) twin.victim = shown; continue; }
      items.push({ kind: "kill", char, died: false, charName: names.get(char) ?? k.byName ?? "", victim: shown, what: "", text: "", source: "tally", at: new Date(Number(k.at) || 0).toISOString(),
        day, session: sessionOf.get(day) || "", refs: [`gb:${k.id}`], struck, tally: true });
    }
    // A struck deed is the GM's alone, to put back; it counts for no one.
    items = items.filter((x) => x.charName && (isGM || !x.struck)).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const live = items.filter((x) => !x.struck);
    const rolled = record?.deedsRolled ?? null;
    const ids = [...new Set([...(characters ?? []).map((c) => c.id), ...live.map((x) => x.char), ...Object.keys(rolled?.counts ?? {})])];
    const rows = ids.map((id) => ({ id, name: names.get(id) ?? live.find((x) => x.char === id)?.charName ?? rolled?.names?.[id] ?? "", counts: Object.fromEntries(L.DEED_KINDS.map((k) => [k, live.filter((x) => x.char === id && x.kind === k).length + (Number(rolled?.counts?.[id]?.[k]) || 0)])) }))
      .filter((r) => r.name);
    return { rows, items };
  };
  /** One deed caught in play (0.75.0): kept once (the same roll's message is never counted twice). */
  L.addPlayDeeds = (record, deeds = []) => {
    const have = new Set((record?.deeds ?? []).map((d) => d.ref).filter(Boolean));
    const add = (deeds ?? []).filter((d) => d?.char && L.DEED_KINDS.includes(d.kind) && (!d.ref || !have.has(d.ref)) && !L.deedRolledAway(record, d));
    if (!add.length) return record;
    const next = structuredClone(record);
    next.deeds = [...(next.deeds ?? []), ...add.map((d) => ({ id: `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, source: "play", ...d }))];
    return L.capDeeds(next);
  };

  /**
   * A gift taken back (0.139.0): the GM returned the Inspiration on The Second Throw's card, so the spender gave nothing.
   * Its deed (ref "st:<offer id>") is struck, as a struck kill is: kept for the GM to see, counted for no one, told in no
   * saga. Pure: the same record when there is nothing to strike.
   */
  L.strikeGift = (record, offerId) => {
    const ref = `st:${offerId}`;
    if (!offerId || !(record?.deeds ?? []).some((d) => d?.ref === ref && !d.struck)) return record;
    const next = structuredClone(record);
    next.deeds = next.deeds.map((d) => (d?.ref === ref ? { ...d, struck: true, returned: true } : d));
    return next;
  };

  /**
   * Fix a kill (0.85.0): `refs` are the deed's ("lk:<deed id>") and the Grand Bazaar kill's ("gb:<kill
   * id>") it stands for, all changed together. `strike` true strikes, false puts back; `to` counts it for that character
   * (`toName`). A deed moved keeps who it was first counted for (`movedFrom`). Pure: a new record.
   */
  L.fixDeed = (record, refs = [], { strike = null, to = null, toName = "" } = {}) => {
    const next = structuredClone(record ?? {});
    const ids = (kind) => new Set((refs ?? []).filter((r) => String(r).startsWith(`${kind}:`)).map((r) => String(r).slice(kind.length + 1)));
    const own = ids("lk"), gb = ids("gb");
    next.deeds = (next.deeds ?? []).map((d) => {
      if (!own.has(d?.id)) return d;
      const out = { ...d };
      if (strike === true) out.struck = true;
      if (strike === false) delete out.struck;
      if (to && to !== d.char) { out.movedFrom ??= d.char; out.char = to; }
      return out;
    });
    if (gb.size) {
      const fixes = { ...(next.tallyFixes ?? {}) };
      for (const id of gb) {
        const f = { ...(fixes[id] ?? {}) };
        if (strike === true) f.struck = true;
        if (strike === false) delete f.struck;
        if (to) { f.to = to; f.toName = toName || f.toName || ""; }
        if (Object.keys(f).length) fixes[id] = f; else delete fixes[id];
      }
      next.tallyFixes = fixes;
    }
    return next;
  };

  /** The chapters the record names, sorted the way the Faces tab sorts them. */
  L.timelineChapters = (record) => [...new Set(Object.values(record?.subjects ?? {}).filter((e) => !e.extra).map((e) => e.chapter || "").filter(Boolean))].sort(L.chapterSort ?? ((a, b) => a.localeCompare(b)));
  /**
   * The ribbon of nights (1.24.0, the owner's look 4B): one bead a night, oldest first, with what happened pinned to it.
   * A night is a day the table played: a session read from notes, or any day with a deed or a line. It is built from what
   * the viewer may already read (L.sessionsModel, L.timelineModel, L.deedsModel), so a player's ribbon holds nothing new.
   * Each night has up to `pins` pins, the weightiest first: who fell, who was met, the crits and kills, then the session's
   * first line. `max` keeps the newest nights. Returns { nights: [{ day, label, pins: [{ kind, text }], count }] }.
   */
  L.ribbonModel = (record, { isGM = false, viewerId = null, characters = [], tally = [], foe = "a foe", t = (k) => k, dateOf = (day) => day, pins = 3, max = 80 } = {}) => {
    const nights = new Map();
    const at = (day, stamp = null) => {
      if (!day) return null;
      const n = nights.get(day) ?? nights.set(day, { day, label: "", met: new Set(), fell: [], crit: 0, kill: 0, gift: 0, lines: 0, events: [] }).get(day);
      return n;
    };
    for (const x of L.sessionsModel(record, { isGM, viewerId })) {
      const n = at(localDay(x.at)); if (!n) continue;
      if (x.label && !n.label) n.label = String(x.label);
      for (const m of x.met ?? []) n.met.add(m.name);
      for (const ev of x.events ?? []) if (ev?.text) n.events.push(String(ev.text));
    }
    for (const r of L.timelineModel(record, { isGM, viewerId, t })) {
      const n = at(localDay(r.at)); if (!n) continue;
      if (r.kind === "met") n.met.add(r.name); else n.lines += 1;
    }
    for (const d of L.deedsModel(record, { isGM, viewerId, characters, foe, tally }).items) {
      if (d.struck) continue;
      const n = at(d.day); if (!n) continue;
      if (d.kind === "fell") n.fell.push(d.charName); else if (d.kind === "crit") n.crit += 1; else if (d.kind === "kill") n.kill += 1; else if (d.kind === "gift") n.gift += 1;
    }
    const short = (text, len = 64) => { const x = String(text ?? "").replace(/\s+/g, " ").trim(); return x.length > len ? `${x.slice(0, len - 1).trimEnd()}…` : x; };
    const out = [...nights.values()].sort((a, b) => a.day.localeCompare(b.day)).slice(-Math.max(1, max)).map((n) => {
      const list = [];
      const fell = [...new Set(n.fell)];
      if (fell.length === 1) list.push({ kind: "fell", text: t("LOREKEEPER.Ribbon.Fell", { name: fell[0] }) });
      else if (fell.length > 1) list.push({ kind: "fell", text: t("LOREKEEPER.Ribbon.FellN", { n: fell.length }) });
      const met = [...n.met];
      if (met.length === 1) list.push({ kind: "met", text: t("LOREKEEPER.Ribbon.Met", { name: met[0] }) });
      else if (met.length > 1) list.push({ kind: "met", text: t("LOREKEEPER.Ribbon.MetN", { n: met.length }) });
      const deeds = [n.crit && t("LOREKEEPER.Ribbon.Crits", { n: n.crit }), n.kill && t("LOREKEEPER.Ribbon.Kills", { n: n.kill }), n.gift && t("LOREKEEPER.Ribbon.Gifts", { n: n.gift })].filter(Boolean);
      if (deeds.length) list.push({ kind: "deeds", text: deeds.join(", ") });
      if (n.events.length) list.push({ kind: "event", text: short(n.events[0]) });
      else if (n.lines && !list.length) list.push({ kind: "event", text: t("LOREKEEPER.Ribbon.Lines", { n: n.lines }) });
      return { day: n.day, label: n.label || dateOf(n.day), pins: list.slice(0, Math.max(1, pins)), count: n.met.size + n.fell.length + n.crit + n.kill + n.gift + n.lines };
    });
    return { nights: out.map((n, i) => ({ ...n, up: i % 2 === 0, last: i === out.length - 1 })) };
  };
  /** A timeline row's own day, for the ribbon's "this night only" (1.24.0). */
  L.rowDay = (r) => localDay(r?.at);
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/timeline-model.js");
