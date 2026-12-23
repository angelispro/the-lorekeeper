globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Which knowledge skill a subject belongs to, and what band a roll earns.
(() => {
  const L = globalThis.Lorekeeper;

  /** The creature types each knowledge skill covers. A type in none of them belongs to any skill. */
  L.NATURAL = Object.freeze({
    arc: ["aberration", "construct", "elemental", "monstrosity", "dragon"],
    his: ["humanoid", "giant"],
    nat: ["beast", "fey", "plant", "ooze"],
    rel: ["undead", "fiend", "celestial"]
  });

  /**
   * @param {object} subject
   * @param {{skill?: string|null}} [ruling]  a ruling's Skill line wins
   * @returns {string|null} a skill id, or null for any skill
   */
  L.naturalSkill = (subject, ruling = null) => {
    if (ruling?.skill && L.SKILLS.includes(ruling.skill)) return ruling.skill;
    if (subject?.kind === "Places") return "his";
    if (subject?.kind === "Lore") return null;
    // Read as words (0.50.0): "Humanoid (Human)" is History's, as "humanoid" is.
    const type = L.typeWord ? L.typeWord(subject?.creatureType) : String(subject?.creatureType ?? "").toLowerCase();
    return Object.keys(L.NATURAL).find((skill) => L.NATURAL[skill].includes(type)) ?? null;
  };

  /** A relic is read with Arcana. */
  L.relicSkill = () => "arc";

  /** The highest band whose DC the total reaches, or null. */
  L.bandFor = (total, dcs = L.DEFAULT_DCS) => {
    const t = Number(total);
    let earned = null;
    for (const band of L.BANDS) if (Number.isFinite(t) && t >= Number(dcs?.[band] ?? L.DEFAULT_DCS[band])) earned = band;
    return earned;
  };

  const lower = (band) => (band ? L.BANDS[L.BANDS.indexOf(band) - 1] ?? null : null);

  /**
   * A roll with the subject's natural skill reads the band straight; another
   * knowledge skill earns one band lower, unless the GM treats it as natural.
   */
  L.earnedBand = ({ total, skill, natural = null, dcs = L.DEFAULT_DCS, treatAsNatural = false } = {}) => {
    const dropped = !!natural && natural !== skill && !treatAsNatural;
    const band = L.bandFor(total, dcs);
    return { band: dropped ? lower(band) : band, dropped };
  };

  /** Every band up to and including `earned` the party does not hold, lowest first. */
  L.bandsToSend = (earned, held = []) => {
    if (!earned) return [];
    return L.BANDS.slice(0, L.BANDS.indexOf(earned) + 1).filter((b) => !held.includes(b));
  };

  // ---- What the bands are called (0.101.0) ----
  /** Ready-made names: the Norse saga's are the language file's own (null), the rest words of their own. */
  L.BAND_PRESETS = Object.freeze({
    norse: null,
    gothic: Object.freeze({ common: "Village talk", learned: "Hunters' lore", secret: "What the dark keeps" }),
    city: Object.freeze({ common: "Street talk", learned: "Scholars' notes", secret: "Sealed records" }),
    plain: Object.freeze({ common: "Common", learned: "Learned", secret: "Secret" })
  });
  const tidyName = (x) => String(x ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  /** A set of three names, or null when any is missing (the language file's then). */
  const nameSet = (x) => { if (!x) return null; const out = Object.fromEntries(L.BANDS.map((b) => [b, tidyName(x[b])])); return L.BANDS.every((b) => out[b]) ? out : null; };
  /** A world's band words: people's (null: the saga's), beasts' when they have their own (null: as people's). */
  // What each band means in this world (0.103.0), each up to 120 letters; a band left empty says the saga's.
  const meanings = (x) => Object.fromEntries(L.BANDS.map((b) => [b, String(x?.[b] ?? "").replace(/\s+/g, " ").trim().slice(0, 120)]).filter(([, v]) => v));
  L.bandWordsOf = (saved = {}) => ({ people: nameSet(saved?.people), beasts: saved?.beastsOwn ? nameSet(saved?.beasts) : null, beastsOwn: !!saved?.beastsOwn, meaning: meanings(saved?.meaning) });
  /** A band's name for a face of this kind: beasts' own where set, else people's, else the language file's. */
  L.bandName = (band, { kind = "People", words = null, t = (k) => k, heading = false } = {}) => {
    const set = (kind === "Beasts" && words?.beasts) || words?.people;
    return set?.[band] || t(heading ? `LOREKEEPER.Glimpse.Band.${band}` : `LOREKEEPER.Tier.${band}`);
  };

  // ---- Fame and home ground (0.86.0) ----
  /** How far fame moves a face's DCs, either way. */
  L.FAME_RANGE = 5;
  /** A face's fame: -5 (famous, easier to know) to +5 (obscure, harder); 0 when unset. */
  L.fameOf = (entry) => Math.max(-L.FAME_RANGE, Math.min(L.FAME_RANGE, Math.round(Number(entry?.fame) || 0)));
  /** The DCs moved by a fame, never below 1. */
  L.dcsWithFame = (dcs = L.DEFAULT_DCS, shift = 0) => {
    const base = dcs ?? L.DEFAULT_DCS;
    if (!shift) return base;
    return Object.fromEntries(L.BANDS.map((b) => [b, Math.max(1, (Number(base[b]) || L.DEFAULT_DCS[b]) + shift)]));
  };
  /** A face's DCs: the world's (or `base`) moved by its fame. A ruling's own DCs are the GM's word and are never moved. */
  L.faceDcs = (record, key, base = L.DEFAULT_DCS) => L.dcsWithFame(base, key ? L.fameOf(record?.subjects?.[key]) : 0);

  const TITLES = ["jarl", "king", "queen", "prince", "princess", "lord", "lady", "count", "countess", "baron", "baroness", "duke", "duchess", "burgomaster", "chieftain", "chief", "high priest", "high priestess", "abbot", "archmage", "emperor", "empress", "thane", "warlord"];
  /**
   * What fame the Lorekeeper would suggest for a face, and why: one going by another name is hard to know (+3), a legend easy (-3),
   * a titled one (a jarl, a burgomaster) or a mighty foe known (-2); anyone else neither.
   * @param {{name?: string, masked?: boolean, legendary?: boolean, cr?: number|null}} facts
   * @returns {{shift: number, why: string, title?: string}}  `why`: masked, legendary, title, mighty or none
   */
  L.fameSuggest = ({ name = "", masked = false, legendary = false, cr = null } = {}) => {
    if (masked) return { shift: 3, why: "masked" };
    if (legendary) return { shift: -3, why: "legendary" };
    const words = ` ${String(name ?? "").toLowerCase().replace(/[^\p{L}\s]+/gu, " ").replace(/\s+/g, " ")} `;
    const title = TITLES.find((x) => words.includes(` ${x} `));
    if (title) return { shift: -2, why: "title", title };
    if (Number(cr) >= 10) return { shift: -2, why: "mighty" };
    return { shift: 0, why: "none" };
  };

  /** What home ground adds to a read. */
  L.HOME_BONUS = 2;
  // Which of a character's homes a face stands in, and of what kind (0.127.0: the line a player reads depends on it).
  const homeMatch = (record, key, actorId) => {
    const homes = record?.homes?.[actorId] ?? [];
    const e = key ? record?.subjects?.[key] : null;
    if (!e || !Array.isArray(homes) || !homes.length) return null;
    for (const h of homes) {
      const [kind, ...rest] = String(h).split(":");
      const what = rest.join(":");
      if (kind === "place" && what && e.place === what) return { kind, place: what };
      if (kind === "chapter" && what && e.chapter === what) return { kind, place: what };
      if (kind === "faction" && (e.factions ?? []).includes(what)) { const faction = (record.factions ?? []).find((f) => f.id === what) ?? null; return { kind, faction, place: faction?.name ?? what }; }
    }
    return null;
  };
  /**
   * A character's home ground on a face (0.86.0): the face's place (its board place, 0.86.1: found live, Raiders' chapters are
   * bare "Chapter 3" while its faces' places read "Chapter 3: Drifthall"), its chapter or one of its factions among the places
   * the GM said the character is from (`record.homes[actorId]`: "place:<name>", "chapter:<name>" or "faction:<id>"). Null when none.
   * @returns {{bonus: number, place: string}|null}
   */
  L.homeGround = (record, key, actorId) => { const m = homeMatch(record, key, actorId); return m ? { bonus: L.HOME_BONUS, place: m.place } : null; };
  /**
   * The home-ground line whispered to a reader (0.127.0, review: it named a face's hidden faction, or its chapter, to a player):
   * a board place as it is, a faction only once this reader may see the face wears it, never a chapter. "" with no home ground.
   */
  L.homeLine = (record, key, actorId, { character = "", viewerId = null, t = (k) => k } = {}) => {
    const m = homeMatch(record, key, actorId);
    if (!m) return "";
    const told = m.kind === "place" || (m.kind === "faction" && !!L.factionSeenOn?.(record, m.faction, key, viewerId));
    return t(told ? "LOREKEEPER.Home.Line" : "LOREKEEPER.Home.LineBare", { character, bonus: L.HOME_BONUS, place: told ? m.place : "" });
  };
  /** The record with a character's home ground set (an empty list clears it). Pure. */
  L.setHomes = (record, actorId, list = []) => {
    const next = structuredClone(record ?? {});
    const clean = [...new Set((list ?? []).map(String).filter((h) => /^(place|chapter|faction):./.test(h)))];
    next.homes = { ...(next.homes ?? {}) };
    if (clean.length) next.homes[actorId] = clean; else delete next.homes[actorId];
    return next;
  };
  /** The record with a face's fame set (0 clears it). Pure. */
  L.setFame = (record, key, shift) => {
    if (!record?.subjects?.[key]) return record;
    const next = structuredClone(record);
    const n = L.fameOf({ fame: shift });
    if (n) next.subjects[key].fame = n; else delete next.subjects[key].fame;
    return next;
  };

  /**
   * The faces whose lore leaves a band empty (0.86.0): a roll that earns it hands over nothing. Met faces
   * first, then by name. `loreOf(key)` gives the bands as a roll reads them (before any monster book fills them).
   */
  L.thinPages = (rows = []) => (rows ?? [])
    .map((r) => ({ ...r, empty: L.BANDS.filter((b) => !(r.bands?.[b]?.length)) }))
    .filter((r) => r.empty.length)
    .sort((a, b) => (Number(!!b.met) - Number(!!a.met)) || String(a.name).localeCompare(String(b.name)));

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[c]);
  /**
   * Pages with nothing for a band, the window's HTML (0.86.0). `rows`: L.thinPages rows, each with `dcs`;
   * `show`: met, all or chapter; `total`: the faces looked at.
   */
  L.thinPagesHtml = (rows = [], { show = "met", total = 0, chapter = "", reading = false, t = (k) => k } = {}) => {
    const chip = (id, label) => `<button type="button" class="lk-chip${show === id ? " on" : ""}" data-action="thinShow" data-show="${id}" aria-pressed="${show === id}">${esc(label)}</button>`;
    const head = `<p class="lk-muted">${esc(t("LOREKEEPER.Thin.Lead"))}</p><div class="lk-thin-filter">${chip("met", t("LOREKEEPER.Thin.Met"))}${chip("all", t("LOREKEEPER.Thin.All"))}${chapter ? chip("chapter", chapter) : ""}`
      + `<span class="lk-muted lk-thin-count">${esc(t("LOREKEEPER.Thin.Count", { n: rows.length, total }))}</span><button type="button" class="lk-link-button" data-action="thinAgain"><i class="fa-solid fa-rotate"></i> ${esc(t("LOREKEEPER.Thin.Again"))}</button>`
      + `<button type="button" class="lk-link-button" data-action="thinDraft"><i class="fa-solid fa-feather-pointed"></i> ${esc(t("LOREKEEPER.Draft.Title"))}</button></div>`;
    if (reading) return `${head}<p class="lk-muted">${esc(t("LOREKEEPER.Thin.Reading"))}</p>`;
    if (!rows.length) return `${head}<p class="lk-muted">${esc(t("LOREKEEPER.Thin.None"))}</p>`;
    const cell = (r, b) => (r.empty.includes(b) ? `<td class="lk-thin-miss">${esc(t("LOREKEEPER.Thin.Nothing"))}</td>` : `<td class="lk-thin-ok" aria-label="${esc(t("LOREKEEPER.Thin.Written"))}"><i class="fa-solid fa-check"></i></td>`);
    const th = L.BANDS.map((b) => `<th>${esc(t(`LOREKEEPER.Tier.${b}`))}</th>`).join("");
    const body = rows.map((r) => `<tr><td><button type="button" class="lk-link-button" data-action="thinOpen" data-key="${esc(r.key)}">${esc(r.name)}</button>${r.met ? ` <span class="lk-muted">${esc(t("LOREKEEPER.Thin.MetTag"))}</span>` : ""}${r.ruling ? ` <span class="lk-muted">${esc(t("LOREKEEPER.Thin.RulingTag"))}</span>` : ""}</td>`
      + `${L.BANDS.map((b) => cell(r, b)).join("")}<td class="lk-muted">${r.dcs ? esc(L.BANDS.map((b) => r.dcs[b]).join(" / ")) : ""}</td>`
      + `<td><button type="button" class="lk-thin-write" data-action="thinWrite" data-key="${esc(r.key)}"${r.ruling ? ` data-ruling="1"` : ""}><i class="fa-solid fa-pen-nib"></i> ${esc(t("LOREKEEPER.Thin.Write"))}</button></td></tr>`).join("");
    return `${head}<div class="lk-thin-scroll"><table class="lk-thin"><thead><tr><th>${esc(t("LOREKEEPER.Thin.Face"))}</th>${th}<th>${esc(t("LOREKEEPER.Thin.Dcs"))}</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`;
  };

  /**
   * Catch up (0.95.0): one review list of what the Lorekeeper missed, from every source at once, each row
   * ticked or not and marked with where it came from. `model`: { chat: [{key, name, count, places}], books: [{key, name}],
   * chapters: [{chapter, count, met}], reading }. Read my notes keeps its own review, a button away.
   */
  L.catchUpHtml = (model = {}, { t = (k) => k } = {}) => {
    const lead = `<p class="lk-muted">${esc(t("LOREKEEPER.CatchUp.Lead"))}</p>`;
    const notes = `<button type="button" data-action="catchNotes"><i class="fa-solid fa-feather-pointed"></i> ${esc(t("LOREKEEPER.CatchUp.Notes"))}</button>`;
    if (model.reading) return `${lead}<p class="lk-muted">${esc(t("LOREKEEPER.CatchUp.Reading"))}</p>`;
    const src = (key) => `<span class="lk-catch-src">${esc(t(CATCH_SRC[key]))}</span>`;
    const chat = (model.chat ?? []).map((r) => `<label class="lk-catch-row"><input type="checkbox" data-catch="chat" value="${esc(r.key)}" checked /> <span><b>${esc(r.name)}</b> ${esc(t(r.count === 1 ? "LOREKEEPER.CatchUp.MetOnce" : "LOREKEEPER.CatchUp.MetTimes", { n: r.count }))}${r.places.length ? ` <span class="lk-muted">${esc(r.places.slice(0, 3).join(", "))}</span>` : ""}</span>${src("chat")}</label>`).join("");
    // The books' row ticks all its faces; each face has its own tick too (1.19.0, the GM: one bad match meant none at all).
    const books = (model.books ?? []).length ? `<div class="lk-catch-books"><label class="lk-catch-row"><input type="checkbox" data-catch="books" value="1" checked /> <span><b>${esc(t("LOREKEEPER.CatchUp.BooksRow", { n: model.books.length }))}</b> <span class="lk-muted">${esc(t("LOREKEEPER.CatchUp.BooksEach"))}</span></span>${src("books")}</label>`
      + model.books.map((b) => `<label class="lk-catch-row lk-catch-sub"><input type="checkbox" data-catch="book" value="${esc(b.key)}" checked /> <span>${esc(b.name)}</span></label>`).join("") + `</div>` : "";
    const chapters = (model.chapters ?? []).filter((c) => c.count > c.met).map((c) => `<label class="lk-catch-row"><input type="checkbox" data-catch="chapter" value="${esc(c.chapter)}" /> <span><b>${esc(t("LOREKEEPER.CatchUp.ChapterRow", { chapter: c.chapter }))}</b> <span class="lk-muted">${esc(t("LOREKEEPER.CatchUp.ChapterPeople", { n: c.count - c.met }))}</span></span>${src("chapters")}</label>`).join("");
    // Lines spoken as a name with no actor (1.19.0): one matched to a face is a row to tick (unticked: the GM checks the match).
    const sk = model.skips ?? {};
    const named = (sk.aliases ?? []).filter((a) => a.key).map((a) => `<label class="lk-catch-row"><input type="checkbox" data-catch="alias" value="${esc(a.alias)}" /> <span><b>${esc(a.name)}</b> ${esc(t("LOREKEEPER.CatchUp.AliasRow", { n: a.n, alias: a.alias }))}</span>${src("chat")}</label>`).join("");
    const loose = (sk.aliases ?? []).filter((a) => !a.key);
    const passed = [loose.length ? t("LOREKEEPER.CatchUp.SkipAlias", { n: loose.reduce((x, a) => x + a.n, 0), names: loose.slice(0, 6).map((a) => `${a.alias} ${a.n}`).join(", ") + (loose.length > 6 ? "\u2026" : "") }) : "",
      sk.asCharacter ? t("LOREKEEPER.CatchUp.SkipCharacter", { n: sk.asCharacter }) : "", sk.gone ? t("LOREKEEPER.CatchUp.SkipGone", { n: sk.gone }) : ""].filter(Boolean);
    const skipped = passed.length ? `<details class="lk-catch-skips"><summary class="lk-muted">${esc(t("LOREKEEPER.CatchUp.Skipped"))}</summary><ul>${passed.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></details>` : "";
    const empty = !chat && !books && !chapters && !named;
    return `${lead}${empty ? `<p>${esc(t("LOREKEEPER.CatchUp.Nothing"))}</p>` : `<div class="lk-catch-list">${chat}${named}${books}${chapters}</div>`}${skipped}`
      + `<div class="lk-draft-actions">${empty ? "" : `<button type="button" class="lk-draft-go" data-action="catchApply"><i class="fa-solid fa-check"></i> ${esc(t("LOREKEEPER.CatchUp.Apply"))}</button>`}${notes}<button type="button" data-action="catchAgain"><i class="fa-solid fa-rotate"></i> ${esc(t("LOREKEEPER.Thin.Again"))}</button></div>`;
  };
  const CATCH_SRC = { chat: "LOREKEEPER.CatchUp.Src.chat", books: "LOREKEEPER.CatchUp.Src.books", chapters: "LOREKEEPER.CatchUp.Src.chapters" };

  /**
   * A session wrapped (0.96.0): its story first (the saga's opening words), what it held, then what to prep
   * before the next: faces met with an empty band, ties ready to tell, the session's notes. `m`: L.wrapUpModel's, `empty` the
   * faces met with a band a roll would hand nothing (null while read).
   */
  L.wrapUpHtml = (m, { empty = null, t = (k) => k } = {}) => {
    const held = [m.met.length ? t("LOREKEEPER.WrapUp.Met", { n: m.met.length, names: m.met.slice(0, 4).join(", ") + (m.met.length > 4 ? "\u2026" : "") }) : "",
      m.learned ? t("LOREKEEPER.WrapUp.Learned", { n: m.learned }) : "", m.told ? t("LOREKEEPER.WrapUp.Told", { n: m.told }) : ""].filter(Boolean);
    const prep = (text, action, label) => `<div class="lk-set-row lk-set-tool"><span class="lk-set-words"><b>${esc(text)}</b></span><button type="button" data-action="${action}">${esc(t(label))}</button></div>`;
    const preps = [empty === null ? `<p class="lk-muted">${esc(t("LOREKEEPER.WrapUp.Reading"))}</p>` : empty.length ? prep(t("LOREKEEPER.WrapUp.Empty", { n: empty.length, names: empty.slice(0, 3).join(", ") + (empty.length > 3 ? "\u2026" : "") }), "wrapGaps", "LOREKEEPER.Gaps.Title") : "",
      m.ready ? prep(t("LOREKEEPER.WrapUp.Ready", { n: m.ready }), "wrapTies", "LOREKEEPER.TieDesk.Title") : "",
      prep(t("LOREKEEPER.WrapUp.Notes"), "wrapNotes", "LOREKEEPER.CatchUp.Notes")].filter(Boolean).join("");
    // 1.23.0 (the Scroll): the story sits over its wax seal (`m.seal`: the session's number, 0 for a quill, absent for none).
    const seal = m.story && m.seal !== undefined && m.seal !== null ? L.waxSealHtml?.(m.seal, { t }) ?? "" : "";
    return `<div class="lk-wrap"><div class="lk-saga-told"><h3 class="lk-wrap-title">${esc(m.title)}</h3>${m.story ? `<p class="lk-wrap-story">${esc(m.story)}</p>` : ""}${seal}</div>`
      + (held.length ? `<p class="lk-muted">${esc(held.join(" \u00b7 "))}</p>` : "")
      // 1.18.0: what changed in Raiders Campaign Journals tonight (choices, clocks, beats). GM only, like this window.
      + (m.journals?.length ? `<h4>${esc(t("LOREKEEPER.WrapUp.Journals"))}</h4><ul class="lk-wrap-journals">${m.journals.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`
        + `<p class="lk-muted">${esc(t("LOREKEEPER.WrapUp.JournalsNote"))}</p>` : "")
      // 1.68.0: who had the light tonight (Table Dock's spotlight). GM only, like this window.
      + (m.light ? `<h4>${esc(t("LOREKEEPER.WrapUp.Light"))}</h4><p class="lk-wrap-light">${esc(m.light)}</p><p class="lk-muted">${esc(t("LOREKEEPER.WrapUp.LightNote"))}</p>` : "")
      + `<h4>${esc(t("LOREKEEPER.WrapUp.Before"))}</h4>${preps}`
      + `<div class="lk-draft-actions"><button type="button" class="lk-draft-go" data-action="wrapSaga"><i class="fa-solid fa-book-skull"></i> ${esc(t("LOREKEEPER.WrapUp.ReadSaga"))}</button></div></div>`;
  };
  /**
   * The wrap-up's story (1.19.3, found live: "passedAt Rockpike Tower", "Dragon.Once", "Erling Lutaa natural twenty"): the saga
   * page's words with its blocks kept apart. A block that ends with no stop gets one, a heading (a hero's name) a colon, and a
   * space follows each; cut at `max` on a whole word with an ellipsis. Pure.
   */
  L.wrapUpStory = (html, { max = 420 } = {}) => {
    const marked = String(html ?? "").replace(/<\/h[1-6]\s*>/gi, "\u0002")
      .replace(/<br\s*\/?>|<\/(?:p|li|div|blockquote|section|ul|ol|tr|dd|dt)\s*>/gi, "\u0001");
    const parts = L.stripTags(marked).split(/([\u0001\u0002])/);
    const pieces = [];
    for (let i = 0; i < parts.length; i += 2) {
      const piece = parts[i].trim();
      if (!piece) continue;
      const ended = /[.!?\u2026:;][)"'\u201d\u2019\]]*$/.test(piece);
      pieces.push(ended ? piece : `${piece}${parts[i + 1] === "\u0002" ? ":" : "."}`);
    }
    const story = pieces.join(" ");
    return story.length > max ? `${story.slice(0, max).replace(/\s\S*$/, "")}\u2026` : story;
  };
  /** What a session held, between two moments (ms): the faces met, the bands and clues learned, the ties told. Pure. */
  L.wrapUpModel = (record, { since = 0, until = Date.now(), title = "", story = "" } = {}) => {
    const at = (x) => Date.parse(x ?? "") || 0;
    const inSpan = (x) => { const n = at(x); return n >= since && n <= until; };
    const met = Object.values(record?.subjects ?? {}).filter((e) => !e.extra && (e.met?.meetings ?? []).some((mt) => inSpan(mt.at))).map((e) => e.mask?.realName || e.name);
    const learned = Object.values(record?.subjects ?? {}).reduce((n, e) => n + L.BANDS.filter((b) => e.bands?.[b] && inSpan(e.bands[b].lastAt ?? e.bands[b].at)).length, 0);
    const told = (record?.ties ?? []).filter((x) => x.revealed && inSpan(x.revealedAt)).length;
    const ready = typeof L.partyTiesModel === "function" ? L.partyTiesModel(record).rows.filter((r) => !r.known && r.canReveal).length : 0;
    return { title, story, met, metKeys: Object.entries(record?.subjects ?? {}).filter(([, e]) => !e.extra && (e.met?.meetings ?? []).some((mt) => inSpan(mt.at))).map(([k]) => k), learned, told, ready };
  };

  /** Is it working? (0.95.0, 5B): the self-check's lines with a light each, what needs attention first, then Run them all. */
  L.healthHtml = (check, { t = (k) => k } = {}) => {
    if (!check) return `<p class="lk-muted">${esc(t("LOREKEEPER.Health.Checking"))}</p>`;
    const tidy = check.oldAliases ? `<div class="lk-draft-actions"><button type="button" data-action="healthAliases"><i class="fa-solid fa-font"></i> ${esc(t("LOREKEEPER.OldAlias.Title"))}</button></div>` : "";
    const row = (text, ok) => `<div class="lk-health-row"><span class="lk-health-light ${ok ? "ok" : "warn"}" aria-label="${esc(t(ok ? "LOREKEEPER.Health.Ok" : "LOREKEEPER.Health.Look"))}"></span><span>${esc(text)}</span></div>`;
    return `<div class="lk-health">${check.warnings.map((w) => row(w, false)).join("")}${tidy}${check.lines.filter((l) => !check.warnings.includes(l)).map((l) => row(l, true)).join("")}`
      + `<p class="lk-muted">${esc(t("LOREKEEPER.Health.RunLead"))}</p><div class="lk-draft-actions"><button type="button" class="lk-draft-go" data-action="healthRun"><i class="fa-solid fa-play"></i> ${esc(t("LOREKEEPER.Health.Run"))}</button>`
      + `<button type="button" data-action="healthAgain"><i class="fa-solid fa-rotate"></i> ${esc(t("LOREKEEPER.Thin.Again"))}</button><button type="button" data-action="healthPost"><i class="fa-solid fa-comment"></i> ${esc(t("LOREKEEPER.Health.Post"))}</button></div></div>`;
  };
  /** Backups and moving (0.95.0, 4B): the backups newest first, a Restore each; Save, Load, the compendium and Prune above. */
  L.backupsHtml = (rows = [], { kb = 0, t = (k) => k } = {}) => {
    const btn = (action, icon, key) => `<button type="button" data-action="${action}"><i class="fa-solid ${icon}"></i> ${esc(t(key))}</button>`;
    const top = `<div class="lk-draft-actions lk-backups-top">${btn("backupSave", "fa-file-export", "LOREKEEPER.Backups.Save")}${btn("backupLoad", "fa-file-import", "LOREKEEPER.Backups.Load")}${btn("backupCompendium", "fa-book-atlas", "LOREKEEPER.Backups.Compendium")}${btn("backupPrune", "fa-scissors", "LOREKEEPER.Backups.Prune")}</div>`;
    const list = rows.length ? rows.map((r, i) => `<div class="lk-set-row lk-backup-row"><span class="lk-set-words"><b>${esc(r.label)}</b></span><button type="button" data-action="backupRestore" data-index="${i}"><i class="fa-solid fa-clock-rotate-left"></i> ${esc(t("LOREKEEPER.Backups.Restore"))}</button></div>`).join("")
      : `<p class="lk-muted">${esc(t("LOREKEEPER.Restore.NoneAny"))}</p>`;
    return `${top}<p class="lk-muted">${esc(t("LOREKEEPER.Backups.Lead", { kb }))}</p><div class="lk-backup-list">${list}</div>`;
  };

  /** Fill in the gaps' steps (0.95.0): 1 profiles, 2 lore, 3 still empty, the one open marked. */
  L.gapsStepsHtml = (step = 1, { t = (k) => k } = {}) => `<nav class="lk-gaps-steps">${[1, 2, 3].map((n) => `<button type="button" class="lk-gaps-step${n === step ? " on" : ""}" data-action="gapsStep" data-step="${n}"${n === step ? ' aria-current="step"' : ""}>`
    + `<span class="lk-gaps-n">${n}</span> ${esc(t(GAPS_STEP[n]))}</button>`).join('<span class="lk-gaps-sep" aria-hidden="true">\u203a</span>')}</nav>`;
  const GAPS_STEP = { 1: "LOREKEEPER.Gaps.Step.profiles", 2: "LOREKEEPER.Gaps.Step.lore", 3: "LOREKEEPER.Gaps.Step.empty" };
  /**
   * Check first (0.120.0): what a paste of profiles will do, written nowhere yet. The counts; the faces it
   * folds into one; each stat block not found, with a box to name another (from `names`, the world's and compendiums' actors);
   * and every face's landing, folded away.
   */
  L.pasteCheckHtml = (plan, { names = [], t = (k) => k } = {}) => {
    // A count of none is dimmed (0.122.0, the look-over).
    const pill = (cls, text, n = 1) => `<span class="lk-pc-pill ${cls}${n ? "" : " none"}">${esc(text)}</span>`;
    const head = `<p class="lk-muted">${esc(t("LOREKEEPER.PasteCheck.Lead"))}</p><div class="lk-pc-pills">${pill("", t("LOREKEEPER.PasteCheck.Total", { n: plan.total }))}`
      + `${pill("ok", t("LOREKEEPER.PasteCheck.Join", { n: plan.join }), plan.join)}${pill("new", t("LOREKEEPER.PasteCheck.Make", { n: plan.make }), plan.make)}${pill("", t("LOREKEEPER.PasteCheck.Named", { n: plan.named }), plan.named)}`
      + `${plan.missing.length ? pill("bad", t("LOREKEEPER.PasteCheck.MissingN", { n: plan.missing.length })) : ""}</div>`;
    const folds = plan.folds.length ? `<section class="lk-pc-box"><h4>${esc(t("LOREKEEPER.PasteCheck.Folds"))}</h4>${plan.folds.map((f) => `<p><b>${esc(f.base)}</b>: ${esc(t("LOREKEEPER.PasteCheck.FoldOf", { list: f.names.join("; ") }))}</p>`).join("")}</section>`
      : `<p class="lk-muted lk-pc-nofold"><i class="fa-solid fa-check"></i> ${esc(t("LOREKEEPER.PasteCheck.NoFolds"))}</p>`;
    const list = names.length ? `<datalist id="lk-pc-blocks">${names.map((n) => `<option value="${esc(n)}"></option>`).join("")}</datalist>` : "";
    const missing = plan.missing.length ? `<section class="lk-pc-box"><h4>${esc(t("LOREKEEPER.PasteCheck.Missing"))}</h4><p class="lk-muted">${esc(t("LOREKEEPER.PasteCheck.MissingHint"))}</p>`
      + plan.missing.map((m, i) => `<div class="lk-pc-miss"><b>${esc(m.name)}</b><span class="lk-pc-want">${esc(m.want)}</span>`
        + `<input type="text" name="b${i}" data-name="${esc(m.name)}" list="lk-pc-blocks" placeholder="${esc(t("LOREKEEPER.PasteCheck.Pick"))}" /></div>`).join("") + `${list}</section>` : "";
    const HOW = { join: "LOREKEEPER.PasteCheck.HowJoin", make: "LOREKEEPER.PasteCheck.HowMake", name: "LOREKEEPER.PasteCheck.HowName", missing: "LOREKEEPER.PasteCheck.HowMissing" };
    const every = `<details class="lk-pc-every"><summary>${esc(t("LOREKEEPER.PasteCheck.Every"))}</summary><ul>${plan.rows.map((r) => `<li class="${esc(r.how)}"><b>${esc(r.name)}</b> `
      + `${esc(t(HOW[r.how], { face: r.face, block: r.block, want: r.want }))}</li>`).join("")}</ul></details>`;
    return `<div class="lk-pc">${head}${folds}${missing}${every}</div>`;
  };
  /** Step 1: how many faces still owe a profile, Fill from the book (when the campaign has one) and Paste profiles. */
  L.gapsProfilesHtml = ({ owed = null, book = null, off = false, books = true, t = (k) => k } = {}) => {
    const count = owed === null ? t("LOREKEEPER.Gaps.Counting") : owed ? t("LOREKEEPER.Gaps.Owed", { n: owed }) : t("LOREKEEPER.Gaps.NoneOwed");
    // 0.127.0 (review): `off`, the book's profiles are in the companion module that is off here: said instead of From {book}.
    // 1.74.2: with no book of profiles to fill from at all, that row is left out.
    const fill = !books ? "" : `<div class="lk-set-row lk-set-tool"><span class="lk-set-words"><b>${esc(t("LOREKEEPER.Fill.Button"))}</b><small>${esc(book && off ? t("LOREKEEPER.Fill.ExamplesOff", { book }) : book ? t("LOREKEEPER.Gaps.FillFrom", { book }) : t("LOREKEEPER.Gaps.NoBook"))}</small></span>`
      + `<button type="button" data-action="gapsFill"><i class="fa-solid fa-feather"></i> ${esc(t("LOREKEEPER.Tools.Run"))}</button></div>`;
    const paste = `<div class="lk-set-row lk-set-tool"><span class="lk-set-words"><b>${esc(t("LOREKEEPER.Import.Button"))}</b><small>${esc(t("LOREKEEPER.Import.LeadAi"))}</small></span>`
      + `<button type="button" data-action="gapsPaste"><i class="fa-solid fa-file-import"></i> ${esc(t("LOREKEEPER.Tools.Open"))}</button></div>`;
    // The formula for any AI (0.117.0, 34B), written by it and pasted back above.
    const ai = `<div class="lk-set-row lk-set-tool"><span class="lk-set-words"><b>${esc(t("LOREKEEPER.AiFile.Title"))}</b><small>${esc(t("LOREKEEPER.AiFile.ButtonHint"))}</small></span>`
      + `<button type="button" data-action="gapsAi"><i class="fa-solid fa-wand-magic-sparkles"></i> ${esc(t("LOREKEEPER.Tools.Open"))}</button></div>`;
    return `<div class="lk-gaps-profiles"><p class="lk-muted">${esc(t("LOREKEEPER.Gaps.ProfilesLead"))}</p><p class="lk-gaps-count"><b>${esc(count)}</b></p>${fill}${paste}${ai}`
      + `<div class="lk-draft-actions"><button type="button" class="lk-draft-go" data-action="gapsStep" data-step="2">${esc(t("LOREKEEPER.Gaps.Next"))} \u203a</button></div></div>`;
  };

  /**
   * Draft lore from profiles, one face at a time (0.87.0). `face`: {key, name, met, empty, have, lines, ruling, ownPage}; each
   * line a checkbox (ticked as drafted) and its words to change. A face with a ruling or a page of the GM's own is not
   * written over: it offers the writer instead.
   */
  L.draftHtml = (face, { at = 0, total = 0, written = 0, reading = false, t = (k) => k } = {}) => {
    const lead = `<p class="lk-muted">${esc(t("LOREKEEPER.Draft.Lead"))}</p>`;
    if (reading) return `${lead}<p class="lk-muted">${esc(t("LOREKEEPER.Draft.Reading"))}</p>`;
    if (!face) return `${lead}<p>${esc(t(total ? "LOREKEEPER.Draft.Done" : "LOREKEEPER.Draft.None", { n: written, total }))}</p>`;
    const band = (b) => `<span class="lk-draft-band ${esc(b)}">${esc(t(`LOREKEEPER.Tier.${b}`))}</span>`;
    const hints = { gm: "LOREKEEPER.Draft.HintGm", spoil: "LOREKEEPER.Draft.HintSpoil", masked: "LOREKEEPER.Draft.HintMasked" };
    const had = L.BANDS.filter((b) => face.have?.[b]?.length).map((b) => `<li>${band(b)} ${esc(face.have[b].join(" "))}</li>`).join("");
    const head = `<div class="lk-draft-head"><b>${esc(face.name)}</b>${face.met ? ` <span class="lk-muted">${esc(t("LOREKEEPER.Thin.MetTag"))}</span>` : ""}`
      + `<span class="lk-muted lk-draft-count">${esc(t("LOREKEEPER.Draft.Count", { at: at + 1, total }))}</span>`
      + `<button type="button" class="lk-link-button" data-action="draftOpen" data-key="${esc(face.key)}">${esc(t("LOREKEEPER.Draft.Profile"))}</button></div>`;
    if (face.ruling || face.ownPage) {
      return `${lead}${head}<p class="lk-muted">${esc(t(face.ruling ? "LOREKEEPER.Draft.Ruling" : "LOREKEEPER.Draft.OwnPage"))}</p>`
        + `<div class="lk-draft-actions"><button type="button" data-action="draftWriter" data-key="${esc(face.key)}"><i class="fa-solid fa-pen-nib"></i> ${esc(t("LOREKEEPER.Thin.Write"))}</button><button type="button" data-action="draftSkip">${esc(t("LOREKEEPER.Draft.Skip"))}</button></div>`;
    }
    const rows = face.lines.map((l, i) => `<div class="lk-draft-line" data-draft-line="${i}" data-band="${esc(l.band)}"><input type="checkbox"${l.tick ? " checked" : ""} aria-label="${esc(t("LOREKEEPER.Draft.Keep"))}">`
      + `<span class="lk-draft-what">${band(l.band)}${l.hint ? ` <small class="lk-draft-hint">${esc(t(hints[l.hint] ?? hints.gm))}</small>` : ""}<textarea rows="2" aria-label="${esc(t("LOREKEEPER.Draft.Words"))}">${esc(l.text)}</textarea></span></div>`).join("");
    return `${lead}${head}${had ? `<p class="lk-muted">${esc(t("LOREKEEPER.Draft.Kept"))}</p><ul class="lk-draft-had">${had}</ul>` : ""}<div class="lk-draft-lines">${rows}</div>`
      + `<div class="lk-draft-actions"><button type="button" class="lk-draft-go" data-action="draftWrite"><i class="fa-solid fa-feather-pointed"></i> ${esc(t("LOREKEEPER.Draft.Write"))}</button>`
      + `<button type="button" data-action="draftSkip">${esc(t("LOREKEEPER.Draft.Skip"))}</button>${at > 0 ? `<button type="button" data-action="draftBack">${esc(t("LOREKEEPER.Draft.Back"))}</button>` : ""}</div>`;
  };

  /**
   * Where the heroes are from, the window's HTML (0.86.0). `heroes`: [{id, name, homes: [{id, label}]}];
   * `chapters`, `factions`: what may be picked.
   */
  L.homesHtml = ({ heroes = [], places = [], chapters = [], factions = [] } = {}, { t = (k) => k } = {}) => {
    const lead = `<p class="lk-muted">${esc(t("LOREKEEPER.Home.Lead", { bonus: L.HOME_BONUS }))}</p>`;
    if (!heroes.length) return `${lead}<p class="lk-muted">${esc(t("LOREKEEPER.Home.NoHeroes"))}</p>`;
    const opts = (have) => `<option value="">${esc(t("LOREKEEPER.Home.Add"))}</option>`
      + (places.length ? `<optgroup label="${esc(t("LOREKEEPER.Home.Places"))}">${places.filter((c) => !have.has(`place:${c}`)).map((c) => `<option value="${esc(`place:${c}`)}">${esc(c)}</option>`).join("")}</optgroup>` : "")
      + (chapters.length ? `<optgroup label="${esc(t("LOREKEEPER.Home.Chapters"))}">${chapters.filter((c) => !have.has(`chapter:${c}`)).map((c) => `<option value="${esc(`chapter:${c}`)}">${esc(c)}</option>`).join("")}</optgroup>` : "")
      + (factions.length ? `<optgroup label="${esc(t("LOREKEEPER.Home.Factions"))}">${factions.filter((f) => !have.has(`faction:${f.id}`)).map((f) => `<option value="${esc(`faction:${f.id}`)}">${esc(f.name)}</option>`).join("")}</optgroup>` : "");
    const rows = heroes.map((h) => {
      const have = new Set(h.homes.map((x) => x.id));
      return `<div class="lk-home-row"><span class="lk-home-name">${esc(h.name)}</span><span class="lk-home-chips">${h.homes.map((x) => `<span class="lk-chip on">${esc(x.label)}<button type="button" class="lk-link-button" data-action="homeDrop" data-hero="${esc(h.id)}" data-home="${esc(x.id)}" aria-label="${esc(t("LOREKEEPER.Home.Drop", { place: x.label }))}"><i class="fa-solid fa-xmark"></i></button></span>`).join("")}`
        + `<select class="lk-home-add" data-hero="${esc(h.id)}" aria-label="${esc(t("LOREKEEPER.Home.AddFor", { name: h.name }))}">${opts(have)}</select></span></div>`;
    }).join("");
    return `${lead}<div class="lk-homes">${rows}</div>`;
  };

  // ---- 0.133.0 (the spoiler check) ----
  // Every line a roll could tell of a face, at every DC, looked at for what may give a secret away; the GM decides each.
  /** What gives a hidden truth away in so many words. */
  const SPOIL_TRUTH = /\b(?:secretly|in secret|in truth|is really|truly is|true (?:name|identity|nature|self)|in disguise|disguised as|in league with|spies? (?:on|for)|plots? to|plans? to|schemes? to|is the hidden|was the one who|unknown to|unbeknownst|without (?:suspecting|knowing)|unwitting(?:ly)?|long-lost|reborn|reincarnat\w*)\b/i;
  /** The adventure speaking to its GM, not lore anyone could tell. */
  const SPOIL_GM = /\b(?:the (?:DM|GM)|dungeon master|game master|begin (?:chapter|part|act)|go to (?:chapter|part|act|area)|if the (?:characters|party|players|adventurers)|the (?:characters|adventurers) (?:can|may|must|should|arrive|reach|enter)|read(?:-| )aloud|roll initiative|award (?:the|each)|experience points|\bXP\b|see (?:chapter|appendix|page))\b/i;
  /** A statblock's numbers. */
  const SPOIL_STATS = /\b(?:armor class|hit points|hit dice|\+\d+ to hit|DC \d+ (?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)|\d+d\d+(?: ?[+-] ?\d+)? (?:\w+ )?damage|challenge \d|martial weapon|simple weapon|requires attunement)\b/i;
  /**
   * Who someone really is, said outright ("Only the Abbot knows that he is Ithuriel"). An "Only ... knows" sentence alone is
   * no flag (found on Raiders: 57 of them, each a small personal secret meant for a top Insight roll).
   */
  const SPOIL_WHO = /\bknows? that (?:he|she|they|it) (?:is|are|was|were) (?:really |actually |secretly |in fact )?(?:the |a |an )?[A-Z\u00C0-\u00DE][\w'\u00C0-\u024F-]+/;
  /** A name's own word, past a title: "King Cenric Edgare" is Cenric. */
  const ownWord = (n) => String(n ?? "").split(/\s+/).find((w) => w.length > 2 && !/^(?:king|queen|jarl|lady|lord|sir|mother|father|sister|brother|the|old|young|baron|baroness|count|countess|abbot)$/i.test(w)) ?? "";
  const wordIn = (text, n, cased = false) => !!n && new RegExp(`(^|[^A-Za-z\u00C0-\u024F-])${String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[^A-Za-z\u00C0-\u024F-])`, cased ? "" : "i").test(text);
  /**
   * What in one line may give a secret away (0.133.0): words that say a hidden truth or who someone really is, the
   * adventure talking to its GM, statblock numbers, and a person the party has not met yet (`unmet`: [{key, name}], never the
   * face's own). Each {kind, what}; none is a verdict, the GM decides.
   */
  L.spoilerHitsOf = (text, { key = null, unmet = [] } = {}) => {
    const s = String(text ?? "").replace(/\s+/g, " ").trim();
    if (!s) return [];
    const hits = [];
    const truth = s.match(SPOIL_TRUTH) ?? s.match(SPOIL_WHO);
    if (truth) hits.push({ kind: "truth", what: truth[0] });
    const gm = s.match(SPOIL_GM);
    if (gm) hits.push({ kind: "gm", what: gm[0] });
    const stats = s.match(SPOIL_STATS);
    if (stats) hits.push({ kind: "stats", what: stats[0] });
    for (const u of unmet ?? []) {
      if (!u?.name || u.key === key) continue;
      const own = ownWord(u.name);
      // A whole name, or its own word when it is long enough not to be a common one ("Lan" never, "Tatyana" yes), written as a
      // name: "Sister Small" is never "a small farm", nor "The Keeper" a "sorrow-keeper" (found on Raiders).
      if (wordIn(s, u.name, true) || (own.length >= 5 && own !== u.name && wordIn(s, own, true))) { hits.push({ kind: "unmet", what: u.name }); break; }
    }
    return hits;
  };
  /** A line's id: its face, where it is told from, its band and its words, so "It's fine" outlives a re-read. */
  L.spoilerId = (key, source, band, text) => {
    const s = `${key}|${source}|${band}|${L.normName ? L.normName(text) : String(text ?? "").toLowerCase()}`;
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return `s${(h >>> 0).toString(36)}`;
  };
  /** Whether a page is about this face alone: its name is theirs ("Boda's Plan" is not Boða's own page). */
  L.pageIsTheirs = (pageName, names = []) => {
    const p = L.normName ? L.normName(String(pageName ?? "").replace(/['\u2019]s\b/g, "")) : String(pageName ?? "").toLowerCase();
    return (names ?? []).some((n) => { const m = L.normName ? L.normName(n) : String(n ?? "").toLowerCase(); return !!m && (p === m || p === (L.normName ? L.normName(ownWord(n)) : ownWord(n).toLowerCase())); });
  };
  /**
   * One face, every line a roll could tell (0.133.0): `insight` the Insight read's bands (from the profile; `insightFrom` the
   * section each comes from), `lore` the knowledge roll's bands with `source` {kind: own | page | book | ruling, name}. Each row
   * {id, source, band, dc, text, from, hits, ok}; `ok` the GM said it is fine. Lore read from a page that is not theirs alone
   * flags every line of it (the adventure's GM pages, found 2026-10-23 on Raiders).
   */
  L.spoilerFace = ({ key, name, names = [], insight = null, insightFrom = {}, fallback = {}, lore = null, source = null, dcs = {}, unmet = [], ok = [] } = {}) => {
    const okSet = new Set(ok ?? []);
    const rows = [];
    const foreign = source?.kind === "page" && !L.pageIsTheirs(source.name, [name, ...(names ?? [])]);
    const add = (src, band, text, from) => {
      const s = String(text ?? "").replace(/\s+/g, " ").trim();
      if (!s) return;
      const hits = L.spoilerHitsOf(s, { key, unmet });
      if (src === "lore" && foreign) hits.push({ kind: "page", what: source.name });
      // Read from what was written for the GM, for want of lines written for players (0.133.0, found on Strahd: 46 of the 51
      // leaks the kit's macro fixed by hand were Motivations read for want of Tells, or an Only sentence for want of a Heart).
      if (src === "insight" && band === "learned" && fallback?.learned) hits.push({ kind: "noTells", what: insightFrom?.learned || "Motivations" });
      if (src === "insight" && band === "secret" && fallback?.secret) hits.push({ kind: "noHeart", what: insightFrom?.secret || "Persona" });
      const id = L.spoilerId(key, src, band, s);
      rows.push({ id, source: src, band, dc: dcs?.[band] ?? null, text: s, from, hits, ok: okSet.has(id) });
    };
    for (const b of L.BANDS) for (const line of insight?.[b] ?? []) add("insight", b, line, insightFrom?.[b] ?? "");
    for (const b of L.BANDS) for (const line of lore?.[b] ?? []) add("lore", b, line, source?.name ?? "");
    const flagged = rows.filter((r) => r.hits.length && !r.ok);
    return { key, name, source, foreign, rows, count: flagged.length, fine: rows.filter((r) => r.hits.length && r.ok).length };
  };
  /**
   * The sweep's faces as the window lists them (0.133.0): `show` look (faces with a line to look at), fine (faces whose flags
   * were all said fine) or all; most to look at first, then by name. With the totals for its head.
   */
  L.spoilerList = (faces = [], { show = "look" } = {}) => {
    const all = (faces ?? []).filter(Boolean);
    const pick = all.filter((f) => (show === "all" ? true : show === "fine" ? f.count === 0 && f.fine > 0 : f.count > 0));
    pick.sort((a, b) => (b.count - a.count) || String(a.name).localeCompare(String(b.name)));
    const fallbacks = all.reduce((n, f) => n + f.rows.filter((r) => !r.ok && r.hits.some((h) => h.kind === "noTells" || h.kind === "noHeart")).length, 0);
    return { faces: pick, lines: all.reduce((n, f) => n + f.count, 0), withLines: all.filter((f) => f.count > 0).length, total: all.length, fallbacks };
  };
  /**
   * Lore with what the spoiler check would flag left out (0.134.0), for what Lorekeeper tells by itself: Ask around, rumours,
   * research and the letter. A line the GM said is fine stays; `foreign`: read from a page not about them, so every line goes.
   * @returns {{lore: object, dropped: number}}
   */
  L.spoilerSafe = (lore = {}, { key = null, unmet = [], ok = [], foreign = false } = {}) => {
    const okSet = new Set(ok ?? []);
    let dropped = 0;
    const out = {};
    for (const b of L.BANDS) {
      out[b] = (lore?.[b] ?? []).filter((line) => {
        const s = String(line ?? "").replace(/\s+/g, " ").trim();
        if (!s || okSet.has(L.spoilerId(key, "lore", b, s))) return true;
        const bad = foreign || L.spoilerHitsOf(s, { key, unmet }).length > 0;
        if (bad) dropped += 1;
        return !bad;
      });
    }
    return { lore: { ...lore, ...out }, dropped };
  };
  /** Words at the start of a sentence that are no one's name, so "In truth," lowers them ("In truth, only Strahd knows"). */
  const PLAIN_START = /^(?:only|the|a|an|he|she|they|his|her|their|it|its|this|that|these|those|when|while|after|before|every|each|some|most|few|no|none|all|one|in|on|at|for|to|with|as|if|unlike|despite|though|although|because)\b/i;
  /** A sentence marked "In truth," so an Insight read and Draft lore skip it, the GM still reading it on the dossier. Null when not found. */
  L.markInTruth = (text, start) => {
    const s = String(text ?? ""), a = String(start ?? "");
    if (!a) return null;
    const at = s.indexOf(a);
    if (at < 0) return null;
    const lead = PLAIN_START.test(a) ? a[0].toLowerCase() + a.slice(1) : a;
    return `${s.slice(0, at)}In truth, ${lead}${s.slice(at + a.length)}`;
  };
  /** Undone: the "In truth," taken off that sentence again. Null when it is not there. */
  L.unmarkInTruth = (text, start) => {
    const s = String(text ?? ""), a = String(start ?? "");
    if (!a) return null;
    const lead = PLAIN_START.test(a) ? a[0].toLowerCase() + a.slice(1) : a;
    const marked = `In truth, ${lead}`;
    const at = s.indexOf(marked);
    return at < 0 ? null : `${s.slice(0, at)}${a}${s.slice(at + marked.length)}`;
  };
  /** The words a flag shows: why the line may spoil. */
  const SPOIL_WHY = { noTells: "LOREKEEPER.Spoiler.Why.noTells", noHeart: "LOREKEEPER.Spoiler.Why.noHeart", truth: "LOREKEEPER.Spoiler.Why.truth", gm: "LOREKEEPER.Spoiler.Why.gm", stats: "LOREKEEPER.Spoiler.Why.stats", unmet: "LOREKEEPER.Spoiler.Why.unmet", page: "LOREKEEPER.Spoiler.Why.page" };
  /**
   * The spoiler check's window (0.133.0, look A): the faces on the left (To look at, All faces, Fine), the chosen face's lines
   * DC by DC on the right, each flagged one with why and what to do. `face`: the chosen L.spoilerFace, with `bandLabel(b)`,
   * `kept` (sentences already kept from players, each with Undo), `canKeep` (a profile page to mark), `hasProfile`.
   */
  L.spoilerCheckHtml = (list, { face = null, show = "look", reading = false, read = 0, of = 0, bandLabel = (b) => b, kept = [], canKeep = false, t = (k) => k } = {}) => {
    const chip = (id, label) => `<button type="button" class="lk-chip${show === id ? " on" : ""}" data-action="spoilerShow" data-show="${id}" aria-pressed="${show === id}">${esc(label)}</button>`;
    const head = `<p class="lk-muted lk-spoil-lead">${esc(t("LOREKEEPER.Spoiler.Lead"))}${list?.fallbacks ? ` ${esc(t("LOREKEEPER.Spoiler.FallbackLead", { n: list.fallbacks }))}` : ""}</p>`
      + `<div class="lk-spoil-head"><b>${esc(reading ? t("LOREKEEPER.Spoiler.Reading", { n: read, total: of }) : t("LOREKEEPER.Spoiler.Count", { n: list?.lines ?? 0, faces: list?.withLines ?? 0 }))}</b>`
      + `<button type="button" class="lk-link-button" data-action="spoilerAgain"${reading ? " disabled" : ""}><i class="fa-solid fa-rotate"></i> ${esc(t("LOREKEEPER.Spoiler.Again"))}</button></div>`;
    if (reading && !list) return `${head}<p class="lk-muted">${esc(t("LOREKEEPER.Spoiler.ReadingLead"))}</p>`;
    const faces = (list?.faces ?? []).map((f) => `<button type="button" class="lk-spoil-face${face?.key === f.key ? " on" : ""}" data-action="spoilerFace" data-key="${esc(f.key)}"><span>${esc(f.name)}</span>`
      + `<span class="${f.count ? "lk-spoil-n" : "lk-spoil-fine"}">${f.count ? esc(String(f.count)) : esc(t("LOREKEEPER.Spoiler.FineTag"))}</span></button>`).join("");
    const left = `<div class="lk-spoil-faces"><div class="lk-spoil-chips">${chip("look", t("LOREKEEPER.Spoiler.ShowLook"))}${chip("all", t("LOREKEEPER.Spoiler.ShowAll"))}${chip("fine", t("LOREKEEPER.Spoiler.ShowFine"))}</div>`
      + (faces || `<p class="lk-muted">${esc(t(show === "look" ? "LOREKEEPER.Spoiler.NoneLook" : "LOREKEEPER.Spoiler.NoneHere"))}</p>`) + `</div>`;
    let right = `<p class="lk-muted">${esc(t("LOREKEEPER.Spoiler.Pick"))}</p>`;
    if (face) {
      const why = (r) => r.hits.map((h) => t(SPOIL_WHY[h.kind] ?? h.kind, { what: h.what })).join(" ");
      const btn = (action, icon, label, r, extra = "") => `<button type="button"${extra} data-action="${action}" data-key="${esc(face.key)}" data-id="${esc(r.id)}"><i class="fa-solid ${icon}"></i> ${esc(t(label))}</button>`;
      const fixes = (r) => {
        if (r.ok) return btn("spoilerUnok", "fa-rotate-left", "LOREKEEPER.Spoiler.NotFine", r);
        const keep = r.source === "insight" && canKeep ? btn("spoilerKeep", "fa-eye-slash", "LOREKEEPER.Spoiler.Keep", r, ` class="lk-spoil-keep"`) : "";
        // For want of Tells or a Heart: write them, lines meant for players.
        const tells = r.hits.some((h) => h.kind === "noTells" || h.kind === "noHeart") ? btn("spoilerTells", "fa-feather-pointed", "LOREKEEPER.Spoiler.WriteTells", r) : "";
        const page = r.source === "lore" ? (face.source?.kind === "own" ? btn("spoilerEdit", "fa-pen-nib", "LOREKEEPER.Spoiler.EditPage", r) : face.source?.kind === "ruling" ? btn("spoilerOpen", "fa-gavel", "LOREKEEPER.Spoiler.OpenRuling", r) : btn("spoilerOwn", "fa-feather-pointed", "LOREKEEPER.Spoiler.OwnPage", r, ` class="lk-spoil-keep"`)) : btn("spoilerProfile", "fa-pen", "LOREKEEPER.Spoiler.EditProfile", r);
        return `${keep}${tells}${r.source === "lore" ? page : tells ? "" : page}${btn("spoilerOk", "fa-check", "LOREKEEPER.Spoiler.Fine", r)}`;
      };
      const row = (r) => `<div class="lk-spoil-dc"><div class="lk-spoil-tier"><b>${r.dc !== null && r.dc !== undefined ? esc(t("LOREKEEPER.Spoiler.Dc", { dc: r.dc })) : ""}</b>${esc(bandLabel(r.band))}</div>`
        + (r.hits.length ? `<div class="lk-spoil-flag${r.ok ? " ok" : ""}"><div class="lk-spoil-said">${esc(r.text)}</div><div class="lk-spoil-why">${esc(r.ok ? t("LOREKEEPER.Spoiler.SaidFine") : why(r))}</div><div class="lk-spoil-acts">${fixes(r)}</div></div>`
          : `<div class="lk-spoil-said">${esc(r.text)}</div>`) + `</div>`;
      const part = (src, label, sub) => {
        const rows = face.rows.filter((r) => r.source === src);
        return rows.length ? `<h4 class="lk-spoil-part">${esc(t(label))} <span class="lk-muted">${esc(sub)}</span></h4>${rows.map(row).join("")}` : "";
      };
      const src = face.source?.kind === "page" ? t(face.foreign ? "LOREKEEPER.Spoiler.FromForeign" : "LOREKEEPER.Spoiler.FromPage", { page: face.source.name }) : face.source?.kind === "own" ? t("LOREKEEPER.Spoiler.FromOwn") : face.source?.kind === "book" ? t("LOREKEEPER.Spoiler.FromBook", { book: face.source.name ?? "" }) : face.source?.kind === "ruling" ? t("LOREKEEPER.Spoiler.FromRuling") : "";
      const keptHtml = (kept ?? []).length ? `<h4 class="lk-spoil-part">${esc(t("LOREKEEPER.Spoiler.KeptHead"))}</h4>${kept.map((k) => `<div class="lk-spoil-kept"><span>${esc(k.text)}</span><button type="button" class="lk-link-button" data-action="spoilerUndo" data-key="${esc(face.key)}" data-start="${esc(k.start)}"><i class="fa-solid fa-rotate-left"></i> ${esc(t("LOREKEEPER.Spoiler.Undo"))}</button></div>`).join("")}` : "";
      const body = part("insight", "LOREKEEPER.Spoiler.Insight", t("LOREKEEPER.Spoiler.FromProfile")) + part("lore", "LOREKEEPER.Spoiler.Lore", src) + keptHtml;
      right = `<div class="lk-spoil-name"><b>${esc(face.name)}</b><button type="button" class="lk-link-button" data-action="spoilerOpen" data-key="${esc(face.key)}"><i class="fa-solid fa-id-card"></i> ${esc(t("LOREKEEPER.Spoiler.Dossier"))}</button>`
        + (face.count > 1 ? `<button type="button" class="lk-link-button" data-action="spoilerAllOk" data-key="${esc(face.key)}"><i class="fa-solid fa-check-double"></i> ${esc(t("LOREKEEPER.Spoiler.AllFine"))}</button>` : "") + `</div>`
        + (body || `<p class="lk-muted">${esc(t("LOREKEEPER.Spoiler.Nothing"))}</p>`)
        + (face.rows.some((r) => r.source === "insight" && r.hits.length && !r.ok) ? `<p class="lk-muted lk-spoil-note">${esc(t(canKeep ? "LOREKEEPER.Spoiler.KeepNote" : "LOREKEEPER.Spoiler.NoPage"))}</p>` : "");
    }
    return `${head}<div class="lk-spoil">${left}<div class="lk-spoil-lines">${right}</div></div>`;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/skill.js");
