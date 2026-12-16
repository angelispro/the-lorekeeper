globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The Timeline window: one dated line of everything that befell every face.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
  let instance = null;

  const localDate = (at) => { const d = new Date(at ?? ""); return Number.isFinite(d.getTime()) ? d.toLocaleDateString() : ""; };

  class LorekeeperTimeline extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-lorekeeper-timeline", tag: "div", classes: ["lorekeeper", "lorekeeper-timeline"],
      window: { title: "LOREKEEPER.Happened.Title", icon: "fa-solid fa-timeline", resizable: true },
      position: { width: 620, height: 560 },
      actions: { open: LorekeeperTimeline.#onOpen, older: LorekeeperTimeline.#onOlder, newer: LorekeeperTimeline.#onNewer, toJournal: LorekeeperTimeline.#onToJournal,
        // What happened (0.95.0): one timeline narrowed by face, Previously posted from it, the sessions a button away.
        recap: () => L.postRecap?.(), sessions: () => L.openSessions?.(),
        // The ribbon of nights (1.24.0): the same window drawn as one line of nights; a bead narrows the list to its night.
        view: LorekeeperTimeline.#onView, night: LorekeeperTimeline.#onNight, allNights: LorekeeperTimeline.#onAllNights }
    };
    static PARTS = { body: { template: "modules/the-lorekeeper/templates/timeline.hbs" } };

    chapter = "";
    face = "";
    view = "list";
    day = "";
    ribbonShown = false;
    page = 0;
    since = 0;
    static PAGE = 100;

    async _prepareContext() {
      const isGM = !!game.user?.isGM;
      const record = L.getRecord();
      const every = L.timelineModel(record, { isGM, chapter: isGM ? this.chapter || null : null, t, viewerId: game.user?.id ?? null });
      // The faces it holds, for the Face filter (0.95.0); one picked keeps only its lines.
      const faces = [...new Map(every.map((r) => [r.key, r.name])).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
      if (this.face && !faces.some(([k]) => k === this.face)) this.face = "";
      const faced = this.face ? every.filter((r) => r.key === this.face) : every;
      const all = this.day ? faced.filter((r) => L.rowDay(r) === this.day) : faced;
      const party = L.partyCharacters?.() ?? [];
      const dayWords = (day) => { const d = new Date(`${day}T12:00:00`); return Number.isFinite(d.getTime()) ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : day; };
      const ribbon = this.view === "ribbon" ? L.ribbonModel(record, { isGM, viewerId: game.user?.id ?? null, characters: party.map((c) => ({ id: c.id, name: c.name })),
        tally: L.bazaarKills?.() ?? [], foe: t("LOREKEEPER.Deeds.Foe"), t, dateOf: dayWords }) : null;
      const paged = L.timelinePage(all, { page: this.page, size: LorekeeperTimeline.PAGE });
      this.page = paged.page;
      const dates = L.dateCtx(record, { t });
      const rows = L.timelineRows(paged.rows, record, { isGM, dates, t }).map((r) => ({ ...r, isNew: L.storyIsNew(r.at, this.since) }));
      const chapters = isGM ? L.timelineChapters(record).map((c) => ({ value: c, label: c, selected: c === this.chapter })) : [];
      return { isGM, rows, chapters, hasRows: rows.length > 0, count: all.length, paged, showPaging: paged.pages > 1,
        isRibbon: this.view === "ribbon", ribbon, hasNights: (ribbon?.nights?.length ?? 0) > 0, day: this.day, dayLabel: this.day ? dayWords(this.day) : "",
        faces: faces.map(([value, label]) => ({ value, label, selected: value === this.face })) };
    }

    _onRender(context, options) {
      // What happened (0.155.0): the first rows settle in, and what is new since this person last looked inks itself, once.
      if (options?.isFirstRender) {
        L.settleRows(this.element, ".lk-timeline-row");
        [...(this.element?.querySelectorAll?.(".lk-timeline-row.lk-new .lk-timeline-text") ?? [])].slice(0, 6).forEach((el, i) => L.inkWords(el, { wait: 180 + i * 90 }));
      }
      // The ribbon opens on tonight (its right end), and draws itself once: the line, then the pins.
      const track = this.element?.querySelector?.(".lk-ribbon");
      if (track) {
        track.scrollLeft = track.scrollWidth;
        if (!this.ribbonShown && !L.motionCalm?.()) { track.classList.add("lk-ribbon-go"); setTimeout(() => track.classList.remove("lk-ribbon-go"), 2400); }
        this.ribbonShown = true;
      }
      this.element?.querySelector?.(".lk-timeline-chapter")?.addEventListener("change", (ev) => { this.chapter = ev.target.value; this.page = 0; this.render(); });
      this.element?.querySelector?.(".lk-timeline-face")?.addEventListener("change", (ev) => { this.face = ev.target.value; this.page = 0; this.render(); });
    }

    static #onOpen(event, target) {
      const key = target?.dataset?.key;
      if (key) L.openDossier?.({ key });
    }
    static #onView() { this.view = this.view === "ribbon" ? "list" : "ribbon"; this.render(); }
    static #onNight(event, target) { this.day = target?.dataset?.day ?? ""; this.view = "list"; this.page = 0; this.render(); }
    static #onAllNights() { this.day = ""; this.page = 0; this.render(); }
    static #onOlder() { this.page += 1; this.render(); }
    static #onNewer() { this.page = Math.max(0, this.page - 1); this.render(); }
    static async #onToJournal() { await L.timelineToJournal?.({ chapter: this.chapter }); }
  }
  L.Timeline = LorekeeperTimeline;

  L.openTimeline = () => { instance ??= new LorekeeperTimeline(); if (!instance.rendered) instance.since = L.storySeenTake("timeline"); instance.render({ force: true }); return instance; };
  L.refreshTimeline = () => { if (instance?.rendered) instance.render(); L.refreshSessions?.(); };

  /** The Sessions window (0.74.0): one card a session from the GM's notes, newest first. */
  let sessions = null;
  class LorekeeperSessions extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-lorekeeper-sessions", tag: "div", classes: ["lorekeeper", "lorekeeper-sessions"],
      window: { title: "LOREKEEPER.Sessions.Title", icon: "fa-solid fa-book-open", resizable: true },
      position: { width: 560, height: 600 },
      actions: { open: LorekeeperSessions.#onOpen, view: LorekeeperSessions.#onView, pick: LorekeeperSessions.#onPick, sagaEnd: LorekeeperSessions.#onSagaEnd, sagaSession: LorekeeperSessions.#onSagaSession, rollsNight: LorekeeperSessions.#onRollsNight, recapTables: LorekeeperSessions.#onRecapTables, lastTime: LorekeeperSessions.#onLastTime,
        deedMenu: LorekeeperSessions.#onDeedMenu, deedStrike: LorekeeperSessions.#onDeedStrike, deedBack: LorekeeperSessions.#onDeedBack, deedMove: LorekeeperSessions.#onDeedMove }
    };
    static PARTS = { body: { template: "modules/the-lorekeeper/templates/sessions.hbs" } };

    // Sessions or Deeds (0.75.0), and the deeds a clicked count stands for.
    view = "sessions";
    pick = null;
    // The kill whose fix menu is open, by its refs (0.85.0).
    menu = null;

    async _prepareContext() {
      const isGM = !!game.user?.isGM;
      const record = L.getRecord();
      const tabs = [["sessions", "LOREKEEPER.Sessions.View.sessions"], ["deeds", "LOREKEEPER.Sessions.View.deeds"]].map(([id, key]) => ({ id, label: t(key), active: this.view === id }));
      // End the session and Rolls of the Night (0.82.0): the GM's, above either view.
      const saga = isGM && L.sagaNextLine ? { next: L.sagaNextLine() } : null;
      if (this.view === "deeds") {
        const party = L.partyCharacters?.() ?? [];
        // The Grand Bazaar's kills beside the Deeds (0.85.0): the tally is the Lorekeeper's to show since its 0.142.0.
        const model = L.deedsModel(record, { isGM, viewerId: game.user?.id ?? null, characters: party.map((c) => ({ id: c.id, name: c.name })), foe: t("LOREKEEPER.Deeds.Foe"), tally: L.bazaarKills() });
        const day = (at) => { const d = new Date(at ?? ""); return Number.isFinite(d.getTime()) ? d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : ""; };
        const pick = this.pick;
        const items = model.items.filter((x) => !pick || (x.char === pick.char && x.kind === pick.kind)).slice(0, 200)
          .map((x) => {
            const refKey = x.refs.join(",");
            const fixable = isGM && x.kind === "kill" && x.refs.length > 0;
            return { ...x, kindLabel: t(ONE_DEED[x.kind] ?? ONE_DEED.crit), when: [x.session, day(x.at)].filter(Boolean).join(", "), caught: x.source === "play", heard: x.source === "heard",
              refKey, fixable, menuOpen: fixable && !x.struck && this.menu === refKey, moveTo: fixable ? party.filter((c) => c.id !== x.char).map((c) => ({ id: c.id, name: c.name })) : [] };
          });
        const rows = model.rows.map((r) => ({ ...r, cells: L.DEED_KINDS.map((k) => ({ kind: k, n: r.counts[k], picked: pick?.char === r.id && pick?.kind === k })) }));
        return { isGM, tabs, saga, deeds: true, rows, items, kinds: L.DEED_KINDS.map((k) => ({ kind: k, label: t(`LOREKEEPER.Deeds.Kind.${k}`) })), hasDeeds: model.items.length > 0, picked: !!pick };
      }
      // The notes' own date: the world's count of sessions played is not the notes' numbering (found live: "the 14th session").
      const day = (at) => { const d = new Date(at ?? ""); return Number.isFinite(d.getTime()) ? d.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }) : ""; };
      const names = new Map((game.actors?.contents ?? []).map((a) => [a.id, a.name]));
      const list = L.sessionsModel(record, { isGM, viewerId: game.user?.id ?? null, charName: (id) => names.get(id) ?? "" })
        .map((x) => ({ ...x, when: day(x.at) }));
      // Write or rewrite each session's saga (0.83.0): the GM's, beside End the session.
      if (isGM && L.sagaPageFor && L.sagaSessionSpans) {
        const spans = L.sagaSessionSpans(record, Date.now());
        for (const x of list) x.sagaLabel = t(L.sagaPageFor(x.key, spans) ? "LOREKEEPER.Saga.RewriteSession" : "LOREKEEPER.Saga.WriteSession");
      }
      return { isGM, tabs, saga, sessions: list, hasSessions: list.length > 0 };
    }

    static #onOpen(event, target) {
      const key = target?.dataset?.key;
      if (key) L.openDossier?.({ key });
    }
    static #onView(event, target) { this.view = target?.dataset?.view === "deeds" ? "deeds" : "sessions"; this.pick = null; this.render(); }
    static #onSagaEnd() { L.openSagaEnd?.(); }
    static async #onSagaSession(event, target) {
      const key = target?.dataset?.key;
      if (!key) return;
      target.disabled = true;
      try { const page = await L.writeSessionSaga?.(key); if (page) L.openPage?.(page); } catch (err) { console.warn(`${L.ID} | the session's saga`, err); }
      finally { target.disabled = false; this.render(); }
    }
    static async #onRollsNight(event, target) {
      if (target) target.disabled = true;
      try { await L.postRollsOfTheNight?.(); } catch (err) { console.warn(`${L.ID} | rolls of the night`, err); } finally { if (target) target.disabled = false; }
    }
    /** 1.59.0: the last night's table rolls to the clipboard, for the weekly recap. */
    static async #onRecapTables(event, target) {
      if (target) target.disabled = true;
      try { await L.copyTablesForRecap?.(); } catch (err) { console.warn(`${L.ID} | table rolls for the recap`, err); } finally { if (target) target.disabled = false; }
    }
    /** Last time at the board by hand (0.109.1): with the session clock off, or whenever the GM wants it said again. */
    static async #onLastTime(event, target) {
      if (target) target.disabled = true;
      try { if (!(await L.postLastTime?.({ manual: true }))) ui.notifications?.info?.(t("LOREKEEPER.LastTime.Nothing")); }
      catch (err) { console.warn(`${L.ID} | last time at the board`, err); } finally { if (target) target.disabled = false; }
    }
    static #onDeedMenu(event, target) { const refs = target?.dataset?.refs ?? null; this.menu = refs && this.menu !== refs ? refs : null; this.render(); }
    static async #onDeedStrike(event, target) { this.menu = null; await L.fixDeedNow(target?.dataset?.refs, { strike: true }); }
    static async #onDeedBack(event, target) { this.menu = null; await L.fixDeedNow(target?.dataset?.refs, { strike: false }); }
    static async #onDeedMove(event, target) { this.menu = null; await L.fixDeedNow(target?.dataset?.refs, { to: target?.dataset?.to }); }

    _onRender() {
      // The fix menu closes on a click anywhere else in the window, or on Escape.
      // Wired once: the window keeps its element from one render to the next.
      if (this.element && !this.fixWired) {
        this.fixWired = true;
        const close = () => { if (this.menu) { this.menu = null; this.render(); } };
        this.element.addEventListener("click", (ev) => { if (this.menu && !ev.target?.closest?.(".lk-deed-fix")) close(); });
        this.element.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && this.menu) { ev.stopPropagation(); close(); } });
      }
      this.element?.querySelector?.(".lk-deed-menu button")?.focus?.();
    }

    static #onPick(event, target) {
      const { char, kind } = target?.dataset ?? {};
      this.pick = !char || (this.pick?.char === char && this.pick?.kind === kind) ? null : { char, kind };
      this.render();
    }
  }
  L.Sessions = LorekeeperSessions;

  /** Every kill the Grand Bazaar keeps, for the Deeds; none when it is off or reads none. */
  L.bazaarKills = () => {
    const api = L.bazaarSagaApi?.();
    if (!api) return [];
    try { return api.sagaRecords({ since: 0, until: Date.now() })?.kills ?? []; } catch (err) { console.warn(`${L.ID} | Angel's Emporium's kills`, err); return []; }
  };
  /**
   * Fix a kill from the Deeds (0.85.0): the GM's. Kept in the record (L.fixDeed), its Deeds and Grand Bazaar kills together;
   * a move is also handed to the Bazaar (api.tallyMove, sagaApi 2), so its own log names the new hero. A strike is never
   * handed over: the Bazaar's tallyStrike cuts the kill for good, and a struck kill can be put back.
   */
  L.fixDeedNow = async (refKey, change = {}) => {
    if (!game.user?.isGM || !refKey) return false;
    const refs = String(refKey).split(",").filter(Boolean);
    const to = change.to ? game.actors?.get?.(change.to) : null;
    if (change.to && !to) return false;
    try {
      await L.serial(async () => { const before = L.getRecord(); await L.saveRecord(L.fixDeed(before, refs, { ...change, toName: to?.name ?? "" })); });
      const api = L.bazaarSagaApi?.();
      if (to && typeof api?.tallyMove === "function") {
        for (const r of refs.filter((x) => x.startsWith("gb:"))) await api.tallyMove(r.slice(3), to.uuid);
      }
      L.refreshSessions?.();
      return true;
    } catch (err) {
      console.warn(`${L.ID} | fixing a kill`, err);
      ui.notifications?.warn?.(t("LOREKEEPER.Deeds.FixFailed"));
      return false;
    }
  };
  /**
   * 1.59.0, Copy table rolls: the last night's table rolls (those marked Happened) go to the clipboard under an ON THE TABLES
   * heading, to paste in when asking for the weekly recap. The GM's. Returns the lines copied.
   */
  L.copyTablesForRecap = async () => {
    if (!game.user?.isGM) return [];
    const out = L.tablesForRecap(L.getRecord(), { t });
    if (!out.lines.length) { ui.notifications?.info?.(t("LOREKEEPER.RecapTables.None")); return []; }
    const when = new Date(out.at).toLocaleDateString(game.i18n?.lang || undefined, { month: "long", day: "numeric" });
    try { await game.clipboard.copyPlainText(out.text); ui.notifications?.info?.(t("LOREKEEPER.RecapTables.Copied", { n: out.lines.length, when })); }
    catch (err) { console.warn(`${L.ID} | copying the table rolls`, err); console.log(out.text); ui.notifications?.warn?.(t("LOREKEEPER.RecapTables.Failed")); }
    return out.lines;
  };
  L.openSessions = () => { sessions ??= new LorekeeperSessions(); sessions.render({ force: true }); return sessions; };
  L.refreshSessions = () => { if (sessions?.rendered) sessions.render(); };

  // ---- Deeds caught in play (0.75.0) ----
  // The active GM's client writes them: a player character's critical or natural 1 on an attack, a save, a check or a death save;
  // the blow that drops a creature to 0 (its last attacker, within two minutes); a character dropping to 0, or dying.
  const writer = () => !!game.user?.isGM && (!game.users?.activeGM || game.users.activeGM.isSelf);
  const pcOf = (actor) => (actor?.type === "character" && actor.hasPlayerOwner ? actor : null);
  const midi = () => !!game.modules?.get?.("midi-qol")?.active;
  // One deed's badge: "crit", not the tally's "Crits" (found live).
  const ONE_DEED = { crit: "LOREKEEPER.Deeds.One.crit", fumble: "LOREKEEPER.Deeds.One.fumble", kill: "LOREKEEPER.Deeds.One.kill", fell: "LOREKEEPER.Deeds.One.fell", gift: "LOREKEEPER.Deeds.One.gift" };
  const ROLL_WORDS = { save: "LOREKEEPER.Deeds.Roll.save", death: "LOREKEEPER.Deeds.Roll.death", skill: "LOREKEEPER.Deeds.Roll.skill", tool: "LOREKEEPER.Deeds.Roll.tool" };
  const lastHit = new Map();
  const hpSeen = new Map();
  let queue = [], timer = null;
  const flush = () => {
    timer = null;
    const batch = queue; queue = [];
    if (!batch.length) return;
    L.serial(async () => { const before = L.getRecord(); const next = L.addPlayDeeds(before, batch); if (next !== before) await L.saveRecord(next); })
      .then(() => L.refreshSessions?.()).catch((err) => console.warn(`${L.ID} | deeds`, err));
  };
  const push = (deed) => {
    // A rehearsal's throwaway fight is no deed of the campaign's, nor a saga's (0.82.0 review).
    if (L.rehearsing) return;
    const at = new Date().toISOString();
    const local = new Date();
    const day = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(local.getDate()).padStart(2, "0")}`;
    queue.push({ at, day, ...deed });
    timer ??= setTimeout(flush, 3000);
  };
  const targetOf = (actor, name = null) => {
    if (!actor) return name ? { key: null, name } : null;
    const key = L.faceKeyOf?.(actor);
    return key && L.getRecord().subjects?.[key] ? { key, name: null } : { key: null, name: name ?? actor.name ?? null };
  };
  const hitBy = (target, pc) => { if (target && pc) lastHit.set(target, { char: pc.id, at: Date.now() }); };
  L.onDeedAttack = (workflow) => {
    if (!writer()) return;
    const pc = pcOf(workflow?.actor);
    if (!pc) return;
    const targets = [...(workflow.hitTargets ?? workflow.targets ?? [])];
    for (const tk of targets) hitBy(tk?.actor?.uuid, pc);
    // 0.127.0 (review): an attack rolled privately or blind is no crit or fumble of the table's; its card or roll says so.
    const card = game.messages?.get?.(workflow.itemCardId) ?? null;
    if (card?.blind || (card?.whisper?.length ?? 0) > 0 || ["gmroll", "blindroll", "selfroll"].includes(workflow.attackRoll?.options?.rollMode)) return;
    const first = targets[0]?.actor ?? null;
    const ref = `midi:${workflow.id ?? workflow.uuid ?? ""}:${workflow.attackRoll?.total ?? ""}`;
    const what = workflow.item?.name ?? "";
    if (workflow.isCritical) push({ kind: "crit", char: pc.id, target: targetOf(first, targets[0]?.name), what, ref: `${ref}:crit` });
    if (workflow.isFumble) push({ kind: "fumble", char: pc.id, target: targetOf(first, targets[0]?.name), what, ref: `${ref}:fumble` });
  };
  /**
   * The Second Throw's result card (0.137.0): a hero spent Inspiration so another could throw again. A gift of the spender's,
   * to the roller, named by the roll; the GM's own free throw is no one's gift.
   */
  L.giftDeedOf = (result, { pcOf: pc = pcOf, actors = null } = {}) => {
    if (!result?.offerId || result.free || !result.spenderActorId) return null;
    const spender = pc(actors?.get?.(result.spenderActorId) ?? null);
    if (!spender) return null;
    const roller = result.rollerActorId ? actors?.get?.(result.rollerActorId) ?? null : null;
    return { kind: "gift", char: spender.id, target: targetOf(roller, result.rollerName || null), what: result.what ?? "", won: result.success === true, ref: `st:${result.offerId}` };
  };
  /** The offer whose Inspiration the GM just returned on The Second Throw's card (0.139.0), else null. Pure. */
  L.returnedOfferOf = (message, change) => (foundry.utils.getProperty(change ?? {}, "flags.the-second-throw.returned") === true ? message?.flags?.["the-second-throw"]?.result?.offerId ?? null : null);
  /** A returned gift is struck: one still waiting to be written is dropped, one written is struck in the record. */
  L.onDeedReturned = (message, change) => {
    if (!writer()) return;
    const offerId = L.returnedOfferOf(message, change);
    if (!offerId) return;
    queue = queue.filter((d) => d.ref !== `st:${offerId}`);
    L.serial(async () => { const before = L.getRecord(); const next = L.strikeGift(before, offerId); if (next !== before) await L.saveRecord(next); })
      .then(() => L.refreshSessions?.()).catch((err) => console.warn(`${L.ID} | deeds`, err));
  };
  /**
   * Inspiration's seal : on The Second Throw's result card a hero paid for, a small gold
   * "Inspired" seal by the name of the one given the throw; null for the GM's free throw or one whose Inspiration was returned. Pure.
   */
  L.inspiredOf = (message) => {
    const f = message?.flags?.["the-second-throw"], r = f?.result;
    if (!r?.offerId || r.free || !r.spenderActorId || f.returned) return null;
    return { name: r.rollerName || r.spenderName || "", offerId: r.offerId };
  };
  // Lands once on this screen: a card made under 4 s ago, seen here for the first time, with motion on; else it simply stands.
  const sealed = new Set();
  L.sealInspired = (message, html, { now = Date.now() } = {}) => {
    const who = L.inspiredOf(message), card = html?.querySelector?.(".st-card.st-result");
    if (!who || !card || card.querySelector(".lk-inspired")) return null;
    const lands = !sealed.has(message.id) && now - (Number(message.timestamp) || 0) < 4000 && !L.motionCalm?.() && L.setting?.("moments") !== false;
    sealed.add(message.id);
    const seal = document.createElement("span");
    seal.className = `lk-inspired${lands ? " lk-inspired-lands" : ""}`;
    seal.textContent = t("LOREKEEPER.InkMoment.Inspired");
    seal.title = t("LOREKEEPER.InkMoment.InspiredFor", { name: who.name });
    (card.querySelector(".st-arrow") ?? card.querySelector(".st-head") ?? card).append(seal);
    return { lands };
  };
  L.onDeedMessage = (message) => {
    if (!writer()) return;
    const gift = message?.flags?.["the-second-throw"]?.result;
    if (gift) { const deed = L.giftDeedOf(gift, { actors: game.actors }); if (deed) push(deed); return; }
    const read = L.dnd5eMessage(message);
    const type = read.rollType;
    if (!type) return;
    const actor = ChatMessage.getSpeakerActor?.(message.speaker) ?? null;
    const pc = pcOf(actor);
    if (!pc) return;
    const targets = read.targets;
    if (type === "attack" || type === "damage") for (const x of targets) hitBy(x?.uuid, pc);
    // 0.127.0 (review): a blind or whispered roll is no crit or fumble of the table's (the Saga's dice and Fate lines would tell it); who hit the foe still counts, as the kill is seen.
    if (message?.blind || (message?.whisper?.length ?? 0) > 0) return;
    // midi reports its attacks itself (its merged card is changed after it is made).
    if (type === "damage" || (type === "attack" && midi())) return;
    const roll = (message.rolls ?? []).find((r) => (r.dice ?? []).some((d) => d.faces === 20));
    if (!roll) return;
    const die = roll.dice.find((d) => d.faces === 20);
    const crit = roll.isCritical ?? die?.total === 20, fumble = roll.isFumble ?? die?.total === 1;
    const what = type === "attack" ? (message.flavor ?? "").split(" - ")[0] : t(ROLL_WORDS[type] ?? "LOREKEEPER.Deeds.Roll.check");
    const target = type === "attack" ? targetOf(fromUuidSync?.(targets[0]?.uuid ?? "") ?? null, targets[0]?.name) : null;
    if (crit) push({ kind: "crit", char: pc.id, target, what, ref: `msg:${message.id}:crit` });
    if (fumble) push({ kind: "fumble", char: pc.id, target, what, ref: `msg:${message.id}:fumble` });
  };
  L.onDeedActor = (actor, change) => {
    if (!writer()) return;
    const hp = foundry.utils.getProperty(change ?? {}, "system.attributes.hp.value");
    const fail = foundry.utils.getProperty(change ?? {}, "system.attributes.death.failure");
    const id = actor?.uuid;
    if (hp !== undefined) {
      const was = hpSeen.get(id);
      hpSeen.set(id, hp);
      if (hp <= 0 && was !== 0) {
        const pc = pcOf(actor);
        if (pc) push({ kind: "fell", char: pc.id, target: null, what: "", ref: `fell:${id}:${Date.now()}` });
        else {
          const hit = lastHit.get(id);
          if (hit && Date.now() - hit.at < 120000) push({ kind: "kill", char: hit.char, target: targetOf(actor, actor.token?.name ?? actor.name), what: "", ref: `kill:${id}:${Date.now()}` });
        }
      }
    }
    if (fail === 3 && pcOf(actor)) push({ kind: "fell", char: actor.id, target: null, what: t("LOREKEEPER.Deeds.Died"), died: true, ref: `died:${id}:${Date.now()}` });
  };
  Hooks.on("midi-qol.AttackRollComplete", (wf) => { try { L.onDeedAttack(wf); } catch (err) { console.warn(`${L.ID} | deeds`, err); } });
  Hooks.on("createChatMessage", (m) => { try { L.onDeedMessage(m); } catch (err) { console.warn(`${L.ID} | deeds`, err); } });
  Hooks.on("renderChatMessageHTML", (m, html) => { try { L.sealInspired(m, html); } catch (err) { console.warn(`${L.ID} | inspired seal`, err); } });
  Hooks.on("updateChatMessage", (m, c) => { try { L.onDeedReturned(m, c); } catch (err) { console.warn(`${L.ID} | deeds`, err); } });
  Hooks.on("updateActor", (a, c) => { try { L.onDeedActor(a, c); } catch (err) { console.warn(`${L.ID} | deeds`, err); } });
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/timeline.js");
