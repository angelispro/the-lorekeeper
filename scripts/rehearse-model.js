globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Run them all (0.49.0): the runs and
// their steps, each step's verdict from the facts a run gathered, and what a
// rehearsal leaves in the record to take out again. Pure; rehearse.js plays
// the runs on throwaway things and draws the window.
(() => {
  const L = globalThis.Lorekeeper;

  /** The runs in the order Run them all plays them, each with its steps; Clearing up closes every press. */
  L.REHEARSAL_RUNS = Object.freeze([
    { id: "install", steps: ["install"] },
    // The session saga (0.82.0, the Grand Bazaar's Saga run): read and told in memory, nothing written, no stage; its words are the saga's own.
    { id: "saga", steps: ["sagaNext", "sagaPage", "sagaMarks"], noStage: true, label: "LOREKEEPER.Saga.Rehearse.Run" },
    // The miss first, while the player knows nothing of the wolf: after the full read a miss rightly shows what they hold.
    { id: "sizeup", steps: ["stage", "missed", "read", "folded", "dossier", "dates"] },
    { id: "social", steps: ["persona", "social", "unrecorded"] },
    { id: "meetings", steps: ["fight", "board", "mask", "faction", "learned"] },
    // The faction board (0.58.0): 0.56.0's reveal, clue, unmask and head, 0.57.0's card and button.
    { id: "factionboard", steps: ["revealed", "clue", "unmasked", "headed", "hovercard", "hud"] },
    // The story so far (0.58.0: "lets do 1 and 2"): more of the checklist pressed and read for the GM.
    { id: "story", steps: ["befell", "standing", "tie", "webtie", "theory", "timeline", "dramatis", "index"] },
    { id: "ask", steps: ["answer", "again"] },
    // Your own campaign (0.61.0: "Lets do them all"): 0.59.0 and 0.60.0 pressed and read, last, as it merges two throwaways.
    { id: "yours", steps: ["writelore", "reads", "factionsed", "names", "packs", "undo"] }
  ].map((r) => Object.freeze({ ...r, steps: Object.freeze(r.steps) })));
  /** A step's words when they are not LOREKEEPER.Rehearse.Step.<step> (the saga's, 0.82.0). */
  L.REHEARSAL_STEP_LABELS = Object.freeze({ sagaNext: "LOREKEEPER.Saga.Rehearse.Step.next", sagaPage: "LOREKEEPER.Saga.Rehearse.Step.page", sagaMarks: "LOREKEEPER.Saga.Rehearse.Step.marks" });
  /** A run's words, and a step's. */
  L.rehearsalRunLabel = (id) => L.REHEARSAL_RUNS.find((r) => r.id === id)?.label ?? `LOREKEEPER.Rehearse.Run.${id}`;
  L.rehearsalStepLabel = (step) => (step === "install" ? "LOREKEEPER.Rehearse.Run.install" : L.REHEARSAL_STEP_LABELS[step] ?? `LOREKEEPER.Rehearse.Step.${step}`);

  const v = (status, key, data = {}) => ({ status, key, data });
  const OK = "ok", LOOK = "look", FAIL = "fail";

  /** Every step's verdict, by step: facts in, { status: ok|look|fail, key, data } out. */
  L.REHEARSAL_JUDGES = Object.freeze({
    install: (i) => (!i ? v(FAIL, "LOREKEEPER.Rehearse.Install.Fail")
      : i.unreadable ? v(LOOK, "LOREKEEPER.Check.InstallUnread")
        : i.missing?.length ? v(FAIL, "LOREKEEPER.Check.InstallStaleHost", { reported: i.reported, built: i.built, count: i.missing.length, names: i.missing.join(", ") })
          : i.broken?.length ? v(FAIL, "LOREKEEPER.Check.InstallBroken", { count: i.broken.length, names: i.broken.join(", ") })
            : v(OK, "LOREKEEPER.Check.InstallFine", { version: i.built, count: i.files })),
    stage: ({ ok = false, why = "", clash = [] } = {}) => (clash.length ? v(LOOK, "LOREKEEPER.Rehearse.Stage.Clash", { names: clash.join(", ") })
      : ok ? v(OK, "LOREKEEPER.Rehearse.Stage.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Stage.Fail", { why })),
    // Knowledge kept by the roller (privateKnowledge) has no page in The Lore by design; a world's lore with fewer tiers is worth a look.
    // A clue read (0.88.0) turns a few clues, not every band: kept and whispered is the whole of it.
    read: ({ lore = true, unread = false, whispered = false, held = [], page = false, private: kept = false, clues = false } = {}) => (unread ? v(FAIL, "LOREKEEPER.Rehearse.Read.Unread")
      : !lore ? v(LOOK, "LOREKEEPER.Rehearse.Read.Look")
        : whispered && (clues ? held.length > 0 : L.BANDS.every((b) => held.includes(b))) && (page || kept) ? v(OK, "LOREKEEPER.Rehearse.Read.Ok")
          : whispered && held.length ? v(LOOK, "LOREKEEPER.Rehearse.Read.Partial") : v(FAIL, "LOREKEEPER.Rehearse.Read.Fail")),
    folded: ({ bands = 0, folded = false, clues = false } = {}) => (clues && bands > 0 ? v(OK, "LOREKEEPER.Rehearse.Folded.Ok") : bands < 2 ? v(LOOK, "LOREKEEPER.Rehearse.Folded.Look") : folded ? v(OK, "LOREKEEPER.Rehearse.Folded.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Folded.Fail")),
    missed: ({ sent = false, callOut = true } = {}) => (sent && !callOut ? v(OK, "LOREKEEPER.Rehearse.Missed.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Missed.Fail")),
    dossier: ({ labels = [], tiers = [], sizedUp = false } = {}) => (labels.length && labels.every((l) => tiers.includes(l)) && sizedUp ? v(OK, "LOREKEEPER.Rehearse.Dossier.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Dossier.Fail")),
    dates: ({ mode = "sessions", calendar = false, realDate = false, rawMoment = false, noPlay = false, private: kept = false } = {}) => (kept ? v(LOOK, "LOREKEEPER.Rehearse.Dates.Private") : rawMoment ? v(FAIL, "LOREKEEPER.Rehearse.Dates.Fail")
      : calendar ? v(OK, "LOREKEEPER.Rehearse.Dates.Calendar") : mode === "real" ? v(LOOK, "LOREKEEPER.Rehearse.Dates.Real")
        : noPlay ? v(LOOK, "LOREKEEPER.Rehearse.Dates.NoPlay")
        : realDate ? v(FAIL, "LOREKEEPER.Rehearse.Dates.Fail") : v(OK, "LOREKEEPER.Rehearse.Dates.Ok")),
    persona: ({ on = true, renamed = false, name = "" } = {}) => (!on ? v(LOOK, "LOREKEEPER.Rehearse.Persona.Look") : renamed ? v(OK, "LOREKEEPER.Rehearse.Persona.Ok", { name }) : v(FAIL, "LOREKEEPER.Rehearse.Persona.Fail")),
    social: ({ sent = false } = {}) => (sent ? v(OK, "LOREKEEPER.Rehearse.Social.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Social.Fail")),
    unrecorded: ({ persona = true, met = 0 } = {}) => (!persona ? v(LOOK, "LOREKEEPER.Rehearse.Persona.Look") : met === 0 ? v(OK, "LOREKEEPER.Rehearse.Unrecorded.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Unrecorded.Fail")),
    fight: ({ on = true, met = 0 } = {}) => (!on ? v(LOOK, "LOREKEEPER.Rehearse.Fight.Look") : met > 0 ? v(OK, "LOREKEEPER.Rehearse.Fight.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Fight.Fail")),
    board: ({ named = false, plain = true } = {}) => (named && !plain ? v(OK, "LOREKEEPER.Rehearse.Board.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Board.Fail")),
    mask: ({ leaked = true } = {}) => (!leaked ? v(OK, "LOREKEEPER.Rehearse.Mask.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Mask.Fail")),
    faction: ({ offered = false, removed = false } = {}) => (offered && removed ? v(OK, "LOREKEEPER.Rehearse.Faction.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Faction.Fail")),
    // A Size Up teaching a faction and its feud (0.54.0); off in this world (Auto in Strahd) is worth a look, not a fault.
    learned: ({ off = false, line = false, kept = false, feud = false } = {}) => (off ? v(LOOK, "LOREKEEPER.Rehearse.Learned.OffNow") : line && kept && feud ? v(OK, "LOREKEEPER.Rehearse.Learned.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Learned.Fail")),
    // The faction board (0.58.0): read as the throwaway player, never a name before the GM gives one.
    revealed: ({ noFaces = false, hiddenBefore = false, shown = false, hoods = 0, total = 0, leaked = true } = {}) => (noFaces ? v(FAIL, "LOREKEEPER.Rehearse.Revealed.NoFaces") : hiddenBefore && shown && total > 0 && hoods === total && !leaked
      ? v(OK, "LOREKEEPER.Rehearse.Revealed.Ok", { total }) : v(FAIL, "LOREKEEPER.Rehearse.Revealed.Fail")),
    clue: ({ shown = false, leaked = true } = {}) => (shown && !leaked ? v(OK, "LOREKEEPER.Rehearse.Clue.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Clue.Fail")),
    unmasked: ({ named = false, othersHooded = false } = {}) => (named && othersHooded ? v(OK, "LOREKEEPER.Rehearse.Unmasked.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Unmasked.Fail")),
    headed: ({ gm = false, hooded = false, leaked = true } = {}) => (gm && hooded && !leaked ? v(OK, "LOREKEEPER.Rehearse.Headed.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Headed.Fail")),
    hovercard: ({ hoodedNone = false, unmaskedShows = false, unseen = false } = {}) => (unseen ? v(LOOK, "LOREKEEPER.Rehearse.Hovercard.Look") : hoodedNone && unmaskedShows ? v(OK, "LOREKEEPER.Rehearse.Hovercard.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Hovercard.Fail")),
    hud: ({ on = true, give = false, given = false, reroll = false } = {}) => (!on ? v(LOOK, "LOREKEEPER.Rehearse.Persona.Look")
      : give && given && reroll ? v(OK, "LOREKEEPER.Rehearse.Hud.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Hud.Fail")),
    // The story so far (0.58.0): on the stranger, read as the throwaway player where a player would see it.
    befell: ({ noFaces = false, written = false } = {}) => (noFaces ? v(FAIL, "LOREKEEPER.Rehearse.Befell.NoFaces") : written ? v(OK, "LOREKEEPER.Rehearse.Befell.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Befell.Fail")),
    standing: ({ shown = false } = {}) => (shown ? v(OK, "LOREKEEPER.Rehearse.Standing.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Standing.Fail")),
    tie: ({ noWolf = false, unseen = false, revealed = false, both = false, web = false } = {}) => (noWolf ? v(FAIL, "LOREKEEPER.Rehearse.Tie.NoWolf") : unseen ? v(LOOK, "LOREKEEPER.Rehearse.Tie.Look")
      : revealed && both && web ? v(OK, "LOREKEEPER.Rehearse.Tie.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Tie.Fail")),
    // A tie drawn as the GM draws one on the Web (0.62.0): its words and one way, told, then read where the player reads it.
    webtie: ({ noWolf = false, unseen = false, drawn = false, words = false, oneWay = false } = {}) => (noWolf ? v(FAIL, "LOREKEEPER.Rehearse.Tie.NoWolf") : unseen ? v(LOOK, "LOREKEEPER.Rehearse.Tie.Look")
      : drawn && words && oneWay ? v(OK, "LOREKEEPER.Rehearse.WebTie.Ok") : v(FAIL, "LOREKEEPER.Rehearse.WebTie.Fail")),
    theory: ({ arrived = false, gmSees = false, proved = false } = {}) => (arrived && gmSees && proved ? v(OK, "LOREKEEPER.Rehearse.Theory.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Theory.Fail")),
    timeline: ({ befell = false, met = false, newestFirst = false } = {}) => (befell && met && newestFirst ? v(OK, "LOREKEEPER.Rehearse.Timeline.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Timeline.Fail")),
    dramatis: ({ page = false, named = false } = {}) => (page && named ? v(OK, "LOREKEEPER.Rehearse.Dramatis.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Dramatis.Fail")),
    index: ({ listed = false } = {}) => (listed ? v(OK, "LOREKEEPER.Rehearse.Index.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Index.Fail")),
    answer: ({ sent = false, lore = true, clash = false } = {}) => (clash ? v(FAIL, "LOREKEEPER.Rehearse.Answer.Clash") : sent ? v(OK, "LOREKEEPER.Rehearse.Answer.Ok") : !lore ? v(LOOK, "LOREKEEPER.Rehearse.Answer.Look") : v(FAIL, "LOREKEEPER.Rehearse.Answer.Fail")),
    again: ({ noRoll = null } = {}) => (noRoll === "fresh" ? v(OK, "LOREKEEPER.Rehearse.Again.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Again.Fail")),
    // Your own campaign (0.61.0).
    writelore: ({ page = false, read = false, notSource = false } = {}) => (page && notSource ? v(LOOK, "LOREKEEPER.Rehearse.Writelore.NotSource") : page && read ? v(OK, "LOREKEEPER.Rehearse.Writelore.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Writelore.Fail")),
    reads: ({ source = null, own = false, tiers = [] } = {}) => (source === "page" && own && tiers.length === 3 && tiers.every((n) => n === 1) ? v(OK, "LOREKEEPER.Rehearse.Reads.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Reads.Fail")),
    factionsed: ({ renamed = false, alias = false, member = false } = {}) => (renamed && alias && member ? v(OK, "LOREKEEPER.Rehearse.Factionsed.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Factionsed.Fail")),
    names: ({ all = false } = {}) => (all ? v(OK, "LOREKEEPER.Rehearse.Names.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Names.Fail")),
    packs: ({ file = false, journal = false, installed = false, removed = false } = {}) => (file && journal && installed && removed ? v(OK, "LOREKEEPER.Rehearse.Packs.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Packs.Fail")),
    undo: ({ noFaces = false, saved = false, named = false, putBack = false } = {}) => (noFaces ? v(LOOK, "LOREKEEPER.Rehearse.Undo.Look") : saved && named && putBack ? v(OK, "LOREKEEPER.Rehearse.Undo.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Undo.Fail")),
    // The session saga (0.82.0): what the next one would tell, a page told in memory, the session's marks untouched.
    sagaNext: ({ kills = 0, moments = 0, deals = 0, rolls = 0 } = {}) => (kills + moments + deals + rolls ? v(OK, "LOREKEEPER.Saga.Rehearse.Next.Ok", { kills, moments, deals, rolls }) : v(LOOK, "LOREKEEPER.Saga.Rehearse.Next.Look")),
    sagaPage: ({ asked = [], missing = [] } = {}) => (asked.length && !missing.length ? v(OK, "LOREKEEPER.Saga.Rehearse.Page.Ok", { count: asked.length }) : v(FAIL, "LOREKEEPER.Saga.Rehearse.Page.Fail", { missing: (missing.length ? missing : ["battle"]).join(", ") })),
    sagaMarks: ({ same = false } = {}) => (same ? v(OK, "LOREKEEPER.Saga.Rehearse.Marks.Ok") : v(FAIL, "LOREKEEPER.Saga.Rehearse.Marks.Fail")),
    cleanup: ({ left = 0 } = {}) => (left === 0 ? v(OK, "LOREKEEPER.Rehearse.Cleanup.Ok") : v(FAIL, "LOREKEEPER.Rehearse.Cleanup.Fail", { count: left }))
  });
  /** A step that could not run: a problem, with what went wrong. */
  L.rehearsalFault = (err) => v(FAIL, "LOREKEEPER.Rehearse.Fault", { why: String(err?.message ?? err ?? "") });
  /** A step still to come. */
  L.rehearsalWaiting = () => v("wait", "LOREKEEPER.Rehearse.Waiting");

  /** A run's overall verdict: a problem if any step has one, else worth a look if any is, else ok; waiting while any waits. */
  L.rehearsalSummary = (verdicts = []) => (verdicts.some((x) => x?.status === FAIL) ? FAIL : verdicts.some((x) => !x || x.status === "wait") ? "wait" : verdicts.some((x) => x.status === LOOK) ? LOOK : OK);

  /**
   * The record without what a rehearsal put in it: the throwaway faces (by key), the ties, suspicions and
   * questions that name them, the factions it made, and the marks of play its meetings added (a rehearsal is no
   * session). Everything else is left exactly as it was.
   */
  L.rehearsalStripRecord = (record, opts = {}) => {
    const { keys = [], factions = [], playStamps = [] } = opts;
    // Given and undefined: the record had no factions list before the run (a default would hide that).
    const hadNoFactions = "factionsWere" in opts && opts.factionsWere === undefined;
    const hadNoFeuds = "feudsWere" in opts && opts.feudsWere === undefined;
    const next = structuredClone(record ?? {});
    const gone = new Set(keys);
    const fs = new Set(factions);
    for (const k of gone) delete next.subjects?.[k];
    if (Array.isArray(next.ties)) next.ties = next.ties.filter((x) => !gone.has(x.a) && !gone.has(x.b));
    if (Array.isArray(next.tiesDismissed)) next.tiesDismissed = next.tiesDismissed.filter((k) => !String(k).split("|").some((x) => gone.has(x)));
    // Lists the run's tie had to start, empty again: gone (review, 0.58.0), as the factions' are.
    for (const [list, was] of [["ties", "tiesWere"], ["tiesDismissed", "tiesDismissedWere"]]) if (was in opts && opts[was] === undefined && Array.isArray(next[list]) && !next[list].length) delete next[list];
    if (Array.isArray(next.suspicions)) next.suspicions = next.suspicions.filter((x) => !gone.has(x.a) && !gone.has(x.b));
    if (Array.isArray(next.questions)) next.questions = next.questions.map((q) => ({ ...q, faces: (q.faces ?? []).filter((f) => !gone.has(f)) }));
    if (Array.isArray(next.factions)) next.factions = next.factions.filter((f) => !fs.has(f.id));
    // A list the run had to start (the record had none), empty again: gone, so the record is as it was (live, 0.49.0).
    if (hadNoFactions && Array.isArray(next.factions) && !next.factions.length) delete next.factions;
    // Its feuds, and what was learned of its factions (0.54.0), go with them.
    if (Array.isArray(next.feuds)) next.feuds = next.feuds.filter((f) => !fs.has(f.a) && !fs.has(f.b));
    if (hadNoFeuds && Array.isArray(next.feuds) && !next.feuds.length) delete next.feuds;
    for (const e of Object.values(next.subjects ?? {})) {
      if (Array.isArray(e.factionsKnown)) e.factionsKnown = e.factionsKnown.filter((id) => !fs.has(id));
      for (const u of Object.keys(e.factionsKnownBy ?? {})) e.factionsKnownBy[u] = e.factionsKnownBy[u].filter((id) => !fs.has(id));
    }
    const marks = new Set(playStamps);
    if (Array.isArray(next.playStamps)) next.playStamps = next.playStamps.filter((s) => !marks.has(s));
    for (const e of Object.values(next.subjects ?? {})) if (Array.isArray(e.factions)) e.factions = e.factions.filter((id) => !fs.has(id));
    return next;
  };

  /** The names a rehearsal would use that a real face already answers to (name, real name or alias, any case): the stage stops on any (review). */
  L.rehearsalNameClash = (record, names = []) => {
    const known = new Set();
    for (const e of Object.values(record?.subjects ?? {})) for (const n of [e?.name, e?.mask?.realName, e?.mask?.alias, ...(e?.aliases ?? [])]) { const k = L.normName(n ?? ""); if (k) known.add(k); }
    return (names ?? []).filter((n) => known.has(L.normName(n ?? "")));
  };

  /** Whether the board's key offers this faction for removal: its own chip carries the ✕, not another's. */
  L.legendOffers = (html, id) => {
    const chip = String(html ?? "").split('<span class="lk-cork-fac').find((c) => c.includes(`data-id="${id}"`));
    return !!chip && chip.includes("lk-cork-fac-remove");
  };

  /**
   * The marks of play the rehearsal's own fight added: new since the run began and within a few minutes of
   * that fight. A real meeting's mark made meanwhile is left alone (review).
   */
  L.rehearsalMarks = (after = [], before = [], fightAt = null) => {
    const at = Date.parse(fightAt ?? "");
    if (!Number.isFinite(at)) return [];
    const had = new Set(before ?? []);
    return (after ?? []).filter((s) => !had.has(s) && Math.abs(Date.parse(s) - at) < 5 * 60 * 1000);
  };

  /** Whether a document is a rehearsal's: this run's, or any run's when none is named (an interrupted run leaves its things tagged). */
  L.isRehearsalThing = (doc, run = null) => {
    const r = doc?.flags?.[L.ID]?.rehearsal ?? doc?.getFlag?.(L.ID, "rehearsal") ?? null;
    return run ? r === run : !!r;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/rehearse-model.js");
