globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Ties: the threads between faces. Blood and bond ties are proposed from a
// Relationships section, confirmed once by the GM, and revealed to the
// players one at a time. Met-together and same-chapter threads are derived
// from the record and never stored. Pure.
(() => {
  const L = globalThis.Lorekeeper;
  const HOUR_MS = 60 * 60 * 1000;
  const clone = (o) => structuredClone(o);
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  L.tieKey = (a, b) => [String(a), String(b)].sort().join("|");
  const wordRe = (n) => new RegExp(`(^|[^A-Za-z0-9\u00C0-\u024F])(${escapeRe(n)})(?=$|[^A-Za-z0-9\u00C0-\u024F])`, "gi");

  /** Every masked face's real name (and aliases) in a text replaced by what the players call it, longest names first, whole words. */
  // A title opens a name that is no surname after it ("Sister Small", "Lady Fiona"): the rest alone would hide common words.
  const TITLES = new Set(["sir", "lady", "lord", "king", "queen", "prince", "princess", "baron", "baroness", "jarl", "father", "mother", "brother", "sister", "mad", "old", "young", "the", "saint", "st", "dame", "count", "countess", "duke", "master", "mistress", "captain", "doctor", "dr"]);
  /**
   * A masked face's real name and the parts of it that name them alone (0.80.2, the live check: "Ezmerelda was Van Richten's
   * student" kept the real name, as only "Rudolph Van Richten" was hidden): the name without its first word ("Van Richten")
   * and its last word ("Richten"), when it opens with no title and that word is long enough to be a name.
   */
  L.maskedNameParts = (realName) => {
    const words = String(realName ?? "").trim().split(/\s+/).filter(Boolean);
    if (words.length < 2 || TITLES.has(words[0].toLowerCase().replace(/\.$/, ""))) return [];
    const parts = [words.slice(1).join(" ")];
    const last = words.at(-1);
    if (last.length >= 5 && /^[A-Z\u00C0-\u00DE]/.test(last)) parts.push(last);
    return [...new Set(parts)].filter((p) => p.length >= 4);
  };
  /** What a face is called in short: its first name, after any title ("King Cenric Edgare" is Cenric, "Yrsa the Wisest" Yrsa). */
  L.shortName = (name) => {
    const words = String(name ?? "").replace(/,.*$/, "").trim().split(/\s+/).filter(Boolean);
    const i = words.findIndex((w) => !TITLES.has(w.toLowerCase().replace(/\.$/, "")));
    return (i >= 0 ? words[i] : words[0]) ?? "";
  };
  const FAMILY = /\b(?:the\s+)?(?:(elder|younger|late|adopted|adoptive|only|eldest|youngest)\s+)?(son|daughter|father|mother|brother|sister|husband|wife|cousin|uncle|aunt|niece|nephew|grandson|granddaughter|grandfather|grandmother|twin|half-sister|half-brother|stepmother|stepfather)\b/i;
  const KIND_WORDS = { kin: "Kin", beloved: "Beloved", ally: "Allies", rival: "Rivals", enemy: "Enemies" };
  /**
   * Short words for a tie the players can read (0.81.0), from the
   * book's sentence about the pair: "Athils is Gulli's sister" for family, "Fyrkat serves Groa" for sworn to, the clause about
   * the other face when it is short ("Nar is a rival who undermines Hroarr"), else the kind ("Allies"). `a` is the face whose
   * page the sentence is on. The GM changes them as they like.
   */
  L.shortTieWords = (record, { a, b, bond = "", from = null, sentence = "" } = {}) => {
    const S = record?.subjects ?? {};
    const nameOf = (k) => S[k]?.mask?.realName || S[k]?.name || "";
    const A = L.shortName(nameOf(a)), B = L.shortName(nameOf(b));
    const other = S[b];
    const clause = L.tieClause(sentence, { names: other ? [other.name, other.mask?.realName, ...(other.names ?? [])].filter(Boolean) : [] }).replace(/[.!]+$/, "").trim();
    if (bond === "sworn" && (from === a || from === b)) return from === a ? `${A} serves ${B}` : `${B} serves ${A}`;
    const fam = FAMILY.exec(clause);
    if (fam && (bond === "kin" || bond === "beloved" || !bond)) {
      // Who is whose: the face named before the word is the one it describes; with none named, the page's own face.
      const lower = clause.toLowerCase(), at = fam.index;
      const bAt = [B, nameOf(b)].map((n) => lower.indexOf(String(n).toLowerCase())).filter((i) => i >= 0);
      const bFirst = bAt.length && Math.min(...bAt) < at && !/\bof\s*$/i.test(clause.slice(0, at));
      const rel = [fam[1], fam[2]].filter(Boolean).join(" ").toLowerCase();
      return bFirst ? `${B} is ${A}'s ${rel}` : `${A} is ${B}'s ${rel}`;
    }
    const words = clause.split(/\s+/).filter(Boolean);
    if (clause && words.length <= 12 && new RegExp(`\\b${escapeRe(B)}`, "i").test(clause)) {
      const named = [A, nameOf(a)].some((n) => n && clause.toLowerCase().startsWith(String(n).toLowerCase()));
      return named ? clause : `${A} is ${clause.replace(/^(?:is|was)\s+/i, "")}`;
    }
    return KIND_WORDS[bond] ?? (clause && words.length <= 12 ? clause : "");
  };
  /**
   * What on a page might give a secret away if shown to the players (0.81.0, the pick: a check before Show to
   * players): masked faces named by their real name or surname, and the spoiler words. Each with a snippet around it; at
   * most `limit`.
   */
  L.pageSpoilerHits = (record, html, { limit = 12 } = {}) => {
    const text = L.stripTags(String(html ?? "")).replace(/\s+/g, " ").trim();
    const hits = [];
    const snip = (i, len) => `${i > 30 ? "…" : ""}${text.slice(Math.max(0, i - 30), i + len + 30).trim()}${i + len + 30 < text.length ? "…" : ""}`;
    for (const e of Object.values(record?.subjects ?? {})) {
      if (!e?.mask?.masked || e.mask.revealed) continue;
      for (const n of [e.mask.realName, ...L.maskedNameParts(e.mask.realName)].filter(Boolean)) {
        const m = new RegExp(`(^|[^A-Za-z0-9\u00C0-\u024F])(${escapeRe(n)})(?=$|[^A-Za-z0-9\u00C0-\u024F])`, "i").exec(text);
        if (m) { hits.push({ kind: "masked", what: n, alias: e.name, snippet: snip(m.index + m[1].length, n.length) }); break; }
      }
    }
    // Each word once, with how often it comes (0.81.1, the live check: an encounter table listed "Spy" five times).
    const re = new RegExp(SPOILER_WORDS.source, "gi");
    const words = new Map();
    for (let m; (m = re.exec(text));) {
      const k = m[0].toLowerCase();
      if (words.has(k)) words.get(k).count++;
      else words.set(k, { kind: "word", what: m[0], snippet: snip(m.index, m[0].length), count: 1 });
    }
    hits.push(...words.values());
    return hits.slice(0, limit);
  };
  L.maskLabel = (record, text) => {
    let out = String(text ?? "");
    const masked = Object.values(record?.subjects ?? {}).filter((e) => e.mask?.masked && !e.mask?.revealed);
    // Its other names too (0.67.0 review): a rename puts the old real name there, and they are the real person's names.
    const names = masked.flatMap((e) => [e.mask.realName, ...L.maskedNameParts(e.mask.realName), ...(e.names ?? []), ...(e.aliases ?? [])].filter((n) => n && n.length >= 2 && L.normName(n) !== L.normName(e.name)).map((n) => [n, e.name])).sort((x, y) => y[0].length - x[0].length);
    for (const [real, alias] of names) out = out.replace(wordRe(real), (m, lead) => `${lead}${alias}`);
    return out;
  };

  /** Both faces of a tie are known to the party, so a reveal would show them nothing new by name. */
  L.canRevealTie = (record, a, b) => {
    const tie = (record?.ties ?? []).find((x) => L.tieKey(x.a, x.b) === L.tieKey(a, b));
    // Both faces on the players' Web, by the Web's own rule (0.79.0): met by the party, or a player's own backstory face. A face
    // known only from lore is on no player's Web, so a tie to it, marked known, would show nowhere.
    const onWeb = (e) => !!e && !e.extra && (((e.met?.count ?? 0) > 0) || !!e.backstory?.userId);
    return !!tie && !tie.revealed && onWeb(record.subjects?.[tie.a]) && onWeb(record.subjects?.[tie.b]);
  };
  // Words in a tie's own clause that often give a secret away (0.80.0): hidden natures, hidden service, what is yet to come.
  const SPOILER_WORDS = /\b(unknown to|unbeknownst|secret(?:ly)?|in truth|true (?:identity|nature|name)|spy|spies|spymaster|long-lost|disguise[sd]?|later|will (?:be|become|die|betray)|one day|plots?|scheme[sd]?|wereraven|werewolf|werewolves|vampire|spawn|hag|cursed?|poison|unwitting|without suspecting|pawn|manipulat\w*|the late|hel's keeping|underworld|until (?:he|she|they) dismiss\w*|stalker|keepers? of the feather|covet\w*)\b/i;
  /**
   * Why a tie may give a secret away if the players learn it, or "" (0.80.0): a mark
   * the GM or a data file left on it, a masked face at either end, a masked face named in its words, or tell-tale words in its
   * own clause (never the rest of the book's sentence, which is about other people). A hint for the GM, who still decides.
   */
  L.tieSpoilerHint = (record, tie) => {
    if (!tie) return "";
    const S = record?.subjects ?? {};
    const masked = (k) => !!S[k]?.mask?.masked && !S[k]?.mask?.revealed;
    // A masked face first: it says more than a bare mark (0.80.1).
    if (masked(tie.a) || masked(tie.b)) return "a masked face";
    if (tie.spoiler) return typeof tie.spoiler === "string" ? tie.spoiler : "marked";
    const words = String(tie.label ?? "");
    const lower = words.toLowerCase();
    for (const e of Object.values(S)) {
      if (!e?.mask?.masked || e.mask.revealed) continue;
      for (const n of [e.mask.realName, ...L.maskedNameParts(e.mask.realName), e.name, ...(e.names ?? [])]) if (n && n.length > 2 && new RegExp(`(^|[^a-z])${escapeRe(String(n).toLowerCase())}($|[^a-z])`).test(lower)) return `names ${e.name}`;
    }
    const m = SPOILER_WORDS.exec(words);
    return m ? `"${m[0]}"` : "";
  };
  /**
   * The Ties and the party model (0.80.0, the GM: one screen in place of the four macros): how many ties there are, the
   * faces the party has met, and every tie between met faces, hidden ones first, each with its kind, its words as the players
   * would read them, why it may spoil and whether it can be told. Pure; the screen draws from it.
   */
  L.partyTiesModel = (record) => {
    const S = record?.subjects ?? {};
    const name = (k) => S[k]?.name ?? k;
    const onWeb = (k) => { const e = S[k]; return !!e && !e.extra && (((e.met?.count ?? 0) > 0) || !!e.backstory?.userId); };
    const met = Object.entries(S).filter(([k, e]) => !e?.extra && (e?.met?.count ?? 0) > 0).map(([k, e]) => ({ key: k, name: e.name, chapter: e.chapter ?? "" }));
    const rows = (record?.ties ?? []).filter((t) => onWeb(t.a) && onWeb(t.b)).map((t) => ({
      id: L.tieKey(t.a, t.b), a: t.a, b: t.b, aName: name(t.a), bName: name(t.b), bond: t.bond ?? "", from: t.from ?? null,
      words: L.maskLabel ? L.maskLabel(record, t.label ?? "") : String(t.label ?? ""), known: !!t.revealed,
      hint: t.revealed ? "" : L.tieSpoilerHint(record, t), canReveal: L.canRevealTie(record, t.a, t.b) }));
    rows.sort((x, y) => (x.known - y.known) || (!!x.hint - !!y.hint) || `${x.aName} ${x.bName}`.localeCompare(`${y.aName} ${y.bName}`));
    return { ties: (record?.ties ?? []).length, met, rows, ready: rows.filter((r) => !r.known).length, spoilers: rows.filter((r) => !r.known && r.hint).length, known: rows.filter((r) => r.known).length };
  };
  /** The hidden ties a change made ready to tell (0.80.0, the in-play offer): tellable now and not before, e.g. after a meeting. */
  L.tiesNewlyReady = (before, after) => (after?.ties ?? []).filter((t) => !t.revealed && L.canRevealTie(after, t.a, t.b) && !L.canRevealTie(before, t.a, t.b))
    .map((t) => ({ id: L.tieKey(t.a, t.b), a: t.a, b: t.b, hint: L.tieSpoilerHint(after, t) }));
  /** The ties ready to tell that the GM has not looked at yet (0.80.0). */
  L.tiesReadyUnseen = (record) => {
    const seen = new Set(record?.tiesReviewed ?? []);
    return L.partyTiesModel(record).rows.filter((r) => !r.known && r.canReveal && !seen.has(r.id));
  };
  /** Ties the GM has looked at in Ties and the party: they leave the count until something new is ready. */
  L.markTiesReviewed = (record, ids = []) => {
    const next = clone(record);
    next.tiesReviewed = [...new Set([...(next.tiesReviewed ?? []), ...ids])];
    return next;
  };
  /**
   * Ties told to the players in one go, quietly (0.80.0): no chat card and no What befell line each, as the screen is a
   * review between sessions, not a moment at the table. Only those that can be told.
   */
  L.revealTiesQuiet = (record, ids = []) => {
    const want = new Set(ids);
    const next = clone(record);
    const at = new Date().toISOString();
    for (const tie of next.ties ?? []) if (want.has(L.tieKey(tie.a, tie.b)) && !tie.revealed && L.canRevealTie(record, tie.a, tie.b)) { tie.revealed = true; tie.revealedAt = at; }
    return next;
  };
  /** A tie's words for the players, the book's whole sentence kept for the GM as `book`; "" words change nothing. */
  L.setTieWords = (record, id, words) => {
    const w = String(words ?? "").trim();
    const next = clone(record);
    const tie = (next.ties ?? []).find((x) => L.tieKey(x.a, x.b) === id);
    if (!tie || !w || tie.label === w) return record;
    if (!tie.book && tie.label) tie.book = tie.label;
    tie.label = w;
    return next;
  };

  /**
   * Ties and the party, one step's HTML (0.80.0). `model`: L.partyTiesModel; `step` 1-4;
   * `suggested` / `clear`: the Relationships' suggestions waiting and how many are clear; `ticks`: id -> ticked for step 2
   * and 3; `t`: lang. Every word escaped.
   */
  L.partyStepHtml = (model, { step = 1, suggested = 0, clear = 0, ticks = {}, t = (k) => k } = {}) => {
    const e = L.escape;
    const kind = (r) => (r.bond === "sworn" && r.from ? t("LOREKEEPER.Bond.sworn") : r.bond ? t(`LOREKEEPER.Bond.${r.bond}`) : t("LOREKEEPER.Party.Tie"));
    const pair = (r) => (r.bond === "sworn" && r.from ? `${r.from === r.a ? r.aName : r.bName} → ${r.from === r.a ? r.bName : r.aName}` : `${r.aName} · ${r.bName}`);
    const ready = model.rows.filter((r) => !r.known && r.canReveal);
    const known = model.rows.filter((r) => r.known);
    const steps = [
      [1, t("LOREKEEPER.Party.StepSet"), t("LOREKEEPER.Party.SetSub", { n: model.ties, waiting: suggested })],
      [2, t("LOREKEEPER.Party.StepMet"), t("LOREKEEPER.Party.MetSub", { n: model.met.length })],
      [3, t("LOREKEEPER.Party.StepLearn"), t("LOREKEEPER.Party.LearnSub", { n: ready.length, spoil: ready.filter((r) => r.hint).length })],
      [4, t("LOREKEEPER.Party.StepWords"), t("LOREKEEPER.Party.WordsSub", { n: known.length })]];
    const rail = `<nav class="lk-pt-rail">${steps.map(([n, label, sub]) => `<button type="button" data-action="partyStep" data-step="${n}" class="${n === step ? "now" : n < step ? "done" : ""}"${n === step ? ' aria-current="step"' : ""}>${n < step ? "✓" : `${n} ·`} ${e(label)}<small>${e(sub)}</small></button>`).join("")}</nav>`;
    let body = "", foot = "";
    const back = step > 1 ? `<button type="button" data-action="partyStep" data-step="${step - 1}">${e(t("LOREKEEPER.Party.Back"))}</button>` : "";
    const next = step < 4 ? `<button type="button" data-action="partyStep" data-step="${step + 1}">${e(t("LOREKEEPER.Party.Skip"))}</button>` : "";
    if (step === 1) {
      // Each suggestion judged in the review, never all at once (0.80.1: the live check's nine left were all false matches).
      body = `<p>${e(t("LOREKEEPER.Party.SetLead", { n: model.ties }))}</p>${suggested ? `<p>${e(t("LOREKEEPER.Party.SetWaitingEach", { n: suggested }))}</p>` : `<p class="lk-muted">${e(t("LOREKEEPER.Party.SetNone"))}</p>`}`;
      foot = `${back}<button type="button" data-action="partyOpenReview">${e(t("LOREKEEPER.Party.OpenReview"))}</button><button type="button" class="lk-go" data-action="partyStep" data-step="2">${e(t("LOREKEEPER.Party.Next"))}</button>`;
    } else if (step === 2) {
      const groups = new Map();
      for (const m of model.met) (groups.get(m.chapter || t("LOREKEEPER.Party.NoChapter")) ?? groups.set(m.chapter || t("LOREKEEPER.Party.NoChapter"), []).get(m.chapter || t("LOREKEEPER.Party.NoChapter"))).push(m);
      const order = [...groups.keys()].sort(L.chapterSort ?? ((x, y) => x.localeCompare(y)));
      body = `<p>${e(t("LOREKEEPER.Party.MetLead"))}</p>${order.map((g) => `<h4>${e(g)} <span class="lk-muted">(${groups.get(g).length})</span></h4>${groups.get(g).sort((x, y) => x.name.localeCompare(y.name)).map((m) => `<label class="lk-pt-row"><input type="checkbox" data-pt-met="${e(m.key)}"${ticks[m.key] ? " checked" : ""} /><span>${e(m.name)}</span></label>`).join("")}`).join("")}`;
      foot = `${back}<button type="button" data-action="partyUnmeet">${e(t("LOREKEEPER.Party.Unmeet"))}</button><button type="button" class="lk-go" data-action="partyStep" data-step="3">${e(t("LOREKEEPER.Party.Next"))}</button>`;
    } else if (step === 3) {
      const row = (r) => `<label class="lk-pt-row${r.hint ? " spoil" : ""}"><input type="checkbox" data-pt-tie="${e(r.id)}"${(ticks[r.id] ?? !r.hint) ? " checked" : ""} /><span><b>${e(pair(r))}</b> <span class="lk-pt-kind lk-bond-${e(r.bond || "tie")}">${e(kind(r))}</span>${r.hint ? ` <span class="lk-pt-flag">${e(["may spoil", "marked"].includes(r.hint) ? t("LOREKEEPER.Party.MaySpoilMarked") : t("LOREKEEPER.Party.MaySpoil", { why: r.hint }))}</span>` : ""}<br><span class="lk-pt-words">${e(r.words || t("LOREKEEPER.Party.NoWords"))}</span></span></label>`;
      body = ready.length ? `<p>${e(t("LOREKEEPER.Party.LearnLead"))}</p><p class="lk-pt-bulk"><button type="button" data-action="partyTickAll">${e(t("LOREKEEPER.Party.TickAll"))}</button> <button type="button" data-action="partyTickSafe">${e(t("LOREKEEPER.Party.TickSafe"))}</button> <button type="button" data-action="partyTickNone">${e(t("LOREKEEPER.Party.TickNone"))}</button></p>${ready.map(row).join("")}`
        : `<p class="lk-muted">${e(t("LOREKEEPER.Party.LearnNone"))}</p>`;
      const n = ready.filter((r) => ticks[r.id] ?? !r.hint).length;
      foot = `${back}${next}${ready.length ? `<button type="button" class="lk-go" data-action="partyReveal">${e(t("LOREKEEPER.Party.Reveal", { n }))}</button>` : ""}`;
    } else {
      body = known.length ? `<p>${e(t("LOREKEEPER.Party.WordsLead"))}</p>${known.map((r) => `<div class="lk-pt-row lk-pt-wordrow"><span><b>${e(pair(r))}</b> <span class="lk-pt-kind lk-bond-${e(r.bond || "tie")}">${e(kind(r))}</span></span><input type="text" maxlength="200" data-pt-words="${e(r.id)}" value="${e(r.words)}" aria-label="${e(t("LOREKEEPER.Party.WordsFor", { pair: pair(r) }))}" /></div>`).join("")}`
        : `<p class="lk-muted">${e(t("LOREKEEPER.Party.WordsNone"))}</p>`;
      foot = `${back}${known.length ? `<button type="button" class="lk-go" data-action="partySaveWords">${e(t("LOREKEEPER.Party.SaveWords"))}</button>` : ""}<button type="button" data-action="partyDone">${e(t("LOREKEEPER.Party.Done"))}</button>`;
    }
    return `<div class="lk-pt">${rail}<section class="lk-pt-main"><div class="lk-pt-body">${body}</div><footer class="lk-pt-foot">${foot}</footer></section></div>`;
  };
  /**
   * Ties (0.95.0): to confirm on the left (the Relationships'
   * suggested ties and factions, each confirmed or dismissed), in play on the right (ready to tell, ticked, then told with
   * their words); who the party met a line below. In place of Ties and factions to look at, and Ties and the party.
   * `model`: L.partyTiesModel; `suggested`: L.tieReviewModel rows; `ticks`: id -> ticked.
   */
  L.tiesHtml = (model, { suggested = [], ticks = {}, t = (k) => k } = {}) => {
    const e = L.escape;
    const kind = (r) => (r.bond === "sworn" && r.from ? t("LOREKEEPER.Bond.sworn") : r.bond ? t(`LOREKEEPER.Bond.${r.bond}`) : t("LOREKEEPER.Party.Tie"));
    const pair = (r) => (r.bond === "sworn" && r.from ? `${r.from === r.a ? r.aName : r.bName} → ${r.from === r.a ? r.bName : r.aName}` : `${r.aName} · ${r.bName}`);
    const sid = (r) => (r.type === "tie" ? `tie:${r.a}|${r.b}` : `faction:${r.key}|${r.faction.id}`);
    const sug = suggested.map((r) => `<div class="lk-pt-row lk-ties-sug"><span>${r.type === "tie" ? `<b>${e(`${r.aName} · ${r.bName}`)}</b>${r.bond ? ` <span class="lk-pt-kind lk-bond-${e(r.bond)}">${e(t(`LOREKEEPER.Bond.${r.bond}`))}</span>` : ""}`
      : `<b>${e(r.name)}</b> <span class="lk-pt-kind">${e(t("LOREKEEPER.TieDesk.InFaction", { faction: r.faction.name }))}</span>`}${r.label ? `<small class="lk-muted">${e(r.label)}</small>` : ""}</span>`
      + `<span class="lk-ties-acts"><button type="button" data-action="tiesConfirm" data-row="${e(sid(r))}" title="${e(t("LOREKEEPER.TieDesk.Confirm"))}" aria-label="${e(t("LOREKEEPER.TieDesk.Confirm"))}"><i class="fa-solid fa-check"></i></button>`
      + `<button type="button" data-action="tiesDismiss" data-row="${e(sid(r))}" title="${e(t("LOREKEEPER.TieDesk.Dismiss"))}" aria-label="${e(t("LOREKEEPER.TieDesk.Dismiss"))}"><i class="fa-solid fa-xmark"></i></button></span></div>`).join("");
    const ready = model.rows.filter((r) => !r.known && r.canReveal);
    const known = model.rows.filter((r) => r.known);
    // The very line the table will read, before anything is told (0.99.0), as L.tieToldLine words it.
    const told = (r) => (String(r.words ?? "").trim() ? t("LOREKEEPER.Befell.TieRevealed", { a: r.aName, b: r.bName, label: r.words })
      : r.bond ? t("LOREKEEPER.Befell.TieRevealed", { a: r.aName, b: r.bName, label: t(`LOREKEEPER.Bond.${r.bond}`) }) : t("LOREKEEPER.Befell.TieRevealedBare", { a: r.aName, b: r.bName }));
    // Each tie's words changed in its one editor, the card on the Web (0.99.0).
    const edit = (r) => `<button type="button" class="lk-link-button lk-ties-edit" data-action="tiesEdit" data-tie="${e(r.id)}">${e(t(String(r.words ?? "").trim() ? "LOREKEEPER.WebLedger.Edit" : "LOREKEEPER.TieDesk.WriteWords"))}</button>`;
    const readyRow = (r) => `<div class="lk-pt-row lk-ties-ready${r.hint ? " spoil" : ""}"><label><input type="checkbox" data-pt-tie="${e(r.id)}"${(ticks[r.id] ?? !r.hint) ? " checked" : ""} /><span><b>${e(pair(r))}</b> <span class="lk-pt-kind lk-bond-${e(r.bond || "tie")}">${e(kind(r))}</span>${r.hint ? ` <span class="lk-pt-flag">${e(t("LOREKEEPER.Party.MaySpoilMarked"))}</span>` : ""}</span></label>`
      + `<p class="lk-ties-line">${e(told(r))}</p>${edit(r)}</div>`;
    const knownRow = (r) => `<div class="lk-pt-row lk-pt-wordrow"><span><b>${e(pair(r))}</b> <span class="lk-pt-kind lk-bond-${e(r.bond || "tie")}">${e(kind(r))}</span></span><span class="lk-ties-words${String(r.words ?? "").trim() ? "" : " lk-muted"}">${e(String(r.words ?? "").trim() || t("LOREKEEPER.WebLedger.NoWords"))}</span>${edit(r)}</div>`;
    const n = ready.filter((r) => ticks[r.id] ?? !r.hint).length;
    const left = `<section class="lk-ties-col"><h4>${e(t("LOREKEEPER.TieDesk.ToConfirm", { n: suggested.length }))}</h4><p class="lk-muted">${e(t("LOREKEEPER.TieDesk.ToConfirmLead"))}</p>`
      + (sug || `<p class="lk-muted">${e(t("LOREKEEPER.Party.SetNone"))}</p>`) + `<p><button type="button" class="lk-link-button" data-action="partyOpenReview">${e(t("LOREKEEPER.Party.OpenReview"))}</button></p></section>`;
    const right = `<section class="lk-ties-col"><h4>${e(t("LOREKEEPER.TieDesk.InPlay"))}</h4><h5>${e(t("LOREKEEPER.TieDesk.Ready", { n: ready.length }))}</h5>`
      + (ready.length ? `${ready.map(readyRow).join("")}<p><button type="button" class="lk-go" data-action="partyReveal">${e(t("LOREKEEPER.Party.Reveal", { n }))}</button></p>` : `<p class="lk-muted">${e(t("LOREKEEPER.Party.LearnNone"))}</p>`)
      + `<h5>${e(t("LOREKEEPER.TieDesk.Told", { n: known.length }))}</h5>` + (known.length ? known.map(knownRow).join("") : `<p class="lk-muted">${e(t("LOREKEEPER.Party.WordsNone"))}</p>`) + `</section>`;
    const foot = `<footer class="lk-pt-foot"><span class="lk-muted">${e(t("LOREKEEPER.TieDesk.Met", { n: model.met.length }))}</span><button type="button" data-action="partyStep" data-step="2">${e(t("LOREKEEPER.TieDesk.CheckMet"))}</button></footer>`;
    return `<div class="lk-ties"><div class="lk-ties-cols">${left}${right}</div>${foot}</div>`;
  };
  const pairOf = (a, b) => { const [x, y] = [String(a), String(b)].sort(); return { a: x, b: y }; };

  /** A text's sentences: they end at . ! or ?, but not after a title (Dr., St., Mrs.) or a lone initial. */
  L.sentencesOf = (raw) => L.stripTags(raw ?? "").replace(/\s+/g, " ").trim().split(/(?<!\b(?:Dr|St|Mr|Mrs|Ms|Mt|Sr|Jr|[A-Z])\.)(?<=[.!?]["'\u201D\u2019)\]]?)\s+/).map((s) => s.trim()).filter(Boolean);

  /** The faces a Relationships text names, with the sentence that names each; pairs already decided are left out. */
  L.proposeTies = (record, key, relationshipsText) => {
    const text = L.stripTags(relationshipsText ?? "").replace(/\s+/g, " ").trim();
    if (!text || !record?.subjects?.[key]) return [];
    const decided = new Set([...(record.ties ?? []).map((x) => L.tieKey(x.a, x.b)), ...(record.tiesDismissed ?? [])]);
    const sentences = L.sentencesOf(text);
    const faces = Object.entries(record.subjects).filter(([other, e]) => other !== key && !e.extra && !decided.has(L.tieKey(key, other)))
      .map(([other, e]) => ({ other, names: L.faceNames(e).map(L.normName).filter((n) => n.length >= 4) }));
    const out = [];
    for (const sentence of sentences) {
      // Longest names first, each matched span blanked, so "Anna Krezkov" never also proposes "Anna".
      let hay = L.normName(sentence);
      const candidates = faces.flatMap((f) => f.names.map((n) => [n, f.other])).sort((x, y) => y[0].length - x[0].length);
      for (const [n, other] of candidates) {
        if (out.some((o) => o.b === other)) continue;
        // Most names are in no sentence at all: a plain look first, the pattern only for a likely one (review: speed).
        if (!hay.includes(n)) continue;
        const re = new RegExp(`(^|[^a-z0-9])${escapeRe(n)}(?=$|[^a-z0-9])`, "i");
        if (!re.test(hay)) continue;
        hay = hay.replace(re, (m, lead) => `${lead}${"#".repeat(n.length)}`);
        out.push({ a: key, b: other, label: sentence });
      }
    }
    // In record order, as the Faces tab lists them.
    const order = Object.keys(record.subjects);
    return out.sort((x, y) => order.indexOf(x.b) - order.indexOf(y.b));
  };

  /** The kinds a bond can be (0.52.0); a tie with none is a bond as before. */
  L.BOND_KINDS = Object.freeze(["kin", "beloved", "sworn", "ally", "rival", "enemy"]);
  // In this order: family is a fact before it is a feeling ("a trusted friend of the family" is kin).
  const BOND_WORDS = [
    ["kin", /\b(brothers?|sisters?|siblings?|sons?|daughters?|mother|father|parents?|child|children|uncle|aunt|nephew|niece|cousins?|grand(?:mothers?|fathers?|sons?|daughters?|child(?:ren)?|nephews?|nieces?)|twins?|kin|kinsman|kinswoman|kinsfolk|family|relations?|relatives?|half-(?:brother|sister)|step(?:mother|father|son|daughter)|adopted|ancestor|descendant|heir)\b/i],
    ["beloved", /\b(loves?|loved|lovers?|beloved|wife|wives|husbands?|spouses?|wed|wedded|married|betrothed|fianc[ée]e?|consorts?|obsess(?:ed|ion)?|sweethearts?|romance|brides?|widow(?:er)?)\b/i],
    ["enemy", /\b(enem(?:y|ies)|nemesis|hates?|hated|hatred|loathes?|despises?|foes?|murder(?:ed|er|ers|s)?|kills(?!\s+for)|killing|killed|to\s+kill|killers?|slay(?:s|ing)?|slayers?|slew|slain\s+by|tormentors?|torments?|destroy(?:ed|s)?|vengeance|revenge|hunts?|hunted|hunters?\s+of|target\s+of|victims?\s+of|prey\s+of)\b/i],
    ["rival", /\b(rivals?|rivalry|competes?|competitor|resents?|resentment|jealous|envies|envy|feud(?:ing|s)?|mistrusts?|distrusts?)\b/i],
    ["sworn", /\b(sworn|swore|serves?|served|serving|servant|loyal(?:ty)?|vassal|minion|thrall|bodyguard|chamberlain|follower|devoted|enforcer|spy for|works for|in (?:his|her|their) service)\b/i],
    ["ally", /\b(all(?:y|ies|ied)|friends?|friendship|trusts?|trusted|companions?|comrades?|partners?|confidant|mentor|student|apprentice|works with|helps?|aids?|counsell?ors?|guardians?|protectors?|guests?|hosts?|fellow|colleagues?|teachers?|tutors?|pupils?)\b/i]
  ];
  // "Father Lucian", "Mother Night", "Brother Ambrose": a title before a name, not family.
  const TITLE = /^(?:mother|father|brother|sister)$/i;
  const findWord = (re, text) => {
    for (const m of text.matchAll(new RegExp(re.source, "gi"))) {
      if (TITLE.test(m[0]) && /^[A-Z]/.test(m[0]) && /^\s+[A-Z]/.test(text.slice(m.index + m[0].length))) continue;
      return m;
    }
    return null;
  };
  // Who serves whom, by the words before a name: "her advisor Meek", "the master of Rahadin", "served by Kare" say the
  // named one serves; "serves Strahd", "the right hand of the Baron" say this face does.
  const OTHER_SERVES = /\b(?:master|mistress|lord|liege|leader|commander|employer)\s+of\b|\b(?:served|attended|guarded|escorted|obeyed)\s+by\b|\b(?:his|her|their|its)\s+(?:servants?|advisors?|bodyguards?|thralls?|minions?|followers?|enforcers?|chamberlain|vassals?|retainers?|guards?|spies|spy|agents?|lieutenants?|squires?|pages?)\b/i;
  const SELF_SERVES = /\b(?:serves?|serving|sworn\s+to|swore\s+(?:an\s+oath\s+)?to|loyal\s+to|devoted\s+to|bows\s+to|in\s+(?:the\s+)?service\s+of|servant\s+(?:of|to)|vassal\s+(?:of|to)|chamberlain\s+(?:of|to)|right\s+hand\s+of|spy\s+for|works\s+for|enforcer\s+(?:of|for|to)|bodyguard\s+(?:of|to)|guard\s+(?:of|to)|follower\s+of|thrall\s+(?:of|to)|minion\s+of|attends?|answers\s+to|(?:cook|valet|maid|steward|butler|housekeeper|groom|coachman|gardener|retainer|squire|page|scribe|handmaiden|herald|huntsman|bodyguard|captain|lieutenant)\s+(?:of|to|for))\b/i;
  const CONNECTORS = /\b(?:and|or|the|a|an|his|her|their|its|of|to|with|also|both)\b|[,;:.\s]/gi;
  /** What a stretch of words says of a bond; `after` when the words follow the name, so who serves is the other way. */
  const classify = (words, after = false) => {
    const w = String(words ?? "");
    if (OTHER_SERVES.test(w)) return { bond: "sworn", from: after ? "self" : "other" };
    if (SELF_SERVES.test(w)) return { bond: "sworn", from: after ? "other" : "self" };
    // In the few words before a name, a killing outweighs family ("the killer of the family of Arturi").
    for (const [bond, re] of [...BOND_WORDS].sort((a, b) => (a[0] === "enemy" ? -1 : 0) - (b[0] === "enemy" ? -1 : 0))) if (findWord(re, w)) return { bond, from: bond === "sworn" ? (after ? "other" : "self") : null };
    return null;
  };
  const escRe = (n) => String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const straight = (s) => String(s ?? "").replace(/[\u2019\u2018]/g, "'");
  /** The first place one of the names stands in the text, whole, outside spans another face's longer name took. */
  const findName = (text, names, taken = []) => {
    let best = null;
    for (const n of (names ?? []).map(straight).filter((x) => x.trim().length >= 3)) {
      for (const m of text.matchAll(new RegExp(`(^|[^A-Za-z0-9\u00C0-\u024F])(${escRe(n.trim())})(?=$|[^A-Za-z0-9\u00C0-\u024F])`, "gi"))) {
        const at = m.index + m[1].length, end = at + m[2].length;
        if (taken.some(([a, b]) => at < b && end > a)) continue;
        if (!best || at < best.at) best = { at, end };
        break;
      }
    }
    return best;
  };
  // A verb right after another face's name has that face for its subject ("Anna is the servant of the Baroness").
  const OTHERS_VERB = /^\s*(?:is|was|are|were|has|had|serves?|served|leads?|led|commands?|keeps?|kept|holds?|held|rules?|ruled)\b/i;

  /**
   * The kind of bond a sentence gives each face it names (0.52.0). The books write a face's Relationships as one long
   * sentence ("the adopted daughter of Kolyan, the sister of Ismark, a friend of Father Donavich"), so each name is read
   * by the words just before it, back to the comma or the name before; a name with only "and" or a comma before it
   * shares the kind of the one before ("his brides Ludmilla, Anastrasya and Volenta"); a name with nothing before it is
   * read by the words after ("Rahadin serves him"). "Sworn to" runs one way: `from` is "self" (this face serves) or
   * "other". A title before a name ("Father Donavich") is part of the name. Returns { [key]: { bond, from } }.
   */
  L.bondKindsIn = (sentence, others = [], { self = [] } = {}) => {
    const text = straight(sentence);
    // Longest names first, each taking its span, so "Anna" is never found inside "Baroness Anna Krezkova" (review).
    const longest = (o) => Math.max(0, ...(o.names ?? []).map((n) => String(n).length));
    const taken = [];
    const found = [];
    for (const o of [...others].sort((x, y) => longest(y) - longest(x))) {
      const at = findName(text, o.names, taken);
      if (at) { taken.push([at.at, at.end]); found.push({ key: o.key, at }); }
    }
    found.sort((x, y) => x.at.at - y.at.at);
    const out = {};
    let prevEnd = 0, prev = null;
    for (const o of found) {
      const before = text.slice(prevEnd, o.at.at);
      const cut = Math.max(before.lastIndexOf(","), before.lastIndexOf(";"), before.lastIndexOf(":"));
      const window = (cut >= 0 ? before.slice(cut + 1) : before).replace(/\b(?:Father|Mother|Brother|Sister)\s+$/, "");
      // Words that follow another face's name, with no comma between, are about that face, not this one.
      if (prev !== null && cut < 0 && OTHERS_VERB.test(window)) { out[o.key] = { bond: "", from: null }; prev = out[o.key]; prevEnd = o.at.end; continue; }
      // The part after the last "and" first ("the leader of the encampment and the younger brother of"), the whole
      // stretch when that part says nothing (found live in Strahd: Patrina read as sworn to Kasimir).
      const tail = window.split(/\band\b/i).at(-1);
      let got = (tail !== window ? classify(tail) : null) ?? classify(window);
      const bare = !window.replace(CONNECTORS, "").trim();
      if (!got && prev && bare && !before.replace(CONNECTORS, "").trim()) got = prev;
      // A list whose head no face stands for ("serves Yrsa, Jorei and Groa"): the words of the clause before it.
      if (!got && !prev && bare && cut >= 0) { const head = before.slice(0, cut); const c2 = Math.max(head.lastIndexOf(","), head.lastIndexOf(";"), head.lastIndexOf(":")); got = classify(head.slice(c2 + 1)); }
      if (!got) {
        // The words after the name, unless another face is named in them (review): then they are about that one.
        const rest = text.slice(o.at.end); const stop = rest.search(/[,;:]/); const clause = stop >= 0 ? rest.slice(0, stop) : rest;
        if (!found.some((f) => f !== o && f.at.at >= o.at.end && f.at.at < o.at.end + clause.length)) got = classify(clause, true);
      }
      out[o.key] = got ?? { bond: "", from: null };
      prev = out[o.key];
      prevEnd = o.at.end;
    }
    for (const o of others) out[o.key] ??= null;
    return out;
  };

  /**
   * The kind of bond a sentence speaks of, guessed from its words ("her brother" is kin), or "" for a bond with no
   * kind. Given the two faces' names, read as bondKindsIn reads a name; without them, the whole sentence.
   */
  L.bondKindOf = (sentence, { self = [], other = [] } = {}) => {
    const one = other.length ? L.bondKindsIn(sentence, [{ key: "o", names: other }], { self }).o : null;
    if (one) return one;
    const whole = classify(String(sentence ?? ""));
    return whole ? { bond: whole.bond, from: whole.bond === "sworn" ? "self" : null } : { bond: "", from: null };
  };

  /**
   * The part of a book's sentence about one face (0.65.0, the audit: telling a tie posted the whole Relationships sentence,
   * secrets and all): the clause between commas that names it, without a dangling "and"; a sentence of one clause, or one
   * that never names it, as it is.
   */
  L.tieClause = (sentence, { names = [] } = {}) => {
    const s = String(sentence ?? "").trim();
    const parts = s.split(/[,;]\s*/).map((p) => p.trim().replace(/^(and|but|or)\s+/i, "").replace(/\s+(and|but|or)$/i, "").replace(/[.!]+$/, "").trim()).filter(Boolean);
    if (parts.length < 2) return s;
    const wanted = names.map((n) => String(n ?? "").trim().toLowerCase()).filter((n) => n.length >= 3);
    return parts.find((p) => wanted.some((n) => p.toLowerCase().includes(n))) ?? s;
  };
  /** The line a told tie leaves on both pages and at the table: its words; with none, its kind; with neither, plainly. */
  L.tieToldLine = (record, tie, { t = (k) => k } = {}) => {
    const nameOf = (k) => record?.subjects?.[k]?.name ?? k;
    const words = String(tie?.label ?? "").trim() ? L.maskLabel(record, tie.label) : tie?.bond ? t(`LOREKEEPER.Bond.${tie.bond}`) : "";
    return words ? t("LOREKEEPER.Befell.TieRevealed", { a: nameOf(tie.a), b: nameOf(tie.b), label: words }) : t("LOREKEEPER.Befell.TieRevealedBare", { a: nameOf(tie.a), b: nameOf(tie.b) });
  };

  L.confirmTie = (record, { a, b, label = "", source = "relationships", at = new Date().toISOString(), bond = "", from = null, words: given = null } = {}) => {
    const next = clone(record);
    next.ties ??= [];
    const key = L.tieKey(a, b);
    if (next.ties.some((x) => L.tieKey(x.a, x.b) === key)) return next;
    const kind = L.BOND_KINDS.includes(bond) ? { bond, ...(bond === "sworn" && (from === a || from === b) ? { from } : {}) } : {};
    // Only the part of the book's sentence about the other face (0.65.0); the whole sentence kept for the GM as `book`.
    const full = String(label ?? ""), other = next.subjects?.[b];
    // Words the GM chose (0.81.0), else the clause about the other face.
    const words = String(given ?? "").trim() || (full ? L.tieClause(full, { names: other ? [other.name, other.mask?.realName, ...(other.names ?? [])].filter(Boolean) : [] }) : "");
    next.ties.push({ ...pairOf(a, b), kind: "bond", ...kind, label: words, ...(words !== full ? { book: full } : {}), revealed: false, source, at });
    next.tiesDismissed = (next.tiesDismissed ?? []).filter((k) => k !== key);
    return next;
  };

  /** A tie's kind changed by the GM; "sworn to" keeps the way it runs. An unknown kind changes nothing; "" clears it. */
  L.setTieBond = (record, a, b, { bond = "", from = undefined } = {}) => {
    if (bond !== "" && !L.BOND_KINDS.includes(bond)) return record;
    const key = L.tieKey(a, b);
    if (!(record?.ties ?? []).some((x) => L.tieKey(x.a, x.b) === key)) return record;
    const next = clone(record);
    const tie = next.ties.find((x) => L.tieKey(x.a, x.b) === key);
    if (bond) tie.bond = bond; else delete tie.bond;
    // The way it runs stays unless one is given (0.62.0: any kind runs one way; review: the Faces panel's kind wiped a way drawn on the Web).
    if (from === tie.a || from === tie.b) tie.from = from;
    return next;
  };

  /**
   * Every suggestion for every face at once (0.52.0): the ties each face's Relationships text suggests, a pair once
   * however many profiles name it, with its kind guessed, and the factions each profile names. `textsFor(key)` gives
   * a face's { relationships, all } texts (the world reads them from the Dramatis Personae).
   */
  L.tieReviewModel = (record, { textsFor = () => null } = {}) => {
    const rows = [];
    const pairs = new Map();
    const nameOf = (k) => { const e = record?.subjects?.[k]; return e ? (e.mask?.realName || e.name) : k; };
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      if (!e || e.extra || !["People", "Beasts"].includes(e.kind ?? "People")) continue;
      const texts = textsFor(key) ?? null;
      if (!texts) continue;
      const proposals = L.proposeTies(record, key, texts.relationships ?? "").filter((p) => record.subjects[p.b] && !record.subjects[p.b].extra);
      // Each sentence read once, so a list shares its head's kind (bondKindsIn).
      const guesses = {};
      for (const label of new Set(proposals.map((p) => p.label))) {
        const inIt = proposals.filter((p) => p.label === label);
        const got = L.bondKindsIn(label, inIt.map((p) => ({ key: p.b, names: L.faceNames(record.subjects[p.b]) })), { self: L.faceNames(e) });
        for (const p of inIt) guesses[`${label}|${p.b}`] = got[p.b] ?? { bond: "", from: null };
      }
      for (const p of proposals) {
        const guess = guesses[`${p.label}|${p.b}`];
        const from = guess.from === "self" ? key : guess.from === "other" ? p.b : null;
        const tk = L.tieKey(key, p.b);
        const was = pairs.get(tk);
        if (was) { if (!was.bond && guess.bond) Object.assign(was, { bond: guess.bond, from, label: p.label }); continue; }
        const row = { type: "tie", a: key, b: p.b, aName: nameOf(key), bName: nameOf(p.b), label: p.label, bond: guess.bond, from };
        pairs.set(tk, row);
        rows.push(row);
      }
      if (typeof L.proposeFactions === "function") {
        for (const f of L.proposeFactions(record, key, `${texts.relationships ?? ""} ${texts.all ?? ""}`)) {
          const fac = (record.factions ?? []).find((x) => x.id === f.faction);
          if (fac) rows.push({ type: "faction", key, name: nameOf(key), faction: { id: fac.id, name: fac.name, colour: fac.colour, ink: L.factionInk?.(fac.colour) ?? "dark", shown: !!(fac.shown || fac.known) }, label: f.label, score: f.score ?? null });
        }
      }
    }
    return rows;
  };

  /** The kind of bond a few words speak of, or "" (for the factions: "an enemy of the Order" is no member). */
  L.bondWordKind = (words) => classify(words)?.bond ?? "";

  /** The kinds to pick for a pair, sworn either way round, the current one selected. */
  L.bondOptions = ({ a, b, aName, bName, bond = "", from = null, t = (k) => k, current = null } = {}) => {
    const now = current ?? (bond === "sworn" && from ? `sworn:${from}` : bond ?? "");
    // An oath with no way yet (drawn on the Web) shows as sworn (review: it showed as no kind).
    const plainOath = now === "sworn" ? [{ value: "sworn", label: t("LOREKEEPER.Bond.sworn") }] : [];
    return [{ value: "", label: t("LOREKEEPER.Bond.none") }, ...L.BOND_KINDS.flatMap((k) => (k === "sworn"
      ? [...plainOath, { value: `sworn:${a}`, label: t("LOREKEEPER.Bond.SwornTo", { a: aName, b: bName }) }, { value: `sworn:${b}`, label: t("LOREKEEPER.Bond.SwornTo", { a: bName, b: aName }) }]
      : [{ value: k, label: t(`LOREKEEPER.Bond.${k}`) }]))].map((o) => ({ ...o, selected: o.value === now }));
  };

  /** A suggestion still undecided in this record: decided since the list was read, it is not confirmed again (review). */
  L.suggestionOpen = (record, row) => {
    if (row?.type === "tie") { const k = L.tieKey(row.a, row.b); return !!record?.subjects?.[row.a] && !!record?.subjects?.[row.b] && !(record.ties ?? []).some((x) => L.tieKey(x.a, x.b) === k) && !(record.tiesDismissed ?? []).includes(k); }
    if (row?.type === "faction") { const e = record?.subjects?.[row.key]; return !!e && (record.factions ?? []).some((f) => f.id === row.faction?.id) && !(e.factions ?? []).includes(row.faction.id) && !(record.factionsDismissed ?? []).includes(`${row.key}|${row.faction.id}`); }
    return false;
  };

  /** Suggestions confirmed into one record, each with the kind chosen for it (one save for Confirm all, review). */
  L.applySuggestions = (record, rows, choices = {}) => {
    let next = record;
    for (const r of rows ?? []) {
      if (!L.suggestionOpen(next, r)) continue;
      if (r.type === "tie") {
        const pick = L.parseBondChoice(choices[r.id] ?? (r.bond === "sworn" && r.from ? `sworn:${r.from}` : r.bond ?? ""));
        // Short words from the start (0.81.0), the book's sentence kept for the GM.
        next = L.confirmTie(next, { a: r.a, b: r.b, label: r.label, bond: pick.bond, from: pick.from, words: L.shortTieWords(next, { a: r.a, b: r.b, bond: pick.bond, from: pick.from, sentence: r.label }) || null });
      } else next = L.confirmFactionSuggestion(next, r.key, r.faction.id);
    }
    return next;
  };

  /** A kind picked in the review: "sworn:Actor.x" is sworn to, with x the one who serves. */
  L.parseBondChoice = (value) => {
    const v = String(value ?? "");
    if (v.startsWith("sworn:")) return { bond: "sworn", from: v.slice(6) || null };
    return { bond: L.BOND_KINDS.includes(v) ? v : "", from: null };
  };

  /**
   * The review window's rows (0.52.0): each tie with the kinds to pick from, sworn either
   * way round, the guess selected; the counts the filters show; only the rows the filter keeps.
   */
  L.tieReviewView = (rows, { filter = "all", t = (k) => k, choices = {}, face = null } = {}) => {
    // Opened on one face from its hover card (0.58.0): only the rows about them, counted so.
    const all = (rows ?? []).filter((r) => !face || (r.type === "tie" ? r.a === face || r.b === face : r.key === face));
    const counts = { all: all.length, ties: all.filter((r) => r.type === "tie").length, factions: all.filter((r) => r.type === "faction").length };
    const kept = all.filter((r) => filter === "all" || (filter === "ties" ? r.type === "tie" : r.type === "faction"));
    const view = kept.map((r) => {
      if (r.type !== "tie") return { ...r, id: `faction:${r.key}|${r.faction.id}` };
      const id = `tie:${r.a}|${r.b}`;
      return { ...r, id, options: L.bondOptions({ a: r.a, b: r.b, aName: r.aName, bName: r.bName, bond: r.bond, from: r.from, t, current: choices[id] ?? null }) };
    });
    return { rows: view, counts };
  };

  /**
   * The list split (0.55.0): the clear suggestions first, then those whose sentence only names the
   * faction (score 0), to read before confirming. A tie has no score: it is clear.
   */
  L.reviewSplit = (rows) => ({ clear: (rows ?? []).filter((r) => r.type !== "faction" || r.score !== 0), named: (rows ?? []).filter((r) => r.type === "faction" && r.score === 0) });

  L.dismissTie = (record, a, b) => {
    const next = clone(record);
    const key = L.tieKey(a, b);
    next.ties = (next.ties ?? []).filter((x) => L.tieKey(x.a, x.b) !== key);
    next.tiesDismissed = [...new Set([...(next.tiesDismissed ?? []), key])];
    return next;
  };

  // ---- The quick cut (0.67.0) ----
  /** A tie cut at once: gone, its pair no longer suggested; with what Undo needs (the tie as it was, and whether the pair was dismissed before). */
  L.cutTie = (record, a, b) => {
    const key = L.tieKey(a, b);
    const ties = (record?.ties ?? []).filter((x) => L.tieKey(x.a, x.b) === key);
    if (!ties.length) return { record, undo: null };
    // Every tie the pair has (review: a merge can keep two, and the cut takes both).
    return { record: L.dismissTie(record, a, b), undo: { kind: "tie", tie: clone(ties[0]), ties: clone(ties), dismissed: (record.tiesDismissed ?? []).includes(key) } };
  };
  /** Undo of a cut: the tie back as it was and its pair suggested again; a tie made for the pair since then wins. */
  L.uncutTie = (record, undo) => {
    if (!undo?.tie) return record;
    const key = L.tieKey(undo.tie.a, undo.tie.b);
    if ((record?.ties ?? []).some((x) => L.tieKey(x.a, x.b) === key)) return record;
    // Never a tie to a face gone since the cut (review: a merge or a removal within the ten seconds).
    if (!record?.subjects?.[undo.tie.a] || !record.subjects[undo.tie.b]) return record;
    const next = clone(record);
    next.ties = [...(next.ties ?? []), ...clone(undo.ties ?? [undo.tie])];
    if (!undo.dismissed) next.tiesDismissed = (next.tiesDismissed ?? []).filter((k) => k !== key);
    return next;
  };
  /** A met-together thread hidden on the Web for one pair; the meetings stay. */
  L.hideMet = (record, a, b) => {
    const key = L.tieKey(a, b);
    if ((record?.metHidden ?? []).includes(key)) return record;
    const next = clone(record);
    next.metHidden = [...(next.metHidden ?? []), key];
    return next;
  };
  L.unhideMet = (record, a, b) => {
    const key = L.tieKey(a, b);
    if (!(record?.metHidden ?? []).includes(key)) return record;
    const next = clone(record);
    next.metHidden = next.metHidden.filter((k) => k !== key);
    return next;
  };

  // ---- The GM's own ties (0.62.0, the Web redrawn: ) ----
  // A tie drawn on the Web or added from the ledger: its kind, its words, which way it runs (both, or one way for any
  // kind, not only an oath) and whether the players know it. The Faces panel and Ties and factions keep setTieBond, whose
  // one choice pairs "sworn to" with its way.
  // Long enough for a whole Relationships sentence a book confirmed (review: 155 run past 160, and an edit cut them); a thread shows them trimmed.
  const TIE_WORDS_MAX = 600;
  const tidyWords = (s) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, TIE_WORDS_MAX);
  /** A tie the GM makes between two faces in the record; a pair that has one keeps it, and a pair once forgotten is a tie again. */
  L.makeTie = (record, { a, b, bond = "", label = "", from = null } = {}) => {
    if (!record?.subjects?.[a] || !record.subjects[b] || a === b) return record;
    const key = L.tieKey(a, b);
    if ((record.ties ?? []).some((x) => L.tieKey(x.a, x.b) === key)) return record;
    const next = clone(record);
    next.ties ??= [];
    next.ties.push({ ...pairOf(a, b), kind: "bond", ...(L.BOND_KINDS.includes(bond) ? { bond } : {}), ...(from === a || from === b ? { from } : {}), label: tidyWords(label), revealed: false, source: "gm", at: new Date().toISOString() });
    next.tiesDismissed = (next.tiesDismissed ?? []).filter((k) => k !== key);
    return next;
  };
  /**
   * A tie changed in the GM's words: only what is given. `bond` one of the kinds or "" (none yet); `label` its words; `from`
   * the face it runs from, or null for both ways. A kind it does not know, or a way that is neither face, changes nothing.
   */
  L.editTie = (record, a, b, { bond, label, from } = {}) => {
    const key = L.tieKey(a, b);
    const at = (record?.ties ?? []).findIndex((x) => L.tieKey(x.a, x.b) === key);
    if (at < 0) return record;
    if (bond !== undefined && bond !== "" && !L.BOND_KINDS.includes(bond)) return record;
    if (from !== undefined && from !== null && from !== a && from !== b) return record;
    const next = clone(record);
    const tie = next.ties[at];
    if (bond !== undefined) { if (bond) tie.bond = bond; else delete tie.bond; }
    if (label !== undefined) tie.label = tidyWords(label);
    if (from !== undefined) { if (from) tie.from = from; else delete tie.from; }
    return next;
  };
  /** The players' pages stop naming the tie; What befell keeps the line that once told them. */
  L.hideTie = (record, a, b) => {
    const key = L.tieKey(a, b);
    const at = (record?.ties ?? []).findIndex((x) => L.tieKey(x.a, x.b) === key);
    if (at < 0 || !record.ties[at].revealed) return record;
    const next = clone(record);
    next.ties[at].revealed = false;
    return next;
  };

  /** The players may now see the thread; both faces remember the day. A tie already revealed, or none, changes nothing. */
  L.revealTie = (record, a, b, { t = (k) => k, stamp = {} } = {}) => {
    const key = L.tieKey(a, b);
    const tie = (record?.ties ?? []).find((x) => L.tieKey(x.a, x.b) === key);
    if (!tie || tie.revealed || !L.canRevealTie(record, a, b)) return clone(record);
    let next = clone(record);
    const told = next.ties.find((x) => L.tieKey(x.a, x.b) === key);
    told.revealed = true;
    // When the party learned it (0.96.0): a player's People marks it new since the last session.
    told.revealedAt = stamp.at ?? new Date().toISOString();
    // The line lands on the players' pages: shown names only, and the label with every masked name hidden.
    const line = { text: L.tieToldLine(next, tie, { t }), at: stamp.at ?? null, gameDate: stamp.gameDate ?? null, by: "gm" };
    for (const k of [tie.a, tie.b]) if (next.subjects[k]) next = L.addBefellEntry(next, { key: k }, line);
    return next;
  };

  /** Met together (one scene within the hour, or one combat) and same chapter, each pair once per kind, extras never. */
  L.derivedTies = (record) => {
    const faces = Object.entries(record?.subjects ?? {}).filter(([, e]) => !e.extra && ["People", "Beasts"].includes(e.kind ?? "People"));
    const out = [];
    const seen = new Set();
    const add = (kind, a, b) => { const k = `${kind}:${L.tieKey(a, b)}`; if (!seen.has(k)) { seen.add(k); out.push({ ...pairOf(a, b), kind }); } };
    const meetingsOf = (e) => e.met?.meetings ?? [];
    for (let i = 0; i < faces.length; i += 1) for (let j = i + 1; j < faces.length; j += 1) {
      const [ka, ea] = faces[i]; const [kb, eb] = faces[j];
      if (ea.chapter && ea.chapter === eb.chapter) add("chapter", ka, kb);
      const together = meetingsOf(ea).some((m) => meetingsOf(eb).some((n) =>
        (m.combatId && m.combatId === n.combatId) || (m.sceneId && m.sceneId === n.sceneId && Math.abs(Date.parse(m.at) - Date.parse(n.at)) < HOUR_MS)));
      if (together) add("met", ka, kb);
    }
    return out;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/ties.js");
