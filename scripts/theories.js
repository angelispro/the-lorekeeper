globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Theories: what players write down about a face, judged true or false by
// the GM later. Pure; dossier.js and board-world.js do the world side.
(() => {
  const L = globalThis.Lorekeeper;
  const clone = (o) => structuredClone(o);
  const timeOf = (at) => { const n = Date.parse(at ?? ""); return Number.isFinite(n) ? n : 0; };
  const newId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

  L.addTheory = (record, key, { text, by = null, at = new Date().toISOString() } = {}) => {
    const clean = String(text ?? "").replace(/\s+/g, " ").trim();
    const entry = record?.subjects?.[key];
    if (!clean || !entry) return record;
    const next = clone(record);
    const e = next.subjects[key];
    e.theories = [...(e.theories ?? []), { id: newId(), text: clean, by, at, verdict: null, verdictAt: null }];
    return next;
  };
  L.judgeTheory = (record, key, id, { verdict, at = new Date().toISOString() } = {}) => {
    const next = clone(record);
    const th = next.subjects?.[key]?.theories?.find((x) => x.id === id);
    if (th) { th.verdict = verdict === null ? null : !!verdict; th.verdictAt = verdict === null ? null : at; }
    return next;
  };
  L.removeTheory = (record, key, id) => {
    const next = clone(record);
    const e = next.subjects?.[key];
    if (e) e.theories = (e.theories ?? []).filter((x) => x.id !== id);
    return next;
  };

  /** A face's theories for a dossier, newest first, each with who wrote it. */
  L.theoriesOf = (entry, { userName = (id) => id ?? "", t = (k) => k } = {}) =>
    [...(entry?.theories ?? [])].sort((a, b) => timeOf(b.at) - timeOf(a.at)).map((x) => ({ id: x.id, text: x.text, by: userName(x.by), at: x.at, verdict: x.verdict, judged: x.verdict !== null,
      verdictLabel: x.verdict === null ? "" : t(x.verdict ? "LOREKEEPER.Theory.VerdictTrue" : "LOREKEEPER.Theory.VerdictFalse") }));

  /** Every theory across faces for the GM's list: open first, newest first, under real names. */
  L.theoriesList = (record, { isGM = false, userName = (id) => id ?? "", t = (k) => k } = {}) => {
    const out = [];
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      if (e.extra) continue;
      for (const x of L.theoriesOf(e, { userName, t })) out.push({ key, name: isGM ? (e.mask?.realName || e.name) : e.name, ...x });
    }
    out.sort((a, b) => (Number(a.judged) - Number(b.judged)) || timeOf(b.at) - timeOf(a.at));
    return out;
  };

  /** The line posted when a theory is judged. */
  /**
   * A theory's verdict set or changed (0.65.0): its own What befell line replaced (marked with the theory; one
   * written before is found by its words); Not yet (null) takes the verdict and the line away.
   */
  L.retheory = (record, key, id, verdict, { t = (k) => k, at = new Date().toISOString(), gameDate = null } = {}) => {
    const e = record?.subjects?.[key], th = e?.theories?.find((x) => x.id === id);
    if (!th) return record;
    const oldLine = th.verdict === null || th.verdict === undefined ? null : L.theoryLine(th, { name: e.name, t });
    const next = L.judgeTheory(record, key, id, { verdict, at });
    const f = next.subjects[key];
    f.befell = (f.befell ?? []).filter((b) => b.theory !== id && !(oldLine && !b.theory && b.text === oldLine));
    if (verdict !== null) f.befell.push({ text: L.theoryLine(f.theories.find((x) => x.id === id), { name: f.name, t }), at, gameDate, by: "gm", theory: id });
    return next;
  };
  /** A theory taken down, its verdict line with it (0.65.0 review: the line stayed on the players' page, out of the panel's reach). */
  L.dropTheory = (record, key, id, opts = {}) => {
    if (!record?.subjects?.[key]?.theories?.some((x) => x.id === id)) return record;
    return L.removeTheory(L.retheory(record, key, id, null, opts), key, id);
  };
  L.theoryLine = (theory, { name = "", t = (k) => k } = {}) => t(theory?.verdict ? "LOREKEEPER.Theory.True" : "LOREKEEPER.Theory.False", { name, text: theory?.text ?? "" });

  // ---- 0.133.0 (hunches): a player's hunch on a face, kept on record.hunches, ruled true or false by the GM ----
  const hunchesOf = (record) => (Array.isArray(record?.hunches) ? record.hunches : []);
  const hunchId = () => `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  /** "true", "false" or null from a verdict given as a word or a boolean. */
  const verdictOf = (v) => (v === true || v === "true" ? "true" : v === false || v === "false" ? "false" : null);
  /** A hunch added to a face that is not an extra; empty words add nothing. */
  L.addHunch = (record, { key, text, by = null, byName = "", at = new Date().toISOString(), id = null } = {}) => {
    const clean = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
    const e = record?.subjects?.[key];
    if (!clean || !e || e.extra) return record;
    const next = clone(record);
    next.hunches = [...hunchesOf(next), { id: id ?? hunchId(), key, text: clean, by, byName: String(byName ?? "").trim().slice(0, 80), at, verdict: null, ruledAt: null }];
    return next;
  };
  /** The GM's ruling: "true", "false", or null to take it back. The same ruling changes nothing. */
  L.ruleHunch = (record, id, verdict, { at = new Date().toISOString() } = {}) => {
    const v = verdictOf(verdict);
    const h = hunchesOf(record).find((x) => x.id === id);
    if (!h || (h.verdict ?? null) === v) return record;
    const next = clone(record);
    const n = next.hunches.find((x) => x.id === id);
    n.verdict = v;
    n.ruledAt = v ? at : null;
    return next;
  };
  /** A hunch taken down by its author, or by the GM. */
  L.removeHunch = (record, id, { by = null, isGM = false } = {}) => {
    const h = hunchesOf(record).find((x) => x.id === id);
    if (!h || (!isGM && (!by || h.by !== by))) return record;
    const next = clone(record);
    next.hunches = hunchesOf(next).filter((x) => x.id !== id);
    return next;
  };
  /** A face's hunches, newest first: every one for the GM; for a player the party's, on a face they may see, else none. */
  L.hunchesFor = (record, key, { viewerId = null, isGM = false } = {}) => {
    const e = record?.subjects?.[key];
    if (!e || (!isGM && (e.extra || !L.mayView?.(e, viewerId)))) return [];
    return hunchesOf(record).filter((h) => h.key === key).sort((a, b) => timeOf(b.at) - timeOf(a.at))
      .map((h) => ({ id: h.id, key, text: h.text, by: h.by, byName: h.byName ?? "", at: h.at, verdict: h.verdict ?? null, ruledAt: h.ruledAt ?? null, ruled: !!h.verdict, right: h.verdict === "true",
        mine: !!viewerId && h.by === viewerId, canRemove: isGM || (!!viewerId && h.by === viewerId) }));
  };
  /** The line a proved hunch makes: "Pim said it first of Sister Small: she hides a key. Pim was right." */
  L.hunchLine = (h, { name = "", t = (k) => k } = {}) => t("LOREKEEPER.Hunch.Saga", { by: String(h?.byName ?? "").trim() || t("LOREKEEPER.Hunch.Someone"), name, text: String(h?.text ?? "").replace(/[.!?\s]+$/, "") });
  /**
   * The hunches proved true in a span (since, until], as the saga's lines that name no hero: only on faces the whole party may
   * see, under the name the party knows them by.
   */
  L.hunchSagaLines = (record, since = 0, until = Infinity, { t = (k) => k } = {}) => {
    const ms = (x) => (typeof x === "number" ? x : timeOf(x));
    const from = ms(since), to = until === Infinity ? Infinity : ms(until);
    return hunchesOf(record).filter((h) => h.verdict === "true" && timeOf(h.ruledAt) > from && timeOf(h.ruledAt) <= to)
      .filter((h) => { const e = record?.subjects?.[h.key]; return !!e && !e.extra && (L.isPlayerVisible ? L.isPlayerVisible(e) : (e.met?.count ?? 0) > 0); })
      .sort((a, b) => timeOf(a.ruledAt) - timeOf(b.ruledAt))
      .map((h) => ({ hero: "", text: L.hunchLine(h, { name: record.subjects[h.key].name, t }), at: timeOf(h.ruledAt), key: h.key, hunch: h.id }));
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/theories.js");
