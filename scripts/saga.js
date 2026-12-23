globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The session saga (0.82.0, moved here from the Grand Bazaar, where it was
// built in 0.111.0 to 0.135.0): the skald's telling of a session, written as a
// page of The Saga when the GM ends it. Battle comes from the Bazaar's kill
// tally when it keeps one, else from the Lorekeeper's own Deeds; harvest,
// market, craft and lore only from the Bazaar's hand-over (gb.api.sagaRecords);
// the dice from the chat log and the hit points the party lost (Rolls of the
// Night). It invents nothing: no weapon, wound or weather the record does not
// hold, and names, never pronouns. A creature's kind becomes a kenning ("three
// of the wolf-kin", "the young wyrm"), the killing blow's element a deed ("fell
// to Brannoc's frost"). The same session always reads the same: every choice is
// drawn from a pick seeded with its title. Pure: every word comes through the
// `t` it is handed; saga-world.js gathers, writes and posts.
(() => {
  const L = globalThis.Lorekeeper;
  const esc = (s) => L.escape(s);
  const idT = (k) => k;

  // ---- seeded choice (the Bazaar's rng.js: FNV-1a over the seed, then Mulberry32) ----
  const hashSeed = (str) => {
    let h = 0x811c9dc5;
    const s = String(str ?? "");
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0) || 0x9e3779b9;
  };
  /** A seeded pick: the same seed always picks the same words. */
  L.sagaRng = (seed) => {
    let a = hashSeed(seed) >>> 0;
    const next = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let x = a;
      x = Math.imul(x ^ (x >>> 15), x | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    return { next, pick: (list) => (list && list.length ? list[Math.floor(next() * list.length)] : null) };
  };

  // ---- words ----
  const countWord = (n) => {
    const c = Math.max(0, Math.round(Number(n) || 0));
    return c === 0 ? "no" : (L.countWord ? L.countWord(c) : String(c));
  };
  /** "a", "a and b", "a, b and c". */
  L.sagaAnd = (list) => new Intl.ListFormat("en-GB", { type: "conjunction" }).format([...(list ?? [])].filter(Boolean).map(String));
  /** Gold as a person reads it: "7,225", "0.5". */
  L.sagaGold = (gp) => (Number(gp) || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
  /** A key with its own words for one ("...One"), else the many. */
  const tCount = (t, key, n, data = {}) => t(Math.abs(Number(n) || 0) === 1 ? `${key}One` : key, { ...data, count: Number(n) || 0 });

  /** Plurals English does not make by rule, matched at the end of a word: a werewolf is a wolf, a shelf an elf. */
  const IRREGULAR = Object.freeze({ wolf: "wolves", elf: "elves", dwarf: "dwarves", thief: "thieves", woman: "women", goose: "geese", mouse: "mice", tooth: "teeth", foot: "feet", hoof: "hooves" });
  /** The same, only as a whole word: a human is not a hu-man, nor a box an ox. */
  const IRREGULAR_WHOLE = Object.freeze({ man: "men", ox: "oxen", draugr: "draugr" });
  /** One word made plural: an irregular ending, a word already plural ("Boots") left alone, then English rules. */
  L.sagaPluralWord = (word) => {
    const lower = String(word ?? "").toLowerCase();
    const irregular = Object.keys(IRREGULAR).find((k) => lower.endsWith(k));
    let plural;
    if (IRREGULAR_WHOLE[lower]) plural = IRREGULAR_WHOLE[lower];
    else if (irregular) plural = `${lower.slice(0, -irregular.length)}${IRREGULAR[irregular]}`;
    else if (/[^su]s$/.test(lower)) plural = lower;
    else if (/(s|x|z|ch|sh)$/.test(lower)) plural = `${lower}es`;
    else if (/[^aeiou]y$/.test(lower)) plural = `${lower.slice(0, -1)}ies`;
    else plural = `${lower}s`;
    const w = String(word ?? "");
    return w.charAt(0) && w.charAt(0) === w.charAt(0).toUpperCase() ? plural.charAt(0).toUpperCase() + plural.slice(1) : plural;
  };
  /** A name made plural by its head word: "Dire Wolves", "Potions of Healing"; one already plural ("Boots of Elvenkind") as it is. */
  L.sagaPlural = (name) => {
    const text = String(name ?? "").trim();
    const paren = text.indexOf(" (");
    const ofAt = text.search(/ of /i);
    const cut = [paren, ofAt].filter((n) => n > 0).sort((a, b) => a - b)[0] ?? text.length;
    const head = text.slice(0, cut).split(/\s+/);
    const last = head.pop() ?? "";
    return [...head, L.sagaPluralWord(last)].join(" ") + text.slice(cut);
  };
  /** Whether a name is already plural by its head word ("Boots of Elvenkind", "Gills"). */
  L.sagaIsPlural = (name) => /[^su]s$/i.test(String(name ?? "").trim().split(/ of | \(/i)[0].split(/\s+/).pop() ?? "");
  /** A creature's own name, without a copy's number or a note: "Wolf (2)" and "Wolf 3" are a Wolf. */
  L.sagaBaseName = (name) => String(name ?? "").trim().replace(/\s*\([^)]*\)$/, "").replace(/\s+\d+$/, "").trim();
  /** A sentence's first letter made a capital, and a full stop when it has none. */
  L.sagaSentence = (text) => {
    const s = String(text ?? "").trim();
    return s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}${/[.!?]$/.test(s) ? "" : "."}` : "";
  };
  const cap = (text) => { const s = String(text ?? ""); return s.charAt(0).toUpperCase() + s.slice(1); };
  /** A shop's name inside a sentence: "The Tannery" is "the Tannery" there. */
  const shopIn = (name) => String(name ?? "").replace(/^The\s/, "the ");
  /** "a" or "an", by how the word that follows sounds: "a Unicorn Horn", "an hour". */
  L.sagaArticle = (word) => {
    const w = String(word ?? "").trim();
    if (/^(uni|use|usu|eu|one|ewe)/i.test(w)) return "a";
    if (/^(hour|honest|honou?r|heir)/i.test(w)) return "an";
    return /^[aeiou]/i.test(w) ? "an" : "a";
  };
  const hasArticle = (name) => /^(the|a|an)\s/i.test(String(name ?? "").trim());
  /** One thing by its name, with an article when it wants one: "a Silver Ring", "Boots of Elvenkind", "The Ring of Winter". */
  L.sagaOne = (name) => { const s = String(name ?? "").trim(); return hasArticle(s) || L.sagaIsPlural(s) ? s : `${L.sagaArticle(s)} ${s}`; };
  /** A creature told by name: a named one bare ("Grimtooth"), else "the Wolf", never "the The Beast". */
  const creatureIn = (name, named = false) => { const own = L.sagaBaseName(name); return named || hasArticle(own) ? own : `the ${own}`; };
  const fill = (shape, data) => String(shape).replace(/\{(\w+)\}/g, (whole, key) => (key in data ? String(data[key]) : whole));
  /** Records in the order met, grouped by a key. */
  const group = (list, keyOf) => {
    const groups = new Map();
    for (const item of list ?? []) { const key = keyOf(item); if (!groups.has(key)) groups.set(key, []); groups.get(key).push(item); }
    return groups;
  };

  // ---- of battle ----
  /** Each kind of creature in the skald's words, one and many. Any other kind, by its own name. */
  L.SAGA_KENNINGS = Object.freeze({
    beast: { one: "one of the {base}-kin", many: "{count} of the {base}-kin" },
    monstrosity: { one: "one of the {base}-kin", many: "{count} of the {base}-kin" },
    dragon: { one: "the {age}wyrm", many: "{count} wyrms" },
    undead: { one: "one of the draugr", many: "{count} of the draugr" },
    giant: { one: "one of the jotun-kin", many: "{count} of the jotun-kin" },
    fiend: { one: "a hell-born thing", many: "{count} hell-born" },
    fey: { one: "one of the elf-folk", many: "{count} of the elf-folk" },
    elemental: { one: "a storm-born thing", many: "{count} storm-born" },
    construct: { one: "a made-thing", many: "{count} made-things" },
    aberration: { one: "a thing of the outer dark", many: "{count} things of the outer dark" },
    plant: { one: "a root-thing", many: "{count} root-things" },
    ooze: { one: "one of the creeping", many: "{count} of the creeping" },
    celestial: { one: "one of the shining ones", many: "{count} of the shining ones" }
  });
  const BY_NAME = Object.freeze({ one: "the {name}", many: "{count} {plural}" });
  /** Foes in the skald's words: "three of the wolf-kin", "the young wyrm", "three Bandits". */
  L.sagaFoes = (kind, name, count) => {
    const own = L.sagaBaseName(name);
    const key = String(kind ?? "").toLowerCase();
    if (key === "dragon" && /\bwyrmling\b/i.test(own)) return count === 1 ? "a wyrmling" : `${countWord(count)} wyrmlings`;
    // A name that brings its own article ("The Beast") keeps it.
    if (!L.SAGA_KENNINGS[key] && count === 1 && hasArticle(own)) return own;
    const form = L.SAGA_KENNINGS[key] ?? BY_NAME;
    const age = (own.match(/\b(young|adult|ancient)\b/i)?.[1] ?? "").toLowerCase();
    return (count === 1 ? form.one : form.many)
      .replace("{base}", (own.split(/\s+/).pop() ?? "").toLowerCase())
      .replace("{age}", age ? `${age} ` : "")
      .replace("{count}", countWord(count))
      .replace("{name}", own)
      .replace("{plural}", L.sagaPlural(own));
  };
  /** The killing blow's element, as a deed of the one who struck it. A blade, point or blow says nothing of a weapon. */
  L.SAGA_ELEMENTS = Object.freeze({ cold: "frost", fire: "flame", lightning: "lightning", thunder: "thunder", acid: "acid", poison: "venom", necrotic: "grave-touch", radiant: "light", force: "unseen blow", psychic: "mind-strike" });
  const BATTLE = Object.freeze({
    open: ["The ravens ate well at {place}.", "At {place} the crows grew fat.", "Silence fell over {place} when it was done."],
    openNowhere: "The ravens ate well.",
    plain: ["{foes} went down before {who}", "{who} sent {foes} to the dark"],
    element: "{foes} fell to {who}'s {element}",
    great: ["{name} met {who} and did not rise.", "Even {name} fell, at {who}'s hand."],
    greatElement: "{name} fell to {who}'s {element}.",
    unseen: "{who} slew something unseen."
  });
  /** A kill the players may not read the name of: the Bazaar's hidden one, or a Deeds victim told as "a foe". */
  const isUnseen = (k, unseen) => !!k?.unseen || (unseen && k?.creature === unseen);
  /** Of battle: the ravens at the place, then each who struck and what fell to them. */
  L.sagaBattle = (kills, rng, opts = {}) => {
    const list = kills ?? [];
    if (!list.length) return "";
    const scene = list.find((k) => k.scene)?.scene ?? "";
    const place = L.placeName?.(scene) ?? scene;
    const open = place ? fill(rng.pick(BATTLE.open), { place }) : BATTLE.openNowhere;
    return [open, L.sagaBattleBody(list, rng, opts)].filter(Boolean).join(" ");
  };
  /** Of battle, without the ravens: each who struck, their foes by kind in kennings, the killing element, a great foe in a sentence of its own. */
  L.sagaBattleBody = (kills, rng, { unseen = "" } = {}) => {
    const out = [];
    for (const [who, theirs] of group(kills ?? [], (k) => String(k.byName ?? ""))) {
      const ordinary = theirs.filter((k) => !isUnseen(k, unseen) && !k.great);
      const clauses = [];
      // By how the skald names them: a Wolf and a Dire Wolf are both the wolf-kin.
      const keyOf = (k) => (L.SAGA_KENNINGS[String(k.kind ?? "").toLowerCase()] ? L.sagaFoes(k.kind, k.creature, 1) : `${k.kind ?? ""}|${L.sagaBaseName(k.creature)}`);
      for (const g of group(ordinary, keyOf).values()) {
        const foes = L.sagaFoes(g[0].kind, g[0].creature, g.length);
        const elements = new Set(g.map((k) => L.SAGA_ELEMENTS[k.cause] ?? ""));
        const element = elements.size === 1 ? [...elements][0] : "";
        clauses.push(element ? fill(BATTLE.element, { foes, who, element }) : fill(rng.pick(BATTLE.plain), { foes, who }));
      }
      if (clauses.length) out.push(L.sagaSentence(clauses.length < 3 ? clauses.join(", and ") : `${clauses.slice(0, -1).join(", ")}, and ${clauses.at(-1)}`));
      if (theirs.some((k) => isUnseen(k, unseen))) out.push(fill(BATTLE.unseen, { who }));
      for (const k of theirs.filter((x) => !isUnseen(x, unseen) && x.great)) {
        const own = L.sagaBaseName(k.creature);
        // A named individual by its name; a great one of its kind by the kenning when it names one ("the young wyrm"), else "the Lich".
        const kenning = L.sagaFoes(k.kind, own, 1);
        // 1.66.1: a great foe with a name of its own ("Ingimund Cold-Hand") is told bare, as a named one is.
        const ownName = typeof L.genericName === "function" && !L.genericName(own);
        const name = k.great === "named" || hasArticle(own) || ownName ? own : kenning.startsWith("the ") ? kenning : `the ${own}`;
        const element = L.SAGA_ELEMENTS[k.cause] ?? "";
        out.push(L.sagaSentence(element ? fill(BATTLE.greatElement, { name, who, element }) : fill(rng.pick(BATTLE.great), { name, who })));
      }
    }
    return out.join(" ");
  };

  // ---- of the harvest, the market, craft and lore (from the Grand Bazaar's records) ----
  const HARVEST = Object.freeze([{ shape: "From {creature}, {who} took {parts}.", one: "its" }, { shape: "{who} cut {parts} from {creature}.", one: "the" }]);
  /** Parts that are a measure, not a count: told "its blood", never "two bloods". */
  const MASS = new Set(["dust", "blood", "ichor", "sap", "residue", "essence", "venom", "oil", "fat", "slime", "ash", "silk", "bile", "marrow", "powder", "salt", "wax", "resin"]);
  const isMass = (part) => MASS.has(String(part ?? "").trim().split(/\s+/).pop().toLowerCase());
  /** Of the harvest: by who cut and from which creature, a rare part first, parts by their kind ("its heart and four scales"). */
  L.sagaHarvest = (events, rng) => {
    const cuts = (events ?? []).filter((e) => e?.type === "harvest" && (e.parts ?? []).length);
    const out = [];
    for (const g of group(cuts, (e) => `${e.byName}|${L.sagaBaseName(e.creature)}|${!!e.named}`).values()) {
      const parts = new Map();
      for (const p of g.flatMap((e) => e.parts)) {
        const was = parts.get(p.part) ?? { part: p.part, count: 0, rare: false };
        parts.set(p.part, { ...was, count: was.count + (Number(p.count) || 1), rare: was.rare || !!p.rare });
      }
      const ordered = [...parts.values()].sort((a, b) => Number(b.rare) - Number(a.rare));
      const { shape, one } = rng.pick(HARVEST);
      const said = (part, n) => (n === 1 || isMass(part) ? `${one} ${part.toLowerCase()}` : `${countWord(n)} ${L.sagaPlural(part).toLowerCase()}`);
      // One record a body: three wolves cut are "the three Wolves".
      const bodies = g.length;
      const creature = bodies > 1 && !g[0].named ? `the ${countWord(bodies)} ${L.sagaPlural(L.sagaBaseName(g[0].creature))}` : creatureIn(g[0].creature, !!g[0].named);
      out.push(L.sagaSentence(fill(shape, { who: g[0].byName, creature, parts: L.sagaAnd(ordered.map((p) => said(p.part, p.count))) })));
      // What the knife spoiled: "Its heart and its head were spoiled in the cutting."
      const lost = new Map();
      for (const p of g.flatMap((e) => e.spoiled ?? [])) lost.set(p.part, (lost.get(p.part) ?? 0) + (Number(p.count) || 1));
      if (lost.size) {
        const many = lost.size > 1 || [...lost].some(([part, n]) => n > 1 && !isMass(part));
        out.push(L.sagaSentence(`${L.sagaAnd([...lost].map(([part, n]) => said(part, n)))} ${many ? "were" : "was"} spoiled in the cutting`));
      }
    }
    return out.join(" ");
  };
  /** Things changing hands: "two Wolf Pelts", "a Silver Ring". */
  const things = (entries) => {
    const counts = new Map();
    for (const e of entries) counts.set(e.itemName, (counts.get(e.itemName) ?? 0) + (Number(e.qty) || 1));
    return L.sagaAnd([...counts].map(([name, n]) => (n === 1 ? L.sagaOne(name) : `${countWord(n)} ${L.sagaPlural(name)}`)));
  };
  /**
   * Of the market: by character and shop, what was sold and bought for what gold ("after hard bargaining" when they
   * haggled over it), then a theft (unseen or caught), a refusal or a commission, each told as it went.
   */
  L.sagaMarket = (entries, rng, { coin = "gold" } = {}) => {
    const out = [];
    // The ledger keeps gold from the party's side (a purchase is minus); a tale tells what changed hands.
    const gold = (list) => L.sagaGold(list.reduce((sum, e) => sum + Math.abs(Number(e.gp) || 0), 0));
    for (const g of group(entries ?? [], (e) => `${e.actorName}|${e.shopName}`).values()) {
      const who = g[0].actorName;
      const shop = g[0].shopName;
      const sold = g.filter((e) => e.kind === "sell");
      const bought = g.filter((e) => e.kind === "buy");
      const haggled = new Set(g.filter((e) => e.kind === "haggle").map((e) => e.itemName));
      const hard = (deals) => (deals.some((e) => haggled.has(e.itemName)) ? " after hard bargaining" : "");
      const clauses = [
        ...(sold.length ? [`sold ${things(sold)} for ${gold(sold)} ${coin}${hard(sold)}`] : []),
        ...(bought.length ? [`bought ${things(bought)} for ${gold(bought)} ${coin}${hard(bought)}`] : [])
      ];
      if (clauses.length) out.push(`At ${shopIn(shop)}, ${who} ${L.sagaAnd(clauses)}.`);
      for (const e of g) {
        // A theft whose ending was never recorded is not guessed at.
        if (e.kind === "steal") {
          if (e.outcome === "success") out.push(L.sagaSentence(`${L.sagaOne(e.itemName)} left the counter in ${who}'s sleeve`));
          else if (e.outcome === "caught") out.push(`${who} was caught reaching for ${L.sagaOne(e.itemName)} at ${shopIn(shop)}.`);
        } else if (e.kind === "refused") out.push(L.sagaSentence(`${shop} would not deal with ${who}`));
        else if (e.kind === "commission") out.push(`${who} left ${L.sagaOne(e.itemName)} with ${shopIn(shop)} to be bettered.`);
      }
    }
    return out.join(" ");
  };
  /** Of craft and lore: crafts begun (at a shop, or by hand) and finished, and what was learned by study. */
  L.sagaLore = (events) => {
    const out = [];
    for (const e of events ?? []) {
      if (e?.type === "craft-begun") {
        const days = Number(e.days) === 1 ? "a day" : `${countWord(e.days)} days`;
        out.push(e.shop ? L.sagaSentence(`${e.shop} took up ${L.sagaOne(e.item)} for ${e.byName}, due in ${days}`) : `${e.byName} set to work on ${L.sagaOne(e.item)}, to be done in ${days}.`);
      } else if (e?.type === "craft-done" && e.instant) {
        // Made at once (crafting time off), never told as begun: who made it, and where.
        out.push(e.shop ? L.sagaSentence(`${e.shop} made ${L.sagaOne(e.item)} for ${e.byName}`) : L.sagaSentence(`${e.byName} made ${L.sagaOne(e.item)}`));
      } else if (e?.type === "craft-done") out.push(L.sagaSentence(`${L.sagaOne(e.item)} ${L.sagaIsPlural(e.item) ? "were" : "was"} finished for ${e.byName}`));
      else if (e?.type === "lore") out.push(`${e.byName} learned what ${L.sagaArticle(e.part)} ${e.part} can make.`);
      // A natural 1 at study: the part it was reading, spoiled.
      else if (e?.type === "lore-ruined") out.push(`${e.byName} spoiled ${L.sagaArticle(e.part)} ${e.part} trying to read it.`);
    }
    return out.join(" ");
  };

  /** The places a session touched: its kills' and harvests' scenes, then its shops, each once, as first met. */
  L.sagaPlaces = ({ kills = [], events = [], market = [], meetings = [] } = {}) => {
    const places = [];
    const add = (p) => { if (p && !places.includes(p)) places.push(p); };
    // A scene by its name without the GM's map code, as players read it everywhere else (0.127.0, review).
    const scene = (p) => L.placeName?.(p ?? "") ?? p;
    for (const k of kills) add(scene(k.scene));
    for (const e of events) if (e?.type === "harvest") add(scene(e.scene));
    // Only a shop the page tells of: not one where a haggle came to nothing, or a theft whose ending was never kept.
    const told = (m) => ["sell", "buy", "refused", "commission"].includes(m?.kind) || (m?.kind === "steal" && ["success", "caught"].includes(m.outcome));
    for (const m of market) if (told(m)) add(m.shopName);
    // Where the heroes met someone in play (0.83.0); a meeting from the notes knows no place.
    for (const m of meetings) add(m?.place);
    return L.sagaAnd(places);
  };

  /** The sign a hero's gold spent wears on the page; the saga rehearsal looks for the same one. */
  L.SAGA_MINUS = "−";

  /** How long the world turned since the last session ended, or "" when it was not kept or never moved. */
  L.sagaDays = (days, t = idT) => {
    if (days === null || days === undefined || !Number.isFinite(Number(days)) || Number(days) <= 0) return "";
    const n = Math.floor(Number(days));
    return n < 1 ? t("LOREKEEPER.Saga.DaysNone") : tCount(t, "LOREKEEPER.Saga.Days", n, { word: countWord(n) });
  };

  /** The party's line: how many foes fell and how many great ones, how many parts were cut, how much gold changed hands. */
  /** How often, in plain words: "once", "twice", "three times". */
  const times = (t, n) => (n === 1 ? t("LOREKEEPER.Saga.Times.once") : n === 2 ? t("LOREKEEPER.Saga.Times.twice") : t("LOREKEEPER.Saga.Times.many", { word: countWord(n) }));
  /**
   * The party's fortune (0.83.0): how often a natural twenty smiled, a natural 1 turned away, a hero was
   * brought low; only the parts that happened. "Twice fortune smiled on the party; once it turned away, and once a hero was brought low."
   */
  L.sagaFortuneLine = (deeds = [], t = idT) => {
    const n = (kind) => (deeds ?? []).filter((d) => d?.kind === kind).length;
    const crit = n("crit"), fumble = n("fumble"), low = n("fell");
    const parts = [];
    if (crit) parts.push(t("LOREKEEPER.Saga.Fortune.Smiled", { times: times(t, crit) }));
    if (fumble) parts.push(t(crit ? "LOREKEEPER.Saga.Fortune.TurnedAfter" : "LOREKEEPER.Saga.Fortune.Turned", { times: times(t, fumble) }));
    if (low) parts.push(t("LOREKEEPER.Saga.Fortune.Low", { times: times(t, low) }));
    if (!parts.length) return "";
    const [first, ...rest] = parts;
    return `${cap(first)}${rest.length ? `; ${rest.join(", and ")}` : ""}.`;
  };

  L.sagaPartyLine = ({ kills = [], events = [], market = [], deeds = [], sections = {}, t = idT, coin = "gold", unseen = "" } = {}) => {
    const lines = [];
    if (sections.battle && kills.length) {
      // A great foe kept hidden is not told as one.
      const great = kills.filter((k) => k.great && !isUnseen(k, unseen)).length;
      const foes = tCount(t, "LOREKEEPER.Saga.Party.Foes", kills.length, { word: countWord(kills.length) });
      lines.push(cap(great ? `${foes}, ${tCount(t, "LOREKEEPER.Saga.Party.Great", great, { word: countWord(great) })}` : foes) + ".");
    }
    const after = [];
    const parts = events.filter((e) => e?.type === "harvest").flatMap((e) => e.parts ?? []).reduce((n, p) => n + (Number(p.count) || 1), 0);
    if (sections.harvest && parts) after.push(tCount(t, "LOREKEEPER.Saga.Party.Parts", parts, { word: countWord(parts) }));
    const gold = market.filter((m) => m.kind === "sell" || m.kind === "buy").reduce((n, m) => n + Math.abs(Number(m.gp) || 0), 0);
    if (sections.market && gold) after.push(t("LOREKEEPER.Saga.Party.Gold", { gold: L.sagaGold(gold), coin }));
    if (after.length) lines.push(cap(after.join(", and ")) + ".");
    if (sections.battle) lines.push(L.sagaFortuneLine(deeds, t));
    return lines.filter(Boolean).join(" ");
  };

  /**
   * Every record under the name its actor has now: the kill tally keeps a token's name ("Erling"), the ledger and harvests
   * the actor's ("Erling Luta"), so one hero came out as two. An actor that is gone keeps the name it was kept under.
   */
  L.sagaCurrentNames = ({ kills = [], events = [], market = [], taken = [] } = {}, nameOf = () => null) => {
    const now = (id, was) => (id ? nameOf(id) ?? was : was);
    return {
      kills: kills.map((k) => ({ ...k, byName: now(k.by, k.byName) })),
      events: events.map((e) => ({ ...e, byName: now(e.by, e.byName) })),
      market: market.map((m) => ({ ...m, actorName: now(m.actorUuid, m.actorName) })),
      taken: taken.map((x) => ({ ...x, name: now(x.actor, x.name) }))
    };
  };

  /** A hero's night told from their numbers alone, when the records hold no deed and no honour of theirs. */
  L.sagaNumbersVerse = (name, stats, t = idT) => {
    if (!stats) return "";
    const dealt = Number(stats.dealt) || 0;
    const taken = Number(stats.taken) || 0;
    if (dealt && taken) return tCount(t, "LOREKEEPER.Saga.Verse.DealtTaken", taken, { name, dealt, taken });
    if (dealt) return t("LOREKEEPER.Saga.Verse.Dealt", { name, dealt });
    if (taken) return tCount(t, "LOREKEEPER.Saga.Verse.Taken", taken, { name, taken });
    if (stats.mean !== null && stats.mean !== undefined && stats.rolls) return tCount(t, "LOREKEEPER.Saga.Verse.Rolled", stats.rolls, { name, mean: stats.mean, rolls: countWord(stats.rolls) });
    return "";
  };

  /**
   * Each hero's part of the night (the verse for each hero): a strip of their numbers and
   * the skald's telling of what they did, their dice honours folded in. The busiest first, then by damage dealt. A section
   * not told is left out of every hero.
   */
  L.sagaHeroes = ({ kills = [], events = [], market = [], heroStats = {}, awards = [], deeds = [], lines = [], sections = {}, rng, t = idT, coin = "gold", unseen = "", down = [] }) => {
    // 1.36.1 (a night's rehearsal: "Halvard was brought low, and rose" though he ended at 0 hit points): who is down at the end.
    const isDown = (name) => (down ?? []).some((d) => L.normName(d) === L.normName(name));
    const mine = (list, key, name) => list.filter((x) => String(x?.[key] ?? "") === name);
    const names = new Set();
    if (sections.battle) for (const k of kills) if (k.byName) names.add(k.byName);
    // The Lorekeeper's own record (0.83.0): their crits, natural 1s and falls, and their lines in the GM's notes.
    if (sections.battle) for (const d of deeds) if (d?.charName) names.add(d.charName);
    for (const l of lines) if (l?.hero) names.add(l.hero);
    if (sections.harvest) for (const e of events) if (e?.type === "harvest" && e.byName) names.add(e.byName);
    if (sections.lore) for (const e of events) if (e?.type !== "harvest" && e?.byName) names.add(e.byName);
    if (sections.market) for (const m of market) if (m.actorName) names.add(m.actorName);
    if (sections.rolls) {
      for (const name of Object.keys(heroStats ?? {})) names.add(name);
      for (const a of awards ?? []) if (a.name) names.add(a.name);
    }
    // What the page tells of them, not ledger lines: a shop's buying and selling is one sentence, a haggle that came to nothing none.
    const told = (entries) => new Set(entries.filter((m) => m.kind === "sell" || m.kind === "buy").map((m) => m.shopName)).size
      + entries.filter((m) => (m.kind === "steal" && ["success", "caught"].includes(m.outcome)) || m.kind === "refused" || m.kind === "commission").length;
    const busy = (name) => (sections.battle ? mine(kills, "byName", name).length : 0)
      + mine(events, "byName", name).filter((e) => (e.type === "harvest" ? sections.harvest : sections.lore)).length
      + (sections.market ? told(mine(market, "actorName", name)) : 0)
      + (sections.battle ? mine(deeds, "charName", name).length : 0) + mine(lines, "hero", name).length;
    const dealt = (name) => (sections.rolls ? Number(heroStats?.[name]?.dealt) || 0 : 0);
    const ordered = [...names].sort((a, b) => busy(b) - busy(a) || dealt(b) - dealt(a) || a.localeCompare(b));
    return ordered.map((name) => {
      const stats = sections.rolls ? heroStats?.[name] ?? null : null;
      const felled = sections.battle ? mine(kills, "byName", name).length : 0;
      const parts = sections.harvest ? mine(events, "byName", name).filter((e) => e.type === "harvest").flatMap((e) => e.parts ?? []).reduce((n, p) => n + (Number(p.count) || 1), 0) : 0;
      const deals = sections.market ? mine(market, "actorName", name) : [];
      // To the copper, so sums that cancel are nothing rather than "+0".
      const net = Math.round(deals.reduce((n, m) => n + (m.kind === "sell" ? Math.abs(Number(m.gp) || 0) : m.kind === "buy" ? -Math.abs(Number(m.gp) || 0) : 0), 0) * 100) / 100;
      const kinds = (kind) => (sections.battle ? mine(deeds, "charName", name).filter((d) => d.kind === kind) : []);
      const crits = kinds("crit").length, fumbles = kinds("fumble").length, lows = kinds("fell"), gifts = kinds("gift");
      const many = (n, one, more) => (n > 1 ? t(more) : n ? t(one) : "");
      const strip = [
        felled ? t("LOREKEEPER.Saga.Strip.Felled", { count: felled }) : "",
        many(crits, "LOREKEEPER.Saga.Strip.Crit", "LOREKEEPER.Saga.Strip.CritMany"),
        many(fumbles, "LOREKEEPER.Saga.Strip.Fumble", "LOREKEEPER.Saga.Strip.FumbleMany"),
        many(lows.length, "LOREKEEPER.Saga.Strip.Low", "LOREKEEPER.Saga.Strip.LowMany"),
        many(gifts.length, "LOREKEEPER.Saga.Strip.Gift", "LOREKEEPER.Saga.Strip.GiftMany"),
        stats?.dealt ? t("LOREKEEPER.Saga.Strip.Dealt", { count: stats.dealt }) : "",
        stats?.taken ? t("LOREKEEPER.Saga.Strip.Taken", { count: stats.taken }) : "",
        stats?.mean !== null && stats?.mean !== undefined ? t("LOREKEEPER.Saga.Strip.Mean", { mean: stats.mean }) : "",
        parts ? tCount(t, "LOREKEEPER.Saga.Strip.Parts", parts) : "",
        net ? t("LOREKEEPER.Saga.Strip.Gold", { gold: `${net > 0 ? "+" : L.SAGA_MINUS}${L.sagaGold(Math.abs(net))}`, coin }) : ""
      ].filter(Boolean).join(" · ");
      const verse = [
        sections.battle ? L.sagaBattleBody(mine(kills, "byName", name), rng, { unseen }) : "",
        // Their deeds in the skald's words: "Fortune favoured Hagen." "Torvin was brought low, and rose."
        crits ? t(crits > 1 ? "LOREKEEPER.Saga.Deed.CritMany" : "LOREKEEPER.Saga.Deed.Crit", { name }) : "",
        fumbles ? t(fumbles > 1 ? "LOREKEEPER.Saga.Deed.FumbleMany" : "LOREKEEPER.Saga.Deed.Fumble", { name }) : "",
        lows.length ? t(lows.some((d) => d.died) ? "LOREKEEPER.Saga.Deed.Died" : isDown(name) ? (lows.length > 1 ? "LOREKEEPER.Saga.Deed.LowManyDown" : "LOREKEEPER.Saga.Deed.LowDown") : lows.length > 1 ? "LOREKEEPER.Saga.Deed.LowMany" : "LOREKEEPER.Saga.Deed.Low", { name }) : "",
        // Inspiration given (0.137.0): "Brannoc spent Inspiration so Erling Luta could throw again, and the throw held."
        gifts.length ? L.sagaGiftLine(name, gifts, t) : "",
        sections.harvest ? L.sagaHarvest(mine(events, "byName", name), rng) : "",
        sections.market ? L.sagaMarket(deals, rng, { coin }) : "",
        sections.lore ? L.sagaLore(mine(events, "byName", name)) : "",
        // Their own honours, in the skald's words; the deathless are the party's.
        sections.rolls ? L.rollsLines({ empty: false, awards: (awards ?? []).filter((a) => a.name === name).map((a) => (a.key === "anvil" && isDown(name) ? { ...a, down: true } : a)) }, t).join(" ") : "",
        // Then their own lines from the GM's notes, in order, as the GM wrote them.
        ...mine(lines, "hero", name).map((l) => l.text)
      ].filter(Boolean).join(" ");
      // Nothing else to tell: the skald says what the numbers say.
      return { name, strip, verse: verse || L.sagaNumbersVerse(name, stats, t) };
    }).filter((h) => h.strip || h.verse);
  };

  /**
   * A session's page: the places and how long the world turned, a line for the party, then each hero with a strip of
   * their numbers and their own telling. Empty when the sections asked for have nothing to tell.
   * @returns {{empty: boolean, html: string}}
   */
  L.sagaPage = ({ title = "", tables = [], kills = [], events = [], market = [], heroStats = {}, awards = [], deeds = [], meetings = [], lines = [], worldDays = null, sections = {}, t = idT, coin = "gold", unseen = "", board = "", learned = [], dreams = [], fights = [], epic = null, down = [], stash = null, heirlooms = null } = {}) => {
    const rng = L.sagaRng(String(title));
    const heroes = L.sagaHeroes({ kills, events, market, heroStats, awards, deeds, lines, sections, rng, t, coin, unseen, down });
    // The opening (0.83.0): who the heroes met, then the notes' lines that name no hero, in order.
    const opening = L.sagaOpening({ meetings, lines, t });
    // What the party learned (0.191.0): a face a line, the newest things told of them, as the players heard them.
    const learnedHtml = sections.learned && learned.length ? `<h3>${esc(t("LOREKEEPER.Saga.Learned"))}</h3><ul class="lk-saga-learned">${learned.map((x) => `<li><b>${esc(x.name)}</b>: ${esc(x.lines.map((l) => String(l).trim().replace(/[.!?]*$/, ".")).join(" "))}${x.heroes.length ? ` <em>(${esc(L.sagaAnd(x.heroes))})</em>` : ""}</li>`).join("")}</ul>` : "";
    // 1.33.0: what happened on the tables the players rolled (1.34.0: under its own switch).
    const tablesHtml = sections.tables && tables.length ? `<h3>${esc(t("LOREKEEPER.Saga.Tables"))}</h3><ul class="lk-saga-tables">${tables.map((x) => `<li>${esc(L.tableTaleLine(x, t))}</li>`).join("")}</ul>` : "";
    // The night's dreams (the Raiders Suite's): one short paragraph after the deeds, its opening seeded by the session.
    const dreamt = sections.dreams ? L.sagaDreams(dreams, title) : "";
    const dreamsHtml = dreamt ? `<p class="lk-saga-dreams"><em>${esc(dreamt)}</em></p>` : "";
    // The night's fights (Marshal's): one paragraph after the party's line, a sentence or two a fight, its words seeded by the session.
    const fought = sections.fights ? L.sagaFights(fights, title) : "";
    const fightsHtml = fought ? `<p class="lk-saga-fights">${esc(fought)}</p>` : "";
    const epicHtml = sections.epic ? L.sagaEpicHtml(epic, { t }) : "";
    // 1.42.0: the party's stash (Party Stash's log): what went in, who took what, what was sold, after the fights.
    const stashed = sections.stash ? L.sagaStash(stash) : "";
    const stashHtml = stashed ? `<p class="lk-saga-stash">${esc(stashed)}</p>` : "";
    // 1.63.0: what the heirlooms gained (Ancestral Weapons' api.sagaSpan), after the stash.
    const heirloomsTold = sections.heirlooms ? L.sagaHeirlooms(heirlooms) : "";
    const heirloomsHtml = heirloomsTold ? `<p class="lk-saga-heirlooms">${esc(heirloomsTold)}</p>` : "";
    if (!heroes.length && !opening && !board && !learnedHtml && !tablesHtml && !dreamsHtml && !fightsHtml && !epicHtml && !stashHtml && !heirloomsHtml) return { empty: true, html: "" };
    const party = [L.sagaPartyLine({ kills, events, market, deeds, sections, t, coin, unseen }),
      // Those who defied death are told of the party, not of one hero.
      sections.rolls ? L.rollsLines({ empty: false, awards: (awards ?? []).filter((a) => a.key === "death") }, t).join(" ") : ""
    ].filter(Boolean).join(" ");
    const places = L.sagaPlaces({ kills: sections.battle ? kills : [], events: sections.harvest ? events : [], market: sections.market ? market : [], meetings });
    const where = [places, L.sagaDays(worldDays, t)].filter(Boolean).join(" · ");
    return {
      empty: false,
      // The party's night at the Pinboard (0.107.0): its own paragraph, after the party's.
      html: `${where ? `<p class="lk-saga-places"><em>${esc(where)}</em></p>` : ""}${opening ? `<p class="lk-saga-opening">${esc(opening)}</p>` : ""}${party ? `<p>${esc(party)}</p>` : ""}${fightsHtml}${stashHtml}${heirloomsHtml}${board ? `<p class="lk-saga-board">${esc(board)}</p>` : ""}`
        + heroes.map((h) => `<h3>${esc(h.name)}</h3>${h.strip ? `<p class="lk-saga-strip">${esc(h.strip)}</p>` : ""}${h.verse ? `<p>${esc(h.verse)}</p>` : ""}`).join("") + dreamsHtml + epicHtml + learnedHtml + tablesHtml
    };
  };

  /** The Saga's journal: the Lorekeeper's own, or the one the Grand Bazaar kept before 0.82.0 (both on parchment). */
  L.isSagaJournal = (journal) => !!(journal?.flags?.[L.ID]?.saga || journal?.flags?.["grand-bazaar"]?.saga);

  // ---- what each page tells, and where it comes from ----
  /** The sections, each with its setting and its label; harvest, market and lore come only from the Grand Bazaar. */
  L.SAGA_SECTIONS = Object.freeze([
    { key: "battle", setting: "sagaBattle", label: "LOREKEEPER.Saga.Section.battle", bazaar: false },
    { key: "harvest", setting: "sagaHarvest", label: "LOREKEEPER.Saga.Section.harvest", bazaar: true },
    { key: "market", setting: "sagaMarket", label: "LOREKEEPER.Saga.Section.market", bazaar: true },
    { key: "lore", setting: "sagaLore", label: "LOREKEEPER.Saga.Section.lore", bazaar: true },
    { key: "rolls", setting: "sagaRolls", label: "LOREKEEPER.Saga.Section.rolls", bazaar: false },
    // 0.191.0 : what the party learned of the people they met, from the table's log.
    { key: "learned", setting: "sagaLearned", label: "LOREKEEPER.Saga.Section.learned", bazaar: false },
    // 1.34.0: what happened on the tables the players roll, its own switch (1.33.0 told it under What we learned's).
    { key: "tables", setting: "sagaTables", label: "LOREKEEPER.Saga.Section.tables", bazaar: false },
    // The night's dreams, only from the Raiders Suite's hand-over (its api.mark, sagaApi 1).
    { key: "dreams", setting: "sagaDreams", label: "LOREKEEPER.Saga.Section.dreams", bazaar: false, mark: true },
    // The night's fights, only from Marshal's records (its api.fights).
    { key: "fights", setting: "sagaFights", label: "LOREKEEPER.Saga.Section.fights", bazaar: false, marshal: true },
    // 1.16.0 (usability E4): the Raiders Suite's Sagas journal recap (its api.epic, sagaApi 1), so its recap feeds this saga.
    { key: "epic", setting: "sagaEpic", label: "LOREKEEPER.Saga.Section.epic", bazaar: false, epic: true },
    // 1.42.0: the party's stash, only from Party Stash's log (its api.moves).
    { key: "stash", setting: "sagaStash", label: "LOREKEEPER.Saga.Section.stash", bazaar: false, stash: true },
    // 1.63.0: what the heirlooms gained, only from Ancestral Weapons (its api.sagaSpan).
    { key: "heirlooms", setting: "sagaHeirlooms", label: "LOREKEEPER.Saga.Section.heirlooms", bazaar: false, heirlooms: true }
  ].map((s) => Object.freeze(s)));
  /** The sections a world can tell: without the Grand Bazaar, battle and the dice; dreams only with the Raiders Suite's, each fight only with Marshal's. */
  L.sagaSectionsShown = ({ bazaar = false, mark = false, marshal = false, epic = false, stash = false, heirlooms = false } = {}) => L.SAGA_SECTIONS.filter((s) => (bazaar || !s.bazaar) && (mark || !s.mark) && (marshal || !s.marshal) && (epic || !s.epic) && (stash || !s.stash) && (heirlooms || !s.heirlooms));
  /** The sections asked for, with the Bazaar's (and the dreams, and the fights) left out when it is not there. */
  L.sagaSectionsAsked = (asked = {}, { bazaar = false, mark = false, marshal = false, epic = false, stash = false, heirlooms = false } = {}) => Object.fromEntries(L.SAGA_SECTIONS.map((s) => [s.key, !!asked[s.key] && (bazaar || !s.bazaar) && (mark || !s.mark) && (marshal || !s.marshal) && (epic || !s.epic) && (stash || !s.stash) && (heirlooms || !s.heirlooms)]));
  /**
   * 1.16.0 (E4): the Suite's recap as the saga tells it: its title as a heading, its paragraphs as written (plain text, escaped).
   * "" with nothing to tell. `recap` { title, paragraphs }.
   */
  L.sagaEpicHtml = (recap, { t = idT } = {}) => {
    const paras = (Array.isArray(recap?.paragraphs) ? recap.paragraphs : []).map((p) => String(p ?? "").trim()).filter(Boolean).slice(0, 12);
    if (!paras.length) return "";
    return `<h3>${esc(String(recap?.title ?? "").trim() || t("LOREKEEPER.Saga.EpicHead"))}</h3>${paras.map((p) => `<p class="lk-saga-epic">${esc(p)}</p>`).join("")}`;
  };

  const ms = (at) => (typeof at === "number" ? at : Date.parse(at ?? "")) || 0;
  const within = (at, since, until) => ms(at) > since && ms(at) <= until;
  /** A moment's day as the Deeds keep it: the local date, "2026-06-23". */
  const dayOf = (at) => { const d = new Date(ms(at)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  /** The start of a session's day (local midnight of the date its notes give it). */
  L.sagaDayStart = (at) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(at ?? ""));
    if (!m) { const d = new Date(ms(at)); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  };
  /**
   * Each session of the GM's notes with its span (0.83.0): from the start of its day to the start of the next session's day,
   * the last until now. Oldest first.
   */
  L.sagaSessionSpans = (record, now = Date.now()) => {
    const list = [...(record?.sessions ?? [])].filter((x) => x?.key).map((x) => ({ key: x.key, label: x.label ?? "", at: x.at, since: L.sagaDayStart(x.at) })).sort((a, b) => a.since - b.since);
    // A session is its night: its day and the next (a game that runs past midnight), cut short by the next session (0.83.0
    // review: the last one ran until now and drew in every meeting since).
    const NIGHT = 2 * 86400000;
    return list.map((x) => ({ ...x, until: Math.min(list.find((y) => y.since > x.since)?.since ?? Infinity, x.since + NIGHT, Math.max(now, x.since)) }));
  };
  /** The sessions whose day starts inside a span (since, until]: those an End the session page tells. */
  L.sagaSessionKeysIn = (record, since, until) => L.sagaSessionSpans(record, until).filter((x) => x.since > since && x.since <= until).map((x) => x.key);

  /**
   * The Deeds of a span, merged as the Deeds tally merges them (play, then the fuller of notes and heard beyond it, per
   * character, kind and day): the kills as the kill tally keeps them, what fell by the name the players know (else told
   * unseen), and the crits, natural 1s and falls. A deed counts when it fell in the span or belongs to one of its sessions.
   */
  L.sagaDeeds = (record, { since = 0, until = Infinity, sessionKeys = [], characters = [] } = {}) => {
    if (typeof L.deedsModel !== "function") return { kills: [], others: [] };
    const FOE = "\u0000foe";
    const keys = new Set(sessionKeys ?? []);
    const items = L.deedsModel(record, { isGM: false, viewerId: null, characters, foe: FOE }).items
      .filter((x) => within(x.at, since, until) || (x.session && keys.has(x.session)) || keys.has((record?.sessions ?? []).find((s) => s.label && s.label === x.session)?.key))
      .sort((a, b) => ms(a.at) - ms(b.at));
    // A face the players know fell by its name, a named one told bare in a sentence of its own ("Even Izek fell, at Erling's hand").
    const faces = new Set(Object.values(record?.subjects ?? {}).filter((e) => !e?.extra).map((e) => e?.name).filter(Boolean));
    const kills = items.filter((x) => x.kind === "kill").map((x) => ({ by: x.char, byName: x.charName, creature: x.victim && x.victim !== FOE ? x.victim : "", unseen: !x.victim || x.victim === FOE,
      scene: "", kind: "", cause: "", great: x.victim && x.victim !== FOE && faces.has(x.victim) ? "named" : false, at: ms(x.at), day: x.day, deed: true }));
    const others = items.filter((x) => x.kind !== "kill").map((x) => ({ kind: x.kind, char: x.char, charName: x.charName, died: !!x.died, at: ms(x.at), day: x.day, victim: x.victim ?? null, what: x.what ?? "", won: !!x.won }));
    return { kills, others };
  };
  /** A hero's gifts of Inspiration in the skald's words: one names who it was for and how it went; more are told as many. */
  L.sagaGiftLine = (name, gifts = [], t = idT) => {
    if (!gifts.length) return "";
    if (gifts.length > 1) return t("LOREKEEPER.Saga.Deed.GiftMany", { name });
    const g = gifts[0];
    const target = g.victim || t("LOREKEEPER.Saga.Deed.GiftSomeone");
    return t(g.won ? "LOREKEEPER.Saga.Deed.GiftWon" : "LOREKEEPER.Saga.Deed.Gift", { name, target });
  };
  /** The kills of a span from the Deeds alone. */
  L.sagaKillsFromDeeds = (record, opts = {}) => L.sagaDeeds(record, opts).kills;

  /**
   * Told once (0.83.0): a kill on the Grand Bazaar's tally and a kill deed (any source) by the same character on the same day of
   * the same victim, or a kill deed with no victim the players may name, are one kill; the tally's is kept (it knows the
   * creature's kind, the blow's element and the place). Each tally kill stands for one deed at most.
   */
  L.sagaTellOnce = (tally = [], deedKills = []) => {
    const used = new Set();
    const same = (k, d) => k.by === `Actor.${d.by}` || String(k.by ?? "").endsWith(`.${d.by}`) || (!!d.byName && k.byName === d.byName);
    const named = (x) => L.normName(L.sagaBaseName(x));
    const kept = deedKills.filter((d) => {
      const i = tally.findIndex((k, n) => !used.has(n) && same(k, d) && dayOf(k.at) === (d.day ?? dayOf(d.at)) && (d.unseen || !d.creature || named(k.creature) === named(d.creature)));
      if (i < 0) return true;
      used.add(i);
      return false;
    });
    return [...tally, ...kept].sort((a, b) => ms(a.at) - ms(b.at));
  };

  /**
   * A line of the GM's notes as the page tells it (0.83.0): the GM's own sentence, only cleaned. A leading "Name (Some
   * Title)" header and its dash go ("Hagen (The Freed Thrall's Crew), dash, Ruled that..." reads "Hagen ruled that..."); a dash
   * between words becomes ": " (a pair around an aside, ", "); "NAT 20" and "NAT 1" read as a natural twenty and a natural 1.
   * No em dash is left.
   */
  L.sagaCleanLine = (text, { names = [] } = {}) => {
    let s = String(text ?? "").replace(/\s+/g, " ").trim();
    // The notes' shorthand read out (review): "Hagen + Erling → the Far Mead Hall" is "Hagen and Erling went to the Far Mead Hall".
    s = s.replace(/\s+\+\s+/g, " and ").replace(/\s*(?:\u2192|->)\s*/g, " went to ");
    const head = /^([^()\u2014\u2013]{1,60}?)\s*\([^)]*\)\s*[\u2014\u2013]\s*(\S.*)$/u.exec(s);
    if (head) {
      const who = head[1].trim();
      const rest = head[2];
      const hero = (names ?? []).some((n) => n === who || String(n).split(/\s+/)[0] === who);
      s = hero && /^\p{Lu}\p{Ll}+ed\b/u.test(rest) ? `${who} ${rest.charAt(0).toLowerCase()}${rest.slice(1)}` : rest;
    }
    s = s.replace(/\b(?:a|an)\s+nat\s*20\b/gi, "a natural twenty").replace(/\bnat\s*20s\b/gi, "natural twenties").replace(/\bnat\s*20\b/gi, "a natural twenty")
      .replace(/\b(?:a|an)\s+nat\s*1\b/gi, "a natural 1").replace(/\bnat\s*1s\b/gi, "natural 1s").replace(/\bnat\s*1\b/gi, "a natural 1");
    const DASH = /(?<=[\p{L}\p{P}])\s*[\u2014\u2013]\s*(?=[\p{L}\p{P}])/gu;
    const dashes = (s.match(DASH) ?? []).length;
    s = s.replace(DASH, dashes > 1 ? ", " : ": ").replace(/\s*\u2014\s*/g, ", ");
    return s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}` : "";
  };
  const nameRe = (n) => new RegExp(`(?:^|[^\\p{L}])${String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "u");
  /** The hero a line names first, by where their name (or its first word) stands in it; "" when it names none of the party. */
  const firstHero = (text, chars, byId) => {
    let best = null;
    for (const id of chars ?? []) {
      const name = byId.get(id);
      if (!name) continue;
      const forms = [name, ...(name.split(/\s+/)[0].length >= 3 ? [name.split(/\s+/)[0]] : [])];
      const at = Math.min(...forms.map((f) => { const m = nameRe(f).exec(text); return m ? m.index : Infinity; }));
      if (!best || at < best.at) best = { name, at };
    }
    return best?.name ?? "";
  };
  /**
   * The lines of the GM's notes for a span's sessions, in order (0.83.0): each cleaned, masked (L.maskLabel), told only when
   * the players know every face it names, none masked (L.notesLineShown: players read the saga). A line naming heroes goes
   * under the first it names; one naming none opens the page (hero "").
   */
  L.sagaNoteLines = (record, { sessionKeys = [], characters = [] } = {}) => {
    const byId = new Map((characters ?? []).map((c) => [c.id, c.name]));
    const names = (characters ?? []).map((c) => c.name);
    const keys = new Set(sessionKeys ?? []);
    const sessions = (record?.sessions ?? []).filter((x) => keys.has(x.key)).sort((a, b) => ms(a.at) - ms(b.at));
    const shown = (faces) => (typeof L.notesLineShown === "function" ? L.notesLineShown(record, faces ?? []) : !(faces ?? []).length);
    return sessions.flatMap((x) => (x.events ?? []).filter((ev) => ev?.text && shown(ev.faces)).map((ev) => {
      const hero = firstHero(String(ev.text), ev.chars, byId);
      const clean = L.sagaCleanLine(ev.text, { names });
      return { hero, text: L.maskLabel ? L.maskLabel(record, clean) : clean, session: x.key };
    })).filter((l) => l.text);
  };
  /**
   * Who the heroes met in a span (0.83.0): meetings in play within it (with their place) and meetings the notes gave its
   * sessions; each face once, by the name the players know (a masked face by its alias), never one players may not see.
   */
  L.sagaMeetings = (record, { since = 0, until = Infinity, sessionKeys = [] } = {}) => {
    const keys = new Set(sessionKeys ?? []);
    const out = [];
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      if (!e || e.extra || !(L.isPlayerVisible ? L.isPlayerVisible(e) : (e.met?.count ?? 0) > 0)) continue;
      // The story so far is no night's meeting (0.83.0 review): only those met at the table, by time.
      const play = (e.met?.meetings ?? []).filter((m) => !m?.notes && m?.how !== "notes" && m?.how !== "story" && within(m?.at, since, until)).sort((a, b) => ms(a.at) - ms(b.at));
      const fromNotes = (L.notesMetOf ? L.notesMetOf(e) : []).some((k) => keys.has(k));
      // The place without the GM's map code (0.127.0, review: "R2+R3 Siege at Rockpike" went on the players' page).
      if (play.length || fromNotes) out.push({ key, name: e.name, place: L.placeName?.(play[0]?.scene ?? "") ?? play[0]?.scene ?? "", at: play.length ? ms(play[0].at) : Infinity });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  };
  /** The page's opening: "At Drifthall the heroes met Hel and Nar." then the lines that name no hero. */
  L.sagaOpening = ({ meetings = [], lines = [], t = idT } = {}) => {
    const names = (meetings ?? []).map((m) => m.name).filter(Boolean);
    const place = [...(meetings ?? [])].sort((a, b) => a.at - b.at).find((m) => m.place)?.place ?? "";
    const met = names.length ? t(place ? "LOREKEEPER.Saga.Opening.At" : "LOREKEEPER.Saga.Opening.Met", { place, names: L.sagaAnd(names) }) : "";
    return [met, ...(lines ?? []).filter((l) => !l.hero).map((l) => l.text)].filter(Boolean).join(" ");
  };

  // ---- the night's dreams (from the Raiders Suite: game.modules.get("rotss-suite").api.mark.sagaRecords) ----
  /**
   * How the dreams' paragraph opens, one picked by the session. The hand that sends them is never named: before her name is
   * revealed the players know her by no name at all, so no word here may give one.
   */
  L.SAGA_DREAM_OPENINGS = Object.freeze([
    "That night the hand pressed close.",
    "When the fires burned low, the hand came.",
    "In the dark, the hand reached for them.",
    "Sleep came, and the hand came with it.",
    "The night was not empty."
  ]);
  /**
   * The dreams of a span as the suite hands them over, kept to what the page may tell: who dreamt (`hero`, `uuid`), when
   * (`t`) and the dream's title, oldest first. Its tone and tier are left behind, and a record with no hero or title is no dream.
   */
  L.sagaDreamRecords = (records, { since = -Infinity, until = Infinity } = {}) => (Array.isArray(records) ? records : [])
    .filter((r) => r && typeof r === "object" && String(r.hero ?? "").trim() && String(r.title ?? "").trim())
    .map((r) => ({ t: Number(r.t) || 0, hero: String(r.hero).replace(/\s+/g, " ").trim(), uuid: String(r.uuid ?? ""), title: String(r.title).replace(/\s+/g, " ").trim() }))
    .filter((r) => r.t > since && r.t <= until)
    .sort((a, b) => a.t - b.t);
  /**
   * The night's dreams as one short paragraph (pure, no Foundry): an opening picked by `seed` (the session), then who dreamt
   * and of what, each hero once in the order they first dreamt, their dreams in order (Astrid dreamt “The Drowned Hall”;
   * Erling, “A Crown of Salt”.). Titles as written, in quotes. Never a tone or a tier. `short` leaves the opening out. "" with no dreams.
   */
  L.sagaDreams = (records, seed = "", { short = false } = {}) => {
    const list = L.sagaDreamRecords(records);
    if (!list.length) return "";
    const clauses = [...group(list, (r) => r.hero)].map(([hero, theirs], i) => {
      // The same dream twice is told once.
      // Titles in quotes: most are phrases ("In the Byre"), and "dreamt of In the Byre" does not read.
      const titles = [...new Set(theirs.map((r) => `“${r.title}”`))];
      const what = titles.length === 1 ? titles[0] : `${titles.slice(0, -1).join(", ")}, and later ${titles.at(-1)}`;
      return i === 0 ? `${hero} dreamt ${what}` : `${hero}, ${what}`;
    });
    const told = clauses.length < 3 ? clauses.join("; ") : `${clauses.slice(0, -1).join("; ")}; and ${clauses.at(-1)}`;
    // A title that ends a sentence of its own ("Who Calls?") keeps its mark, and gets no second one.
    const said = /[.!?]["'’”)]*$/.test(told) ? told : `${told}.`;
    if (short) return said;
    return `${L.sagaRng(`${seed}|dreams`).pick(L.SAGA_DREAM_OPENINGS)} ${said}`;
  };

  // ---- the night's fights (from Marshal: game.modules.get("the-marshal").api.fights()) ----
  const tidy = (x) => String(x ?? "").replace(/\s+/g, " ").trim();
  /**
   * The fights of a span as Marshal hands them over, kept to what the saga may use: when each ended (`at`), where, how many
   * rounds, who was down at its end, what fell and the hardest blow, oldest first. Its `misfires` are the GM's and are left
   * behind. A record with no time or no round is no fight.
   */
  /** 1.42.1: the least a blow takes to be told as the night's hardest. */
  L.SAGA_BLOW_MIN = 5;
  L.sagaFightRecords = (records, { since = -Infinity, until = Infinity } = {}) => (Array.isArray(records) ? records : [])
    .filter((r) => r && typeof r === "object" && Number(r.at) > 0 && Number(r.rounds) >= 1)
    .map((r) => ({
      at: Number(r.at), scene: tidy(r.scene), rounds: Math.round(Number(r.rounds)),
      heroesFell: [...new Set((Array.isArray(r.heroesFell) ? r.heroesFell : []).map(tidy).filter(Boolean))],
      creaturesFell: (Array.isArray(r.creaturesFell) ? r.creaturesFell : []).map((c) => ({ name: tidy(c?.name), count: Math.max(1, Math.round(Number(c?.count) || 1)) })).filter((c) => c.name),
      // 1.36.1 (a night's rehearsal: "the hardest blow 30" went into a boss's damage pool, not its hit points): the hit points it
      // took when the record says (`hp`), a blow that took none not told; the rolled total only from a record that does not say.
      biggest: (() => {
        const b = r.biggest && typeof r.biggest === "object" ? r.biggest : null;
        const hp = b && b.hp !== undefined && b.hp !== null && Number.isFinite(Number(b.hp)) ? Number(b.hp) : null;
        const total = hp !== null ? hp : Number(b?.total);
        // 1.42.1: a blow under L.SAGA_BLOW_MIN hit points is no "hardest blow" (an arrow that finished a wolf on 1 hit point).
        return b && total >= L.SAGA_BLOW_MIN ? { total: Math.round(total), actor: tidy(b.actor), item: tidy(b.item) } : null;
      })(),
      // Signature moves (Marshal 0.6.0, from the Raiders Suite's Downtime): who, what, how often, on whom. The weapon is left behind.
      moves: (Array.isArray(r.moves) ? r.moves : []).filter((m) => m && typeof m === "object")
        .map((m) => ({ actor: tidy(m.actor), name: tidy(m.name), count: Math.max(1, Math.round(Number(m.count) || 1)), targets: [...new Set((Array.isArray(m.targets) ? m.targets : []).map(tidy).filter(Boolean))] }))
        .filter((m) => m.actor && m.name)
    }))
    .filter((r) => r.at > since && r.at <= until)
    .sort((a, b) => a.at - b.at);
  /**
   * Those fights as the players may hear them (pure: the record decides). Marshal keeps a creature's true name, so each one
   * is told by the Deeds' own rule (L.foeNamer): a face the players know by the name they know, a kind of creature ("Wolf 3"
   * is a Wolf) by its kind, and a face kept from them, masked or holding a word of such a name, by no name at all (counted in
   * `unnamed`). The hardest blow is named for a hero of the party (`heroes`, their names) with what they struck with; a foe's
   * only when it is a face the players know or something they saw fall in that fight, and never its weapon. The place is the
   * scene without the GM's map code. A fight where nothing fell, no hero was down and no blow was kept is not told.
   */
  L.sagaFightsShown = (record, fights, { heroes = [] } = {}) => {
    const FOE = "\u0000foe";
    const namer = typeof L.foeNamer === "function" ? L.foeNamer(record, { isGM: false, viewerId: null, foe: FOE }) : () => FOE;
    const same = (a, b) => L.normName(a) === L.normName(b);
    const party = (heroes ?? []).map(tidy).filter(Boolean);
    const faceOf = (raw, own) => (typeof L.faceByNames === "function" ? L.faceByNames(record, [raw, own]) : null);
    /** A creature by the name the players may hear, and whether it is someone's own name ("Grimtooth") or a kind ("Wolf"); else null. */
    const shown = (raw) => {
      const own = L.sagaBaseName(raw);
      if (!own) return null;
      const key = faceOf(raw, own);
      const name = namer(key ? { key, name: null } : { key: null, name: own });
      if (!name || name === FOE) return null;
      return { name, face: !!key, named: key ? !(L.plainFace?.(record, key) ?? false) : !(L.genericName?.(name) ?? true) };
    };
    return (Array.isArray(fights) ? fights : []).map((f) => {
      const fell = [];
      let unnamed = 0;
      for (const c of f.creaturesFell ?? []) {
        const s = shown(c.name);
        if (!s) { unnamed += c.count; continue; }
        const had = fell.find((g) => same(g.name, s.name));
        if (had) had.count += c.count; else fell.push({ name: s.name, named: s.named, count: c.count });
      }
      let blow = null;
      if (f.biggest) {
        const hero = party.find((n) => same(n, f.biggest.actor));
        if (hero) blow = { total: f.biggest.total, by: hero, hero: true, named: true, item: f.biggest.item };
        else {
          // The blow keeps its actor's own name, which no token need have shown: a face the players know, or one they saw fall here.
          const s = shown(f.biggest.actor);
          const known = s?.face ? s : s ? fell.find((g) => same(g.name, s.name)) ?? null : null;
          blow = { total: f.biggest.total, by: known?.name ?? "", hero: false, named: !!known?.named, item: "" };
        }
      }
      // A signature move is told only for a hero of the party; whom it struck by the same rule as what fell (a hero by name).
      const moves = [];
      for (const m of f.moves ?? []) {
        const by = party.find((n) => same(n, m.actor));
        if (!by) continue;
        const on = [];
        let foes = 0;
        for (const raw of m.targets ?? []) {
          const hero = party.find((n) => same(n, raw));
          const s = hero ? { name: hero, named: true } : shown(raw);
          if (!s) { foes += 1; continue; }
          const had = on.find((g) => same(g.name, s.name));
          if (had) had.count += 1; else on.push({ name: s.name, named: s.named, count: 1 });
        }
        const name = L.maskLabel ? L.maskLabel(record, m.name) : m.name;
        moves.push({ by, name, count: m.count, on, foes });
      }
      const place = L.placeName?.(f.scene) ?? f.scene ?? "";
      return { at: f.at, place: L.maskLabel ? L.maskLabel(record, place) : place, rounds: f.rounds, heroes: [...(f.heroesFell ?? [])], fell, unnamed, blow, moves };
    }).filter((f) => f.fell.length || f.unnamed || f.heroes.length || f.blow || f.moves.length);
  };
  /** How a fight after the first is begun, with a place and without; they take turns, the first picked by the session. */
  L.SAGA_FIGHT_NEXT = Object.freeze([
    Object.freeze({ at: "At {place} it took {rounds}", bare: "The next took {rounds}" }),
    Object.freeze({ at: "Then {rounds} at {place}", bare: "Then {rounds} more" }),
    Object.freeze({ at: "The fight at {place} ran {rounds}", bare: "Another ran {rounds}" })
  ]);
  /**
   * A fight's signature moves as one sentence (pure), from L.sagaFightsShown: "Hagen used Shield-Biter's Rush twice on the
   * Draugr, and Astrid used Wolf Step." At most two are told, then "and more". Whom a move struck is told as what fell is: a kind with "the", a foe kept
   * from the players as "a foe". "" with none.
   */
  L.sagaMovesLine = (moves) => {
    const list = (Array.isArray(moves) ? moves : []).filter((m) => m?.by && m?.name);
    if (!list.length) return "";
    const told = list.slice(0, 2).map((m) => {
      const on = (m.on ?? []).map((g) => (g.count > 1 ? `${countWord(g.count)} ${L.sagaPlural(g.name)}` : creatureIn(g.name, g.named)));
      const foes = Number(m.foes) || 0;
      if (foes) on.push(foes === 1 ? "a foe" : `${countWord(foes)} foes`);
      const times = Number(m.count) === 2 ? " twice" : Number(m.count) > 2 ? ` ${countWord(m.count)} times` : "";
      return `${m.by} used ${m.name}${times}${on.length ? ` on ${L.sagaAnd(on)}` : ""}`;
    });
    if (list.length > 2) told.push("more");
    // Clauses that hold their own "and" are kept apart with a comma before the last.
    return L.sagaSentence(told.length > 1 ? `${told.slice(0, -1).join(", ")}, and ${told.at(-1)}` : told[0]);
  };
  // ---- the party's stash (1.42.0, from Party Stash: game.modules.get("party-stash").api.moves(since)) ----
  const COIN_CP = { pp: 1000, gp: 100, ep: 50, sp: 10, cp: 1 };
  /** "57 gp 8 sp" as copper; 0 when it names no coin. Pure. */
  L.sagaCoinCp = (text) => {
    let cp = 0;
    for (const [, n, d] of String(text ?? "").matchAll(/(\d+)\s*(pp|gp|ep|sp|cp)\b/gi)) cp += Number(n) * COIN_CP[d.toLowerCase()];
    return cp;
  };
  /** Copper told in gold and silver ("57 gp 8 sp"), the copper only when it is all there is. Pure. */
  L.sagaCoinText = (cp) => {
    const c = Math.max(0, Math.round(Number(cp) || 0));
    const gp = Math.floor(c / 100), sp = Math.floor((c % 100) / 10), rest = c % 10;
    const parts = [gp ? `${gp} gp` : "", sp ? `${sp} sp` : "", !gp && !sp && rest ? `${rest} cp` : ""].filter(Boolean);
    return parts.join(" ");
  };
  /**
   * Party Stash's log lines of a span, kept to what the saga may tell (pure): what went in, what each hero took, what was
   * sold and bought. A thing the players have not identified goes by the name they see (`unid`), never its true name.
   * Lines: { at, verb: put|shared|took|sold|bought|coin-in|coin-out|bounty, who, what, qty, unid, hero }.
   */
  L.sagaStashRecords = (lines, { since = -Infinity, until = Infinity } = {}) => {
    const out = { inItems: new Map(), inCp: 0, took: new Map(), sold: new Map(), bought: new Map() };
    const add = (map, key, name, qty) => { const m = map.get(key) ?? new Map(); m.set(name, (m.get(name) ?? 0) + qty); map.set(key, m); };
    for (const e of Array.isArray(lines) ? lines : []) {
      const at = Number(e?.at) || 0;
      if (!(at > since && at <= until)) continue;
      const name = tidy(e.unid || e.what);
      const qty = Math.max(1, Math.round(Number(e.qty) || 1));
      const who = tidy(e.who);
      const coin = L.sagaCoinCp(e.what);
      switch (e.verb) {
        case "put": case "shared": if (coin && !String(e.what).replace(/(\d+)\s*(pp|gp|ep|sp|cp)\b/gi, "").replace(/[\s,]/g, "")) out.inCp += coin; else if (name) out.inItems.set(name, (out.inItems.get(name) ?? 0) + qty); break;
        case "coin-in": case "bounty": out.inCp += coin; break;
        case "took": if (who && name) add(out.took, who, name, qty); break;
        case "coin-out": if (who && coin) add(out.took, who, "\u0000coin", coin); break;
        case "sold": if (name) add(out.sold, who, name, qty); break;
        case "bought": if (name) add(out.bought, who, name, qty); break;
        default: break;
      }
    }
    return out;
  };
  /** Things as words: "a Bloodstone, two Healing Potions and 57 gp"; at most `max`, then "more". Pure. */
  const stashThings = (things, cp = 0, max = 4) => {
    const list = [...(things ?? new Map())].filter(([k]) => k !== "\u0000coin").map(([name, n]) => (n > 1 ? `${countWord(n)} ${L.sagaPlural(name)}` : L.sagaOne(name)));
    const shown = list.length > max ? [...list.slice(0, max), "more"] : list;
    const coin = cp + (things?.get?.("\u0000coin") ?? 0);
    if (coin > 0) shown.push(L.sagaCoinText(coin));
    return L.sagaAnd(shown);
  };
  /**
   * The party's stash in a span as a short paragraph (pure): what went in, who took what, what was sold and bought there.
   * "" when nothing moved. `records` from L.sagaStashRecords.
   */
  L.sagaStash = (records) => {
    const r = records ?? {};
    const out = [];
    const inText = stashThings(r.inItems, r.inCp);
    if (inText) out.push(L.sagaSentence(`into the party's stash went ${inText}`));
    const took = [...(r.took ?? new Map())].slice(0, 4).map(([who, things]) => `${who} took ${stashThings(things)}`);
    if (took.length) out.push(L.sagaSentence(took.length > 1 ? `${took.slice(0, -1).join(", ")} and ${took.at(-1)}` : took[0]));
    const trade = [
      ...[...(r.sold ?? new Map())].map(([who, things]) => `sold ${stashThings(things)}${who ? ` to ${who}` : ""}`),
      ...[...(r.bought ?? new Map())].map(([who, things]) => `bought ${stashThings(things)}${who ? ` from ${who}` : ""}`)
    ].slice(0, 3);
    if (trade.length) out.push(L.sagaSentence(`from the stash they ${L.sagaAnd(trade)}`));
    return out.join(" ");
  };

  // ---- the heirlooms (1.63.0, from Ancestral Weapons: game.modules.get("ancestral-weapons").api.sagaSpan(since, until)) ----
  /**
   * Ancestral Weapons' span kept to what the saga may tell (pure): at most six heirlooms, each with a name and a
   * bearer, whole points, at most three deeds and four upgrades, plain text only. Records: { name, bearer, points,
   * deeds, fitted, rarity, newBearer }.
   */
  L.sagaHeirloomRecords = (list) => (Array.isArray(list) ? list : [])
    .map((h) => ({
      name: tidy(h?.name), bearer: tidy(h?.bearer), points: Math.round(Number(h?.points) || 0),
      deeds: (Array.isArray(h?.deeds) ? h.deeds : []).map((d) => tidy(d).replace(/[.!]+$/, "")).filter(Boolean).slice(0, 3),
      fitted: (Array.isArray(h?.fitted) ? h.fitted : []).map(tidy).filter(Boolean).slice(0, 4),
      rarity: tidy(h?.rarity) || null, newBearer: !!h?.newBearer
    }))
    .filter((h) => h.name && (h.points || h.fitted.length || h.rarity || h.newBearer))
    .slice(0, 6);
  /**
   * What the heirlooms gained in a span, a sentence an heirloom (pure): "Erling's Frostbite Axe gained three spirit
   * points (felled the Troll; brought Hagen back up), took Keen and became rare." A new bearer opens it: "Frostbite
   * Axe passed to Astrid and gained ...". "" with nothing to tell. `records` from L.sagaHeirloomRecords.
   */
  L.sagaHeirlooms = (records) => (Array.isArray(records) ? records : []).map((h) => {
    const parts = [];
    const pts = (n) => `${countWord(n)} spirit point${n === 1 ? "" : "s"}`;
    if (h.points > 0) parts.push(`gained ${pts(h.points)}${h.deeds?.length ? ` (${h.deeds.join("; ")})` : ""}`);
    else if (h.points < 0) parts.push(`gave back ${pts(-h.points)}`);
    if (h.fitted?.length) parts.push(`took ${L.sagaAnd(h.fitted)}`);
    if (h.rarity) parts.push(`became ${String(h.rarity).toLowerCase()}`);
    const who = h.bearer ? `${h.bearer}'s ${h.name}` : h.name;
    if (h.newBearer && h.bearer) return L.sagaSentence(`${h.name} passed to ${h.bearer}${parts.length ? ` and ${L.sagaAnd(parts)}` : ""}`);
    return parts.length ? L.sagaSentence(`${who} ${L.sagaAnd(parts)}`) : "";
  }).filter(Boolean).join(" ");

  /**
   * The night's fights as one paragraph (pure, no Foundry), from L.sagaFightsShown: a sentence or two a fight, oldest first.
   * How long it ran and what fell ("At the Fjord the fight ran four rounds: three Wolves and the Wolf Chief fell."), then
   * who was down at its end and the hardest blow ("Astrid was down at the end, and the hardest blow was Hagen's, 34 with
   * Greataxe."), then its signature moves (L.sagaMovesLine). Two fights or more open with how many. `short` (the Last time card's) leaves the blows out. "" with no fights.
   */
  L.sagaFights = (fights, seed = "", { short = false } = {}) => {
    const list = (Array.isArray(fights) ? fights : []).filter((f) => f && Number(f.rounds) >= 1);
    if (!list.length) return "";
    const start = Math.floor(L.sagaRng(`${seed}|fights`).next() * L.SAGA_FIGHT_NEXT.length);
    const told = list.map((f, i) => {
      const rounds = Number(f.rounds) === 1 ? "one round" : `${countWord(f.rounds)} rounds`;
      const place = shopIn(tidy(f.place));
      const shape = i === 0 ? { at: "At {place} the fight ran {rounds}", bare: "The fight ran {rounds}" } : L.SAGA_FIGHT_NEXT[(start + i - 1) % L.SAGA_FIGHT_NEXT.length];
      const things = (f.fell ?? []).map((g) => (g.count > 1 ? `${countWord(g.count)} ${L.sagaPlural(g.name)}` : creatureIn(g.name, g.named)));
      const others = Number(f.unnamed) || 0;
      if (others) things.push(things.length ? (others === 1 ? "one other" : `${countWord(others)} others`) : others === 1 ? "a foe" : `${countWord(others)} foes`);
      const first = `${fill(place ? shape.at : shape.bare, { place, rounds })}${things.length ? `: ${L.sagaAnd(things)} fell` : ""}.`;
      const heroes = f.heroes ?? [];
      const down = heroes.length ? `${L.sagaAnd(heroes)} ${heroes.length > 1 ? "were" : "was"} down at the end` : "";
      const b = short ? null : f.blow;
      const blow = b ? `the hardest blow was ${b.by ? `${b.hero || b.named ? b.by : L.sagaOne(b.by)}'s` : "a foe's"}, ${b.total}${b.hero && b.item ? ` with ${b.item}` : ""}` : "";
      const second = down && blow ? `${down}, and ${blow}.` : down ? `${down}.` : blow ? `${cap(blow)}.` : "";
      const moves = L.sagaMovesLine(f.moves);
      return [first, second, moves].filter(Boolean).join(" ");
    });
    const opening = list.length > 1 ? `${list.length === 2 ? "Twice" : `${cap(countWord(list.length))} times`} that night it came to blows.` : "";
    return [opening, ...told].filter(Boolean).join(" ");
  };

  /**
   * What a span tells, from where it can (0.83.0): the Grand Bazaar's hand-over (`bazaar`, from gb.api.sagaRecords) for its
   * kills, harvests, crafts, studies and market; the Deeds of all four kinds, a kill on both told once; the GM's notes for its
   * sessions (their lines and meetings) and the meetings in play within it.
   */
  L.sagaGather = ({ bazaar = null, record = null, since = 0, until = Infinity, sessionKeys = [], characters = [] } = {}) => {
    const inSpan = (list) => (Array.isArray(list) ? list : []).filter((r) => within(r?.at, since, until)).sort((a, b) => ms(a.at) - ms(b.at));
    // As the GM fixed them in the Deeds (0.85.0): a kill struck is not told, one moved is told of its new hero.
    const gbKills = bazaar ? inSpan(typeof L.tallyFixed === "function" ? L.tallyFixed(bazaar.kills, record?.tallyFixes ?? {}) : bazaar.kills) : [];
    const deeds = L.sagaDeeds(record, { since, until, sessionKeys, characters });
    const kills = L.sagaTellOnce(gbKills, deeds.kills);
    const lines = L.sagaNoteLines(record, { sessionKeys, characters });
    const meetings = L.sagaMeetings(record, { since, until, sessionKeys });
    const learned = typeof L.learnedIn === "function" ? L.learnedIn(record, { since, until }) : [];
    const tables = typeof L.tableTalesIn === "function" ? L.tableTalesIn(record, { since, until }) : [];
    return { kills, deeds: deeds.others, lines, meetings, learned, tables, events: bazaar ? inSpan(bazaar.events) : [], market: bazaar ? inSpan(bazaar.market) : [], bazaar: !!bazaar, fromDeeds: kills.some((k) => k.deed) };
  };

  // ---- 0.133.0 (the weekly letter): Copy the letter on the Session tab, plain text a GM pastes into Discord ----
  /**
   * The last session's span for the letter: the one the last End the session wrote (from where it began to where it ended);
   * else the GM's notes' last session; else the record's last night of play (eight hours with nothing kept ends one) until now.
   * @returns {{since: number, until: number, from: "saga"|"notes"|"play"|"none"}}
   */
  L.letterSpan = (record, { marks = null, now = Date.now() } = {}) => {
    const end = Number(marks?.since) || 0, count = Number(marks?.count) || 0;
    if (count > 0 && end > 0) return { since: Number(marks?.lastSince) || 0, until: end, from: "saga" };
    const spans = L.sagaSessionSpans(record, now);
    if (spans.length) { const s = spans.at(-1); return { since: s.since, until: Math.max(s.until, s.since), from: "notes" }; }
    const moments = L.sessionClock?.(record)?.moments ?? [];
    if (moments.length) {
      let start = moments[0];
      for (let i = 1; i < moments.length; i += 1) if (moments[i] - moments[i - 1] >= 8 * 60 * 60 * 1000) start = moments[i];
      return { since: start - 1, until: now, from: "play" };
    }
    return { since: 0, until: now, from: "none" };
  };
  const LETTER_OPEN = { skald: "LOREKEEPER.Letter.OpenSkald", vanrichten: "LOREKEEPER.Letter.OpenVanRichten" };
  /**
   * The weekly letter (0.133.0): plain text, Discord's **bold** for its
   * headings, "- " for its lines. What happened in the span (the GM's notes' lines and the What befell lines the players can
   * read, proved hunches and moved faction clocks), who the party met, the open questions players can see, and one true rumour
   * when given (`rumour`: { key, name, line }, a Folk line the party does not hold, picked by L.letterNow). Players-safe only:
   * no GM note, no masked real name, no face the party has not met or learned of, no hidden question, nothing one player
   * holds privately. `voice` picks the opening line (skald, vanrichten, else plain).
   */
  L.letterText = (record, { since = 0, until = Date.now(), t = idT, voice = null, rumour = null, title = "", playersSee = false } = {}) => {
    const mask = (s) => (typeof L.maskLabel === "function" ? L.maskLabel(record, String(s ?? "")) : String(s ?? ""));
    const seen = (e) => !!e && !e.extra && (L.isPlayerVisible ? L.isPlayerVisible(e) : (e.met?.count ?? 0) > 0);
    // The notes' sessions that overlap the span.
    const keys = L.sagaSessionSpans(record, until).filter((x) => x.since < until && x.until > since).map((x) => x.key);
    const happened = [];
    const add = (text) => { const s = String(text ?? "").replace(/\s+/g, " ").trim(); if (s && !happened.includes(s)) happened.push(s); };
    for (const l of L.sagaNoteLines(record, { sessionKeys: keys })) add(l.text);
    const befell = [];
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      if (!seen(e) || (typeof L.plainFace === "function" && L.plainFace(record, key))) continue;
      for (const b of e.befell ?? []) {
        if (!within(b?.at, since, until) || (typeof L.isMeetingLine === "function" ? L.isMeetingLine(b) : b?.meeting)) continue;
        // A table's entry is told once, as what happened on the table (1.33.0).
        if (b.table) continue;
        if (b.session && !(typeof L.notesLineShown === "function" && L.notesLineShown(record, b.faces ?? [key]))) continue;
        befell.push({ at: ms(b.at), text: t("LOREKEEPER.Letter.About", { name: e.name, text: mask(b.text) }) });
      }
    }
    for (const b of befell.sort((a, b) => a.at - b.at)) add(b.text);
    for (const x of (typeof L.tableTalesIn === "function" ? L.tableTalesIn(record, { since, until }) : [])) add(L.tableTaleLine(x, t));
    for (const l of [...(L.hunchSagaLines?.(record, since, until, { t }) ?? []), ...(L.clockSagaLines?.(record, since, until, { t, playersSee }) ?? [])]) add(mask(l.text));
    const met = L.sagaMeetings(record, { since, until, sessionKeys: keys }).filter((m) => seen(record.subjects[m.key]) && !(typeof L.plainFace === "function" && L.plainFace(record, m.key)));
    const open = typeof L.boardModel === "function" ? L.boardModel(record, { isGM: false }).open.map((q) => mask(q.text)) : [];
    const e = rumour?.key ? record?.subjects?.[rumour.key] : null;
    const rumourOk = !!e && seen(e) && !(e.mask?.masked && !e.mask?.revealed) && String(rumour?.line ?? "").trim();
    const out = [];
    const head = String(title ?? "").trim() || t("LOREKEEPER.Letter.Title");
    out.push(`**${head}**`, t(LETTER_OPEN[voice] ?? "LOREKEEPER.Letter.Open"));
    // Nothing to tell: said so before any rumour (0.132.1, found on Raiders: the opener led straight into a rumour).
    if (!happened.length && !met.length && !open.length && !(typeof L.learnedIn === "function" && L.learnedIn(record, { since, until }).length)) out.push("", t("LOREKEEPER.Letter.Quiet"));
    if (happened.length) out.push("", `**${t("LOREKEEPER.Letter.Happened")}**`, ...happened.map((l) => `- ${l}`));
    // What the party learned (0.191.0): a face a line.
    const learned = typeof L.learnedIn === "function" ? L.learnedIn(record, { since, until, seen: (e, k) => seen(e) && !(typeof L.plainFace === "function" && L.plainFace(record, k)) }) : [];
    if (learned.length) out.push("", `**${t("LOREKEEPER.Letter.Learned")}**`, ...learned.map((x) => `- ${L.learnedLine(x)}`));
    if (met.length) out.push("", `**${t("LOREKEEPER.Letter.Met")}**`, ...met.map((m) => `- ${m.place ? t("LOREKEEPER.Letter.MetAt", { name: m.name, place: m.place }) : m.name}`));
    if (open.length) out.push("", `**${t("LOREKEEPER.Letter.Questions")}**`, ...open.map((q) => `- ${q}`));
    if (rumourOk) out.push("", `**${t("LOREKEEPER.Letter.Rumour")}**`, t("LOREKEEPER.Letter.RumourLine", { name: e.name, line: mask(rumour.line) }));
    return out.join("\n");
  };

  /**
   * 1.19.2 (found live: two saga pages named "Session 8" the same day): a saga page's name no other page of The Saga has. A
   * session's own name ("Session 8", as `session` words it) moves on to the next free number; any other name takes " (2)", " (3)".
   */
  L.freeSagaName = (name, taken = [], { session = (n) => `Session ${n}` } = {}) => {
    const want = String(name ?? "").trim();
    const has = new Set((taken ?? []).map((x) => String(x ?? "").trim().toLowerCase()));
    const free = (x) => !has.has(x.toLowerCase());
    if (!want || free(want)) return want;
    const m = /(\d+)$/.exec(want);
    if (m && session(Number(m[1])) === want) { let n = Number(m[1]) + 1; while (!free(session(n))) n += 1; return session(n); }
    let i = 2;
    while (!free(`${want} (${i})`)) i += 1;
    return `${want} (${i})`;
  };
  /**
   * Where the last session ended: the Lorekeeper's own marks once kept; else, once, the Grand Bazaar's (its sagaMarks), so
   * the count carries on and nothing is told twice; else the beginning. `adopt` says the Bazaar's should be kept now.
   */
  L.sagaMarksFrom = (own, gb = null, { now = null, worldNow = -1 } = {}) => {
    const norm = (m) => ({ since: Number(m?.since) || 0, count: Number(m?.count) || 0, worldSince: Number.isFinite(Number(m?.worldSince)) && m?.worldSince !== null ? Number(m.worldSince) : -1 });
    // Marks never written (no session ended yet, since 0 and count 0) are no marks (0.84.1, found live: the Grand Bazaar's were
    // never set in Raiders, so the first saga would have told the campaign's every kill, Deed and roll).
    const kept = (m) => m && typeof m === "object" && "since" in m && ((Number(m.since) || 0) > 0 || (Number(m.count) || 0) > 0);
    if (kept(own)) return { marks: norm(own), adopt: false, taken: [] };
    if (kept(gb)) return { marks: norm(gb), adopt: true, taken: Array.isArray(gb.rollsTaken) ? gb.rollsTaken : [] };
    // Neither (0.82.0 review): the sessions start counting from now, so a world's first saga does not tell every Deed of the
    // campaign and the whole chat log; given a moment, it is kept.
    if (now !== null && now !== undefined) return { marks: { since: Number(now) || 0, count: 0, worldSince: Number.isFinite(Number(worldNow)) ? Number(worldNow) : -1 }, adopt: true, taken: [] };
    return { marks: { since: 0, count: 0, worldSince: -1 }, adopt: false, taken: [] };
  };
  /** Hit points lost, two lists as one: each once, oldest first, the newest `keep`. */
  L.sagaMergeTaken = (a = [], b = [], keep = 2000) => {
    const seen = new Set();
    return [...(a ?? []), ...(b ?? [])].filter((x) => {
      const k = `${x?.at}|${x?.actor}|${x?.taken}`;
      if (!x || seen.has(k)) return false;
      seen.add(k);
      return true;
    }).sort((x, y) => (Number(x.at) || 0) - (Number(y.at) || 0)).slice(-keep);
  };

  // ---- Rolls of the Night: the night's dice, read from the chat log's dnd5e roll cards and the hit points the party lost ----
  /** A roll's or term's class: a field once serialised to chat, the constructor while still in memory. */
  const rollClass = (thing) => String(thing?.class ?? thing?.constructor?.name ?? "");
  /** The kept result of a roll's first twenty-sided die, with advantage honoured; null without one. */
  L.rollsD20 = (roll) => {
    // dnd5e's own D20Roll carries a D20Die term; a plain Roll carries a Die. Either is a d20 by its faces.
    const die = (roll?.terms ?? []).find((x) => /Die$/.test(rollClass(x)) && Number(x.faces) === 20);
    if (!die) return null;
    const kept = (die.results ?? []).filter((r) => r?.active !== false);
    const pick = kept.length ? kept : die.results ?? [];
    return pick.length ? Number(pick[pick.length - 1].result) : null;
  };
  const rollType = (message, roll) => {
    const read = L.dnd5eMessage(message);
    if (read.rollType) return read.rollType;
    const cls = rollClass(roll);
    // midi-qol merges the attack into the item's own card, with no roll flag (0.132.1, found live): its D20Roll says it is one.
    if (cls === "D20Roll" && (roll?.options?.rollType === "attack" || read.activity?.type === "attack")) return "attack";
    return cls === "DamageRoll" ? "damage" : cls === "D20Roll" ? "d20" : null;
  };
  /**
   * The night's rolls from chat messages (any order): only player characters' (isPC gives their name, else null), only in
   * the window (ms), only those rolled in the open, oldest first.
   */
  L.rollsRead = (messages, { since = 0, until = Infinity, isPC = () => null } = {}) => {
    const out = [];
    for (const m of messages ?? []) {
      const at = Number(m?.timestamp) || 0;
      if (at <= since || at > until) continue;
      // 0.127.0 (review): a blind or whispered roll was never the table's, so the night's card and the Saga do not tell it.
      if (m?.blind || (m?.whisper?.length ?? 0) > 0) continue;
      const actor = m?.speaker?.actor;
      const name = actor ? isPC(actor) : null;
      if (!name) continue;
      for (const roll of m?.rolls ?? []) {
        const type = rollType(m, roll);
        if (!type) continue;
        const d20 = L.rollsD20(roll);
        const total = Number(roll?.total) || 0;
        const crit = rollClass(roll) === "DamageRoll" ? roll?.options?.isCritical === true : d20 !== null && d20 >= Number(roll?.options?.criticalSuccess ?? 20);
        const fumble = d20 !== null && d20 <= Number(roll?.options?.criticalFailure ?? 1);
        out.push({ at, actor, name, type, d20, total, crit, fumble });
      }
    }
    return out.sort((a, b) => a.at - b.at);
  };
  /** Fumbles that cost most come first: an attack, then a death save, a save, then anything else. */
  const FUMBLE_RANK = Object.freeze({ attack: 0, death: 1, save: 2, ability: 3, skill: 4, tool: 5, d20: 6 });
  L.ROLLS_LUCK_FLOOR = 5;
  const top = (map) => [...map.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
  /** The night's awards (crit, fumble, butcher, anvil, lucky, doomed, death defied), each only when earned; `empty` when none was. */
  L.rollsAwards = (records = [], taken = [], { down = [] } = {}) => {
    const awards = [];
    const crits = records.filter((r) => r.type === "damage" && r.crit).sort((a, b) => b.total - a.total);
    if (crits[0]) awards.push({ key: "crit", name: crits[0].name, total: crits[0].total });
    const fumbles = records.filter((r) => r.fumble).sort((a, b) => (FUMBLE_RANK[a.type] ?? 9) - (FUMBLE_RANK[b.type] ?? 9) || a.at - b.at);
    if (fumbles[0]) awards.push({ key: "fumble", name: fumbles[0].name, type: fumbles[0].type });
    const dealt = new Map();
    for (const r of records) if (r.type === "damage") dealt.set(r.name, (dealt.get(r.name) ?? 0) + r.total);
    const butcher = top(dealt);
    if (butcher && butcher[1] > 0) awards.push({ key: "butcher", name: butcher[0], total: butcher[1] });
    const hurt = new Map();
    for (const x of taken ?? []) if (Number(x?.taken) > 0) hurt.set(x.name, (hurt.get(x.name) ?? 0) + Number(x.taken));
    const anvil = top(hurt);
    // 1.36.1: the one who took most and is down now is not "still standing".
    if (anvil) awards.push({ key: "anvil", name: anvil[0], total: anvil[1], ...((down ?? []).some((d) => L.normName(d) === L.normName(anvil[0])) ? { down: true } : {}) });
    const d20s = new Map();
    for (const r of records) if (r.d20 !== null) (d20s.get(r.name) ?? d20s.set(r.name, []).get(r.name)).push(r.d20);
    const means = [...d20s.entries()].filter(([, list]) => list.length >= L.ROLLS_LUCK_FLOOR)
      .map(([name, list]) => ({ name, mean: Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 10) / 10, rolls: list.length }))
      .sort((a, b) => b.mean - a.mean);
    if (means.length >= 2) {
      awards.push({ key: "lucky", name: means[0].name, mean: means[0].mean, rolls: means[0].rolls });
      awards.push({ key: "doomed", name: means.at(-1).name, mean: means.at(-1).mean, rolls: means.at(-1).rolls });
    }
    const defied = [...new Set(records.filter((r) => r.type === "death" && r.d20 !== null && r.d20 >= 10).map((r) => r.name))];
    if (defied.length) awards.push({ key: "death", names: defied, nat20: records.some((r) => r.type === "death" && r.d20 === 20) });
    return { empty: awards.length === 0, awards };
  };
  /** How a fumble is named: the roll it spoiled. Full keys, so the words can be found from here. */
  const FUMBLE_WHAT = Object.freeze({ attack: "LOREKEEPER.Rolls.FumbleWhat.attack", death: "LOREKEEPER.Rolls.FumbleWhat.death", save: "LOREKEEPER.Rolls.FumbleWhat.save",
    skill: "LOREKEEPER.Rolls.FumbleWhat.check", ability: "LOREKEEPER.Rolls.FumbleWhat.check", tool: "LOREKEEPER.Rolls.FumbleWhat.check" });
  /** Each hero's night in dice: damage dealt, hit points lost, the d20's average over how many throws, twenties and ones. */
  L.rollsByHero = (records = [], taken = []) => {
    const out = {};
    const of = (name) => (out[name] ??= { dealt: 0, taken: 0, d20s: [], crits: 0, fumbles: 0 });
    for (const r of records ?? []) {
      if (!r?.name) continue;
      const h = of(r.name);
      if (r.type === "damage") h.dealt += Number(r.total) || 0;
      if (r.d20 !== null && r.d20 !== undefined) {
        h.d20s.push(Number(r.d20));
        if (Number(r.d20) === 20) h.crits++;
        if (Number(r.d20) === 1) h.fumbles++;
      }
    }
    for (const x of taken ?? []) if (x?.name && Number(x.taken) > 0) of(x.name).taken += Number(x.taken);
    for (const [name, h] of Object.entries(out)) {
      const n = h.d20s.length;
      out[name] = { dealt: h.dealt, taken: h.taken, mean: n ? Math.round((h.d20s.reduce((a, b) => a + b, 0) / n) * 10) / 10 : null, rolls: n, crits: h.crits, fumbles: h.fumbles };
    }
    return out;
  };
  /** Every award as the skald says it; an empty night, one line that the dice slept. */
  L.rollsLines = (result, t = idT) => {
    if (!result || result.empty) return [t("LOREKEEPER.Rolls.Slept")];
    return result.awards.map((a) => {
      switch (a.key) {
        case "crit": return t("LOREKEEPER.Rolls.Crit", { name: a.name, total: a.total });
        case "fumble": return t("LOREKEEPER.Rolls.Fumble", { name: a.name, what: t(FUMBLE_WHAT[a.type] ?? "LOREKEEPER.Rolls.FumbleWhat.roll") });
        case "butcher": return t("LOREKEEPER.Rolls.Butcher", { name: a.name, total: a.total });
        case "anvil": return t(a.down ? "LOREKEEPER.Rolls.AnvilDown" : "LOREKEEPER.Rolls.Anvil", { name: a.name, total: a.total });
        case "lucky": return t("LOREKEEPER.Rolls.Lucky", { name: a.name, mean: a.mean, rolls: a.rolls });
        case "doomed": return t("LOREKEEPER.Rolls.Doomed", { name: a.name, mean: a.mean, rolls: a.rolls });
        case "death": return t(a.nat20 ? "LOREKEEPER.Rolls.DeathTwenty" : "LOREKEEPER.Rolls.Death", { names: L.sagaAnd(a.names) });
        default: return "";
      }
    }).filter(Boolean);
  };
  /** The chat card: a heading and one line per award. */
  L.rollsCardHtml = (result, t = idT) => `<div class="lk-rolls-card"><h3>${esc(t("LOREKEEPER.Rolls.Heading"))}</h3>${L.rollsLines(result, t).map((l) => `<p>${esc(l)}</p>`).join("")}</div>`;
  /**
   * Hit points a player character lost: from an update (`changes`) against what they had (`was`, the actor's own value
   * before the update by default); null when nothing is lost or the actor is not a player's.
   */
  L.rollsTakenFrom = (actor, changes, at = Date.now(), was = actor?.system?.attributes?.hp?.value) => {
    if (!actor || actor.type !== "character" || !actor.hasPlayerOwner) return null;
    const next = changes?.system?.attributes?.hp?.value;
    if (next === undefined || next === null || was === undefined || was === null) return null;
    const taken = (Number(was) || 0) - Number(next);
    if (!(taken > 0)) return null;
    return { at, actor: actor.id, name: actor.name, taken };
  };

  // ---- the saga rehearsal: a page told from made-up moments, never written ----
  /**
   * The rehearsal's own example through the real page: three wolves, a harvest, a study, a craft and a dagger bought (the
   * Bazaar's sections only when it is there), and what each section should show in the hero's strip and verse.
   */
  L.sagaRehearsalPage = ({ who = "Ranveig", shop = "The Stall", bazaar = false, t = idT, coin = "gold", at = 5 } = {}) => {
    const wolf = () => ({ by: "", byName: who, creature: "Wolf", scene: "", at, cause: "", kind: "beast" });
    const asked = bazaar ? ["battle", "harvest", "market", "lore"] : ["battle"];
    const page = L.sagaPage({ title: "Rehearsal", kills: [wolf(), wolf(), wolf()], t, coin,
      events: bazaar ? [{ type: "harvest", by: "", byName: who, creature: "Wolf", named: false, parts: [{ part: "Hide", count: 2, rare: false }], at },
        { type: "lore", by: "", byName: who, part: "Wolf Hide", recipes: ["Hide Armor"], at },
        { type: "craft-begun", by: "", byName: who, item: "Hide Armor", shop: "", days: 2, at }] : [],
      market: bazaar ? [{ kind: "buy", actorName: who, shopName: shop, itemName: "Dagger", qty: 1, gp: -2, at }] : [],
      sections: Object.fromEntries(asked.map((k) => [k, true])) });
    const html = String(page.html ?? "");
    const shows = { battle: esc(t("LOREKEEPER.Saga.Strip.Felled", { count: 3 })), harvest: esc(tCount(t, "LOREKEEPER.Saga.Strip.Parts", 2)),
      market: esc(t("LOREKEEPER.Saga.Strip.Gold", { gold: `${L.SAGA_MINUS}${L.sagaGold(2)}`, coin })), lore: "Hide Armor" };
    // And each section's words in the verse, so a blank verse under right numbers is caught.
    const says = { battle: "wolf-kin", harvest: "hides", market: "Dagger", lore: "Hide Armor" };
    const told = asked.filter((k) => html.includes(`<h3>${esc(who)}</h3>`) && html.includes(shows[k]) && html.includes(says[k]));
    return { html, asked, told, missing: asked.filter((k) => !told.includes(k)) };
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/saga.js");
