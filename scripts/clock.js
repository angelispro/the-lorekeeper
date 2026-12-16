globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The session clock (0.84.0, the GM: "after three hours it should ask for
// me to end the session or automatically end it after 3hrs 30 min", look C):
// a session starts when enough of the party's players have been on together
// for a while, asks the GM at three hours, and ends itself (writing the saga)
// half an hour later, or when the table empties. Pure: a state and a moment in,
// the next state and what to do out. clock-world.js ticks it on the active GM.
(() => {
  const L = globalThis.Lorekeeper;
  const MIN = 60000;

  /** The clock's numbers, as the settings give them: players needed, minutes to start, hours before asking, minutes after asking, minutes of an empty table. */
  L.CLOCK_DEFAULTS = Object.freeze({ need: 4, startMin: 10, askHours: 3, graceMin: 30, emptyMin: 20, coolMin: 30, breakMin: 0, warnMin: 10, lengthMin: 0, stopThin: true, stopAt: 1 });
  const num = (v, d, min = 0) => { const n = Number(v); return Number.isFinite(n) && n >= min ? n : d; };
  /** The settings' values made sound: a number where one is missing or wrong. */
  L.clockConfig = (raw = {}) => {
    const d = L.CLOCK_DEFAULTS;
    const graceMin = num(raw.graceMin, d.graceMin), lengthMin = num(raw.lengthMin, d.lengthMin);
    // A session length (0.135.0): the ask comes the minutes after asking before it; 0 keeps the hours before asking.
    const askHours = lengthMin > 0 ? Math.max(0, lengthMin - graceMin) / 60 : num(raw.askHours, d.askHours);
    // 1.16.0 (usability C1): players needed 0 (the new default) is the party less one, so one player away still makes a night.
    const party = Math.round(Number(raw.party) || 0);
    const need = Number(raw.need) > 0 ? Math.round(Number(raw.need)) : party > 0 ? Math.max(1, party - 1) : Number(raw.need) === 0 ? 3 : Math.max(1, Math.round(num(raw.need, d.need, 1)));
    // 1.39.0 (the GM: "when it's the DM it's stopped", a slider and a switch): the session ends by itself when this many players
    // or fewer are left, never at or above the number that starts one; off, people leaving never end it (the time still does).
    const stopThin = raw.stopThin === undefined || raw.stopThin === null ? d.stopThin : raw.stopThin !== false;
    const stopAt = Math.min(Math.max(0, Math.round(num(raw.stopAt, d.stopAt))), need - 1);
    return { need, startMin: num(raw.startMin, d.startMin), askHours, graceMin, emptyMin: num(raw.emptyMin, d.emptyMin), coolMin: num(raw.coolMin, d.coolMin),
      breakMin: num(raw.breakMin, d.breakMin), warnMin: num(raw.warnMin, d.warnMin), lengthMin, stopThin, stopAt };
  };
  /** No session running, nothing gathering. */
  /**
   * When the last saga was written, for the half hour no session starts after an end: the marks' moment only once a saga moved
   * them (count above 0). A fresh world's first mark is no end (0.84.2, found live: the clock would not start for half an hour
   * after the GM's first login).
   */
  L.clockLastSagaEnd = (marks) => ((Number(marks?.count) || 0) > 0 ? Number(marks?.since) || null : null);
  L.clockIdle = (extra = {}) => ({ phase: "idle", reachedAt: null, start: null, askAt: null, endAt: null, asked: false, droppedAt: null, players: [], lastEnd: null, ...extra });
  const fresh = (state) => ({ ...L.clockIdle(), ...(state && typeof state === "object" ? state : {}) });

  /**
   * One tick: the state, the moment and the party players connected now (ids) in; the next state and what to do out
   * ({ state, ask, end: { at } | null, started }).
   * - idle: N or more on: gathering, from the moment the count first reached N.
   * - gathering: fewer than N: idle again; N for S minutes: running, its start the moment the count reached N (never
   *   within the cooling minutes of the last end: then from the end of those).
   * - running: asks at A hours (`asked` stays until answered: a GM logging in later still sees it); ends by itself at
   *   A hours + G minutes; ends earlier when nobody stays for E minutes, the end the moment the count dropped. Fewer
   *   than N but someone on for E minutes asks the GM instead (1.36.1, `shortAsk`): a night that went on short is the GM's
   *   to end. A fight on (`fighting`, 1.36.1) holds both counts; they start again when it ends.
   *   A GM away at either moment: the next tick (their login) does it, the end at the moment it was due.
   * - off (Not a session): until the table empties, then idle.
   */
  L.clockStep = (state, { now = Date.now(), connected = [], cfg = {}, manualEnd = null, fighting = false } = {}) => {
    const c = L.clockConfig(cfg);
    const s = fresh(state);
    const ids = [...new Set(connected ?? [])];
    const enough = ids.length >= c.need;
    const lastEnd = Math.max(Number(s.lastEnd) || 0, Number(manualEnd) || 0) || null;
    const out = { state: s, ask: false, end: null, started: false };
    if (s.phase === "off") {
      // Not a session lasts the night, never the week (0.166.0): it lifts when the table empties, or eight hours on. One kept
      // before then has no hour on it and lifts at once, so a world stuck on it starts again. An emptied table is a real break (1.14.1).
      const stale = !Number(s.offAt) || now - Number(s.offAt) >= L.CLOCK_OFF_HOURS * 60 * MIN;
      if (!ids.length || stale) out.state = L.clockIdle({ lastEnd, ...(!ids.length && lastEnd ? { gapAfter: lastEnd } : {}) });
      if (stale && ids.length) return L.clockStep(out.state, { now, connected: ids, cfg: c, manualEnd });
      return out;
    }
    if (s.phase === "idle" || s.phase === "gathering") {
      // 1.14.1 (audit A6c): after an end a new session waits for a real break: the table short of the number for the minutes of
      // an empty table, or eight hours on. Tabs left open after an end started a new session (and Last time at the board) half
      // an hour later. `gapAfter` is the end a break was seen after; `shortAt` when the table fell short while waiting for one.
      if (lastEnd && s.gapAfter !== lastEnd && now - lastEnd < L.CLOCK_OFF_HOURS * 60 * MIN) {
        if (enough) { out.state = L.clockIdle({ lastEnd }); return out; }
        const shortAt = Number(s.shortAt) || now;
        out.state = now - shortAt >= c.emptyMin * MIN ? L.clockIdle({ lastEnd, gapAfter: lastEnd }) : L.clockIdle({ lastEnd, shortAt });
        return out;
      }
      const gap = s.gapAfter && s.gapAfter === lastEnd ? { gapAfter: lastEnd } : {};
      if (!enough) { out.state = L.clockIdle({ lastEnd, ...gap }); return out; }
      const reachedAt = s.phase === "gathering" && s.reachedAt ? s.reachedAt : now;
      const start = Math.max(reachedAt, lastEnd ? lastEnd + c.coolMin * MIN : 0);
      if (now - reachedAt >= c.startMin * MIN && now >= start) {
        const askAt = start + c.askHours * 60 * MIN;
        // A session begun greets the GM with Previously (0.96.0): `greet` until answered.
        out.state = { ...L.clockIdle({ lastEnd }), phase: "running", start, askAt, endAt: askAt + c.graceMin * MIN, players: ids, greet: true };
        // Started late (a GM away at the time): the running session caught up at once.
        return { ...L.clockStep(out.state, { now, connected: ids, cfg: c, manualEnd }), started: true };
      }
      out.state = { ...L.clockIdle({ lastEnd, ...gap }), phase: "gathering", reachedAt };
      return out;
    }
    // Running. Paused (0.135.0): nothing asks or ends, and the table may come and go; the time does not count.
    if (s.pausedAt) { out.state = { ...s, players: [...new Set([...(s.players ?? []), ...ids])], here: ids.length, droppedAt: null, emptyAt: null, shortAsked: false }; return out; }
    const players = [...new Set([...(s.players ?? []), ...ids])];
    // 1.16.0 (C1): Keep going with a short table holds while anyone is on; a full table again clears it.
    const shortOk = !!s.shortOk && !enough && ids.length > 0;
    // 1.36.1 (a night's rehearsal: Begin tonight with 1 of 3, then the session ended itself in round 2 of a fight): a fight on
    // holds the short and empty counts, and they start again from its end. An empty table counts from the drop, as before, or
    // from the moment it emptied when a short table had already asked (it went on short, so its end is when the last one left).
    const held = !!fighting;
    const droppedAt = enough || shortOk || held ? null : s.droppedAt ?? now;
    // 1.39.0: thin is the stop number or fewer (switch on); nobody on is always thin then. Keep going without them (shortOk) keeps a
    // thin table with someone on going. Thin counts from the drop below the number, as the empty table did, or from the moment it
    // went thin when a short table had already asked.
    const thin = c.stopThin && (ids.length === 0 || (ids.length <= c.stopAt && !shortOk));
    const emptyAt = !thin || held ? null : s.emptyAt ?? (s.shortAsked ? now : droppedAt ?? now);
    // 1.14.1 (audit A6a): End now pressed, the clock holds its own end while the End the session window is open; writing the
    // saga there ends it. Closed unfinished, the session runs on (the notice stays) and the clock ends it by itself after the hold.
    const holding = !!s.endingAt && now - Number(s.endingAt) < L.CLOCK_END_HOLD_MIN * MIN;
    const emptyEnd = !holding && emptyAt !== null && now - emptyAt >= c.emptyMin * MIN ? emptyAt : null;
    const dueEnd = !holding && now >= s.endAt ? s.endAt : null;
    const at = [emptyEnd, dueEnd].filter((x) => x !== null).sort((a, b) => a - b)[0] ?? null;
    if (at !== null) {
      // An end for an empty table is itself the real break a new session waits for (1.14.1).
      out.state = L.clockIdle({ lastEnd: at, ...(at === emptyEnd ? { gapAfter: at } : {}) });
      out.end = { at, start: s.start, why: at === emptyEnd ? (ids.length ? "thin" : "empty") : "time" };
      return out;
    }
    const ask = !s.asked && now >= s.askAt;
    // A break nudge once, so long into the playing time (0.135.0); a warning once, so long before it ends by itself.
    const played = now - s.start - (Number(s.pausedTotal) || 0);
    const breakNow = c.breakMin > 0 && !s.breakAsked && played >= c.breakMin * MIN;
    const warn = !holding && c.warnMin > 0 && !s.warned && now >= s.endAt - c.warnMin * MIN;
    // 1.14.1 (audit A6b): the same warning before an empty table ends it, once for each time the table empties.
    const shortEndAt = emptyAt !== null ? emptyAt + c.emptyMin * MIN : null;
    const shortWarn = !holding && c.warnMin > 0 && shortEndAt !== null && !s.shortWarned && now >= shortEndAt - c.warnMin * MIN;
    // 1.36.1: someone on but short for the empty-table minutes: the GM is asked (once each time it falls short), nothing ends.
    const shortAskAt = droppedAt !== null && ids.length && !thin ? droppedAt + c.emptyMin * MIN : null;
    const shortAsk = shortAskAt !== null && !s.shortAsked && now >= shortAskAt;
    const { shortWarned, shortAsked, ...rest } = s;
    out.state = { ...rest, players, droppedAt, emptyAt, shortOk, here: ids.length, asked: s.asked || ask, breakAsked: s.breakAsked || breakNow, breakNudge: !!s.breakNudge || breakNow, warned: s.warned || warn,
      ...(shortEndAt !== null && (shortWarned || shortWarn) ? { shortWarned: true } : {}),
      ...(droppedAt !== null && (shortAsked || shortAsk) ? { shortAsked: true } : {}) };
    out.shortAsk = shortAsk;
    out.ask = ask;
    out.breakNow = breakNow;
    out.warn = warn;
    out.shortWarn = shortWarn;
    if (shortWarn) out.shortEndAt = shortEndAt;
    return out;
  };

  /** The GM's answers to the notice: Keep going (ask again in G minutes, the end G after that), Not a session (nothing written, stopped until the table next starts fresh), End now (stopped; the window writes it). */
  // 1.44.0 (the owner's pick A): `min` says how long before it asks again (+30 min, +1 hour on the pill); the grace by default.
  L.clockKeepGoing = (state, { now = Date.now(), cfg = {}, min = null } = {}) => {
    const c = L.clockConfig(cfg);
    const s = fresh(state);
    if (s.phase !== "running") return s;
    const askAt = now + (Number(min) > 0 ? Number(min) : c.graceMin) * MIN;
    return { ...s, asked: false, askAt, endAt: askAt + c.graceMin * MIN, endingAt: null };
  };
  /**
   * 1.16.0 (usability C1): Start now. From idle, gathering or off, a session begins at once, as the clock would begin it (Previously
   * offered), with whoever is on. A session already running is left alone.
   */
  L.clockStartNow = (state, { now = Date.now(), connected = [], cfg = {} } = {}) => {
    const c = L.clockConfig(cfg), s = fresh(state);
    if (s.phase === "running") return { state: s, started: false };
    const askAt = now + c.askHours * 60 * MIN;
    // 1.36.1: begun by hand with a short table, short is the GM's choice (Keep going without them), so it never asks; nobody on still ends it.
    const here = new Set(connected).size;
    return { state: { ...L.clockIdle({ lastEnd: s.lastEnd ?? null }), phase: "running", start: now, askAt, endAt: askAt + c.graceMin * MIN, players: [...new Set(connected)], here, greet: true, byHand: true,
      ...(here > 0 && here < c.need ? { shortOk: true } : {}) }, started: true };
  };
  /** 1.16.0 (C1): Keep going without them. A short table no longer ends the session while anyone is on. */
  L.clockKeepShort = (state) => { const s = fresh(state); return s.phase === "running" ? { ...s, droppedAt: null, shortOk: true, shortWarned: false, shortAsked: false } : s; };
  /**
   * 1.36.1: when a short table changes something, for the pill, the menu and the card. `endAt` the moment an empty table ends
   * the session by itself; `askAt` the moment a short table with someone on asks the GM (`asked` once it has). Null: nothing pending.
   */
  L.clockShortNow = (state, { cfg = {} } = {}) => {
    const s = fresh(state), c = L.clockConfig(cfg);
    if (s.phase !== "running") return null;
    const has = (x) => x !== null && x !== undefined && Number.isFinite(Number(x));
    if (has(s.emptyAt)) return { here: Number(s.here) || 0, need: c.need, endAt: Number(s.emptyAt) + c.emptyMin * MIN };
    if (has(s.droppedAt) && (Number(s.here) || 0) > 0) return { here: Number(s.here) || 0, need: c.need, askAt: Number(s.droppedAt) + c.emptyMin * MIN, asked: !!s.shortAsked };
    // A state from before 1.36.1: a drop with nobody counted is the empty table's.
    if (has(s.droppedAt)) return { here: 0, need: c.need, endAt: Number(s.droppedAt) + c.emptyMin * MIN };
    return null;
  };
  /**
   * 1.16.0 (C1B): the pill's menu, top to bottom: a line on who is here, then what can be done now, players needed, the Session tab.
   * Items: { label } a note, { label, answer } a button (clockAnswer, or "tab"), { label, need } the number with - and +.
   */
  L.clockMenuModel = (state, { cfg = {}, now = Date.now(), on = 0, t = (k) => k, time = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) } = {}) => {
    const c = L.clockConfig(cfg), s = fresh(state), out = [];
    out.push({ label: t("LOREKEEPER.ClockSteer.Here", { on: s.phase === "running" ? Number(s.here ?? on) || on : on, need: c.need }) });
    if (s.phase === "running") {
      const short = L.clockShortNow(s, { cfg: c });
      if (short?.endAt) { out.push({ label: t("LOREKEEPER.ClockSteer.EndsAt", { end: time(short.endAt) }) }); out.push({ label: t("LOREKEEPER.ClockSteer.KeepWithout"), answer: "keepShort" }); }
      else if (short?.askAt) { out.push({ label: t(short.asked ? "LOREKEEPER.ClockSteer.AskedShort" : "LOREKEEPER.ClockSteer.AsksAt", { end: time(short.askAt) }) }); out.push({ label: t("LOREKEEPER.ClockSteer.KeepWithout"), answer: "keepShort" }); }
      out.push(s.pausedAt ? { label: t("LOREKEEPER.ClockPill.Resume"), answer: "resume" } : { label: t("LOREKEEPER.ClockPill.Pause"), answer: "pause" });
      out.push({ label: t("LOREKEEPER.ClockSteer.EndNow"), answer: "end" });
    } else out.push({ label: t("LOREKEEPER.ClockSteer.StartNow"), answer: "start" });
    out.push({ label: t("LOREKEEPER.ClockSteer.Needed"), need: c.need });
    out.push({ label: t("LOREKEEPER.ClockPill.Open"), answer: "tab" });
    return out;
  };
  L.CLOCK_OFF_HOURS = 8;
  /** How long End now holds the clock's own end while the End the session window is open (1.14.1). */
  L.CLOCK_END_HOLD_MIN = 60;
  /**
   * End now from the notice (1.14.1, audit A6a): the clock runs on, holding its own end, until the End the session window
   * writes the saga (which ends it). It used to stop here, so closing the window unfinished lost the night to the next saga.
   */
  L.clockEnding = (state, { now = Date.now() } = {}) => { const s = fresh(state); return s.phase === "running" ? { ...s, endingAt: now } : s; };
  /**
   * 1.19.2: when a session with End now pressed (and no saga written yet) ends by itself: once the hold is over, at its own end or a
   * short table's, whichever comes first. Null when End now was not pressed, the hold is over, or the clock is paused.
   */
  L.clockClosingAt = (state, { now = Date.now(), cfg = {} } = {}) => {
    const s = fresh(state), c = L.clockConfig(cfg);
    if (s.phase !== "running" || !s.endingAt || s.pausedAt) return null;
    const holdEnd = Number(s.endingAt) + L.CLOCK_END_HOLD_MIN * MIN;
    if (now >= holdEnd) return null;
    const shortEnd = L.clockShortNow(s, { cfg: c })?.endAt ?? null;
    const due = shortEnd !== null ? Math.min(Number(s.endAt), shortEnd) : Number(s.endAt);
    return Math.max(holdEnd, Number.isFinite(due) ? due : holdEnd);
  };
  L.clockNotSession = (state, { now = Date.now() } = {}) => ({ ...L.clockIdle({ lastEnd: fresh(state).lastEnd }), phase: "off", offAt: now });
  L.clockEndNow = (state, { now = Date.now() } = {}) => L.clockIdle({ lastEnd: now });
  /** A manual End the session while the clock runs: the clock ends too (no second saga), and cools from now. */
  L.clockManualEnd = (state, { now = Date.now() } = {}) => L.clockIdle({ lastEnd: now });

  /** Paused (0.135.0): nothing asks or ends until it goes on; the time paused does not count. */
  L.clockPauseNow = (state, { now = Date.now() } = {}) => { const s = fresh(state); return s.phase === "running" && !s.pausedAt ? { ...s, pausedAt: now, breakNudge: false } : s; };
  /** Going on again: the ask and the end move on by the time paused. */
  L.clockResume = (state, { now = Date.now() } = {}) => {
    const s = fresh(state);
    if (s.phase !== "running" || !s.pausedAt) return s;
    const d = Math.max(0, now - s.pausedAt);
    return { ...s, pausedAt: null, pausedTotal: (Number(s.pausedTotal) || 0) + d, askAt: s.askAt + d, endAt: s.endAt + d };
  };
  /** The break nudge answered (a break is a pause; Not now just closes it). */
  L.clockBreakAnswered = (state) => ({ ...fresh(state), breakNudge: false });
  /** Minutes played, paused time left out. */
  L.clockPlayedMin = (state, now = Date.now()) => {
    const s = fresh(state);
    if (s.phase !== "running" || !s.start) return 0;
    return Math.max(0, Math.floor(((s.pausedAt || now) - s.start - (Number(s.pausedTotal) || 0)) / MIN));
  };
  /**
   * The pill above chat (0.135.0): "Session 7 · 2h 14m · asks at 10:30 pm", its state for its colour (running,
   * paused, ending in the last warning minutes, gathering), or null with nothing to show. `isGM`: a gathering table shows to GMs only.
   */
  L.clockPill = (state, { now = Date.now(), cfg = {}, n = 1, isGM = false, t = (k) => k, time = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), on = 0 } = {}) => {
    const c = L.clockConfig(cfg), s = fresh(state);
    if (s.phase === "running" && s.start) {
      const long = L.clockRunning(s, now) || "0m";
      if (s.pausedAt) return { state: "paused", text: t("LOREKEEPER.ClockPill.Paused", { n, long }) };
      // 1.19.2 (found live): End now pressed and its window closed unfinished, the session runs on and ends by itself; the pill says when.
      const closing = L.clockClosingAt(s, { now, cfg: c });
      if (closing !== null) return { state: "ending", ...(isGM ? { action: "finish" } : {}), text: t(isGM ? "LOREKEEPER.ClockPill.Closing" : "LOREKEEPER.ClockPill.Ending", { n, long, end: time(closing) }) };
      // 1.14.1 (audit A6b): a short table's end counts too, when it comes first.
      const short = L.clockShortNow(s, { cfg: c });
      const shortEnd = short?.endAt ?? null;
      const endsAt = shortEnd !== null ? Math.min(s.endAt, shortEnd) : s.endAt;
      const ending = c.warnMin > 0 && now >= endsAt - c.warnMin * MIN;
      // 1.16.0 (C1): a short table says who is here and when it ends, with Keep going on the pill (GM). 1.36.1: with someone
      // on it asks rather than ends, and says when.
      // 1.39.0: a thin table (some left, the stop number or fewer) ends too, and says how many are here.
      if (shortEnd !== null && !ending) return { state: "short", ...(isGM ? { action: "keepShort" } : {}), text: short.here > 0 ? t("LOREKEEPER.ClockSteer.Thin", { here: short.here, need: c.need, end: time(shortEnd) }) : t("LOREKEEPER.ClockSteer.Empty", { end: time(shortEnd) }) };
      if (short?.askAt && !ending) return { state: "short", ...(isGM ? { action: "keepShort" } : {}), text: t(short.asked ? "LOREKEEPER.ClockSteer.ShortAsked" : "LOREKEEPER.ClockSteer.Short", { here: short.here, need: c.need, end: time(short.askAt) }) };
      return { state: ending ? "ending" : "running", ...(ending && shortEnd !== null && isGM ? { action: "keepShort" } : {}), text: t(ending ? "LOREKEEPER.ClockPill.Ending" : s.asked ? "LOREKEEPER.ClockPill.Asked" : "LOREKEEPER.ClockPill.Running", { n, long, ask: time(s.askAt), end: time(endsAt) }) };
    }
    if (isGM && s.phase === "gathering" && s.reachedAt) return { state: "gathering", action: "start", text: t("LOREKEEPER.ClockPill.Gathering", { n, on, need: c.need, at: time(s.reachedAt + c.startMin * MIN) }) };
    // 1.16.0 (C1): a table forming but short of the number (or held off): the GM can start it anyway.
    if (isGM && on > 0 && (s.phase === "idle" || s.phase === "off")) return { state: "waiting", action: "start", text: t("LOREKEEPER.ClockSteer.Waiting", { n, on, need: c.need }) };
    return null;
  };

  /**
   * The pill's ink glass : the share of the session's playing time gone (paused time left out,
   * against the time until it ends by itself), and the step the pill shows (minutes played). Null when no session runs.
   */
  L.clockGlass = (state, { now = Date.now() } = {}) => {
    const s = fresh(state);
    if (s.phase !== "running" || !s.start) return null;
    const off = Number(s.pausedTotal) || 0;
    const played = Math.max(0, (s.pausedAt || now) - s.start - off), span = (Number(s.endAt) || 0) - s.start - off;
    const share = span > 0 ? Math.min(1, played / span) : 1;
    return { share: Math.round(share * 1000) / 1000, step: L.clockPlayedMin(s, now) };
  };
  /** One drop falls when the shown step changes; never on the first look, nor while it stands still. */
  L.clockGlassDrop = (was, step) => was !== null && was !== undefined && step !== null && step !== undefined && step !== was;

  /** How long the session has run, "2h 41m" (or "41m"), paused time left out (0.135.0); "" when none runs. */
  L.clockRunning = (state, now = Date.now()) => {
    const s = fresh(state);
    if (s.phase !== "running" || !s.start) return "";
    const m = L.clockPlayedMin(s, now);
    return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
  };
  /**
   * A running session waiting on its players (0.96.0): fewer than needed are on, and it
   * ends by itself in `endsIn` minutes unless they come back; null while the table is full or no session runs.
   */
  L.clockPause = (state, { now = Date.now(), cfg = {} } = {}) => {
    const short = L.clockShortNow(state, { cfg });
    if (!short) return null;
    // 1.36.1: someone on but short never ends by itself; it says only who is here.
    if (!short.endAt) return { here: short.here, need: short.need, endsIn: null };
    return { here: short.here, need: short.need, endsIn: Math.max(0, Math.ceil((short.endAt - now) / MIN)) };
  };
  /** 1.36.1: the GM's notice for a short table that has asked, until answered or full again. */
  L.clockAskingShort = (state) => { const s = fresh(state); return s.phase === "running" && !!s.shortAsked && s.droppedAt !== null && s.droppedAt !== undefined && (Number(s.here) || 0) > 0 && !s.pausedAt; };
  /** Whether the GM is offered Previously: a session begun and not yet answered (0.96.0). */
  L.clockGreeting = (state) => { const s = fresh(state); return s.phase === "running" && !!s.greet; };
  /** The greeting answered (posted or not now). */
  L.clockGreeted = (state) => ({ ...fresh(state), greet: false });
  /** Whether the GM's notice shows: a running session asked and not yet answered. */
  L.clockAsking = (state) => { const s = fresh(state); return s.phase === "running" && !!s.asked; };

  /**
   * Tonight on the card's Session tab (0.129.0):
   * what the clock is doing, in one heading and one line. `on` is how many of the party's players are on now; `n` the number
   * the session running (or next) has; `time` writes a moment as the table reads it.
   */
  L.sessionTonight = (state, { now = Date.now(), cfg = {}, clockOn = true, on = 0, left = [], n = 1, t = (k) => k, time = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) } = {}) => {
    const c = L.clockConfig(cfg), s = fresh(state);
    // Who is on but not counted (0.170.0): a player with no character picked and no sheet of their own.
    const names = (left ?? []).map((u) => u?.name ?? u).filter(Boolean);
    const leftOut = clockOn && s.phase !== "off" && names.length ? t("LOREKEEPER.SessionTab.LeftOut", { names: names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] }) : "";
    const out = (x) => ({ ...x, leftOut });
    if (!clockOn) return { phase: "manual", title: t("LOREKEEPER.SessionTab.ClockOff"), line: t("LOREKEEPER.SessionTab.ClockOffLine") };
    if (s.phase === "running" && s.start) {
      return out({ phase: "running", title: t("LOREKEEPER.SessionTab.Tonight", { n }),
        line: t("LOREKEEPER.SessionTab.RunningLine", { began: time(s.start), long: L.clockRunning(s, now) || "0m", on, ask: time(s.askAt) }) });
    }
    if (s.phase === "gathering" && s.reachedAt) {
      return out({ phase: "gathering", title: t("LOREKEEPER.SessionTab.Gathering", { n }), line: t("LOREKEEPER.SessionTab.GatheringLine", { on, at: time(s.reachedAt + c.startMin * MIN) }) });
    }
    if (s.phase === "off") return { phase: "off", title: t("LOREKEEPER.SessionTab.NotTonight"), line: t("LOREKEEPER.SessionTab.NotTonightLine") };
    return out({ phase: "idle", title: t("LOREKEEPER.SessionTab.Waiting", { n }), line: t("LOREKEEPER.SessionTab.WaitingLine", { need: c.need, on, min: c.startMin }) });
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/clock.js");
