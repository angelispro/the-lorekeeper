globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The mystery board: the questions the party carries, threaded to faces,
// resolved when an answer lands. Pure; board-world.js does the world side.
(() => {
  const L = globalThis.Lorekeeper;
  const clone = (o) => structuredClone(o);
  const timeOf = (at) => { const n = Date.parse(at ?? ""); return Number.isFinite(n) ? n : 0; };
  const newId = () => `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const questionsOf = (record) => (Array.isArray(record?.questions) ? record.questions : []);
  const withQuestion = (record, id, fn) => {
    const next = clone(record);
    next.questions = questionsOf(next);
    const q = next.questions.find((x) => x.id === id);
    if (q) fn(q, next);
    return next;
  };

  L.addQuestion = (record, { text, by = null, at = new Date().toISOString(), faces = [], visible = true } = {}) => {
    const clean = String(text ?? "").replace(/\s+/g, " ").trim();
    if (!clean) return record;
    const next = clone(record);
    next.questions = questionsOf(next);
    next.questions.push({ id: newId(), text: clean, by, at, faces: [...new Set(faces.filter(Boolean))], visible: !!visible, resolved: null });
    return next;
  };
  L.linkQuestion = (record, id, key) => withQuestion(record, id, (q) => { if (key && !q.faces.includes(key)) q.faces.push(key); });
  L.unlinkQuestion = (record, id, key) => withQuestion(record, id, (q) => { q.faces = q.faces.filter((k) => k !== key); });
  L.setQuestionVisible = (record, id, visible) => withQuestion(record, id, (q) => { q.visible = !!visible; });
  L.resolveQuestion = (record, id, { answer = "", truth = true, at = new Date().toISOString(), by = null } = {}) => withQuestion(record, id, (q) => { q.resolved = { answer: String(answer ?? "").trim(), truth: !!truth, at, by }; });
  L.removeQuestion = (record, id) => { const next = clone(record); next.questions = questionsOf(next).filter((q) => q.id !== id); return next; };

  /** The board for a viewer: open questions newest first, then resolved; players see visible questions and the faces they may see, under shown names. */
  L.boardModel = (record, { isGM = false, t = (k) => k, userName = (id) => id ?? "", viewerId = null } = {}) => {
    const subjects = record?.subjects ?? {};
    const faceOf = (key) => {
      const e = subjects[key];
      if (!e || e.extra) return null;
      if (!isGM && !(L.mayView ? L.mayView(e, viewerId) : L.isPlayerVisible(e))) return null;
      return { key, name: isGM ? (e.mask?.realName || e.name) : e.name, img: (isGM ? (e.mask?.realImg || e.img) : e.img) || L.SILHOUETTE };
    };
    const shape = (q) => ({ id: q.id, text: q.text, at: q.at, askedBy: userName(q.by), visible: !!q.visible, faces: q.faces.map(faceOf).filter(Boolean), resolved: q.resolved ? { ...q.resolved } : null });
    const all = questionsOf(record).filter((q) => isGM || q.visible).map(shape);
    const open = all.filter((q) => !q.resolved).sort((a, b) => timeOf(b.at) - timeOf(a.at));
    const resolved = all.filter((q) => q.resolved).sort((a, b) => timeOf(b.resolved.at) - timeOf(a.resolved.at));
    return { open, resolved, count: open.length };
  };

  /** The line posted when a question is answered. */
  L.resolveLine = (q, { t = (k) => k } = {}) => t(q?.resolved?.truth ? "LOREKEEPER.Board.ResolvedTrue" : "LOREKEEPER.Board.ResolvedFalse", { question: q?.text ?? "", answer: q?.resolved?.answer ?? "" });

  /** Open questions as web nodes threaded to their faces, for the web model to fold in. */
  L.questionNodes = (record, { isGM = false, visibleKeys = new Set() } = {}) => {
    const nodes = [];
    const threads = [];
    for (const q of questionsOf(record)) {
      if (q.resolved || (!isGM && !q.visible)) continue;
      const key = `Question.${q.id}`;
      nodes.push({ key, name: q.text, img: null, chapter: "", masked: false, standing: 0, kind: "question" });
      for (const face of q.faces) if (visibleKeys.has(face)) threads.push({ a: key, b: face, kind: "question", label: "", dashed: true });
    }
    return { nodes, threads };
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/board.js");
