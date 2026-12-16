globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The night, end to end (1.8.0, the owner's picks S1A, S2A, S3A, S4C, S7A and
// S5, S6, S8): one End the session window with ticks, the Session tab's Now
// card, tonight's beats, the cliffhanger line, a catch-up letter for a player
// who missed a night, a quiet nudge to the GM, the moment of the night and
// Next time for the players. The pure parts; night-end-world.js runs them.
(() => {
  const L = globalThis.Lorekeeper;
  const esc = (s) => (L.escape ? L.escape(s) : String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]));
  const idT = (k) => k;
  const ms = (x) => (typeof x === "number" ? x : Date.parse(x ?? "") || 0);
  const words = (s, n = 160) => { const w = String(s ?? "").replace(/\s+/g, " ").trim(); return w.length > n ? `${w.slice(0, n).replace(/\s\S*$/, "")}…` : w; };

  // ---- S1A: one End the session, a tick a step ----
  /** Every step End the session can run, in the order it runs them. */
  L.END_STEPS = Object.freeze(["recap", "saga", "shifts", "personas", "timeline", "export", "check", "vote"]);
  /** The steps ticked, from what the GM left last time: every one on, except what they turned off. */
  L.endStepsFrom = (saved) => Object.fromEntries(L.END_STEPS.map((s) => [s, !(saved && typeof saved === "object" && saved[s] === false)]));

  // ---- S5: tonight's beats ----
  /** A beat list kept tidy: [{ id, text, done, at, carried }]. */
  L.beatsFrom = (saved) => (Array.isArray(saved) ? saved : []).filter((b) => b && typeof b.id === "string" && String(b.text ?? "").trim())
    .map((b) => ({ id: b.id, text: words(b.text, 200), done: !!b.done, at: b.at ?? null, ...(b.carried ? { carried: Number(b.carried) || 1 } : {}) }));
  L.addBeat = (beats, text, { id = null, at = null } = {}) => {
    const w = words(text, 200);
    if (!w) return L.beatsFrom(beats);
    const list = L.beatsFrom(beats);
    if (list.some((b) => b.text.toLowerCase() === w.toLowerCase())) return list;
    return [...list, { id: id ?? `beat-${list.length + 1}-${Math.random().toString(36).slice(2, 7)}`, text: w, done: false, at }];
  };
  L.tickBeat = (beats, id, done) => L.beatsFrom(beats).map((b) => (b.id === id ? { ...b, done: !!done } : b));
  L.dropBeat = (beats, id) => L.beatsFrom(beats).filter((b) => b.id !== id);
  /** The session ended: beats reached leave the list, the rest carry to the next session (counted). */
  L.beatsAtEnd = (beats) => L.beatsFrom(beats).filter((b) => !b.done).map((b) => ({ ...b, carried: (b.carried ?? 0) + 1 }));
  L.beatsCounts = (beats) => { const list = L.beatsFrom(beats); return { done: list.filter((b) => b.done).length, total: list.length }; };

  // ---- S6: the cliffhanger ----
  /** Where things stand, one line: { text, at, session } or null. */
  L.cliffFrom = (saved) => { const text = words(saved?.text ?? "", 300); return text ? { text, at: saved.at ?? null, session: Number(saved.session) || null } : null; };
  /** The line that opens Previously and closes the saga. */
  L.cliffHtml = (cliff, { t = idT } = {}) => (cliff ? `<p class="lk-cliff"><b>${esc(t("LOREKEEPER.Cliff.Head"))}</b> <em>${esc(cliff.text)}</em></p>` : "");

  // ---- S8: Next time ----
  /** The GM's note to the table, kept until they play again: { text, date, at } or null. */
  L.nextTimeFrom = (saved) => {
    const text = words(saved?.text ?? "", 600), date = words(saved?.date ?? "", 80);
    return text || date ? { text, date, at: saved.at ?? null } : null;
  };
  /** Shown to the players until a session begins after it was written (the clock's start, or a saga written since). */
  L.nextTimeShown = (next, { sessionStart = 0, sagaSince = 0 } = {}) => {
    if (!next) return false;
    const at = ms(next.at);
    return !(at && (ms(sessionStart) > at || ms(sagaSince) > at + 60000));
  };
  /** The pin on a player's home: the GM's words, the date, where things stand and the questions they hold. */
  L.nextTimeHtml = (next, { cliff = null, questions = [], t = idT } = {}) => {
    if (!next) return "";
    const q = (questions ?? []).filter(Boolean).slice(0, 3);
    return `<section class="lk-next-pin" aria-label="${esc(t("LOREKEEPER.NextTime.Title"))}"><h3><i class="fa-solid fa-thumbtack"></i> ${esc(t("LOREKEEPER.NextTime.Title"))}${next.date ? ` <span class="lk-next-date">${esc(next.date)}</span>` : ""}</h3>`
      + (next.text ? `<p class="lk-next-text">${esc(next.text)}</p>` : "")
      + (cliff ? `<p class="lk-next-cliff"><span>${esc(t("LOREKEEPER.NextTime.Stands"))}</span> <em>${esc(cliff.text)}</em></p>` : "")
      + (q.length ? `<p class="lk-next-q-head">${esc(t("LOREKEEPER.NextTime.Questions"))}</p><ul class="lk-next-q">${q.map((x) => `<li>${esc(words(x, 140))}</li>`).join("")}</ul>` : "")
      + `</section>`;
  };

  // ---- S3A: catch-up for a player who missed a night ----
  /**
   * The nights a player missed, oldest first, at most `max`: each written session ({ name, since, until, attended, cliff })
   * after the last one they were at, that they were not at and were not told of yet (`sentUntil`). A player never at
   * any session is new to the table, not behind: nothing.
   */
  L.awayNights = (nights, userId, { sentUntil = 0, max = 3 } = {}) => {
    const all = (nights ?? []).filter((n) => n && Array.isArray(n.attended)).sort((a, b) => ms(a.until) - ms(b.until));
    const been = all.filter((n) => n.attended.includes(userId));
    if (!been.length) return [];
    const lastBeen = ms(been.at(-1).until);
    const missed = all.filter((n) => ms(n.until) > lastBeen && ms(n.until) > ms(sentUntil) && !n.attended.includes(userId));
    return missed.slice(-max);
  };
  /**
   * What each missed night held, as the party knows it: faces first met then, lines learned then, ties told then, and how it
   * ended. Never a face the players do not see, a band kept private to another, or a tie not told.
   */
  L.awayModel = (record, nights, { viewerId = null, bondWord = (b) => b } = {}) => {
    const subjects = record?.subjects ?? {};
    const shown = (key) => { const e = subjects[key]; return !!e && !e.extra && (typeof L.inTheLore === "function" ? L.inTheLore(record, key) : (L.isPlayerVisible?.(e) ?? true)); };
    const name = (key) => subjects[key]?.name ?? "";
    return (nights ?? []).map((n) => {
      const from = ms(n.since), to = ms(n.until) || Infinity;
      const inside = (x) => { const v = ms(x); return v > 0 && v >= from && v <= to; };
      const met = [], learned = [], ties = [];
      for (const [key, e] of Object.entries(subjects)) {
        if (!shown(key)) continue;
        const first = (e.met?.meetings ?? []).map((m) => ms(m.at)).filter(Boolean).sort((a, b) => a - b)[0] ?? ms(e.met?.first?.at);
        if (first && inside(first)) met.push(e.name);
        for (const b of L.BANDS ?? ["common", "learned", "secret"]) {
          const h = e.bands?.[b];
          if (!h || !inside(h.lastAt ?? h.at) || (h.privateTo && viewerId && !h.privateTo.includes(viewerId))) continue;
          const line = (h.text ?? []).map((x) => String(x ?? "").trim()).find(Boolean);
          if (line) learned.push({ name: e.name, line: words(line, 150) });
        }
      }
      for (const x of record?.ties ?? []) {
        if (!x.revealed || !inside(x.revealedAt) || !shown(x.a) || !shown(x.b)) continue;
        ties.push(`${name(x.a)} – ${name(x.b)}: ${x.label || bondWord(x.bond || "none")}`);
      }
      return { name: n.name, met: met.slice(0, 8), learned: learned.slice(0, 6), ties: ties.slice(0, 6), cliff: n.cliff ? words(n.cliff, 300) : "", empty: !met.length && !learned.length && !ties.length && !n.cliff };
    }).filter((n) => !n.empty);
  };
  /** The letter: While you were away, then each night missed. */
  L.awayHtml = (nights, { who = "", t = idT } = {}) => {
    if (!nights?.length) return "";
    const row = (head, body) => `<p class="lk-catch-row"><b>${esc(t(head))}</b> <span>${body}</span></p>`;
    const parts = [`<div class="lk-catch-up"><h3>${esc(t("LOREKEEPER.Away.Head"))}</h3>`];
    parts.push(`<p class="lk-catch-sub">${esc(t(nights.length === 1 ? "LOREKEEPER.Away.MissedOne" : "LOREKEEPER.Away.Missed", { who, n: nights.length }))}</p>`);
    for (const n of nights) {
      parts.push(`<h4>${esc(n.name)}</h4>`);
      if (n.met.length) parts.push(row("LOREKEEPER.Away.Met", esc(n.met.join(", "))));
      if (n.learned.length) parts.push(row("LOREKEEPER.Away.Learned", n.learned.map((l) => `<em>${esc(l.name)}: ${esc(l.line)}</em>`).join("<br>")));
      if (n.ties.length) parts.push(row("LOREKEEPER.Away.Ties", esc(n.ties.join("; "))));
      if (n.cliff) parts.push(row("LOREKEEPER.Away.Ended", `<em>${esc(n.cliff)}</em>`));
    }
    parts.push(`<div class="lk-catch-go"><button type="button" data-lk-catch="web">${esc(t("LOREKEEPER.Away.Web"))}</button><button type="button" data-lk-catch="saga">${esc(t("LOREKEEPER.Away.Saga"))}</button></div></div>`);
    return parts.join("");
  };

  // ---- S4C: the quiet nudge ----
  /**
   * The players quiet long enough to mention, longest first: `players` [{ id, name, last }] where last is their latest roll,
   * read, ask or line (or when they came, or when the session began, whichever is later). `snoozed` { id: until }.
   */
  L.quietPlayers = (players, { now = Date.now(), minutes = 60, snoozed = {} } = {}) => (players ?? [])
    .map((p) => ({ ...p, mins: Math.floor((now - ms(p.last)) / 60000) }))
    .filter((p) => ms(p.last) > 0 && p.mins >= Math.max(5, Number(minutes) || 60) && !(ms(snoozed?.[p.id]) > now))
    .sort((a, b) => b.mins - a.mins);
  /** "1 h 05" or "45 min". */
  L.quietLong = (mins) => (mins >= 60 ? `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, "0")}` : `${mins} min`);
  /**
   * Ways in from what the party knows, at most three: faces on this scene the hero met (the most met first), a face tied
   * to them, and a line of the hero's own (a bond or ideal).
   */
  L.quietHooks = (record, { character = "", sceneKeys = [], own = "", t = idT } = {}) => {
    const out = [];
    const subjects = record?.subjects ?? {};
    const by = (m) => !!character && Array.isArray(m.party) && m.party.includes(character);
    const here = (sceneKeys ?? []).filter((k) => subjects[k] && !subjects[k].extra)
      .map((k) => ({ k, n: (subjects[k].met?.meetings ?? []).filter(by).length })).sort((a, b) => b.n - a.n);
    for (const h of here.slice(0, own ? 1 : 2)) out.push(h.n ? t(h.n === 1 ? "LOREKEEPER.Quiet.HereMetOnce" : "LOREKEEPER.Quiet.HereMet", { name: subjects[h.k].name, who: character, n: h.n }) : t("LOREKEEPER.Quiet.Here", { name: subjects[h.k].name }));
    if (own && out.length < 3) out.push(t("LOREKEEPER.Quiet.Own", { who: character, line: words(own, 120) }));
    const tied = (record?.ties ?? []).find((x) => x.revealed && here.some((h) => h.k === x.a || h.k === x.b));
    if (tied && out.length < 3) { const other = here.some((h) => h.k === tied.a) ? tied.b : tied.a; if (subjects[other]) out.push(t("LOREKEEPER.Quiet.Tied", { name: subjects[other].name, to: subjects[here.find((h) => h.k === tied.a || h.k === tied.b).k].name })); }
    return out;
  };
  L.quietHtml = ({ name = "", mins = 0, hooks = [], id = "" } = {}, { t = idT } = {}) => `<div class="lk-whisper lk-quiet-card" data-lk-quiet-user="${esc(id)}">`
    + `<p class="lk-opener"><i class="fa-solid fa-person-rays"></i> ${esc(t("LOREKEEPER.Quiet.Head", { name, long: L.quietLong(mins) }))}</p>`
    + (hooks.length ? `<p class="lk-quiet-lead">${esc(t("LOREKEEPER.Quiet.Lead"))}</p><ul class="lk-quiet-hooks">${hooks.map((h) => `<li>${esc(h)}</li>`).join("")}</ul>` : "")
    + `<div class="lk-truth-picks"><button type="button" data-lk-quiet="ok">${esc(t("LOREKEEPER.Quiet.Thanks"))}</button><button type="button" data-lk-quiet="later">${esc(t("LOREKEEPER.Quiet.Later"))}</button><button type="button" data-lk-quiet="night">${esc(t("LOREKEEPER.Quiet.NotTonight"))}</button></div></div>`;

  // ---- S7A: the moment of the night ----
  /**
   * The night's moments to vote on, at most `max`, each { id, text }: the dice's best (a crit, death defied, a fumble), ties
   * told, faces fallen, faces first met, and the cliffhanger. `awards` from rollsAwards with `lines` its words.
   */
  L.nightMoments = (record, { since = 0, until = Date.now(), awardLines = [], cliff = null, bondWord = (b) => b, t = idT, max = 6 } = {}) => {
    const out = [];
    const inside = (x) => { const v = ms(x); return v > 0 && v >= ms(since) && v <= ms(until); };
    const subjects = record?.subjects ?? {};
    const shown = (key) => { const e = subjects[key]; return !!e && !e.extra && (typeof L.inTheLore === "function" ? L.inTheLore(record, key) : true); };
    for (const a of awardLines ?? []) if (a?.text) out.push({ id: `dice-${a.key}`, text: words(a.text, 140) });
    for (const x of record?.ties ?? []) if (x.revealed && inside(x.revealedAt) && shown(x.a) && shown(x.b)) out.push({ id: `tie-${x.a}-${x.b}`, text: t("LOREKEEPER.NightMoment.Tie", { a: subjects[x.a].name, b: subjects[x.b].name, words: x.label || bondWord(x.bond || "none") }) });
    for (const [key, e] of Object.entries(subjects)) if (shown(key) && e.fate && inside(e.fateAt)) out.push({ id: `fate-${key}`, text: t("LOREKEEPER.NightMoment.Fate", { name: e.name }) });
    const met = Object.entries(subjects).filter(([key, e]) => shown(key) && inside(e.met?.first?.at ?? (e.met?.meetings ?? [])[0]?.at)).slice(0, 2);
    for (const [key, e] of met) out.push({ id: `met-${key}`, text: t("LOREKEEPER.NightMoment.Met", { name: e.name }) });
    if (cliff?.text) out.push({ id: "cliff", text: words(cliff.text, 140) });
    const seen = new Set();
    return out.filter((m) => (seen.has(m.id) ? false : seen.add(m.id))).slice(0, max);
  };
  /** The votes counted: rows in the moments' order with their count, the winner (most votes, first listed on a tie), all in. */
  L.momentTally = (moments, votes, { voters = [] } = {}) => {
    const v = votes && typeof votes === "object" ? votes : {};
    const rows = (moments ?? []).map((m) => ({ ...m, n: Object.values(v).filter((id) => id === m.id).length }));
    const top = rows.reduce((best, r) => (r.n > (best?.n ?? 0) ? r : best), null);
    const cast = Object.keys(v).length;
    return { rows, winner: top, cast, of: voters.length, allIn: voters.length > 0 && voters.every((id) => id in v) };
  };
  L.momentCardHtml = ({ session = "", moments = [], votes = {}, voters = [], closed = false, mine = null } = {}, { t = idT } = {}) => {
    const tally = L.momentTally(moments, votes, { voters });
    const most = Math.max(1, ...tally.rows.map((r) => r.n));
    return `<div class="lk-moment-card${closed ? " closed" : ""}"><h3>${esc(t("LOREKEEPER.MomentVote.Head", { session }))}</h3>`
      + `<ol class="lk-moment-list">${tally.rows.map((r) => `<li class="${closed && tally.winner?.id === r.id ? "won" : ""}${mine === r.id ? " mine" : ""}"><button type="button" data-lk-moment="${esc(r.id)}"${closed ? " disabled" : ""}>${esc(r.text)}</button><span class="lk-moment-bar" style="--n:${(r.n / most).toFixed(2)}"></span><span class="lk-moment-n">${r.n}</span></li>`).join("")}</ol>`
      + `<p class="lk-moment-foot">${esc(closed ? (tally.winner ? t("LOREKEEPER.MomentVote.Won", { text: tally.winner.text }) : t("LOREKEEPER.MomentVote.None")) : t("LOREKEEPER.MomentVote.Count", { n: tally.cast, of: tally.of }))}</p>`
      + (closed ? "" : `<div class="lk-moment-gm"><button type="button" data-lk-moment-close>${esc(t("LOREKEEPER.MomentVote.Close"))}</button></div>`)
      + `</div>`;
  };

  // ---- 1.16.0 (usability C3, the owner's B): Begin tonight ----
  /**
   * 1.19.2: where Previously starts when posted from Begin tonight: the last recap; with none, the start of the last session written
   * (the saga marks' lastSince); with neither, a week back. An ISO date.
   */
  L.previouslySince = ({ last = "", marks = {}, now = Date.now() } = {}) => {
    const at = Date.parse(String(last ?? ""));
    if (last && Number.isFinite(at)) return new Date(at).toISOString();
    const began = Number(marks?.lastSince) || 0;
    return new Date(began > 0 && began < now ? began : now - 7 * 86400000).toISOString();
  };
  /**
   * 1.19.2: what a Begin tonight row's run said, as its state: "nothing" (nothing to post), "skipped" (the GM cancelled), "failed",
   * else "done". A sibling module's row that returns nothing, or anything else, is done, as before.
   */
  L.BEGIN_ROW_STATES = Object.freeze(["done", "nothing", "skipped", "failed"]);
  L.beginRowState = (result) => (typeof result === "string" && L.BEGIN_ROW_STATES.includes(result) ? result : "done");
  /**
   * The rows of Begin tonight, Lorekeeper's first, then each sibling module's under its own group, in the order they came. A row:
   * { id, group, label, hint, ticked, warn, run }. Rows with no `run` are notes (no tick). A sibling row with an id already
   * taken is dropped; a row with no label is dropped.
   */
  L.beginRows = (own = [], added = []) => {
    const seen = new Set(), out = [];
    for (const r of [...own, ...added]) {
      if (!r || !String(r.label ?? "").trim() || !r.id || seen.has(r.id)) continue;
      seen.add(r.id);
      out.push({ id: String(r.id), group: String(r.group ?? "Lorekeeper"), label: String(r.label), hint: String(r.hint ?? ""), warn: !!r.warn, run: typeof r.run === "function" ? r.run : null, ticked: typeof r.run === "function" ? r.ticked !== false : false });
    }
    return out;
  };
  /** The rows by group, for the window: [{ group, rows }]. */
  L.beginGroups = (rows = []) => {
    const groups = [];
    for (const r of rows) { let g = groups.find((x) => x.group === r.group); if (!g) groups.push((g = { group: r.group, rows: [] })); g.rows.push(r); }
    return groups;
  };

  // ---- S2A: the Session tab's Now card ----
  /**
   * Which moment the Session tab leads with: "during" while a session runs (or is gathering), "after" for twelve hours after
   * a saga was written, else "before". `phase` the clock's; `sagaSince` when the last session ended.
   */
  L.sessionMoment = ({ phase = "idle", sagaSince = 0, now = Date.now() } = {}) => {
    if (phase === "running" || phase === "gathering") return "during";
    if (ms(sagaSince) && now - ms(sagaSince) < 12 * 3600000) return "after";
    return "before";
  };

  // ---- While you were away (2026-11-27, the owner's look A, "the ledger") ----
  // Faction clocks set to move with time away, feuds that may flare, and what sibling modules offer (Angel's Emporium's shops),
  // laid out at the top of Begin tonight. The GM lets each change stand, changes it, holds it back (it happens, only the GM knows)
  // or strikes it (it does not happen). Nothing is written and nothing reaches players until Begin tonight is pressed. The pure
  // parts; night-end-world.js keeps the page and writes it.
  /** At most this many whole weeks are counted (a season), two flares in all, and the most a clock moves is its own cap. */
  L.AWAY_MAX_WEEKS = 8;
  L.AWAY_MAX_FLARES = 2;
  /** The GM's four answers to a change. */
  L.AWAY_PICKS = Object.freeze(["stand", "change", "hold", "strike"]);
  /** The lengths "Change it" offers, in days: a few days, a week, two weeks, a month, a season. */
  L.AWAY_SPANS = Object.freeze([3, 7, 14, 28, 91]);
  /**
   * How long the party was away (pure). World time only: `worldFrom` is the world clock at the last End the session (-1 when none
   * was kept), `worldTo` now; `setDays` the GM's own word, which wins. Whole days; a rewound clock is none. Only whole weeks move
   * anything, at most eight: { days, measured, typed, known, weeks, long }.
   */
  L.awayGap = ({ worldFrom = -1, worldTo = 0, perDay = 86400, setDays = null } = {}) => {
    const per = Number(perDay) > 0 ? Number(perDay) : 86400;
    const typed = setDays !== null && setDays !== undefined && setDays !== "" && Number.isFinite(Number(setDays)) && Number(setDays) >= 0 ? Math.floor(Number(setDays)) : null;
    const from = Number(worldFrom), to = Number(worldTo);
    const known = Number.isFinite(from) && from >= 0 && Number.isFinite(to);
    const measured = known ? Math.max(0, Math.floor((to - from) / per)) : 0;
    const days = typed ?? measured;
    const all = Math.floor(days / 7);
    return { days, measured, typed: typed !== null, known, weeks: Math.min(L.AWAY_MAX_WEEKS, all), long: all > L.AWAY_MAX_WEEKS };
  };
  /** One die, the same every time for the same seed and key (pure): reopening the page never rolls again. */
  L.awayDie = (seed, key, sides = 6) => {
    let h = 2166136261;
    for (const ch of `${seed}|${key}`) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
    h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); h ^= h >>> 16;
    return ((h >>> 0) % Math.max(1, Math.round(Number(sides)) || 6)) + 1;
  };
  /**
   * How far one clock moves in a time away (pure), or null when it does not move with time away (or is full). Steady: a step for
   * each whole pace (7, 14 or 28 days) in the weeks counted; by chance: a d6 a week, a step for each that shows its number or more.
   * Never more than its cap (2 unless the GM said 1 to 4) nor past full: { how, pace, cap, rolls, steps, from, to, size, fills }.
   */
  L.awayClockMove = (c, weeks, seed, key) => {
    const how = L.clockMoves?.(c) ?? "never";
    if ((how !== "steady" && how !== "chance") || !(weeks > 0)) return null;
    const size = Number(c.size) || 6;
    const from = Math.max(0, Math.min(size, Number(c.filled) || 0));
    if (from >= size) return null;
    const pace = L.clockPace(c), cap = L.clockAwayMax(c);
    const rolls = how === "chance" ? Array.from({ length: weeks }, (_, w) => L.awayDie(seed, `${key}|w${w + 1}`)) : [];
    const want = how === "steady" ? Math.floor((weeks * 7) / pace) : rolls.filter((r) => r >= pace).length;
    const steps = Math.max(0, Math.min(want, cap, size - from));
    return { how, pace, cap, rolls, steps, from, to: from + steps, size, fills: steps > 0 && from + steps >= size };
  };
  /** A feud's dice for a time away (pure): enemies a d6 a week, rivals a d6 every two weeks; it flares on a 6. Null for allies and the sworn. */
  L.awayFeudRoll = (feud, weeks, seed) => {
    if (feud?.bond !== "enemy" && feud?.bond !== "rival") return null;
    const n = feud.bond === "enemy" ? weeks : Math.floor(weeks / 2);
    const rolls = Array.from({ length: Math.max(0, n) }, (_, w) => L.awayDie(seed, `feud|${feud.id}|w${w + 1}`));
    return { rolls, flares: rolls.includes(6) };
  };
  const lowerFirst = (s) => { const x = String(s ?? "").trim(); return x && !/^[A-Z][a-z]*[A-Z]|^[A-Z]{2}/.test(x) ? x[0].toLowerCase() + x.slice(1) : x; };
  const sentence = (s) => { const x = String(s ?? "").replace(/\s+/g, " ").trim(); return x && !/[.!?]$/.test(x) ? `${x}.` : x; };
  /**
   * What the world hears when a clock moves while the party is away (pure): the GM's own words for it (`heard`), else its goal when
   * players may see the clock, else a plain line that gives nothing away. Masked names are masked later, in the telling.
   */
  L.awayClockSay = (f, c, { fills = false, playersSee = false, t = idT } = {}) => {
    if (String(c?.heard ?? "").trim()) return sentence(c.heard);
    if (c?.shown && playersSee) return t(fills ? "LOREKEEPER.WhileAway.SayFilled" : "LOREKEEPER.WhileAway.SayMoved", { name: f?.name ?? "", goal: lowerFirst(c.goal) });
    return t(fills ? "LOREKEEPER.WhileAway.SayFilledQuiet" : "LOREKEEPER.WhileAway.SayMovedQuiet", { name: f?.name ?? "" });
  };
  /**
   * Lorekeeper's own changes for a time away (pure): each clock that moves with time away and moved (one at most per clock), then
   * the feuds that flared (enemy and rival between two made factions; one flare a feud, two in all). The clocks that stood still go
   * in `still`. `flareLines` { enemy: [...], rival: [...] } are the lines a flare is told in, with {a} the side that struck and {b}
   * the side struck. Nothing about the world changes here.
   */
  L.whileAwayItems = (record, { weeks = 0, seed = "", t = idT, flareLines = {}, playersSee = false } = {}) => {
    const items = [], still = [];
    if (!(weeks > 0)) return { items, still };
    const facs = (record?.factions ?? []).filter((f) => f && f.id && !f.rehearsal);
    for (const f of facs) for (const c of L.factionClockList(f)) {
      const mv = L.awayClockMove(c, weeks, seed, `clock|${f.id}|${c.id}`);
      if (!mv) continue;
      if (!mv.steps) { still.push({ factionId: f.id, clockId: c.id, name: f.name, how: mv.how, rolls: mv.rolls }); continue; }
      const known = L.factionKnown(record, f, null);
      items.push({ id: `clock:${f.id}:${c.id}`, kind: "clock", factionId: f.id, clockId: c.id, name: f.name, colour: f.colour ?? null, goal: c.goal,
        size: mv.size, from: mv.from, to: mv.to, steps: mv.steps, fills: mv.fills, next: mv.fills && c.then?.goal ? c.then.goal : "", how: mv.how, pace: mv.pace,
        rolls: mv.rolls, known, suggestHold: mv.fills && !known, say: L.awayClockSay(f, c, { fills: mv.fills, playersSee, t }) });
    }
    const byId = new Map(facs.map((f) => [f.id, f]));
    let flares = 0;
    for (const fd of record?.feuds ?? []) {
      if (flares >= L.AWAY_MAX_FLARES) break;
      if (!byId.has(fd?.a) || !byId.has(fd?.b) || fd.a === fd.b) continue;
      const roll = L.awayFeudRoll(fd, weeks, seed);
      if (!roll?.flares) continue;
      flares += 1;
      const first = L.awayDie(seed, `feud|${fd.id}|who`, 2) === 1;
      const by = byId.get(first ? fd.a : fd.b), on = byId.get(first ? fd.b : fd.a);
      const pool = (flareLines?.[fd.bond] ?? []).filter((x) => String(x ?? "").trim());
      const line = pool.length ? pool[L.awayDie(seed, `feud|${fd.id}|line`, pool.length) - 1] : t("LOREKEEPER.WhileAway.FlarePlain", { a: "{a}", b: "{b}" });
      const side = (f) => ({ id: f.id, name: f.name, colour: f.colour ?? null });
      items.push({ id: `feud:${fd.id}`, kind: "feud", feudId: fd.id, bond: fd.bond, by: side(by), on: side(on), rolls: roll.rolls, known: L.feudSeen(fd, null),
        say: sentence(String(line).replace(/\{a\}/g, by.name).replace(/\{b\}/g, on.name)) });
    }
    return { items, still };
  };
  /** The GM's answer to a change: their pick, else Hold back where the page suggests it, else Let it stand (pure). */
  L.awayPickOf = (item, picks = {}) => {
    const p = picks?.[item?.id]?.pick;
    return L.AWAY_PICKS.includes(p) ? p : item?.suggestHold ? "hold" : "stand";
  };
  /**
   * A change as the GM left it (pure): its pick, the words players hear (the GM's own when changed), a clock's steps one more or
   * one fewer, a feud's step back on the side struck (only when the GM added it), a shop's price (in sixths) and days.
   */
  L.awayResolve = (item, picks = {}) => {
    const p = picks?.[item?.id] ?? {};
    const pick = L.awayPickOf(item, picks);
    const changed = pick === "change";
    const own = changed ? String(p.say ?? "").replace(/\s+/g, " ").trim().slice(0, 400) : "";
    const out = { ...item, pick, say: own || item.say, changed };
    if (item.kind === "clock") {
      const delta = changed ? Math.max(-1, Math.min(1, Math.round(Number(p.delta) || 0))) : 0;
      out.steps = Math.max(0, Math.min(item.size - item.from, item.steps + delta));
      out.to = item.from + out.steps;
      out.fills = out.steps > 0 && out.to >= item.size;
      out.delta = delta;
    }
    if (item.kind === "feud") out.effect = changed && !!p.effect;
    if (item.kind === "ext") {
      const e = item.edit ?? {};
      out.price = changed && Number.isFinite(Number(p.price)) ? Math.max(-2, Math.min(2, Math.round(Number(p.price)))) : e.price ?? null;
      out.days = changed && Number(p.days) > 0 ? Math.min(60, Math.round(Number(p.days))) : e.days ?? null;
    }
    return out;
  };
  /** Whether the players can be told of a change: its faction known, its feud known; a sibling's changes always (pure). */
  L.awayTellable = (item) => (item?.kind === "ext" ? item.tell !== false : !!item?.known);
  /**
   * The changes applied to the record (pure), all but those struck: a clock moves its steps (the moves marked as made while away,
   * held back ones too), a line goes in each faction's story ("table" only when let stand or changed and the party knows of it), a
   * feud's step back when the GM added it. Shops are their module's to write. Returns { record, applied: [ids] }.
   */
  L.whileAwayApply = (record, items = [], picks = {}, { at = new Date().toISOString(), days = 0, session = null } = {}) => {
    let next = record;
    const applied = [];
    const line = (rec, fid, text, told, held = false) => {
      const i = (rec?.factions ?? []).findIndex((f) => f.id === fid);
      if (i < 0 || !text) return rec;
      const out = structuredClone(rec);
      out.factions[i].awayLines = [...(out.factions[i].awayLines ?? []), { at, text, told, days, ...(held ? { held: true } : {}), ...(session ? { session } : {}) }].slice(-30);
      return out;
    };
    for (const raw of items) {
      if (raw?.kind !== "clock" && raw?.kind !== "feud") continue;
      const it = L.awayResolve(raw, picks);
      if (it.pick === "strike") continue;
      const held = it.pick === "hold";
      const told = !held && L.awayTellable(it) ? "table" : "gm";
      if (it.kind === "clock") {
        if (it.steps > 0) next = L.tickClock(next, it.factionId, it.steps, { at, clockId: it.clockId, away: { days, held } });
        next = line(next, it.factionId, it.say, told, held);
      } else {
        next = line(line(next, it.by.id, it.say, told, held), it.on.id, it.say, told, held);
        if (it.effect) {
          const f = (next.factions ?? []).find((x) => x.id === it.on.id);
          const c = L.factionClockList(f).find((x) => (Number(x.filled) || 0) > 0 && (Number(x.filled) || 0) < (Number(x.size) || 6)) ?? L.factionClockList(f).find((x) => (Number(x.filled) || 0) > 0);
          if (c) next = L.tickClock(next, it.on.id, -1, { at, clockId: c.id, away: { days, held } });
        }
      }
      applied.push(it.id);
    }
    return { record: next, applied };
  };
  /** The number of days in words for a heading: "Nine", "21" (pure). */
  const dayWord = (n) => { const w = L.countWord && n <= 12 ? L.countWord(n) : String(n); return w[0].toUpperCase() + w.slice(1); };
  /**
   * The players' card (pure): only the changes the GM let stand or changed, only those the players can be told of, every masked
   * name masked; held back and struck, never. Null when there is nothing to tell. `opening` is the narrator's line.
   */
  L.whileAwayTelling = (record, items = [], picks = {}, { days = 0, opening = "", t = idT } = {}) => {
    const lines = items.map((x) => L.awayResolve(x, picks)).filter((x) => (x.pick === "stand" || x.pick === "change") && L.awayTellable(x) && String(x.say ?? "").trim())
      .map((x) => (typeof L.maskLabel === "function" ? L.maskLabel(record, x.say) : x.say));
    if (!lines.length) return null;
    return { sub: days > 1 ? t("LOREKEEPER.WhileAway.CardDays", { days: dayWord(days) }) : days === 1 ? t("LOREKEEPER.WhileAway.CardOneDay") : t("LOREKEEPER.WhileAway.CardSub"), title: t("LOREKEEPER.WhileAway.CardTitle"), opening: String(opening ?? ""), lines };
  };
  /** The card drawn (pure, escaped). `tell.lore`, when the Lore keeps it too: one quiet line at its foot saying where. */
  L.whileAwayCardHtml = (tell) => !tell ? "" : `<div class="lk-away-card"><span class="lk-away-sub">${esc(tell.sub)}</span><h4 class="lk-away-title">${esc(tell.title)}</h4>`
    + `${tell.opening ? `<p class="lk-away-open">${esc(tell.opening)}</p>` : ""}${tell.lines.map((l) => `<p>${esc(l)}</p>`).join("")}`
    + `${tell.lore ? `<p class="lk-away-lore">${esc(tell.lore)}</p>` : ""}</div>`;

  // ---- Between the nights (look B's page in the Lore): the players' card kept, newest gap first ----
  /** How many gaps the record keeps (the whole record goes to every screen on each save). */
  L.BETWEEN_KEPT = 24;
  /**
   * One gap as the record keeps it (pure): the session it led into, how many days, and the telling exactly as the players heard
   * it (L.whileAwayTelling's opening and lines: already only what was let stand or changed, of what they know, masked). Null
   * when nothing was told.
   */
  L.betweenNightEntry = (tell, { session = null, days = 0, at = "" } = {}) => {
    const lines = (Array.isArray(tell?.lines) ? tell.lines : []).map((l) => String(l ?? "").trim()).filter(Boolean);
    if (!lines.length) return null;
    const n = Math.round(Number(session));
    return { session: Number.isFinite(n) && n > 0 ? n : null, days: Math.max(0, Math.round(Number(days) || 0)), at: String(at ?? ""), opening: String(tell.opening ?? "").trim(), lines };
  };
  /** The record with a gap kept (pure): a session told again replaces its own, newest first, at most L.BETWEEN_KEPT. */
  L.keepBetweenNight = (record, entry) => {
    if (!entry) return record;
    const out = structuredClone(record ?? {});
    const old = (Array.isArray(out.betweenNights) ? out.betweenNights : []).filter((x) => !(entry.session && x?.session === entry.session));
    out.betweenNights = L.betweenNightsOf({ betweenNights: [entry, ...old] }).slice(0, L.BETWEEN_KEPT);
    return out;
  };
  /** The gaps kept, newest first (pure): by session, then by when told. */
  L.betweenNightsOf = (record) => (Array.isArray(record?.betweenNights) ? record.betweenNights : []).filter((g) => g && Array.isArray(g.lines) && g.lines.length)
    .map((g, i) => ({ g, i })).sort((a, b) => (Number(b.g.session) || 0) - (Number(a.g.session) || 0) || String(b.g.at ?? "").localeCompare(String(a.g.at ?? "")) || a.i - b.i).map((x) => x.g);
  /** A gap's heading (pure): "Between sessions 11 and 12, nine days"; "While you were away, nine days" before the second session. */
  L.betweenNightHead = (gap, { t = idT } = {}) => {
    const s = Number(gap?.session) || 0;
    const head = s > 1 ? t("LOREKEEPER.WhileAway.Between", { a: s - 1, b: s }) : t("LOREKEEPER.WhileAway.Before");
    const d = Number(gap?.days) || 0;
    if (d < 1) return head;
    const days = d === 1 ? t("LOREKEEPER.WhileAway.OneDay") : t("LOREKEEPER.WhileAway.Days", { n: L.countWord && d <= 12 ? L.countWord(d) : d });
    return t("LOREKEEPER.Between.Head", { head, days });
  };
  /**
   * The page "Between the nights" in the Lore (pure, escaped): each gap the players were told of, newest first, headed by the
   * sessions it fell between, the narrator's opening and the lines as told. Masked names masked again from the record, so a
   * line never shows a name the party has not learned. Null when there is no gap to show.
   */
  L.renderBetweenPage = (record, t = idT, { contentsUuid = null } = {}) => {
    const gaps = L.betweenNightsOf(record);
    if (!gaps.length) return null;
    const mask = (s) => (typeof L.maskLabel === "function" ? L.maskLabel(record, s) : String(s ?? ""));
    const parts = [`<div class="lk-page lk-between">${typeof L.loreCrumb === "function" ? L.loreCrumb(contentsUuid, t) : ""}<p class="lk-between-intro">${esc(t("LOREKEEPER.Between.Intro"))}</p>`];
    for (const g of gaps) {
      parts.push(`<section class="lk-between-gap"><h3 class="lk-between-head">${esc(L.betweenNightHead(g, { t }))}</h3>`
        + `${g.opening ? `<p class="lk-between-open">${esc(mask(g.opening))}</p>` : ""}${g.lines.map((l) => `<p>${esc(mask(l))}</p>`).join("")}</section>`);
    }
    parts.push("</div>");
    return parts.join("");
  };
  const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv", "xvi", "xvii", "xviii", "xix", "xx"];
  const hex = (c) => (/^#[0-9a-f]{6}$/i.test(c ?? "") ? c : "#d4b25f");
  /** A change's small picture: its clock with the moved slices striped, two crossed blades for a feud, a shop's sign (pure). */
  const awayIcon = (it, t) => {
    if (it.kind === "clock") {
      const view = { size: it.size, label: t("LOREKEEPER.FactionClock.Count", { filled: it.to, size: it.size }), line: it.goal,
        slices: Array.from({ length: it.size }, (_, i) => (i < it.from ? { i, on: true } : i < it.to ? { i, on: true, away: true } : { i, on: false })) };
      return `<span class="lk-away-icon lk-fb-clock${it.fills ? " done" : ""}" style="--fac:${hex(it.colour)}">${L.clockPieHtml(view, { t })}</span>`;
    }
    if (it.kind === "feud") return `<span class="lk-away-icon" aria-hidden="true"><svg viewBox="0 0 40 40" width="40" height="40"><path class="lk-away-blades" d="M8 32 L30 8 M10 8 L32 32"></path><circle cx="8" cy="33" r="3.2" style="fill:${hex(it.by?.colour)}"></circle><circle cx="32" cy="33" r="3.2" style="fill:${hex(it.on?.colour)}"></circle></svg></span>`;
    return `<span class="lk-away-icon" aria-hidden="true"><svg viewBox="0 0 40 40" width="40" height="40"><circle class="lk-away-sign" cx="20" cy="20" r="17"></circle><path class="lk-away-blades" d="M12 25 h16 M14 25 v-7 h12 v7 M17 18 v-3 h6 v3"></path></svg></span>`;
  };
  /** How a change came about, in a line: its goal and slices and how it moves, the dice it rolled (pure). */
  const awayHow = (it, t) => {
    const rolled = it.rolls?.length ? t("LOREKEEPER.WhileAway.Rolled", { rolls: it.rolls.join(", ") }) : "";
    if (it.kind === "clock") {
      const where = t(it.fills ? "LOREKEEPER.WhileAway.FromToFills" : "LOREKEEPER.WhileAway.FromTo", { goal: it.goal, from: it.from, to: it.to, size: it.size });
      return `${where} ${sentence([L.clockMovesWords({ moves: it.how, pace: it.pace }, t), rolled].filter(Boolean).join(", "))}`;
    }
    if (it.kind === "feud") return `${t("LOREKEEPER.WhileAway.Flared")} ${sentence([t(it.bond === "rival" ? "LOREKEEPER.WhileAway.RivalDice" : "LOREKEEPER.WhileAway.EnemyDice"), rolled].filter(Boolean).join(", "))}`;
    return sentence(it.detail);
  };
  /**
   * The page at the top of Begin tonight (pure, escaped): how long the party was away and "Change it", then each change with Let
   * it stand, Change, Hold back and Strike it, what stood still, what is already so. `view` is the world's L.whileAwayView.
   */
  L.whileAwayHtml = (view, { t = idT } = {}) => {
    if (!view) return "";
    if (view.done) return `<section class="lk-away done"><p class="lk-away-fact">${esc(t("LOREKEEPER.WhileAway.DoneTonight", { n: view.count ?? 0 }))}</p></section>`;
    if (!view.mine) return `<section class="lk-away"><p class="lk-away-fact">${esc(t("LOREKEEPER.WhileAway.OtherGM"))}</p></section>`;
    const g = view.gap ?? {};
    const change = `<button type="button" class="lk-link-button" data-lk-away="howLong">${esc(t("LOREKEEPER.WhileAway.ChangeIt"))}</button>`;
    const title = !g.known && !g.typed ? t("LOREKEEPER.WhileAway.NoClockKept") : g.days === 0 ? t("LOREKEEPER.WhileAway.NoTime") : t(g.days === 1 ? "LOREKEEPER.WhileAway.OneDayAway" : "LOREKEEPER.WhileAway.DaysAway", { days: dayWord(g.days) });
    const how = !g.known && !g.typed ? t("LOREKEEPER.WhileAway.NoClockKeptHow") : g.days === 0 ? t("LOREKEEPER.WhileAway.NothingMoved") : g.days < 7 ? t("LOREKEEPER.WhileAway.UnderAWeek")
      : g.typed ? t("LOREKEEPER.WhileAway.AsYouSaid") : view.session > 1 ? t("LOREKEEPER.WhileAway.ByTheClock", { n: view.session - 1 }) : t("LOREKEEPER.WhileAway.ByTheClockFirst");
    const box = `<div class="lk-away-box"><span class="lk-away-days" aria-hidden="true">${g.days > 99 ? "99+" : esc(g.days ?? 0)}</span><div><b class="lk-away-length">${esc(title)}</b>`
      + `<div class="lk-away-how">${esc(how)} ${change}</div>${g.long ? `<div class="lk-away-how">${esc(t("LOREKEEPER.WhileAway.Long", { weeks: L.AWAY_MAX_WEEKS }))}</div>` : ""}</div></div>`;
    const items = (view.items ?? []).map((x) => L.awayResolve(x, view.picks));
    if (!(g.weeks > 0)) return `<section class="lk-away">${box}</section>`;
    const head = `<h3 class="lk-begin-group lk-away-head"><span>${esc(items.length > 1 ? t("LOREKEEPER.WhileAway.Head", { n: items.length }) : items.length ? t("LOREKEEPER.WhileAway.HeadOne") : t("LOREKEEPER.WhileAway.HeadNone"))}</span>`
      + (items.length ? `<button type="button" class="lk-link-button" data-lk-away="all">${esc(t("LOREKEEPER.WhileAway.LetAllStand"))}</button>` : "") + `</h3>`;
    const btn = (it, pick, key) => `<button type="button" class="lk-away-btn${it.pick === pick ? " act" : ""}" data-lk-away="${pick === "change" ? "change" : "pick"}" data-pick="${pick}" data-id="${esc(it.id)}" aria-pressed="${it.pick === pick}">`
      + `${it.pick === pick ? '<i class="fa-solid fa-check" aria-hidden="true"></i> ' : ""}${esc(t(key))}</button>`;
    const row = (it, i) => {
      const name = it.kind === "clock" ? it.name : it.kind === "feud" ? t("LOREKEEPER.WhileAway.FeudName", { a: it.by.name, b: it.on.name }) : it.label;
      const group = it.kind === "ext" && it.group ? ` <small>· ${esc(it.group)}</small>` : "";
      const lines = [`<div class="lk-away-ex">${esc(awayHow(it, t))}</div>`];
      if (it.pick === "change") {
        const extra = [it.kind === "clock" && it.delta ? t(it.delta > 0 ? "LOREKEEPER.WhileAway.OneMore" : "LOREKEEPER.WhileAway.OneFewer") : "",
          it.kind === "feud" && it.effect ? t("LOREKEEPER.WhileAway.AndBack", { name: it.on.name }) : "",
          it.kind === "ext" && it.price !== null && it.price !== undefined ? t("LOREKEEPER.WhileAway.PriceNow", { price: t({ "-2": "LOREKEEPER.WhileAway.PriceDownThird", "-1": "LOREKEEPER.WhileAway.PriceDownSixth", 0: "LOREKEEPER.WhileAway.PriceSame", 1: "LOREKEEPER.WhileAway.PriceUpSixth", 2: "LOREKEEPER.WhileAway.PriceUpThird" }[it.price] ?? "LOREKEEPER.WhileAway.PriceSame") }) : "",
          it.kind === "ext" && it.days ? t("LOREKEEPER.WhileAway.ForDays", { n: it.days }) : ""].filter(Boolean).join(" ");
        lines.push(`<div class="lk-away-hear">${esc(t("LOREKEEPER.WhileAway.PlayersHear"))} <span class="lk-away-words">${esc(it.say)}</span>${extra ? ` <em>${esc(extra)}</em>` : ""}</div>`);
      }
      const unmet = it.kind === "clock" && !it.known ? t("LOREKEEPER.WhileAway.NotMet", { name: it.name }) : "";
      if (it.pick === "hold") lines.push(`<div class="lk-away-why">${esc([t("LOREKEEPER.WhileAway.HeldWhy"), unmet, it.fills && it.next ? t("LOREKEEPER.WhileAway.NextStarts", { goal: it.next }) : ""].filter(Boolean).join(" "))}</div>`);
      else if (it.pick === "strike") lines.push(`<div class="lk-away-why">${esc(t("LOREKEEPER.WhileAway.StruckWhy"))}</div>`);
      else {
        if (it.suggestHold) lines.push(`<div class="lk-away-why">${esc(t("LOREKEEPER.WhileAway.Suggest", { name: it.name }))}</div>`);
        else if (!L.awayTellable(it)) lines.push(`<div class="lk-away-quiet">${esc(t(it.kind === "feud" ? "LOREKEEPER.WhileAway.FeudUntold" : "LOREKEEPER.WhileAway.Untold", { name: it.kind === "feud" ? name : it.name }))}</div>`);
        if (it.fills && it.next && !it.suggestHold) lines.push(`<div class="lk-away-quiet">${esc(t("LOREKEEPER.WhileAway.NextStarts", { goal: it.next }))}</div>`);
      }
      const acts = `<div class="lk-away-acts">${btn(it, "stand", "LOREKEEPER.WhileAway.Stand")}${btn(it, "change", "LOREKEEPER.WhileAway.Change")}${btn(it, "hold", "LOREKEEPER.WhileAway.Hold")}`
        + `<button type="button" class="lk-link-button lk-away-strike" data-lk-away="pick" data-pick="${it.pick === "strike" ? "stand" : "strike"}" data-id="${esc(it.id)}">${esc(t(it.pick === "strike" ? "LOREKEEPER.WhileAway.PutBack" : "LOREKEEPER.WhileAway.Strike"))}</button></div>`;
      return `<li class="lk-away-item pick-${it.pick}" data-id="${esc(it.id)}"><span class="lk-away-num">${ROMAN[i] ?? i + 1}</span>${awayIcon(it, t)}`
        + `<div class="lk-away-body"><div class="lk-away-name">${esc(name)}${group}</div>${lines.join("")}${acts}</div></li>`;
    };
    const still = (view.still ?? []).map((x) => (x.rolls?.length ? t("LOREKEEPER.WhileAway.StillRolled", { name: x.name, rolls: x.rolls.join(", ") }) : x.name)).join(", ");
    return `<section class="lk-away">${box}${head}${items.length ? `<ol class="lk-away-items">${items.map(row).join("")}</ol>` : ""}`
      + (still ? `<p class="lk-away-fact">${esc(t("LOREKEEPER.WhileAway.Still", { list: still }))}</p>` : "")
      + (view.notes ?? []).map((n) => `<p class="lk-away-fact">${esc(t("LOREKEEPER.WhileAway.AlreadySo", { text: n }))}</p>`).join("") + `</section>`;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/night-end.js");
