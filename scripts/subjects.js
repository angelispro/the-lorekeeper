globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// What a roll can be about: a token's actor, a scene, a journal page. Pure
// over document-shaped inputs; main.js and the card hand it real documents.
(() => {
  const L = globalThis.Lorekeeper;

  const unique = (list) => [...new Set(list.filter((s) => typeof s === "string" && s.trim()))];
  /** The creature types dnd5e names. */
  L.TYPE_WORDS = Object.freeze(["humanoid", "fiend", "celestial", "fey", "giant", "dragon", "undead", "aberration", "elemental", "construct", "monstrosity", "plant", "beast", "ooze"]);
  /**
   * The creature type a statblock's type field names. Imported statblocks write it as words
   * ("Humanoid (Any Race)", "Beast (Yoten)", "Squad of Medium Humanoids"), so the first known type word wins.
   */
  L.typeWord = (type) => {
    const words = String(L.typeSpelled(type)).toLowerCase().replace(/\(.*?\)/g, " ").match(/[a-z]+/g) ?? [];
    for (const w of words) { const one = w.replace(/s$/, ""); if (L.TYPE_WORDS.includes(one)) return one; }
    return "";
  };
  // 1.76.1: an imported sheet misspells its type now and then ("Swarm of Tiny Contructs"). A long word a letter off a type word
  // (two for the longest) is that type; short ones are left alone, so a "friend" never turns fiend.
  // Edits apart (a swap of two letters is one), so "humaniod" and "abberation" are found too.
  const editsApart = (a, b) => {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length];
  };
  /** The type as written with any long misspelt type word put right, its case and plural kept: "Tiny Contructs" reads "Tiny Constructs". Pure. */
  L.typeSpelled = (type) => String(type ?? "").replace(/[A-Za-z]{7,}/g, (w) => {
    const lower = w.toLowerCase(), plural = /s$/.test(lower) && !L.TYPE_WORDS.includes(lower) ? "s" : "", stem = plural ? lower.slice(0, -1) : lower;
    if (L.TYPE_WORDS.includes(stem)) return w;
    const hit = L.TYPE_WORDS.find((t) => t.length >= 7 && !stem.startsWith(t) && editsApart(stem, t) <= (t.length >= 9 ? 2 : 1));
    if (!hit) return w;
    const out = hit + plural;
    return w[0] === w[0].toUpperCase() ? out[0].toUpperCase() + out.slice(1) : out;
  });

  /** An actor's type as written (0.50.0): its custom text when the type is "custom", and its subtype after it, "humanoid (yoten)". */
  L.typeText = (actor) => {
    const t = actor?.system?.details?.type ?? {};
    const main = String(t.value ?? "").toLowerCase() === "custom" ? String(t.custom ?? "") : String(t.value ?? "");
    const sub = String(t.subtype ?? "").trim();
    return [main.trim(), sub && !main.toLowerCase().includes(sub.toLowerCase()) ? `(${sub})` : ""].filter(Boolean).join(" ");
  };
  const creatureType = (a) => L.typeText(a).toLowerCase() || null;

  /**
   * People, Beasts, Places for scenes, Lore for pages. Raiders writes its types as words, so they are read as words
   * (0.50.0: Regulus, Thorn and King Cenric were filed as Beasts). A humanoid is a person; so is a god, a named Yoten
   * whatever its shape, and a named face whose type names no creature at all .
   */
  L.kindOf = ({ documentName, creatureType: type, name = "" }) => {
    if (documentName === "Scene") return "Places";
    if (documentName === "JournalEntryPage") return "Lore";
    const word = L.typeWord(type);
    if (word === "humanoid") return "People";
    const named = !!String(name ?? "").trim() && typeof L.genericName === "function" && !L.genericName(name);
    if (named && (word === "celestial" || /\byoten\b/i.test(String(type ?? "")) || !word)) return "People";
    return "Beasts";
  };

  const make = (fields) => ({ key: null, kind: "Lore", name: "", img: null, names: [], creatureType: null, hidden: false, uuid: null, distance: null, ...fields });

  /** An actor's face: its own, or the face it was folded into (Merge faces leaves the flag). */
  L.faceKeyOf = (a, actorId = null) => a?.flags?.[L.ID ?? "the-lorekeeper"]?.faceOf || `Actor.${actorId ?? a?.id}`;

  /** An actor's kind, judged by its type and its own name (0.50.0): what every token of it shares, at a meeting and at the GM's login alike. */
  L.kindForActor = (a) => L.kindOf({ documentName: "Actor", creatureType: creatureType(a), name: a?.name ?? "" });

  L.subjectFromActor = (a) => {
    if (!a?.id) return null;
    const type = creatureType(a);
    return make({ key: L.faceKeyOf(a), kind: L.kindForActor(a), name: a.name ?? "", img: a.img ?? null,
      names: unique([a.name, a.prototypeToken?.name]), creatureType: type, uuid: a.uuid ?? `Actor.${a.id}` });
  };

  const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  /** "Wolf 3" or Foundry's own "Wolf (3)" is a numbered Wolf, not an individual; the shared page is named Wolf. */
  const numberedOf = (tokenName, actorName) => !!actorName && new RegExp(`^${escapeRe(actorName)}\\s*(?:\\(?\\d+\\)?)?$`, "i").test(String(tokenName ?? "").trim());

  /** Every token of one actor shares that actor's key; a renamed individual keeps its own name first. */
  L.subjectFromToken = (t) => {
    const a = t?.actor;
    const actorId = t?.actorId ?? a?.id;
    if (!a || !actorId) return null;
    const s = L.subjectFromActor({ ...a, id: actorId });
    const name = t.name && !numberedOf(t.name, a.name) ? t.name : (a.name || t.name || "");
    // A persona the GM made a character (0.45.0) is that character, not its statblock's face; any persona is a person (0.46.0).
    // (A spread token document keeps its flags only in _source.)
    const persona = (t.flags ?? t._source?.flags)?.[L.ID ?? "the-lorekeeper"]?.persona;
    return { ...s, ...(persona ? { kind: "People" } : {}), ...(persona?.face ? { key: persona.face } : {}), ...(persona && !persona.face ? { rolled: true } : {}), name, names: unique([t.name, a.name, a.prototypeToken?.name]), hidden: !!t.hidden };
  };

  /**
   * A page written for running a scene, not for what anyone knows (0.46.2): read-aloud, combat and item pages.
   * Never a person's or a creature's lore (Strahd Reloaded fed Rahadin his combat tactics and Arrigal a later arc's
   * read-aloud); a place is still described by its read-aloud.
   */
  // A profile page ("Profile - Profile: The Abbot", "Profile - Meet the Martikovs") is the GM's roleplaying guide, never lore
  // (0.89.0, found auditing Strahd: 37 faces read one as Folk, a face's "Only ... knows" secret at DC 10, often
  // another face's: Anna read Dmitri's, Kiril read Bianca's).
  L.isSceneOnlyPage = (page, subject) => (subject?.kind === "People" || subject?.kind === "Beasts") && /read[- ]?aloud|^combat\b|\bcombat -|^item\b|^profile\b/i.test(String(page?.name ?? ""));

  /**
   * A page's html as lore about this subject (0.47.1): for a person or a creature, the quoted read-aloud is left out
   * (Raiders boxes it in a blockquote; it is the scene, read to the table when they get there); a place keeps it.
   */
  L.loreHtmlFor = (html, subject) => (subject?.kind === "People" || subject?.kind === "Beasts" ? String(html ?? "").replace(/<blockquote\b[^>]*>[\s\S]*?<\/blockquote>/gi, "") : html);

  /** Whether a token is the face a Size up was flagged for (0.46.0): a promoted persona's token is its character. */
  L.sizeUpTokenMatches = (tokenDoc, key) => !!key && L.subjectFromToken(tokenDoc)?.key === key;

  /** A cast member from a book with no actor of its own: keyed by name, People until an actor says otherwise. */
  L.subjectFromName = (name, { img = null } = {}) => {
    const clean = String(name ?? "").replace(/\s+/g, " ").trim();
    if (!clean) return null;
    return make({ key: `Name.${L.slug(clean)}`, kind: "People", name: clean, img, names: unique([clean]), uuid: null });
  };

  /** A relic: an item of the character's, read with Arcana against the lore sources. */
  L.subjectFromItem = (item) => {
    if (!item?.id) return null;
    const name = String(item.name ?? "").trim();
    return make({ key: `Item.${item.id}`, kind: "Lore", name, img: item.img ?? null, names: unique([name]), uuid: item.uuid ?? null });
  };

  L.subjectFromScene = (sc) => sc?.id ? make({ key: `Scene.${sc.id}`, kind: "Places", name: sc.name ?? "", img: sc.thumb ?? sc.background?.src ?? null,
    names: unique([sc.name]), uuid: `Scene.${sc.id}` }) : null;

  L.subjectFromPage = (p) => {
    if (!p?.uuid) return null;
    const id = String(p.uuid).split(".").pop();
    const name = L.displayName(p.name);
    return make({ key: `JournalEntryPage.${id}`, kind: "Lore", name, img: p.src ?? null, names: unique([name, p.name]), uuid: p.uuid });
  };

  /**
   * The subjects the card offers before any search: the roller's targets,
   * then the scene's other tokens nearest the roller first, the scene, and
   * the pages pinned on it. Never the roller's own token, never a subject twice.
   */
  L.offeredSubjects = ({ roller = null, targets = [], tokens = [], scene = null, notePages = [], gridSize = 100 } = {}) => {
    const out = [];
    const seen = new Set();
    const add = (s) => { if (s && !seen.has(s.key)) { seen.add(s.key); out.push(s); } };
    const dist = (t) => (roller && Number.isFinite(t?.x) && Number.isFinite(t?.y))
      ? Math.round(Math.hypot(t.x - roller.x, t.y - roller.y) / (gridSize || 100) * 10) / 10 : null;
    const withDistance = (t) => { const s = L.subjectFromToken(t); return s && { ...s, distance: dist(t) }; };
    const rollerKey = roller ? L.subjectFromToken(roller)?.key : null;
    for (const t of targets) add(withDistance(t));
    // 1.51.0 (found in a rehearsal: six heroes led the chips, being nearest): a hero is no lore subject unless targeted.
    const hero = (t) => { const a = t?.actor; return !!a && (a.type === "character" || !!a.hasPlayerOwner); };
    const rest = tokens.filter((t) => t !== roller && t.id !== roller?.id && !hero(t)).map(withDistance).filter((s) => s && s.key !== rollerKey)
      .sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity) || a.name.localeCompare(b.name));
    for (const s of rest) add(s);
    add(L.subjectFromScene(scene));
    for (const p of notePages) add(L.subjectFromPage(p));
    return out;
  };

  const LONG = 4;
  // Letters of any alphabet (Boða, Ásgeir are words), the apostrophe kept for a possessive.
  const wordsOf = (s) => L.normName(s).split(/[^\p{L}\p{N}']+/u).filter((w) => w.length >= LONG);
  /** The same, a hyphened byname ("Ring-Giver", "Bare-Legs") kept whole. */
  const joinedWords = (s) => L.normName(s).split(/[^\p{L}\p{N}'-]+/u).map((w) => w.replace(/^-+|-+$/g, "")).filter((w) => w.length >= LONG);
  const byName = (a, b) => L.displayName(a.name).localeCompare(L.displayName(b.name));
  /** `part` inside `whole` as whole words. */
  // 1.82.1: the plain look first. Without `part` in it no pattern can match, and building one for every page cost over half a second as a fight began.
  const within = (whole, part) => whole.includes(part) && new RegExp(`(^|[^\\p{L}\\p{N}'])${part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:'s|'|s|es)?(?=$|[^\\p{L}\\p{N}'])`, "u").test(whole);

  /**
   * The source pages a subject may be about. Four rules, the first that finds
   * anything wins: an exact name; one name containing the other (four
   * characters at least, so "Orc" matches nothing); the same two against a
   * renamed token's prototype name (its names already carry it); any long
   * word of the subject that is a word of the page's name, whole or with a
   * plural or possessive ending, never a title alone (a ruling,
   * 2026-10-19: "King" Cenric read "The Baendur Kingdoms").
   */
  L.matchPages = (subject, pages) => {
    const raw = (subject?.names?.length ? subject.names : [subject?.name]).filter(Boolean);
    const names = raw.map(L.normName).filter(Boolean);
    // A generic name ("Raider", "Adult Black Dragon", "First Mate") finds only a page of exactly that name (0.46.0):
    // loosely it matched the adventure's update notes, a player background, a ring. A person's name matches loosely still.
    const loose = raw.filter((n) => !L.isSpeciesName?.(n) && !L.normName(n).split(/\s+/).every((w) => L.GENERIC_WORD?.test(w))).map(L.normName).filter(Boolean);
    const display = (p) => L.normName(L.displayName(p.name));
    // Still exact, for a statblock's own bestiary entry (0.46.1): its bracket dropped ("Priest of Osybus (Spectral)"),
    // its age dropped ("Adult Lunar Dragon", "... Wyrmling"), or its family in the plural ("Kakkuu Spyder-Fiend": "Spyder-Fiends").
    const plural = (w) => (/(s|x|ch|sh)$/.test(w) ? `${w}es` : /f$/.test(w) ? `${w.slice(0, -1)}ves` : `${w}s`);
    const variants = new Set(names.flatMap((n) => {
      const bare = n.replace(/\s*\(.*\)\s*$/, "").trim();
      const ageless = bare.replace(/^(young|adult|ancient|greater|lesser)\s+/, "").replace(/\s+wyrmling$/, "").trim();
      const head = ageless.split(/\s+/).at(-1) ?? "";
      return [n, bare, ageless, ...(head.length >= 5 && head !== ageless ? [plural(head)] : [])];
    }).filter(Boolean));
    const rules = [
      (p) => variants.has(display(p)),
      // One name within the other as whole words .
      (p) => { const d = display(p); return loose.some((n) => (d.length >= LONG && within(n, d)) || (n.length >= LONG && within(d, n))); },
      (p) => {
        const pw = [...wordsOf(L.displayName(p.name)), ...joinedWords(L.displayName(p.name))];
        // 1.73.2 (found live): a byname is one word. "Brand Ring-Giver" was told a magic ring's page, for its "ring".
        const sw = loose.flatMap(joinedWords).filter((w) => !L.TITLE_WORD?.test(w));
        return sw.some((w) => pw.some((x) => x === w || x === `${w}s` || x === `${w}es` || x === `${w}'s` || x === `${w}'`));
      }
    ];
    // The page the GM wrote for this face (0.60.0) comes first, whatever its name (review: a face renamed, or found by another name).
    const mine = (p) => !!p.writtenFor && p.writtenFor === subject?.key;
    const own = (pages ?? []).filter(mine);
    // A page written for another face is that face's alone: found by its exact name, never by a shared word (found live, 0.61.0).
    const others = (p) => !!p.writtenFor && p.writtenFor !== subject?.key;
    for (const [i, rule] of rules.entries()) {
      const found = (pages ?? []).filter((p) => !mine(p) && (i === 0 || !others(p))).filter(rule).sort(byName);
      if (found.length) return [...own, ...found];
    }
    return own;
  };

  /**
   * 1.16.0 (usability E4): sibling modules' rows on a Size Up card, as HTML lines: the module's label, its plain text, and an Open
   * button that asks that module (api.open) on the clicking user's client. A row needs a module id and some text.
   */
  L.siblingRowsHtml = (rows = [], { t = (k) => k } = {}) => (Array.isArray(rows) ? rows : []).filter((r) => r && /^[a-z0-9-]+$/.test(String(r.module ?? "")) && String(r.text ?? "").trim())
    .slice(0, 4).map((r) => `<p class="lk-sib-row"><b>${L.escape(String(r.label ?? r.module))}</b> <span>${L.escape(String(r.text))}</span>`
      + (r.open && typeof r.open === "object" ? ` <button type="button" class="lk-sib-open" data-lk-sib="${L.escape(r.module)}" data-lk-sib-open="${L.escape(JSON.stringify(r.open))}">${L.escape(t("LOREKEEPER.Sibling.Open"))}</button>` : "") + `</p>`);

  /**
   * 1.16.0 (usability E2): one finder for anyone. One matcher over faces (their name, real name behind a mask, the mask's look,
   * aliases, other names, chapter), places (scenes, and where faces were met), factions (names and aliases) and lore pages (name,
   * then words in the text). Each hit says why it matched. Groups in that order, the best first in each (whole word at the start,
   * then the start of a word, then anywhere). `pages` [{uuid, name, html}], `scenes` [{id, name}].
   */
  L.FIND_KINDS = Object.freeze(["faces", "places", "factions", "pages"]);
  L.findAnyone = (record, query, { pages = [], scenes = [], limit = 6, t = (k) => k } = {}) => {
    const q = L.normName(query);
    const out = { faces: [], places: [], factions: [], pages: [], total: 0 };
    if (!q || q.length < 2) return out;
    const rank = (s) => { const n = L.normName(s); if (!n.includes(q)) return 0; if (n === q) return 4; if (n.startsWith(q)) return 3; if (new RegExp(`(^|[^a-z0-9])${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(n)) return 2; return 1; };
    const best = (pairs) => pairs.map(([text, why]) => ({ text, why, r: rank(text) })).filter((x) => x.r).sort((a, b) => b.r - a.r)[0] ?? null;
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      if (!e || e.extra) continue;
      const hit = best([[e.name, "name"], [e.mask?.realName, "real"], [e.mask?.alias, "mask"], [e.mask?.look ? L.lookAlias?.(e.mask.look) ?? e.mask.look : null, "mask"],
        ...(e.aliases ?? []).map((a) => [a, "alias"]), ...(e.names ?? []).map((a) => [a, "alias"]), [e.chapter, "chapter"]].filter(([s]) => s));
      if (hit) out.faces.push({ kind: "faces", key, name: e.mask?.alias && hit.why !== "real" ? e.mask.alias : (e.name ?? key), real: e.mask?.realName ?? null, why: hit.why, matched: hit.text, r: hit.r, img: e.img ?? null });
    }
    const placeNames = new Set((scenes ?? []).map((s) => s?.name).filter(Boolean));
    for (const e of Object.values(record?.subjects ?? {})) for (const m of [...(e?.met?.meetings ?? []), e?.met?.first, e?.met?.last]) if (m?.scene && m.how !== "story") placeNames.add(String(m.scene));
    for (const name of placeNames) { const r = rank(name); if (r) out.places.push({ kind: "places", id: (scenes ?? []).find((s) => s?.name === name)?.id ?? null, name, why: "name", matched: name, r }); }
    for (const f of record?.factions ?? []) {
      const hit = best([[f.name, "name"], ...(f.aliases ?? []).map((a) => [a, "alias"])].filter(([s]) => s));
      if (hit) out.factions.push({ kind: "factions", id: f.id, name: f.name, why: hit.why, matched: hit.text, r: hit.r });
    }
    for (const p of pages ?? []) {
      if (!p?.uuid) continue;
      const r = rank(L.displayName?.(p.name) ?? p.name);
      if (r) { out.pages.push({ kind: "pages", uuid: p.uuid, name: L.displayName?.(p.name) ?? p.name, why: "name", matched: p.name, r: r + 0.5 }); continue; }
      const text = String(p.html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      const i = L.normName(text).indexOf(q);
      if (i >= 0) { const at = text.toLowerCase().indexOf(String(query).trim().toLowerCase()); const from = Math.max(0, (at >= 0 ? at : i) - 30); out.pages.push({ kind: "pages", uuid: p.uuid, name: L.displayName?.(p.name) ?? p.name, why: "text", matched: `${from ? "\u2026" : ""}${text.slice(from, from + 80).trim()}\u2026`, r: 0.5 }); }
    }
    for (const k of L.FIND_KINDS) { out[k].sort((a, b) => b.r - a.r || String(a.name).localeCompare(String(b.name))); out[k] = out[k].slice(0, limit); }
    out.total = L.FIND_KINDS.reduce((n, k) => n + out[k].length, 0);
    return out;
  };

  /** A substring search over everything a roll could be about: actors, then scenes, then source pages. At most 20. */
  L.searchSubjects = (query, { pages = [], actors = [], scenes = [] } = {}) => {
    const q = L.normName(query);
    if (!q) return [];
    const hit = (s) => s && L.normName(s.name).includes(q);
    return [...actors.map(L.subjectFromActor), ...scenes.map(L.subjectFromScene), ...pages.map(L.subjectFromPage)].filter(hit).slice(0, 20);
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/subjects.js");
