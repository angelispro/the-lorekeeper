globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The mystery board, world side: the window, the questions' writes, the
// reveal when one is answered.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const warn = (what, err) => console.warn(`${L.ID} | ${what}`, err);
  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

  /** Anyone may pin a question; a player's is visible to players, the GM's starts hidden unless said otherwise. */
  L.askQuestionNow = ({ text, faces = [], visible = null } = {}) => L.serial(async () => {
    const isGM = !!game.user?.isGM;
    const next = L.addQuestion(L.getRecord(), { text, by: game.user?.id ?? null, at: new Date().toISOString(), faces, visible: visible ?? !isGM });
    if (next === L.getRecord()) return null;
    if (isGM) await L.saveRecord(next);
    else if (!(await L.sendQuestion(next.questions.at(-1)))) return null;
    return next.questions.at(-1);
  });

  /** A player's question travels to the GM's client, which alone writes the record. False when no GM is there to keep it (0.127.0, review). */
  L.sendQuestion = async (question) => {
    if (L.noGMHere()) return false;
    try { L.sendToGM({ type: "question", question }); } catch (err) { warn("could not send the question", err); }
    ui.notifications?.info?.(t("LOREKEEPER.Board.Pinned"));
    return true;
  };
  L.onQuestionSocket = (data, senderId = null) => {
    if (data?.type !== "question" || !game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf) || !L.gmHeard(data, senderId)) return;
    const q = data.question ?? {};
    // From the one who sent it (player audit).
    L.serial(async () => { await L.saveRecord(L.addQuestion(L.getRecord(), { text: String(q.text ?? "").slice(0, 500), by: senderId ?? q.by, at: q.at, faces: [], visible: true })); }).catch((err) => warn("question", err));
  };

  /** The GM answers: the record, a public line when the question is visible, and a What befell line on each face threaded to it. */
  L.resolveQuestionNow = (id, { answer, truth }) => L.serial(async () => {
    if (!game.user?.isGM) return null;
    const next = L.resolveQuestion(L.getRecord(), id, { answer, truth, at: new Date().toISOString(), by: game.user.id });
    await L.saveRecord(next);
    const q = (next.questions ?? []).find((x) => x.id === id);
    if (!q) return null;
    const line = L.resolveLine(q, { t });
    try { await ChatMessage.create({ content: `<div class="lk-whisper lk-board"><p class="lk-opener">${L.escape(line)}</p></div>`, speaker: L.speaker(), whisper: q.visible ? [] : (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id), flags: { [L.ID]: { board: true } } }); } catch (err) { warn("board line", err); }
    for (const key of q.faces) { const subject = L.subjectOfKey?.(key); if (subject) { try { await L.addBefellEntryNow(subject, line); } catch (err) { warn("board befell", err); } } }
    return q;
  });
  /** A What befell line written outside the serial chain's own act (resolveQuestionNow already holds it). */
  L.addBefellEntryNow = async (subject, text) => {
    const stamp = L.stampDate();
    const record = L.addBefellEntry(L.getRecord(), subject, { text, at: stamp.at, gameDate: stamp.gameDate, by: game.user?.id ?? null });
    await L.saveRecord(record);
    try { await L.syncSubject(record, subject.key); } catch (err) { warn("could not write The Lore", err); }
  };

  // The answered questions this client has shown, kept per world in its storySeen (ink moments): a first look sees them all, quietly.
  let answersInked;
  const landing = new Map();
  const answersKey = () => `${game.world?.id ?? "world"}.answersInked`;
  /** Of these answered questions, the ones this screen never showed answered; all seen from now on. */
  L.boardInkTake = (ids) => {
    if (answersInked === undefined) { const was = L.setting?.("storySeen")?.[answersKey()]; answersInked = Array.isArray(was) ? was : null; }
    const first = answersInked === null, { fresh, seen } = L.inkSeenTake(answersInked, ids);
    answersInked = seen;
    if (first || fresh.length) Promise.resolve(game.settings?.set?.(L.ID, "storySeen", { ...(L.setting?.("storySeen") ?? {}), [answersKey()]: seen })).catch((err) => warn("ink seen", err));
    return fresh;
  };
  L.boardInkReset = () => { answersInked = undefined; };

  let instance = null;
  class LorekeeperBoard extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-lorekeeper-board", tag: "div", classes: ["lorekeeper", "lorekeeper-board"],
      // 0.130.0 (findability): the Questions board, never mixed up with the Pinboard.
      window: { title: "LOREKEEPER.Board.QuestionsTitle", icon: "fa-solid fa-thumbtack", resizable: true },
      position: { width: 620, height: 560 },
      actions: { ask: LorekeeperBoard.#onAsk, resolve: LorekeeperBoard.#onResolve, link: LorekeeperBoard.#onLink, unlink: LorekeeperBoard.#onUnlink, visible: LorekeeperBoard.#onVisible, remove: LorekeeperBoard.#onRemove, open: LorekeeperBoard.#onOpen, web: () => L.openWeb(),
        judgeTrue: LorekeeperBoard.#onJudge, judgeFalse: LorekeeperBoard.#onJudge }
    };
    static PARTS = { body: { template: "modules/the-lorekeeper/templates/board.hbs" } };

    async _prepareContext() {
      const isGM = !!game.user?.isGM;
      const model = L.boardModel(L.getRecord(), { isGM, t, userName: (id) => L.authorName?.(id) ?? game.users?.get?.(id)?.name ?? "", viewerId: game.user?.id ?? null });
      const theories = isGM ? L.theoriesList(L.getRecord(), { isGM, userName: (id) => L.authorName?.(id) ?? game.users?.get?.(id)?.name ?? "", t }) : [];
      return { ...model, isGM, hasOpen: model.open.length > 0, hasResolved: model.resolved.length > 0, theories, hasTheories: theories.length > 0 };
    }

    /** An answered question's knot seal lands on its card once, the first time this screen shows it answered (ink moments, pick B). */
    _onRender(context, options) {
      super._onRender?.(context, options);
      const cards = [...(this.element?.querySelectorAll?.("[data-lk-answer]") ?? [])];
      const fresh = L.boardInkTake(cards.map((c) => c.dataset.lkAnswer)), now = Date.now();
      if (L.motionCalm?.() || L.setting("moments") === false) return;
      for (const id of fresh) landing.set(id, now);
      // The answer's own saves render the board again at once: a seal still landing goes on where it was, never from the start.
      for (const c of cards) {
        const at = landing.get(c.dataset.lkAnswer), gone = now - at;
        if (at === undefined || gone >= 1200) { landing.delete(c.dataset.lkAnswer); continue; }
        const knot = c.querySelector(".lk-knot");
        if (knot) { knot.style.animationDelay = `${150 - gone}ms`; knot.classList.add("lk-knot-lands"); }
      }
    }

    static async #onAsk() {
      const text = this.element?.querySelector?.(".lk-board-new")?.value ?? "";
      // No GM to keep it: the question stays in its box (0.127.0, review).
      if (!String(text).trim() || L.noGMHere()) return;
      await L.askQuestionNow({ text });
      this.render();
    }
    static async #onResolve(event, target) {
      const id = target?.dataset?.id;
      if (!id || !game.user?.isGM) return;
      const picked = await foundry.applications.api.DialogV2.wait({
        window: { title: t("LOREKEEPER.Board.Resolve") },
        content: `<p>${L.escape(t("LOREKEEPER.Board.ResolveHint"))}</p><textarea name="answer" rows="4" style="width:100%"></textarea>`,
        buttons: [{ action: "true", label: t("LOREKEEPER.Board.True"), icon: "fa-solid fa-check", callback: (ev, b) => ({ answer: b.form.elements.answer.value, truth: true }) }, { action: "false", label: t("LOREKEEPER.Board.False"), icon: "fa-solid fa-xmark", callback: (ev, b) => ({ answer: b.form.elements.answer.value, truth: false }) }],
        rejectClose: false
      });
      if (!picked || typeof picked !== "object") return;
      await L.resolveQuestionNow(id, picked);
      this.render();
    }
    static async #onLink(event, target) {
      const id = target?.dataset?.id;
      if (!id || !game.user?.isGM) return;
      const record = L.getRecord();
      const options = Object.entries(record.subjects).filter(([, e]) => !e.extra).map(([key, e]) => ({ key, name: e.mask?.realName || e.name })).sort((a, b) => a.name.localeCompare(b.name));
      const key = await foundry.applications.api.DialogV2.prompt({
        window: { title: t("LOREKEEPER.Board.Link") },
        content: `<select name="key" style="width:100%">${options.map((o) => `<option value="${L.escape(o.key)}">${L.escape(o.name)}</option>`).join("")}</select>`,
        ok: { label: t("LOREKEEPER.Board.Link"), callback: (ev, b) => b.form.elements.key.value }, rejectClose: false
      });
      if (!key) return;
      await L.serial(async () => { await L.saveRecord(L.linkQuestion(L.getRecord(), id, key)); });
      this.render();
    }
    static async #onUnlink(event, target) {
      const { id, key } = target?.dataset ?? {};
      if (!id || !key || !game.user?.isGM) return;
      await L.serial(async () => { await L.saveRecord(L.unlinkQuestion(L.getRecord(), id, key)); });
      this.render();
    }
    static async #onVisible(event, target) {
      const id = target?.dataset?.id;
      if (!id || !game.user?.isGM) return;
      const q = (L.getRecord().questions ?? []).find((x) => x.id === id);
      await L.serial(async () => { await L.saveRecord(L.setQuestionVisible(L.getRecord(), id, !q?.visible)); });
      this.render();
    }
    static async #onRemove(event, target) {
      const id = target?.dataset?.id;
      if (!id || !game.user?.isGM) return;
      const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Board.Remove") }, content: `<p>${L.escape(t("LOREKEEPER.Board.RemoveHint"))}</p>`, rejectClose: false });
      if (!yes) return;
      await L.serial(async () => { await L.saveRecord(L.removeQuestion(L.getRecord(), id)); });
      this.render();
    }
    static #onOpen(event, target) { const key = target?.dataset?.key; if (key) L.openDossier?.({ key }); }
    static async #onJudge(event, target) { const { key, id } = target?.dataset ?? {}; if (key && id && game.user?.isGM) { await L.judgeTheoryNow(key, id, target.dataset.action === "judgeTrue"); this.render(); } }
  }
  L.Board = LorekeeperBoard;
  L.openBoard = () => { instance ??= new LorekeeperBoard(); instance.render({ force: true }); return instance; };
  L.refreshBoard = () => { if (instance?.rendered) instance.render(); };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/board-world.js");
