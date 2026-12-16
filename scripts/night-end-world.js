globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The night, end to end (1.8.0) in a running world: End the session's steps,
// tonight's beats, the cliffhanger, Next time, who came, the catch-up letter,
// the quiet nudge and the moment of the night. The pure parts are night-end.js.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const warn = (what, err) => console.warn(`${L.ID} | ${what}`, err);
  const activeGM = () => !!game.user?.isGM && !(game.users?.activeGM && !game.users.activeGM.isSelf);
  const gms = () => (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
  const bondWord = (b) => t(`LOREKEEPER.Bond.${b || "none"}`);
  const set = (key, value) => game.settings.set(L.ID, key, value);

  // ---- S5: tonight's beats ----
  L.beatsNow = () => L.beatsFrom(L.setting("sessionBeats"));
  L.addBeatNow = async (text) => { if (!game.user?.isGM) return; await set("sessionBeats", L.addBeat(L.beatsNow(), text, { at: new Date().toISOString() })); };
  L.tickBeatNow = async (id, done) => { if (!game.user?.isGM) return; await set("sessionBeats", L.tickBeat(L.beatsNow(), id, done)); };
  L.dropBeatNow = async (id) => { if (!game.user?.isGM) return; await set("sessionBeats", L.dropBeat(L.beatsNow(), id)); };
  L.addBeatDialog = async () => {
    if (!game.user?.isGM) return null;
    const text = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Beats.AddTitle") },
      content: `<p>${L.escape(t("LOREKEEPER.Beats.AddLead"))}</p><input type="text" name="beat" style="width:100%" placeholder="${L.escape(t("LOREKEEPER.Beats.AddHint"))}" autofocus>`,
      ok: { label: t("LOREKEEPER.Beats.Add"), callback: (event, button) => button.form.elements.beat.value }, rejectClose: false });
    if (text && String(text).trim()) await L.addBeatNow(text);
    return text;
  };

  // ---- S6: the cliffhanger ----
  L.cliffNow = () => L.cliffFrom(L.setting("cliffhanger"));
  L.setCliffNow = async (text, { session = null } = {}) => {
    if (!game.user?.isGM) return;
    const w = String(text ?? "").trim();
    await set("cliffhanger", w ? { text: w, at: new Date().toISOString(), session: session ?? L.sessionNumberNow?.() ?? null } : {});
  };

  // ---- S8: Next time ----
  L.nextTimeNow = () => L.nextTimeFrom(L.setting("nextTime"));
  /** Shown to the players now: written, and no session has begun since. */
  L.nextTimeLive = () => {
    const s = L.clockState?.() ?? {};
    const sagaSince = Number(L.setting("sagaMarks")?.since) || 0;
    const next = L.nextTimeNow();
    return L.nextTimeShown(next, { sessionStart: s.phase === "running" ? s.start : 0, sagaSince }) ? next : null;
  };
  /** The questions this player's party holds, open: from the Questions board, newest first. */
  const openQuestions = () => {
    try {
      const rec = L.getRecord();
      const seen = new Set(L.webModel?.(rec, { isGM: !!game.user?.isGM, viewerId: game.user?.id ?? null })?.nodes?.map((n) => n.key) ?? []);
      const list = (L.theoriesList?.(rec, { isGM: false, userName: () => "", t }) ?? []).filter((x) => seen.has(x.key));
      return list.filter((x) => !x.judged && x.text).map((x) => `${x.name}: ${x.text}`).slice(0, 3);
    } catch (err) { warn("next time", err); return []; }
  };
  L.nextTimeHtmlNow = () => L.nextTimeHtml(L.nextTimeLive(), { cliff: L.cliffNow(), questions: openQuestions(), t });
  L.nextTimeDialog = async () => {
    if (!game.user?.isGM) return null;
    const now = L.nextTimeNow() ?? { text: "", date: "" };
    const got = await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.NextTime.Title") },
      content: `<p>${L.escape(t("LOREKEEPER.NextTime.Lead"))}</p><textarea name="text" rows="4" style="width:100%">${L.escape(now.text)}</textarea>`
        + `<label>${L.escape(t("LOREKEEPER.NextTime.Date"))} <input type="text" name="date" value="${L.escape(now.date)}" placeholder="${L.escape(t("LOREKEEPER.NextTime.DateHint"))}"></label>`,
      buttons: [{ action: "pin", label: t("LOREKEEPER.NextTime.Pin"), default: true, callback: (e, b) => ({ text: b.form.elements.text.value, date: b.form.elements.date.value }) },
        { action: "clear", label: t("LOREKEEPER.NextTime.Clear"), callback: () => ({ clear: true }) }],
      rejectClose: false });
    if (!got || typeof got !== "object") return null;
    if (got.clear) { await set("nextTime", {}); return null; }
    const next = L.nextTimeFrom({ ...got, at: new Date().toISOString() });
    await set("nextTime", next ?? {});
    if (next) ui.notifications?.info?.(t("LOREKEEPER.NextTime.Pinned"));
    return next;
  };

  // ---- Who came (for S3A): players counted while a session runs ----
  const seenNow = () => { const s = L.setting("sessionSeen"); return { since: Number(s?.since) || 0, ids: Array.isArray(s?.ids) ? s.ids : [] }; };
  /** Add these players to tonight's: on the active GM's client, only while a session runs (or always, the clock off). */
  L.markSeen = async (ids) => {
    if (!activeGM() || L.rehearsing || !ids?.length) return;
    const s = seenNow();
    const more = ids.filter((id) => !s.ids.includes(id));
    if (more.length) await set("sessionSeen", { since: s.since, ids: [...s.ids, ...more] });
  };
  const sessionOn = () => L.setting("sessionClock") === false || ["running", "gathering"].includes(L.clockState?.()?.phase);
  L.seenTonight = () => [...new Set([...seenNow().ids, ...(L.clockConnected?.() ?? [])])];
  /** The session written: who came is kept on its page; the next night starts with whoever is on. Beats carry over. */
  L.nightClosed = async ({ until = Date.now() } = {}) => {
    if (!game.user?.isGM) return;
    try { await set("sessionSeen", { since: until, ids: [] }); } catch (err) { warn("who came", err); }
    try { await set("sessionBeats", L.beatsAtEnd(L.beatsNow())); } catch (err) { warn("beats", err); }
  };

  // ---- S3A: the catch-up letter ----
  /** Every written session that kept who came, from The Saga's pages. */
  const nights = () => (L.sagaJournal?.()?.pages?.contents ?? []).map((p) => ({ p, f: p.flags?.[L.ID] ?? {} }))
    .filter(({ f }) => f.saga && Array.isArray(f.attended))
    .map(({ p, f }) => ({ name: p.name, since: Number(f.since) || 0, until: Number(f.until) || 0, attended: f.attended, cliff: f.cliff ?? "", uuid: p.uuid }));
  /** The letter for a player who missed a night, whispered to them alone, once a night. GM side. */
  L.awayFor = async (userId) => {
    const user = game.users?.get?.(userId);
    if (!activeGM() || L.rehearsing || !user || user.isGM) return false;
    const sent = L.setting("awaySent") ?? {};
    const missed = L.awayNights(nights(), userId, { sentUntil: Number(sent[userId]) || 0 });
    if (!missed.length) return false;
    const model = L.awayModel(L.getRecord(), missed, { viewerId: userId, bondWord });
    await set("awaySent", { ...sent, [userId]: Math.max(...missed.map((n) => n.until)) });
    if (!model.length) return false;
    const who = user.character?.name || user.name;
    await ChatMessage.create({ content: L.awayHtml(model, { who, t }), speaker: L.speaker(), whisper: [userId], flags: { [L.ID]: { away: { pages: missed.map((n) => n.uuid) } } } });
    return true;
  };
  L.decorateAway = (message, html) => {
    const q = message?.flags?.[L.ID]?.away;
    if (!q) return;
    html?.querySelector?.('[data-lk-catch="web"]')?.addEventListener("click", () => L.openWeb?.({ mode: "web" }));
    html?.querySelector?.('[data-lk-catch="saga"]')?.addEventListener("click", async () => { const page = await fromUuid(q.pages?.at(-1) ?? ""); if (page) L.openPage?.(page); else ui.notifications?.info?.(t("LOREKEEPER.Away.NoSaga")); });
  };

  // ---- S4C: the quiet nudge ----
  const lastAct = new Map(), snoozed = {};
  const acted = (id) => { if (id) lastAct.set(id, Date.now()); };
  /** One look, on the active GM's client, while a session runs: a whisper to the GMs about each player quiet long enough. */
  L.quietCheck = async (now = Date.now()) => {
    if (!activeGM() || L.rehearsing || L.setting("quietNudge") === false) return [];
    const s = L.clockState?.() ?? {};
    if (s.phase !== "running" || s.pausedAt) return [];
    const minutes = Number(L.setting("quietMin")) || 60;
    const players = (L.clockWho?.().counted ?? []).map((u) => ({ id: u.id, name: u.name, last: Math.max(lastAct.get(u.id) ?? 0, Number(s.start) || 0) }));
    const quiet = L.quietPlayers(players, { now, minutes, snoozed });
    const rec = L.getRecord();
    const keyOf = (doc) => (rec.subjects?.[`Token.${doc.id}`] ? `Token.${doc.id}` : L.subjectFromToken?.(doc)?.key ?? null);
    const sceneKeys = [...new Set((globalThis.canvas?.scene?.tokens?.contents ?? []).map(keyOf).filter(Boolean))];
    for (const p of quiet) {
      snoozed[p.id] = now + minutes * 60000;
      // The hero: the one picked in User Configuration, else a character sheet that is theirs alone (as the clock counts them).
      const actor = game.users.get(p.id)?.character ?? (game.actors?.contents ?? []).find((a) => a.type === "character" && (a.ownership?.[p.id] ?? 0) >= 3 && (a.ownership?.default ?? 0) < 3) ?? null;
      const d = actor?.system?.details ?? {};
      const own = [d.bond, d.ideal, d.flaw].map((x) => L.stripTags?.(String(x ?? "")) ?? String(x ?? "")).find((x) => x.trim()) ?? "";
      const hooks = L.quietHooks(rec, { character: actor?.name ?? "", sceneKeys, own, t });
      await ChatMessage.create({ content: L.quietHtml({ name: p.name, mins: p.mins, hooks, id: p.id }, { t }), speaker: L.speaker(), whisper: gms(), flags: { [L.ID]: { quiet: { userId: p.id, name: p.name } } } });
    }
    return quiet;
  };
  L.answerQuiet = async (message, act) => {
    const q = message?.flags?.[L.ID]?.quiet;
    if (!game.user?.isGM || !q) return;
    const now = Date.now();
    if (act === "later") snoozed[q.userId] = now + 30 * 60000;
    if (act === "night") snoozed[q.userId] = now + 12 * 3600000;
    const said = t(act === "later" ? "LOREKEEPER.Quiet.SaidLater" : act === "night" ? "LOREKEEPER.Quiet.SaidNight" : "LOREKEEPER.Quiet.SaidOk", { name: q.name });
    await message.update({ content: `<div class="lk-whisper lk-quiet-card done"><p class="lk-opener"><i class="fa-solid fa-person-rays"></i> ${L.escape(said)}</p></div>` });
  };
  L.decorateQuiet = (message, html) => {
    if (!message?.flags?.[L.ID]?.quiet) return;
    html?.querySelectorAll?.("[data-lk-quiet]")?.forEach((b) => b.addEventListener("click", () => { b.closest(".lk-truth-picks")?.querySelectorAll("button").forEach((x) => { x.disabled = true; }); L.answerQuiet(message, b.dataset.lkQuiet).catch((err) => warn("quiet nudge", err)); }));
  };

  // ---- S7A: the moment of the night ----
  const voters = () => (L.clockWho?.().counted ?? []).map((u) => u.id);
  /** The vote card, to everyone: the night's moments from its dice, ties, falls, faces met and the cliffhanger. GM side. */
  L.postMomentVote = async ({ since = 0, until = Date.now(), session = "", page = null } = {}) => {
    if (!game.user?.isGM || L.rehearsing) return null;
    let awardLines = [];
    try {
      const result = await L.rollsOfTheNight?.(until);
      const lines = result ? L.rollsLines(result, t) : [];
      awardLines = (result?.awards ?? []).map((a, i) => ({ key: a.key, text: lines[i] ?? "" })).filter((a) => ["crit", "death", "fumble", "butcher"].includes(a.key) && a.text);
    } catch (err) { warn("moment of the night", err); }
    const moments = L.nightMoments(L.getRecord(), { since, until, awardLines, cliff: L.cliffNow(), bondWord, t });
    if (moments.length < 2) return null;
    const v = voters();
    return ChatMessage.create({ content: L.momentCardHtml({ session, moments, votes: {}, voters: v }, { t }), speaker: L.speaker(),
      flags: { [L.ID]: { momentVote: { session, moments, votes: {}, voters: v, closed: false, page: page?.uuid ?? null, opened: Date.now() } } } });
  };
  /** A vote in: kept by a GM (a player's goes by the socket). Closes itself when every player has voted. */
  L.castMomentVote = async (messageId, userId, momentId) => {
    const message = game.messages?.get?.(messageId);
    const q = message?.flags?.[L.ID]?.momentVote;
    if (!activeGM() || !q || q.closed || !q.moments.some((m) => m.id === momentId)) return;
    const votes = { ...(q.votes ?? {}), [userId]: momentId };
    const voters = q.voters?.includes(userId) ? q.voters : [...(q.voters ?? []), userId];
    await message.update({ content: L.momentCardHtml({ ...q, votes, voters }, { t }), [`flags.${L.ID}.momentVote.votes`]: votes, [`flags.${L.ID}.momentVote.voters`]: voters });
    if (L.momentTally(q.moments, votes, { voters }).allIn) await L.closeMomentVote(messageId);
  };
  /** Closed: the winner named on the card, and set at the head of the session's saga page. */
  L.closeMomentVote = async (messageId) => {
    const message = game.messages?.get?.(messageId);
    const q = message?.flags?.[L.ID]?.momentVote;
    if (!game.user?.isGM || !q || q.closed) return;
    await message.update({ content: L.momentCardHtml({ ...q, closed: true }, { t }), [`flags.${L.ID}.momentVote.closed`]: true });
    const won = L.momentTally(q.moments, q.votes, { voters: q.voters }).winner;
    if (!won || !q.page) return;
    try {
      const page = await fromUuid(q.page);
      if (!page || String(page.text?.content ?? "").includes("lk-saga-moment")) return;
      const line = `<p class="lk-saga-moment"><b>${L.escape(t("LOREKEEPER.MomentVote.SagaHead"))}</b> <em>${L.escape(won.text)}</em></p>`;
      const html = String(page.text?.content ?? "");
      const head = /<h[12][^>]*>[\s\S]*?<\/h[12]>/.exec(html);
      await page.update({ "text.content": head ? html.slice(0, head.index + head[0].length) + line + html.slice(head.index + head[0].length) : line + html });
    } catch (err) { warn("moment of the night", err); }
  };
  L.decorateMomentVote = (message, html) => {
    const q = message?.flags?.[L.ID]?.momentVote;
    if (!q) return;
    const me = game.user?.id;
    if (q.votes?.[me]) html?.querySelector?.(`[data-lk-moment="${CSS.escape(q.votes[me])}"]`)?.closest("li")?.classList.add("mine");
    html?.querySelectorAll?.("[data-lk-moment]")?.forEach((b) => b.addEventListener("click", () => {
      if (q.closed) return;
      if (game.user?.isGM && !activeGM()) return;
      if (activeGM()) L.castMomentVote(message.id, me, b.dataset.lkMoment).catch((err) => warn("moment of the night", err));
      else { try { game.socket.emit(`module.${L.ID}`, { type: "momentVote", messageId: message.id, momentId: b.dataset.lkMoment }); } catch (err) { warn("moment of the night", err); } }
      html.querySelectorAll("li").forEach((li) => li.classList.toggle("mine", li.contains(b)));
    }));
    const close = html?.querySelector?.("[data-lk-moment-close]");
    if (close) { if (!game.user?.isGM) close.remove(); else close.addEventListener("click", () => L.closeMomentVote(message.id).catch((err) => warn("moment of the night", err))); }
  };
  L.onMomentSocket = (data, senderId) => {
    if (data?.type !== "momentVote" || !senderId || !activeGM()) return;
    L.castMomentVote(data.messageId, senderId, data.momentId).catch((err) => warn("moment of the night", err));
  };
  /** Votes still open after ten minutes close by themselves (the active GM's minute). */
  const closeOld = async (now = Date.now()) => {
    if (!activeGM()) return;
    for (const m of (game.messages?.contents ?? []).slice(-60)) {
      const q = m.flags?.[L.ID]?.momentVote;
      if (q && !q.closed && now - (Number(q.opened) || now) >= 10 * 60000) await L.closeMomentVote(m.id);
    }
  };

  // ---- S1A: End the session, one window, a tick a step ----
  L.endStepsNow = () => L.endStepsFrom(L.setting("endSteps"));
  const stamp = () => { try { return new Date().toLocaleDateString(); } catch { return ""; } };
  /**
   * Every ticked step, in order: Previously posted (shown first), the saga (and with it the clock), the Web shifts in the
   * wrap-up, the timeline page, the record saved, the self-check, the moment of the night. The cliffhanger is kept first.
   */
  L.endSessionNow = async ({ title = "", sections = null, cliff = "", steps = null, personas = null, quiet = false, onStep = null } = {}) => {
    if (!game.user?.isGM) return null;
    const on = { ...L.endStepsNow(), ...(steps ?? {}) };
    // 1.16.0 (usability C4, the owner's B): `quiet` opens nothing (the saga page, the timeline page, the wrap-up) and keeps the
    // backup in Lorekeeper's backup slots, not a download; `onStep(key, "running" | "done" | "failed")` tells the window.
    const links = {};
    const tell = (key, status) => { try { onStep?.(key, status); } catch (err) { warn("end: step", err); } };
    await set("endSteps", Object.fromEntries(L.END_STEPS.map((s) => [s, !!on[s]])));
    if (String(cliff ?? "").trim()) await L.setCliffNow(cliff);
    const done = [], total = L.END_STEPS.filter((s) => on[s]).length;
    const since = Number(L.sagaMarksFrom?.(L.setting("sagaMarks"), null)?.marks?.since) || 0;
    if (on.recap) {
      tell("recap", "running");
      try {
        const last = L.setting("lastRecapAt") || new Date(Date.now() - 7 * 86400000).toISOString();
        const model = L.recapModel(L.getRecord(), { since: last, t }), head = t("LOREKEEPER.Recap.Heading", { date: stamp() });
        const html = await L.previewBeforePost({ title: head, html: L.recapHtml(model, { t, title: head, cliff: L.cliffNow() }) });
        if (html !== null) { await ChatMessage.create({ content: html, speaker: L.speaker(), flags: { [L.ID]: { recap: true } } }); await set("lastRecapAt", new Date().toISOString()); done.push("recap"); }
      } catch (err) { warn("end: recap", err); }
      tell("recap", done.includes("recap") ? "done" : "failed");
    }
    let page = null;
    const until = Date.now();
    if (on.saga) {
      tell("saga", "running"); if (on.shifts) tell("shifts", "running");
      try {
        page = await L.writeSaga({ title, sections: sections ?? undefined, wrap: !!on.shifts && !quiet });
        if (page) {
          done.push("saga"); if (on.shifts) done.push("shifts");
          links.saga = page.uuid; links.wrap = { since: Number(page.flags?.[L.ID]?.since) || 0, until: Number(page.flags?.[L.ID]?.until) || until };
          if (!L.rehearsing) L.sendMoment?.({ kind: "banner", text: game.i18n.localize(L.campaignNow?.() === "strahd" ? "LOREKEEPER.Moment.SessionEndStrahd" : L.campaignNow?.() === "raiders" ? "LOREKEEPER.Moment.SessionEndRaiders" : "LOREKEEPER.Moment.SessionEnd") });
          ui.notifications?.info?.(t("LOREKEEPER.Saga.Written", { title: page.name ?? title }));
          await L.announceSaga?.(page, { open: !quiet });
          L.refreshSessions?.();
        }
      } catch (err) { warn("end: saga", err); }
      tell("saga", done.includes("saga") ? "done" : "failed"); if (on.shifts) tell("shifts", done.includes("shifts") ? "done" : "failed");
    } else {
      // No saga tonight: the clock still ends and the night closes.
      try { await L.clockManualEnded?.(until); await L.nightClosed({ until }); } catch (err) { warn("end: clock", err); }
    }
    // 1.10.0 (D7A): tonight's personas, each kept or let go as the GM chose; with none chosen the step has nothing to do.
    if (on.personas) { tell("personas", "running"); try { const got = await L.settlePersonasNow?.(personas ?? {}); if (got && (got.kept || got.gone || !Object.keys(personas ?? {}).length)) done.push("personas"); } catch (err) { warn("end: personas", err); }
    }
    if (on.personas) tell("personas", "done");
    if (on.timeline) { tell("timeline", "running"); try { const tl = await L.timelineToJournal({ chapter: L.currentChapter?.() ?? "", open: !quiet }); if (tl?.uuid) links.timeline = tl.uuid; done.push("timeline"); } catch (err) { warn("end: timeline", err); } tell("timeline", done.includes("timeline") ? "done" : "failed"); }
    // 1.16.0 (C4): the backup goes to Lorekeeper's backup slots (Settings, Backups and moving), never a download.
    if (on.export) {
      tell("export", "running");
      try {
        if (quiet) { const kept = await L.backupRecord("LOREKEEPER.EndThree.BackupTool", L.getRecord(), { quiet: true }); if (kept) { links.backup = L.newestBackupSlot?.() ?? true; done.push("export"); } }
        else { L.exportRecordNow(); done.push("export"); }
      } catch (err) { warn("end: export", err); }
      tell("export", done.includes("export") ? "done" : "failed");
    }
    if (on.check) { tell("check", "running"); try { await L.runSelfCheck(); done.push("check"); } catch (err) { warn("end: check", err); } tell("check", done.includes("check") ? "done" : "failed"); }
    if (on.vote) { tell("vote", "running"); try { if (await L.postMomentVote({ since, until, session: page?.name ?? title, page })) done.push("vote"); } catch (err) { warn("end: vote", err); } tell("vote", done.includes("vote") ? "done" : "failed"); }
    if (!quiet) ui.notifications?.info?.(t("LOREKEEPER.Session.Done", { count: done.length, total }));
    L.refreshCard?.();
    done.links = links;
    return done;
  };

  // ---- While you were away (2026-11-27, the owner's look A, "the ledger"): the page at the top of Begin tonight ----
  // Only the active GM builds and writes it (as the clocks at End the session), so two GMs never double it. The page is a
  // proposal kept in one world setting (its seed, the GM's picks, how long the GM said); its dice are rolled from the seed, so
  // reopening the window shows the same rolls. Nothing is written and nothing reaches players until Begin tonight is pressed.
  const awayPerDay = () => {
    const d = game.time?.calendar?.days;
    const p = Number(d?.secondsPerMinute) * Number(d?.minutesPerHour) * Number(d?.hoursPerDay);
    return Number.isFinite(p) && p > 0 ? p : 86400;
  };
  const awayLine = (s) => { const x = String(s ?? "").replace(/\s+/g, " ").trim(); return x && !/[.!?]$/.test(x) ? `${x}.` : x; };
  /** The lines a flare is told in: the campaign pack's own (pack.whileAway.flares), else the language file's. */
  const awayFlareLines = () => {
    const own = L.packById?.(L.campaignNow?.())?.whileAway?.flares ?? {};
    const split = (k) => t(k).split("|").map((x) => x.trim()).filter(Boolean);
    const pick = (list, key) => (Array.isArray(list) && list.some((x) => String(x ?? "").trim()) ? list : split(key));
    return { enemy: pick(own.enemy, "LOREKEEPER.WhileAway.FlareEnemy"), rival: pick(own.rival, "LOREKEEPER.WhileAway.FlareRival") };
  };
  /** The card's first line, in the teller's voice (the narrator slot "away"), else the plain one. */
  const awayOpening = (seed) => {
    const loc = (k) => game.i18n.localize(k);
    for (const set of [L.tellerNow?.(), L.openerSetNow?.(), "plain"]) {
      if (!set) continue;
      const lines = L.voiceLines?.(set, "away", null, loc) ?? [];
      if (lines.length) return lines[L.awayDie(seed, "opening", lines.length) - 1];
    }
    return t("LOREKEEPER.WhileAway.OpenPlain");
  };
  /** Whether any faction has a clock that moves with time away: until one does, the page never shows. */
  const awayMovers = (record) => (record?.factions ?? []).some((f) => !f?.rehearsal && L.factionClockList(f).some((c) => ["steady", "chance"].includes(L.clockMoves(c))));
  /**
   * The page as it stands (the GM's): how long the party was away, Lorekeeper's changes, then each sibling's (Hooks
   * "lorekeeper.whileAway", answered with away.add(change) and away.note(text)), the GM's picks. Null when the setting is off or no
   * clock moves with time away; { done } once Begin tonight settled it this session.
   */
  L.whileAwayView = () => {
    if (!game.user?.isGM || L.setting("whileAway") === false) return null;
    const record = L.getRecord();
    if (!awayMovers(record)) return null;
    const page = L.setting("whileAwayPage") ?? {};
    const session = L.sessionNumberNow?.() ?? null;
    if (page.state === "done" && page.session === session) return { done: true, count: page.count ?? 0, session, mine: activeGM() };
    const marks = L.sagaMarksFrom?.(L.setting("sagaMarks"), null)?.marks ?? {};
    const kept = Number.isFinite(Number(marks.worldSince)) ? Number(marks.worldSince) : -1;
    // A page settled before counts from where it ended, so no time away is counted twice.
    const from = page.state === "done" && Number(page.worldTo) > kept ? Number(page.worldTo) : kept;
    const same = page.state === "open" && page.worldFrom === from && page.session === session && !!page.seed;
    const seed = same ? page.seed : (foundry.utils?.randomID?.(16) ?? Math.random().toString(36).slice(2));
    const worldTo = Number(game.time?.worldTime) || 0;
    const setDays = same ? page.setDays ?? null : null;
    const picks = same && page.picks && typeof page.picks === "object" ? page.picks : {};
    const gap = L.awayGap({ worldFrom: from, worldTo, perDay: awayPerDay(), setDays });
    const { items, still } = L.whileAwayItems(record, { weeks: gap.weeks, seed, t, flareLines: awayFlareLines(), playersSee: !!L.setting("factionClocksShown") });
    const notes = [];
    if (gap.weeks > 0) {
      const changes = [];
      const away = { days: gap.days, weeks: gap.weeks, worldFrom: from, worldTo, seed,
        moves: items.filter((x) => x.kind === "clock").map((x) => ({ factionId: x.factionId, name: x.name, clockId: x.clockId, goal: x.goal, from: x.from, to: x.to })),
        flares: items.filter((x) => x.kind === "feud").map((x) => ({ a: x.by.id, b: x.on.id, bond: x.bond, aName: x.by.name, bName: x.on.name })),
        add: (c) => { if (c && typeof c === "object" && c.id && String(c.label ?? "").trim()) changes.push(c); },
        note: (text) => { const s = String(text ?? "").replace(/\s+/g, " ").trim(); if (s) notes.push(s); } };
      try { Hooks.callAll("lorekeeper.whileAway", away); } catch (err) { warn("while you were away: a module's changes", err); }
      for (const c of changes) {
        const e = c.edit && typeof c.edit === "object" ? c.edit : null;
        items.push({ id: `ext:${c.id}`, kind: "ext", group: String(c.group ?? ""), label: String(c.label).trim(), detail: String(c.detail ?? ""), say: awayLine(c.say), tell: c.tell !== false,
          edit: e ? { price: Number.isFinite(Number(e.price)) && e.price !== null ? Math.round(Number(e.price)) : null, days: Number(e.days) > 0 ? Math.round(Number(e.days)) : null } : null,
          apply: typeof c.apply === "function" ? c.apply : null });
      }
    }
    const stored = { v: 1, state: "open", session, worldFrom: from, worldTo, seed, setDays, picks };
    return { session, gap, seed, items, still, notes: notes.slice(0, 4), picks, stored, fresh: !same || page.worldTo !== worldTo, mine: activeGM() };
  };
  /** Keep the page's seed (the active GM's), so the window shows the same dice when it opens again. */
  L.whileAwayKeep = async (view) => {
    if (!view || view.done || !view.mine || !view.fresh || !game.user?.isGM) return false;
    await set("whileAwayPage", view.stored);
    return true;
  };
  /** A change answered: { pick } (stand, hold, strike), or the Change dialog's { pick: "change", say, delta, effect, price, days }. */
  L.whileAwayPickNow = async (id, patch = {}) => {
    const view = L.whileAwayView();
    if (!view || view.done || !view.mine || !id) return false;
    const picks = { ...(view.picks ?? {}) };
    picks[id] = { ...(picks[id] ?? {}), ...patch };
    await set("whileAwayPage", { ...view.stored, picks });
    return true;
  };
  /** Let all stand: every change on the page let stand as offered. */
  L.whileAwayAllStandNow = async () => {
    const view = L.whileAwayView();
    if (!view || view.done || !view.mine) return false;
    await set("whileAwayPage", { ...view.stored, picks: Object.fromEntries(view.items.map((x) => [x.id, { pick: "stand" }])) });
    return true;
  };
  /**
   * How long the party was away, the GM's word (days; null for the world clock again). With `advance`, the world clock is moved
   * on by what it is short of that instead, so Angel's Emporium's restocks and markets catch up on their own clock.
   */
  L.whileAwaySetDaysNow = async (days, { advance = false } = {}) => {
    const view = L.whileAwayView();
    if (!view || view.done || !view.mine) return false;
    const n = days === null || days === undefined || days === "" ? null : Math.max(0, Math.min(3650, Math.round(Number(days)) || 0));
    if (advance && n !== null && view.gap.known && n > view.gap.measured) {
      await game.time.advance((n - view.gap.measured) * awayPerDay());
      await set("whileAwayPage", { ...view.stored, setDays: null, worldTo: Number(game.time?.worldTime) || view.stored.worldTo });
      return true;
    }
    await set("whileAwayPage", { ...view.stored, setDays: n });
    return true;
  };
  /** The Change dialog for one change: the words players hear, a clock's steps, a feud's step back, a shop's price and days. */
  L.whileAwayChangeDialog = async (id) => {
    const view = L.whileAwayView();
    const raw = view?.items?.find((x) => x.id === id);
    if (!raw || !view.mine) return false;
    const it = L.awayResolve(raw, view.picks);
    const e = L.escape;
    const opt = (v, label, on) => `<option value="${v}"${String(v) === String(on) ? " selected" : ""}>${e(label)}</option>`;
    let more = "";
    if (it.kind === "clock") more = `<label>${e(t("LOREKEEPER.WhileAway.Steps"))}<select name="delta">${[[-1, "LOREKEEPER.WhileAway.OneFewerN"], [0, "LOREKEEPER.WhileAway.AsRolledN"], [1, "LOREKEEPER.WhileAway.OneMoreN"]].map(([d, k]) => opt(d, t(k, { n: Math.max(0, Math.min(raw.size - raw.from, raw.steps + d)) }), it.delta ?? 0)).join("")}</select></label>`;
    if (it.kind === "feud") more = `<label class="lk-clock-check"><input type="checkbox" name="effect"${it.effect ? " checked" : ""} /> ${e(t("LOREKEEPER.WhileAway.AddBack", { name: it.on.name }))}</label>`;
    if (it.kind === "ext" && raw.edit?.price !== null && raw.edit?.price !== undefined) more += `<label>${e(t("LOREKEEPER.WhileAway.Price"))}<select name="price">${[[-2, "LOREKEEPER.WhileAway.PriceDownThird"], [-1, "LOREKEEPER.WhileAway.PriceDownSixth"], [0, "LOREKEEPER.WhileAway.PriceSame"], [1, "LOREKEEPER.WhileAway.PriceUpSixth"], [2, "LOREKEEPER.WhileAway.PriceUpThird"]].map(([v, k]) => opt(v, t(k), it.price ?? raw.edit.price)).join("")}</select></label>`;
    if (it.kind === "ext" && raw.edit?.days) more += `<label>${e(t("LOREKEEPER.WhileAway.DaysField"))}<input type="number" name="days" min="1" max="60" value="${e(it.days ?? raw.edit.days)}" /></label>`;
    const got = await foundry.applications.api.DialogV2.prompt({
      window: { title: t("LOREKEEPER.WhileAway.ChangeTitle") }, classes: ["lorekeeper", "lk-away-dialog"],
      content: `<div class="lk-clock-form"><label>${e(t("LOREKEEPER.WhileAway.PlayersHear"))}<textarea name="say" rows="3" maxlength="400">${e(it.say)}</textarea></label>${more}</div>`,
      ok: { label: t("LOREKEEPER.WhileAway.ChangeSave"), callback: (ev, button) => {
        const el = button.form.elements;
        return { say: el.say?.value ?? "", delta: Number(el.delta?.value) || 0, effect: !!el.effect?.checked, price: el.price ? Number(el.price.value) : undefined, days: el.days ? Number(el.days.value) : undefined };
      } },
      rejectClose: false
    });
    if (!got) return false;
    return L.whileAwayPickNow(id, { pick: "change", ...got });
  };
  /** Change it: how long the party was away, by the world clock or the GM's word, and whether to move the world clock on too. */
  L.whileAwayHowLongDialog = async () => {
    const view = L.whileAwayView();
    if (!view || view.done || !view.mine) return false;
    const e = L.escape;
    const spans = L.AWAY_SPANS.map((d, i) => `<option value="${d}"${view.gap.typed && view.gap.days === d ? " selected" : ""}>${e(t(["LOREKEEPER.WhileAway.SpanFew", "LOREKEEPER.WhileAway.SpanWeek", "LOREKEEPER.WhileAway.SpanTwoWeeks", "LOREKEEPER.WhileAway.SpanMonth", "LOREKEEPER.WhileAway.SpanSeason"][i]))}</option>`).join("");
    const got = await foundry.applications.api.DialogV2.prompt({
      window: { title: t("LOREKEEPER.WhileAway.HowLongTitle") }, classes: ["lorekeeper", "lk-away-dialog"],
      content: `<div class="lk-clock-form"><label>${e(t("LOREKEEPER.WhileAway.HowLong"))}<select name="span"><option value="">${e(view.gap.known ? t("LOREKEEPER.WhileAway.ByClockOption", { n: view.gap.measured }) : t("LOREKEEPER.WhileAway.ByClockNone"))}</option>${spans}</select></label>`
        + `<label>${e(t("LOREKEEPER.WhileAway.OrDays"))}<input type="number" name="days" min="0" max="3650" value="" /></label>`
        + (view.gap.known ? `<label class="lk-clock-check"><input type="checkbox" name="advance" /> ${e(t("LOREKEEPER.WhileAway.Advance"))}</label><p class="hint">${e(t("LOREKEEPER.WhileAway.AdvanceHint"))}</p>` : "") + `</div>`,
      ok: { label: t("LOREKEEPER.WhileAway.ChangeSave"), callback: (ev, button) => {
        const el = button.form.elements;
        const typed = String(el.days?.value ?? "").trim();
        return { days: typed !== "" ? Number(typed) : el.span.value === "" ? null : Number(el.span.value), advance: !!el.advance?.checked };
      } },
      rejectClose: false
    });
    if (!got) return false;
    return L.whileAwaySetDaysNow(got.days, { advance: got.advance });
  };
  /** A press on the page: a pick, Change, Let all stand, or Change it. */
  L.whileAwayAct = async (what, data = {}) => {
    if (what === "pick") return L.whileAwayPickNow(data.id, { pick: L.AWAY_PICKS.includes(data.pick) ? data.pick : "stand" });
    if (what === "change") return L.whileAwayChangeDialog(data.id);
    if (what === "all") return L.whileAwayAllStandNow();
    if (what === "howLong") return L.whileAwayHowLongDialog();
    return false;
  };
  /**
   * Begin tonight pressed: the page written. Lorekeeper's changes in one save (all but those struck), each sibling's change it let
   * stand, changed or held back through its own apply, then the players' card kept for the Tell the table row. Settled for this
   * session either way. The active GM's only.
   */
  L.whileAwayBegin = async () => {
    if (!activeGM()) return null;
    const view = L.whileAwayView();
    if (!view || view.done) return null;
    const at = new Date().toISOString();
    const days = view.gap.days;
    const own = view.items.filter((x) => x.kind !== "ext");
    if (own.length) {
      await L.serial(async () => {
        const before = L.getRecord();
        const out = L.whileAwayApply(before, own, view.picks, { at, days, session: view.session });
        if (out.record !== before) { await L.saveRecord(out.record); L.refreshWeb?.(); L.refreshCorks?.(); L.refreshDossiers?.(); }
      });
    }
    for (const x of view.items.filter((i) => i.kind === "ext")) {
      const it = L.awayResolve(x, view.picks);
      if (it.pick === "strike" || !x.apply) continue;
      try { await x.apply({ pick: it.pick, held: it.pick === "hold", say: it.say, price: it.price, days: it.days }); } catch (err) { warn(`while you were away: ${x.id}`, err); }
    }
    const tell = L.whileAwayTelling(L.getRecord(), view.items, view.picks, { days, opening: awayOpening(view.seed), t });
    await set("whileAwayPage", { ...view.stored, state: "done", doneAt: at, count: view.items.length, days, tell });
    return tell;
  };
  /**
   * Between the nights: the telling the players get, kept in the Lore too (L.keepBetweenNight), the Lore made if the world has
   * none yet. Its page is written by the sync that follows a saved record. Never in a rehearsal, never with the setting off.
   */
  const keepBetween = async (page) => {
    if (L.rehearsing || L.setting("whileAwayLore") === false) return false;
    const days = Number.isFinite(Number(page.days)) ? Number(page.days) : L.awayGap({ worldFrom: Number(page.worldFrom), worldTo: Number(page.worldTo), perDay: awayPerDay(), setDays: page.setDays ?? null }).days;
    const entry = L.betweenNightEntry(page.tell, { session: page.session, days, at: page.doneAt ?? new Date().toISOString() });
    if (!entry) return false;
    try {
      await L.ensureLoreJournal?.();
      await L.serial(async () => { await L.saveRecord(L.keepBetweenNight(L.getRecord(), entry)); });
      return true;
    } catch (err) { warn("between the nights", err); return false; }
  };
  /** The players' card, once: the changes the GM let stand, in the narrator's voice (whispered to the GM in a rehearsal). */
  L.whileAwayPostCard = async () => {
    const page = L.setting("whileAwayPage") ?? {};
    if (!activeGM() || page.state !== "done" || !page.tell || page.posted) return false;
    const kept = await keepBetween(page);
    const tell = kept ? { ...page.tell, lore: t("LOREKEEPER.Between.CardLine") } : page.tell;
    await ChatMessage.create({ content: L.whileAwayCardHtml(tell), speaker: L.speaker?.() ?? {}, flags: { [L.ID]: { whileAway: true } }, ...(L.rehearsalWhisper?.() ?? {}) });
    await set("whileAwayPage", { ...page, posted: true });
    return true;
  };

  // ---- 1.16.0 (usability C3, the owner's B): Begin tonight, one window, a tick a thing, one button ----
  const { ApplicationV2: AppV2, HandlebarsApplicationMixin: HbsMixin } = foundry.applications.api;
  /** Lorekeeper's own rows: the clock, Previously, Last time at the board, the chapter. */
  const ownBeginRows = (away = null) => {
    const s = L.clockState?.() ?? {};
    const rows = [];
    const time = (ms) => { try { return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); } catch { return ""; } };
    if (s.phase === "running") rows.push({ id: "lk-clock", label: t("LOREKEEPER.Begin.ClockOn", { at: time(s.start) }), hint: t("LOREKEEPER.ClockSteer.Here", { on: L.clockConnected?.().length ?? 0, need: L.clockCfg?.().need ?? 0 }) });
    else rows.push({ id: "lk-clock", label: t("LOREKEEPER.Begin.Clock"), hint: t("LOREKEEPER.ClockSteer.Here", { on: L.clockConnected?.().length ?? 0, need: L.clockCfg?.().need ?? 0 }), run: () => L.clockStartNowNow?.({ quiet: true }) });
    // 1.19.2 (found live): Previously from here goes straight to its words, from the last recap or else the last session's start,
    // never the old chooser (whose "Since the last recap" was greyed out with none); the GM's Cancel is "not posted", never stuck.
    rows.push({ id: "lk-previously", label: t("LOREKEEPER.SessionClock.PostPreviously"), hint: t("LOREKEEPER.Begin.PreviouslyHint"), ask: true, run: async () => ((await L.postPreviouslyNow?.()) ? "done" : "skipped") });
    // 2026-11-27 (while you were away): the players' card, after Previously and before any sibling's; the page above is written
    // when Begin tonight is pressed, this row only tells.
    if (away && !away.done && away.mine && away.items?.length) rows.push({ id: "lk-away", label: t("LOREKEEPER.WhileAway.TellRow"), hint: t("LOREKEEPER.WhileAway.TellRowHint"), run: async () => ((await L.whileAwayPostCard()) ? "done" : "nothing") });
    // 1.19.2: nothing left at the board last time is "nothing to post", not a tick.
    if (L.setting("lastTimeCard") !== false) rows.push({ id: "lk-lasttime", label: t("LOREKEEPER.Begin.LastTime"), hint: t("LOREKEEPER.Begin.LastTimeHint"), run: async () => ((await L.postLastTime?.()) ? "done" : "nothing") });
    const chapter = L.currentChapter?.() ?? "";
    rows.push({ id: "lk-chapter", label: chapter ? t("LOREKEEPER.Begin.Chapter", { chapter }) : t("LOREKEEPER.Begin.NoChapter"), hint: L.chapterPin?.() ? t("LOREKEEPER.Begin.Pinned") : t("LOREKEEPER.Begin.FromScene") });
    return rows;
  };
  /** Ask the sibling modules for their rows (Hooks "lorekeeper.beginTonight"); each adds with begin.add(row). */
  L.beginTonightRows = (away = null) => {
    const added = [];
    const begin = { add: (row) => { if (row && typeof row === "object") added.push({ group: row.group ?? row.module ?? "", ...row }); } };
    try { Hooks.callAll("lorekeeper.beginTonight", begin); } catch (err) { warn("begin tonight: a module's rows", err); }
    return L.beginRows(ownBeginRows(away), added);
  };
  let beginWin = null;
  class LorekeeperBegin extends HbsMixin(AppV2) {
    static DEFAULT_OPTIONS = {
      id: "the-lorekeeper-begin", tag: "div", classes: ["lorekeeper", "lorekeeper-begin"],
      window: { title: "LOREKEEPER.Begin.Title", icon: "fa-solid fa-door-open", resizable: true },
      position: { width: 440, height: "auto" },
      actions: { begin: LorekeeperBegin.#onBegin, later: LorekeeperBegin.#onLater }
    };
    static PARTS = { body: { template: "modules/the-lorekeeper/templates/begin.hbs" } };
    rows = [];
    ticks = {};
    status = {};
    busy = false;
    away = null;
    async _prepareContext() {
      // 2026-11-27: the while-you-were-away page, at the top; its seed kept the first time it draws.
      try { this.away = L.whileAwayView?.() ?? null; if (this.away) await L.whileAwayKeep?.(this.away); } catch (err) { warn("begin tonight: while you were away", err); this.away = null; }
      if (!this.busy && !Object.keys(this.status).length) this.rows = L.beginTonightRows(this.away);
      const word = (st) => (st ? t(`LOREKEEPER.EndThree.${st}`) : "");
      return { n: L.sessionNumberNow?.() ?? "", busy: this.busy, ran: Object.keys(this.status).length > 0, awayHtml: this.away ? L.whileAwayHtml(this.away, { t }) : "",
        groups: L.beginGroups(this.rows).map((g) => ({ group: g.group === "Lorekeeper" ? "Lorekeeper" : g.group, rows: g.rows.map((r) => ({ ...r, checked: this.ticks[r.id] ?? r.ticked, canTick: !!r.run, state: this.status[r.id] ?? "", stateWord: word(this.status[r.id]) })) })) };
    }
    /** 1.23.0 (the Scroll): the window unrolls and its rows ink in, the first time it draws and never on a redraw. */
    unrolled = false;
    _onRender() {
      for (const box of this.element?.querySelectorAll?.("input[data-begin]") ?? []) box.addEventListener("change", () => { this.ticks[box.dataset.begin] = box.checked; });
      // The page's buttons: a pick, Change, Let all stand, Change it; none once the night has begun.
      for (const el of this.element?.querySelectorAll?.("[data-lk-away]") ?? []) el.addEventListener("click", (ev) => {
        ev.preventDefault();
        if (this.busy || Object.keys(this.status).length) return;
        L.whileAwayAct(el.dataset.lkAway, { ...el.dataset }).then(() => this.render()).catch((err) => warn("begin tonight: while you were away", err));
      });
      if (!this.unrolled) { this.unrolled = true; try { L.scrollOpen?.(this.element); } catch (err) { warn("begin tonight: unroll", err); } }
    }
    static async #onBegin() {
      if (this.busy) return;
      this.busy = true;
      const todo = this.rows.filter((r) => r.run && (this.ticks[r.id] ?? r.ticked));
      for (const r of todo) this.status[r.id] = "waiting";
      await this.render();
      // 2026-11-27: the while-you-were-away page written first, so its card is ready for its row.
      try { await L.whileAwayBegin?.(); } catch (err) { warn("begin tonight: while you were away", err); }
      // The greeting above the chat box is answered by this window.
      try { const s = L.clockState?.(); if (s && L.clockGreeting?.(s)) await game.settings.set(L.ID, "sessionClockState", L.clockGreeted(s)); } catch (err) { warn("begin tonight: greeting", err); }
      for (const r of todo) {
        // A row that waits on the GM (Previously's words) says so, rather than "writing".
        this.status[r.id] = r.ask ? "asking" : "running"; this.render();
        try { this.status[r.id] = L.beginRowState(await r.run()); } catch (err) { warn(`begin tonight: ${r.id}`, err); this.status[r.id] = "failed"; }
        this.render();
      }
      this.busy = false;
      const ok = todo.filter((r) => this.status[r.id] === "done" || this.status[r.id] === "nothing").length;
      ui.notifications?.info?.(t("LOREKEEPER.Begin.Done", { n: ok, of: todo.length }));
      await this.render();
    }
    static #onLater() { this.close(); }
  }
  /** Open Begin tonight (GM). Fresh rows each time it opens. */
  L.openBeginTonight = () => {
    if (!game.user?.isGM) return null;
    if (beginWin?.busy) { beginWin.render({ force: true }); return beginWin; }
    beginWin = new LorekeeperBegin();
    beginWin.render({ force: true });
    return beginWin;
  };
  /** The demo (1.23.0): Begin tonight opened afresh so it unrolls again. Nothing runs until its button is pressed. GM only. */
  L.demoBeginTonight = () => {
    if (!game.user?.isGM) return null;
    if (beginWin?.busy) return null;
    const open = () => L.openBeginTonight();
    if (beginWin?.rendered) { Promise.resolve(beginWin.close({ animate: false })).then(open).catch((err) => warn("begin tonight: demo", err)); return beginWin; }
    return open();
  };
  /** A session has begun (the clock, or Start now): on the active GM, Begin tonight opens in place of the cards that came one by one. */
  L.sessionBegun = async () => {
    if (!activeGM()) return null;
    if (L.setting("beginTonight") === false) { try { await L.postLastTime?.(); } catch (err) { warn("last time at the board", err); } return null; }
    return L.openBeginTonight();
  };

  // ---- hooks ----
  Hooks.on("createChatMessage", (message) => { try { const id = message?.author?.id ?? message?.user?.id ?? message?.user; if (id && !game.users?.get?.(id)?.isGM) acted(id); } catch (err) { warn("quiet nudge", err); } });
  Hooks.on("userConnected", (user, connected) => {
    if (!connected || user?.isGM) return;
    acted(user.id);
    if (sessionOn()) L.markSeen([user.id]).catch((err) => warn("who came", err));
    // The letter a moment after they arrive, so it lands under whatever greets them.
    setTimeout(() => L.awayFor(user.id).catch((err) => warn("catch-up", err)), 5000);
  });
  Hooks.once("ready", () => {
    try { game.socket?.on?.(`module.${L.ID}`, (data, senderId) => L.onMomentSocket(data, senderId)); } catch (err) { warn("moment of the night", err); }
    if (!game.user?.isGM) return;
    for (const u of game.users?.contents ?? []) if (u.active && !u.isGM) acted(u.id);
    setInterval(() => {
      if (sessionOn()) L.markSeen(L.clockConnected?.() ?? []).catch((err) => warn("who came", err));
      L.quietCheck().catch((err) => warn("quiet nudge", err));
      closeOld().catch((err) => warn("moment of the night", err));
    }, 60000);
  });
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/night-end-world.js");
