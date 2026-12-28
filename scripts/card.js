globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The GM card. `cardContext` shapes the card's state and the record into
// everything the template shows (pure, no `game`); the application holds the
// state, resolves subjects and pages, and runs the actions.
(() => {
  const L = globalThis.Lorekeeper;
  // The board swings once a sitting (1.28.0): a page reload is a new sitting.
  let bookOpened = false;

  const SKILL_NAMES = { arc: "Arcana", his: "History", nat: "Nature", rel: "Religion" };
  const skillName = (id) => SKILL_NAMES[id] ?? "";
  const COUNT_WORDS = { 0: "none", 1: "one", 2: "two", 3: "three" };

  /**
   * @param {object} state  the card's state (see LorekeeperCard)
   * @param {{record: object, dcs: object, t: Function}} deps
   */
  L.cardContext = (state, { record, dcs, t }) => {
    const subject = state.subject ?? null;
    const ruling = state.ruling ?? null;
    // A face's fame moves the world's DCs (0.86.0); a ruling's own DCs stand as written.
    const useDcs = ruling?.dcs ?? L.faceDcs(record, subject?.key, dcs ?? L.DEFAULT_DCS);
    const natural = subject ? L.naturalSkill(subject, ruling) : null;
    const source = ruling?.bands ?? state.harvested ?? { common: [], learned: [], secret: [] };
    const bandLabel = (band) => t(`LOREKEEPER.Tier.${band}`);

    const rows = (state.rows ?? []).map((r) => {
      const treat = !!state.treatNatural?.[r.id];
      // Home ground (0.86.0): the roller's character knows the face's lands or faction.
      const home = subject && r.actorId ? L.homeGround(record, subject.key, r.actorId) : null;
      const earned = subject ? L.earnedBand({ total: r.total + (home?.bonus ?? 0), skill: r.skill, natural, dcs: useDcs, treatAsNatural: treat }) : { band: null, dropped: false };
      const droppedNote = earned.dropped ? t("LOREKEEPER.Card.Dropped", { skill: skillName(r.skill), kind: skillName(natural) }) : null;
      return {
        id: r.id, userName: r.userName, actorName: r.actorName, img: r.img, skill: r.skill, skillLabel: skillName(r.skill), total: r.total,
        advantage: r.advantage, selected: r.id === state.selectedRowId, treatNatural: treat,
        home: home ? t("LOREKEEPER.Home.Card", { bonus: home.bonus, place: home.place }) : "",
        earned: { band: earned.band, dropped: earned.dropped, droppedNote }, bandLabel: earned.band ? bandLabel(earned.band) : t("LOREKEEPER.Band.none")
      };
    });
    const selectedRow = rows.find((r) => r.selected) ?? null;

    const entry = subject ? record?.subjects?.[subject.key] : null;
    // Dates as the table reads them (0.49.0); the card used to print the raw moment.
    const dates = L.dateCtx(record, { t });
    const held = subject ? L.heldBands(record, subject.key, { viewerId: selectedRow?.userId ?? null }) : [];
    const known = held.map((band) => ({ band, label: bandLabel(band), actor: entry.bands[band].actor, when: L.dateWords(entry.bands[band], dates), lines: entry.bands[band].text }));

    const earnedBand = selectedRow?.earned.band ?? null;
    // A band the party knows only in part (0.88.0, clues) can still be sent: the GM's send tells the rest of it.
    const whole = held.filter((b) => !entry?.bands?.[b]?.partial);
    const bandsToSend = subject ? L.bandsToSend(earnedBand, whole) : [];
    const texts = bandsToSend.map((band) => ({ band, label: bandLabel(band), lines: state.edits?.[band] ?? source[band] ?? [] })).filter((x) => x.lines.length);
    // 1.51.0: "nothing more" only when the party's own count agrees; a page silent on a band the count says holds more names the gap instead.
    // A recheck: the note names every band the roll reaches that the page leaves empty, and only when there is a page to be silent;
    // with none, the card's "No page matches" line already says why.
    const silent = !!earnedBand && !held.includes(earnedBand) && !(state.edits?.[earnedBand] ?? source[earnedBand] ?? []).length;
    const per = entry && typeof L.clueCount === "function" ? (L.clueCount(entry, { viewerId: selectedRow?.userId ?? null })?.per ?? []) : [];
    const more = (band) => { const c = per.find((x) => x.band === band); return !!c && c.total > c.known; };
    const hasPage = (state.candidates ?? []).length > 0 || !!ruling;
    const silentBands = bandsToSend.filter((b) => !(state.edits?.[b] ?? source[b] ?? []).length && more(b));
    const pageSilent = silent && hasPage && silentBands.length > 0;
    const noMore = silent && !more(earnedBand);
    const canSend = !!(selectedRow && subject && texts.length);

    // Whisper to all sends what the selected roll earned to every roller: say so when one of them earned less.
    const rank = (band) => (band ? L.BANDS.indexOf(band) : -1);
    const allWarning = !!selectedRow && rows.some((r) => !r.selected && rank(r.earned.band) < rank(selectedRow.earned.band));

    // 1.51.0 (a rehearsal: the card read "Erling Luta were there" where Previously reads "was"): one name, not a list, was there.
    const oneThere = (s) => String(s ?? "").replace(/; ([^;,]+?) were there\./g, (found, who) => (/\sand\s|^the\s/i.test(who) ? found : `; ${who} was there.`));
    const befell = [...(entry?.befell ?? [])].sort((a, b) => String(a.at).localeCompare(String(b.at))).map((b) => ({ when: L.dateWords(b, dates), text: oneThere(L.dateText(b.text, b, dates)) }));
    const mark = (s) => ({ key: s.key, name: s.name, kind: t(`LOREKEEPER.Kind.${s.kind}`), img: s.img, distance: s.distance, hidden: s.hidden, selected: s.key === subject?.key });

    return {
      tab: ["faces", "scene", "map", "settings", "session"].includes(state.tab) ? state.tab : "lore", isFaces: state.tab === "faces", isSession: state.tab === "session", isScene: state.tab === "scene", isMap: state.tab === "map", isMapBoard: state.tab === "map" && state.mapView !== "web", isSettings: state.tab === "settings", isLore: !["faces", "scene", "map", "settings", "session"].includes(state.tab),
      rows, hasRows: rows.length > 0, selectedRow,
      undoDismiss: state.undoRows?.rows?.length ? t(state.undoRows.rows.length === 1 ? "LOREKEEPER.Card.DismissedOne" : "LOREKEEPER.Card.DismissedMany", { name: state.undoRows.rows[0].actorName ?? "", n: state.undoRows.rows.length }) : "",
      subject: subject ? { ...mark(subject), natural: natural ? skillName(natural) : null } : null, hasSubject: !!subject,
      offered: (state.offered ?? []).map(mark), searchQuery: state.searchQuery ?? "", searchResults: (state.searchResults ?? []).map(mark),
      candidates: (state.candidates ?? []).map((c) => ({ uuid: c.uuid, name: L.displayName(c.name), journalName: c.journalName, isRuling: !!c.isRuling, chosen: c.uuid === state.chosenUuid })),
      hasCandidates: (state.candidates ?? []).length > 0, hasRuling: !!ruling, bookNote: state.bookNote ?? "",
      // A recheck: the footer names only the bands with words to send (it said "Sends Hunters, Few" beside a greyed Whisper).
      known, bandsToSend, sends: texts.length ? t("LOREKEEPER.Card.Sends", { bands: texts.map((x) => x.label).join(", ") }) : "",
      // The footer's send buttons show only when there is something to act on (0.96.0, E1).
      texts, noMore, noSource: silent && !hasPage, earnedHead: texts.length > 0 || !(silent && !hasPage), pageSilent: pageSilent ? t("LOREKEEPER.Card.PageSilent", { band: silentBands.map(bandLabel).join(", ") }) : "", canSend, canAct: !!(selectedRow || subject || rows.length), allWarning, befell, befellDraft: state.befellDraft ?? "",
      dcs: `${useDcs.common} / ${useDcs.learned} / ${useDcs.secret}`, heldCount: COUNT_WORDS[held.length] ?? String(held.length)
    };
  };

  /**
   * The subject for the roll that just became the selected row (1.14.1, audit A2: a new roll kept the old face, so Whisper
   * stood ready to send the last face's lore to the new roller). Pure. `offered` is that roll's own suggestions, `targetKeys`
   * the subjects it targeted, `current` the subject on the card, `pickedFreely` true when the GM picked it with no roll waiting
   * (picked for the roll to come, so it stands). Gives back `current` to keep it, another subject to choose it, or null to clear.
   * One target: that face. Otherwise the subject stays only when it is among the roll's suggestions.
   */
  L.subjectForRow = ({ offered = [], targetKeys = [], current = null, pickedFreely = false } = {}) => {
    if (current && pickedFreely) return current;
    const keys = [...new Set((targetKeys ?? []).filter(Boolean))];
    if (keys.length === 1) {
      const target = (offered ?? []).find((s) => s?.key === keys[0]) ?? null;
      if (target) return current?.key === target.key ? current : target;
    }
    if (current && (offered ?? []).some((s) => s?.key === current.key)) return current;
    return null;
  };

  /**
   * The Scene tab: the rows with their marks, the picked row's bands with
   * what the party already holds, the active players, and whether the chosen
   * band has anything to tell.
   */
  /** How far a face stands from the party, in words (0.183.0): the row used to show a bare number of squares. Pure. */
  L.sceneDistance = (distance, t = (k) => k) => {
    if (distance === null || distance === undefined || !Number.isFinite(Number(distance))) return "";
    const n = Math.round(Number(distance));
    return n < 1 ? t("LOREKEEPER.Scene.Beside") : n === 1 ? t("LOREKEEPER.Scene.OneSquare") : t("LOREKEEPER.Scene.Squares", { n });
  };
  L.sceneContext = (state, { record, t, players = [] }) => {
    // A tier one player holds alone says so (0.67.0, found live: it read "the party holds this").
    const userName = (id) => players.find((p) => p.id === id)?.name ?? globalThis.game?.users?.get?.(id)?.name ?? id;
    const picked = state.pickedSceneKey ?? null;
    const rows = (state.sceneRows ?? []).map((r) => ({
      ...r, selected: r.key === picked, marks: state.sceneMarks?.[r.key] ?? { book: false, gavel: false, scroll: false },
      sourceLabel: r.source ? t(`LOREKEEPER.Scene.Source.${r.source}`) : "", distanceLabel: L.sceneDistance(r.distance, t),
      // What the GM is not ready for, in words (0.183.0): no source page, no full profile. Until the marks
      // are read nothing is called missing. A row that lacks nothing shows the bands the party holds as seals.
      missing: state.sceneMarks && Object.hasOwn(state.sceneMarks, r.key) ? [!state.sceneMarks[r.key].book && t("LOREKEEPER.Scene.MissPage"), !state.sceneMarks[r.key].scroll && t("LOREKEEPER.Scene.MissProfile")].filter(Boolean) : [],
      held: L.BANDS.map((b) => ({ band: b, on: !!record?.subjects?.[r.key]?.bands?.[b]?.text?.length, label: t(`LOREKEEPER.Tier.${b}`) })),
      metLabel: r.metLine ? t("LOREKEEPER.Scene.Met", { count: r.metLine.count, scene: r.metLine.lastScene }) : t("LOREKEEPER.Scene.NotMet")
    }));
    const onMap = rows.filter((r) => r.onMap);
    const referred = rows.filter((r) => !r.onMap);
    const tellBand = L.BANDS.includes(state.tellBand) ? state.tellBand : "common";
    const row = rows.find((r) => r.selected) ?? null;
    let pickedCtx = null;
    if (row) {
      const held = L.heldBands(record, row.key, { viewerId: row.userId ?? null });
      const lore = state.sceneLore?.[row.key] ?? null;
      // Folk, Hunters, Few, as every other view names them beside the same colours (found live, 0.61.0).
      const privateOf = (band) => (held.includes(band) ? record.subjects[row.key].bands[band]?.privateTo ?? [] : []);
      const bands = L.BANDS.map((band) => ({ band, label: t(`LOREKEEPER.Tier.${band}`), held: held.includes(band), selected: band === tellBand,
        heldBy: privateOf(band).length ? t("LOREKEEPER.Told.HeldBy", { names: privateOf(band).map(userName).join(", ") }) : "",
        lines: held.includes(band) ? record.subjects[row.key].bands[band].text : (lore?.[band] ?? []) }));
      // 0.130.0 (findability): onMap, for the Mood button (a mood lives on a token).
      pickedCtx = { key: row.key, name: row.name, img: row.img, held, bands, loading: !lore, isRuling: !!lore?.isRuling, onMap: !!row.onMap };
    }
    // A player chosen earlier who has since left falls back to the first one connected.
    const chosen = players.some((p) => p.id === state.tellUserId) ? state.tellUserId : players[0]?.id ?? null;
    const playerRows = players.map((p) => ({ id: p.id, name: p.name, selected: p.id === chosen }));
    const canTell = !!pickedCtx && Object.keys(L.tellTexts(state.sceneLore ?? {}, record, pickedCtx.key, tellBand)).length > 0;
    // 1.2.0 (B1): the pairs that would read alike, said in words.
    const kindWord = (k) => t(`LOREKEEPER.Aspects.Kind.${k}`).toLowerCase();
    const sceneAlike = (state.sceneAlike ?? []).map((p) => ({ ...p, why: p.same.length ? t("LOREKEEPER.Alike.Same", { what: p.same.map(kindWord).join(", ") }) : t("LOREKEEPER.Alike.SameFirst"),
      line: t("LOREKEEPER.Alike.Line", { a: p.aName, b: p.bName }), rollLabel: t("LOREKEEPER.Alike.Roll", { name: p.bName }) }));
    return { sceneAlike, sceneRows: rows, sceneOnMap: onMap, sceneReferred: referred, picked: pickedCtx, players: playerRows, hasPlayers: playerRows.length > 0, tellBand, canTell, sceneName: state.sceneName ?? "", isScene: state.tab === "scene",
      tellUserId: chosen, noPlayers: playerRows.length ? "" : t("LOREKEEPER.Scene.NoPlayer") };
  };

  /** What Tell sends for a band: the held text when the party has it (never a duplicate), else the harvested lines. */
  L.tellTexts = (sceneLore, record, key, band) => {
    if (!L.BANDS.includes(band)) return {};
    const held = record?.subjects?.[key]?.bands?.[band]?.text;
    const lines = Array.isArray(held) && held.length ? held : (sceneLore?.[key]?.[band] ?? []);
    return lines.length ? { [band]: [...lines] } : {};
  };

  /** Typed text as paragraphs: one per line, blanks dropped. */
  L.linesFromText = (text) => String(text ?? "").split(/\n+/).map((s) => s.trim()).filter(Boolean);

  /**
   * The Faces tab: every face the party met (extras last, greyed), filtered
   * by the search, and the selected face with its ledger. The GM sees the
   * real name beside an alias; players never see this context.
   * @param {{faceKey: string|null, facesQuery: string}} state
   * @param {{record: object, t: Function, entryUuids?: {[key: string]: string}}} deps
   */
  /** The selected face's ties: stored bonds first, then the proposals read from its Relationships text. */
  L.faceTies = (record, key, relationshipsText, { t = (k) => k } = {}) => {
    const nameOf = (k) => { const e = record?.subjects?.[k]; return e ? (e.mask?.realName || e.name) : k; };
    // Each with its kind to pick (review, 0.52.0): a kept tie's kind changed here is saved at once.
    const kinds = (other, bond, from) => L.bondOptions({ a: key, b: other, aName: nameOf(key), bName: nameOf(other), bond, from, t });
    // Each kept one as the tie's editor reads it too (0.63.0): which way it runs from this face, whether known, its id.
    const stored = (record?.ties ?? []).filter((x) => x.a === key || x.b === key).map((x) => { const other = x.a === key ? x.b : x.a; return { otherKey: other, other, otherName: nameOf(other), label: x.label ?? "", revealed: !!x.revealed, known: !!x.revealed, proposed: false, canReveal: L.canRevealTie(record, x.a, x.b), bond: x.bond ?? "",
      way: x.from === key ? "out" : x.from === other ? "in" : "both", id: L.tieKey(x.a, x.b), options: kinds(other, x.bond ?? "", x.from ?? null) }; }).sort((p, q) => p.otherName.localeCompare(q.otherName));
    const proposals = L.proposeTies(record, key, relationshipsText ?? "");
    // The kind each is guessed to be (0.52.0), every name read in its own sentence.
    const guesses = {};
    for (const label of new Set(proposals.map((p) => p.label))) {
      const inIt = proposals.filter((p) => p.label === label);
      const got = L.bondKindsIn?.(label, inIt.map((p) => ({ key: p.b, names: L.faceNames(record.subjects[p.b]) })), { self: L.faceNames(record.subjects[key]) }) ?? {};
      for (const p of inIt) guesses[`${label}|${p.b}`] = got[p.b] ?? { bond: "", from: null };
    }
    const proposed = proposals.map((p) => { const g = guesses[`${p.label}|${p.b}`]; const from = g.from === "self" ? key : g.from === "other" ? p.b : null; return { otherKey: p.b, otherName: nameOf(p.b), label: p.label, revealed: false, proposed: true, bond: g.bond, from, options: kinds(p.b, g.bond, from) }; });
    return [...stored, ...proposed];
  };

  /** "Seen by the party as the lady in grey · Met 3, last at Wachterhaus", or "Met during Act 1", or "Not yet met". */
  const rowLine = (e, masked, t) => {
    const m = e.met ?? {};
    const count = m.count ?? 0;
    const last = m.last ?? m.first ?? null;
    const metPart = count === 0 ? t("LOREKEEPER.Row.NotMet")
      : (count === 1 && (m.first?.how ?? last?.how) === "story") ? t("LOREKEEPER.Row.MetDuring", { chapter: m.first?.scene ?? last?.scene ?? "" })
      : t("LOREKEEPER.Row.Met", { count, scene: last?.scene ?? "" });
    return masked && !e.mask?.revealed ? `${t("LOREKEEPER.Row.SeenAs", { alias: e.name })} · ${metPart}` : metPart;
  };

  /** What players learned lately, newest first, for the GM: who learned which tier of whom (the real name). */
  L.recentLearned = (record, { limit = 8 } = {}) => {
    const out = [];
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      if (e.extra) continue;
      for (const b of L.BANDS) { const x = e.bands?.[b]; if (x?.at) out.push({ key, name: e.mask?.realName || e.name, band: b, who: x.actor || "", at: x.at }); }
    }
    return out.sort((a, b) => String(b.at).localeCompare(String(a.at)) || (L.BANDS.indexOf(b.band) - L.BANDS.indexOf(a.band))).slice(0, limit);
  };
  /** Learned lately with one row a subject (0.181.0): the newest read leads and the rest are counted. Pure. */
  L.learnedBySubject = (rows = [], { limit = 8 } = {}) => {
    const by = new Map();
    for (const x of rows) { const g = by.get(x.key); if (g) g.count += 1; else by.set(x.key, { ...x, count: 1 }); }
    return [...by.values()].slice(0, limit);
  };
  /**
   * The face the Faces tab shows before one is picked (0.181.0): the last one the GM touched this sitting,
   * else the one the party learned of last. Pure given its readers: `seemOf(key)` one line of how they seem, `missingOf(key)`
   * what the profile still lacks.
   */
  L.lastFaceModel = (record, { touched = null, t = (k) => k, seemOf = () => "", missingOf = () => "" } = {}) => {
    const ok = (k) => !!k && !!record?.subjects?.[k] && !record.subjects[k].extra;
    const key = [touched, L.recentLearned(record, { limit: 1 })[0]?.key].find(ok);
    if (!key) return null;
    const e = record.subjects[key], person = (e.kind ?? "People") === "People";
    const held = L.BANDS.map((b) => ({ band: b, on: !!e.bands?.[b]?.text?.length, label: t(`LOREKEEPER.Tier.${b}`) }));
    const names = held.filter((h) => h.on).map((h) => h.label);
    return { key, canTell: key.startsWith("Actor."), name: e.mask?.realName || e.name, img: e.img || L.SILHOUETTE, why: t(key === touched ? "LOREKEEPER.Faces.LastTouched" : "LOREKEEPER.Faces.LastLearned"),
      seem: person ? String(seemOf(key) ?? "") : "", missing: person ? String(missingOf(key) ?? "") : "", held,
      heldText: names.length ? t("LOREKEEPER.Faces.LastHolds", { bands: names.join(", ") }) : t("LOREKEEPER.Faces.LastHoldsNone") };
  };

  /** A face's chapter group as an id that survives an HTML attribute (0.60.0: folding a chapter). */
  const groupId = (e) => (e.extra ? "extras" : e.chapter ? `c:${e.chapter}` : "elsewhere");
  /** Every chapter group the Faces tab could show, for Fold all. */
  L.facesGroupIds = (record) => [...new Set(Object.values(record?.subjects ?? {}).filter((e) => ["People", "Beasts"].includes(e?.kind) || e?.extra || (e?.met?.count ?? 0) > 0).map(groupId))];

  L.facesContext = (state, { record, t, entryUuids = {}, dramatisHtmlFor = () => null, relationshipsText = "", currentChapter = "", inBook = () => false, kept = [] }) => {
    const q = L.normName(state.facesQuery ?? "");
    const chapters = L.chaptersOf(record);
    const faceDates = L.dateCtx(record, { t });
    const shape = (e) => {
      const masked = !!e.mask?.masked;
      const realName = e.mask?.realName || e.name;
      const chapter = e.chapter ?? "";
      return {
        key: e.key, name: e.name, realName, alias: e.mask?.alias ?? "", masked, revealed: !!e.mask?.revealed, extra: !!e.extra, img: e.img || L.SILHOUETTE,
        prepared: (e.met?.count ?? 0) === 0, chapter, hasProfile: L.profileComplete(dramatisHtmlFor(e.key)), wantsProfile: L.wantsProfile(e.key, e, { inBook: !!inBook(e.key, e) }),
        chapterOptions: [{ value: "", label: t("LOREKEEPER.Faces.Elsewhere"), selected: !chapter }, ...chapters.map((c) => ({ value: c, label: c, selected: c === chapter }))],
        showFace: !!e.mask?.showFace, count: e.met?.count ?? 0, firstScene: e.met?.first?.scene ?? "", hasEntry: !!entryUuids[e.key], entryUuid: entryUuids[e.key] ?? null,
        // What the players hold of them, a dot a tier (0.60.0).
        held: L.BANDS.map((b) => ({ band: b, on: !!e.bands?.[b]?.text?.length, label: t(`LOREKEEPER.Tier.${b}`) })),
        note: e.gmNote ?? "", selected: e.key === state.faceKey, meetings: L.meetingsLine(e, t, faceDates),
        // A face once masked and now revealed: who the party saw it as (the ledger line said so; review, 0.61.0).
        seenAs: !masked && e.mask?.revealed && e.mask?.alias ? t("LOREKEEPER.Faces.SeenAsRevealed", { alias: e.mask.alias }) : "",
        // The row as the GM reads it: the real name first, then what the party calls it and where things stand.
        title: realName, sub: rowLine(e, masked, t)
      };
    };
    const hit = (f) => !q || L.normName(f.name).includes(q) || L.normName(f.realName).includes(q) || L.normName(f.alias).includes(q) || L.normName(f.chapter).includes(q);
    const met = L.facesOf(record).map(shape);
    // Every extra, met or not (0.65.0, the audit: one marked Extra before it was met vanished from the tab for good).
    const extras = Object.entries(record?.subjects ?? {}).filter(([, e]) => e.extra).map(([key, e]) => shape({ key, ...e }));
    // The cast prepared from the books, not met yet: after the faces, by chapter then name.
    // Every cast member (0.64.0, found live: one with no chapter, never met, was on the Web but nowhere on this tab, and To Elsewhere
    // made a face vanish); a creature only sized up is lore, not cast.
    const prepared = Object.entries(record?.subjects ?? {}).filter(([key, e]) => !e.extra && (e.met?.count ?? 0) === 0 && (e.chapter || key.startsWith("Name.") || e.cast) && ["People", "Beasts"].includes(e.kind))
      .map(([key, e]) => shape({ key, ...e })).sort((a, b) => L.chapterSort(a.chapter, b.chapter) || a.name.localeCompare(b.name));
    const all = [...met, ...extras, ...prepared].filter(hit);
    const owes = (f) => f.wantsProfile && !f.hasProfile;
    const noProfileCount = all.filter(owes).length;
    const current = String(currentChapter ?? "");
    const filterId = state.filter || (state.noProfileOnly ? "noProfile" : "all");
    const tests = { all: () => true, met: (f) => f.count > 0, masked: (f) => f.masked && !f.revealed, noProfile: owes, chapter: (f) => !!current && f.chapter === current };
    const ids = ["all", "met", "masked", "noProfile", ...(current ? ["chapter"] : [])];
    const active = ids.includes(filterId) ? filterId : "all";
    const filters = ids.map((id) => ({ id, label: t(`LOREKEEPER.Ledger.Filter.${id}`, { chapter: current }), count: all.filter(tests[id]).length, active: id === active }));
    const faces = all.filter(tests[active]);
    // Grouped by chapter: the current chapter first, then the books' order, then Elsewhere, then the extras.
    const byGroup = new Map();
    for (const f of faces) { const g = f.extra ? "\u0000extras" : (f.chapter || ""); (byGroup.get(g) ?? byGroup.set(g, []).get(g)).push(f); }
    const order = [...byGroup.keys()].sort((a, b) => {
      const rank = (k) => (k === "\u0000extras" ? 3 : !k ? 2 : k === current ? 0 : 1);
      return (rank(a) - rank(b)) || L.chapterSort(a, b);
    });
    // A chapter folds away (0.60.0); a search opens every one.
    const folded = new Set(q ? [] : (state.collapsed ?? []));
    const idOf = (k) => (k === "\u0000extras" ? "extras" : k ? `c:${k}` : "elsewhere");
    // A small chapter whose name is no chapter's asks "not a chapter?" on its own heading (0.64.0).
    const asks = new Map(L.chaptersToAsk(record, { current, kept }).map((a) => [a.chapter, a]));
    const groups = order.map((k) => ({ key: k, id: idOf(k), label: k === "\u0000extras" ? t("LOREKEEPER.Faces.Extras") : (k || t("LOREKEEPER.Faces.Elsewhere")), current: !!k && k === current, count: byGroup.get(k).length, faces: byGroup.get(k),
      collapsed: folded.has(idOf(k)), toggleText: t(folded.has(idOf(k)) ? "LOREKEEPER.Faces.Unfold" : "LOREKEEPER.Faces.Fold"),
      ask: asks.has(k) ? { hint: t("LOREKEEPER.Faces.NotAChapterHint", { count: asks.get(k).count }) } : null }));
    // What the last To Elsewhere moved, with its Undo, until undone or put away.
    // Only while one of its faces is still in Elsewhere (review: after a restore, its Undo did nothing).
    const stillMoved = (state.chapterMoved?.keys ?? []).some((k) => { const e = record?.subjects?.[k]; return e && !e.chapter && !e.chapterSet; });
    const moved = stillMoved ? { text: t("LOREKEEPER.Faces.MovedToElsewhere", { chapter: state.chapterMoved.chapter, names: (state.chapterMoved.names ?? []).join(", ") }) } : null;
    const face = faces.find((f) => f.selected) ?? null;
    if (face) {
      face.ties = L.faceTies(record, face.key, relationshipsText, { t }); face.proposalCount = face.ties.filter((x) => x.proposed).length; face.hasTies = face.ties.length > 0;
      // Read first, edit on demand (0.63.0): a line a tie, the pencil's line opened into the Web's own editor.
      const tied = new Set(face.ties.filter((x) => !x.proposed).map((x) => x.otherKey));
      const adding = state.tieAdding ? L.webModel(record, { isGM: true }).nodes.filter((n) => !n.kind && n.key !== face.key && !tied.has(n.key)).map((n) => ({ key: n.key, name: n.name })).sort((p, q) => p.name.localeCompare(q.name)) : null;
      const own = record?.subjects?.[face.key];
      face.tiesHtml = L.faceTiesHtml({ name: own?.mask?.realName || own?.name || "", rows: face.ties.filter((x) => !x.proposed), suggested: face.ties.filter((x) => x.proposed), open: state.tieOpen ?? null, adding, pick: state.tieAddPick ?? null, suggestPick: state.tieSuggestPick ?? null }, { t });
      // The picked face beside the list: its standing, its factions and what the players hold, in words.
      const entry = record?.subjects?.[face.key] ?? {};
      const word = L.standingWord(L.standingOf(entry));
      face.standing = { word, label: t(`LOREKEEPER.Standing.${word}`) };
      face.factions = (entry.factions ?? []).map((id) => (record?.factions ?? []).find((f) => f.id === id)).filter(Boolean).map((f) => ({ id: f.id, name: f.name, colour: f.colour, ink: L.factionInk?.(f.colour) ?? "dark" }));
      const held = face.held.filter((x) => x.on).map((x) => x.label);
      face.heldText = held.length ? t("LOREKEEPER.Faces.Held", { tiers: held.join(", ") }) : t("LOREKEEPER.Faces.HeldNone");
      // A card a band (0.103.0): the world's name for it, what it means here, and whether the party holds it.
      const words = L.bandWordsNow?.() ?? null;
      face.bandCards = face.held.map((x) => ({ band: x.band, on: x.on, name: L.bandName ? L.bandName(x.band, { kind: entry.kind, words, t }) : x.label,
        meaning: L.bandMeaning ? L.bandMeaning(x.band, { words, t }) : "", state: t(x.on ? "LOREKEEPER.Faces.BandKnown" : "LOREKEEPER.Faces.BandNot") }));
    }
    return { faces, groups, moved, filters, face, hasFaces: faces.length > 0, facesQuery: state.facesQuery ?? "", noProfileCount, noProfileOnly: active === "noProfile",
      allFolded: groups.length > 0 && groups.every((g) => g.collapsed), foldAllText: t(groups.length > 0 && groups.every((g) => g.collapsed) ? "LOREKEEPER.Faces.OpenAll" : "LOREKEEPER.Faces.FoldAll"),
      noProfileLabel: t("LOREKEEPER.Faces.NoProfileCount", { count: noProfileCount }) };
  };

  // Destructured inside the IIFE, never at the top of the file: a top-level
  // `const { ApplicationV2 }` collides with another module's identical declaration.
  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

  const emptyState = () => ({ rows: [], selectedRowId: null, subject: null, subjectRowId: null, candidates: [], chosenUuid: null, ruling: null, harvested: null, edits: null,
    treatNatural: {}, befellDraft: "", searchQuery: "", searchResults: [], offered: [], tab: "lore", faceKey: null, facesQuery: "", aliasDraft: null, noteDraft: null,
    sceneRows: [], sceneMarks: {}, sceneLore: {}, pickedSceneKey: null, tellBand: "common", tellUserId: null, sceneName: "", sceneId: null });

  class LorekeeperCard extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-lorekeeper-card",
      tag: "div",
      classes: ["lorekeeper"],
      window: { title: "LOREKEEPER.Title", icon: "fa-solid fa-book-open-reader", resizable: true },
      position: { width: 940, height: 680 },
      actions: {
        selectRow: LorekeeperCard.#onSelectRow,
        dismissRow: LorekeeperCard.#onDismissRow, undoDismiss: LorekeeperCard.#onUndoDismiss,
        pickSubject: LorekeeperCard.#onPickSubject,
        pickCandidate: LorekeeperCard.#onPickCandidate,
        toggleNatural: LorekeeperCard.#onToggleNatural,
        whisperRoller: LorekeeperCard.#onWhisperRoller,
        whisperAll: LorekeeperCard.#onWhisperAll,
        reveal: LorekeeperCard.#onReveal,
        ruling: LorekeeperCard.#onRuling,
        useRuling: LorekeeperCard.#onUseRuling,
        nothing: LorekeeperCard.#onNothing,
        addBefell: LorekeeperCard.#onAddBefell,
        rebuild: LorekeeperCard.#onRebuild,
        openSubject: LorekeeperCard.#onOpenSubject,
        tabLore: LorekeeperCard.#onTab,
        tabFaces: LorekeeperCard.#onTab,
        pickFace: LorekeeperCard.#onPickFace,
        met: LorekeeperCard.#onMet,
        mask: LorekeeperCard.#onMask,
        revealFace: LorekeeperCard.#onRevealFace, unmaskFace: LorekeeperCard.#onUnmaskFace,
        extra: LorekeeperCard.#onExtra,
        openEntry: LorekeeperCard.#onOpenEntry,
        paste: LorekeeperCard.#onPaste,
        showFace: LorekeeperCard.#onShowFace,
        readChat: LorekeeperCard.#onReadChat,
        readBooks: LorekeeperCard.#onReadBooks,
        filterNoProfile: LorekeeperCard.#onFilterNoProfile,
        filterFaces: LorekeeperCard.#onFilterFaces,
        toggleFacesGroup: LorekeeperCard.#onToggleFacesGroup,
        foldFacesGroups: LorekeeperCard.#onFoldFacesGroups,
        faceDossier: LorekeeperCard.#onFaceDossier,
        openLearned: (event, target) => L.openDossier({ key: target?.dataset?.key }),
        // From the last face in the Faces tab's pane (0.181.0): its lore writer, or straight to the Lore tab with it chosen to tell.
        lastWrite: (event, target) => { if (game.user?.isGM) L.openLoreWriter?.(target?.dataset?.key); },
        lastTell: LorekeeperCard.#onLastTell,
        restoreBackup: () => L.restoreBackupNow(),
        fillProfiles: LorekeeperCard.#onFillProfiles,
        importProfiles: LorekeeperCard.#onImportProfiles,
        readNotes: LorekeeperCard.#onReadNotes,
        confirmTie: LorekeeperCard.#onConfirmTie,
        dismissTie: LorekeeperCard.#onDismissTie,
        confirmAllTies: LorekeeperCard.#onConfirmAllTies,
        chapterToElsewhere: LorekeeperCard.#onChapterToElsewhere, keepChapter: LorekeeperCard.#onKeepChapter, undoChapterMove: LorekeeperCard.#onUndoChapterMove, dismissChapterMove: LorekeeperCard.#onDismissChapterMove,
        openWeb: () => L.openWeb(),
        openFactionPage: (event, target) => L.openFactionPage?.(target?.dataset?.id || null),
        openTimeline: () => L.openTimeline(),
        openSessions: () => L.openSessions(),
        openGallery: () => L.openGallery(),
        recap: () => L.postRecap(),
        exportRecord: () => L.exportRecordNow(),
        importRecord: () => L.importRecordNow(),
        selfCheck: () => L.runSelfCheck(),
        rehearse: () => L.openRehearsal(),
        whatsNew: () => L.openWhatsNew(),
        gettingStarted: () => L.openGettingStarted(),
        addGuide: () => L.addGuideNow(),
        addExample: () => L.addExampleFaceNow(),
        trySizeUp: () => L.trySizeUpNow(),
        tieReview: () => L.openTieReview(),
        partyTies: () => L.openPartyTies(),
        thinPages: () => L.openThinPages(),
        // 0.133.0 (the spoiler check).
        spoilerSweep: () => L.openSpoilerCheck(),
        heroHomes: () => L.openHeroHomes(),
        draftLore: () => L.openDraftLore(),
        gaps: () => L.openGaps(),
        catchUp: () => L.openCatchUp(),
        health: () => L.openHealth(),
        backups: () => L.openBackups(),
        whoKnows: () => L.openWhoKnows(),
        toCompendium: () => L.loreToCompendium(),
        openNight: () => L.openNight(),
        openBoard: () => L.openBoard(),
        sessionEnd: () => L.sessionEnd(),
        prune: () => L.pruneNow(),
        giveSizeUp: () => L.giveSizeUp(),
        story: () => L.storyDialog(),
        mergeFaces: LorekeeperCard.#onMergeFaces,
        foldFaces: () => L.foldDialog(),
        personasScene: () => L.givePersonasToChosen(),
        tabScene: LorekeeperCard.#onTab,
        tabMap: LorekeeperCard.#onTab,
        // The Session tab (0.129.0): everything about a session in one place.
        tabSession: LorekeeperCard.#onTab,
        sessionPrevious: () => L.sessionPreviousNow(), clockStart: () => L.clockStartNowNow?.(), beginTonight: () => L.openBeginTonight?.(), sagaEnd: () => L.openSagaEnd?.(), rollsNight: () => L.postRollsOfTheNight?.(),
        lastTime: async () => { if (!(await L.postLastTime?.({ manual: true }))) ui.notifications?.info?.(t("LOREKEEPER.LastTime.Nothing")); },
        sagaSession: LorekeeperCard.#onSagaSession,
        // Secrets for tonight and the prep page (0.132.0).
        copyLetter: () => L.copyLetterNow(),
        loreCheck: () => L.openLoreCheck?.(),
        // 1.8.0: tonight's beats (S5), Next time (S8), the last saga read.
        beatAdd: () => L.addBeatDialog?.(), beatRemove: (event, target) => L.dropBeatNow?.(target?.dataset?.id), nextTime: () => L.nextTimeDialog?.(),
        sagaRead: async (event, target) => { const page = await fromUuid(target?.dataset?.uuid ?? ""); if (page) L.openPage?.(page); },
        secretOwn: () => L.secretOwnDialog(), secretFromLore: () => L.secretFromLoreDialog(), secretRemove: (event, target) => L.removeSecretNow(target?.dataset?.id),
        writePrep: async () => { const page = await L.writePrepPage?.(); if (page) page.parent?.sheet?.render(true, { pageId: page.id }); },
        mapView: LorekeeperCard.#onMapView,
        tabSettings: LorekeeperCard.#onTab,
        openLook: LorekeeperCard.#onLook,
        foldRail: LorekeeperCard.#onFoldRail,
        room: LorekeeperCard.#onRoom,
        mapWindow: () => L.openWeb(),
        mapUnfocus: LorekeeperCard.#onMapUnfocus,
        mapZoomIn: LorekeeperCard.#onMapZoomIn,
        mapZoomOut: LorekeeperCard.#onMapZoomOut,
        mapFit: LorekeeperCard.#onMapFit,
        pickSceneRow: LorekeeperCard.#onPickSceneRow,
        alikeRoll: LorekeeperCard.#onAlikeRoll,
        alikeLeave: LorekeeperCard.#onAlikeLeave,
        tellWhisper: LorekeeperCard.#onTellWhisper,
        tellAll: LorekeeperCard.#onTellAll,
        tellReveal: LorekeeperCard.#onTellReveal,
        openDramatis: LorekeeperCard.#onOpenDramatis,
        openCast: () => L.openCast?.(),
        openTables: () => L.openTables?.(),
        openVoiceLines: () => L.openVoiceLines?.(),
        openVoices: LorekeeperCard.#onVoices,
        openSources: function () { this.showSettings("sources"); return this.render(); },
        openNames: function () { this.showSettings("names"); return this.render(); },
        openScenePage: LorekeeperCard.#onOpenScenePage,
        sceneHandout: LorekeeperCard.#onSceneHandout,
        sceneMood: LorekeeperCard.#onSceneMood
      }
    };

    static PARTS = { body: { template: "modules/the-lorekeeper/templates/card.hbs", scrollable: [".lk-body"] } };

    state = emptyState();
    #searchTimer = null;

    async _prepareContext() {
      const record = L.getRecord();
      const entryUuids = {};
      for (const p of L.dramatisJournal?.()?.pages?.contents ?? []) {
        const key = foundry.utils.getProperty(p, `flags.${L.ID}.subjectKey`);
        if (key) entryUuids[key] = p.uuid;
      }
      const dramatisHtmlFor = (key) => L.dramatisPage?.(key)?.text?.content ?? null;
      const relationshipsText = this.state.faceKey ? (L.profileFromBlocks(L.blocks(dramatisHtmlFor(this.state.faceKey) ?? ""))?.Relationships ?? "") : "";
      const players = (game.users?.contents ?? []).filter((u) => u.active && !u.isGM).map((u) => ({ id: u.id, name: u.name }));
      const card = L.cardContext(this.state, { record, dcs: L.dcsSetting(), t });
      // The Faces tab's heavy reads (each face's page, the book, every actor) only on that tab (runtime audit): the others need its count alone.
      const facesTab = this.state.tab === "faces";
      const profileBook = facesTab ? ((await L.readyProfileBook?.()) ?? {}) : {};
      const faceActors = facesTab ? (L.actorsByFace?.() ?? new Map()) : new Map();
      const faces = L.facesContext({ ...this.state, collapsed: L.setting("facesCollapsed") ?? [] }, { record, t, entryUuids, dramatisHtmlFor: facesTab ? dramatisHtmlFor : () => null, relationshipsText, currentChapter: L.currentChapter?.() ?? "", kept: L.chaptersKept?.() ?? [], inBook: facesTab ? (key, e) => L.bookWritesFor?.(key, e, profileBook, faceActors) : () => false });
      const scene = L.sceneContext(this.state, { record, t, players });
      // The Scene count stands before the tab is first opened: the people on the scene, one per face.
      const onScene = scene.sceneRows?.length || L.countSceneFaces?.(globalThis.canvas?.scene?.tokens?.contents ?? []) || 0;
      const tabCounts = { lore: card.rows?.length ?? 0, faces: faces.filters?.[0]?.count ?? 0, scene: onScene, loreNew: !!this.state.loreNew && this.state.tab !== "lore" };
      const ago = (at) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60000)); return m < 60 ? t("LOREKEEPER.Learned.Minutes", { n: m }) : m < 1440 ? t("LOREKEEPER.Learned.Hours", { n: Math.round(m / 60) }) : new Date(at).toLocaleDateString(); };
      const learned = L.learnedBySubject(L.recentLearned(record, { limit: 60 })).map((x) => ({ ...x, tier: t(`LOREKEEPER.Tier.${x.band}`), when: ago(x.at), img: L.faceArt?.(x.key, { isGM: true, record }) ?? "", whoName: x.who || t("LOREKEEPER.Learned.Party"),
        more: x.count > 1 ? t("LOREKEEPER.Learned.Reads", { n: x.count }) : "", held: L.BANDS.map((b) => ({ band: b, on: !!record.subjects?.[x.key]?.bands?.[b]?.text?.length, label: t(`LOREKEEPER.Tier.${b}`) })) }));
      // No face picked on the Faces tab: the last one touched stands in the pane (0.181.0).
      const lastFace = facesTab && !faces.face ? L.lastFaceModel(record, { touched: L.lastFaceKey ?? null, t,
        seemOf: (key) => L.hurryModel?.(record, key, { sections: L.pageSections?.(key) ?? {}, t, characters: L.partyCharacters?.() ?? [] })?.speak ?? "",
        missingOf: (key) => { const c = L.profileCheck?.(L.pageSections?.(key) ?? {}, { t }); return c && !c.full ? c.summary : ""; } }) : null;
      // The windows opened during play, beside the tabs (0.60.0).
      const views = L.VIEW_BUTTONS.map((a) => ({ action: a, icon: L.TOOLS[a].icon, label: t(L.TOOLS[a].label), hint: t(L.TOOLS[a].hint) }));
      // The three most used beside the tabs, the rest under More (0.100.0).
      const viewsMain = views.filter((v) => L.VIEW_MAIN.includes(v.action)), viewsMore = views.filter((v) => !L.VIEW_MAIN.includes(v.action));
      // The rail's groups (0.103.0): Tonight at the table; the story's windows; folded to icons on request.
      // The portrait gallery says so on the rail (found live: "Faces" twice, the tab and the window).
      const railName = (v) => (v.action === "openGallery" ? { ...v, label: t("LOREKEEPER.Rail.Gallery") } : v);
      const railTable = views.filter((v) => L.RAIL_TABLE.includes(v.action)).map(railName), railStory = views.filter((v) => !L.RAIL_TABLE.includes(v.action)).map(railName);
      const isLook = this.state.tab === "settings" && this.state.settingsGroup === "colours";
      // The session's running time on an hourglass (0.84.0), the GM's; clock-world.js keeps it to the minute.
      const clock = L.clockCardText?.() ?? "";
      // The three rooms (1.25.0, the owner's look B): the strip across the top, the open room's doors, and its own page when no tab is open.
      const isRoom = this.state.tab === "room";
      const rooms = L.roomsModel({ room: this.state.room ?? "table", tab: isLook ? "look" : this.state.tab, counts: { lore: tabCounts.lore, scene: tabCounts.scene, faces: tabCounts.faces }, fresh: { lore: tabCounts.loreNew },
        has: (a) => typeof LorekeeperCard.DEFAULT_OPTIONS.actions?.[a] === "function", t });
      // The bound book (1.28.0, cover A): a room's own page is the book's first spread, the title page and the contents; the gear keeps its doors.
      const book = isRoom && rooms.room !== "setup" ? this.#bookModel(rooms, tabCounts) : null;
      // 1.85.0: Voices and tells on the strip and at the head of the contents; its page is lit there, not under Setup.
      const voices = { ...(L.voicesFront?.() ?? {}), on: this.state.tab === "settings" && this.state.settingsGroup === "voices" && !!this.state.settingsDesk && !this.state.settingsTools };
      if (voices.on) for (const r of rooms.rooms) r.on = false;
      return { ...card, ...faces, ...scene, ...(isRoom ? { isLore: false } : {}), isRoom, rooms, voices, book, tabCounts, views, viewsMain, viewsMore, railTable, railStory, railFolded: !!L.setting("railFolded"), isLook, learned, lastFace, clock, settingsHtml: this.state.tab === "settings" ? this.#settingsHtml() : "", session: this.state.tab === "session" ? this.#sessionCtx() : null };
    }

    /** The book's first spread (1.28.0): its name, who keeps it, the newest saga's opening and the three rooms as contents. */
    #bookModel(rooms, tabCounts) {
      const has = (a) => typeof LorekeeperCard.DEFAULT_OPTIONS.actions?.[a] === "function";
      const counts = { lore: tabCounts.lore, scene: tabCounts.scene, faces: tabCounts.faces };
      const byId = Object.fromEntries(["before", "table", "after"].map((id) => [id, L.roomsModel({ room: id, tab: "room", counts, fresh: { lore: tabCounts.loreNew }, has, t })]));
      let since = "", sinceWhen = "";
      try {
        const pages = L.sagaPages?.() ?? [];
        const newest = [...pages].sort((a, b) => (Number(a?.flags?.[L.ID]?.number) || a?.sort || 0) - (Number(b?.flags?.[L.ID]?.number) || b?.sort || 0)).at(-1);
        if (newest) { since = L.bookSince(newest.text?.content ?? ""); sinceWhen = newest.name ?? ""; }
      } catch { /* no sagas yet */ }
      const book = L.bookNow();
      return { id: book, title: L.bookTitleNow(t), rule: L.BOOKS[book].rule, by: t("LOREKEEPER.Book.KeptBy", { name: game.user?.name ?? "" }), since, sinceWhen,
        contents: L.bookContents(byId, rooms.room).map((c) => ({ ...c, roman: ["I", "II", "III"][c.n - 1] })) };
    }

    /** The world's journal tree for the Lore sources group, as the GM has it open and filtered (0.49.0). */
    #sourcesTree() {
      // The Lorekeeper's own folder and journals are never offered (review).
      const folders = (game.folders?.contents ?? []).filter((f) => f.type === "JournalEntry").map((f) => ({ id: f.id, name: f.name, parent: f.folder?.id ?? null, own: L.isOwnFolderName(f.name) }));
      const journals = (game.journal?.contents ?? []).map((j) => ({ id: j.id, name: j.name, folder: j.folder?.id ?? null, pages: j.pages?.size ?? 0,
        own: !!["lore", "dramatis", "rulings", "handouts"].some((k) => j.flags?.[L.ID]?.[k]) }));
      const sources = L.setting("sources") ?? [];
      return L.sourcesTree({
        folders, journals, sources,
        packs: (game.packs?.contents ?? [...(game.packs?.values?.() ?? [])]).filter((p) => p.documentName === "JournalEntry").map((p) => ({ id: p.collection, name: p.title ?? p.metadata?.label ?? p.collection })),
        // At first, the folders on the way to every source being read are open, so each shows ticked (live).
        open: (this.state.sourcesOpen ??= L.sourcesOpenAt(sources, { folders, journals })), query: this.state.sourcesQuery ?? ""
      });
    }

    /** The Session tab (0.129.0): tonight as the clock sees it, its buttons, the last sessions, and the session's settings. */
    #sessionCtx() {
      const record = L.getRecord(), state = L.clockState?.() ?? L.clockIdle();
      const marks = L.sagaMarksFrom?.(L.setting("sagaMarks"), null)?.marks ?? { count: 0 };
      const tonight = L.sessionTonight(state, { cfg: L.clockCfg?.() ?? {}, clockOn: L.setting("sessionClock") !== false, on: (L.clockConnected?.() ?? []).length, left: L.clockWho?.().left ?? [], n: L.sessionNumberNow?.() ?? (Number(marks.count) || 0) + 1, t });
      const day = (at) => { const d = new Date(at ?? ""); return Number.isFinite(d.getTime()) ? d.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" }) : ""; };
      const names = new Map((game.actors?.contents ?? []).map((a) => [a.id, a.name]));
      const spans = L.sagaSessionSpans?.(record, Date.now()) ?? null;
      const all = L.sessionsModel?.(record, { isGM: true, viewerId: game.user?.id ?? null, charName: (id) => names.get(id) ?? "" }) ?? [];
      const past = all.slice(0, 5).map((x) => ({ key: x.key, label: x.label, when: day(x.at), met: (x.met ?? []).slice(0, 3).map((m) => m.name).join(", "),
        sagaLabel: spans && L.sagaPageFor ? t(L.sagaPageFor(x.key, spans) ? "LOREKEEPER.Saga.RewriteSession" : "LOREKEEPER.Saga.WriteSession") : "" }));
      const secrets = L.secretsNow?.() ?? { rows: [], counts: { found: 0, total: 0 } };
      // Told tonight (0.191.0): a row a person, the bands earned tonight lit, the lines under it.
      const told = L.toldTonight?.(record) ?? null;
      // 1.8.0 (S2A): the moment leads (before, during, after); the plan opens during, Before the next after.
      const moment = L.sessionMoment?.({ phase: tonight.phase === "manual" ? (state.phase ?? "idle") : tonight.phase, sagaSince: Number(marks.since) || 0 }) ?? "before";
      const beatList = L.beatsNow?.() ?? [];
      const beats = { rows: beatList.map((b) => ({ ...b, carriedLine: b.carried ? t(b.carried === 1 ? "LOREKEEPER.Beats.CarriedOne" : "LOREKEEPER.Beats.Carried", { n: b.carried }) : "" })), counts: L.beatsCounts?.(beatList) ?? { done: 0, total: 0 } };
      const cliff = L.cliffNow?.()?.text ?? "";
      const nextTime = L.nextTimeNow?.() ?? null;
      const lastSaga = (L.sagaJournal?.()?.pages?.contents ?? []).filter((p) => p.flags?.[L.ID]?.saga && p.flags?.[L.ID]?.until).sort((a, b) => (Number(b.flags[L.ID].until) || 0) - (Number(a.flags[L.ID].until) || 0))[0]?.uuid ?? "";
      const number = L.sessionNumberNow?.() ?? (Number(marks.count) || 0) + 1;
      return { tonight, number, past, secrets, told, more: all.length > past.length, greet: !!L.clockGreeting?.(state), canStart: L.setting("sessionClock") !== false && state.phase !== "running", settingsOpen: this.state.sessionSetOpen ?? false, pastOpen: this.state.sessionPastOpen ?? false, settings: L.settingsModel ? L.settingsHtml(this.#settingsModel(), "session") : "",
        moment, isBefore: moment === "before", isDuring: moment === "during", isAfter: moment === "after", beats, cliff, nextTime, lastSaga,
        nextHtml: nextTime ? L.nextTimeHtml(nextTime, { cliff: L.cliffNow?.() ?? null, t }) : "", nextN: moment === "during" ? number + 1 : number,
        planOpen: this.state.sessionPlanOpen ?? moment === "during", nextOpen: this.state.sessionNextOpen ?? moment === "after" };
    }
    /** Every group's options as Settings draws them. */
    #settingsModel() {
      // A setting asked for by name behind Show more: its page is drawn with that open (1.87.0), so there is a row to scroll to at once.
      const lit = this.state.settingsLit, behind = lit ? L.SETTING_PAGES.find((p) => p.more.includes(lit))?.id : null;
      const get = (k) => (k === "settingsFolded" && behind ? [...(L.setting(k) ?? []), `+${behind}.more`] : L.setting(k));
      return L.settingsModel({ isGM: true, get, t, voices: L.installedVoices?.() ?? [], active: (id) => !!game.modules.get(id)?.active,
        packs: (L.packs?.() ?? []).map((p) => ({ id: p.id, title: L.packTitle?.(p.id) ?? p.title })), detected: L.activePackId?.({ setting: "auto", roots: L.sourceRoots?.() ?? [] }) ?? null,
        pack: L.packSummary?.(L.campaignNow?.()) ?? null,
        // Tables the players roll (1.4.0): the world's RollTable folders, by name.
        teller: L.tellerPick?.() ?? null,
        tableFolders: (game.folders?.contents ?? []).filter((f) => f.type === "RollTable").map((f) => ({ id: f.id, name: f.name })).sort((a, b) => a.name.localeCompare(b.name)) });
    }
    static async #onSagaSession(event, target) {
      const key = target?.dataset?.key;
      if (!key) return;
      target.disabled = true;
      try { const page = await L.writeSessionSaga?.(key); if (page) L.openPage?.(page); } catch (err) { console.warn(`${L.ID} | the session's saga`, err); }
      finally { target.disabled = false; this.render(); }
    }

    /** The Settings tab: the groups down the side, the chosen one's options (or the colours panel) beside them. */
    #settingsHtml() {
      if (!L.settingsModel) return `<p class="lk-muted lk-settings-stale">${L.escape(t("LOREKEEPER.SettingsTab.NeedsRestart"))}</p>`;
      // The campaign packs and which other modules are on (0.59.0).
      const model = this.#settingsModel();
      // 1.87.0: the short pages; Tools is a page of its own, and the prep pages are Before's.
      const group = L.settingsPageOf(this.state.settingsGroup) ?? "voices", tools = !!this.state.settingsTools, desk = group === "voices" && !!this.state.settingsDesk;
      // Look and feel (0.103.0): the look, the bands in the world's words, every colour folded below; Your screen (4C) above its options.
      const inkWho = this.state.inkWho ?? "table";
      const shownInk = inkWho === "table" ? L.inkResolve({ table: L.setting("tableInk") ?? {} }) : L.inkResolve({ table: L.setting("tableInk") ?? {}, mine: L.setting("ink") ?? {} });
      const body = group === "colours"
        ? (L.tableColourHtml?.({ now: L.tableNow(), t, siblingTitle: game.modules.get(L.tableNow().from ?? "")?.title ?? "" }) ?? "") + L.lookPanelHtml({ look: L.setting("look") ?? {}, words: L.bandWordsNow?.() ?? null, shown: shownInk, t,
          colours: L.colourPanelHtml({ isGM: true, target: inkWho, table: L.setting("tableInk") ?? {}, mine: L.setting("ink") ?? {}, place: this.state.inkPlace }, t) })
        : group === "screen" ? L.screenPanelHtml({ screen: L.setting("myScreen") ?? {}, t }) + L.settingsHtml(model, group)
        : group === "sources" ? L.sourcesPanelHtml(this.#sourcesTree(), t)
        : group === "factions" ? L.factionsIndexHtml(L.getRecord(), { t })
        // 1.10.0 (D1A): the Dramatis Personae has a window of its own; this group is the door to it.
        : group === "dramatis" ? L.castDoorHtml(L.getRecord(), { t })
        : group === "names" ? L.personaNamesPanelHtml({ own: L.setting("personaNames") ?? {}, kind: this.state.namesKind ?? "humanoid", preview: this.state.namesPreview ?? [], art: L.setting("personaArt") ?? {}, t })
        // Voices and tells (1.83.0): the page that reads and edits the lines, under who tells them (1.87.0).
        : desk ? `${L.settingRowHtml(model, "teller")}<div data-lk-voice-desk></div><p class="lk-set-part"><button type="button" class="lk-link-button" data-lk="settingsGroup" data-group="voices">${L.escape(t("LOREKEEPER.VoiceDesk.BackToPage"))}</button></p>`
        : L.settingsHtml(model, group);
      // A search typed above the groups shows every match in place of the group (0.61.0).
      const q = String(this.state.settingsQuery ?? "").trim();
      const main = q ? L.settingsSearchHtml(L.settingsSearch(model, q, { t }), { query: q, t }) : tools ? L.allToolsHtml(model, { t }) : body;
      // 1.85.0 (settings look A): every page opens the same way.
      const head = q ? "" : L.settingsHeadHtml(tools ? "tools" : group, { t });
      return `<div class="lk-settings">${L.settingsNavHtml(model, group, { query: this.state.settingsQuery ?? "", t, tools })}<div class="lk-set-main">${head}${main}</div></div>`;
    }
    /** Settings on one page (1.87.0): the page a group or a setting sits on now, the prep pages under Before. */
    showSettings(group = null, { key = null, desk = null } = {}) {
      const page = L.settingsPageOf?.(group, key) ?? group;
      Object.assign(this.state, { tab: "settings", room: L.PREP_PAGES?.includes(page) ? "before" : "setup", settingsGroup: page, settingsQuery: "", settingsTools: false, settingsDesk: !!desk });
      if (desk) L.voiceDeskView?.(desk);
    }

    #map = null;
    /** The Map tab: the web on the card's own canvas, keeping its places and view across the card's re-renders. */
    #mountMap() {
      const canvas = this.element?.querySelector?.(".lk-map-stage canvas.lk-web");
      const old = this.#map;
      old?.stop?.();
      if (!canvas) { this.#map = old ? { state: old.state, view: old.view, images: old.images, autoFit: old.autoFit, stop() {} } : null; return; }
      const map = new L.WebCanvas(canvas, { onOpen: (node) => L.openDossier?.({ key: node.key }), look: () => L.webLookNow?.() ?? {} });
      if (old?.state) { map.state = old.state; map.view = old.view; map.images = old.images; map.autoFit = old.autoFit; }
      this.#map = map;
      map.mount();
      if (old?.state) map.rebuild({ keep: true });
    }
    #cork = null;
    /** The Map tab's corkboard (0.47.0), the board first, the web a toggle away. */
    #mountCork() {
      this.#cork?.stop?.();
      const host = this.element?.querySelector?.(".lk-map-body .lk-cork-host");
      this.#cork = host ? new L.CorkBoard(host, { onOpen: (key) => L.openDossier?.({ key }) }) : null;
      this.#cork?.mount();
    }
    static #onMapView(event, target) { this.state.mapView = target?.dataset?.view === "web" ? "web" : "board"; this.render(); }
    static #onMapUnfocus() { this.#map?.unfocus?.(); this.#map?.fitAll?.(); }
    static #onMapZoomIn() { this.#map?.zoomBy?.(1.25); }
    static #onMapZoomOut() { this.#map?.zoomBy?.(1 / 1.25); }
    static #onMapFit() { this.#map?.fitAll?.(); }
    /** New faces and threads without a re-render, which would swap the canvas under the pointer. */
    refreshMapModel() { if (this.#map?.rebuild) this.#map.rebuild({ keep: true }); }

    /**
     * The shut book (1.39.0, as the Bestiary's 0.53.0): the campaign's board alone on a dark desk over the card, its title painted
     * on, a button. Laid again on every draw while shut; the rest of the card is inert under it, the title bar's finder and close stay.
     */
    #layCover() {
      const el = this.element, content = el?.querySelector?.(".window-content");
      if (!content) return;
      el.querySelector(".lk-shut-desk")?.remove();
      const desk = document.createElement("div");
      desk.className = "lk-shut-desk";
      const board = document.createElement("div");
      board.className = `lk-bboard lk-bboard-${L.bookOf(L.bookNow())} lk-shut-board`;
      board.setAttribute("role", "button"); board.tabIndex = 0;
      board.setAttribute("aria-label", t("LOREKEEPER.Cover.Label", { title: L.bookTitleNow(t) }));
      board.innerHTML = `<span class="lk-bboard-title">${L.escape(L.bookTitleNow(t))}</span>`;
      const hint = document.createElement("div"); hint.className = "lk-cover-hint"; hint.textContent = t("LOREKEEPER.Cover.Hint");
      desk.append(board, hint);
      board.addEventListener("click", () => this.openCover());
      content.append(desk);
      el.classList.add("lk-is-shut");
      for (const child of content.children) if (child !== desk) child.inert = true;
      // The cover takes the focus only from nothing or from this card, never from chat or a sheet.
      const a = document.activeElement;
      if (!a || a === document.body || el.contains(a)) board.focus({ preventScroll: true });
    }
    /** The cover opens: the board slides from the desk onto the right leaf, then swings open on the spine (the 1.28.0 board). */
    openCover({ swing = true } = {}) {
      if (!this.state.shut) return;
      this.state.shut = false;
      const el = this.element, content = el?.querySelector?.(".window-content");
      const desk = el?.querySelector?.(".lk-shut-desk"), board = desk?.querySelector?.(".lk-shut-board");
      for (const child of content?.children ?? []) child.inert = false;
      el?.classList.remove("lk-is-shut");
      const right = el?.querySelector?.(".lk-book-page .lk-bk-spread .lk-bk-right");
      const spread = el?.querySelector?.(".lk-book-page .lk-bk-spread");
      if (!swing || L.motionCalm?.() || !board || !right || !spread || !board.animate) { desk?.remove(); return; }
      const from = board.getBoundingClientRect(), to = right.getBoundingClientRect();
      desk.querySelector(".lk-cover-hint")?.remove();
      desk.classList.add("going");
      const slide = board.animate([{ transform: "translate(0, 0) scale(1)" },
        { transform: `translate(${to.left - from.left + (to.width - from.width) / 2}px, ${to.top - from.top + (to.height - from.height) / 2}px) scale(${to.width / from.width}, ${to.height / from.height})` }],
        { duration: 380, easing: "cubic-bezier(0.3, 0, 0.2, 1)", fill: "forwards" });
      const swingNow = () => { desk.remove(); L.bookBoard(spread, { title: L.bookTitleNow(t), book: L.bookNow() }); };
      slide.onfinish = swingNow;
      setTimeout(() => { if (desk.isConnected) swingNow(); }, 900);
    }

    _onRender() {
      const el = this.element;
      try { L.cardMotion?.(this, el); } catch (err) { console.warn(`${L.ID} | motion`, err); }
      // 1.39.0 (the GM: "closed at first ... click to the book like Bestiary"): opened afresh, the book lies shut on its cover on a
      // dark desk; a press, Enter, Space or an arrow swings it open on the contents. It replaces the board that swung by itself
      // the first time this sitting (1.28.0). Opened at a named place (a roll, Settings, a door) it skips the cover.
      try {
        if (this.state.shut && this.state.tab !== "room") this.state.shut = false;
        if (this.state.shut) this.#layCover(); else { el.querySelector(".lk-shut-desk")?.remove(); el.classList.remove("lk-is-shut"); }
        if (el.querySelector(".lk-book-page .lk-bk-spread")) bookOpened = true;
        if (!el.dataset.lkCoverKeys) {
          el.dataset.lkCoverKeys = "1";
          el.addEventListener("keydown", (ev) => {
            if (!this.state.shut || ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey || ev.target?.closest?.("input, textarea, select, [contenteditable]")) return;
            if (["Enter", " ", "ArrowLeft", "ArrowRight"].includes(ev.key)) { ev.preventDefault(); ev.stopPropagation(); this.openCover(); }
          });
        }
      } catch (err) { console.warn(`${L.ID} | the cover`, err); }
      // 1.16.0 (E2, the owner's B and A): one finder in the title bar.
      try { L.mountFinder?.(el); } catch (err) { console.warn(`${L.ID} | finder`, err); }
      try { this.#mountMap(); } catch (err) { console.warn(`${L.ID} | map`, err); }
      // The ties ready to tell, counted on the Web button (0.80.0).
      try { L.refreshPartyCount?.(); } catch (err) { console.warn(`${L.ID} | ties ready`, err); }
      // The Faces list by the keys (0.61.0): Up and Down pick as a click does, Enter opens the dossier.
      const list = el.querySelector("[data-lk-faces-keys]");
      if (list) {
        list.addEventListener("keydown", (ev) => {
          if (!["ArrowDown", "ArrowUp", "Enter"].includes(ev.key) || ev.target?.closest?.("input, select, textarea, button")) return;
          const keys = [...list.querySelectorAll(".lk-face[data-key]")].map((li) => li.dataset.key);
          if (!keys.length) return;
          // Handled here, and nowhere else: Foundry's own keys would also move a selected token or pan the map (review, 0.61.0).
          ev.preventDefault();
          ev.stopPropagation();
          if (ev.key === "Enter") { if (this.state.faceKey) L.openDossier?.({ key: this.state.faceKey }); return; }
          const i = keys.indexOf(this.state.faceKey);
          const next = ev.key === "ArrowDown" ? keys[i < 0 ? 0 : Math.min(keys.length - 1, i + 1)] : keys[i < 0 ? 0 : Math.max(0, i - 1)];
          if (next && next !== this.state.faceKey) { this.state.facesKeyFocus = true; return this.pickFace(next); }
        });
        if (this.state.facesKeyFocus) { this.state.facesKeyFocus = false; list.focus({ preventScroll: true }); list.querySelector(".lk-face.selected")?.scrollIntoView?.({ block: "nearest" }); }
      }
      this.#bindTies(el.querySelector(".lk-face-ties"));
      try { this.#mountCork(); } catch (err) { console.warn(`${L.ID} | board`, err); }
      // A secret ticked or unticked by hand (0.132.0).
      el.querySelectorAll("[data-lk-secret]").forEach((box) => box.addEventListener("change", () => L.markSecretNow?.(box.dataset.lkSecret, box.checked ? { by: game.user?.id ?? null, byName: "", at: new Date().toISOString(), how: "marked" } : null)));
      // The Session tab's settings fold stays as the GM left it across the minute's redraw (0.129.0).
      // 0.136.0: "This is session N", once, and every count agrees.
      el.querySelector("[data-lk-session-number]")?.addEventListener("change", (ev) => L.setSessionNumberNow?.(ev.target.value));
      el.querySelector(".lk-session-set")?.addEventListener("toggle", (ev) => { this.state.sessionSetOpen = ev.target.open; });
      el.querySelector(".lk-session-past-fold")?.addEventListener("toggle", (ev) => { this.state.sessionPastOpen = ev.target.open; });
      el.querySelector(".lk-session-plan")?.addEventListener("toggle", (ev) => { this.state.sessionPlanOpen = ev.target.open; });
      el.querySelector(".lk-session-next")?.addEventListener("toggle", (ev) => { this.state.sessionNextOpen = ev.target.open; });
      // A beat ticked or unticked (1.8.0, S5).
      el.querySelectorAll("[data-lk-beat]").forEach((box) => box.addEventListener("change", () => L.tickBeatNow?.(box.dataset.lkBeat, box.checked)));
      L.bindSettingsPanel?.(el.querySelector(".lk-settings"), { who: () => this.state.inkWho ?? "table", setWho: (w) => { this.state.inkWho = w === "mine" ? "mine" : "table"; }, setPlace: (p) => { this.state.inkPlace = p; },
        setGroup: (g) => this.showSettings(g), rerender: () => this.render(),
        setTools: () => { this.state.settingsTools = true; }, openDesk: (view) => this.showSettings("voices", { desk: view }),
        settingReset: (key) => (key === "teller" ? L.setTellerNow("auto") : game.settings.set(L.ID, key, L.settingDefault(key))),
        namesKind: () => this.state.namesKind ?? "humanoid", setNamesKind: (k) => { this.state.namesKind = k; this.state.namesPreview = []; },
        setNamesPreview: (list) => { this.state.namesPreview = list; },
        facSelected: () => { const ids = (L.getRecord().factions ?? []).map((f) => f.id); return ids.includes(this.state.facSelected) ? this.state.facSelected : ids[0] ?? null; }, setFacSelected: (id) => { this.state.facSelected = id; },
        sourcesTree: () => this.#sourcesTree(),
        toggleSourcesOpen: (id) => { const open = (this.state.sourcesOpen ??= new Set()); if (open.has(id)) open.delete(id); else open.add(id); },
        setSourcesQuery: (q) => { this.state.sourcesQuery = String(q ?? ""); this.state.sourcesFocus = true; },
        setSettingsQuery: (q) => { this.state.settingsQuery = String(q ?? ""); this.state.settingsSearchFocus = true; }, setLit: (key) => { this.state.settingsLit = key; },
        // The Dramatis Personae editor (0.67.0): who is picked, the find box, what was saved last; a guarded redraw after each save.
        dpSelected: () => this.state.dpSelected ?? null, setDpSelected: (key) => { this.state.dpSelected = key; this.state.dpSaved = null; },
        setDpQuery: (q) => { this.state.dpQuery = String(q ?? ""); this.state.dpFindFocus = true; }, setDpSaved: (what) => { this.state.dpSaved = what; },
        refresh: () => this.refresh() });
      if (this.state.dpFindFocus) { this.state.dpFindFocus = false; const f = el.querySelector("[data-lk-dp-find]"); if (f) { f.focus(); const n = f.value.length; f.setSelectionRange?.(n, n); } }
      this.#guardDp(el.querySelector(".lk-dp"));
      // The filter keeps its focus and caret across the redraw its typing causes.
      // The search keeps its focus and caret across the redraw its typing causes; a match's row lit and brought into view.
      if (this.state.settingsSearchFocus) { this.state.settingsSearchFocus = false; const f = el.querySelector("[data-lk-set-search]"); if (f) { f.focus(); const n = f.value.length; f.setSelectionRange?.(n, n); } }
      if (this.state.settingsLit) {
        const key = this.state.settingsLit;
        this.state.settingsLit = null;
        // A match behind Show more opens it (0.178.0), and the row is brought into view once the window has laid out (1.51.0).
        // 1.87.0 (found live): the row is found afresh each time, as opening Show more can redraw the page under it, and only the page
        // scrolls: scrollIntoView moved the window too, and the bar with Before and Setup slid out of sight.
        const bring = () => {
          const row = this.element?.querySelector?.(`[data-setting="${CSS.escape(key)}"]`)?.closest?.(".lk-set-row"), page = row?.closest?.(".lk-settings-body");
          if (!row) return;
          for (let fold = row.closest?.("details"); fold; fold = fold.parentElement?.closest?.("details")) if (!fold.open) fold.open = true;
          row.classList.add("lit");
          if (page) { const r = row.getBoundingClientRect(), p = page.getBoundingClientRect(); page.scrollTop += r.top - p.top - (p.height - r.height) / 2; }
        };
        bring();
        (globalThis.requestAnimationFrame ?? ((f) => setTimeout(f, 16)))(() => { setTimeout(bring, 60); setTimeout(bring, 350); });
      }
      if (this.state.sourcesFocus) { this.state.sourcesFocus = false; const f = el.querySelector("[data-lk-sources-filter]"); if (f) { f.focus(); const n = f.value.length; f.setSelectionRange?.(n, n); } }
      L.renderVoices?.(el.querySelector("[data-lk-voices]"));
      L.mountVoiceDesk?.(el.querySelector("[data-lk-voice-desk]"));
      const search = el.querySelector(".lk-search");
      if (search) {
        search.addEventListener("input", (ev) => {
          clearTimeout(this.#searchTimer);
          const q = ev.target.value;
          this.#searchTimer = setTimeout(() => this.search(q), 150);
        });
        if (this.state.searchQuery && document.activeElement !== search) { search.focus(); search.setSelectionRange(search.value.length, search.value.length); }
      }
      // Edits and the befell draft are kept in state on every keystroke, so a
      // re-render forced by another player's roll never loses what the GM typed.
      for (const box of el.querySelectorAll(".lk-text[contenteditable]")) {
        const keep = () => { this.state.edits = { ...(this.state.edits ?? {}), [box.dataset.band]: L.linesFromText(box.innerText) }; };
        box.addEventListener("input", keep);
        box.addEventListener("blur", keep);
      }
      const facesSearch = el.querySelector(".lk-faces-search");
      if (facesSearch) {
        facesSearch.addEventListener("input", (ev) => {
          clearTimeout(this.#searchTimer);
          const q = ev.target.value;
          this.#searchTimer = setTimeout(() => { this.state.facesQuery = q; this.render(); }, 150);
        });
        if (this.state.facesQuery && document.activeElement !== facesSearch) { facesSearch.focus(); facesSearch.setSelectionRange(facesSearch.value.length, facesSearch.value.length); }
      }
      const alias = el.querySelector(".lk-alias-input");
      if (alias) {
        alias.addEventListener("input", () => { this.state.aliasDraft = alias.value; });
        alias.addEventListener("change", () => this.#applyAlias());
      }
      const tellBand = el.querySelector(".lk-tell-band");
      if (tellBand) tellBand.addEventListener("change", () => { this.state.tellBand = tellBand.value; this.render(); });
      const tellPlayer = el.querySelector(".lk-tell-player");
      if (tellPlayer) tellPlayer.addEventListener("change", () => { this.state.tellUserId = tellPlayer.value; });
      const chapterSelect = el.querySelector(".lk-chapter-select");
      if (chapterSelect) chapterSelect.addEventListener("change", () => this.#applyChapter(chapterSelect.value));
      const note = el.querySelector(".lk-note-input");
      if (note) {
        note.addEventListener("input", () => { this.state.noteDraft = note.value; });
        note.addEventListener("change", () => this.#applyNote());
      }
      const befell = el.querySelector(".lk-befell-input");
      if (befell) {
        befell.addEventListener("input", () => { this.state.befellDraft = befell.value; });
        befell.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); LorekeeperCard.#onAddBefell.call(this, ev, befell); } });
      }
    }

    /**
     * A new pending roll: added, selected when none is, and the scene's subjects offered. `quiet` (0.175.0, audit): a Size Up the GM's
     * client answers by itself joins the list without opening the card or leaving the tab the GM is on.
     */
    pushRow(row, { quiet = false } = {}) {
      this.state.undoRows = null;
      if (quiet) {
        this.state.rows = L.addRow(this.state.rows, row);
        if (!this.state.selectedRowId) { this.state.selectedRowId = row.id; this.#followSelected({ quiet: true }); }
        if (this.rendered && this.state.tab === "lore" && !this.#typingTie()) return this.render();
        return null;
      }
      // 1.16.0 (D-LK1): open and pull to Lore only as the GM chose (Settings: When a roll comes in); else the Lore tab counts it.
      const how = L.rollOpensCard(L.setting?.("rollOpens"), { rendered: !!this.rendered });
      if (!how.toLore) {
        this.state.rows = L.addRow(this.state.rows, row);
        if (this.state.tab !== "lore") this.state.loreNew = true;
        if (!this.state.selectedRowId) { this.state.selectedRowId = row.id; this.#followSelected({ quiet: true }); }
        if (this.rendered && !this.#typingTie()) return this.render();
        return null;
      }
      // A tie's words being typed are saved first (review: the roll's redraw dropped them); leaving the box saves them.
      if (this.#typingTie()) globalThis.document.activeElement.blur();
      this.state.rows = L.addRow(this.state.rows, row);
      this.state.tab = "lore";
      // 1.51.0 (a rehearsal: a roll after Settings opened Lore under the Setup row): the room follows the tab.
      this.state.room = L.roomOfTab?.("lore", this.state.room) ?? this.state.room;
      this.state.loreNew = false;
      // 1.14.1 (audit A2): the suggestions and the subject follow the selected row, never the newest roll while another is selected.
      if (!this.state.selectedRowId) { this.state.selectedRowId = row.id; this.#followSelected(); }
      return this.render({ force: true });
    }

    /**
     * The selected row changed (1.14.1, audit A2): its own suggestions, and a subject that fits it. A roll at one face chooses that
     * face; otherwise the subject stays only when it is among the roll's suggestions (or the GM picked it with no roll waiting),
     * else it is cleared, so Whisper never stands ready to send one face's lore to another face's roller.
     */
    #followSelected({ quiet = false } = {}) {
      const row = this.#selectedRow();
      if (!row) return null;
      const { offered, targetKeys } = rowSubjects(row);
      this.state.offered = offered;
      const current = this.state.subject ?? null;
      const next = L.subjectForRow({ offered, targetKeys, current, pickedFreely: !!current && !this.state.subjectRowId });
      if (next && next === current) { this.state.subjectRowId = row.id; return null; }
      if (next) return this.chooseSubject(next, { quiet }).catch((err) => console.warn(`${L.ID} | card subject`, err));
      Object.assign(this.state, { subject: null, subjectRowId: null, candidates: [], chosenUuid: null, ruling: null, harvested: null, edits: null, bookNote: "" });
      return null;
    }

    /** A redraw that leaves the GM where they are: only an open card on the Lore tab, never while a tie's words are typed. */
    #quietRender() { return this.rendered && this.state.tab === "lore" && !this.#typingTie() ? this.render() : null; }

    search(query) {
      this.state.searchQuery = query;
      this.state.searchResults = L.searchSubjects(query, { pages: L.sourcePages(), actors: game.actors?.contents ?? [], scenes: game.scenes?.contents ?? [] });
      return this.render();
    }

    async chooseSubject(subject, { quiet = false } = {}) {
      this.state.subject = subject;
      // The roll it was chosen for (1.14.1): none when the GM picked it with no roll waiting.
      this.state.subjectRowId = this.state.selectedRowId ?? null;
      this.state.edits = null;
      this.state.ruling = null;
      this.state.harvested = null;
      const ruling = L.findRuling(subject.key);
      const pages = L.matchPages(subject, L.sourcePages()).map((p) => ({ ...p, isRuling: false }));
      if (ruling) pages.unshift({ uuid: ruling.uuid, name: ruling.name, journalName: t("LOREKEEPER.Journal.Rulings"), folderName: null, isRuling: true });
      this.state.candidates = pages;
      // A ruling as written, else the first page with lore, as a roll reads it (review, 0.60.0: an empty page of the GM's own leads the list).
      // 1.51.0 (found in a rehearsal: "nothing more to learn" on a face with eight clues hidden): the page is found as a roll finds it,
      // reading each page whole (L.ownLoreFor); the cached list can hold a page without its text, which sent the card to an empty one.
      let chosen = ruling ? pages[0].uuid : null;
      if (!chosen && L.ownLoreFor) { try { chosen = (await L.ownLoreFor(subject))?.sourceUuid ?? null; } catch { chosen = null; } }
      if (this.state.subject !== subject) return;
      this.state.chosenUuid = chosen ?? pages.find((p) => !p.isRuling && !L.isHarvestPage?.({ journalName: p.journalName }) && !L.isSceneOnlyPage?.(p, subject))?.uuid ?? pages[0]?.uuid ?? null;
      await this.resolveChosen({ quiet });
    }

    /** The chosen page read into bands: a ruling as written, a Bestiary page by its shape, any other by the harvest. */
    async resolveChosen({ quiet = false } = {}) {
      const subject = this.state.subject;
      const c = this.state.candidates.find((x) => x.uuid === this.state.chosenUuid) ?? null;
      this.state.edits = null;
      this.state.bookNote = "";
      // 1.14.1: a read for a subject the card has since left (a new roll chose another meanwhile) is dropped, never shown under the new one.
      const stale = () => this.state.subject !== subject;
      const draw = () => (stale() ? null : quiet ? this.#quietRender() : this.render());
      if (!c) { this.state.ruling = null; const h = await this.#withBook({ common: [], learned: [], secret: [] }, { noPage: true }); if (!stale()) this.state.harvested = h; return draw(); }
      const html = await L.pageHtml(c.uuid);
      if (stale()) return null;
      if (c.isRuling) { this.state.ruling = L.parseRuling(html); this.state.harvested = null; }
      // 0.127.0 (review): read as a roll reads a page (ownLoreFor: a harvest table, a scene-only page and a person's read-aloud are no lore), the book filling what it leaves empty.
      else {
        this.state.ruling = null;
        const h = await this.#withBook(L.isSceneOnlyPage(c, subject) ? { common: [], learned: [], secret: [] } : L.pageLore(c, L.loreHtmlFor(html, subject)));
        if (!stale()) this.state.harvested = h;
      }
      return draw();
    }

    /**
     * 0.127.0 (review): the bands a page leaves empty, or every band when no page matches, filled from the book a read gets (loreFor's
     * fill: the voice's creatures, then the campaign's people), so the card shows what Size Up would hand. A ruling stands alone.
     */
    async #withBook(harvested, { noPage = false } = {}) {
      const subject = this.state.subject;
      if (!subject || !L.bookLore) return harvested;
      let book = null;
      try { book = await L.bookLore(subject); } catch (err) { console.warn(`${L.ID} | card book lore`, err); return harvested; }
      if (this.state.subject !== subject) return harvested;
      if (noPage && L.BANDS.some((b) => book?.lore?.[b]?.length)) this.state.bookNote = t("LOREKEEPER.Reads.Book", { voice: L.bookVoiceName?.(book) ?? "" });
      return L.fillFromBook(harvested, book?.lore);
    }

    #context() {
      return L.cardContext(this.state, { record: L.getRecord(), dcs: L.dcsSetting(), t });
    }

    #selectedRow() {
      return this.state.rows.find((r) => r.id === this.state.selectedRowId) ?? null;
    }

    #dismiss(ids, { undoable = false } = {}) {
      // 1.15.0 (D-LK2): a dismiss by hand can be undone; every row that leaves is marked done so a reload does not bring it back.
      this.state.undoRows = undoable ? { rows: this.state.rows.filter((r) => ids.includes(r.id)), selectedRowId: this.state.selectedRowId } : null;
      L.markRowsHandled(ids);
      this.state.rows = this.state.rows.filter((r) => !ids.includes(r.id));
      // 1.14.1 (audit A2): the next row's own suggestions and subject, not the dismissed row's.
      if (ids.includes(this.state.selectedRowId)) { this.state.selectedRowId = this.state.rows[0]?.id ?? null; this.#followSelected(); }
    }
    /** A row answered elsewhere leaves the card (L.dismissRow): the next row followed as a dismiss does, quietly. */
    dismissElsewhere(id) {
      L.markRowsHandled([id]);
      this.state.rows = this.state.rows.filter((r) => r.id !== id);
      if (this.state.selectedRowId === id) { this.state.selectedRowId = this.state.rows[0]?.id ?? null; this.#followSelected({ quiet: true }); }
    }

    async #send(mode) {
      const ctx = this.#context();
      if (!ctx.canSend) return;
      const row = this.#selectedRow();
      const texts = Object.fromEntries(ctx.texts.map((x) => [x.band, x.lines]));
      const userIds = mode === "all" ? [...new Set(this.state.rows.map((r) => r.userId))] : mode === "roller" ? [row.userId] : [];
      const chosen = this.state.candidates.find((x) => x.uuid === this.state.chosenUuid);
      await L.sendReveal({ row, subject: this.state.subject, texts, skill: row.skill, mode, userIds, sourceUuid: chosen?.uuid ?? null });
      this.state.edits = null;
      this.#dismiss(mode === "all" ? this.state.rows.map((r) => r.id) : [row.id]);
      return this.render();
    }

    static #onSelectRow(event, target) {
      if (target.dataset.id === this.state.selectedRowId) return this.render();
      this.state.selectedRowId = target.dataset.id;
      // 1.14.1 (audit A2): the picked row's suggestions and subject, not the last row's.
      this.#followSelected();
      return this.render();
    }
    static #onDismissRow(event, target) { this.#dismiss([target.dataset.id], { undoable: true }); return this.render(); }
    /** 1.15.0 (D-LK2): the rows dismissed by hand come back, the picked one picked again. */
    static #onUndoDismiss() {
      const u = this.state.undoRows;
      this.state.undoRows = null;
      if (!u?.rows?.length) return this.render();
      L.markRowsHandled(u.rows.map((r) => r.id), { undo: true });
      for (const row of u.rows) this.state.rows = L.addRow(this.state.rows, row);
      this.state.rows.sort((a, b) => Number(a.at) - Number(b.at));
      if (u.selectedRowId && this.state.rows.some((r) => r.id === u.selectedRowId)) { this.state.selectedRowId = u.selectedRowId; this.#followSelected(); }
      return this.render();
    }
    /** 1.15.0 (D-LK2): rolls still waiting in recent chat come back onto the card at login, quietly. */
    restoreRows(found) {
      for (const { row } of found) this.state.rows = L.addRow(this.state.rows, row);
      if (!this.state.selectedRowId && this.state.rows.length) { this.state.selectedRowId = this.state.rows[0].id; this.#followSelected({ quiet: true }); }
      if (this.rendered) this.render();
    }
    static async #onPickSubject(event, target) {
      const key = target.dataset.key;
      const subject = [...this.state.offered, ...this.state.searchResults].find((s) => s.key === key);
      if (subject) await this.chooseSubject(subject);
    }
    static #onPickCandidate(event, target) { this.state.chosenUuid = target.dataset.uuid; return this.resolveChosen(); }
    static #onToggleNatural(event, target) { const id = target.dataset.id; this.state.treatNatural = { ...this.state.treatNatural, [id]: !this.state.treatNatural[id] }; return this.render(); }
    static #onWhisperRoller() { return this.#send("roller"); }
    static #onWhisperAll() { return this.#send("all"); }
    static #onReveal() { return this.#send("public"); }
    static async #onNothing() {
      const row = this.#selectedRow();
      if (!row) return;
      await L.sendNothing(row);
      this.#dismiss([row.id]);
      return this.render();
    }
    static async #onRuling() {
      const s = this.state;
      if (!s.subject) return;
      const source = s.ruling?.bands ?? s.harvested ?? { common: [], learned: [], secret: [] };
      const bands = Object.fromEntries(L.BANDS.map((b) => [b, s.edits?.[b] ?? source[b] ?? []]));
      await L.openRuling(s.subject, bands, { dcs: s.ruling?.dcs ?? L.dcsSetting(), skill: L.naturalSkill(s.subject, s.ruling) });
      await this.chooseSubject(s.subject);
    }
    static async #onUseRuling() {
      const s = this.state;
      if (!s.subject) return;
      const pages = (L.rulingsJournal()?.pages?.contents ?? []);
      if (!pages.length) return ui.notifications.warn(t("LOREKEEPER.Card.NoRulings"));
      const options = pages.map((p) => `<option value="${p.uuid}">${L.escape(p.name)}</option>`).join("");
      const uuid = await foundry.applications.api.DialogV2.prompt({
        window: { title: t("LOREKEEPER.Card.UseRuling") },
        content: `<p>${L.escape(t("LOREKEEPER.Card.UseRulingHint", { subject: s.subject.name }))}</p><select name="uuid">${options}</select>`,
        ok: { label: t("LOREKEEPER.Card.UseRuling"), callback: (event, button) => button.form.elements.uuid.value },
        rejectClose: false
      });
      if (!uuid) return;
      const page = await fromUuid(uuid);
      if (page) await L.attachRuling(page, s.subject.key);
      await this.chooseSubject(s.subject);
    }
    static async #onAddBefell(event, target) {
      const input = this.element.querySelector(".lk-befell-input");
      const text = input?.value ?? "";
      if (!this.state.subject || !text.trim()) return;
      await L.addBefell(this.state.subject, text);
      this.state.befellDraft = "";
      return this.render();
    }
    static async #onRebuild() {
      const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Card.Rebuild") }, content: `<p>${L.escape(t("LOREKEEPER.Card.RebuildHint"))}</p>`, rejectClose: false });
      if (!yes) return;
      await L.rebuildLore();
      ui.notifications.info(t("LOREKEEPER.Card.Rebuilt"));
      return this.render();
    }
    #face() {
      const e = L.getRecord().subjects[this.state.faceKey];
      return e ? { key: this.state.faceKey, name: e.mask?.realName || e.name, img: e.mask?.realImg || e.img, kind: e.kind } : null;
    }
    async #applyAlias() {
      const face = this.#face();
      const alias = String(this.state.aliasDraft ?? "").trim();
      if (!face || !alias) return;
      const e = L.getRecord().subjects[face.key];
      await L.maskFace(face, { alias, showFace: !!e?.mask?.showFace });
      this.state.aliasDraft = null;
      return this.render();
    }
    async #applyNote() {
      const face = this.#face();
      if (!face || this.state.noteDraft === null) return;
      await L.setNote(face, this.state.noteDraft);
      this.state.noteDraft = null;
      return this.render();
    }
    /** Look and feel from the rail (0.103.0): the Settings tab on its group. */
    /** Voices and tells (1.85.0), open on one of its three views. */
    static #onVoices(event, target) { this.showSettings("voices", { desk: target?.dataset?.view ?? "read" }); return this.render(); }
    static #onLook() { this.showSettings("colours"); return this.render(); }
    /** The rail folded to its icons, or opened again; kept for this GM. */
    static async #onFoldRail() { await game.settings.set(L.ID, "railFolded", !L.setting("railFolded")); return this.render(); }

    /** A room from the strip (1.25.0): its own page of doors. Pressing the room open now goes back to its page. */
    static #onRoom(event, target) {
      const id = target?.dataset?.room;
      // 1.29.0: a turn of the page to another room.
      if (L.ROOMS.some((r) => r.id === id) && id !== this.state.room) L.sound?.("page");
      if (L.ROOMS.some((r) => r.id === id)) this.state.room = id;
      this.state.tab = "room";
      return this.render();
    }

    static async #onTab(event, target) {
      this.state.tab = ["faces", "scene", "map", "settings", "session"].includes(target.dataset.tab) ? target.dataset.tab : "lore";
      this.state.room = L.roomOfTab?.(this.state.tab, this.state.room) ?? this.state.room;
      // 1.87.0: the Settings door opens the short pages, never a look or a prep page left open from another door.
      if (this.state.tab === "settings") this.showSettings(L.SETTING_PAGES?.some((p) => p.id === this.state.settingsGroup) ? this.state.settingsGroup : "voices");
      if (this.state.tab === "lore") this.state.loreNew = false;
      if (this.state.tab === "scene") { try { await this.loadScene(); } catch (err) { console.warn(`${L.ID} | scene`, err); } }
      return this.render();
    }

    /** The current scene's rows and marks, then every row's lore in the background. */
    async loadScene({ sceneId = null } = {}) {
      const scene = (sceneId && game.scenes?.get?.(sceneId)) || globalThis.canvas?.scene || game.scenes?.current || null;
      if (!scene) { this.state.sceneRows = []; this.state.sceneName = ""; return; }
      // Fresh every time: a ruling written since must show, and another scene's lore must not.
      this.state.sceneLore = {};
      this.state.sceneMarks = {};
      // The gathering is shared with the night view (night-world.js); the card may run in a harness without it.
      const gathered = L.gatherScene ? L.gatherScene(scene) : { rows: [], sceneName: scene.name ?? "", sceneId: scene.id ?? null };
      this.state.sceneRows = gathered.rows;
      this.state.sceneName = gathered.sceneName;
      this.state.sceneId = gathered.sceneId;
      // Two who would read alike (1.2.0, B1).
      try { this.state.sceneAlike = L.sceneAlike?.(scene) ?? []; } catch (err) { console.warn(`${L.ID} | alike`, err); this.state.sceneAlike = []; }
      if (this.state.pickedSceneKey && !this.state.sceneRows.some((r) => r.key === this.state.pickedSceneKey)) this.state.pickedSceneKey = null;
      const pages = L.sourcePages();
      const marks = {};
      for (const row of this.state.sceneRows) {
        const subject = this.#sceneSubject(row.key);
        marks[row.key] = L.rowMarks({ subject, pages, hasRuling: !!L.findRuling(row.key), dramatisHtml: L.dramatisPage?.(row.key)?.text?.content ?? null });
      }
      this.state.sceneMarks = marks;
      this.#loadSceneLore(pages).catch((err) => console.warn(`${L.ID} | scene lore`, err));
    }

    /** A subject for a scene row: the actor's when the key names one, else the record's entry. */
    #sceneSubject(key) {
      const actor = key.startsWith("Actor.") ? game.actors?.get?.(key.slice(6)) : null;
      if (actor) return L.subjectFromActor(actor);
      const e = L.getRecord().subjects[key];
      return e ? { key, name: e.mask?.realName || e.name, kind: e.kind, img: e.img, names: L.faceNames(e) } : null;
    }

    /** Every row's bands: a ruling as written, else the first matching page harvested. Rows already loaded are kept. */
    async #loadSceneLore(pages) {
      let changed = false;
      for (const row of this.state.sceneRows) {
        if (this.state.sceneLore[row.key]) continue;
        const subject = this.#sceneSubject(row.key);
        let lore = { common: [], learned: [], secret: [], isRuling: false };
        try {
          // The same lore a read gets: a ruling, else the first page that is real lore, the monster book filling the gaps.
          if (subject && L.loreFor) { const got = await L.loreFor(subject); lore = { ...lore, ...got.harvested, isRuling: !!got.ruling }; }
          else {
            const ruling = subject ? L.findRuling(row.key) : null;
            const page = subject ? L.matchPages(subject, pages)[0] : null;
            if (ruling) { const parsed = L.parseRuling(await L.pageHtml(ruling.uuid)); lore = { ...lore, ...(parsed?.bands ?? {}), isRuling: true }; }
            else if (page) { const html = await L.pageHtml(page.uuid); lore = { ...lore, ...L.harvest(html, { extraSecret: L.extraSecret() }) }; }
          }
        } catch (err) { console.warn(`${L.ID} | lore for ${row.key}`, err); }
        this.state.sceneLore = { ...this.state.sceneLore, [row.key]: lore };
        changed = true;
      }
      if (changed && this.rendered && this.state.tab === "scene") this.render();
    }

    static #onPickSceneRow(event, target) { this.state.pickedSceneKey = target.dataset.key; return this.render(); }
    static async #onAlikeRoll(event, target) { const scene = game.scenes?.get?.(this.state.sceneId); await L.alikeRoll?.(scene, target.dataset.token); await this.loadScene({ sceneId: this.state.sceneId }); return this.render(); }
    static async #onAlikeLeave(event, target) { const scene = game.scenes?.get?.(this.state.sceneId); await L.alikeLeave?.(scene, target.dataset.a, target.dataset.b); await this.loadScene({ sceneId: this.state.sceneId }); return this.render(); }
    static #onTellWhisper() { return this.#tell("roller"); }
    static #onTellAll() { return this.#tell("all"); }
    static #onTellReveal() { return this.#tell("public"); }

    /** Tell: the chosen band of the picked row, with no roll behind it. */
    async #tell(mode) {
      const key = this.state.pickedSceneKey;
      const subject = key ? this.#sceneSubject(key) : null;
      if (!subject) return;
      const band = L.BANDS.includes(this.state.tellBand) ? this.state.tellBand : "common";
      const texts = L.tellTexts(this.state.sceneLore, L.getRecord(), key, band);
      if (!Object.keys(texts).length) return;
      // Its words shown first, to change or Cancel (0.65.0, the audit: a Tell went at once with no way to edit it).
      const told = await L.editTexts({ title: t("LOREKEEPER.Preview.TellTitle", { name: subject.name }), texts });
      if (!told) return;
      // The tiers whose words the GM changed: held ones take the new words too (review: the Lore page kept what was cut).
      const replace = Object.keys(told).filter((b) => JSON.stringify(told[b]) !== JSON.stringify(texts[b]));
      const players = (game.users?.contents ?? []).filter((u) => u.active && !u.isGM).map((u) => u.id);
      const chosen = players.includes(this.state.tellUserId) ? this.state.tellUserId : players[0];
      const userIds = mode === "all" ? players : mode === "roller" ? [chosen].filter(Boolean) : [];
      if (mode !== "public" && !userIds.length) return ui.notifications?.warn?.(t("LOREKEEPER.Scene.NoPlayer"));
      const ruling = L.findRuling(key);
      const page = L.matchPages(subject, L.sourcePages()).find((p) => !(L.isHarvestPage?.({ journalName: p.journalName }))) ?? null;
      await L.sendReveal({ row: null, subject, texts: told, replace, skill: "tell", mode, userIds, sourceUuid: ruling?.uuid ?? page?.uuid ?? null, how: "told" });
      return this.render();
    }
    static #onOpenDramatis() {
      const key = this.state.pickedSceneKey;
      const page = key ? L.dramatisPage?.(key) : null;
      if (page) L.openPage(page); else ui.notifications?.info?.(t("LOREKEEPER.Scene.NoDramatisNow"));
    }
    // 0.130.0 (findability): the picked face's handout and mood, the same windows Scene at a glance and the token HUD open.
    static async #onSceneHandout() { if (game.user?.isGM) await L.handoutDialog?.({ key: this.state.pickedSceneKey ?? null }); }
    static async #onSceneMood() {
      const scene = (this.state.sceneId && game.scenes?.get?.(this.state.sceneId)) || globalThis.canvas?.scene || null;
      const tokenDoc = game.user?.isGM && this.state.pickedSceneKey ? L.sceneTokenOf(scene?.tokens?.contents ?? [], this.state.pickedSceneKey) : null;
      if (tokenDoc) await L.pickMood?.(tokenDoc);
    }
    static #onOpenScenePage() {
      const key = this.state.pickedSceneKey;
      const page = key ? L.subjectPage(L.loreJournal(), key) : null;
      if (page) L.openPage(page); else ui.notifications?.info?.(t("LOREKEEPER.Scene.NoPage"));
    }
    /** Fill from the book: the sources name it, else the GM picks. */
    // Fill from the book lives in Fill in the gaps now (0.95.0); the card's own button asks the same.
    static async #onFillProfiles() { await L.fillFromBookNow(); return this.render(); }
    // ---- the Faces panel's ties (0.63.0): a line each, the pencil opens it into the Web's own editor ----
    #tieStale = false;
    /** A press inside the ties (review): a redraw before its release took the button or the select from under it. */
    #pressingTie = false;
    /** Where the keys were in the ties, so a redraw puts them back (review: Tab from the words to the kind lost its place). */
    #tieFocus = null;
    /** Typing a tie's words on the Faces tab: a redraw now would take them from under the GM's fingers. */
    // The ties' words, and since 0.67.0 the Dramatis Personae editor's boxes: a redraw waits while they are typed in.
    #typingTie() { const a = globalThis.document?.activeElement; return !!a?.matches?.('input[type="text"], input[type="search"], textarea') && !!a.closest?.(".lk-face-ties, .lk-dp") && !!this.element?.contains?.(a); }
    /** The record changed: draw again, unless a tie's words are being typed or a press is down (then once they are done). */
    refresh() { if (this.#typingTie() || this.#pressingTie) { this.#tieStale = true; return; } return this.render(); }
    /**
     * The Dramatis Personae editor's guard (0.67.0), as the ties': a redraw held back while a box is typed in happens once the
     * box is left, and never during a press (it would replace the button pressed and swallow its click).
     */
    #guardDp(box) {
      if (!box || box.__lkGuard) return;
      box.__lkGuard = true;
      const later = () => setTimeout(() => { if (this.#tieStale && !this.#typingTie() && !this.#pressingTie) { this.#tieStale = false; this.render(); } }, 0);
      // As the ties' (review): a select's native list can swallow the mouse-up, and the window can lose focus mid-press.
      let letGoDp = () => {};
      box.addEventListener("pointerdown", () => {
        this.#pressingTie = true;
        letGoDp();
        const release = () => {
          globalThis.removeEventListener?.("pointerup", release, true); globalThis.removeEventListener?.("pointercancel", release, true); globalThis.removeEventListener?.("blur", letGoDp);
          letGoDp = () => {};
          setTimeout(() => { this.#pressingTie = false; later(); }, 0);
        };
        letGoDp = release;
        globalThis.addEventListener?.("pointerup", release, true); globalThis.addEventListener?.("pointercancel", release, true);
        globalThis.addEventListener?.("blur", letGoDp);
      });
      box.addEventListener("change", (ev) => { if (this.#pressingTie && ev.target?.matches?.("select")) letGoDp(); });
      box.addEventListener("focusout", later);
    }
    /** After a redraw, the keys back where they were in the ties, unless they went somewhere else meanwhile. */
    #restoreTieFocus(box) {
      const f = this.#tieFocus, a = globalThis.document?.activeElement;
      if (!f || (a && a !== globalThis.document.body && this.element?.contains?.(a) === false && a.isConnected)) return;
      const esc = (v) => String(v).replace(/["\\]/g, "\\$&");
      const el = f.other ? box.querySelector(`[data-other="${esc(f.other)}"] [data-lkw="${esc(f.lkw)}"]`) : box.querySelector(`.lk-ft-add [data-lkw="${esc(f.lkw)}"]`);
      el?.focus?.({ preventScroll: true });
      // The caret after the words already there (found live: it sat before them, and new words went in front).
      if (el?.matches?.('input[type="text"]')) el.setSelectionRange?.(el.value.length, el.value.length);
    }
    /** Each change saved at once by the Web's own calls (words when the box is left); the opened line stays open. */
    #bindTies(box) {
      if (!box) return;
      const run = (p) => Promise.resolve(p).catch((err) => console.warn(`${L.ID} | ties`, err)).finally(() => this.refresh());
      // The press guard (review, as the Web's): the redraw waits for the click the press makes; a choice in a select lets it go
      // too (a native popup can swallow the mouse-up), and so does the window losing focus.
      let unpress = null;
      const letGo = () => unpress?.();
      box.addEventListener("pointerdown", () => { this.#pressingTie = true;
        letGo();
        const release = () => {
          if (unpress !== release) return;
          unpress = null;
          globalThis.removeEventListener?.("pointerup", release, true); globalThis.removeEventListener?.("pointercancel", release, true); globalThis.removeEventListener?.("blur", release);
          setTimeout(() => { this.#pressingTie = false; if (this.#tieStale && !this.#typingTie()) { this.#tieStale = false; this.render(); } }, 0);
        };
        unpress = release;
        globalThis.addEventListener?.("pointerup", release, true); globalThis.addEventListener?.("pointercancel", release, true); globalThis.addEventListener?.("blur", release);
      });
      box.addEventListener("focusin", (ev) => { const f = ev.target.closest?.("[data-lkw]"); if (f) this.#tieFocus = { other: f.closest("[data-other]")?.dataset.other ?? null, lkw: f.dataset.lkw }; });
      // The keys gone somewhere else on purpose (not taken by a redraw): nothing to put back.
      box.addEventListener("focusout", (ev) => { const from = ev.target; setTimeout(() => { if (from.isConnected && !box.contains(globalThis.document?.activeElement)) this.#tieFocus = null; }, 0); });
      box.addEventListener("click", (ev) => {
        const b = ev.target.closest?.("[data-lkw]");
        if (!b || !game.user?.isGM) return;
        const act = b.dataset.lkw, key = this.state.faceKey, other = b.closest("[data-other]")?.dataset.other;
        // One editor for a tie (0.99.0): the pencil opens the tie's card on the Web.
        if (act === "pencil" && other) return L.openWeb?.({ focus: key, tie: L.tieKey(key, other) });
        if (act === "done") { this.#tieFocus = other ? { other, lkw: "pencil" } : null; this.state.tieOpen = null; return this.render(); }
        if (act === "remove" && other) return run(L.removeTieNow(key, other).then((gone) => { if (gone) { this.state.tieOpen = null; this.#tieFocus = { other: null, lkw: "addOpen" }; } }));
        if (act === "addOpen") { this.state.tieAdding = true; this.#tieFocus = { other: null, lkw: "addOther" }; return this.render(); }
        if (act === "addCancel") { this.state.tieAdding = false; this.state.tieAddPick = null; this.#tieFocus = { other: null, lkw: "addOpen" }; return this.render(); }
        if (act === "add") {
          const o = box.querySelector('[data-lkw="addOther"]')?.value, kind = box.querySelector('[data-lkw="addBond"]')?.value ?? "";
          if (!o) return;
          // The new tie's line opened, its words waiting for the keys.
          this.state.tieAdding = false; this.state.tieAddPick = null; this.state.tieOpen = o; this.#tieFocus = { other: o, lkw: "words" };
          return run(L.makeTieNow({ a: key, b: o, bond: kind }));
        }
      });
      box.addEventListener("change", (ev) => {
        if (this.#pressingTie && ev.target?.matches?.("select")) letGo();
        const f = ev.target.closest?.("[data-lkw]");
        if (!f || !game.user?.isGM) return;
        const act = f.dataset.lkw, key = this.state.faceKey, other = f.closest("[data-other]")?.dataset.other;
        // The Add row's picks kept across a redraw (review: a player's roll redrew it and Add tied the first face).
        // A suggestion's kind picked before Confirm (0.64.0): kept for its face, its dot in the kind's colour at once.
        if (act === "suggestKind" && other) {
          (this.state.tieSuggestPick ??= {})[other] = f.value;
          const dot = f.closest(".lk-ft-sugg")?.querySelector(".lk-ft-sw"), kind = L.parseBondChoice(f.value).bond || "";
          if (dot) { dot.className = `lk-ft-sw bond-${kind || "none"}`; dot.title = kind ? t(`LOREKEEPER.Bond.${kind}`) : ""; }
          return;
        }
        if (act === "addOther" || act === "addBond") { this.state.tieAddPick = { other: box.querySelector('[data-lkw="addOther"]')?.value ?? null, bond: box.querySelector('[data-lkw="addBond"]')?.value ?? "" }; return; }
        if (!other) return;
        if (act === "words") return run(L.editTieNow(key, other, { label: f.value }));
        if (act === "bond") return run(L.editTieNow(key, other, { bond: f.value }));
        if (act === "way") return run(L.editTieNow(key, other, { from: f.value === "out" ? key : f.value === "in" ? other : null }));
        if (act === "known") return run(L.setTieKnownNow(key, other, f.checked));
      });
      // Enter keeps the words (leaving the box saves them); the redraw held back while typing happens once they are left.
      box.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && ev.target.matches?.('input[type="text"]')) { ev.preventDefault(); ev.target.blur(); } });
      box.addEventListener("focusout", () => setTimeout(() => { if (this.#tieStale && !this.#typingTie() && !this.#pressingTie) { this.#tieStale = false; this.render(); } }, 0));
      this.#restoreTieFocus(box);
    }
    #tiesOf() {
      const key = this.state.faceKey;
      if (!key) return [];
      const text = L.profileFromBlocks(L.blocks(L.dramatisPage?.(key)?.text?.content ?? ""))?.Relationships ?? "";
      return L.faceTies(L.getRecord(), key, text, { t });
    }
    static async #onConfirmTie(event, target) {
      const tie = this.#tiesOf().find((x) => x.otherKey === target.dataset.key && x.proposed);
      if (tie) { const pick = L.parseBondChoice(this.state.tieSuggestPick?.[tie.otherKey] ?? tie.options.find((o) => o.selected)?.value ?? ""); await L.confirmTieNow({ a: this.state.faceKey, b: tie.otherKey, label: tie.label, bond: pick.bond, from: pick.from }); delete this.state.tieSuggestPick?.[tie.otherKey]; }
      return this.render();
    }
    static async #onConfirmAllTies() {
      for (const tie of this.#tiesOf().filter((x) => x.proposed)) { const pick = L.parseBondChoice(this.state.tieSuggestPick?.[tie.otherKey] ?? tie.options.find((o) => o.selected)?.value ?? ""); await L.confirmTieNow({ a: this.state.faceKey, b: tie.otherKey, label: tie.label, bond: pick.bond, from: pick.from }); delete this.state.tieSuggestPick?.[tie.otherKey]; }
      return this.render();
    }
    // ---- "not a chapter?" on a small chapter's heading (0.64.0) ----
    static async #onChapterToElsewhere(event, target) {
      const chapter = target?.dataset?.chapter;
      if (!chapter) return;
      const r = await L.chapterToElsewhereNow(chapter);
      this.state.chapterMoved = r.keys.length ? { chapter, keys: r.keys, names: r.names } : null;
      return this.render();
    }
    static async #onKeepChapter(event, target) { const chapter = target?.dataset?.chapter; if (chapter) await L.keepChapterNow(chapter); return this.render(); }
    static async #onUndoChapterMove() { const m = this.state.chapterMoved; this.state.chapterMoved = null; if (m) await L.chapterBackNow(m.chapter, m.keys); return this.render(); }
    static #onDismissChapterMove() { this.state.chapterMoved = null; return this.render(); }
    static async #onDismissTie(event, target) { await L.dismissTieNow(this.state.faceKey, target.dataset.key); delete this.state.tieSuggestPick?.[target.dataset.key]; return this.render(); }
    static #onFilterNoProfile() { this.state.noProfileOnly = !this.state.noProfileOnly; return this.render(); }
    static #onFilterFaces(event, target) { this.state.filter = target?.dataset?.filter || "all"; this.state.noProfileOnly = false; return this.render(); }
    /** A chapter folded or opened on the Faces tab, kept for this GM (0.60.0). */
    static async #onToggleFacesGroup(event, target) {
      const id = target?.dataset?.group;
      if (!id) return;
      const now = new Set(L.setting("facesCollapsed") ?? []);
      if (now.has(id)) now.delete(id); else now.add(id);
      await game.settings.set(L.ID, "facesCollapsed", [...now]);
      return this.render();
    }
    /** Every chapter folded, or every one opened when all are. */
    static async #onFoldFacesGroups() {
      // The chapters this tab shows, with the filter on it (runtime audit: groups never shown made it take two presses).
      const shown = [...(this.element?.querySelectorAll?.("button.lk-face-group") ?? [])].map((b) => b.dataset.group).filter(Boolean);
      const all = shown.length ? shown : L.facesGroupIds(L.getRecord());
      const now = new Set(L.setting("facesCollapsed") ?? []);
      await game.settings.set(L.ID, "facesCollapsed", all.every((id) => now.has(id)) ? [] : all);
      return this.render();
    }
    /** The picked face's dossier, beside the card. */
    static #onFaceDossier() { if (this.state.faceKey) L.openDossier?.({ key: this.state.faceKey }); }

    /** The chapter picker changed: a chapter, Elsewhere, or a new chapter typed in a prompt. */
    async #applyChapter(value) {
      const key = this.state.faceKey;
      if (!key) return;
      let chapter = value;
      if (value === "__lk-new__") {
        chapter = await foundry.applications.api.DialogV2.prompt({
          window: { title: t("LOREKEEPER.Faces.NewChapter") },
          content: `<p>${L.escape(t("LOREKEEPER.Faces.NewChapterHint"))}</p><input type="text" name="chapter" autofocus />`,
          ok: { label: t("LOREKEEPER.Faces.Chapter"), callback: (event, button) => button.form.elements.chapter.value.trim() },
          rejectClose: false
        });
        if (!chapter) return this.render();
      }
      await L.setChapterNow({ key }, chapter);
      return this.render();
    }
    // A click in the Faces list keeps the keys there (found live: the redraw dropped focus to the page, and Foundry took the arrows).
    /** Tell the party of the last face: it becomes the Lore tab's subject, where its bands are sent. */
    static async #onLastTell(event, target) {
      const key = target?.dataset?.key; if (!key) return;
      await this.pickFace(key);
      this.state.tab = "lore";
      return this.render({ force: true });
    }
    static async #onPickFace(event, target) { this.state.facesKeyFocus = !!target?.closest?.("[data-lk-faces-keys]"); return this.pickFace(target.dataset.key); }
    /** A face picked, by a click or the arrow keys (0.61.0). */
    async pickFace(key) {
      if (key !== this.state.faceKey) { this.state.tieOpen = null; this.state.tieAdding = false; this.state.tieAddPick = null; this.state.tieSuggestPick = null; }
      this.state.faceKey = key;
      if (key) L.lastFaceKey = key;
      this.state.aliasDraft = null;
      this.state.noteDraft = null;
      const actor = game.actors?.get?.(String(key).split(".")[1]);
      const subject = actor ? L.subjectFromActor(actor) : null;
      if (subject) await this.chooseSubject(subject);
      else this.render();
    }
    static async #onMet() { const f = this.#face(); if (f) { await L.meetNow(f); this.render(); } }
    static async #onMask() {
      const f = this.#face();
      if (!f) return;
      const e = L.getRecord().subjects[f.key];
      await L.maskFace(f, { alias: e?.mask?.alias || undefined, showFace: !!e?.mask?.showFace });
      this.render();
    }
    static async #onShowFace() {
      const f = this.#face();
      const e = f && L.getRecord().subjects[f.key];
      if (!e?.mask?.masked) return;
      await L.maskFace(f, { alias: e.mask.alias, showFace: !e.mask.showFace });
      this.render();
    }
    static async #onRevealFace() {
      const f = this.#face();
      if (!f) return;
      const e = L.getRecord().subjects?.[f.key];
      if (!e?.mask?.masked || e.mask.revealed) return ui.notifications.info(t("LOREKEEPER.Faces.NothingToReveal"));
      await L.revealFaceAsked(f);
      return this.render();
    }
    /** Unmask (0.67.0): quietly, after a yes/no question. */
    static async #onUnmaskFace() {
      const f = this.#face();
      if (!f) return;
      await L.unmaskFaceAsked(f);
      return this.render();
    }
    static async #onExtra() {
      const f = this.#face();
      if (!f) return;
      await L.setExtra(f, !L.getRecord().subjects[f.key]?.extra);
      this.render();
    }
    static async #onOpenEntry() {
      const f = this.#face();
      if (!f) return;
      const page = L.dramatisPage(f.key) ?? (await L.syncDramatis(L.getRecord(), f.key));
      L.openPage(page);
    }
    static async #onPaste() {
      const f = this.#face();
      if (!f) return;
      const text = await foundry.applications.api.DialogV2.prompt({
        window: { title: t("LOREKEEPER.Faces.Paste") },
        content: `<p>${L.escape(t("LOREKEEPER.Faces.PasteHint"))}</p><textarea name="text" rows="14" style="width:100%"></textarea>`,
        ok: { label: t("LOREKEEPER.Faces.Paste"), callback: (event, button) => button.form.elements.text.value },
        rejectClose: false
      });
      if (!text?.trim()) return;
      await L.pasteProfile(f, text);
      this.render();
    }
    // Read profiles from text lives in Fill in the gaps now (0.95.0); the card's own button asks the same.
    static async #onImportProfiles() { await L.importProfilesNow(); return this.render(); }
    static async #onMergeFaces() {
      const f = this.#face();
      if (!f) return;
      const record = L.getRecord();
      const real = (e) => e.mask?.realName || e.name;
      const same = (L.duplicateFaces(record).find((g) => g.includes(f.key)) ?? []).filter((k) => k !== f.key);
      const others = Object.entries(record.subjects).filter(([k, e]) => k !== f.key && !e.extra).map(([k, e]) => ({ key: k, name: real(e) })).sort((a, b) => (same.includes(b.key) - same.includes(a.key)) || a.name.localeCompare(b.name));
      if (!others.length) return;
      const target = await foundry.applications.api.DialogV2.prompt({
        window: { title: t("LOREKEEPER.Merge.Title") },
        content: `<p>${L.escape(t("LOREKEEPER.Merge.Ask", { name: real(record.subjects[f.key]) }))}</p><select name="key" style="width:100%">${others.map((o) => `<option value="${L.escape(o.key)}">${L.escape(o.name)}${same.includes(o.key) ? ` ${L.escape(t("LOREKEEPER.Merge.SameName"))}` : ""}</option>`).join("")}</select><p>${L.escape(t("LOREKEEPER.Merge.What"))}</p><p class="hint">${L.escape(t("LOREKEEPER.Merge.WarnUndo"))}</p>`,
        ok: { label: t("LOREKEEPER.Merge.Go"), callback: (ev, b) => b.form.elements.key.value }, rejectClose: false
      });
      if (!target) return;
      await L.mergeFacesNow(f.key, target);
      this.state.faceKey = target;
      return this.render();
    }
    /** Read my notes (0.68.0): session notes into feelings, each confirmed. */
    static async #onReadNotes() { if (game.user?.isGM) await L.readNotesDialog(); }
    static async #onReadChat() {
      const messages = game.messages?.size ?? 0;
      const combats = game.combats?.size ?? 0;
      const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Faces.ReadChat") }, content: `<p>${L.escape(t("LOREKEEPER.Faces.ReadChatHint", { messages, combats }))}</p>`, rejectClose: false });
      if (!yes) return;
      const r = await L.backfillChat();
      ui.notifications.info(t("LOREKEEPER.Faces.ReadChatDone", { meetings: r.meetings, faces: r.faces }));
      return this.render();
    }
    static async #onReadBooks() {
      const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Faces.ReadBooks") }, content: `<p>${L.escape(t("LOREKEEPER.Faces.ReadBooksHint"))}</p>`, rejectClose: false });
      if (!yes) return;
      const r = await L.prepareCast();
      ui.notifications.info(t("LOREKEEPER.Faces.ReadBooksDone", { added: r.added, total: r.total }));
      await this.render();
      // B2: faces that owe a profile, and a book the sources name: offer to fill them now.
      await L.offerFill({ owing: r.owing, book: r.book });
      return this.render();
    }
    static async #onOpenSubject() {
      const uuid = this.state.subject?.uuid;
      const doc = uuid ? await fromUuid(uuid) : null;
      doc?.sheet?.render(true);
    }
    async close(options) { this.#map?.stop?.(); return super.close(options); }
  }
  L.Card = LorekeeperCard;

  /**
   * The scene's subjects for a roll: its targets, the other tokens by distance, the scene, its pinned pages; and the subjects it
   * targeted (1.14.1), so a roll at one face can choose it.
   */
  const rowSubjects = (row) => {
    const scene = (row.sceneId && game.scenes?.get?.(row.sceneId)) || game.scenes?.current || globalThis.canvas?.scene || null;
    if (!scene) return { offered: [], targetKeys: [] };
    const tokens = scene.tokens?.contents ?? [];
    const roller = tokens.find((tk) => tk.id === row.tokenId) ?? null;
    const targets = (row.targetIds ?? []).map((id) => scene.tokens.get(id)).filter(Boolean);
    const notePages = (scene.notes?.contents ?? []).map((n) => n.page).filter(Boolean);
    const offered = L.offeredSubjects({ roller, targets, tokens, scene, notePages, gridSize: scene.grid?.size ?? 100 });
    return { offered, targetKeys: targets.map((tk) => L.subjectFromToken(tk)?.key).filter(Boolean) };
  };

  let instance = null;

  /** The moment of the night as the Session tab reads it (1.25.0): before a session, during it, or after it. */
  L.roomMomentNow = () => {
    try {
      const state = L.clockState?.() ?? L.clockIdle();
      const marks = L.sagaMarksFrom?.(L.setting("sagaMarks"), null)?.marks ?? {};
      const tonight = L.sessionTonight?.(state, { cfg: L.clockCfg?.() ?? {}, clockOn: L.setting("sessionClock") !== false, on: (L.clockConnected?.() ?? []).length, left: L.clockWho?.().left ?? [], n: 1, t }) ?? {};
      return L.sessionMoment?.({ phase: tonight.phase === "manual" || !tonight.phase ? (state.phase ?? "idle") : tonight.phase, sagaSince: Number(marks.since) || 0 }) ?? "before";
    } catch { return "before"; }
  };

  /** Open the card. GM only; one instance. */
  L.openCard = ({ tab = null, key = null, group = null, lit = null } = {}) => {
    if (!game.user.isGM) return ui.notifications.warn(t("LOREKEEPER.GmOnly"));
    const fresh = !instance?.rendered;
    instance ??= new LorekeeperCard();
    // 1.39.0: opened afresh with no place named, the book lies shut on its cover (the setting "The book opens shut"); a place skips it.
    instance.state.shut = fresh && !tab && !key && !group && L.setting?.("bookCover") !== false;
    if (tab) { instance.state.tab = tab; instance.state.room = L.roomOfTab?.(tab, instance.state.room) ?? instance.state.room; }
    // Opened with no place named (1.25.0): on the room that fits the night, its page of doors.
    else if (fresh && L.roomForMoment) { instance.state.room = L.roomForMoment(L.roomMomentNow?.() ?? "before"); instance.state.tab = "room"; }
    // 1.87.0: the page the group or the setting named sits on now; Settings asked for by itself never opens on a look or a prep page.
    if (group || (tab === "settings" && lit)) instance.showSettings(group, { key: lit });
    else if (tab === "settings" && !L.SETTING_PAGES?.some((p) => p.id === instance.state.settingsGroup)) instance.showSettings("voices");
    // 1.51.0: a What's new Show me can name its setting; its row is lit and brought into view.
    if (lit) instance.state.settingsLit = lit;
    if (instance.state.tab === "scene") {
      instance.loadScene().catch((err) => console.warn(`${L.ID} | scene`, err)).finally(() => { if (key) instance.state.pickedSceneKey = key; instance.render({ force: true }); });
      return instance;
    }
    instance.render({ force: true });
    return instance;
  };

  /** A row answered elsewhere (a size-up the GM's client answered itself) leaves the card. */
  L.dismissRow = (id) => { if (!instance) return; instance.dismissElsewhere(id); if (instance.rendered) instance.render(); };

  /** Redraw the card when it is open; the record changed under it. */
  L.refreshCard = () => { if (instance?.rendered) instance.refresh(); };
  /** The tab the GM's card shows, while it is open (0.129.0). */
  L.cardTabNow = () => (instance?.rendered ? instance.state?.tab ?? null : null);
  /** The ruling the card shows was written to (0.67.0, found live: after Write a ruling the card kept the empty template): read again. */
  L.cardRulingChanged = (page) => { if (instance?.rendered && page?.uuid && instance.state.chosenUuid === page.uuid) instance.resolveChosen(); };
  /** The record changed: the Map tab follows, and no other tab is disturbed. */
  L.refreshMap = () => { if (instance?.rendered && instance.state.tab === "map") instance.refreshMapModel(); };

  // ---- 1.16.0 (E2): one finder for anyone, in the card's title bar and on a key ----
  /** The box's list (1.30.0): groups of hits in order, each hit's `where`; numbered in the order `hits` holds them. */
  const findGroupsHtml = (groups) => {
    let i = 0;
    return groups.filter((g) => g.hits.length).map((g) => `<div class="lk-find-group">${L.escape(g.label)}</div>`
      + g.hits.map((h) => `<button type="button" class="lk-find-hit" data-n="${i++}"><b>${L.escape(h.name)}</b><span class="lk-find-why">${L.escape(h.where ?? "")}</span></button>`).join("")).join("");
  };
  const findHtml = (res) => {
    if (!res.total) return `<p class="lk-find-none">${L.escape(t("LOREKEEPER.Find.None"))}</p>`;
    let i = 0;
    return L.FIND_KINDS.filter((k) => res[k].length).map((k) => `<div class="lk-find-group">${L.escape(t(`LOREKEEPER.Find.${k}`))}</div>`
      + res[k].map((h) => `<button type="button" class="lk-find-hit" data-n="${i++}"><b>${L.escape(h.name)}</b><span class="lk-find-why">${L.escape(t(`LOREKEEPER.Find.Why.${h.why}`, { text: h.matched, real: h.real ?? "" }))}</span></button>`).join("")).join("");
  };
  /** Open what a finder hit names: a face's dossier, a scene, a faction, a lore page. */
  const LATELY = () => `lk-find-lately-${game.world?.id}`;
  /** What the box opened lately, in this browser. */
  L.findLatelyNow = () => { try { return JSON.parse(globalThis.localStorage?.getItem(LATELY()) ?? "[]"); } catch { return []; } };
  /** A card action or tab run from outside the card (1.30.0), as its own button would. */
  const runCard = async ({ tab = null, action = null, group = null } = {}) => {
    instance ??= new LorekeeperCard();
    if (tab || group) return L.openCard({ tab: tab ?? "settings", group });
    if (!instance.rendered) await instance.render({ force: true });
    const fn = LorekeeperCard.DEFAULT_OPTIONS.actions?.[action];
    if (typeof fn !== "function") return null;
    const target = globalThis.document.createElement("button"); target.dataset.action = action;
    return fn.call(instance, new MouseEvent("click"), target);
  };
  L.openFound = async (h) => {
    if (!h) return;
    try { globalThis.localStorage?.setItem(LATELY(), JSON.stringify(L.findLatelyTake(L.findLatelyNow(), h))); } catch { /* this browser keeps nothing */ }
    if (h.kind === "windows" || h.kind === "tools") return runCard({ tab: h.tab ?? null, action: h.action ?? null });
    if (h.kind === "settings") return runCard({ group: h.group ?? null });
    if (h.kind === "faces") return L.openDossier?.({ key: h.key });
    if (h.kind === "places") { const sc = h.id ? game.scenes?.get?.(h.id) : game.scenes?.getName?.(h.name); return sc?.view?.(); }
    if (h.kind === "factions") return L.openFactionPage?.(h.id) ?? L.openFactions?.(h.id);
    if (h.kind === "pages") { const page = await fromUuid(h.uuid); return page?.parent?.sheet?.render?.(true, { pageId: page.id }); }
  };
  L.mountFinder = (el) => {
    const header = el?.querySelector?.(".window-header");
    if (!header || header.querySelector(".lk-find")) return;
    const box = globalThis.document.createElement("div");
    box.className = "lk-find";
    box.innerHTML = `<input type="search" class="lk-find-input" placeholder="${L.escape(t("LOREKEEPER.Find.Placeholder"))}" aria-label="${L.escape(t("LOREKEEPER.Find.Placeholder"))}" autocomplete="off" />`;
    const title = header.querySelector(".window-title");
    (title?.nextSibling ? header.insertBefore(box, title.nextSibling) : header.appendChild(box));
    const input = box.querySelector("input");
    // The list floats over the page (found live: inside the window it was clipped), placed under the box each time it is drawn.
    globalThis.document.querySelector(".lk-find-list")?.remove();
    const list = globalThis.document.createElement("div");
    list.className = "lk-find-list";
    list.setAttribute("role", "listbox");
    list.hidden = true;
    globalThis.document.body.appendChild(list);
    const place = () => { const r = input.getBoundingClientRect(); list.style.top = `${Math.round(r.bottom + 4)}px`; list.style.left = `${Math.round(Math.max(8, r.right - list.offsetWidth))}px`; };
    let hits = [], timer = null;
    // Keep the window from dragging when the box is used.
    for (const ev of ["pointerdown", "mousedown"]) box.addEventListener(ev, (e) => e.stopPropagation());
    const has = (a) => typeof LorekeeperCard.DEFAULT_OPTIONS.actions?.[a] === "function";
    const draw = () => {
      const q = input.value;
      // 1.30.0 (the owner's pick C): nothing typed shows what fits right now and what was opened lately.
      if (L.normName(q).length < 2) {
        const card = instance?.rendered ? instance : null;
        const now = L.findRightNow({ waiting: card?.rows?.length ?? 0, onScene: (globalThis.canvas?.tokens?.placeables ?? []).filter((tk) => !tk.document.hidden && tk.actor && tk.actor.type !== "character").length, moment: L.roomMomentNow?.() ?? "before", t })
          .filter((h) => !h.action || has(h.action));
        const lately = L.findLatelyNow();
        hits = [...now, ...lately];
        list.innerHTML = findGroupsHtml([{ label: t("LOREKEEPER.Find.Now.title"), hits: now }, { label: t("LOREKEEPER.Find.Lately"), hits: lately }]);
        list.hidden = !hits.length || globalThis.document.activeElement !== input;
        if (!list.hidden) place();
        list.querySelectorAll(".lk-find-hit").forEach((b) => b.addEventListener("click", () => { list.hidden = true; L.openFound(hits[Number(b.dataset.n)]); }));
        return;
      }
      const res = L.findAnyone(L.getRecord(), q, { pages: L.sourcePages?.() ?? [], scenes: (game.scenes?.contents ?? []).map((s) => ({ id: s.id, name: s.name })), t });
      let settings = [];
      try { settings = L.settingsSearch(L.settingsModel({ isGM: true, get: (k) => L.setting(k), t, teller: L.tellerPick?.() ?? null, packs: L.packs?.() ?? [], active: (id) => !!game.modules.get(id)?.active }), q, { t }); } catch { settings = []; }
      const more = L.findDoors(q, { has, settings, t });
      // Faces, places and factions first, then windows, things to do and settings, and at most three lore pages last (found live:
      // a word in many pages pushed the windows out of sight).
      const why = (h) => t(`LOREKEEPER.Find.Why.${h.why}`, { text: h.matched, real: h.real ?? "" });
      const rec = (k, most = 6) => ({ label: t(`LOREKEEPER.Find.${k}`), hits: res[k].slice(0, most).map((h) => ({ ...h, where: why(h) })) });
      const groups = [rec("faces"), rec("places"), rec("factions"), ...L.FIND_MORE.map((k) => ({ label: t(`LOREKEEPER.Find.${k}`), hits: more[k] })), rec("pages", 3)];
      hits = groups.flatMap((g) => g.hits);
      list.innerHTML = hits.length ? findGroupsHtml(groups) : `<p class="lk-find-none">${L.escape(t("LOREKEEPER.Find.None"))}</p>`;
      list.hidden = false;
      place();
      list.querySelectorAll(".lk-find-hit").forEach((b) => b.addEventListener("click", () => { list.hidden = true; L.openFound(hits[Number(b.dataset.n)]); }));
    };
    input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(draw, 120); });
    input.addEventListener("focus", () => { clearTimeout(timer); timer = setTimeout(draw, 60); });
    input.addEventListener("keydown", (ev) => {
      const items = [...list.querySelectorAll(".lk-find-hit")];
      if (ev.key === "Escape") { list.hidden = true; input.blur(); return; }
      if (ev.key === "Enter") { ev.preventDefault(); if (hits[0]) { list.hidden = true; L.openFound(hits[0]); } return; }
      if (ev.key === "ArrowDown" && items.length) { ev.preventDefault(); items[0].focus(); }
    });
    list.addEventListener("keydown", (ev) => {
      const items = [...list.querySelectorAll(".lk-find-hit")];
      const at = items.indexOf(globalThis.document.activeElement);
      if (ev.key === "ArrowDown") { ev.preventDefault(); items[Math.min(items.length - 1, at + 1)]?.focus(); }
      if (ev.key === "ArrowUp") { ev.preventDefault(); if (at <= 0) input.focus(); else items[at - 1]?.focus(); }
      if (ev.key === "Escape") { list.hidden = true; input.focus(); }
    });
    input.addEventListener("blur", () => setTimeout(() => { const a = globalThis.document.activeElement; if (!box.contains(a) && !list.contains(a)) list.hidden = true; }, 150));
    list.addEventListener("focusout", () => setTimeout(() => { const a = globalThis.document.activeElement; if (a !== input && !list.contains(a)) list.hidden = true; }, 150));
  };
  /** The finder's key (default F): open the card if closed and put the cursor in the finder. GM only. */
  L.focusFinder = async () => {
    if (!game.user?.isGM) return false;
    instance ??= new LorekeeperCard();
    if (!instance.rendered) await instance.render({ force: true });
    const input = instance.element?.querySelector?.(".lk-find-input");
    input?.focus(); input?.select?.();
    return true;
  };

  // ---- 1.15.0 (D-LK2): waiting rolls survive a reload ----
  let handledQueue = [];
  /** Mark these roll messages done with (or not, with `undo`), in one write a moment later. GM only. */
  L.markRowsHandled = (ids = [], { undo = false } = {}) => {
    if (!game.user?.isGM || !ids.length || typeof L.serial !== "function" || !game.settings?.set) return;
    handledQueue.push({ ids: ids.map(String), undo });
    if (handledQueue.length > 1) return;
    setTimeout(() => L.serial(async () => {
      const q = handledQueue; handledQueue = [];
      let state = L.setting("rowsHandled") ?? {};
      for (const { ids: some, undo: back } of q) state = L.rowsHandledWith(state, some, { undo: back });
      await game.settings.set(L.ID, "rowsHandled", state);
    }).catch((err) => console.warn(`${L.ID} | rows handled`, err)), 250);
  };
  /** A chat message as a row the card would wait on, with `quiet` for a Size Up answered by itself; null for any other message. */
  L.cardRowOf = (message) => {
    if (!message || L.readResearch?.(message) || L.readRoomRoll?.(message) || L.readAsk?.(message)) return null;
    if (message?.flags?.[L.ID]?.sizeUp?.trial || L.readSizeUp?.(message)?.social) return null;
    const row = L.readRoll(message, { gmRolls: !!L.setting("gmRolls"), actorImg: (id) => game.actors.get(id)?.img ?? null });
    return row ? { row, quiet: !!L.readSizeUp?.(message) } : null;
  };
  /** At login: the rolls still waiting in the last hours of chat come back onto the card, without opening it. */
  L.restoreRowsNow = async () => {
    if (!game.user?.isGM) return [];
    const state = L.setting("rowsHandled") ?? {};
    if (!Number(state.since)) { await game.settings.set(L.ID, "rowsHandled", L.rowsHandledWith(state, [])); return []; }
    const found = [];
    for (const m of (game.messages?.contents ?? []).slice(-400)) { try { const f = L.cardRowOf(m); if (f) found.push(f); } catch { /* not a roll */ } }
    const back = L.rowsFromChat(found, { handled: state.ids ?? [], since: state.since, now: Date.now() });
    if (!back.length) return [];
    instance ??= new LorekeeperCard();
    instance.restoreRows(back);
    return back;
  };
  Hooks.once("ready", () => { L.restoreRowsNow().catch((err) => console.warn(`${L.ID} | waiting rolls`, err)); });

  /** A knowledge roll just happened: onto the card, opening it if closed; `quiet` for one already answered (0.175.0). */
  L.pushRow = (row, { quiet = false } = {}) => {
    if (!row || !game.user.isGM) return;
    instance ??= new LorekeeperCard();
    return instance.pushRow(row, { quiet });
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/card.js");
