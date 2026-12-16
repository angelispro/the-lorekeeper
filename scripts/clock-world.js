globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The session clock in a running world (0.84.0): the
// active GM's client ticks it every minute and when a player comes or goes;
// the running session lives in a world setting (sessionClockState), so a GM's
// reload or a restart keeps it, and every GM's notice follows the setting.
// The notice sits just above the chat box, for GMs only; the card shows the
// session's running time. The clock itself is clock.js.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const esc = (s) => L.escape(s);
  const activeGM = () => !!game.user?.isGM && !(game.users?.activeGM && !game.users.activeGM.isSelf);
  const on = () => L.setting("sessionClock") !== false;

  /** The clock's numbers from the settings. */
  /** The party's size for players needed 0 (1.16.0, C1): the heroes with a player of their own. */
  L.clockPartySize = () => { try { return (L.partyCharacters?.() ?? []).length; } catch { return 0; } };
  L.clockCfg = () => L.clockConfig({ need: L.setting("sessionClockPlayers"), party: L.clockPartySize(), startMin: L.setting("sessionClockStartMin"), askHours: L.setting("sessionClockAskHours"),
    graceMin: L.setting("sessionClockGraceMin"), emptyMin: L.setting("sessionClockEmptyMin"), breakMin: L.setting("sessionClockBreakMin"), warnMin: L.setting("sessionClockWarnMin"), lengthMin: L.setting("sessionClockLengthMin"),
    stopThin: L.setting("sessionClockStopThin"), stopAt: L.setting("sessionClockStopAt") });
  /**
   * Who the clock counts right now (0.166.0), and who is on but left out: a connected player counts with a character picked in
   * User Configuration, or with a character sheet that is theirs (owner, and not everyone's). Before, only a picked character
   * counted, so a table where some never picked one could sit under the number all night. Never a GM or a rehearsal's throwaway.
   */
  L.clockWho = () => {
    const owns = (u) => (game.actors?.contents ?? []).some((a) => a.type === "character" && (a.ownership?.[u.id] ?? 0) >= 3 && (a.ownership?.default ?? 0) < 3);
    const on = (game.users?.contents ?? []).filter((u) => u.active && !u.isGM && !L.isRehearsalThing?.(u));
    const counts = (u) => u.character?.type === "character" || owns(u);
    return { counted: on.filter(counts).map((u) => ({ id: u.id, name: u.name })), left: on.filter((u) => !counts(u)).map((u) => ({ id: u.id, name: u.name })) };
  };
  L.clockConnected = () => L.clockWho().counted.map((u) => u.id);
  /** Said in the console when who is counted changes, so a clock that did not start can be explained (F12). */
  let lastWho = "";
  const sayWho = () => {
    const w = L.clockWho(), s = L.clockState(), need = L.clockCfg().need;
    const line = `session clock: ${s.phase}; counting ${w.counted.length} of ${need} needed${w.counted.length ? ` (${w.counted.map((u) => u.name).join(", ")})` : ""}${w.left.length ? `; on but not counted, no character of their own: ${w.left.map((u) => u.name).join(", ")}` : ""}`;
    if (line !== lastWho) { lastWho = line; console.info(`${L.ID} | ${line}`); }
  };
  /** The session now, or the next one (0.136.0): one number for the pill, the Session tab, the prep and the saga. */
  const sagaCounted = () => {
    let sagaCount = 0, sagaAt = 0;
    try { const m = L.sagaMarksFrom?.(L.setting("sagaMarks"), null)?.marks; sagaCount = Number(m?.count) || 0; sagaAt = sagaCount > 0 ? Number(m?.since) || 0 : 0; } catch { sagaCount = 0; }
    return { sagaCount, sagaAt };
  };
  L.sessionNumberNow = (now = Date.now()) => L.sessionNumberFrom(L.getRecord(), { ...sagaCounted(), now, shift: L.sessionShift() });
  /** 1.51.0: the sessions the sagas count past the record's play, which every date adds (record.js dateCtx). */
  L.sessionDriftNow = (record = L.getRecord(), now = Date.now()) => L.sessionDrift(record, { ...sagaCounted(), now });
  /** "This is session N" from the Session tab: the shift that makes the count say so, everywhere. GM only. */
  L.setSessionNumberNow = async (n) => {
    const want = Math.round(Number(n));
    if (!game.user?.isGM || !Number.isFinite(want) || want < 1) return false;
    const now = L.sessionNumberNow() - L.sessionShift();
    await game.settings.set(L.ID, "sessionNumberShift", want - now);
    ui.notifications?.info?.(t("LOREKEEPER.SessionNumber.Set", { n: want }));
    return true;
  };
  L.clockState = () => { const s = L.setting("sessionClockState"); return s && typeof s === "object" && s.phase ? s : L.clockIdle(); };
  const save = async (state) => { if (JSON.stringify(state) !== JSON.stringify(L.clockState())) await game.settings.set(L.ID, "sessionClockState", state); };

  /** The saga's sections as the GM's settings say. */
  const sections = () => Object.fromEntries(L.SAGA_SECTIONS.map((x) => [x.key, L.setting(x.setting) !== false]));
  /** The clock ended the session: written as End the session writes it, its end the moment the clock gives, no window; the public card. */
  L.clockEndSession = async (at) => {
    const page = await L.writeSaga({ sections: sections(), until: at, byClock: true });
    if (page) { await L.announceSaga?.(page); L.refreshSessions?.(); }
    // 1.8.0 (S7A): the moment of the night, when End the session's tick for it is on.
    if (page && L.endStepsNow?.().vote) { try { await L.postMomentVote?.({ since: Number(page.flags?.[L.ID]?.since) || 0, until: at, session: page.name, page }); } catch (err) { console.warn(`${L.ID} | moment of the night`, err); } }
    return page;
  };

  /**
   * 1.36.1: a fight on holds the clock's short and empty counts (a night's rehearsal: the session ended itself in round 2). A fight
   * is on once begun and while a turn moved within the hour, so one left open in the tracker for days holds nothing.
   */
  L.CLOCK_FIGHT_STALE_MIN = 60;
  L.clockFighting = (now = Date.now()) => (game.combats?.contents ?? []).some((c) => !!c?.started && now - (Number(c._stats?.modifiedTime) || now) < L.CLOCK_FIGHT_STALE_MIN * 60000);

  let ticking = Promise.resolve();
  /** One tick of the clock, on the active GM's client: saved, and the session written when it ended (at the moment it ended). */
  L.clockTick = (now = Date.now()) => {
    if (!activeGM() || !on() || L.rehearsing) return Promise.resolve(null);
    ticking = ticking.then(async () => {
      sayWho();
      let fighting = false;
      try { fighting = L.clockFighting(now); } catch { fighting = false; }
      const step = L.clockStep(L.clockState(), { now, connected: L.clockConnected(), cfg: L.clockCfg(), manualEnd: L.clockLastSagaEnd(L.setting("sagaMarks")), fighting });
      await save(step.state);
      // 0.135.0: the warning before it ends by itself, to the GMs.
      if (step.warn) ui.notifications?.info?.(t("LOREKEEPER.ClockPill.WarnNote", { min: Math.max(1, Math.round((step.state.endAt - now) / 60000)) }));
      // 1.14.1 (audit A6b): and before a short table ends it.
      if (step.shortWarn) ui.notifications?.info?.(t(Number(step.state.here) > 0 ? "LOREKEEPER.ClockPill.ThinWarnNote" : "LOREKEEPER.ClockPill.ShortWarnNote", { here: step.state.here ?? 0, need: L.clockCfg().need, min: Math.max(1, Math.round((step.shortEndAt - now) / 60000)) }));
      if (step.end) await L.clockEndSession(step.end.at);
      // A session begun: last time at the board, to everyone (0.109.0, 21A).
      // 1.16.0 (C3B): Begin tonight opens with its ticks (Last time at the board among them).
      if (step.started) await L.stampPlayNow(new Date(now).toISOString());
      if (step.started) { try { await (L.sessionBegun ? L.sessionBegun() : L.postLastTime?.()); } catch (err) { console.warn(`${L.ID} | the session begun`, err); } }
      return step;
    }).catch((err) => { console.warn(`${L.ID} | session clock`, err); return null; });
    return ticking;
  };

  // ---- the GM's answers (any GM: the setting tells the others, and their notice closes) ----
  L.clockAnswer = async (answer) => {
    if (!game.user?.isGM) return;
    const now = Date.now();
    const state = L.clockState();
    if (answer === "keep") await game.settings.set(L.ID, "sessionClockState", L.clockKeepGoing(state, { now, cfg: L.clockCfg() }));
    // 1.44.0 (pick A): Keep going says how long.
    else if (answer === "keep30" || answer === "keep60") await game.settings.set(L.ID, "sessionClockState", L.clockKeepGoing(state, { now, cfg: L.clockCfg(), min: answer === "keep60" ? 60 : 30 }));
    else if (answer === "not") await game.settings.set(L.ID, "sessionClockState", L.clockNotSession(state, { now }));
    // 1.14.1 (audit A6a): the clock runs on, holding its own end, until the window writes the saga; closed unfinished, nothing is lost.
    else if (answer === "end") { await game.settings.set(L.ID, "sessionClockState", L.clockEnding(state, { now })); L.openSagaEnd?.(); }
    // The session's greeting (0.96.0, A1): Previously posted (shown first, as Recap always is), or not now.
    else if (answer === "previously") { await game.settings.set(L.ID, "sessionClockState", L.clockGreeted(state)); await L.postRecap?.(); }
    else if (answer === "later") await game.settings.set(L.ID, "sessionClockState", L.clockGreeted(state));
    // 0.135.0: a break is a pause; the pill's pause and go on.
    else if (answer === "break" || answer === "pause") await game.settings.set(L.ID, "sessionClockState", L.clockBreakAnswered(L.clockPauseNow(state, { now })));
    else if (answer === "breakLater") await game.settings.set(L.ID, "sessionClockState", L.clockBreakAnswered(state));
    else if (answer === "resume") await game.settings.set(L.ID, "sessionClockState", L.clockResume(state, { now }));
    // 1.16.0 (C1): Start now, and Keep going with a short table.
    else if (answer === "start") await L.clockStartNowNow();
    else if (answer === "keepShort") await game.settings.set(L.ID, "sessionClockState", L.clockKeepShort(state));
    // 1.19.2: Finish, from the pill of a session End now left running: the End the session window again, the clock untouched.
    else if (answer === "finish") L.openSagaEnd?.();
  };
  /**
   * 1.51.0 (a recheck: lore whispered right after Begin tonight read "the 9th session" under a pill saying Session 10): a session the
   * clock starts is play from that moment, so its mark is kept at once and every date from then on reads tonight's number.
   */
  L.stampPlayNow = async (at = new Date().toISOString()) => {
    if (!game.user?.isGM) return;
    try { await L.serial(async () => { const rec = L.getRecord(); const next = L.addPlayStamp(rec?.playStamps, at); if (next.length !== (rec?.playStamps ?? []).length) await L.saveRecord({ ...rec, playStamps: next }); }); }
    catch (err) { console.warn(`${L.ID} | the session's mark of play`, err); }
  };
  /** Start the session now (1.16.0, C1): as the clock starts one, then Begin tonight. GM only. */
  L.clockStartNowNow = async ({ quiet = false } = {}) => {
    if (!game.user?.isGM) return null;
    const step = L.clockStartNow(L.clockState(), { now: Date.now(), connected: L.clockConnected(), cfg: L.clockCfg() });
    if (!step.started) return null;
    await game.settings.set(L.ID, "sessionClockState", step.state);
    await L.stampPlayNow();
    if (!quiet) await L.sessionBegun?.();
    return step.state;
  };
  /** Players needed from the pill's menu: one more or one less (1 at least); 0 in the setting is the party less one. */
  L.clockNeedStep = async (by) => {
    if (!game.user?.isGM) return;
    const now = L.clockCfg().need;
    await game.settings.set(L.ID, "sessionClockPlayers", Math.max(1, now + by));
    L.clockRedraw?.();
  };
  /** Post Previously from the Session tab (0.129.0): the session's greeting answered when it waits, else the recap as Recap posts it. */
  L.sessionPreviousNow = async () => {
    if (!game.user?.isGM) return;
    if (L.clockGreeting(L.clockState())) return L.clockAnswer("previously");
    await L.postRecap?.();
  };
  /** A manual End the session (writeSaga) while the clock runs: the clock ends too. */
  L.clockManualEnded = async (now = Date.now()) => {
    const s = L.clockState();
    if (s.phase === "running" || s.phase === "gathering") await game.settings.set(L.ID, "sessionClockState", L.clockManualEnd(s, { now }));
  };

  // ---- the notice above the chat box, GM only ----
  const timeWords = (state) => {
    const mins = Math.max(0, Math.round((Date.now() - (Number(state.start) || Date.now())) / 60000));
    const h = Math.floor(mins / 60), m = mins % 60;
    if (m < 5 && h >= 1) return h === 1 ? t("LOREKEEPER.SessionClock.HourOne") : t("LOREKEEPER.SessionClock.Hours", { word: L.countWord ? L.countWord(h) : String(h) });
    return L.clockRunning(state);
  };
  const clock = (ms) => { try { return new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };
  /** The notice's HTML for a running, asked session; "" otherwise. */
  L.clockNoticeHtml = (state) => {
    // A session just begun (0.96.0): the same place offers last time's Previously; nothing posts unless pressed. 1.19.2 (found
    // live): with Begin tonight on, that window greets the night and holds Post Previously, so this one stays away.
    if (!L.clockAsking(state) && L.clockGreeting(state) && L.setting("beginTonight") === false) {
      const title = t("LOREKEEPER.SessionClock.Began");
      return `<div class="lk-clock-notice" data-kind="began" role="alertdialog" aria-label="${esc(title)}"><p class="lk-clock-title"><i class="fa-solid fa-book-open"></i> ${esc(title)}</p>`
        + `<p class="lk-clock-line">${esc(t("LOREKEEPER.SessionClock.BeganLine"))}</p>`
        + `<div class="lk-clock-buttons"><button type="button" data-lk-clock-answer="previously">${esc(t("LOREKEEPER.SessionClock.PostPreviously"))}</button>`
        + `<button type="button" data-lk-clock-answer="later">${esc(t("LOREKEEPER.SessionClock.NotNow"))}</button></div></div>`;
    }
    // The break nudge (0.135.0): a break pauses the clock.
    if (!L.clockAsking(state) && state?.phase === "running" && state.breakNudge && !state.pausedAt) {
      const title = t("LOREKEEPER.ClockPill.BreakTitle", { time: timeWords(state) });
      return `<div class="lk-clock-notice" data-kind="break" role="alertdialog" aria-label="${esc(title)}"><p class="lk-clock-title"><i class="fa-solid fa-mug-hot"></i> ${esc(title)}</p>`
        + `<p class="lk-clock-line">${esc(t("LOREKEEPER.ClockPill.BreakLine"))}</p>`
        + `<div class="lk-clock-buttons"><button type="button" data-lk-clock-answer="break">${esc(t("LOREKEEPER.ClockPill.TakeBreak"))}</button>`
        + `<button type="button" data-lk-clock-answer="breakLater">${esc(t("LOREKEEPER.SessionClock.NotNow"))}</button></div></div>`;
    }
    // 1.36.1: a short table with someone on asks rather than ends: End the session, or Keep going without them.
    if (!L.clockAsking(state) && L.clockAskingShort(state)) {
      const title = t("LOREKEEPER.SessionClock.ShortTitle", { here: Number(state.here) || 0, need: L.clockCfg().need });
      return `<div class="lk-clock-notice" data-kind="short" role="alertdialog" aria-label="${esc(title)}"><p class="lk-clock-title"><i class="fa-solid fa-user-clock"></i> ${esc(title)}</p>`
        + `<p class="lk-clock-line">${esc(t("LOREKEEPER.SessionClock.ShortLine", { time: clock(state.droppedAt) }))}</p>`
        + `<div class="lk-clock-buttons"><button type="button" data-lk-clock-answer="end">${esc(t("LOREKEEPER.SessionClock.EndNow"))}</button>`
        + `<button type="button" data-lk-clock-answer="keepShort">${esc(t("LOREKEEPER.ClockSteer.KeepWithout"))}</button></div></div>`;
    }
    if (!L.clockAsking(state)) return "";
    const title = t("LOREKEEPER.SessionClock.AskTitle", { time: timeWords(state) });
    return `<div class="lk-clock-notice" data-kind="ask" role="alertdialog" aria-label="${esc(title)}"><p class="lk-clock-title"><i class="fa-solid fa-hourglass-half"></i> ${esc(title.charAt(0).toUpperCase() + title.slice(1))}</p>`
      + `<p class="lk-clock-line">${esc(t("LOREKEEPER.SessionClock.AskLine", { time: clock(state.endAt) }))}</p>`
      + `<div class="lk-clock-buttons"><button type="button" data-lk-clock-answer="end">${esc(t("LOREKEEPER.SessionClock.EndNow"))}</button>`
      + `<button type="button" data-lk-clock-answer="keep30" title="${esc(t("LOREKEEPER.SessionClock.Keep30Hint"))}">${esc(t("LOREKEEPER.SessionClock.Keep30"))}</button>`
      + `<button type="button" data-lk-clock-answer="keep60" title="${esc(t("LOREKEEPER.SessionClock.Keep60Hint"))}">${esc(t("LOREKEEPER.SessionClock.Keep60"))}</button>`
      + `<button type="button" data-lk-clock-answer="not">${esc(t("LOREKEEPER.SessionClock.NotSession"))}</button></div></div>`;
  };
  // The ink glass : static between steps; one drop falls (0.9 s) when the pill's minutes change on this screen.
  let glassStep = null, glassWas = null;
  /** The glass's SVG for a running session ("" otherwise), the drop falling only on a new step and never on a calm screen. */
  L.clockGlassHtml = (state, { now = Date.now() } = {}) => {
    const g = L.clockGlass(state, { now });
    if (!g) { glassStep = null; glassWas = null; return ""; }
    const drop = L.clockGlassDrop(glassStep, g.step) && !L.motionCalm?.() && L.setting("moments") !== false;
    const was = drop && glassWas !== null ? Math.max(0, Math.min(g.share, glassWas)) : g.share;
    glassStep = g.step; glassWas = g.share;
    const tip = esc(t("LOREKEEPER.InkMoment.Glass", { share: Math.round(g.share * 100) }));
    return `<svg class="lk-glass${drop ? " lk-glass-drop" : ""}" viewBox="0 0 12 20" width="9" height="15" style="--lk-glass-share:${g.share};--lk-glass-was:${was}" role="img" aria-label="${tip}"><title>${tip}</title>`
      + `<path class="lk-glass-frame" d="M2.5 1.5 H9.5 C9.5 6, 6.8 8, 6.8 10 C6.8 12, 9.5 14, 9.5 18.5 H2.5 C2.5 14, 5.2 12, 5.2 10 C5.2 8, 2.5 6, 2.5 1.5 Z"/>`
      + `<path class="lk-glass-top" d="M3.4 3 H8.6 C8.3 6, 6.4 7.8, 6 9.4 C5.6 7.8, 3.7 6, 3.4 3 Z"/>`
      + `<path class="lk-glass-pool" d="M3.2 18 C3.6 15, 5 13.4, 6 13 C7 13.4, 8.4 15, 8.8 18 Z"/>`
      + `<circle class="lk-glass-bead" cx="6" cy="10.6" r="0.9"/></svg>`;
  };
  /** Who sees the pill: GMs always (the clock on); players when the GM shows it to everyone; nobody who hid it on their screen. */
  L.clockPillShown = () => on() && L.setting("sessionClockHidden") !== true && (!!game.user?.isGM || L.setting("sessionClockShown") === "all");
  /** The pill above chat (0.135.0): drawn at the top of the chat sidebar, or taken away. */
  L.clockPillRedraw = () => {
    const doc = globalThis.document;
    if (!doc) return;
    doc.querySelectorAll?.(".lk-clock-pill")?.forEach((n) => n.remove());
    if (!L.clockPillShown()) return;
    const state = L.clockState();
    const isGM = !!game.user?.isGM;
    const pill = L.clockPill(state, { cfg: L.clockCfg(), n: L.sessionNumberNow(), isGM, t, on: L.clockConnected().length, time: clock });
    // 1.44.0 (pick A): just above the chat box: before its form in the sidebar's chat, before the box itself over the map with
    // the sidebar shut (Foundry 13 moves the box out of its form there).
    const box = doc.querySelector("#chat-message");
    const form = box ? (box.closest?.("form, .chat-form") ?? box) : null;
    const chat = form ?? doc.querySelector("#chat") ?? doc.querySelector("#sidebar .chat-sidebar");
    if (!pill || !chat) return;
    const pause = isGM && (pill.state === "running" || pill.state === "ending" || pill.state === "short") ? `<button type="button" class="lk-clock-pill-act" data-lk-clock-answer="pause" title="${esc(t("LOREKEEPER.ClockPill.Pause"))}" aria-label="${esc(t("LOREKEEPER.ClockPill.Pause"))}"><i class="fa-solid fa-pause"></i></button>`
      : isGM && pill.state === "paused" ? `<button type="button" class="lk-clock-pill-act" data-lk-clock-answer="resume" title="${esc(t("LOREKEEPER.ClockPill.Resume"))}" aria-label="${esc(t("LOREKEEPER.ClockPill.Resume"))}"><i class="fa-solid fa-play"></i></button>` : "";
    // 1.16.0 (C1A): the one thing to do now, on the pill itself.
    const go = pill.action ? `<button type="button" class="lk-clock-pill-go" data-lk-clock-answer="${esc(pill.action)}">${esc(t(pill.action === "start" ? "LOREKEEPER.ClockSteer.StartNow" : pill.action === "finish" ? "LOREKEEPER.ClockSteer.Finish" : "LOREKEEPER.ClockSteer.KeepGoing"))}</button>` : "";
    chat.insertAdjacentHTML(form ? "beforebegin" : "afterbegin", `<div class="lk-clock-pill ${esc(pill.state)}" role="status"><button type="button" class="lk-clock-pill-main"${isGM ? ` data-lk-clock-open="1" title="${esc(t("LOREKEEPER.ClockPill.Open"))}"` : " disabled"}><span class="lk-clock-pill-dot"></span>${L.clockGlassHtml(state)}<span>${esc(pill.text)}</span></button>${go}${pause}</div>`);
    const el = doc.querySelector(".lk-clock-pill");
    // 1.16.0 (C1B): the pill opens a small menu with every control; the Session tab is one of them.
    el?.querySelector("[data-lk-clock-open]")?.addEventListener("click", (ev) => { ev.stopPropagation(); L.clockMenuToggle(el); });
    el?.querySelectorAll("[data-lk-clock-answer]")?.forEach((b) => b.addEventListener("click", () => L.clockAnswer(b.dataset.lkClockAnswer)));
  };
  /** 1.16.0 (C1B): the pill's menu, drawn under it; a click elsewhere or Escape closes it. */
  L.clockMenuToggle = (pillEl) => {
    const open = pillEl.querySelector(".lk-clock-menu");
    if (open) { open.remove(); return; }
    const m = L.clockMenuModel(L.clockState(), { cfg: L.clockCfg(), now: Date.now(), on: L.clockConnected().length, t, time: clock });
    const row = (x) => x.need ? `<div class="lk-clock-menu-row lk-clock-menu-need"><span>${esc(x.label)}</span><span><button type="button" data-lk-need="-1" aria-label="${esc(t("LOREKEEPER.ClockSteer.Fewer"))}">−</button> <b>${x.need}</b> <button type="button" data-lk-need="1" aria-label="${esc(t("LOREKEEPER.ClockSteer.More"))}">+</button></span></div>`
      : x.answer ? `<button type="button" class="lk-clock-menu-row" data-lk-clock-answer="${esc(x.answer)}">${esc(x.label)}</button>`
      : `<div class="lk-clock-menu-row lk-clock-menu-note">${esc(x.label)}</div>`;
    pillEl.insertAdjacentHTML("beforeend", `<div class="lk-clock-menu" role="menu">${m.map(row).join("")}</div>`);
    const menu = pillEl.querySelector(".lk-clock-menu");
    menu.querySelectorAll("[data-lk-clock-answer]").forEach((b) => b.addEventListener("click", () => { menu.remove(); if (b.dataset.lkClockAnswer === "tab") L.openCard?.({ tab: "session" }); else L.clockAnswer(b.dataset.lkClockAnswer); }));
    menu.querySelectorAll("[data-lk-need]").forEach((b) => b.addEventListener("click", (ev) => { ev.stopPropagation(); L.clockNeedStep(Number(b.dataset.lkNeed)); }));
    const close = (ev) => { if (ev.type === "keydown" && ev.key !== "Escape") return; if (ev.type === "click" && menu.contains(ev.target)) return; menu.remove(); globalThis.document.removeEventListener("click", close); globalThis.document.removeEventListener("keydown", close); };
    setTimeout(() => { globalThis.document.addEventListener("click", close); globalThis.document.addEventListener("keydown", close); }, 0);
    menu.querySelector("button")?.focus?.();
  };
  /** Draw (or take away) the notice just above the chat box, and the card's hourglass. GMs only. */
  L.clockRedraw = () => {
    const doc = globalThis.document;
    if (!doc) return;
    try { L.clockPillRedraw(); } catch (err) { console.warn(`${L.ID} | the clock's pill`, err); }
    // A table short of players says so beside the time, and when it ends by itself (0.96.0).
    const pause = L.clockPause(L.clockState(), { cfg: L.clockCfg() });
    const pauseText = !pause ? "" : pause.endsIn === null ? ` \u00b7 ${t("LOREKEEPER.SessionClock.ShortHere", { here: pause.here, need: pause.need })}` : ` \u00b7 ${t("LOREKEEPER.SessionClock.Paused", { here: pause.here, need: pause.need, min: pause.endsIn })}`;
    for (const el of doc.querySelectorAll?.("[data-lk-clock]") ?? []) { const text = L.clockRunning(L.clockState()); el.hidden = !text; const span = el.querySelector("span"); if (span) span.textContent = text ? text + pauseText : text; }
    doc.querySelectorAll?.(".lk-clock-notice")?.forEach((n) => n.remove());
    L.chatAboveFit();
    // 1.44.1: while the clock asks, a red dot on the sidebar's Chat tab, so a question is not missed behind another tab.
    const chatTabs = [...(doc.querySelectorAll?.('#sidebar [data-action="tab"][data-tab="chat"]') ?? [])];
    for (const b of chatTabs) b.classList.remove("lk-clock-asking");
    if (!game.user?.isGM || !on()) return;
    const html = L.clockNoticeHtml(L.clockState());
    if (html) for (const b of chatTabs) b.classList.add("lk-clock-asking");
    const input = doc.querySelector("#chat-message");
    if (!html) return;
    // 1.44.0 (pick A): the question opens inside the pill, one place, not two; the card stands alone only with the pill hidden.
    const pillEl = doc.querySelector(".lk-clock-pill");
    if (pillEl) {
      pillEl.classList.add("asking");
      pillEl.insertAdjacentHTML("beforeend", html);
      pillEl.querySelector(".lk-clock-notice")?.querySelectorAll?.("[data-lk-clock-answer]")?.forEach((b) => b.addEventListener("click", () => L.clockAnswer(b.dataset.lkClockAnswer)));
      L.chatAboveFit();
      return;
    }
    if (!input) return;
    // Above the chat box: before the form that holds it (v13: the chat form), never over the log the players share.
    const anchor = input.closest?.("form, .chat-form") ?? input;
    anchor.insertAdjacentHTML("beforebegin", html);
    anchor.previousElementSibling?.querySelectorAll?.("[data-lk-clock-answer]")?.forEach((b) => b.addEventListener("click", () => L.clockAnswer(b.dataset.lkClockAnswer)));
    L.chatAboveFit();
  };
  /**
   * 1.44.0 (the owner: the card's buttons could not be pressed, and Foundry's jump-to-newest arrow lay over End now): the
   * arrow hangs just above the chat form, where Lorekeeper's card and the players' Tables pill sit; it is lifted above them.
   */
  L.chatAboveFit = () => {
    const doc = globalThis.document;
    for (const form of doc?.querySelectorAll?.("form.chat-form") ?? []) {
      let h = 0;
      for (let el = form.previousElementSibling; el && /\blk-(clock-notice|clock-pill|tables-pill)\b/.test(el.className ?? ""); el = el.previousElementSibling) { const cs = globalThis.getComputedStyle?.(el); h += (el.getBoundingClientRect?.().height ?? 0) + (parseFloat(cs?.marginTop) || 0) + (parseFloat(cs?.marginBottom) || 0); }
      if (h > 0) form.style.setProperty("--lk-above-chat", `${Math.ceil(h)}px`); else form.style.removeProperty("--lk-above-chat");
    }
  };
  /** The card's hourglass: the session's running time, GM only; "" when none runs. */
  L.clockCardText = () => (game.user?.isGM && on() ? L.clockRunning(L.clockState()) : "");

  Hooks.once("ready", () => {
    // Players see the pill when the GM shows it to everyone (0.135.0): redrawn each minute, the clock ticked by the GM alone.
    if (!game.user?.isGM) { L.clockRedraw(); setInterval(() => L.clockRedraw(), 60000); return; }
    L.clockTick();
    L.clockRedraw();
    // The Session tab's Tonight follows the clock (0.129.0): redrawn each minute while it is open.
    setInterval(() => { L.clockTick(); L.clockRedraw(); if (L.cardTabNow?.() === "session") L.refreshCard?.(); }, 60000);
  });
  Hooks.on("userConnected", () => { if (game.user?.isGM) { L.clockTick(); L.clockRedraw(); } });
  // 1.36.1: a fight begun or over moves the clock's hold at once, not a minute later.
  for (const hook of ["combatStart", "deleteCombat"]) Hooks.on(hook, () => { if (game.user?.isGM) L.clockTick().then(() => L.clockRedraw()); });
  Hooks.on("renderChatLog", () => L.clockRedraw());
  Hooks.on("renderChatInput", () => L.clockRedraw());
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/clock-world.js");
