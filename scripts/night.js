globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The current chapter, the GM's night view and handouts. Pure.
(() => {
  const L = globalThis.Lorekeeper;
  const esc = (s) => L.escape(s);
  const timeOf = (at) => { const n = Date.parse(at ?? ""); return Number.isFinite(n) ? n : 0; };
  const realName = (e) => e?.mask?.realName || e?.name || "";

  /** The faces of a chapter, by name, extras left out. */
  L.chapterFaces = (record, chapter) => {
    if (!chapter) return [];
    return Object.entries(record?.subjects ?? {}).filter(([, e]) => !e.extra && (e.chapter ?? "") === chapter)
      .map(([key, e]) => ({ key, name: realName(e), img: e.mask?.realImg || e.img || L.SILHOUETTE, standing: L.standingOf(e) })).sort((a, b) => a.name.localeCompare(b.name));
  };

  const IN_PLAY = ["Win", "Loss", "Treatment"];
  const highest = (e) => [...L.BANDS].reverse().find((b) => e?.bands?.[b]) ?? null;

  /**
   * The night view: the scene's faces in order (on the map first, then
   * referred), each with standing, held band, who read it this fight, its
   * quote, Persona and In Play lines; the current chapter's other faces;
   * the last three What befell lines across every face.
   */
  L.nightModel = (record, { sceneRows = [], chapter = "", sectionsOf = () => ({}), combatId = null, t = (k) => k } = {}) => {
    const subjects = record?.subjects ?? {};
    const row = (key, base = {}) => {
      const e = subjects[key];
      if (!e) return null;
      const sections = sectionsOf(key) ?? {};
      const standing = L.standingOf(e);
      return { key, name: realName(e), img: e.mask?.realImg || e.img || L.SILHOUETTE, masked: !!e.mask?.masked, alias: e.mask?.masked ? e.name : "",
        standing: { value: standing, word: L.standingWord(standing), label: t(`LOREKEEPER.Standing.${L.standingWord(standing)}`) },
        band: highest(e), bandLabel: highest(e) ? t(`LOREKEEPER.Tier.${highest(e)}`) : "",
        readBy: combatId ? Object.entries(e.read ?? {}).filter(([, c]) => c === combatId).map(([k]) => k) : [],
        quote: L.quotesOf(e)[0] ?? "", canSay: L.quotesOf(e).length > 0, persona: String(sections.Persona ?? "").trim(),
        play: IN_PLAY.filter((s) => String(sections[s] ?? "").trim()).map((s) => ({ label: s, text: String(sections[s]).trim() })),
        met: e.met?.count ?? 0, onMap: !!base.onMap, distance: base.distance ?? null, source: base.source ?? null };
    };
    const scene = sceneRows.map((r) => row(r.key, r)).filter(Boolean);
    const onScene = new Set(scene.map((r) => r.key));
    const chapterFaces = L.chapterFaces(record, chapter).filter((f) => !onScene.has(f.key));
    const recent = [];
    for (const [key, e] of Object.entries(subjects)) { if (e.extra) continue; for (const b of e.befell ?? []) recent.push({ key, name: realName(e), text: String(b.text ?? ""), at: b.at ?? null }); }
    recent.sort((a, b) => timeOf(b.at) - timeOf(a.at));
    return { scene, chapterFaces, recent: recent.slice(0, 3), chapter };
  };

  // ---- Next session prep (0.132.0): what the GM wants to hand before the table sits down again. ----
  /**
   * The prep for the next session (0.132.0). `chapter`: the current one; `now`: ms; `sessions`: the notes' sessions (the record's
   * by default); `sagaCount`: sessions End the session has written, so the number agrees with the saga's. Returns:
   * - `number`: the next session's number (the session clock's last plus one, never behind the saga's count);
   * - `faces`: the likely faces, those met last session, the chapter's faces the party has met, and faces tied to last session's,
   *   each with `why` (metLast, chapter, tied), the bands the party holds and the ones still to learn, and its open secrets;
   * - `questions`: the board's open questions, as the GM sees them; `ties`: the ties ready to tell (count, unseen, rows);
   * - `looseEnds`: the newest notes session's lines ({ label, at, lines }, or null); `secrets`: the secrets still to plant;
   * - `empty`: nothing to say at all.
   */
  L.prepModel = (record, { chapter = "", now = Date.now(), t = (k) => k, sessions = null, sagaCount = 0, number: given = null } = {}) => {
    const subjects = record?.subjects ?? {};
    const clock = L.sessionClock(record);
    const moments = (clock.moments ?? []).filter((ms) => ms <= now);
    const last = moments.length ? clock(new Date(moments.at(-1)).toISOString()) ?? 0 : 0;
    // The one session number when the world gives it (0.136.0); else counted here as before.
    const number = Number(given) > 0 ? Number(given) : Math.max(last + 1, (Number(sagaCount) || 0) + 1);
    // The newest notes session, for its lines and who it met.
    const notes = [...(Array.isArray(sessions) ? sessions : record?.sessions ?? [])].filter((x) => timeOf(x?.at) <= now).sort((a, b) => timeOf(a.at) - timeOf(b.at)).at(-1) ?? null;
    const live = (key) => { const e = subjects[key]; return !!e && !e.extra; };
    const metLast = new Set(Object.entries(subjects).filter(([key, e]) => live(key) && (
      (last && [...(e.met?.meetings ?? []), e.met?.last].some((m) => m && m.how !== "story" && clock(m.at) === last))
      || (notes && (L.notesMetOf ? L.notesMetOf(e) : []).includes(notes.key)))).map(([key]) => key));
    const tiedTo = new Map();
    for (const tie of record?.ties ?? []) {
      for (const [a, b] of [[tie.a, tie.b], [tie.b, tie.a]]) if (metLast.has(a) && !metLast.has(b) && live(b)) tiedTo.set(b, [...(tiedTo.get(b) ?? []), a]);
    }
    const inChapter = new Set(chapter ? Object.entries(subjects).filter(([key, e]) => live(key) && (e.chapter ?? "") === chapter && (e.met?.count ?? 0) > 0).map(([key]) => key) : []);
    const openSecrets = (L.secretsModel?.(record, { t })?.open ?? []);
    const bandWord = (b) => t(`LOREKEEPER.Tier.${b}`);
    const ORDER = { metLast: 0, chapter: 1, tied: 2 };
    const faces = [...new Set([...metLast, ...inChapter, ...tiedTo.keys()])].map((key) => {
      const e = subjects[key];
      const why = [...(metLast.has(key) ? ["metLast"] : []), ...(inChapter.has(key) ? ["chapter"] : []), ...(tiedTo.has(key) ? ["tied"] : [])];
      const held = L.heldBands(record, key);
      const partial = held.filter((b) => e.bands?.[b]?.partial);
      const toLearn = L.BANDS.filter((b) => !held.includes(b) || partial.includes(b));
      return { key, name: realName(e), alias: e.mask?.masked && !e.mask?.revealed ? e.name : "", img: e.mask?.realImg || e.img || L.SILHOUETTE, chapter: e.chapter ?? "", why,
        tiedTo: (tiedTo.get(key) ?? []).map((k) => realName(subjects[k])), held, heldWords: held.map(bandWord), partial, toLearn, toLearnWords: toLearn.map(bandWord),
        standing: L.standingWord(L.standingOf(e)), met: e.met?.count ?? 0, secrets: openSecrets.filter((s) => s.key === key).map((s) => s.text) };
    }).sort((a, b) => ORDER[a.why[0]] - ORDER[b.why[0]] || a.name.localeCompare(b.name));
    const questions = (L.boardModel?.(record, { isGM: true, t })?.open ?? []).map((q) => ({ id: q.id, text: q.text, faces: q.faces.map((f) => f.name), visible: q.visible }));
    const unseen = new Set((L.tiesReadyUnseen?.(record) ?? []).map((r) => r.id));
    const tieRows = (L.partyTiesModel?.(record)?.rows ?? []).filter((r) => !r.known && r.canReveal)
      .map((r) => ({ id: r.id, a: r.a, b: r.b, aName: realName(subjects[r.a]) || r.aName, bName: realName(subjects[r.b]) || r.bName, words: r.words, hint: r.hint, unseen: unseen.has(r.id) }));
    const looseEnds = notes ? { label: String(notes.label ?? ""), at: notes.at ?? null, lines: (notes.events ?? []).map((ev) => String(ev?.text ?? "").trim()).filter(Boolean) } : null;
    const secrets = openSecrets.map((s) => ({ id: s.id, text: s.text, key: s.key, face: s.face, bandWord: s.bandWord }));
    return { number, last, chapter, faces, questions, ties: { count: tieRows.length, unseen: tieRows.filter((r) => r.unseen).length, rows: tieRows }, looseEnds, secrets,
      empty: !faces.length && !questions.length && !tieRows.length && !looseEnds?.lines.length && !secrets.length };
  };

  /**
   * The prep as a plain journal page (0.132.0): a heading and lists, no styles, every word escaped; for a GM-only page, so real
   * names stand.
   */
  L.prepPageHtml = (model, { t = (k) => k } = {}) => {
    const m = model ?? {};
    const list = (items) => `<ul>${items.map((x) => `<li>${x}</li>`).join("")}</ul>`;
    const section = (head, items, none) => `<h3>${esc(t(head))}</h3>${items.length ? list(items) : `<p>${esc(t(none))}</p>`}`;
    const why = { metLast: "LOREKEEPER.Prep.WhyMetLast", chapter: "LOREKEEPER.Prep.WhyChapter", tied: "LOREKEEPER.Prep.WhyTied" };
    const faces = (m.faces ?? []).map((f) => {
      const name = f.alias ? `${esc(f.name)} (${esc(f.alias)})` : esc(f.name);
      const because = f.why.map((w) => t(why[w], { names: (f.tiedTo ?? []).join(", ") })).join("; ");
      const knows = f.heldWords.length ? t("LOREKEEPER.Prep.Knows", { bands: f.heldWords.join(", ") }) : t("LOREKEEPER.Prep.KnowsNothing");
      const left = f.toLearnWords.length ? t("LOREKEEPER.Prep.ToLearn", { bands: f.toLearnWords.join(", ") }) : t("LOREKEEPER.Prep.AllKnown");
      const secrets = f.secrets?.length ? `<br>${esc(t("LOREKEEPER.Prep.FaceSecrets", { list: f.secrets.join(" / ") }))}` : "";
      return `<strong>${name}</strong>: ${esc(because)}<br>${esc(knows)} ${esc(left)}${secrets}`;
    });
    const questions = (m.questions ?? []).map((q) => `${esc(q.text)}${q.faces.length ? ` (${esc(q.faces.join(", "))})` : ""}`);
    const ties = (m.ties?.rows ?? []).map((r) => esc(t(r.words ? "LOREKEEPER.Prep.TieWords" : "LOREKEEPER.Prep.TiePair", { a: r.aName, b: r.bName, words: r.words })));
    const loose = m.looseEnds?.lines ?? [];
    const secrets = (m.secrets ?? []).map((s) => `${esc(s.text)}${s.face ? ` (${esc(s.face)}${s.bandWord ? `, ${esc(s.bandWord)}` : ""})` : ""}`);
    // 1.8.0 (S5, S6): where things stood, and the beats still to come, first.
    const beats = (m.beats ?? []).map((b) => `${esc(b.text)}${b.carried ? ` (${esc(t(b.carried === 1 ? "LOREKEEPER.Beats.CarriedOne" : "LOREKEEPER.Beats.Carried", { n: b.carried }))})` : ""}`);
    return [`<h2>${esc(t("LOREKEEPER.Prep.PageName", { n: m.number ?? 1 }))}</h2>`,
      m.chapter ? `<p>${esc(t("LOREKEEPER.Prep.Chapter", { chapter: m.chapter }))}</p>` : "",
      m.cliff ? `<p><strong>${esc(t("LOREKEEPER.Cliff.Head"))}</strong> <em>${esc(m.cliff)}</em></p>` : "",
      beats.length ? `<h3>${esc(t("LOREKEEPER.Beats.Still"))}</h3>${list(beats)}` : "",
      section("LOREKEEPER.Prep.Faces", faces, "LOREKEEPER.Prep.NoFaces"),
      section("LOREKEEPER.Prep.Secrets", secrets, "LOREKEEPER.Prep.NoSecrets"),
      section("LOREKEEPER.Prep.Questions", questions, "LOREKEEPER.Prep.NoQuestions"),
      section("LOREKEEPER.Prep.Ties", ties, "LOREKEEPER.Prep.NoTies"),
      `<h3>${esc(t("LOREKEEPER.Prep.LooseEnds"))}</h3>${loose.length ? `${m.looseEnds.label ? `<p>${esc(t("LOREKEEPER.Prep.From", { label: m.looseEnds.label }))}</p>` : ""}${list(loose.map(esc))}` : `<p>${esc(t("LOREKEEPER.Prep.NoLooseEnds"))}</p>`}`].join("");
  };

  // ---- Tables the players roll (1.4.0): a folder the GM picks; Happened crosses an entry off; all done, new ones are written. ----
  /** An entry's words: its description as plain text, else its name (v13 keeps a text result's words in the description). */
  L.tableResultText = (result) => {
    const d = L.stripTags(result?.description ?? "");
    return d || String(result?.name ?? result?.text ?? "").replace(/\s+/g, " ").trim();
  };
  /** 1.73.0: an entry's title: its name, when its words are in the description and say something else. */
  L.tableResultTitle = (result) => {
    const name = L.stripTags(result?.name ?? ""), d = L.stripTags(result?.description ?? "");
    return d && name && !d.startsWith(name) ? name : "";
  };
  /** 1.73.0: a roll's totals as a table reads them: each roll's own when several were drawn at once (a dice pool). */
  L.rollTotals = (roll) => {
    const inner = (roll?.terms ?? []).flatMap((x) => x?.rolls ?? []);
    return (inner.length ? inner : [roll]).map((r) => Number(r?.total)).filter(Number.isFinite);
  };
  /** 1.73.0: the entries those totals land on, crossed off or not, each once. */
  L.tableHits = (results = [], totals = []) => results.filter((r) => totals.some((n) => n >= r?.range?.[0] && n <= r?.range?.[1]));
  /** A table as the players' list shows it: { id, name, left, total, done }. `results` are TableResult-like ({ drawn }). */
  L.trackedTableRow = (table) => {
    const results = [...(table?.results?.contents ?? table?.results ?? [])];
    const left = results.filter((r) => !r?.drawn).length;
    return { id: String(table?.id ?? ""), name: String(table?.name ?? ""), left, total: results.length, done: results.length > 0 && left === 0 };
  };
  // ---- 1.38.0, the owner's A, A: the GM's Tables shelf (At the table) and the players' Tables pill above chat ----
  /** Whether players roll a table: one put on the shelf (its flag), or one in the GM's folder not taken off it. */
  L.tableIsOut = (table, folderIds = new Set()) => {
    const mark = table?.flags?.[L.ID]?.players;
    return mark === true || (mark !== false && folderIds.has(table?.folder?.id ?? table?.folder ?? null));
  };
  /** The entries typed one a line: bullets and numbers at the front dropped, blank lines and repeats left out. */
  L.tableLines = (text = "") => {
    const seen = new Set(), out = [];
    for (const raw of String(text ?? "").split(/\r?\n/)) {
      const line = raw.replace(/^\s*(?:[-*\u2022]|\d+[.)])\s*/, "").replace(/\s+/g, " ").trim();
      const key = line.toLowerCase();
      if (line && !seen.has(key)) { seen.add(key); out.push(line); }
    }
    return out;
  };
  /** The players' pill above chat: "Tables" and how many are out, a menu of each with what is left. Empty when none has entries left. */
  L.tablesPillHtml = (rows = [], { t = (k) => k } = {}) => {
    const list = (rows ?? []).filter((r) => r?.id && r.total > 0);
    const open = list.filter((r) => !r.done);
    if (!open.length) return "";
    const item = (r) => `<button type="button" class="lk-tables-pill-row" data-lk-table="${esc(r.id)}"${r.done ? " disabled" : ""}><b>${esc(r.name)}</b>`
      + `<small>${esc(r.done ? t("LOREKEEPER.Tracked.AllDoneShort") : t("LOREKEEPER.Tables.PillLeft", { left: r.left }))}</small></button>`;
    return `<div class="lk-tables-pill"><button type="button" class="lk-tables-pill-btn" aria-haspopup="menu" aria-expanded="false" title="${esc(t("LOREKEEPER.Tables.PillHint"))}">`
      + `<i class="fa-solid fa-dice-d20"></i> ${esc(t("LOREKEEPER.Tables.Pill"))} <span class="lk-tables-pill-n">${open.length}</span></button>`
      + `<div class="lk-tables-pill-menu" role="menu" hidden><p class="lk-tables-pill-head">${esc(t("LOREKEEPER.Tracked.Button"))}</p>${list.map(item).join("")}</div></div>`;
  };
  /** What was told for a crossed-off entry, for the session's record (L.addTold): kind "table", the table as its name. */
  L.tableToldItem = ({ id = null, tableId = "", tableName = "", text = "", by = null, byName = "", at = null } = {}) =>
    ({ ...(id ? { id } : {}), at: at ?? new Date().toISOString(), key: null, table: String(tableId ?? ""), name: String(tableName ?? ""), kind: "table", lines: [String(text ?? "").trim()].filter(Boolean), by, byName: String(byName ?? "") });
  /** 1.34.0: whether a table's chat card folds to one line: once it happened, unless it is the GM's card asking for new entries. */
  L.trackedFolds = (flag, { asksRefill = false } = {}) => !!flag?.happened && !asksRefill;
  /** The record with one told item taken out by its id (Undo of Happened); the same record when it is not there. */
  L.removeTold = (record, id) => {
    if (!id || !(record?.told ?? []).some((x) => x.id === id)) return record;
    return { ...record, told: record.told.filter((x) => x.id !== id) };
  };
  /**
   * 1.33.0: a table entry that happened lands on the faces it names, a What befell line each marked with its told item's id
   * (`table`), so Undo takes it back off and the Timeline, the letter and Previously tell it once.
   */
  L.addTableBefell = (record, { id = "", text = "", at = null, gameDate = null, faces = [] } = {}) => {
    const line = String(text ?? "").trim();
    if (!id || !line || !faces?.length) return record;
    const next = { ...record, subjects: { ...(record?.subjects ?? {}) } };
    for (const key of new Set(faces)) {
      const e = next.subjects[key];
      if (!e || (e.befell ?? []).some((b) => b.table === id)) continue;
      next.subjects[key] = { ...e, befell: L.foldBefell([...(e.befell ?? []), { text: line, at, gameDate, by: null, table: id }]) };
    }
    return next;
  };
  /** Undo of the above: every What befell line its told item wrote, gone. */
  L.removeTableBefell = (record, id) => {
    if (!id) return record;
    let changed = false;
    const subjects = Object.fromEntries(Object.entries(record?.subjects ?? {}).map(([k, e]) => {
      if (!(e.befell ?? []).some((b) => b.table === id)) return [k, e];
      changed = true;
      return [k, { ...e, befell: e.befell.filter((b) => b.table !== id) }];
    }));
    return changed ? { ...record, subjects } : record;
  };
  /** The entries a table had, kept on the table when it is filled again (the newest `L.TABLE_PAST_CAP`). */
  L.TABLE_PAST_CAP = 200;
  L.tablePastAfter = (past = [], lines = []) => {
    const seen = new Set(), out = [];
    for (const l of [...(past ?? []), ...(lines ?? [])].map((x) => String(x ?? "").trim()).filter(Boolean)) { const k = L.normName(l); if (!seen.has(k)) { seen.add(k); out.push(l); } }
    return out.slice(-L.TABLE_PAST_CAP);
  };
  const reEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const wordRe = (n) => new RegExp(`(^|[^A-Za-z\u00C0-\u024F])(${reEsc(n)})(?=$|[^A-Za-z\u00C0-\u024F])`, "g");
  const TITLES = /^(?:king|queen|jarl|lady|lord|sir|mother|father|sister|brother|the|old|young|baron|baroness|count|countess|madam|master)$/i;
  const shortOf = (name) => String(name ?? "").split(/\s+/).find((w) => w.length > 2 && !TITLES.test(w)) ?? String(name ?? "");
  /**
   * New entries for a table whose every entry has happened (1.4.0). Lorekeeper has no AI of its own, so it writes them two ways:
   * - `own`: the table's own past entries told again of someone or somewhere else the party knows: a face, place or faction an
   *   entry names is swapped for another of the same kind (the table's voice and shape kept, its people changed);
   * - `said`: what is said of the faces and places the party knows (`rumours`, true Folk lines as Draw rumours tells them).
   * `known`: [{ name, kind: "People"|"Places"|"Faction", aliases }]. No line twice, none the table already had. `n` lines at most;
   * fewer when it runs dry (the GM writes the rest, or asks their AI). Returns { lines, own, said }.
   */
  L.composeTableEntries = ({ past = [], known = [], rumours = [], n = 20, random = Math.random } = {}) => {
    const want = Math.max(1, Number(n) || 20);
    const pick = (list) => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
    const used = new Set((past ?? []).map((l) => L.normName(l)));
    const people = (known ?? []).filter((k) => k?.name).map((k) => ({ ...k, forms: [...new Set([k.name, ...(k.aliases ?? []), shortOf(k.name)].map((x) => String(x ?? "").trim()).filter((x) => x.length > 2))].sort((a, b) => b.length - a.length) }));
    const namesIn = (line) => people.filter((k) => k.forms.some((f) => wordRe(f).test(line)));
    const recast = (line) => {
      const inIt = namesIn(line);
      if (!inIt.length) return null;
      let out = line;
      const taken = new Set(inIt.map((k) => k.name));
      for (const k of inIt) {
        const others = people.filter((o) => o.kind === k.kind && !taken.has(o.name));
        if (!others.length) continue;
        const to = pick(others);
        taken.add(to.name);
        for (const f of k.forms) out = out.replace(wordRe(f), (m, lead) => `${lead}${f === k.name ? to.name : shortOf(to.name)}`);
      }
      return out === line ? null : out;
    };
    const own = [], said = [];
    const keep = (list, line) => { const k = L.normName(line); if (!line || used.has(k)) return false; used.add(k); list.push(line); return true; };
    const sources = (past ?? []).map((l) => String(l ?? "").trim()).filter(Boolean);
    // About half told again from the table's own entries, the rest from what is said; either fills in when the other runs dry.
    const ownWant = Math.ceil(want / 2);
    for (let tries = 0; own.length < ownWant && tries < sources.length * 6; tries++) { const s = sources[tries % sources.length]; keep(own, recast(s)); }
    for (const r of rumours ?? []) { if (own.length + said.length >= want) break; keep(said, String(r ?? "").trim()); }
    for (let tries = 0; own.length + said.length < want && tries < sources.length * 12; tries++) keep(own, recast(pick(sources)));
    const lines = [...own, ...said];
    for (let i = lines.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [lines[i], lines[j]] = [lines[j], lines[i]]; }
    return { lines: lines.slice(0, want), own: own.length, said: said.length };
  };
  /** What the GM copies for their AI: the table, its past entries as the voice to keep, and who and where the party knows. */
  L.tableAiPrompt = ({ name = "", campaign = "", past = [], known = [], n = 20, t = (k) => k } = {}) => {
    const list = (xs) => xs.map((x) => `- ${x}`).join("\n");
    const by = (kind) => (known ?? []).filter((k) => k.kind === kind).map((k) => k.name);
    return [t("LOREKEEPER.Tracked.PromptHead", { name, n, campaign: campaign || t("LOREKEEPER.Tracked.PromptNoCampaign") }),
      "", t("LOREKEEPER.Tracked.PromptPast"), list((past ?? []).slice(-60)),
      "", t("LOREKEEPER.Tracked.PromptPeople"), list(by("People")) || "-",
      "", t("LOREKEEPER.Tracked.PromptPlaces"), list(by("Places")) || "-",
      "", t("LOREKEEPER.Tracked.PromptFactions"), list(by("Faction")) || "-",
      "", t("LOREKEEPER.Tracked.PromptRules", { n })].join("\n");
  };
  /** An AI's answer as entries: a line each, numbers, bullets and quotes stripped, blank and heading lines left out. */
  L.tableLinesFromPaste = (text, n = 20) => String(text ?? "").split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:\d+\s*[.):-]|[-*\u2022])\s*/, "").replace(/^["\u201C](.*)["\u201D]$/, "$1").trim())
    .filter((l) => l && !/:$/.test(l) && !/^#+\s/.test(l)).slice(0, Math.max(1, Number(n) || 20));
  /** The table's new results, one face of the die each: text results with the ranges 1..n, and its formula. */
  L.tableRefillData = (lines = [], { type = "text" } = {}) => {
    const clean = (lines ?? []).map((l) => String(l ?? "").trim()).filter(Boolean);
    return { formula: `1d${clean.length || 1}`, results: clean.map((l, i) => ({ type, name: "", description: L.escape(l), weight: 1, range: [i + 1, i + 1], drawn: false })) };
  };

  // ---- handouts ----
  L.HANDOUT_STYLES = Object.freeze(["letter", "poster", "page"]);
  /** A handout's page: the text's lines as paragraphs in the chosen dress. Only what was typed goes in. */
  L.handoutHtml = ({ style = "page", title = "", text = "", from = "", t = (k) => k } = {}) => {
    const kind = L.HANDOUT_STYLES.includes(style) ? style : "page";
    const paras = String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => `<p>${esc(l)}</p>`).join("");
    const head = String(title ?? "").trim() ? `<h2>${esc(title.trim())}</h2>` : "";
    const sender = String(from ?? "").trim() ? `<p class="lk-handout-from">${esc(from.trim())}</p>` : "";
    return `<div class="lk-handout lk-handout-${kind}">${head}${paras}${sender}</div>`;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/night.js");
