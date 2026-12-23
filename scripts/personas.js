globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Personas (0.44.0): a generic statblock's token, placed on a scene, becomes
// one person. A name, the ten sections a written profile has, and a quote,
// drawn from campaign-flavoured tables (data/personas.json) by a seed, so the
// same token always rolls the same person. Pure; personas-world.js places them.
(() => {
  const L = globalThis.Lorekeeper;

  const CATEGORIES = ["humanoid", "fiend", "celestial", "fey", "giant", "dragon", "undead", "aberration", "elemental", "construct", "monstrosity", "plant"];

  /** The creature type a statblock's type field names, read as words (subjects.js, shared with the faces since 0.50.0). */
  const typeWord = (type) => L.typeWord(type);

  /** The statblock's type as written: its custom text when the type is "custom". */
  L.personaTypeOf = (actor) => {
    const t = actor?.system?.details?.type ?? {};
    return String(t.value ?? "").toLowerCase() === "custom" ? String(t.custom ?? "") : String(t.value ?? "");
  };

  /** A token wearing a persona the GM has not made a character: a nobody, met by no one's record (0.47.1). */
  L.isUnpromotedPersona = (tokenDoc) => {
    const p = (tokenDoc?.flags ?? tokenDoc?._source?.flags)?.[L.ID ?? "the-lorekeeper"]?.persona;
    return !!p && !p.face;
  };

  /** A creature type's table: its own, or default. */
  L.personaCategory = (type) => {
    const t = typeWord(type);
    return CATEGORIES.includes(t) ? t : "default";
  };

  /**
   * Whether a creature can talk or reason, so a persona fits it: wits of 5 and more (a Hezrou), and a tongue or a
   * humanoid's place in the world. Never a beast (however clever), never a swarm, never mindless.
   */
  L.isThinker = (actor) => {
    const sys = actor?.system ?? {};
    const written = L.personaTypeOf(actor);
    const type = typeWord(written);
    if (type === "beast" || sys.details?.type?.swarm || /^swarm of\b/i.test(written) || /^swarm of\b/i.test(String(actor?.name ?? ""))) return false;
    const int = Number(sys.abilities?.int?.value ?? 10);
    if (!(int >= 5)) return false;
    const langs = sys.traits?.languages ?? {};
    // "Understands commands but can't speak" is no tongue.
    const custom = String(langs.custom ?? "").trim();
    const mute = /\b(can['’]?t|cannot|can not) speak\b/i.test(custom) && !(langs.communication?.telepathy?.value || /telepath/i.test(custom));
    const tongue = !mute && ([...(langs.value ?? [])].length > 0 || custom.length > 0);
    // A Vistani crowd figure shipped blank (no type, no tongue) is still a person.
    return tongue || type === "humanoid" || (!type && L.personaKinds(actor).includes("vistani"));
  };

  const DEVILS = /\b(devil|imp|lemure|erinyes|pit fiend|nupperibo|spinagon|merregon|narzugon|amnizu|hellwasp|orthon|abishai)s?\b/i;
  const DEMONS = /\b(demon|dretch|manes|quasit|vrock|hezrou|glabrezu|nalfeshnee|marilith|balor|chasme|babau|barlgura|goristro|yochlol|bulezau|rutterkin|armanite|alkilith|sibriex|wastrilith|molydeus|maurezhi|nabassu|dybbuk|draegloth|shoosuva)s?\b/i;
  /**
   * What kind of creature this is, beyond its type, so its persona draws only lines that fit it:
   * a fiend is a devil or a demon (by subtype, type words, else its name); a Vistana is Vistani.
   */
  L.personaKinds = (actor) => {
    const written = `${L.personaTypeOf(actor)} ${actor?.system?.details?.type?.subtype ?? ""}`;
    const name = String(actor?.name ?? "");
    const kinds = [];
    if (typeWord(written) === "fiend") {
      if (DEVILS.test(written)) kinds.push("devil");
      else if (DEMONS.test(written)) kinds.push("demon");
      else if (DEVILS.test(name)) kinds.push("devil");
      else if (DEMONS.test(name)) kinds.push("demon");
    }
    if (/\bvistan[ai]\b/i.test(`${name} ${written}`)) kinds.push("vistani");
    return kinds;
  };

  // Kinds of creature and jobs that the named-actor rule mistakes for people, because they are one capitalised word.
  const SPECIES = /\b(succubus|incubus|cambion|barghest|kyton|gehreleth|\w+oloth|deva|planetar|solar|empyrean|couatl|ki-rin|bugbear|hobgoblin|gnoll|flind|lizardfolk|kenku|tabaxi|yuan-ti|grung|kuo-toa|sahuagin|merfolk|merrow|triton|firbolg|tortle|githyanki|githzerai|aarakocra|grimlock|troglodyte|bullywug|svirfneblin|quaggoth|bard|archdruid|blackguard|beggar|burglar|warlock|ranger|paladin|fighter|rogue|barbarian|necromancer|conjurer|diviner|enchanter|evoker|illusionist|transmuter|abjurer|warlord|swashbuckler|cloakmaster|bandit captain|martial arts adept|master thief|cook|cutpurse|engineer|expert|fence|forger|guildmaster|jeweler|oracle|pegasus|unicorn|ruffian|ringleader|sergeant|smuggler|urchin|reaper|zealot|tanarukk|giff|shadar-kai|xvart|leonin|booyahg|scion|cradle|fury|maw|bridesmaid|chamberlain|echo|refraction|avatar|eater|winged|barge|mate|robber|spellcaster|brain|hand|keeper|slave|blade|bull|lion|oblex|adept|elite|folk|brute)\b/i;
  // A dashed word that is a kind as a whole ("Shadar-Kai", "Yuan-Ti"), not only in one half.
  const WHOLE = new RegExp(`^(?:${SPECIES.source})$`, "i");
  /** A name that is a kind of creature or a job, never a person's: a Babau, a Deva, a Bugbear, a Bard. */
  L.isSpeciesName = (name) => {
    const plain = String(name ?? "").replace(/\s*\(.*\)$/, "").trim();
    // A dashed name is a person's when the part before the dash is a name ("Bildrath Cantemir - Merchant")
    // or the part after is one name word ("Death Slaad - Nardag"); "Mountain Folk - Guard" is a role.
    const dashed = plain.match(/^(?!CPR\b)(.+?)\s+[-–]\s+(.+)$/i);
    if (dashed) {
      const [, left, right] = dashed;
      const named = (!/\s/.test(right.trim()) && /^[A-ZÀ-Þ]/.test(right) && !L.isSpeciesName(right)) || L.isTitledName(right);
      return L.isSpeciesName(left) && !named;
    }
    const n = plain;
    const kind = (w) => !!w && (DEVILS.test(w) || DEMONS.test(w) || SPECIES.test(w) || !!L.GENERIC_WORD?.test(w));
    // The head word, titles skipped: "Captain Moondance" is Moondance, "Elder Brain" is a brain.
    const words = n.split(/[\s,]+/).filter(Boolean);
    let i = 0;
    const title = (w) => w.split("-").some((part) => L.TITLE_WORD?.test(part));
    while (i < words.length - 1 && title(words[i])) i += 1;
    if (kind(words[i])) return true;
    // "Knight of the Black Sword" is a knight; "Thonir of Valholl" is Thonir.
    const of = n.match(/^(.*?)\s+of\s+/i);
    if (of && kind(of[1].split(/[\s,]+/).at(-1))) return true;
    // "Barbed Devil", "Redbrand Ruffian": the last word, unless the name is built like a person's
    // ("Ormur the Great Serpent", "Trandil, Ironthrall Wizard").
    // 1.66.1: a dashed epithet after a name is the person's ("Ingimund Cold-Hand", "Bjorn Iron-Fist"), unless the dashed word
    // is itself a kind ("Shadar-Kai") or its first half is one ("Bone-Devil").
    const last = words.at(-1) ?? "", epithet = words.length > 1 && last.includes("-") && !kind(last.split("-")[0]) && !WHOLE.test(last);
    return !/,|\bthe\b/i.test(n) && !epithet && kind(last);
  };

  /** The table a statblock rolls from: its type's, or humanoid for a Vistani shipped with no type. */
  L.personaCategoryOf = (actor) => {
    const cat = L.personaCategory(L.personaTypeOf(actor));
    return cat === "default" && !typeWord(L.personaTypeOf(actor)) && L.personaKinds(actor).includes("vistani") ? "humanoid" : cat;
  };

  /** A person's name: a title then a name ("Knight-Captain Theodore Marshal"), or a name, a dash and a role ("Kiril - Werewolf Alpha"). */
  L.isTitledName = (name) => {
    const words = String(name ?? "").replace(/\s*\(.*\)$/, "").trim().split(/[\s,]+/).filter(Boolean);
    if (words.length >= 2 && words[0].split("-").some((part) => L.TITLE_WORD?.test(part)) && !L.isSpeciesName(name)) return true;
    // "Kiril - Werewolf Alpha": a name, a dash, the role it plays.
    const dashed = String(name ?? "").match(/^(.+?)\s+[-–]\s+\S/);
    return !!dashed && !/^CPR$/i.test(dashed[1].trim()) && !L.isSpeciesName(name);
  };

  const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  /** A token still wearing its statblock's name: "Raider", "Raider 3", "Raider (3)". */
  const stockName = (tokenName, actorName) => !!actorName && new RegExp(`^${escapeRe(actorName)}\\s*(?:\\(?\\d+\\)?)?$`, "i").test(String(tokenName ?? "").trim());

  /**
   * Whether a placed token should become someone: an NPC's unlinked copy that still wears the
   * statblock's name, can talk or reason, has no persona yet, and is not a unique character.
   * @param {{actor, token, unique?: boolean}} args
   */
  /**
   * 1.46.0 (the owner: "I want lorekeeper to not be used to add names to player tokens or owned characters"): a player
   * character, an actor a player owns, or one a player has as their character. Lorekeeper never names or renames these.
   */
  L.ownedByPlayer = (actor, { users = globalThis.game?.users?.contents ?? [] } = {}) => !!actor && (actor.type === "character" || !!actor.hasPlayerOwner
    || users.some((u) => !u?.isGM && (u?.character?.id ?? u?.character) === actor.id));
  L.personaEligible = ({ actor, token, unique = false } = {}) => {
    if (!actor || actor.type !== "npc" || L.ownedByPlayer(actor)) return false;
    if (!token || token.actorLink || unique) return false;
    if (token.flags?.[L.ID ?? "the-lorekeeper"]?.persona) return false;
    if (!stockName(token.name, actor.name)) return false;
    // A summoned spirit is a spell's doing, not a person (Chris's Premades names them "CPR - ...").
    if (/^CPR\b/i.test(String(actor.name ?? "")) || /summon/i.test(String(actor.folder?.name ?? ""))) return false;
    return L.isThinker(actor);
  };

  /**
   * A creature the world's monster book tells of stays a creature (1.1.0, found live: a Troll placed in Raiders became
   * "Jarngerd Stone-Fist" and a Size Up read his face instead of the troll). A humanoid may still become someone; so may a
   * creature the book does not know, and the GM can always name one by hand.
   */
  L.bookKeepsCreature = ({ category = "default", known = false } = {}) => !!known && category !== "humanoid";
  /** The statblock as a role: "Cult Fanatic" is a cult fanatic; brackets and numbers dropped. */
  L.personaRole = (name) => String(name ?? "").replace(/\s*\(.*\)$/, "").replace(/\s+\d+$/, "").trim().toLowerCase().replace(/^vistani$/, "vistana");
  /**
   * A job nobody owns to (0.170.0): a cultist, spy, assassin or smuggler is known to the world by a cover, so what folk say
   * never names it. The rest of the profile, for those who know them, still may.
   */
  L.HIDDEN_JOB = /\b(cult|cultist|fanatic|spy|assassin|thief|smuggler|infiltrator|informant|agent|cutpurse|poisoner)\b/i;
  /** She, he or they for a persona's first name (0.170.0), from the tables' own lists; null when the name says neither. */
  const pronounOf = new Map();
  L.notePronouns = (tables) => {
    for (const p of ["she", "he"]) for (const n of tables?.pronouns?.[p] ?? []) pronounOf.set(String(n).toLowerCase(), p);
  };
  L.namePronoun = (name = "") => pronounOf.get(String(name ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? "") ?? null;
  L.withArticle = (word) => `${/^[aeiou]/i.test(String(word ?? "")) ? "an" : "a"} ${word}`;

  /** A small seeded generator (mulberry32 over a string hash): the same seed, the same draws. */
  L.seededRandom = (seed) => {
    let h = 1779033703 ^ String(seed ?? "").length;
    for (const ch of String(seed ?? "")) { h = Math.imul(h ^ ch.charCodeAt(0), 3432918353); h = (h << 13) | (h >>> 19); }
    let a = h >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  // A table line may start with a tag: "[devil] ..." goes only to that kind, "[!vistani] ..." never to it.
  const TAG = /^\[(!?)([a-z]+)\]\s*/;
  const fits = (kinds) => (line) => {
    const m = String(line).match(TAG);
    return !m || (m[1] ? !kinds.includes(m[2]) : kinds.includes(m[2]));
  };
  const untag = (line) => String(line).replace(TAG, "");
  const forKinds = (list, kinds) => (list ?? []).filter(fits(kinds)).map(untag);

  const pick = (rnd, list) => (list?.length ? list[Math.floor(rnd() * list.length)] : "");
  const pickN = (rnd, list, n) => {
    const pool = [...(list ?? [])];
    const out = [];
    while (pool.length && out.length < n) out.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
    return out;
  };
  const join = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`);
  const stop = (s) => String(s ?? "").trim().replace(/[.!?]*$/, ".");

  /** A first name (not one the scene wears, while others remain) and, seven times in ten, an epithet. */
  const drawName = (rnd, pack, category, own, avoid, side = null) => {
    const nameBook = pack.names?.[category]?.first?.length ? pack.names[category] : (pack.names?.default ?? {});
    const names = { first: own(nameBook.first), epithet: own(nameBook.epithet) };
    // 1.71.0: a she or he persona draws from that side's names (and names that say neither); none on that side, from all.
    if (side === "she" || side === "he") {
      const sided = names.first.filter((n) => { const p = L.namePronoun(n); return p === side || p === null; });
      if (sided.length) names.first = sided;
    }
    const fresh = names.first.filter((n) => !avoid.includes(n));
    const first = pick(rnd, fresh.length ? fresh : names.first) || "Nameless";
    const epithet = rnd() < 0.7 ? pick(rnd, names.epithet) : "";
    return { name: epithet ? `${first} ${epithet}` : first, first };
  };

  /** Only a new name, for a persona the GM likes but whose name does not fit (0.45.0). */
  L.rollPersonaName = ({ tables, campaign, category, seed, kinds = [], avoid = [], side = null }) => {
    const pack = tables?.campaigns?.[campaign] ?? tables?.campaigns?.default ?? {};
    L.notePronouns(tables);
    return drawName(L.seededRandom(seed), pack, category, (list) => forKinds(list, kinds), avoid, side);
  };

  /** The same person under a new name: the old first name swapped wherever the profile and quote say it. */
  L.renamePersona = (persona, { name, first }) => {
    const old = new RegExp(`\\b${escapeRe(persona.first)}\\b`, "g");
    const swap = (text) => String(text ?? "").replace(old, first);
    return { ...persona, name, first, quote: swap(persona.quote), sections: Object.fromEntries(Object.entries(persona.sections ?? {}).map(([k, v]) => [k, swap(v)])) };
  };

  /**
   * 1.46.0 (the owner: "if i named it tom and it was named lex, all the text should change lex's reference to tom's"): the old
   * name swapped for the new wherever it stands as a word: the whole name first ("Lex Ironside"), then the first name alone
   * ("Lex's"). Letters of any language count as part of a word, so "Boða" is never cut in half.
   */
  L.swapPersonName = (text, { from = "", fromFirst = "", to = "", toFirst = "" } = {}) => {
    let out = String(text ?? "");
    const word = (w) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(w)}(?![\\p{L}\\p{N}])`, "gu");
    const a = String(from ?? "").trim(), b = String(to ?? "").trim();
    const fa = String(fromFirst ?? "").trim(), fb = String(toFirst ?? "").trim();
    // A one-word old name was the first name too: the text says it as a first name, so it takes the new first name.
    if (a && b && a !== b && a !== fa) out = out.replace(word(a), () => b);
    if (fa && fb && fa !== fb) out = out.replace(word(fa), () => fb);
    return out;
  };
  /** A persona under a name the GM typed: its name and first name, and its quote and profile told with the new one. */
  L.personaRenamedTo = (persona, name) => {
    const clean = String(name ?? "").replace(/\s+/g, " ").trim();
    if (!persona || !clean) return persona;
    const first = clean.split(" ")[0];
    const how = { from: persona.name, fromFirst: persona.first, to: clean, toFirst: first };
    const swap = (s) => L.swapPersonName(s, how);
    return { ...persona, name: clean, first, quote: swap(persona.quote), sections: Object.fromEntries(Object.entries(persona.sections ?? {}).map(([k, v]) => [k, swap(v)])) };
  };

  /**
   * A persona made a character of the Dramatis Personae (0.45.0): a People entry keyed by its name
   * (a second of the same name keyed by its token too), with its quote and the current chapter.
   * Never met, so the players see nothing of it yet.
   */
  L.promoteRecord = (record, persona, { img = null, chapter = "", tokenId = "" } = {}) => {
    const base = `Name.${L.slug(persona.name)}`;
    const key = record?.subjects?.[base] ? `${base}-${L.slug(tokenId)}` : base;
    const subject = { key, kind: "People", name: persona.name, img, names: [persona.name, persona.first].filter(Boolean) };
    const next = L.setQuote(L.reveal(record, { subject, texts: {}, at: null }), key, persona.quote ?? "");
    if (chapter) next.subjects[key].chapter = chapter;
    next.subjects[key].fromPersona = true;
    return { record: next, key };
  };

  /** A character made from a persona goes back (0.45.1): its entry, its ties and its place in the questions leave. */
  L.demoteRecord = (record, key) => {
    if (!record?.subjects?.[key]?.fromPersona) return record;
    const next = structuredClone(record);
    delete next.subjects[key];
    if (Array.isArray(next.ties)) next.ties = next.ties.filter((x) => x.a !== key && x.b !== key);
    for (const q of next.questions ?? []) q.faces = (q.faces ?? []).filter((k) => k !== key);
    return next;
  };

  /**
   * Roll one person.
   * @param {{tables: object, campaign: string, category: string, role: string, seed: string, kinds?: string[], avoid?: string[]}} args
   *   avoid: first names already worn on the scene, not rolled again while others remain
   * @returns {{name: string, first: string, quote: string, sections: object}}
   */
  L.rollPersona = ({ tables, campaign, category, role, seed, kinds = [], avoid = [], side = null }) => {
    const rnd = L.seededRandom(seed);
    const pack = tables?.campaigns?.[campaign] ?? tables?.campaigns?.default ?? {};
    const cat = tables?.categories?.[category] ?? tables?.categories?.default ?? {};
    const catDefault = tables?.categories?.default ?? {};
    const own = (list) => forKinds(list, kinds);
    const field = (k) => own(pack[category]?.[k]).length ? own(pack[category][k]) : own(pack.default?.[k]);
    const catField = (k) => own(cat[k]).length ? own(cat[k]) : own(catDefault[k]);
    L.notePronouns(tables);
    const { name, first } = drawName(rnd, pack, category, own, avoid, side);
    const r = L.personaRole(role) || "stranger";
    // What the world sees: a cover for a job nobody owns to (0.170.0), drawn by its own seed so the rest of the roll is unchanged.
    const covers = tables?.covers ?? [];
    const shown = L.HIDDEN_JOB.test(r) && covers.length ? covers[Math.floor(L.seededRandom(`${seed}|cover`)() * covers.length)] : r;
    const fill = (s, as = r) => String(s ?? "").replaceAll("{first}", first).replaceAll("{a_role}", L.withArticle(as)).replaceAll("{role}", as).trim();
    // A piece written with its frame's opening already on it is not given the opening twice.
    const bare = (s, opening, as = r) => fill(s, as).replace(new RegExp(`^${opening.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("FIRST", "\\S+")}\\s*`, "i"), "").replace(/[.]$/, "");
    const sections = {
      Resonance: stop(fill(pick(rnd, catField("resonance")))),
      Emotions: `${first} most often feels ${join(pickN(rnd, catField("emotions"), 5).map(fill))}.`,
      Motivations: `${first} wants ${join(pickN(rnd, field("motivations"), 3).map((m) => bare(m, "FIRST wants")))}.`,
      Inspirations: `When playing ${first}, channel ${join(pickN(rnd, catField("inspirations"), 3).map(fill))}.`,
      Persona: `To the world, ${first} is ${bare(pick(rnd, catField("world")), "To the world, FIRST is", shown)}. ${stop(fill(pick(rnd, catField("close"))))} Only ${first} knows ${bare(pick(rnd, field("secrets")), "Only FIRST knows")}.`,
      Morale: stop(fill(pick(rnd, catField("morale")))),
      Relationships: stop(fill(pick(rnd, field("ties")))),
      Win: stop(fill(pick(rnd, field("wins")))),
      Loss: stop(fill(pick(rnd, field("losses")))),
      Treatment: stop(fill(pick(rnd, catField("treatment"))))
    };
    return { name, first, quote: fill(pick(rnd, field("quotes"))), sections };
  };
  /**
   * A persona's own lore (0.124.0): what a knowledge roll finds about this rolled person, built from their
   * profile and their aspects, the same every time. Folk: the face they show and how folk know them by sight; Hunters: what they
   * want and who they are bound to; Few: the thing only they know, and the worry under it.
   */
  L.personaLore = (persona, { aspects = null, t = (k) => k } = {}) => {
    const out = { common: [], learned: [], secret: [] };
    if (!persona) return out;
    const first = persona.first || persona.name || "";
    for (const x of L.draftLore(persona.sections ?? {})) if (out[x.band] && !out[x.band].includes(x.text)) out[x.band].push(x.text);
    if (aspects?.look) out.common.push(t("LOREKEEPER.PersonaLore.Look", { first, look: aspects.look }));
    if (aspects?.worries) out.secret.push(t("LOREKEEPER.PersonaLore.Worry", { first, worry: aspects.worries }));
    return out;
  };
  /** The persona's made-up lore on its dossier (37A): each band, tagged made up, with Roll again and Keep. */
  L.personaLoreHtml = (lore, { t = (k) => k } = {}) => {
    const e = L.escape;
    const bands = L.BANDS.filter((b) => lore?.[b]?.length).map((b) => `<div class="lk-pl-band lk-band-${b}"><div class="lk-pl-head"><b>${e(t(`LOREKEEPER.Tier.${b}`))}</b><span class="lk-pl-made">${e(t("LOREKEEPER.PersonaLore.Made"))}</span></div>`
      + lore[b].map((x) => `<p>${e(x)}</p>`).join("") + `</div>`).join("");
    if (!bands) return "";
    return `<section class="lk-pl"><h4>${e(t("LOREKEEPER.PersonaLore.Title"))}</h4><p class="lk-muted">${e(t("LOREKEEPER.PersonaLore.Lead"))}</p>${bands}`
      + `<div class="lk-pl-acts"><button type="button" data-action="personaLoreAgain"><i class="fa-solid fa-dice"></i> ${e(t("LOREKEEPER.PersonaLore.Again"))}</button>`
      + `<button type="button" data-action="personaKeep"><i class="fa-solid fa-bookmark"></i> ${e(t("LOREKEEPER.PersonaLore.Keep"))}</button></div></section>`;
  };
  /** Make a character's card (0.124.0): the profile beside the drafted lore, each line ticked and changeable. */
  L.promoteCardHtml = (persona, lore, { t = (k) => k } = {}) => {
    const e = L.escape;
    const s = persona?.sections ?? {};
    const profile = ["Persona", "Motivations", "Relationships"].filter((k) => s[k]).map((k) => `<p><b>${e(k)}.</b> ${e(s[k])}</p>`).join("");
    const lines = L.BANDS.flatMap((b) => (lore?.[b] ?? []).map((text, i) => ({ b, i, text })));
    const rows = lines.map((x) => `<label class="lk-pc-line lk-band-${x.b}"><input type="checkbox" name="on-${x.b}-${x.i}" checked /><span class="lk-pc-band">${e(t(`LOREKEEPER.Tier.${x.b}`))}</span>`
      + `<textarea name="text-${x.b}-${x.i}" rows="2">${e(x.text)}</textarea></label>`).join("");
    return `<div class="lk-promote"><section class="lk-promote-profile"><h4>${e(t("LOREKEEPER.PersonaLore.ForDramatis"))}</h4>${profile}</section>`
      + `<section class="lk-promote-lore"><h4>${e(t("LOREKEEPER.PersonaLore.ForLore"))}</h4><p class="lk-muted">${e(t("LOREKEEPER.PersonaLore.CardLead"))}</p><div data-lk-promote-lines>${rows}</div></section></div>`;
  };
  /** The lines a GM kept on the card: band and words, in band order. */
  L.promoteCardLines = (form, lore) => L.BANDS.flatMap((b) => (lore?.[b] ?? []).map((_, i) => ({ band: b, on: !!form?.elements?.[`on-${b}-${i}`]?.checked, text: String(form?.elements?.[`text-${b}-${i}`]?.value ?? "").trim() })))
    .filter((x) => x.on && x.text).map(({ band, text }) => ({ band, text }));
  /**
   * What the Give personas button does (0.58.0): the selected tokens at once; with none selected, the
   * scene's stock tokens after a question that counts them; nothing to name, a word saying so.
   */
  L.personaPress = ({ selected = 0, eligible = 0 } = {}) => (selected > 0 ? { act: "selected" } : eligible > 0 ? { act: "ask", count: eligible } : { act: "none" });
  /**
   * Names for the selected tokens (0.67.0):
   * each token's state is "stock" (a stock NPC with no name yet), "named" (a persona), "character" (a persona made a character)
   * or "other". Stock ones are named; when there are none, every named one gets a new name; the rest are skipped, counted.
   */
  L.namePlan = (states = []) => {
    const at = (s) => states.map((x, i) => (x === s ? i : -1)).filter((i) => i >= 0);
    const give = at("stock"), rename = give.length ? [] : at("named");
    return { give, rename, skipped: states.length - give.length - rename.length };
  };
  /** The tokens a Give personas press names (0.57.0: "more focused"): the selected ones when any, else the scene's. */
  L.personaTargets = (selected = [], sceneTokens = []) => ((selected ?? []).length ? [...selected] : [...(sceneTokens ?? [])]);

  // ---- A world's own persona names (0.60.0): in a box per kind (A), one pasted list (B)
  // or a file (C); added to the module's names, or used alone where given. ----
  /** The kinds the name tables keep: people, fiends, celestials, fey, giants, dragons, everyone else. */
  L.PERSONA_NAME_KINDS = Object.freeze(["humanoid", "fiend", "celestial", "fey", "giant", "dragon", "default"]);
  const clean = (list) => [...new Set((list ?? []).map((x) => String(x ?? "").trim()).filter(Boolean))];
  /** The tables with a world's own names in the campaign's names: added, or (mode "only") alone for each part given. */
  L.withOwnNames = (tables, campaign, own) => {
    const kinds = own?.kinds ?? {};
    if (!tables || !Object.values(kinds).some((k) => clean(k?.first).length || clean(k?.epithet).length)) return tables;
    const next = structuredClone(tables);
    next.campaigns ??= {};
    const pack = (next.campaigns[campaign] ??= structuredClone(next.campaigns.default ?? {}));
    pack.names ??= {};
    const base = (kind) => pack.names[kind] ?? next.campaigns.default?.names?.[kind] ?? {};
    for (const kind of L.PERSONA_NAME_KINDS) {
      const mine = kinds[kind];
      if (!mine) continue;
      const b = base(kind), out = { first: [...(b.first ?? [])], epithet: [...(b.epithet ?? [])] };
      for (const part of ["first", "epithet"]) {
        const given = clean(mine[part]);
        if (!given.length) continue;
        out[part] = own.mode === "only" ? given : [...new Set([...out[part], ...given])];
      }
      pack.names[kind] = out;
    }
    return next;
  };
  const KIND_WORDS = { people: "humanoid", person: "humanoid", humanoid: "humanoid", humanoids: "humanoid", folk: "humanoid", fiend: "fiend", fiends: "fiend", devils: "fiend", demons: "fiend",
    celestial: "celestial", celestials: "celestial", fey: "fey", faerie: "fey", giant: "giant", giants: "giant", dragon: "dragon", dragons: "dragon",
    default: "default", others: "default", "everyone else": "default", everyone: "default", other: "default" };
  const PART_WORDS = { first: "first", "first names": "first", names: "first", "given names": "first", epithet: "epithet", epithets: "epithet", bynames: "epithet", surnames: "epithet", "family names": "epithet" };
  const items = (text) => String(text ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
  /** Names read from a list or a file put in: only the parts it gives replace this world's (data audit: first names alone kept the epithets). */
  L.mergeOwnNames = (now, got) => {
    const next = structuredClone(now ?? { mode: "add", kinds: {} });
    next.kinds ??= {};
    for (const [k, v] of Object.entries(got ?? {})) {
      next.kinds[k] ??= { first: [], epithet: [] };
      for (const part of ["first", "epithet"]) if ((v?.[part] ?? []).length) next.kinds[k][part] = [...v[part]];
    }
    return next;
  };
  /** Whether names read in replace names this world already had for a kind (live re-check: the GM's typed ones went unsaid). */
  L.namesReplaced = (now, got) => Object.entries(got ?? {}).some(([k, v]) => ["first", "epithet"].some((part) => {
    const had = now?.kinds?.[k]?.[part] ?? [], put = v?.[part] ?? [];
    return put.length > 0 && had.length > 0 && JSON.stringify(had) !== JSON.stringify(put);
  }));
  /** What a list or a file read in says: the kinds it read, and that the names there before are replaced when they were. */
  L.namesReadNotice = (now, got, { t = (k) => k } = {}) => t(L.namesReplaced(now, got) ? "LOREKEEPER.Names.Replaced" : "LOREKEEPER.Names.Read",
    { kinds: Object.keys(got ?? {}).map((k) => t(`LOREKEEPER.Names.Kind.${k}`)).join(", ") });
  /** One list (B): "## People", then "first:" and "epithets:" lines, or names alone; a kind it does not know is skipped. */
  L.parsePersonaNames = (text) => {
    const out = {};
    let kind = null;
    for (const line of String(text ?? "").replace(/\r/g, "").split("\n")) {
      const h = /^\s*#{1,3}\s*(.+?)\s*$/.exec(line);
      if (h) { kind = KIND_WORDS[h[1].toLowerCase().replace(/:$/, "")] ?? null; if (kind) out[kind] ??= { first: [], epithet: [] }; continue; }
      if (!kind || !line.trim()) continue;
      const m = /^\s*([a-z ]+?)\s*:\s*(.*)$/i.exec(line);
      const part = m ? PART_WORDS[m[1].toLowerCase()] : null;
      if (part) out[kind][part].push(...items(m[2])); else out[kind].first.push(...items(line));
    }
    for (const k of Object.keys(out)) out[k] = { first: clean(out[k].first), epithet: clean(out[k].epithet) };
    return out;
  };
  /** A file (C): the one list's shape, a CSV with first and epithet columns, or one name a line, for the kind chosen. */
  L.parseNameFile = (text, kind = "humanoid") => {
    const src = String(text ?? "").replace(/\r/g, "");
    if (/^\s*#{1,3}\s*\S/m.test(src)) return L.parsePersonaNames(src);
    const lines = src.split("\n").filter((l) => l.trim());
    if (lines.length && /^\s*first\s*,/i.test(lines[0])) {
      const cols = lines[0].split(",").map((c) => PART_WORDS[c.trim().toLowerCase()] ?? null);
      const out = { first: [], epithet: [] };
      for (const l of lines.slice(1)) l.split(",").forEach((v, i) => { if (cols[i] && v.trim()) out[cols[i]].push(v.trim()); });
      return { [kind]: { first: clean(out.first), epithet: clean(out.epithet) } };
    }
    return { [kind]: { first: clean(lines), epithet: [] } };
  };
  // ---- 1.71.0: token art from the GM's folder (the owner: a folder per role, female and male in it, half and half) ----
  /** A picture or a short video a token can wear. */
  L.ART_FILE = /\.(png|jpe?g|webp|gif|svg|avif|webm|mp4|m4v)$/i;
  /** A side folder's name: female and male, and the plain words a GM may use for them. */
  L.artSideOf = (name) => {
    const w = String(name ?? "").trim().toLowerCase();
    if (/^(female|females|women|woman|she|her|f)$/.test(w)) return "she";
    if (/^(male|males|men|man|he|him|m)$/.test(w)) return "he";
    return null;
  };
  /** A role's folder key: case, spaces, dashes and a plural dropped, so "Bandits", "bandit" and "Cult-Fanatic" match their roles. */
  L.roleFolderKey = (name) => {
    let w = String(name ?? "").replace(/\s*\(.*\)$/, "").replace(/\s+\d+$/, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (/ves$/.test(w)) w = w.replace(/ves$/, "f");
    else if (/(ss|sh|ch|x)es$/.test(w)) w = w.replace(/es$/, "");
    else if (/[^s]s$/.test(w)) w = w.replace(/s$/, "");
    return w.replace(/^vistani$/, "vistana");
  };
  /** The last part of a folder path, its name. */
  L.folderName = (path) => { const parts = String(path ?? "").replace(/\/+$/, "").split("/"); return decodeURIComponent(parts[parts.length - 1] ?? ""); };
  /** Of the folders in the art folder, the one for this role, or null. */
  L.matchRoleFolder = (dirs = [], role = "") => {
    const want = L.roleFolderKey(role);
    return want ? dirs.find((d) => L.roleFolderKey(L.folderName(d)) === want) ?? null : null;
  };
  /** Half and half (the owner's pick): either side by the toss; if only one side has pictures, that side. */
  L.pickPersonaSide = (rnd, { she = 0, he = 0 } = {}) => {
    if (she > 0 && he === 0) return "she";
    if (he > 0 && she === 0) return "he";
    return rnd() < 0.5 ? "she" : "he";
  };
  /** A picture for the token: one no other token on the scene wears if there is one, else any. */
  L.pickPersonaArt = (rnd, files = [], worn = []) => {
    if (!files.length) return null;
    const fresh = files.filter((f) => !worn.includes(f));
    const pool = fresh.length ? fresh : files;
    return pool[Math.floor(rnd() * pool.length)];
  };
  // 1.72.0 (the owner: "can it pick the female or male folder from the name too?"): a name the GM types picks the side. The
  // persona tables' own lists first; a name they do not hold, by an ending the campaigns' names share (a guess, kept narrow).
  const SHE_END = /(hild|hildr|run|gerd|gerdr|dis|frid|fridr|veig|borg|laug|gunn|unn|[^aeiou]a|ia|ette|elle|ine|issa)$/i;
  const HE_END = /(son|ulf|ulfr|olf|olfr|bjorn|björn|mund|vald|ald|ard|mir|ich|vich|ovich|grim|stein|steinn|thor|orm|kell|ketil|erling|rik|ric)$/i;
  /** She or he for a first name: the tables' lists, else a narrow guess by its ending; null when neither. */
  L.nameSideOf = (name = "") => {
    const first = String(name ?? "").trim().split(/\s+/)[0] ?? "";
    const known = L.namePronoun(first);
    if (known) return known;
    const w = first.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (w.length < 3) return null;
    const she = SHE_END.test(w), he = HE_END.test(w);
    return she && !he ? "she" : he && !she ? "he" : null;
  };
  /** A role as a folder is named: the statblock's own words, brackets and numbers dropped ("Bandit Captain"). */
  L.roleFolderTitle = (name) => String(name ?? "").replace(/\s*\(.*\)$/, "").replace(/\s+\d+$/, "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  /** The Token art block of the Persona names group: the folder, Browse, Make role folders. */
  L.personaArtPanelHtml = ({ art = {}, t = (k) => k } = {}) => {
    const e = L.escape;
    const path = String(art?.path ?? "");
    return `<section class="lk-names-art"><h4>${e(t("LOREKEEPER.PersonaArt.Title"))}</h4><p class="lk-muted">${e(t("LOREKEEPER.PersonaArt.Lead"))}</p>`
      + `<div class="lk-names-art-row"><input type="text" data-lk-art-path value="${e(path)}" placeholder="${e(t("LOREKEEPER.PersonaArt.None"))}" />`
      + `<button type="button" data-lk="artBrowse"><i class="fa-solid fa-folder-open"></i> ${e(t("LOREKEEPER.PersonaArt.Browse"))}</button></div>`
      + `<div class="lk-names-art-row"><button type="button" data-lk="artFolders"${path ? "" : " disabled"}><i class="fa-solid fa-folder-tree"></i> ${e(t("LOREKEEPER.PersonaArt.Make"))}</button>`
      + `<span class="lk-muted">${e(t(path ? "LOREKEEPER.PersonaArt.MakeHint" : "LOREKEEPER.PersonaArt.PickFirst"))}</span></div></section>`;
  };
  /** The Persona names group: added or only mine, a tab per kind with its count, two boxes, Roll five, one list to paste, a file. */
  L.personaNamesPanelHtml = ({ own = {}, kind = "humanoid", preview = [], art = null, t = (k) => k } = {}) => {
    const e = L.escape;
    const kinds = own?.kinds ?? {};
    const mine = kinds[kind] ?? { first: [], epithet: [] };
    const count = (k) => clean(kinds[k]?.first).length + clean(kinds[k]?.epithet).length;
    const mode = own?.mode === "only" ? "only" : "add";
    const radio = (v) => `<label><input type="radio" name="lk-names-mode" value="${v}" data-lk-names-mode${mode === v ? " checked" : ""} /> ${e(t(v === "only" ? "LOREKEEPER.Names.Only" : "LOREKEEPER.Names.Add"))}</label>`;
    const tabs = L.PERSONA_NAME_KINDS.map((k) => `<button type="button" data-lk="namesKind" data-kind="${k}"${k === kind ? ' class="on"' : ""}>${e(t(`LOREKEEPER.Names.Kind.${k}`))}${count(k) ? ` <em>${count(k)}</em>` : ""}</button>`).join("");
    const box = (part, label) => `<label class="lk-names-box"><b>${e(t(label))}</b><textarea data-lk-names="${part}" data-kind="${kind}" rows="5">${e(clean(mine[part]).join("\n"))}</textarea></label>`;
    return `<div class="lk-names"><p class="lk-muted">${e(t("LOREKEEPER.Names.Lead"))}</p><div class="lk-names-mode">${radio("add")}${radio("only")}</div>`
      + `<nav class="lk-names-kinds">${tabs}</nav><div class="lk-names-boxes">${box("first", "LOREKEEPER.Names.First")}${box("epithet", "LOREKEEPER.Names.Epithets")}</div>`
      + `<div class="lk-names-roll"><button type="button" data-lk="namesRoll">${e(t("LOREKEEPER.Names.Roll"))}</button><span class="lk-names-preview">${preview.map((p) => e(p)).join(" · ")}</span></div>`
      + `<details class="lk-names-more"><summary>${e(t("LOREKEEPER.Names.Paste"))}</summary><p class="lk-muted">${e(t("LOREKEEPER.Names.PasteHint"))}</p><textarea data-lk-names-paste rows="6"></textarea><button type="button" data-lk="namesPaste">${e(t("LOREKEEPER.Names.PasteRead"))}</button></details>`
      + `<label class="lk-names-file">${e(t("LOREKEEPER.Names.File"))} <input type="file" data-lk-names-file accept=".txt,.csv,.md,text/plain,text/csv,text/markdown" /></label>`
      + (art ? L.personaArtPanelHtml({ art, t }) : "") + `</div>`;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/personas.js");
