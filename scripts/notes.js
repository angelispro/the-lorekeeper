globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The party's side of things (0.68.0): how each
// face feels about each player character, with the note that moved it; the
// notes the players share on faces and factions; how each faction stands
// with the party and what the party knows of the ties between factions; and
// reading the GM's session notes into proposed changes. Pure: notes-world.js
// does the world side.
(() => {
  const L = globalThis.Lorekeeper;
  const clone = (o) => structuredClone(o);
  const newId = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const clamp = (n) => Math.max(-2, Math.min(2, Math.round(Number(n) || 0)));
  const clean = (s, max = 500) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  const timeOf = (at) => { const n = Date.parse(at ?? ""); return Number.isFinite(n) ? n : 0; };
  const WORDS = ["hostile", "wary", "neutral", "warm", "devoted"];
  const word = (n) => WORDS[clamp(n) + 2];

  // ---- how a face feels about each character ----

  /** A face's feeling toward one player character, on the standing's five steps (-2 hostile to 2 devoted); neutral when never set. */
  L.feelingOf = (entry, charId) => clamp(entry?.feelings?.[charId]?.level ?? 0);

  /** The level a log of changes comes to, step by step and held to the five steps on the way, as it was built. */
  const replay = (log) => (log ?? []).reduce((lvl, x) => clamp(lvl + (Number(x.to) - Number(x.from) || 0)), 0);

  /**
   * One change to how a face feels about a character: by `delta` steps or to `level`, with the note that moved it (what
   * the character did). A change with no move and no note changes nothing. `hidden` keeps the note from the players.
   */
  L.applyFeeling = (record, key, charId, { delta = 0, level = null, note = "", at = new Date().toISOString(), gameDate = null, by = null, hidden = false, refs = null } = {}) => {
    const e = record?.subjects?.[key];
    if (!e || !charId) return record;
    const from = L.feelingOf(e, charId);
    const to = level === null || level === undefined ? clamp(from + (Number(delta) || 0)) : clamp(level);
    const text = clean(note, 400);
    if (to === from && !text) return record;
    const next = clone(record);
    const f = next.subjects[key];
    f.feelings ??= {};
    const row = (f.feelings[charId] ??= { level: 0, log: [] });
    row.level = to;
    // The notes lines it came from (1.19.0), so a second read of the same file never offers it again.
    row.log = [...(row.log ?? []), { id: newId("f"), from, to, note: text, at, gameDate, by, hidden: !!hidden, ...(refs?.length ? { refs: [...refs] } : {}) }];
    return next;
  };
  /** A note on a change shown to the players or kept from them. */
  L.setFeelingHidden = (record, key, charId, id, hidden) => {
    const x = record?.subjects?.[key]?.feelings?.[charId]?.log?.find((l) => l.id === id);
    if (!x || !!x.hidden === !!hidden) return record;
    const next = clone(record);
    next.subjects[key].feelings[charId].log.find((l) => l.id === id).hidden = !!hidden;
    return next;
  };
  /** A change taken back: gone from the log, and the feeling as the remaining changes make it. */
  L.removeFeelingLine = (record, key, charId, id) => {
    const row = record?.subjects?.[key]?.feelings?.[charId];
    if (!row?.log?.some((l) => l.id === id)) return record;
    const next = clone(record);
    const r = next.subjects[key].feelings[charId];
    r.log = r.log.filter((l) => l.id !== id);
    r.level = replay(r.log);
    if (!r.log.length) delete next.subjects[key].feelings[charId];
    return next;
  };

  /**
   * The rows a dossier shows (0.68.0): for a player, only their own characters, each with its word and the
   * last note they may read; for the GM, every character with every change (hidden ones marked).
   * @param {Array<{id:string,name:string}>} characters  the party's player characters
   */
  L.feelingRows = (entry, characters = [], { isGM = false, mine = [], t = (k) => k } = {}) => (characters ?? [])
    .filter((c) => isGM || mine.includes(c.id))
    .map((c) => {
      const v = L.feelingOf(entry, c.id);
      const log = [...(entry?.feelings?.[c.id]?.log ?? [])].filter((l) => isGM || !l.hidden);
      const last = [...log].reverse().find((l) => l.note);
      return { id: c.id, name: c.name, short: String(c.name ?? "").split(/\s+/)[0] || c.name, value: v, word: word(v), label: t(`LOREKEEPER.Standing.${word(v)}`), pips: [-2, -1, 0, 1, 2].map((s) => s <= v),
        why: last?.note ?? "", lines: isGM ? log.slice().reverse().map((l) => ({ id: l.id, note: l.note, from: word(l.from), to: word(l.to), hidden: !!l.hidden, at: l.at })) : [] };
    });

  // ---- notes the party shares ----

  const aboutOk = (a) => a && ((a.kind === "face" && a.key) || (a.kind === "faction" && a.id));
  const sameAbout = (a, b) => a?.kind === b?.kind && (a.kind === "face" ? a.key === b.key : a.id === b.id);
  /** A note for the whole party, on a face or a faction, with who wrote it. */
  L.addPartyNote = (record, { about, text, by = null, at = new Date().toISOString(), gameDate = null } = {}) => {
    const words = clean(text);
    if (!words || !aboutOk(about)) return record;
    if (about.kind === "face" && !record?.subjects?.[about.key]) return record;
    if (about.kind === "faction" && !(record?.factions ?? []).some((f) => f.id === about.id)) return record;
    const next = clone(record);
    next.partyNotes = [...(next.partyNotes ?? []), { id: newId("n"), about: about.kind === "face" ? { kind: "face", key: about.key } : { kind: "faction", id: about.id }, text: words, by, at, gameDate }];
    return next;
  };
  /** A note taken down: by the one who wrote it, or by the GM. */
  L.removePartyNote = (record, id, { by = null, isGM = false } = {}) => {
    const n = (record?.partyNotes ?? []).find((x) => x.id === id);
    if (!n || !(isGM || (by && n.by === by))) return record;
    const next = clone(record);
    next.partyNotes = next.partyNotes.filter((x) => x.id !== id);
    return next;
  };
  /** The notes on one face or faction, newest first. */
  L.partyNotesAbout = (record, about) => (record?.partyNotes ?? []).filter((n) => sameAbout(n.about, about)).sort((a, b) => timeOf(b.at) - timeOf(a.at));

  /** Whether a viewer may read notes on this face or faction: the GM always; a player a face they may view, a faction they know. */
  L.noteSubjectSeen = (record, about, { isGM = false, viewerId = null } = {}) => {
    if (isGM) return true;
    if (about?.kind === "face") { const e = record?.subjects?.[about.key]; return !!e && !e.extra && (L.mayView ? L.mayView(e, viewerId) : L.isPlayerVisible(e)); }
    if (about?.kind === "faction") { const f = (record?.factions ?? []).find((x) => x.id === about.id); return !!f && (typeof L.factionKnown !== "function" || L.factionKnown(record, f, viewerId)); }
    return false;
  };
  /** What a note is about, as this viewer names it (a masked face by its alias). */
  const aboutName = (record, about, isGM) => {
    if (about?.kind === "faction") return (record?.factions ?? []).find((x) => x.id === about.id)?.name ?? "";
    const e = record?.subjects?.[about?.key];
    return e ? (isGM ? (e.mask?.realName || e.name) : e.name) : "";
  };

  /**
   * The notes a viewer reads, newest first, each with its writer and what it is about; `about` keeps one face's or faction's.
   * The viewer's own may be taken down (and every one by the GM).
   */
  L.notesModel = (record, { isGM = false, viewerId = null, about = null, userName = (id) => id ?? "", when = () => "", limit = null } = {}) => {
    const list = (record?.partyNotes ?? [])
      .filter((n) => (!about || sameAbout(n.about, about)) && L.noteSubjectSeen(record, n.about, { isGM, viewerId }))
      .sort((a, b) => timeOf(b.at) - timeOf(a.at))
      .map((n) => ({ id: n.id, text: n.text, by: userName(n.by) || "", when: when(n), about: aboutName(record, n.about, isGM), aboutKind: n.about.kind, aboutKey: n.about.key ?? null, aboutId: n.about.id ?? null,
        canRemove: isGM || (!!viewerId && n.by === viewerId) }));
    return limit ? list.slice(0, limit) : list;
  };

  // ---- the factions and the party ----

  /** How a faction stands with the party, on the same five steps. */
  L.factionStanding = (f) => clamp(f?.standing ?? 0);
  L.setFactionStanding = (record, id, n, { at = new Date().toISOString() } = {}) => {
    const i = (record?.factions ?? []).findIndex((f) => f.id === id);
    if (i < 0 || L.factionStanding(record.factions[i]) === clamp(n)) return record;
    const next = clone(record);
    next.factions[i].standing = clamp(n);
    next.factions[i].standingAt = at;
    return next;
  };

  /**
   * The Factions view's picture (0.68.0): every faction this viewer knows, its standing with the party, and
   * the ties between two of them they know (a hidden one only for the GM, dashed).
   */
  L.factionRelationsModel = (record, { isGM = false, viewerId = null, t = (k) => k } = {}) => {
    const factions = (record?.factions ?? []).filter((f) => isGM || (typeof L.factionKnown !== "function" || L.factionKnown(record, f, viewerId)))
      .map((f) => { const v = L.factionStanding(f); return { id: f.id, name: f.name, colour: f.colour ?? "#d4b25f", standing: v, word: word(v), label: t(`LOREKEEPER.Standing.${word(v)}`),
        hidden: isGM && typeof L.factionKnown === "function" && !L.factionKnown(record, f, null) }; });
    const ids = new Set(factions.map((f) => f.id));
    const ties = (record?.feuds ?? []).filter((x) => ids.has(x.a) && ids.has(x.b) && (isGM || (typeof L.feudSeen !== "function" || L.feudSeen(x, viewerId))))
      .map((x) => ({ id: x.id, a: x.a, b: x.b, bond: x.bond ?? "enemy", label: t(`LOREKEEPER.Feud.${x.bond ?? "enemy"}`), dashed: isGM && !x.shown }));
    return { factions, ties, empty: !factions.length };
  };

  const BOND_COLOUR = { ally: "#8fcf9a", enemy: "#e07870", rival: "#e0a85a", sworn: "#d4b25f" };
  const RING = { hostile: "#e07870", wary: "#e0a85a", neutral: "#b9a786", warm: "#8fcf9a", devoted: "#d4b25f" };
  /**
   * The factions drawn as banners round a ring, threads between those the party knows are tied: green allied, red at feud,
   * amber rivals, gold sworn; each banner's ring the faction's standing with the party. SVG, every name escaped.
   */
  L.factionRelationsSvg = (model, { t = (k) => k } = {}) => {
    const fs = model?.factions ?? [];
    if (!fs.length) return "";
    const n = fs.length, W = 420, H = n <= 2 ? 170 : 300, cx = W / 2, cy = H / 2, R = n <= 2 ? 110 : Math.min(150, 70 + n * 9), r = 24;
    // One in the middle, two side by side (0.69.2, found on a player's screen: two shared one spot), more round a ring.
    const pos = new Map(fs.map((f, i) => { const a = -Math.PI / 2 + (2 * Math.PI * i) / n; return [f.id, n === 1 ? [cx, cy] : n === 2 ? [cx + (i ? 1 : -1) * R * 0.9, cy] : [cx + R * Math.cos(a) * 1.25, cy + R * 0.72 * Math.sin(a)]]; }));
    const esc = (s) => L.escape(s);
    const lines = (model.ties ?? []).map((x) => { const [x1, y1] = pos.get(x.a), [x2, y2] = pos.get(x.b);
      return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${BOND_COLOUR[x.bond] ?? BOND_COLOUR.enemy}" stroke-width="2.5"${x.dashed ? ' stroke-dasharray="6 5"' : ""}><title>${esc(x.label)}</title></line>`; }).join("");
    const banners = fs.map((f) => { const [x, y] = pos.get(f.id); const short = f.name.length > 16 ? `${f.name.slice(0, 15)}…` : f.name;
      return `<g class="lk-fr-banner${f.hidden ? " lk-fr-hidden" : ""}" data-id="${esc(f.id)}"><title>${esc(f.name)}: ${esc(f.label)}</title><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${esc(f.colour)}" fill-opacity="0.22" stroke="${RING[f.word]}" stroke-width="3.5"${f.hidden ? ' stroke-dasharray="4 3"' : ""}></circle>`
        + `<text x="${x.toFixed(1)}" y="${(y + r + 14).toFixed(1)}" text-anchor="middle">${esc(short)}</text></g>`; }).join("");
    return `<svg class="lk-fr-svg" viewBox="0 0 ${W} ${H + 16}" role="img" aria-label="${esc(t("LOREKEEPER.Relations.Aria"))}">${lines}${banners}</svg>`;
  };

  /**
   * The top of the Factions view (0.68.0): the banners and their ties, how each faction stands with the
   * party (the GM nudges it), and the party's notebook beside it with a box to note a faction. HTML, every word escaped.
   */
  L.factionRelationsPanelHtml = (model, notes = [], { isGM = false, t = (k) => k } = {}) => {
    const esc = (x) => L.escape(x);
    if (model?.empty && !notes.length) return `<section class="lk-fr lk-fr-empty"><p class="lk-muted">${esc(t("LOREKEEPER.Relations.Empty"))}</p></section>`;
    const key = ["ally", "enemy", "rival", "sworn"].filter((b) => (model.ties ?? []).some((x) => x.bond === b)).map((b) => `<li><span class="lk-fr-key-line lk-fr-${b}"></span> ${esc(t(`LOREKEEPER.Feud.${b}`))}</li>`).join("");
    const list = (model.factions ?? []).map((f) => `<li class="lk-fr-row${f.hidden ? " lk-fac-secret" : ""}"><span class="lk-fac-pill" style="--fac: ${esc(f.colour)}">${esc(f.name)}</span>`
      + `<span class="lk-standing lk-standing-${f.word}">${esc(f.label)}</span>`
      + (isGM ? `<button type="button" class="lk-link-button" data-action="factionColder" data-id="${esc(f.id)}" title="${esc(t("LOREKEEPER.Standing.Colder"))}" aria-label="${esc(t("LOREKEEPER.Standing.Colder"))}"><i class="fa-solid fa-minus"></i></button><button type="button" class="lk-link-button" data-action="factionWarmer" data-id="${esc(f.id)}" title="${esc(t("LOREKEEPER.Standing.Warmer"))}" aria-label="${esc(t("LOREKEEPER.Standing.Warmer"))}"><i class="fa-solid fa-plus"></i></button>` : "") + `</li>`).join("");
    const book = notes.map((n) => `<div class="lk-pnote"><p>${esc(n.text)}</p><span class="lk-muted"><b>${esc(n.by)}</b>${n.about ? ` · ${esc(t("LOREKEEPER.PartyNotes.On", { name: n.about }))}` : ""}${n.when ? ` · ${esc(n.when)}` : ""}`
      + (n.canRemove ? ` <button type="button" class="lk-link-button lk-pnote-away" data-action="removeNote" data-id="${esc(n.id)}" title="${esc(t("LOREKEEPER.PartyNotes.Remove"))}" aria-label="${esc(t("LOREKEEPER.PartyNotes.Remove"))}"><i class="fa-solid fa-xmark"></i></button>` : "") + `</span></div>`).join("");
    const pick = (model.factions ?? []).filter((f) => !f.hidden).map((f) => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join("");
    return `<section class="lk-fr"><div class="lk-fr-main"><h4>${esc(t("LOREKEEPER.Relations.Title"))}</h4>${L.factionRelationsSvg(model, { t })}`
      + `<ul class="lk-fr-key">${key}<li><span class="lk-fr-key-ring"></span> ${esc(t("LOREKEEPER.Relations.KeyRing"))}</li>${isGM ? `<li><span class="lk-fr-key-line lk-fr-dashed"></span> ${esc(t("LOREKEEPER.Relations.KeyHidden"))}</li>` : ""}</ul>`
      + `<ul class="lk-fr-list">${list}</ul></div>`
      + `<aside class="lk-fr-notebook"><h4>${esc(t("LOREKEEPER.PartyNotes.Notebook"))}</h4>${book || `<p class="lk-muted">${esc(t("LOREKEEPER.PartyNotes.NoneYet"))}</p>`}`
      + (pick ? `<div class="lk-pnote-add"><select class="lk-fr-note-on" aria-label="${esc(t("LOREKEEPER.PartyNotes.About"))}">${pick}</select><input type="text" class="lk-fr-note" maxlength="500" placeholder="${esc(t("LOREKEEPER.PartyNotes.FactionHint"))}" /><button type="button" data-action="addFactionNote"><i class="fa-solid fa-feather"></i> ${esc(t("LOREKEEPER.PartyNotes.Add"))}</button></div>` : "")
      + `</aside></section>`;
  };

  // ---- reading the GM's session notes ----

  /**
   * The words that suggest which way a line moves a face (the GM, 0.68.0: the GM confirms every one). Never "warned" (0.69.1,
   * the GM: a warning can be care or a threat, so such a line comes in unticked to be judged).
   */
  L.NOTE_WORDS = Object.freeze({
    warm2: ["saved", "rescued", "healed", "freed", "avenged", "spared", "resurrected"],
    warm1: ["helped", "gift", "gifted", "gave", "thanked", "protected", "defended", "praised", "honoured", "honored", "shared", "carried", "paid", "bought", "befriended",
      "comforted", "apologised", "apologized", "respected", "toasted", "promised", "kept their word", "kept his word", "kept her word", "returned", "trusted", "supported", "aided", "fed"],
    cold1: ["insulted", "mocked", "laughed at", "lied", "refused", "ignored", "cheated", "scolded", "snubbed", "rude", "shoved", "angered", "offended", "bullied", "embarrassed",
      "intimidated", "threatened", "accused", "disrespected", "broke their word", "broke his word", "broke her word", "spat", "slapped", "taunted", "insulting"],
    cold2: ["betrayed", "killed", "murdered", "attacked", "stole", "robbed", "burned", "humiliated", "tortured", "kidnapped", "framed", "assaulted"]
  });
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const hasWord = (text, w) => new RegExp(`(?<![\\p{L}\\p{N}])${reEsc(w)}(?![\\p{L}\\p{N}])`, "iu").test(text);
  /** Which way a line leans: the strongest word found, warm or cold; 0 when it names none, or both ways (the GM decides). */
  L.noteLean = (text) => {
    const w = L.NOTE_WORDS;
    const warm = w.warm2.some((x) => hasWord(text, x)) ? 2 : w.warm1.some((x) => hasWord(text, x)) ? 1 : 0;
    const cold = w.cold2.some((x) => hasWord(text, x)) ? 2 : w.cold1.some((x) => hasWord(text, x)) ? 1 : 0;
    if (warm && cold) return 0;
    return warm ? warm : cold ? -cold : 0;
  };

  /**
   * A name only talked of, not met (0.73.0): the words just before it say so ("mentioned Boða",
   * "spoke of Hel", "a shrine to Luta", "dreamed of Fenrir"), up to three words between, none of them across a full stop.
   */
  const SPOKEN_OF = new RegExp(`(?<![\\p{L}])(?:spoke|speaks?|talk(?:s|ed)?|tales?|stor(?:y|ies)|legends?|rumou?rs?|dream(?:s|ed|t)?|visions?|heard|news|warn(?:ed|ing)|songs?|sagas?)`
    + ` (?:of|about)(?:\\s+[^\\s.!?;]+){0,3}?\\s*["“‘']?$|(?<![\\p{L}])(?:pray(?:s|ed)?|prayers?|temple|shrine|statue|altar|offering) (?:of|to)(?:\\s+[^\\s.!?;]+){0,3}?\\s*["“‘']?$`
    + `|(?<![\\p{L}])(?:mark|blessing|favou?r|worship|worshippers|followers|in the name) of(?:\\s+[^\\s.!?;]+){0,2}?\\s*["“‘']?$`, "iu");
  // A bare "mentioned" or "invoked" only with the name straight after it (or one word, never "to": "mentioned to Yrsa" is to her face).
  const SPOKEN_BARE = /(?<![\p{L}])(?:mention(?:s|ed|ing)?|invok(?:e|ed|ing)|cursed|praised the name of)(?:\s+(?!to\b)[^\s.!?;]+)?\s*["“‘']?$/iu;
  // Reported speech (0.76.0, found on the notes: "Earl explained ... the frost giant lord Jilrog"): a name after a telling verb
  // in its own sentence was told of, not met; one before it ("Jilrog explained") was there.
  const REPORTED = /(?<![\p{L}])(?:explain(?:ed|s)|told (?:them|the party|us|him|her|the group)|learn(?:ed|t)|deduc(?:ed|es)|according to|said that|says that|heard that|reported|revealed that|claim(?:ed|s)|believ(?:ed|es) that|suspect(?:ed|s) that|realized|realised)(?![\p{L}])/iu;
  L.spokenOf = (text, at) => { const s = String(text ?? ""), before = s.slice(Math.max(0, at - 60), at); return SPOKEN_OF.test(before) || SPOKEN_BARE.test(before) || REPORTED.test(s.slice(0, at)); };

  /**
   * Deeds in a line of notes (0.75.0: crits, natural 1s, killing blows and falls, "Both from notes and live in
   * play"): each cue credited to the character named nearest before it (none before, no deed: "max damage on a crit" is a rule).
   * A kill is in lower case ("the Halls of the Slain" is a place) and never passive ("was killed by the breath"); a fall is a drop
   * to 0 or near death, a death counted ("his 11th death"), or a character who died. One deed of a kind a line.
   */
  const DEED_CUES = [
    ["crit", /(?<![\p{L}-])(?:nat(?:ural)?\s*20s?|crit(?:ical)?(?:\s+hit)?s?|crit(?:ted|ting))(?![\p{L}])/giu, /\bon a crit/i],
    ["fumble", /(?<![\p{L}])(?:nat(?:ural)?\s*1s?|fumbl(?:e|ed|es))(?![\p{L}\p{N}])/giu, null],
    ["kill", /(?<![\p{L}])(?:killed|slew|slays|slain|(?:landed|dealt|struck|delivered|made) the (?:killing|final) blow|struck down|cut down|beheaded|finish(?:ed|es) (?:him|her|it|them) off)(?![\p{L}])/gu, /\b(?:was|were|been|be|is|are|you're|if)\s+(?:later\s+|then\s+|nearly\s+|almost\s+)?$/i],
    // "died" only of the character just before it ("Torvin died"; not "a skald who died", "should have died").
    ["fell", /(?<![\p{L}])(?:dropped to (?:0|zero|near-death)|went down|fell unconscious|knocked (?:out|unconscious)|\d+(?:st|nd|rd|th) death|died)(?![\p{L}])/giu, /\b(?:who|that|which|should have|would have|could have|must have|might have|believed)\s+$/i]
  ];
  /** Inside quotation marks: what someone said, not what happened. */
  const quoted = (s, at) => ((s.slice(0, at).match(/[“”"]/g) ?? []).length % 2) === 1;
  L.noteDeeds = (text, { chars = [], faces = [] } = {}) => {
    const out = [];
    const s = String(text ?? "");
    for (const [kind, re, not] of DEED_CUES) {
      for (const m of s.matchAll(re)) {
        if (not && not.test(s.slice(Math.max(0, m.index - 30), m.index + (kind === "crit" ? m[0].length : 0)))) continue;
        if (quoted(s, m.index)) continue;
        const by = [...chars].filter((c) => c.at < m.index).sort((a, b) => b.at - a.at)[0];
        if (!by) continue;
        if (m[0] === "died" && (m.index - (by.end ?? by.at) > 20 || /[,;:.!?()\u2014]/.test(s.slice(by.end ?? by.at, m.index)))) continue;
        // Whom a kill felled: a face named after it, else the few words after it.
        let target = null;
        if (kind === "kill") {
          const f = [...faces].filter((x) => x.at > m.index).sort((a, b) => a.at - b.at)[0];
          const words = s.slice(m.index + m[0].length).replace(/^\s*(?:off\s+)?/, "").split(/[.,;:!?(\u2014]/)[0].trim().split(/\s+/).slice(0, 6).join(" ");
          // A pronoun or "one" names no one ("killed him in the resulting clash", "killed one outright").
          target = f ? { key: f.id, name: null } : words && !/^(?:by|in|at|with|from|him|her|it|them|one|two|three|another|himself|herself)\b/i.test(words) ? { key: null, name: words } : null;
        }
        out.push({ kind, char: by.id, target, tally: kind === "fell" && /death$/i.test(m[0]) });
        break;
      }
    }
    return out;
  };

  /** The party, as notes say it without a name (0.72.0). */
  const PARTY = /(?<![\p{L}])(?:the (?:whole )?(?:party|group|crew|heroes|company)|everyone|all of us|we|us|our)(?![\p{L}])/iu;

  const TITLE = /^(?:jarl|king|queen|lord|lady|sir|dame|father|mother|sister|brother|baron|baroness|count|countess|captain|chief|elder|the|old|young|saint|doctor|dr|master|mistress|prince|princess)$/i;
  const plainName = (n) => n.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ð/g, "d").replace(/Ð/g, "D").replace(/þ/g, "th").replace(/Þ/g, "Th").replace(/æ/g, "ae").replace(/Æ/g, "Ae").replace(/ø/g, "o").replace(/Ø/g, "O");
  /** The names a face or character answers to in notes: the whole name, its parts before a comma, its first word if not a title. */
  L.noteNames = (names = []) => {
    const out = new Set();
    for (const raw of names) {
      const n = clean(raw, 120);
      if (!n) continue;
      out.add(n);
      const head = n.split(/,| of the | the /i)[0].trim();
      if (head.length >= 3) out.add(head);
      const words = head.split(/\s+/);
      const first = words.find((x) => !TITLE.test(x));
      if (first && first.length >= 3) out.add(first);
    }
    // Each also as written without its accents (1.19.0): "Boda" for Boða, "Thorir" for Þorir.
    for (const n of [...out]) { const plain = plainName(n); if (plain !== n) out.add(plain); }
    return [...out].sort((a, b) => b.length - a.length);
  };
  /**
   * The sentences of pasted notes, each with the line it began on. Hard-wrapped lines are joined back into their paragraph
   * first (found on the weekly recaps, wrapped at 80 columns); a bullet, a numbered line, a "Speaker [time]:" line,
   * an all-capitals heading or a rule starts a new one.
   */
  const NEW_BLOCK = /^\s*(?:[-*•]+\s|\d+[.)]\s|[^\s:][^:]{0,40}\[\d{1,2}:\d{2}(?::\d{2})?\s*[AP]M\]:|[A-Z0-9][A-Z0-9 ,'’&:!?()-]{5,}$|[=\-_]{5,}$)/;
  L.noteSentences = (text) => {
    const out = [];
    const blocks = [];
    let cur = null;
    // Each sentence knows the all-capitals heading it sits under (1.19.0: HOW THEY TOOK IT lines are never repeats).
    let section = "";
    String(text ?? "").replace(/\r\n?/g, "\n").split("\n").forEach((line, i) => {
      const body = line.trim();
      if (!body || /^[=\-_]{5,}$/.test(body)) { cur = null; return; }
      if (/^[A-Z0-9][A-Z0-9 ,'’&:!?()-]{5,}$/.test(body)) section = body;
      if (!cur || NEW_BLOCK.test(line)) { cur = { text: body, lineNo: i + 1, section }; blocks.push(cur); if (/^[A-Z0-9][A-Z0-9 ,'’&:!?()-]{5,}$/.test(body) || /:\s*$/.test(body)) cur = null; return; }
      cur.text += ` ${body}`;
      // A line ending in a colon heads what follows (0.74.0: "The party split:"), so it is its own paragraph.
      if (/:\s*$/.test(body)) cur = null;
    });
    for (const b of blocks) {
      const words = b.text.replace(/^\s*(?:[-*•]+|\d+[.)])\s*/, "").replace(/^[^\s:][^:]{0,40}\[\d{1,2}:\d{2}(?::\d{2})?\s*[AP]M\]:\s*/, "").trim();
      if (!words) continue;
      // A paragraph in brackets is a note about the table, not the story (0.74.0: "(A four-player session: ... Brannoc absent.)").
      const aside = /^\(/.test(words) && /\)\s*$/.test(words);
      for (const sn of words.split(/(?<=[.!?])\s+(?=["“(@]?[A-Z])/)) if (sn.trim()) out.push({ text: sn.trim(), lineNo: b.lineNo, ...(b.section ? { section: b.section } : {}), ...(aside ? { aside: true } : {}) });
    }
    return out;
  };

  /**
   * One file of notes as the reader takes it (0.69.0, the weekly Note Cat exports): a Note Cat recording gives its
   * title, its date (each change is stamped with it) and its Summary, with the transcript only when asked; a written recap
   * ("SESSION 7 -- August 19, 2026") its date and everything before its FULL TRANSCRIPT; anything else is read whole.
   */
  const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";
  const dateIn = (s) => { const m = new RegExp(`\\b(${MONTHS})\\s+(\\d{1,2}),?\\s+(\\d{4})`).exec(String(s ?? "")); if (!m) return null; const d = new Date(`${m[1]} ${m[2]}, ${m[3]} 20:00:00 UTC`); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
  /**
   * A recap's lists of names are no story (1.19.0, found reading the weekly recaps: "Izek Strazni (heard as Isaac, Izak)" was
   * read as Izek meeting the party): NOT IN THE DRAMATIS PERSONAE YET and SPELLINGS are left out of the body, up to the next
   * heading. SPELLINGS gives its "Name (heard as A, B)" lines back as other names for the reader.
   */
  // 1.59.0: ON THE TABLES (the night's table rolls, pasted from Sessions' Copy table rolls) is left out too: a rumour a
  // hero rolled is no deed between that hero and the face it names, and Lorekeeper already keeps the roll.
  const LIST_HEAD = /^\s*(?:NOT IN THE DRAMATIS PERSONAE(?: YET)?|SPELLINGS|ON THE TABLES)\s*:?\s*$/;
  const ANY_HEAD = /^\s*[A-Z0-9][A-Z0-9 ,'’&:!?()-]{5,}\s*$/;
  L.noteListsOut = (body) => {
    const keep = [], spellings = [];
    let skip = false, spell = false;
    for (const line of String(body ?? "").split("\n")) {
      if (LIST_HEAD.test(line)) { skip = true; spell = /SPELLINGS/.test(line); keep.push(""); continue; }
      if (skip && ANY_HEAD.test(line) && !/^\s*[=\-_]{5,}\s*$/.test(line)) { skip = false; spell = false; }
      if (!skip) { keep.push(line); continue; }
      keep.push("");
      const m = spell && /^\s*(?:[-*•]\s*)?(.+?)\s*\(\s*(?:heard|also|misheard)(?:\s+as)?\s*:?\s*([^)]+)\)\s*$/i.exec(line);
      if (m) spellings.push({ name: m[1].trim(), heard: m[2].split(/\s*(?:,|;|\bor\b)\s*/).map((x) => x.replace(/^["“']|["”']$/g, "").trim()).filter((x) => x.length >= 3) });
    }
    return { body: keep.join("\n"), spellings };
  };
  L.readNoteFile = (text, { name = "", transcript = false } = {}) => {
    const raw = String(text ?? "").replace(/\r\n?/g, "\n");
    const isCat = /^Recording Information\s*\n-{3,}/m.test(raw) && /^Summary\s*\n-{3,}/m.test(raw);
    if (isCat) {
      const title = (raw.match(/^\s*(.+)\n=+\s*\n/) ?? [])[1]?.trim() || name;
      const at = dateIn((raw.match(/^Date:\s*(.+)$/m) ?? [])[1]);
      const summary = (raw.split(/^Summary\s*\n-{3,}\s*\n/m)[1] ?? "").split(/^Transcript\s*\n-{3,}/m)[0];
      const heard = (raw.split(/^Transcript\s*\n-{3,}\s*\n/m)[1] ?? "").replace(/^\[.*\b(?:is present|has left|left|joined)\b.*\]\s*$/gm, "");
      const talk = transcript ? heard : "";
      // The transcript is always kept for what the table said of its dice (0.76.0); its sentences are read for names only when asked.
      return { kind: "notecat", label: title, at, body: [summary, talk].filter(Boolean).join("\n\n"), talk, heard };
    }
    const head = raw.slice(0, 1200);
    const at = /SESSION\s+\d+/i.test(head) ? dateIn(head) : null;
    const label = (head.match(/^\s*"([^"\n]{3,80})"\s*$/m) ?? [])[1] ?? (head.match(/^\s*(SESSION\s+\d+[^\n]*)$/mi) ?? [])[1]?.trim() ?? name;
    let body = transcript ? raw : raw.split(/^\s*FULL TRANSCRIPT\s*$/m)[0];
    // A recap's head (title, duration, who was there) is no event: read from after the rules that close it.
    if (at) { const lines = body.split("\n"); let cut = -1; for (let i = 0; i < Math.min(lines.length, 25); i += 1) if (/^\s*={5,}\s*$/.test(lines[i])) cut = i; if (cut >= 0) body = lines.slice(cut + 1).join("\n"); }
    const lists = L.noteListsOut(body);
    return { kind: at ? "recap" : "notes", label, at, body: lists.body, ...(lists.spellings.length ? { spellings: lists.spellings } : {}) };
  };

  /**
   * One file as the sources it holds (0.70.0, the GM: why can't it just take any file?): a campaign's whole notes, two or
   * more "SESSION n -- TITLE" headings (or with a long dash) each between rules, is one source a session, under its own
   * title (as the contents name it) and dated by its first "Date:" line, else its heading. The head and contents before the first session, a closing
   * tracker ("OPEN THREADS", "END OF ...") and each session's own head lines ("Date: ... Level: ...", "(Party: ...)") are left
   * out. Any other file is one source, as readNoteFile reads it.
   */
  const RULE = /^\s*[=\-_]{5,}\s*$/;
  const SESSION_HEAD = /^\s*SESSION\s+(\d+)\s*(?:\u2014|\u2013|--)\s*(\S.*?)\s*$/;
  const HEAD_LINE = /^\s*(?:\(Party:|Date:\s.*\bLevel:)/i;
  const titleCase = (s) => (/\p{Ll}/u.test(s) ? s : s.toLowerCase().replace(/(^|[\s("“-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()));
  L.readNoteFiles = (text, { name = "", transcript = false } = {}) => {
    const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
    const boxed = (i) => RULE.test(lines[i - 1] ?? "") && RULE.test(lines[i + 1] ?? "");
    const heads = lines.map((l, i) => { const m = boxed(i) && SESSION_HEAD.exec(l); return m ? { i, n: m[1], title: m[2] } : null; }).filter(Boolean);
    if (heads.length < 2) return [L.readNoteFile(text, { name, transcript })];
    const ends = lines.map((l, i) => (boxed(i) && /^\s*(?:OPEN THREADS|END OF)\b/i.test(l) ? i : -1)).filter((i) => i > heads[0].i);
    const contents = new Map(lines.slice(0, heads[0].i).map((l) => /^\s*Session\s+(\d+)\s*(?:\u2014|\u2013|--|:)\s*(\S.*?)\s*$/i.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
    return heads.map((h, k) => {
      const stop = Math.min(heads[k + 1]?.i ?? Infinity, ends.find((i) => i > h.i) ?? Infinity, lines.length + 1) - 1;
      const own = lines.slice(h.i + 2, stop);
      const at = dateIn(own.find((l) => /^\s*Date:\s/.test(l))) ?? dateIn(h.title);
      // A head line runs to the next blank line (a wrapped "Arc:" or party list is still head).
      let skip = false;
      let body = own.map((l) => { if (!l.trim()) skip = false; else if (HEAD_LINE.test(l)) skip = true; return skip ? "" : l; }).join("\n");
      if (!transcript) body = body.split(/^\s*FULL TRANSCRIPT\s*$/m)[0];
      const lists = L.noteListsOut(body);
      return { kind: "recap", label: contents.get(h.n) ?? titleCase(h.title), at, body: lists.body, ...(lists.spellings.length ? { spellings: lists.spellings } : {}) };
    });
  };

  /** "Lady Wachter" for Lady Fiona Wachter, "Baron Vallakovich" for Baron Vargas Vallakovich (0.69.0: how recaps name people). */
  const titled = (n) => { const w = clean(n, 120).split(/,| of the /i)[0].trim().split(/\s+/); return w.length >= 3 && TITLE.test(w[0]) ? [`${w[0]} ${w.at(-1)}`] : []; };
  const surnameOf = (n) => { const w = clean(n, 120).split(/,| of the /i)[0].trim().split(/\s+/); return w.length >= 2 && w.at(-1).length >= 4 && !TITLE.test(w.at(-1)) ? w.at(-1) : null; };
  /**
   * Two words one letter apart (a transcription's "Ragnar" for Hagen, "Dracnar" for Torvin, "Leaf" for Erling); two letters when
   * both are six letters or more (0.72.0, the GM: the book's "Mirgal", not the notes' "Miragol").
   */
  const nearly = (a, b) => {
    a = plainName(a).toLowerCase(); b = plainName(b).toLowerCase();
    const most = Math.min(a.length, b.length) >= 6 ? 2 : 1;
    if (a === b || a[0] !== b[0] || Math.abs(a.length - b.length) > most || Math.min(a.length, b.length) < 4) return false;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j += 1) d[0][j] = j;
    for (let i = 1; i <= a.length; i += 1) for (let j = 1; j <= b.length; j += 1) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    const n = d[a.length][b.length];
    if (n === 1) return true;
    // Two letters only as a swap and one letter more or less, the same letters otherwise (found on the notes: "RESULTS" is
    // no Regulus, "Prince" no Phrine).
    if (n !== 2 || most < 2) return false;
    const count = (w) => [...w].reduce((m, ch) => m.set(ch, (m.get(ch) ?? 0) + 1), new Map());
    const ca = count(a), cb = count(b);
    let diff = 0;
    for (const ch of new Set([...a, ...b])) diff += Math.abs((ca.get(ch) ?? 0) - (cb.get(ch) ?? 0));
    return diff === 1;
  };
  /** Every name of a list found in a sentence, longest first, each place used once. */
  const findIn = (original, people, known = new Set()) => {
    // Read with accents folded one letter for one (1.19.0), so "Kárr" in the notes is Karr, and every place still points into the original.
    const text = L.foldLetters(original);
    const taken = [];
    const hits = [];
    const all = people.flatMap((p) => p.names.map((n) => ({ p, n }))).sort((a, b) => b.n.length - a.n.length);
    for (const { p, n } of all) {
      // Never a part of a hyphened word (0.74.0, found on the notes: Hrolf's other name "Thorn" in "Thorn-Puppets", "thorn-spear").
      const re = new RegExp(`(?<![\\p{L}\\p{N}]|\\p{L}-)${reEsc(n)}(?![\\p{L}\\p{N}]|-\\p{L})`, "giu");
      let m;
      while ((m = re.exec(text))) {
        const s = m.index, e = s + m[0].length;
        if (taken.some(([a, b]) => s < b && e > a)) continue;
        taken.push([s, e]);
        if (!hits.some((h) => h.id === p.id)) hits.push({ id: p.id, at: s, end: e });
      }
    }
    // Two capitalised words, each the word of a two-word name or one letter from it (0.70.0: "Leaf Luda" for Erling Luta, which
    // one word at a time read as Luta the goddess): marked, and read before any one-word guess.
    const pairs = people.flatMap((p) => p.names.map((n) => n.split(/\s+/)).filter((w) => w.length === 2 && w.every((x) => x.length >= 4 && !TITLE.test(x))).map((w) => ({ p, w })));
    const same = (a, b) => plainName(a).toLowerCase() === plainName(b).toLowerCase();
    // A possessive is the name (1.19.0: "Izak's dog" is Izek's): its 's is no letter of it.
    const bare = (w) => w.replace(/['’]s?$/u, "");
    for (const m of text.matchAll(/(?<![\p{L}\p{N}@])(?=(\p{Lu}[\p{L}'’]{3,})(\s+)(\p{Lu}[\p{L}'’]{3,})(?![\p{L}\p{N}]))/gu)) {
      const words = [bare(m[1]), bare(m[3])];
      const s = m.index, e = s + m[1].length + m[2].length + words[1].length;
      if (taken.some(([a, b]) => s < b && e > a) || known.has(words.join(" ").toLowerCase())) continue;
      const ids = [...new Set(pairs.filter(({ w }) => words.every((x, i) => same(x, w[i]) || nearly(x, w[i])) && !words.every((x, i) => same(x, w[i]))).map((x) => x.p.id))];
      if (ids.length !== 1) continue;
      taken.push([s, e]);
      if (!hits.some((h) => h.id === ids[0])) hits.push({ id: ids[0], at: s, end: e, fuzzy: original.slice(s, e) });
    }
    // A capitalised word one letter from a one-word name, where nothing else was read (0.69.0): marked, for the GM to check.
    const singles = people.flatMap((p) => (p.near ?? p.names).filter((n) => !/\s/.test(n) && n.length >= 4).map((n) => ({ p, n })));
    for (const m of text.matchAll(/(?<![\p{L}\p{N}@])\p{Lu}[\p{L}'’]{3,}(?![\p{L}\p{N}])/gu)) {
      const word = bare(m[0]);
      const s = m.index, e = s + word.length;
      if (word.length < 4 || taken.some(([a, b]) => s < b && e > a) || known.has(word.toLowerCase())) continue;
      const near = singles.filter(({ n }) => nearly(word, n));
      const ids = [...new Set(near.map((x) => x.p.id))];
      if (ids.length !== 1) continue;
      taken.push([s, e]);
      if (!hits.some((h) => h.id === ids[0])) hits.push({ id: ids[0], at: s, end: e, fuzzy: original.slice(s, e) });
    }
    return { hits, spans: taken };
  };

  /**
   * Session notes read into proposals (0.68.0): for each sentence that names a face and a player character,
   * one proposal per pair, leaning warmer or colder by its words (ticked) or not at all (unticked, for the GM to judge); the
   * sentence is the note it keeps. Sentences naming no face or no character are listed as skipped, with why.
   * @param {Array<{key:string, names:string[]}>} faces
   * @param {Array<{id:string, names:string[]}>} characters
   */
  /** A line's words, for telling a repeated line (0.76.0). */
  const wordSet = (text) => new Set(String(text ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));
  const likeness = (a, b) => { let both = 0; for (const w of a) if (b.has(w)) both += 1; return both / Math.max(1, Math.min(a.size, b.size)); };

  /**
   * Deeds the table said aloud in a Note Cat transcript (0.76.0): turn by turn ("Speaker [time]:" and
   * what follows), a crit, a natural 1 or a fall claimed by a player of their own roll ("I got a 20", "I just had me crit", "I'm down"),
   * or told by anyone to a character named in the same turn ("Torvin, you rolled the nat one"). Never a question, a wish or a rule
   * ("Almost crit.", "Was that a crit?", "If you get a nat twenty", "when I'm unconscious").
   */
  const TURN = /^(.{1,60}?)\s*\[(\d{1,2}:\d{2}(?::\d{2})?\s*[AP]M)\]:\s*$/;
  const HEARD = [
    ["crit", /\bI(?:'ve| have| just| finally)?\s+(?:got|rolled|hit|had|landed|scored)\s+(?:me\s+|a\s+|the\s+|another\s+|my\s+)?(?:nat(?:ural)?\s*(?:20|twenty)|crit(?:ical(?:\s+hit)?)?|(?:20|twenty)(?!\s*(?:damage|feet|foot|ft|gold|gp|points|hit points)))\b/i, "self"],
    ["crit", /\byou\s+(?:rolled|got|hit|landed)\s+(?:a\s+|the\s+|another\s+)?(?:nat(?:ural)?\s*(?:20|twenty)|crit(?:ical(?:\s+hit)?)?)\b/i, "told"],
    ["fumble", /\bI(?:'ve| have| just)?\s+(?:got|rolled|had)\s+(?:a\s+|the\s+|another\s+)?nat(?:ural)?\s*(?:1|one)\b/i, "self"],
    ["fumble", /\byou\s+(?:rolled|got)\s+(?:a\s+|the\s+|another\s+)?nat(?:ural)?\s*(?:1|one)\b/i, "told"],
    ["fell", /\bI(?:'m| am)\s+(?:down|unconscious|out|at (?:0|zero)(?: hit points| hp)?)\b|\bI\s+(?:went|go|just went)\s+down\b/i, "self"]
  ];
  const NOT_HEARD = /\b(?:almost|nearly|if|would|could|should|didn't|did not|not a|no crit|wasn't|whether|when|until|unless|hope|maybe|might|need|needs|wish)\b/i;
  L.heardDeeds = (text, { who = () => null, named = () => [], gm = () => false } = {}) => {
    const turns = [];
    let cur = null;
    for (const line of String(text ?? "").replace(/\r\n?/g, "\n").split("\n")) {
      const m = TURN.exec(line.trim());
      if (m) { cur = { speaker: m[1].trim(), time: m[2], text: "" }; turns.push(cur); continue; }
      if (cur && line.trim()) cur.text += `${cur.text ? " " : ""}${line.trim()}`;
    }
    const out = [];
    for (const turn of turns) {
      // The GM's own "I rolled a 20" is a monster's: "Angel = GM" in the names list (a label is no guide: the table has a
      // player called "Owl- DM/Torvin").
      const own = gm(turn.speaker) ? null : who(turn.speaker);
      for (const sentence of turn.text.split(/(?<=[.!?])\s+/)) {
        if (/\?\s*$/.test(sentence)) continue;
        for (const [kind, re, how] of HEARD) {
          const m = re.exec(sentence);
          if (!m || NOT_HEARD.test(sentence.slice(0, m.index + m[0].length))) continue;
          const char = how === "self" ? own : named(turn.text).find((id) => id !== own) ?? null;
          if (!char) continue;
          if (out.some((x) => x.char === char && x.kind === kind && x.time === turn.time)) continue;
          out.push({ kind, char, text: clean(sentence, 300), speaker: turn.speaker, time: turn.time });
        }
      }
    }
    return out;
  };

  L.readNotes = (text, { faces = [], characters = [], aliases = [], written = new Set(), earlier = [], applied = new Set() } = {}) => {
    // What other names each one goes by: the GM's own list ("NightOwl = Tikk"), titles with surnames, and a surname
    // that only one person in the notes' world carries.
    const extra = new Map();
    const addName = (id, n) => { if (n) (extra.get(id) ?? extra.set(id, []).get(id)).push(n); };
    for (const a of aliases ?? []) if (a.id) addName(a.id, a.alias);
    const all = [...faces.map((f) => ({ id: f.key, names: f.names })), ...characters.map((c) => ({ id: c.id, names: c.names }))];
    const sources = Array.isArray(text) ? text : [{ label: "", at: null, body: String(text ?? "") }];
    // A recap's SPELLINGS (1.19.0): "Izek Strazni (heard as Isaac, Izak)" makes Isaac and Izak names of Izek for the whole read.
    const spelled = [];
    for (const sp of sources.flatMap((x) => x.spellings ?? [])) {
      const want = L.foldName(sp.name);
      const hit = all.filter((p) => (p.names ?? []).some((n) => L.foldName(n) === want));
      if (hit.length !== 1) continue;
      for (const h of sp.heard) if (L.foldName(h) !== want) { addName(hit[0].id, h); spelled.push({ id: hit[0].id, heard: h }); }
    }
    const surnames = new Map();
    for (const p of all) for (const n of p.names ?? []) { const sn = surnameOf(n); if (sn) (surnames.get(sn.toLowerCase()) ?? surnames.set(sn.toLowerCase(), new Set()).get(sn.toLowerCase())).add(p.id); }
    for (const p of all) for (const n of p.names ?? []) { for (const tn of titled(n)) addName(p.id, tn); const sn = surnameOf(n); if (sn && surnames.get(sn.toLowerCase())?.size === 1) addName(p.id, sn); }
    const named = (id, names) => L.noteNames([...(names ?? []), ...(extra.get(id) ?? [])]);
    // A near spelling is read only against a person's own first name (found on a real recording: "Dracon" read as the Dragon of
    // "Young White Dragon"), never a surname, a title or a creature's word.
    const firstOf = (names) => (names ?? []).map((n) => clean(n, 120).split(/,| of the | the /i)[0].trim().split(/\s+/)).filter((w) => w.length >= 2 || !TITLE.test(w[0])).map((w) => w.find((x) => !TITLE.test(x))).filter((x) => x && x.length >= 4);
    const F = faces.map((f) => ({ id: f.key, names: named(f.key, f.names), near: firstOf(f.names) })).filter((f) => f.names.length);
    const C = characters.map((c) => ({ id: c.id, names: named(c.id, c.names), near: firstOf(c.names) })).filter((c) => c.names.length);
    // A word that is someone's own name is never read as another's near miss ("Kare" is not "Karen").
    const known = new Set([...F, ...C].flatMap((p) => p.names.map((n) => n.toLowerCase())));
    for (const a of aliases ?? []) if (a.none && a.alias) known.add(String(a.alias).toLowerCase());
    const proposals = [], skipped = [], marks = [], meetings = [], lines = [], heard = [];
    // A line an earlier session already holds, word for word or nearly (0.76.0: the sessions 7 and 8 repeat paragraphs). An earlier
    // line may say which session holds it ({text, label, key}), and is never held against its own session read again (1.19.0).
    const seen = (earlier ?? []).map((x) => ({ words: wordSet(typeof x === "string" ? x : x?.text), source: -1, label: typeof x === "string" ? "" : (x?.label ?? ""), key: typeof x === "string" ? null : (x?.key ?? null) }));
    const repeats = (text, si) => { const w = wordSet(text); if (w.size < 6) return null; const sk = L.noteSourceKey(sources[si]); return seen.find((x) => x.source !== si && !(x.key && x.key === sk) && likeness(x.words, w) >= 0.8) ?? null; };
    sources.forEach((src, si) => {
      const named = new Map();
      const met = new Set();
      const here = [];
      const fell = new Set();
      // The transcript's sentences find names (when asked) but make no line of the session (0.76.0: thousands of lines of table talk).
      const main = src.talk ? String(src.body ?? "").slice(0, Math.max(0, String(src.body ?? "").length - src.talk.length)) : src.body;
      const all = [...L.noteSentences(main), ...(src.talk ? L.noteSentences(src.talk).map((x) => ({ ...x, lineNo: x.lineNo + 100000, talk: true })) : [])];
      let prev = null;
      const mine = [];
      // One proposal a face and character a session (1.19.0): thanked, paid and praised in three lines is one step, the others its reasons.
      const pairAt = new Map();
      const sk = L.noteSourceKey(src);
      const offer = ({ key, charId, all = false, lean, s, guess }) => {
        const note = clean(s.text, 400), ref = `${sk}|${note}`;
        // A change this very line already made, on an earlier read, is not offered again (1.19.0).
        if (applied.has(`${key}|${charId ?? "*"}|${ref}`)) { skipped.push({ text: s.text, lineNo: s.lineNo, source: si, why: "applied" }); return; }
        const pk = `${key}|${charId ?? "*"}`, had = pairAt.get(pk);
        if (had) {
          // The strongest lean wins; a warm and a cold line together lean neither way, for the GM to judge.
          if (lean && had.delta && Math.sign(lean) !== Math.sign(had.delta)) { had.delta = 0; had.ticked = false; had.mixed = true; }
          else if (!had.mixed && Math.abs(lean) > Math.abs(had.delta)) { had.delta = lean; had.ticked = true; had.note = note; }
          had.also = [...(had.also ?? []), note];
          had.refs.push(ref);
          had.guessed = [...new Set([...had.guessed, ...guess])];
          return;
        }
        const p = { id: `${si}:${s.lineNo}:${key}:${charId ?? "*"}`, key, charId, ...(all ? { all: true } : {}), delta: lean, ticked: lean !== 0, note, lineNo: s.lineNo, source: si,
          sourceLabel: src.label ?? "", at: src.at ?? null, guessed: guess, refs: [ref] };
        pairAt.set(pk, p);
        proposals.push(p);
      };
      for (const s of all) {
        // Characters first: a character named like a face is the character.
        const ch = findIn(s.text, C, known);
        // "He" or "she" opening a sentence is the one character the sentence before it named, in the same paragraph (0.76.0).
        const near = prev && prev.lineNo === s.lineNo;
        if (!ch.hits.length && near && prev.char && !prev.face && /^(?:He|She)\b/.test(s.text)) ch.hits.push({ id: prev.char, at: 0, end: 0, pronoun: true });
        const fa = findIn(s.text, F.map((f) => ({ ...f, names: f.names.filter((n) => !ch.spans.some(([a, b]) => s.text.slice(a, b).toLowerCase() === n.toLowerCase())) })), known);
        const faceHits = fa.hits.filter((h) => !ch.spans.some(([a, b]) => h.at < b && h.end > a)).sort((x, y) => x.at - y.at);
        // A pronoun further in (1.19.0: "They fought, and he attacked Bram" after "Bram found Izek"): the one face, or the one
        // character, the sentence before named and this one does not; marked as a guess for the GM to check.
        const pron = /\b(?:he|she|they|him|her|them|his)\b/i.exec(s.text)?.[0];
        if (near && pron && !s.talk) {
          if (!faceHits.length && ch.hits.length && prev.face && !ch.hits.some((h) => h.pronoun)) faceHits.push({ id: prev.face, at: 0, end: 0, pronoun: true, fuzzy: pron });
          else if (!ch.hits.length && faceHits.length && prev.char) ch.hits.push({ id: prev.char, at: 0, end: 0, pronoun: true, fuzzy: pron });
        }
        ch.hits.sort((x, y) => x.at - y.at);
        marks.push({ ...s, source: si, spans: [...ch.spans.map(([a, b]) => ({ a, b, kind: "character" })), ...fa.spans.filter(([a, b]) => !ch.spans.some(([c, d]) => a < d && b > c)).map(([a, b]) => ({ a, b, kind: "face" }))].sort((x, y) => x.a - y.a) });
        for (const f of faceHits) {
          if (!named.has(f.id) || (named.get(f.id) && !f.fuzzy)) named.set(f.id, f.fuzzy ?? null);
          if (!L.spokenOf(s.text, f.at)) met.add(f.id);
        }
        const ownFaces = faceHits.filter((h) => !h.pronoun), ownChars = ch.hits.filter((h) => !h.pronoun);
        prev = ownFaces.length || ownChars.length ? { lineNo: s.lineNo, char: ownChars.length === 1 ? ownChars[0].id : null, face: ownFaces.length === 1 ? ownFaces[0].id : null, faces: ownFaces.length } : prev && prev.lineNo === s.lineNo ? prev : null;
        if (prev && prev.faces > 1) prev = { ...prev, face: null };
        // HOW THEY TOOK IT says each session's feelings anew, however like last week's it reads (1.19.0: "...for the head", "...for the map").
        const again = !s.talk && !/^HOW THEY TOOK IT\b/.test(s.section ?? "") ? repeats(s.text, si) : null;
        if (!s.talk) mine.push(wordSet(s.text));
        if (again) { if (faceHits.length || ch.hits.length) skipped.push({ text: s.text, lineNo: s.lineNo, source: si, why: "repeat", ...(again.label ? { of: again.label } : {}) }); continue; }
        // What happened (0.74.0): the line under each face it names, and, naming
        // only the party or its characters, under the party's own row; each line kept for its session.
        // A line that ends in a colon heads the lines after it ("The party split:"); it is no event.
        if (src.at && !s.talk && !s.aside && !/:\s*$/.test(s.text) && (faceHits.length || ch.hits.length || PARTY.test(s.text))) {
          const text = clean(s.text, 400), sk = L.noteSourceKey(src);
          const rows = faceHits.length ? faceHits.map((f) => ({ key: f.id, spoken: L.spokenOf(s.text, f.at) })) : [{ key: null, spoken: false }];
          // A death tally restating a fall the session already holds is the same fall (0.76.0: "dropped to near-death", then "his 11th death").
          const deeds = L.noteDeeds(s.text, { chars: ch.hits, faces: faceHits }).filter((d) => !(d.tally && fell.has(d.char)));
          for (const d of deeds) if (d.kind === "fell") fell.add(d.char);
          for (const r of rows) if (!written.has(`${sk}|${r.key ?? "*"}|${text}`)) here.push({ source: si, text, key: r.key, spoken: r.spoken, chars: ch.hits.map((c) => c.id), faces: faceHits.map((f) => f.id), lineNo: s.lineNo, deeds });
        }
        // A face and the party, no one of them by name (0.72.0): one proposal for all of them.
        if (faceHits.length && !ch.hits.length && characters.length && PARTY.test(s.text)) {
          const lean = L.noteLean(s.text);
          for (const f of faceHits) offer({ key: f.id, charId: null, all: true, lean, s, guess: [f.fuzzy].filter(Boolean) });
          continue;
        }
        if (!faceHits.length || !ch.hits.length) { skipped.push({ text: s.text, lineNo: s.lineNo, source: si, why: !faceHits.length && !ch.hits.length ? "none" : !faceHits.length ? "noFace" : "noCharacter" }); continue; }
        const lean = L.noteLean(s.text);
        for (const f of faceHits) for (const c of ch.hits) offer({ key: f.id, charId: c.id, lean, s, guess: [f.fuzzy, c.fuzzy].filter(Boolean) });
      }
      for (const w of mine) seen.push({ words: w, source: si });
      // What the table said of its dice (0.76.0): a player's own claim, or the GM telling a named character.
      if (src.heard && src.at) {
        const who = (label) => { const inside = /\(([^)]+)\)/.exec(label)?.[1] ?? /\/\s*(.+)$/.exec(label)?.[1] ?? label; return findIn(inside, C, known).hits[0]?.id ?? findIn(label, C, known).hits[0]?.id ?? null; };
        const gms = (aliases ?? []).filter((a) => a.gm).map((a) => String(a.alias).toLowerCase());
        for (const h of L.heardDeeds(src.heard, { who, gm: (label) => gms.some((g) => label.toLowerCase().split(/[\s(/]+/)[0] === g || label.toLowerCase() === g), named: (text) => findIn(text, C, known).hits.sort((a, b) => a.at - b.at).map((x) => x.id) })) heard.push({ ...h, id: `h${si}:${heard.length}`, source: si, at: src.at, label: src.label ?? "", ticked: true });
      }
      // Who this session met (0.72.0): every face it names, once. One the party never met comes unticked (keeping
      // it shows them to the players), as does a near spelling; one this session already put in the tracker is not offered again.
      // Only talked of in every line that names them (0.73.0): offered, unticked, said so.
      const byKey = new Map(faces.map((f) => [f.key, f]));
      for (const [key, fuzzy] of named) {
        const f = byKey.get(key);
        if (!src.at || (f?.notesMet ?? []).includes(L.noteSourceKey(src))) continue;
        const fresh = !(f?.met > 0), spoken = !met.has(key);
        meetings.push({ id: `m${si}:${key}`, key, source: si, at: src.at, label: src.label ?? "", fresh, spoken, guessed: fuzzy ? [fuzzy] : [], ticked: !fresh && !fuzzy && !spoken });
      }
      // A face's line ticked with its meeting ("Ticked when met"); one already counted by an earlier read, when the line is no mere
      // mention of them; the party's lines ticked.
      for (const l of here) {
        const m = l.key ? meetings.find((x) => x.source === si && x.key === l.key) : null;
        const f = l.key ? byKey.get(l.key) : null;
        const ticked = !l.key ? true : m ? m.ticked && !l.spoken : (f?.met > 0) && !l.spoken;
        lines.push({ ...l, id: `b${si}:${l.lineNo}:${l.key ?? "*"}`, at: src.at, label: src.label ?? "", ticked });
      }
    });
    return { proposals, meetings, lines, heard, skipped, spelled, unknown: L.unknownWords(marks, { known, sentences: skipped }), sentences: marks, sources: sources.map((x) => ({ label: x.label ?? "", at: x.at ?? null, kind: x.kind ?? "notes" })) };
  };

  /**
   * The words the reader could not place (1.19.0, the GM: which word was it?): capitalised words inside the sentences left out,
   * never a sentence's first word, a known name, a title, a month or a day, most often first. Each is a likely misheard name to add
   * to Names in my notes.
   */
  const NOT_A_NAME = /^(?:I|I'm|I'd|I've|I'll|The|A|An|And|But|Or|If|When|Then|They|He|She|It|We|You|His|Her|Their|Our|My|Your|This|That|These|Those|There|Here|After|Before|While|At|In|On|Of|To|For|With|From|By|As|So|No|Yes|Not|All|Each|Every|One|Two|Three|Session|Chapter|Part|DM|GM|NPC|NPCs|PC|PCs|HP|AC|DC|XP|OK|Mr|Mrs|Ms|Dr|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December)$/;
  L.unknownWords = (sentences = [], { known = new Set(), sentences: left = [] } = {}) => {
    const isLeft = new Set((left ?? []).filter((x) => x.why !== "repeat" && x.why !== "applied").map((x) => `${x.source ?? 0}|${x.lineNo}|${x.text}`));
    const count = new Map();
    for (const s of sentences ?? []) {
      if (s.talk || s.aside || !isLeft.has(`${s.source ?? 0}|${s.lineNo}|${s.text}`)) continue;
      const lit = (s.spans ?? []).map(({ a, b }) => [a, b]);
      for (const m of String(s.text).matchAll(/(?<![\p{L}\p{N}'’-])\p{Lu}[\p{L}'’-]{2,}(?![\p{L}\p{N}])/gu)) {
        const word = m[0].replace(/['’]s?$/u, "");
        if (m.index === 0 || /^["“(]\s*$/.test(String(s.text).slice(0, m.index)) || word.length < 3 || NOT_A_NAME.test(word) || TITLE.test(word) || /^\p{Lu}[\p{Lu}'’-]+$/u.test(word)) continue;
        if (known.has(word.toLowerCase()) || lit.some(([a, b]) => m.index < b && m.index + m[0].length > a)) continue;
        const c = count.get(word) ?? { word, n: 0, example: s.text };
        c.n += 1;
        count.set(word, c);
      }
    }
    return [...count.values()].sort((a, b) => (b.n - a.n) || a.word.localeCompare(b.word)).slice(0, 24);
  };

  /** Names in my notes with one more "word = who" line (1.19.0), the word's old line replaced; the list as it was when nothing changes. */
  L.addNameLine = (list, word, who) => {
    const w = String(word ?? "").trim(), x = String(who ?? "").trim();
    if (!w || !x) return String(list ?? "");
    const lines = String(list ?? "").split(/\r?\n/).filter((l) => !new RegExp(`^\\s*@?${reEsc(w)}\\s*(?:=|->|→)`, "i").test(l));
    while (lines.length && !lines.at(-1).trim()) lines.pop();
    return [...lines, `${w} = ${x}`].join("\n");
  };

  /** The GM's list of other names, one "name = who" a line (who: a character's or a face's name), read against the party and faces. */
  L.parseNameList = (text, { faces = [], characters = [] } = {}) => {
    const people = [...characters.map((c) => ({ id: c.id, names: c.names })), ...faces.map((f) => ({ id: f.key, names: f.names }))];
    const out = [];
    for (const line of String(text ?? "").split(/\r?\n/)) {
      // A "#" line is a note; a note in brackets after the name is the GM's own ("Angel = GM (mara_plays, Sam)") (0.76.1: the
      // weekly-recap skill's names file pasted whole).
      if (/^\s*#/.test(line)) continue;
      const m = /^\s*@?(.+?)\s*(?:=|->|→)\s*(.+?)\s*$/.exec(line);
      if (!m) continue;
      m[2] = m[2].replace(/\s*\([^()]*\)\s*$/, "").trim() || m[2];
      const want = m[2].toLowerCase();
      const hit = people.find((p) => (p.names ?? []).some((n) => n.toLowerCase() === want)) ?? people.find((p) => (p.names ?? []).some((n) => n.toLowerCase().split(/\s+/)[0] === want));
      // "Vanir = no one" (0.76.0): a word that is never anyone, so it is never guessed as a near spelling again.
      if (/^(?:no ?one|nobody|none|nothing|-+)$/i.test(m[2].trim())) out.push({ alias: m[1].replace(/^@/, ""), id: null, none: true });
      else if (/^(?:the\s+)?(?:gm|dm|game ?master|dungeon ?master)$/i.test(m[2].trim())) out.push({ alias: m[1].replace(/^@/, ""), id: null, gm: true });
      else if (hit) out.push({ alias: m[1].replace(/^@/, ""), id: hit.id });
    }
    return out;
  };

  /** Which files were read before (0.69.0): a recording or recap is known by its title and date. */
  L.noteSourceKey = (src) => `${clean(src?.label, 120).toLowerCase()}|${String(src?.at ?? "").slice(0, 10)}`;
  L.markNotesRead = (record, sources = [], { at = new Date().toISOString() } = {}) => {
    const keys = sources.filter((x) => x.label || x.at).map((x) => L.noteSourceKey(x));
    if (!keys.length) return record;
    const next = clone(record);
    const have = new Set((next.notesRead ?? []).map((x) => x.key));
    next.notesRead = [...(next.notesRead ?? []), ...keys.filter((k) => !have.has(k)).map((key) => ({ key, at }))];
    return next;
  };
  L.notesReadBefore = (record, src) => (record?.notesRead ?? []).find((x) => x.key === L.noteSourceKey(src)) ?? null;

  /**
   * The review (0.68.0): the notes on the left with the names found lit, each proposal on the right with
   * its tick, its change (warmer or colder by steps), its note and whether the players may read it; the sentences left out
   * below, with why. Form fields p<i>, d<i>, n<i>, h<i> for each proposal. HTML, every word escaped.
   */
  const SKIP_WHY = { none: "LOREKEEPER.ReadNotes.Skip.none", noFace: "LOREKEEPER.ReadNotes.Skip.noFace", noCharacter: "LOREKEEPER.ReadNotes.Skip.noCharacter", repeat: "LOREKEEPER.ReadNotes.Skip.repeat", applied: "LOREKEEPER.ReadNotes.Skip.applied" };
  const DEED_BADGE = { crit: "LOREKEEPER.Deeds.One.crit", fumble: "LOREKEEPER.Deeds.One.fumble", kill: "LOREKEEPER.Deeds.One.kill", fell: "LOREKEEPER.Deeds.One.fell", gift: "LOREKEEPER.Deeds.One.gift" };
  /**
   * The review's bulk ticks (0.76.0): a session's rows on or off, everyone not yet met off, the party's own lines off. `root` is the
   * review's element.
   */
  L.readNotesBulk = (root, button) => {
    const how = button?.dataset?.rnBulk, si = button?.dataset?.source;
    const boxes = [...(root?.querySelectorAll?.('input[type="checkbox"][data-source]') ?? [])];
    for (const box of boxes) {
      if ((how === "on" || how === "off") && box.dataset.source === si) box.checked = how === "on";
      else if (how === "fresh" && box.hasAttribute("data-fresh")) box.checked = false;
      else if (how === "party" && box.hasAttribute("data-party")) box.checked = false;
    }
  };
  L.readNotesReviewHtml = (out, { faceName = (k) => k, charName = (c) => c, feelingWord = () => "neutral", sourceLine = () => "", t = (k) => k, whoNames = [] } = {}) => {
    const esc = (x) => L.escape(x);
    const lit = (s) => { let html = "", at = 0; for (const m of s.spans ?? []) { html += esc(s.text.slice(at, m.a)) + `<mark class="lk-rn-${m.kind}">${esc(s.text.slice(m.a, m.b))}</mark>`; at = m.b; } return html + esc(s.text.slice(at)); };
    const steps = [[-2, "LOREKEEPER.ReadNotes.ColderTwo"], [-1, "LOREKEEPER.ReadNotes.ColderOne"], [1, "LOREKEEPER.ReadNotes.WarmerOne"], [2, "LOREKEEPER.ReadNotes.WarmerTwo"]];
    const rows = (out?.proposals ?? []).map((p, i) => {
      const opts = (p.delta ? "" : `<option value="0" selected>${esc(t("LOREKEEPER.ReadNotes.Pick"))}</option>`) + steps.map(([v, k]) => `<option value="${v}"${v === p.delta ? " selected" : ""}>${esc(t(k))}</option>`).join("");
      const from = (out?.sources?.length ?? 0) > 1 ? `<span class="lk-rn-src lk-muted">${esc(sourceLine(p.source))}</span>` : "";
      const guess = p.guessed?.length ? `<span class="lk-rn-guess">${esc(t("LOREKEEPER.ReadNotes.Guessed", { words: p.guessed.join(", ") }))}</span>` : "";
      // The other lines of the session about the same pair (1.19.0), one step for all of them.
      const also = p.also?.length ? `<div class="lk-rn-also lk-muted">${esc(t(p.mixed ? "LOREKEEPER.ReadNotes.AlsoMixed" : "LOREKEEPER.ReadNotes.Also", { n: p.also.length }))}<ul>${p.also.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "";
      return `<div class="lk-rn-prop${p.guessed?.length ? " guessed" : ""}">${from}<label class="lk-rn-head"><input type="checkbox" name="p${i}"${p.ticked ? " checked" : ""} /> ${esc(p.all ? t("LOREKEEPER.ReadNotes.TowardAll", { face: faceName(p.key) }) : t("LOREKEEPER.ReadNotes.Toward", { face: faceName(p.key), character: charName(p.charId) }))} ${p.all ? "" : `<span class="lk-muted">${esc(t("LOREKEEPER.ReadNotes.Now", { word: t(`LOREKEEPER.Standing.${feelingWord(p.key, p.charId)}`) }))}</span>`}</label>`
        + guess + also + `<div class="lk-rn-then"><select name="d${i}">${opts}</select><input type="text" name="n${i}" value="${esc(p.note)}" maxlength="400" aria-label="${esc(t("LOREKEEPER.ReadNotes.NoteLabel"))}" /></div>`
        + `<label class="lk-rn-hide"><input type="checkbox" name="h${i}" /> ${esc(t("LOREKEEPER.ReadNotes.Hide"))}</label></div>`;
    }).join("");
    // Who each session met (0.72.0), by the book's name.
    const metRow = (m, i) => `<div class="lk-rn-met"><label><input type="checkbox" name="m${i}" data-source="${m.source}"${m.fresh ? " data-fresh" : ""}${m.ticked ? " checked" : ""} /> ${esc(t("LOREKEEPER.ReadNotes.MetIn", { face: faceName(m.key), session: sourceLine(m.source) || m.label }))}</label>`
      + (m.fresh ? ` <span class="lk-rn-fresh">${esc(t("LOREKEEPER.ReadNotes.FirstMeeting"))}</span>` : "")
      + (m.spoken ? ` <span class="lk-rn-spoken lk-muted">${esc(t("LOREKEEPER.ReadNotes.SpokenOf"))}</span>` : "")
      + (m.guessed?.length ? ` <span class="lk-rn-guess">${esc(t("LOREKEEPER.ReadNotes.Guessed", { words: m.guessed.join(", ") }))}</span>` : "") + `</div>`;
    // What happened, under each meeting (0.74.0): its session's lines about them, each its own tick; a face a
    // past read already met gets a plain heading; the party's own doings under "The party in" its session.
    const allLines = (out?.lines ?? []).map((l, j) => ({ l, j }));
    const lineRow = ({ l, j }) => `<div class="lk-rn-befell"><label><input type="checkbox" name="b${j}" data-source="${l.source}"${l.key ? "" : " data-party"}${l.ticked ? " checked" : ""} /> ${esc(l.text)}</label>`
      + (l.deeds?.length ? ` ${l.deeds.map((d) => `<span class="lk-rn-deed">${esc(t(DEED_BADGE[d.kind] ?? DEED_BADGE.crit))}</span>`).join(" ")}` : "") + `</div>`;
    // Deeds the table said aloud (0.76.0): who, what, the words, each its own tick.
    const heardRow = ({ h, k }) => `<div class="lk-rn-befell"><label><input type="checkbox" name="h${k}" data-source="${h.source}"${h.ticked ? " checked" : ""} /> <span class="lk-rn-deed">${esc(t(DEED_BADGE[h.kind] ?? DEED_BADGE.crit))}</span> ${esc(charName(h.char))}: \u201C${esc(h.text)}\u201D <span class="lk-muted">${esc(h.speaker)} ${esc(h.time)}</span></label></div>`;
    const allHeard = (out?.heard ?? []).map((h, k) => ({ h, k }));
    const groups = [];
    (out?.sources?.length ? out.sources : [{}]).forEach((_, si) => {
      const ms = (out?.meetings ?? []).map((m, i) => ({ m, i })).filter(({ m }) => m.source === si);
      const ls = allLines.filter(({ l }) => l.source === si);
      const hs = allHeard.filter(({ h }) => h.source === si);
      // Each session's own tick-all and untick-all (0.76.0: a whole campaign is hundreds of rows).
      if (ms.length || ls.length || hs.length) groups.push(`<div class="lk-rn-sess"><span>${esc(sourceLine(si))}</span> <button type="button" class="lk-rn-bulk" data-rn-bulk="on" data-source="${si}">${esc(t("LOREKEEPER.ReadNotes.TickAll"))}</button> <button type="button" class="lk-rn-bulk" data-rn-bulk="off" data-source="${si}">${esc(t("LOREKEEPER.ReadNotes.UntickAll"))}</button></div>`);
      for (const { m, i } of ms) groups.push(metRow(m, i) + ls.filter(({ l }) => l.key === m.key).map(lineRow).join(""));
      for (const key of [...new Set(ls.map(({ l }) => l.key).filter((k) => k && !ms.some(({ m }) => m.key === k)))])
        groups.push(`<div class="lk-rn-met lk-rn-head">${esc(t("LOREKEEPER.ReadNotes.In", { face: faceName(key), session: sourceLine(si) }))}</div>` + ls.filter(({ l }) => l.key === key).map(lineRow).join(""));
      const party = ls.filter(({ l }) => !l.key);
      if (party.length) groups.push(`<div class="lk-rn-met lk-rn-head">${esc(t("LOREKEEPER.ReadNotes.PartyIn", { session: sourceLine(si) }))}</div>` + party.map(lineRow).join(""));
      if (hs.length) groups.push(`<div class="lk-rn-met lk-rn-head">${esc(t("LOREKEEPER.ReadNotes.HeardIn", { session: sourceLine(si) }))}</div>` + hs.map(heardRow).join(""));
    });
    const met = groups.join("");
    const bulk = `<div class="lk-rn-bulkbar"><button type="button" class="lk-rn-bulk" data-rn-bulk="fresh">${esc(t("LOREKEEPER.ReadNotes.UntickFresh"))}</button> <button type="button" class="lk-rn-bulk" data-rn-bulk="party">${esc(t("LOREKEEPER.ReadNotes.UntickParty"))}</button></div>`;
    const meetingsHtml = met ? `<h4>${esc(t("LOREKEEPER.ReadNotes.Meetings"))}</h4><p class="lk-muted">${esc(t("LOREKEEPER.ReadNotes.MeetingsLeadLines"))}</p>${bulk}${met}<h4>${esc(t("LOREKEEPER.Feelings.Tab"))}</h4>` : "";
    const unnamed = (out?.skipped ?? []).filter((x) => x.why === "none").length;
    const left = (out?.skipped ?? []).filter((x) => x.why !== "none").map((x) => `<li><span class="lk-rn-line">${esc(x.text)}</span> <span class="lk-muted">${esc(x.why === "repeat" && x.of ? t("LOREKEEPER.ReadNotes.Skip.repeatOf", { session: x.of }) : t(SKIP_WHY[x.why] ?? SKIP_WHY.none))}</span></li>`).join("");
    // Words that matched no one (1.19.0): each with a button that puts "Word = " in Names in my notes, for the GM to finish.
    const unknown = (out?.unknown ?? []).length ? `<h4>${esc(t("LOREKEEPER.ReadNotes.Unknown"))}</h4><p class="lk-muted">${esc(t("LOREKEEPER.ReadNotes.UnknownLead"))}</p><ul class="lk-rn-unknown">${out.unknown.map((u) => `<li><strong title="${esc(u.example)}">${esc(u.word)}</strong> <span class="lk-muted">${esc(t("LOREKEEPER.ReadNotes.UnknownTimes", { n: u.n }))}</span> <input type="text" list="lk-rn-who" data-rn-name="${esc(u.word)}" placeholder="${esc(t("LOREKEEPER.ReadNotes.UnknownWho"))}" aria-label="${esc(t("LOREKEEPER.ReadNotes.UnknownWhoFor", { word: u.word }))}" /></li>`).join("")}</ul><datalist id="lk-rn-who">${[...new Set(whoNames ?? [])].map((n) => `<option value="${esc(n)}"></option>`).join("")}<option value="${esc(t("LOREKEEPER.ReadNotes.NoOne"))}"></option></datalist>` : "";
    const spelled = (out?.spelled ?? []).length ? `<p class="lk-muted lk-rn-spelled">${esc(t("LOREKEEPER.ReadNotes.Spelled", { names: out.spelled.map((x) => `${x.heard} = ${faceName(x.id) === x.id ? charName(x.id) : faceName(x.id)}`).join(", ") }))}</p>` : "";
    // The notes as read, each file under its title and date; only sentences that name someone, so a long recording stays readable.
    const srcs = out?.sources?.length ? out.sources : [{ label: "" }];
    const paste = srcs.map((src, si) => { const named = (out?.sentences ?? []).filter((s) => (s.source ?? 0) === si && (s.spans ?? []).length);
      return `${sourceLine(si) ? `<h4>${esc(sourceLine(si))}</h4>` : ""}${named.map((s) => `<p>${lit(s)}</p>`).join("") || `<p class="lk-muted">${esc(t("LOREKEEPER.ReadNotes.NoNames"))}</p>`}`; }).join("");
    return `<div class="lk-rn"><div class="lk-rn-split"><div class="lk-rn-paste">${paste}</div>`
      + `<div class="lk-rn-props">${spelled}${meetingsHtml}<p class="lk-muted">${esc(t("LOREKEEPER.ReadNotes.ReviewLead"))}</p>${rows}${left || unnamed ? `<h4>${esc(t("LOREKEEPER.ReadNotes.LeftOut"))}</h4><ul class="lk-rn-left">${left}</ul>${unnamed ? `<p class="lk-muted">${esc(t("LOREKEEPER.ReadNotes.Unnamed", { n: unnamed }))}</p>` : ""}` : ""}${unknown}</div></div></div>`;
  };
  /** What the GM kept in the review: the ticked proposals with a change, as edited. */
  L.keptProposals = (out, read = () => null) => (out?.proposals ?? []).map((p, i) => ({ p, i })).filter(({ i }) => !!read(`p${i}`)?.checked)
    .map(({ p, i }) => ({ ...p, delta: Number(read(`d${i}`)?.value ?? p.delta) || 0, note: String(read(`n${i}`)?.value ?? p.note), hidden: !!read(`h${i}`)?.checked }))
    .filter((p) => p.delta !== 0);

  /** The proposals kept, written: one change each, the note with it. */
  L.applyNoteProposals = (record, proposals = [], { at = new Date().toISOString(), gameDate = null, by = "gm", characters = [] } = {}) => {
    let next = record, applied = 0;
    for (const p of proposals) {
      // One for the whole party moves every character the same step (0.72.0).
      const ids = p?.all ? (characters ?? []).map((c) => c?.id ?? c).filter(Boolean) : [p?.charId];
      if (!p?.key || !Number(p.delta)) continue;
      for (const charId of ids) {
        if (!charId) continue;
        const before = next;
        next = L.applyFeeling(next, p.key, charId, { delta: Number(p.delta), note: p.note ?? "", at: p.at ?? at, gameDate: p.at ? null : gameDate, by, hidden: !!p.hidden, refs: p.refs ?? null });
        if (next !== before) applied += 1;
      }
    }
    return { record: next, applied };
  };

  /**
   * The meetings kept, written (0.72.0):
   * each a meeting of its session's title and date, put in date order so the first is the earliest session that names them, and
   * marked with its session so a second read never counts it twice. `line` gives its What befell line.
   */
  L.applyNoteMeetings = (record, meetings = [], { line = null } = {}) => {
    let next = record, applied = 0;
    const touched = new Set();
    for (const x of meetings ?? []) {
      const e0 = next?.subjects?.[x?.key];
      if (!e0 || !x.at) continue;
      const from = L.noteSourceKey({ label: x.label, at: x.at });
      if (L.notesMetOf(e0).includes(from)) continue;
      if (next === record) next = clone(record);
      const e = next.subjects[x.key];
      const m = { how: "notes", sceneId: null, scene: clean(x.label, 120), at: x.at, gameDate: null, party: [], notes: from };
      const met = e.met ?? L.emptyMet();
      const all = [...(met.meetings ?? []), m].sort((a, b) => timeOf(a.at) - timeOf(b.at));
      const first = met.first && timeOf(met.first.at) <= timeOf(m.at) ? met.first : m;
      const last = met.last && timeOf(met.last.at) >= timeOf(m.at) ? met.last : m;
      // Every session counted kept apart from the meetings, which keep only the last twenty (0.73.0: a long campaign's early
      // sessions rolled off and would be offered again).
      e.met = { ...met, count: (met.count ?? 0) + 1, first, last, meetings: all.slice(-20), notes: [...new Set([...(met.notes ?? []), from])] };
      if (typeof line === "function") e.befell = [...(e.befell ?? []), { text: line(m), at: m.at, gameDate: null, by: "gm", meeting: true }];
      touched.add(x.key);
      applied += 1;
    }
    return { record: next, applied, keys: [...touched] };
  };
  /**
   * Whether the players may read a line from the GM's notes (0.74.0): every face it names known to
   * them, and none of them masked (the notes write the real name).
   */
  L.notesLineShown = (record, faces = []) => (faces ?? []).every((k) => { const e = record?.subjects?.[k]; return !!e && !e.extra && L.isPlayerVisible(e) && !(e.mask?.masked && !e.mask?.revealed); });
  /** What the GM kept of the deeds heard in the recording: h<k> ticked. */
  L.keptHeard = (out, read = () => null) => (out?.heard ?? []).filter((_, k) => !!read(`h${k}`)?.checked);
  /** Deeds heard at the table, written (0.76.0): once each, by their session, speaker and time. */
  L.applyHeardDeeds = (record, heard = []) => {
    let next = record, applied = 0;
    for (const h of heard ?? []) {
      if (!h?.char || !h.at || !["crit", "fumble", "kill", "fell"].includes(h.kind)) continue;
      const sk = L.noteSourceKey({ label: h.label, at: h.at });
      const ref = `heard:${sk}:${h.speaker}:${h.time}:${h.kind}:${h.char}`;
      if ((next.deeds ?? []).some((d) => d.ref === ref) || L.deedRolledAway?.(next, { at: h.at, day: String(h.at).slice(0, 10) })) continue;
      if (next === record) next = clone(record);
      next.deeds = [...(next.deeds ?? []), { id: newId("d"), source: "heard", kind: h.kind, char: h.char, target: null, session: sk, label: clean(h.label, 120), at: h.at, day: String(h.at).slice(0, 10), text: h.text, ref }];
      applied += 1;
    }
    return { record: L.capDeeds?.(next) ?? next, applied };
  };
  /** What the GM kept of the lines in the review: b<j> ticked. */
  L.keptLines = (out, read = () => null) => (out?.lines ?? []).filter((_, j) => !!read(`b${j}`)?.checked);
  /**
   * The lines kept, written (0.74.0):
   * a face's line to its What befell, dated to its session and marked with it; every line, once, to its session's record
   * (record.sessions: label, date, events in the notes' order, each with the faces and characters it names). Never twice.
   */
  L.applyNoteLines = (record, lines = []) => {
    let next = record, applied = 0;
    const touched = new Set();
    const own = () => { if (next === record) next = clone(record); return next; };
    for (const l of lines ?? []) {
      if (!l?.text || !l.at) continue;
      const sk = L.noteSourceKey({ label: l.label, at: l.at });
      if (l.key) {
        const e = next.subjects?.[l.key];
        if (!e) continue;
        if (!(e.befell ?? []).some((b) => b.session === sk && b.text === l.text)) {
          own().subjects[l.key].befell = [...(next.subjects[l.key].befell ?? []), { text: l.text, at: l.at, gameDate: null, by: "gm", session: sk, faces: [...new Set([l.key, ...(l.faces ?? [])])] }];
          touched.add(l.key);
          applied += 1;
        }
      }
      const sessions = next.sessions ?? [];
      const sess = sessions.find((x) => x.key === sk);
      if (sess?.events?.some((ev) => ev.text === l.text)) continue;
      own();
      const event = { text: l.text, faces: [...new Set(l.faces ?? (l.key ? [l.key] : []))], chars: [...new Set(l.chars ?? [])], lineNo: l.lineNo ?? 0 };
      if (sess) next.sessions = sessions.map((x) => (x.key === sk ? { ...x, events: [...x.events, event].sort((a, b) => a.lineNo - b.lineNo) } : x));
      else next.sessions = [...sessions, { key: sk, label: clean(l.label, 120), at: l.at, events: [event] }].sort((a, b) => timeOf(a.at) - timeOf(b.at));
      if (!l.key) applied += 1;
    }
    // Its deeds (0.75.0), once a line however many faces it sits under.
    for (const l of lines ?? []) for (const d of l?.deeds ?? []) {
      if (!l.at) continue;
      const sk = L.noteSourceKey({ label: l.label, at: l.at });
      if ((next.deeds ?? []).some((x) => x.source === "notes" && x.session === sk && x.text === l.text && x.kind === d.kind && x.char === d.char) || L.deedRolledAway?.(next, { at: l.at, day: String(l.at).slice(0, 10) })) continue;
      own();
      next.deeds = [...(next.deeds ?? []), { id: newId("d"), source: "notes", kind: d.kind, char: d.char, target: d.target ?? null, session: sk, label: clean(l.label, 120), at: l.at, day: String(l.at).slice(0, 10), text: l.text }];
    }
    return { record: L.capDeeds?.(next) ?? next, applied, keys: [...touched] };
  };
  /** What a record already holds from notes, for readNotes' `written`: "session|face key or *|line". */
  L.notesWritten = (record) => {
    const out = new Set();
    for (const [key, e] of Object.entries(record?.subjects ?? {})) for (const b of e?.befell ?? []) if (b.session) out.add(`${b.session}|${key}|${b.text}`);
    for (const x of record?.sessions ?? []) for (const ev of x.events ?? []) if (!ev.faces?.length) out.add(`${x.key}|*|${ev.text}`);
    return out;
  };
  /** Every change a notes line already made (1.19.0): "face|character|session|line", and "face|*|session|line" when the whole party moved. */
  L.notesApplied = (record) => {
    const out = new Set();
    for (const [key, e] of Object.entries(record?.subjects ?? {})) for (const [charId, row] of Object.entries(e?.feelings ?? {})) for (const l of row?.log ?? []) for (const ref of l.refs ?? []) { out.add(`${key}|${charId}|${ref}`); out.add(`${key}|*|${ref}`); }
    return out;
  };
  /** The lines of the sessions already in the record, each with its session (1.19.0), for telling a repeat and saying of what. */
  L.notesEarlier = (record) => (record?.sessions ?? []).flatMap((x) => (x.events ?? []).map((e) => ({ text: e.text, label: x.label ?? "", key: x.key ?? null })));
  /** A file read before comes in with nothing ticked (1.19.0): the GM ticks what is new. `before[i]` is truthy for each such source. */
  L.untickReadBefore = (out, before = []) => {
    if (!before.some(Boolean)) return out;
    for (const k of ["proposals", "meetings", "lines", "heard"]) for (const x of out?.[k] ?? []) if (before[x.source]) x.ticked = false;
    return out;
  };
  /** The sessions a face's tracker already counts (0.73.0): the kept list, and any notes meeting from before it was kept. */
  L.notesMetOf = (entry) => [...new Set([...(entry?.met?.notes ?? []), ...(entry?.met?.meetings ?? []).map((m) => m.notes)].filter(Boolean))];
  /** What the GM kept of the meetings in the review: m<i> ticked. */
  L.keptMeetings = (out, read = () => null) => (out?.meetings ?? []).filter((_, i) => !!read(`m${i}`)?.checked);
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/notes.js");
