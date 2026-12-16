globalThis.Lorekeeper ??= {};

// Size Up in a voice (0.168.0). What a Size Up sees of a stat block,
// told in the campaign's voice, by the kind of creature, and woven into a few sentences instead of a list. Pure: the
// lines live in data/sizeup-voice.json (written to this file's contract; tools/check-sizeup-voice.mjs holds them to it).
(() => {
  const L = globalThis.Lorekeeper;

  /** The voices a line bank is written in (the opener sets), and the kinds of creature the words change by. */
  L.VOICES = Object.freeze(["plain", "norse", "gothic", "sage", "vecna"]);
  L.VOICE_KINDS = Object.freeze(["beast", "undead", "giant", "humanoid", "fiend", "dragon", "construct", "monstrosity", "spirit", "other"]);
  const KIND_OF = { beast: "beast", undead: "undead", giant: "giant", humanoid: "humanoid", fiend: "fiend", dragon: "dragon", construct: "construct",
    monstrosity: "monstrosity", aberration: "monstrosity", ooze: "monstrosity", celestial: "spirit", fey: "spirit", elemental: "spirit", plant: "other" };
  /** The kind a creature type reads as: "Beast (Yoten)" is a beast, a type no table knows is "other". */
  L.voiceKind = (type) => KIND_OF[String(type ?? "").trim().toLowerCase().split(/[\s(]/)[0]] ?? "other";
  /**
   * 1.48.2: a flier with no wings (a wraith, a ghost, a beholder) is not told in wingbeats. The stat block's hover says so;
   * a name says it where the sheet does not.
   */
  const WINGLESS_NAME = /\b(?:ghosts?|wraiths?|spect(?:er|re)s?|banshees?|wisps?|will-o|poltergeists?|phantoms?|apparitions?|beholders?|spectators?|gazers?|death tyrants?|flameskulls?|elementals?|djinni|djinn|genies?|efreet[ia]?|marids?)\b/i;
  L.voiceWingless = ({ hover = false, name = "" } = {}) => hover === true || WINGLESS_NAME.test(String(name ?? ""));
  /**
   * 1.48.3: a creature with no body to speak of (Incorporeal Movement on its sheet, or a ghost by name) wears a shroud, not
   * skin, and its armour is told as how hard it is to catch (the voice's _ghost lines), not as plate or hide.
   */
  const GHOST_NAME = /\b(?:ghosts?|wraiths?|spect(?:er|re)s?|banshees?|poltergeists?|phantoms?|apparitions?|will-o|wisps?)\b/i;
  L.voiceIncorporeal = ({ name = "", feats = [] } = {}) => (feats ?? []).some((n) => /\bincorporeal\b/i.test(String(n ?? ""))) || GHOST_NAME.test(String(name ?? ""));
  /**
   * 1.49.0: a creature with no blood to spill (a construct, an elemental, an ooze, a plant, a skeleton, a ghost) is not told
   * bleeding or breathing hard when hurt, while the voice has other lines.
   */
  L.voiceBloodless = ({ type = "", name = "", ghost = false } = {}) => !!ghost || /^(?:construct|elemental|ooze|plant)\b/i.test(String(type ?? "").trim())
    || /\b(?:skeletons?|golems?|animated|scarecrows?|shambling mound|myconids?|shriekers?|blights?|oozes?|jell(?:y|ies)|puddings?|slimes?|elementals?)\b/i.test(String(name ?? ""));
  // 1.54.2: "red runs down it" and "half its life spilled" were still told of golems and ghosts.
  L.VOICE_BLOOD = /\b(?:blood\w*|bleed\w*|bled|flesh|gore|veins?|breath\w*|panting|sweat\w*|heart\w*|pulse|red|spill\w*|gash\w*)\b/i;
  /** 1.54.2: an armour line about worn gear ("it wears light armour", "harness", "plate"), passed over for a creature in fur, feathers or scales while the voice has another. */
  L.VOICE_WORN = /\b(?:wears?|wearing|worn|plated?|mail|harness|shield\w*|helm\w*)\b/i;
  /**
   * 1.56.0: a body's parts. A ghost or an ooze has no legs, feet, joints or shoulders to stagger on; a thing that does not
   * breathe (a construct, the undead, an ooze) does not gasp in any line; a ghost or a skeleton has no skin or flesh. Each is
   * passed over in every fact while the voice has another line.
   */
  L.VOICE_LIMBS = /\b(?:legs?|limbs?|joints?|knees?|feet|foot|footing|footsteps?|shoulders?|limp\w*|stagger\w*|stumbl\w*|hobbl\w*|totter\w*)\b/i;
  L.VOICE_BREATH = /\b(?:breath(?!\s+weapon)\w*|breathes?|breathing|pant\w*|gasp\w*|sweat\w*|lungs?|wheez\w*)\b/i;
  L.VOICE_SKIN = /\b(?:skin|flesh)\b/i;
  const HURT = new Set(["hale", "bloodied", "neardeath"]);
  /** A flight line that gives its flier wings: wingbeats, feathers, a swoop or a dive. */
  L.VOICE_WINGED = /\b(?:wings?|winged|wingbeats?|feathers?|plumage|flaps?|swoops?|dives?|diving|downdraft|banks)\b|\bbeats? (?:its|of)\b/i;

  /**
   * Every fact a Size Up may tell, in the order it is told, with the group it is woven in ("comes": how it moves and is
   * armoured; "watch": what it fights with and senses; "state": how hurt; "open": where it is weak) and the words a line of
   * it must carry. A line bank has `lead` and `tail` lines for each.
   */
  L.VOICE_FACTS = Object.freeze([
    // 0.169.0: how big it is (a medium thing is not remarked on) and how many of its kind are with it.
    ...["tiny", "small", "large", "huge", "gargantuan"].map((z) => ({ id: `size.${z}`, group: "comes" })),
    { id: "pack.few", group: "comes" }, { id: "pack.many", group: "comes" },
    ...["walk", "fly", "swim", "burrow", "climb"].flatMap((w) => [{ id: `move.${w}`, group: "comes" }, { id: `move.${w}.fast`, group: "comes" }]),
    { id: "armour.light", group: "comes" }, { id: "armour.medium", group: "comes" }, { id: "armour.heavy", group: "comes" },
    { id: "fights", group: "watch", needs: ["list"] }, { id: "gifts", group: "watch", needs: ["list"] }, { id: "spells", group: "watch", needs: ["list"] },
    // 0.169.0: the gifts that change how a fight goes, told as what they do rather than by name.
    { id: "trait.breath", group: "watch" }, { id: "trait.regen", group: "watch" }, { id: "trait.packtactics", group: "watch" }, { id: "trait.magicres", group: "watch" },
    // 1.48.3: walls do not stop it; it strikes and is gone.
    { id: "trait.incorporeal", group: "watch" }, { id: "trait.flyby", group: "watch" },
    // 1.49.0: the gifts most stat blocks carry, told as what they do.
    { id: "trait.sneak", group: "watch" }, { id: "trait.climb", group: "watch" }, { id: "trait.keen", group: "watch" }, { id: "trait.disguise", group: "watch" }, { id: "trait.charge", group: "watch" }, { id: "trait.parry", group: "watch" }, { id: "trait.fear", group: "watch" }, { id: "trait.shape", group: "watch" }, { id: "trait.feyanc", group: "watch" }, { id: "trait.amphibious", group: "watch" },
    { id: "truesight", group: "watch" }, { id: "blindsight", group: "watch" }, { id: "dark", group: "watch" },
    { id: "hale", group: "state" }, { id: "bloodied", group: "state" }, { id: "neardeath", group: "state" },
    { id: "weak", group: "open", needs: ["list"] }, { id: "frailty", group: "open", needs: ["list"] }, { id: "resists", group: "open", needs: ["list"] }, { id: "ignores", group: "open", needs: ["list"] },
    { id: "weaksave", group: "open", needs: ["ability"] }, { id: "feeble", group: "open", needs: ["list"] },
    { id: "slow", group: "open" }, { id: "nodark", group: "open" }, { id: "thinguard", group: "open" },
    { id: "legres", group: "open", needs: ["count"] }, { id: "legresspent", group: "open" }
  ]);
  /** The words a kind of creature lends a line: {hide} {frame} {eyes} {tread} {maw}. */
  L.VOICE_WORDS = Object.freeze(["hide", "frame", "eyes", "tread", "maw"]);
  const FACT = new Map(L.VOICE_FACTS.map((f) => [f.id, f]));
  /**
   * 1.48.1: which way a fact cuts for the party: a threat (+1), an opening (-1), or neither. Two facts woven into one
   * sentence are set against each other ("though", "yet", "but") only when one is a threat and the other an opening;
   * "huge, yet unhurt" said one thing twice and called it a contrast.
   */
  L.VOICE_TONE = Object.freeze(Object.fromEntries([
    ...["size.large", "size.huge", "size.gargantuan", "pack.few", "pack.many", "armour.heavy", "spells", "trait.breath", "trait.regen", "trait.packtactics", "trait.magicres", "trait.incorporeal", "trait.flyby", "trait.sneak", "trait.climb", "trait.keen", "trait.disguise", "trait.charge", "trait.parry", "trait.fear", "trait.shape", "trait.feyanc", "trait.amphibious",
      "truesight", "blindsight", "dark", "hale", "resists", "ignores", "legres", ...["walk", "fly", "swim", "burrow", "climb"].map((w) => `move.${w}.fast`)].map((id) => [id, 1]),
    ...["armour.light", "bloodied", "neardeath", "weak", "frailty", "weaksave", "feeble", "slow", "nodark", "thinguard", "legresspent"].map((id) => [id, -1])
  ]));
  /** How a tail joins (1.48.1): set against the lead, a phrase about the creature itself, or after a comma with "and"/"while"; a tail that opens on none of these is a clause of its own, joined by a semicolon. */
  const TAIL_CONTRAST = /^(?:though|although|yet|but|still)\b/;
  const TAIL_ABOUT_IT = /^(?:with|its)\b/;
  const TAIL_JOINED = /^(?:and|while|though|although|yet|but|still|with|its)\b/;
  /** Whether a lead ends on the creature, so a phrase like "with eyes that need no light" or "its wings carrying it" hangs on it and not on you. */
  L.leadEndsOnIt = (lead = "") => {
    const last = String(lead).replace(/[.!?]+$/, "").split(/[;:]|,\s*(?:and|but|so|while|though|yet|for)\s+|,\s+/).pop() ?? "";
    if (/\b(?:you|your|yours|I|me|my|we|us|our)\b/.test(last)) return false;
    // The creature must be the one doing ("it stands", "its armour is heavy"), not the one done to ("fight it there").
    return /\bit\s+(?:is|was|has|had|can|could|will|would|may|might|must|does|did|never|still|only|\w+s)\b/i.test(last)
      || /\bits\s+(?:\{\w+\}|\w+)\s+(?:is|are|was|were|has|have|can|will|\w+s)\b/i.test(last);
  };
  /** Whether a tail may follow this lead, for this pair of facts. */
  L.tailFits = (tail = "", { lead = "", a = "", b = "" } = {}) => {
    const t = String(tail);
    if (TAIL_CONTRAST.test(t) && (L.VOICE_TONE[a] ?? 0) * (L.VOICE_TONE[b] ?? 0) !== -1) return false;
    if (TAIL_ABOUT_IT.test(t) && !L.leadEndsOnIt(lead)) return false;
    return true;
  };
  /** Lead and tail made one sentence (1.48.1): a joined tail after a comma; a tail that is its own clause after a semicolon, or as a sentence of its own when the lead already has one. */
  /** 1.49.0: whether a lead's last clause is about the reader ("you would not have noticed"), not the creature. */
  L.leadEndsOnYou = (lead = "") => {
    const last = String(lead).replace(/[.!?]+$/, "").split(/[;:]|,\s*(?:and|but|so|while|though|yet|for)\s+|,\s+/).pop() ?? "";
    return /\b(?:you|your|yours|I|me|my|we|us|our)\b/.test(last);
  };
  /**
   * 1.49.0: a tail said as a sentence of its own after its lead ("..., and you have chosen open ground. Your careless blows
   * will meet air."): "and" and "while" fall away, "though" becomes "Yet". A phrase ("with...", "its ... turning") is no
   * sentence: null.
   */
  L.sayApart = (lead = "", tail = "") => {
    const t = String(tail).trim();
    if (!t || /^(?:with|its)\b/.test(t)) return null;
    const rest = t.replace(/^(?:and|while)\s+/, "").replace(/^(?:though|although)\s+/, "yet ");
    return `${String(lead).trim()} ${rest[0].toUpperCase()}${rest.slice(1)}`;
  };
  /** 1.49.0: past this many words, two facts are two sentences (the Wandering Scholar ran to forty). */
  L.WOVEN_MAX_WORDS = 32;
  const wordsIn = (x) => String(x ?? "").split(/\s+/).filter(Boolean).length;
  L.weave = (lead = "", tail = "") => {
    const head = String(lead).replace(/[.!?]+$/, "");
    if (!tail) return String(lead);
    if (TAIL_JOINED.test(tail)) return `${head}, ${tail}`;
    return /;/.test(head) ? `${head}. ${tail[0].toUpperCase()}${tail.slice(1)}` : `${head}; ${tail}`;
  };
  /** The moments a Size Up can open on, and the band lines that say how sure the reader is (0.169.0). */
  L.VOICE_MOMENTS = Object.freeze(["kinfallen", "body", "rain", "snow", "fog", "night"]);
  L.VOICE_CERTAIN = Object.freeze(["none", "common", "learned", "secret"]);
  /** The kinds with moments of their own (0.184.0): what rain does to a wolf it does not do to a ghost or a golem. */
  L.MOMENT_KINDS = Object.freeze(["beast", "undead", "construct", "spirit"]);
  /** The woven voice a monster book's voice speaks in: the Skald's in Norse, Van Richten's gothic, the sage's own. Vecna's is no book's: a campaign names it (L.sizeUpTeller). */
  const BOOK_VOICE = { skald: "norse", vanrichten: "gothic", sage: "sage" };
  L.voiceForBook = (book, fallback = "plain") => BOOK_VOICE[book] ?? (L.VOICES.includes(fallback) ? fallback : "plain");
  /**
   * Who tells a Size Up in a campaign (0.185.0): the woven
   * voice a campaign pack names for it, when the bank has it and the GM has not turned it off; else null, and the book's stands.
   */
  L.sizeUpTeller = (pack, on = true) => (on !== false && pack?.sizeUp && L.VOICES.includes(pack.sizeUp) ? pack.sizeUp : null);
  /** The campaign's own teller (0.186.0: Vecna, in Eve of Ruin), or null; never throws, since reads ask it on their way out. */
  L.campaignTellerNow = () => { try { return L.sizeUpTeller(L.packById?.(L.campaignNow?.()), L.setting?.("sizeUpVillain")); } catch { return null; } };
  /**
   * The narrator where no campaign has a teller (1.5.0, the owner's "a placeholder as a wandering scholar but the ability to
   * import as well"): the Wandering Scholar ("sage") in a world reading the scholar's book; in a world reading a voice of the GM's
   * own, that voice's narration ("own-<id>") when it brought some, else the Scholar's. A campaign with a voice of its own (the
   * Skald, Van Richten) keeps it. Off with the same switch as the villain.
   */
  L.narratorFor = ({ voice = null, on = true, narrated = () => false } = {}) => {
    if (on === false) return null;
    const v = String(voice ?? "");
    if (v === "sage") return "sage";
    if (v.startsWith("custom:")) { const id = v.slice(7); return narrated(id) ? L.ownNarratorSet(id) : "sage"; }
    return null;
  };
  L.narratorNow = () => {
    try {
      return L.narratorFor({ voice: L.voiceNow?.() ?? null, on: L.setting?.("sizeUpVillain"), narrated: (id) => Object.keys(L.installedVoices?.().find((x) => x.id === id)?.narration ?? {}).length > 0 });
    } catch { return null; }
  };
  /** The teller in this world right now: the campaign's (0.186.0), else the narrator (1.5.0), or null. */
  L.tellerNow = () => L.campaignTellerNow() ?? L.narratorNow();
  /** The teller, when the language file has opening lines in their voice (0.186.0): the set a whisper opens in, over the campaign's. */
  L.tellerSet = (localize = (k) => k) => { const who = L.tellerNow(); return who && (L.voiceLines?.(who, "any", "common", localize) ?? []).length ? who : null; };
  /**
   * A person read with no opener of its own, opened in the teller's words (0.193.0): one of their lines for reading people at
   * the read's band, not heard yet this session, before the intro. The intro as it was when no teller speaks.
   */
  L.tellerOpenRead = ({ intro = "", band = null, key = "", t = (k) => k } = {}) => {
    const who = L.tellerSet?.(t); if (!who) return intro;
    const tier = band || "common", used = L.openerHeard?.() ?? null;
    const line = L.opener?.("ins", tier, key, L.openerPool?.("ins", t, { set: who, band: tier }) ?? [], { used }) ?? "";
    if (!line) return intro;
    used?.add?.(line);
    return `${line} ${intro}`;
  };
  /** The size a stat block gives, as a fact; a medium creature is not remarked on. */
  const SIZES = { tiny: "tiny", sm: "small", small: "small", lg: "large", large: "large", huge: "huge", grg: "gargantuan", gargantuan: "gargantuan" };
  L.voiceSizeFact = (size) => (SIZES[String(size ?? "").toLowerCase()] ? { id: `size.${SIZES[String(size).toLowerCase()]}`, words: {} } : null);
  /** How many more of its kind stand with it: two or three is a few, four or more many. */
  L.voicePackFact = (others = 0) => (others >= 3 ? { id: "pack.many", words: {} } : others >= 1 ? { id: "pack.few", words: {} } : null);
  /** The moment, strongest first: its own kind dead near it, any body, the weather, the dark. */
  const WEATHER_MOMENT = { rain: "rain", rainStorm: "rain", snow: "snow", blizzard: "snow", fog: "fog" };
  L.voiceMoment = ({ kinFallen = false, body = false, weather = null, night = false } = {}) => (kinFallen ? "kinfallen" : body ? "body" : WEATHER_MOMENT[weather] ?? (night ? "night" : null));
  const TRAITS = [["trait.breath", /\bbreath\b/i], ["trait.regen", /regenerat/i], ["trait.packtactics", /pack tactics/i], ["trait.magicres", /magic resistance/i], ["trait.incorporeal", /incorporeal movement/i], ["trait.flyby", /\bfly-?by\b/i],
    ["trait.sneak", /\bsneak attack\b/i], ["trait.climb", /\bspider climb\b|\bweb walker\b/i], ["trait.keen", /^keen\b/i], ["trait.disguise", /\bfalse appearance\b/i], ["trait.charge", /^(?:charge|pounce|trampling charge)\b/i], ["trait.parry", /^parry\b/i], ["trait.fear", /\bfrightful presence\b|\bhorrifying visage\b/i], ["trait.shape", /\bshapechanger\b|\bchange shape\b/i], ["trait.feyanc", /\bfey ancestry\b/i], ["trait.amphibious", /\bamphibious\b/i]];

  // ---- from what Size Up already gathers ----
  const MARK = "\u0001";
  /** A stand-in for the wording: gives each line back as its key and words, so the facts can be told another way. */
  L.voiceCapture = (key, data = {}) => `${MARK}${key}${MARK}${JSON.stringify(data)}${MARK}`;
  const parse = (line) => { const m = String(line ?? "").split(MARK); if (m.length < 4) return null; try { return { key: m[1], data: JSON.parse(m[2] || "{}") }; } catch { return null; } };
  const WAYS = { Walk: "walk", Fly: "fly", Swim: "swim", Burrow: "burrow", Climb: "climb" };
  const PLAIN = { "Observe.Armour.light": "armour.light", "Observe.Armour.medium": "armour.medium", "Observe.Armour.heavy": "armour.heavy", "Observe.Ghost.light": "armour.light", "Observe.Ghost.medium": "armour.medium", "Observe.Ghost.heavy": "armour.heavy", "Observe.Fights": "fights",
    "Observe.Gifts": "gifts", "Observe.Frailty": "frailty", "Observe.Spells": "spells", "Observe.Truesight": "truesight", "Observe.Blind": "blindsight", "Observe.Dark": "dark",
    "Observe.Hale": "hale", "Observe.Bloodied": "bloodied", "Observe.NearDeath": "neardeath", "Fight.Weak": "weak", "Fight.Resists": "resists", "Fight.Ignores": "ignores",
    "Fight.WeakSave": "weaksave", "Fight.Feeble": "feeble", "Fight.Slow": "slow", "Fight.Blind": "nodark", "Fight.ThinGuard": "thinguard", "Fight.LegRes": "legres", "Fight.LegResSpent": "legresspent" };
  /**
   * The facts in captured lines (L.observeLines and L.foeContext called with L.voiceCapture as their wording): each
   * { id, words } in telling order; a line no voice has words for (an exact AC, How it fights) comes back as { key, words }
   * to be said plainly. With several ways to move, the rarest leads and the rest are its `also`.
   */
  L.voiceFacts = (captured = []) => {
    const out = [];
    for (const line of captured) {
      const p = parse(line);
      if (!p) { if (String(line ?? "").trim()) out.push({ plain: String(line) }); continue; }
      const key = p.key.replace(/^LOREKEEPER\./, "");
      if (key === "Observe.Moves" || key === "Observe.MovesFast") {
        const ways = String(p.data.ways ?? "").split(", ").map((w) => WAYS[parse(w)?.key?.split(".").pop()] ?? null).filter(Boolean);
        const lead = ["fly", "burrow", "swim", "climb", "walk"].find((w) => ways.includes(w));
        if (lead) out.push({ id: `move.${lead}${key === "Observe.MovesFast" ? ".fast" : ""}`, words: {}, also: ways.filter((w) => w !== lead) });
        continue;
      }
      if (PLAIN[key] === "gifts") {
        // A gift that changes how the fight goes is told as what it does; the rest stay a list of names.
        const names = String(p.data.list ?? "").split(/,\s*/).filter(Boolean), rest = [];
        for (const nm of names) { const hit = TRAITS.find(([, re]) => re.test(nm)); if (hit && !out.some((f) => f.id === hit[0])) out.push({ id: hit[0], words: {} }); else if (!hit) rest.push(nm); }
        if (rest.length) out.push({ id: "gifts", words: { ...p.data, list: rest.join(", ") } });
        continue;
      }
      if (PLAIN[key]) out.push({ id: PLAIN[key], words: p.data });
      else out.push({ key: p.key, words: p.data });
    }
    const order = new Map(L.VOICE_FACTS.map((f, i) => [f.id, i]));
    return out.map((f, i) => ({ f, i })).sort((a, b) => (order.get(a.f.id) ?? 999) - (order.get(b.f.id) ?? 999) || a.i - b.i).map((x) => x.f);
  };

  // ---- the telling ----
  const seedOf = (s) => { let n = 0; for (const ch of String(s)) n = (n * 31 + ch.codePointAt(0)) % 100003; return n; };
  // A list of names ends in "and" ("Pack Tactics and Keen Smell"), so two lists in one sentence never run together.
  const andList = (x) => { const parts = String(x).split(/,\s*/).filter(Boolean); return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : String(x); };
  const fill = (line, words) => String(line ?? "").replace(/\{(\w+)\}/g, (m, k) => (words[k] !== undefined && words[k] !== null && String(words[k]) !== "" ? (k === "list" ? andList(words[k]) : String(words[k])) : m));
  /**
   * What a Size Up sees, told (0.168.0): the facts woven two to a sentence within their group (a lead line, then a tail
   * line joined to it), in the bank's voice, with the kind's words. A fact the bank has no line for is skipped and counted
   * in `missed`; a plain fact is said as it was. The same seed tells the same creature the same way.
   * @returns {{lines: string[], missed: string[]}}
   */
  // 1.56.0: the words a line says, cut to their stems ("strikes", "striking" and "strike" are one), less the small ones.
  const STOP_STEMS = new Set("about after again against alway among anyth before being below beyond cannot could each eithe enoug every first other itsel might never quite rathe since still their there these thing those thoug throu under until where which while whole would yours".split(" "));
  L.voiceStems = (x) => [...new Set((String(x ?? "").replace(/\{\w+\}/g, " ").toLowerCase().match(/[a-z]{5,}/g) ?? []).map((w) => w.replace(/(?:ing|ed|es|e|s)$/, "").slice(0, 5)).filter((w) => w.length >= 4 && !STOP_STEMS.has(w)))];
  /** 1.56.0: how a sentence opens, with "It" and "Its" one way. */
  L.voiceStart = (x) => { const w = (String(x ?? "").match(/^[A-Za-z']+/)?.[0] ?? "").toLowerCase(); return w === "its" ? "it" : w; };
  /** 1.56.0: words for the creature's own kind and element, which its read does not say: a wolf is not "like a wolf". */
  const ELEMENTS = [
    [/\b(?:frost|ice|icy|winter|snow|cold|rime|glacial|frozen)\b/i, "frost|frosts|frosty|ice|icy|winter|winters|snow|snows|cold|rime|frozen|glacier"],
    [/\b(?:fire|flame|flaming|magma|ember|salamander|hell ?hound|efreeti|phoenix|burning)\b/i, "fire|fires|flame|flames|ember|embers|burning|blaze|blazing|fiery|forge|forges"],
    [/\b(?:water|sea|tide|marid|kraken|merrow|sahuagin)\b/i, "tide|tides|wave|waves|sea|seas"],
    [/\b(?:stone|rock|earth|granite|gargoyle|galeb)\b/i, "stone|stones|rock|rocks|granite"]
  ];
  L.voiceNameClash = (name) => {
    const words = String(name ?? "").toLowerCase().match(/[a-z]+/g) ?? [];
    const noun = words.at(-1) ?? "", forms = [];
    if (noun.length >= 3) forms.push(noun, `${noun}s`, `${noun}es`, ...(noun.endsWith("f") ? [`${noun.slice(0, -1)}ves`] : []), ...(noun.endsWith("y") ? [`${noun.slice(0, -1)}ies`] : []));
    for (const [re, list] of ELEMENTS) if (re.test(String(name ?? ""))) forms.push(...list.split("|"));
    return forms.length ? new RegExp(`\\b(?:${[...new Set(forms)].join("|")})\\b`, "i") : null;
  };
  L.voicedRead = (facts = [], { bank = null, voice = "plain", kind = "other", seed = "", plain = (f) => f.plain ?? "", band = undefined, moment = null, opener = [], fight = false, brief = false, used = null, coat = null, wingless = false, ghost = false, bloodless = false, world = null, name = "" } = {}) => {
    const v = (typeof voice === "object" && voice ? voice : null) ?? bank?.voices?.[voice] ?? bank?.voices?.plain ?? {};
    // 1.47.0: a creature's own coat (a wolf's fur, an eagle's feathers) over its kind's words.
    const kw = { ...(bank?.kinds?.[kind]?.words ?? bank?.kinds?.other?.words ?? {}), ...(coat ?? {}) };
    const words = Object.fromEntries(L.VOICE_WORDS.map((w) => { const list = kw[w] ?? []; return [w, list.length ? list[seedOf(`${seed}|${w}`) % list.length] : w]; }));
    // 1.47.0: a fresh telling every read. `used` holds the lines heard this session: one not heard yet is taken first, and
    // after a sentence that opened on "It", one that does not (`avoidIt`), so a read does not drone.
    // 1.54.2: a voice's motif (the Skald's ravens, Norns, threads and runes) is told once a read, while other lines remain.
    let motif = null, motifs = 0;
    const vid = typeof voice === "string" ? voice : null;
    try { motif = vid && typeof bank?.motifs?.[vid] === "string" && bank.motifs[vid] ? new RegExp(bank.motifs[vid], "i") : null; } catch { motif = null; }
    // 1.54.2: lines a campaign says its own way (the Scholar names Candlekeep and Sigil; in Barovia he cites Van Richten instead).
    const local = vid && world && bank?.places?.[vid]?.[world] && typeof bank.places[vid][world] === "object" ? bank.places[vid][world] : null;
    // 1.56.0: a line that names the creature's own kind ("like a wolf among sheep" of a wolf) or its element (winter of a frost
    // giant, embers of a fire elemental) is passed over; so, last of all, is a sentence that opens as one already said did,
    // and a line that says a word this read has said ("strikes ... strikes").
    const clash = L.voiceNameClash(name);
    const starts = new Set(), said = new Set();
    const choose = (list, salt, { avoidIt = false, fits = null, avoid = null, prefer = null, opens = false, mine = false } = {}) => {
      if (fits) list = (list ?? []).filter(fits);
      if (!list?.length) return "";
      // Before the night's freshness: a line heard earlier is better than a wolf "like a wolf".
      if (clash && !mine) { const ok = list.filter((x) => !clash.test(x)); if (ok.length) list = ok; }
      // A sentence opening the way one already said did is set aside before the night's freshness too (1.57.0).
      if (opens && starts.size) { const other = list.filter((x) => !String(x).split(/(?<=[.!?])\s+/).some((part) => starts.has(L.voiceStart(part)))); if (other.length) list = other; }
      let pool = used ? list.filter((x) => !used.has(x)) : list;
      if (!pool.length) pool = list;
      if (motif && motifs > 0) { const other = pool.filter((x) => !motif.test(x)); if (other.length) pool = other; }
      if (avoidIt) { const other = pool.filter((x) => !/^It\b/.test(x)); if (other.length) pool = other; }
      if (avoid) { const other = pool.filter((x) => !avoid(x)); if (other.length) pool = other; }
      if (prefer) { const best = pool.filter(prefer); if (best.length) pool = best; }
      
      if (said.size) { const other = pool.filter((x) => !L.voiceStems(x).some((w) => said.has(w))); if (other.length) pool = other; }
      const x = pool[seedOf(`${seed}|${salt}`) % pool.length];
      used?.add?.(x);
      if (motif?.test(x)) motifs++;
      if (opens) for (const part of String(x).split(/(?<=[.!?])\s+/)) starts.add(L.voiceStart(part));
      for (const w of L.voiceStems(x)) said.add(w);
      return typeof local?.[x] === "string" && local[x] ? local[x] : x;
    };
    const opensIt = (x) => /^It\b/.test(String(x ?? ""));
    // 1.48.2: a wingless flier's flight is told without wings while the voice has such a line.
    // 1.48.3: a ghost's armour from the voice's _ghost lines, unless the GM wrote that heading in a voice of their own.
    const linesOf = (id, part) => { if (ghost && !v[id]?.own && v._ghost?.[id]?.[part]?.length) return v._ghost[id][part]; const all = v[id]?.[part] ?? [];
      if (bloodless && HURT.has(id)) { const dry = all.filter((x) => !L.VOICE_BLOOD.test(x)); return dry.length ? dry : all; } if (!wingless || !/^move\.fly\b/.test(id)) return all; const bare = all.filter((x) => !L.VOICE_WINGED.test(x)); return bare.length ? bare : all; };
    // 1.54.2: a creature in its own fur, feathers, scales or shell is not told as wearing armour while the voice has another line.
    const natural = !ghost && (kind === "beast" || NATURAL_COATS.has(coat));
    // 1.56.0: no legs on a ghost or an ooze, no gasping from what does not breathe, no skin on a ghost or a skeleton.
    const body = L.voiceBodyOf(coat), limbless = ghost || body.limbless, skinless = ghost || body.skinless;
    const breathless = bloodless || kind === "undead";
    const unfit = (id, x) => (natural && /^armour\./.test(id) && L.VOICE_WORN.test(x)) || (limbless && L.VOICE_LIMBS.test(x))
      || (breathless && id !== "trait.breath" && L.VOICE_BREATH.test(x)) || (skinless && L.VOICE_SKIN.test(x));
    // A line that does not fit the body is set aside before any other choice (a line heard earlier is better than legs on a
    // ghost); only when every line of the part misfits is one said anyway.
    const pick = (id, part, salt, opts = {}) => {
      const all = linesOf(id, part), fit = all.filter((x) => !unfit(id, x));
      return choose(fit.length ? fit : all, `${id}|${part}|${salt}`, opts);
    };
    // Before the facts (0.169.0): how sure the reader is (by the roll's band; never in a fight), the creature's own opening
    // line from the book, and the moment it stands in. 1.47.0: a Brief voice says the facts alone, without them.
    const one = (list, salt) => choose(list, salt, { opens: true });
    const sure = !fight && !brief && band !== undefined ? fill(one(v._certain?.[band ?? "none"], "certain"), words) : "";
    // The book's own opening line for this creature may name it ("the wolf pads out of the snow").
    const open = !fight && !brief ? fill(choose(opener, "opener", { opens: true, mine: true }), words) : "";
    // 0.184.0 : a beast, the undead, a made thing and a spirit each meet the moment in their own way.
    const now = moment && !brief ? fill(one(v._momentKind?.[kind]?.[moment]?.length ? v._momentKind[kind][moment] : v._moment?.[moment], `moment|${moment}`), words) : "";
    const lines = [], missed = [], spare = [];
    let prev = fight ? "" : (now || open || sure);
    const groups = new Map();
    for (const f of facts) {
      if (!f.id) { spare.push(plain(f)); continue; }
      const g = FACT.get(f.id)?.group ?? "watch";
      groups.set(g, [...(groups.get(g) ?? []), f]);
    }
    for (const g of ["comes", "watch", "state", "open"]) {
      // Only what the bank has words for; then two to a sentence, the second joined to the first.
      const list = (groups.get(g) ?? []).filter((f) => { const has = (v[f.id]?.lead ?? []).length > 0; if (!has) missed.push(f.id); return has; });
      for (let i = 0; i < list.length; i += 2) {
        const a = list[i], b = list[i + 1];
        // 1.54.2: a threat paired with an opening takes a lead that leaves room for the contrast (not one ending on "you").
        const wants = !!b && !v[a.id]?.own && (L.VOICE_TONE[a.id] ?? 0) * (L.VOICE_TONE[b.id] ?? 0) === -1;
        const lead = fill(pick(a.id, "lead", i, { opens: true, avoidIt: opensIt(prev), avoid: wants ? (x) => L.leadEndsOnYou(x) || /\b(?:though|although|yet|but)\b/i.test(x) : null }), { ...words, ...a.words });
        // A voice of the GM's own (1.47.0) writes whole sentences: they stand alone, never joined to another's tail.
        // 1.48.1: only a tail that fits this lead and this pair; a threat set against an opening is said as a contrast when
        // the voice has one. With none that fits, the second fact gets a sentence of its own.
        // A lead that already turned on "though" or "while" is not followed by a tail that turns on it again.
        const turned = /\b(?:though|although|yet|but)\b/i.test(lead), whiled = /\bwhile\b/i.test(lead);
        // 1.49.0: a lead that already ran on with ", and" takes no second "and"; one ending on "you" takes no contrast joined to it.
        const anded = /,\s+and\b/i.test(lead), aboutYou = L.leadEndsOnYou(lead);
        const against = !turned && (L.VOICE_TONE[a.id] ?? 0) * (L.VOICE_TONE[b?.id] ?? 0) === -1;
        const told = b && !v[a.id]?.own ? fill(pick(b.id, "tail", i, {
          fits: (x) => L.tailFits(x, { lead, a: a.id, b: b.id }),
          // 1.54.2: no contrast after a lead that ends on the reader ("...; you would not have noticed"); it was said apart as "Yet ...".
          avoid: (x) => ((turned || aboutYou) && TAIL_CONTRAST.test(x)) || (whiled && /^while\b/.test(x)) || (anded && /^and\b/.test(x)),
          prefer: against && !aboutYou ? (x) => TAIL_CONTRAST.test(x) : null
        }), { ...words, ...b.words }) : "";
        const tail = whiled ? told.replace(/^while\b/, "and") : told;
        // Too long woven, or joined where it would not read: the second fact is said apart.
        const long = !!tail && wordsIn(lead) + wordsIn(tail) > L.WOVEN_MAX_WORDS;
        const apart = !!tail && !long && anded && /^and\b/.test(tail) ? L.sayApart(lead, tail) : null;
        if (apart) { lines.push(apart); prev = apart; continue; }
        if (b && (!tail || long || (anded && /^and\b/.test(tail)) || (aboutYou && TAIL_CONTRAST.test(tail)))) { const second = fill(pick(b.id, "lead", i, { opens: true, avoidIt: opensIt(lead) }), { ...words, ...b.words }); lines.push(lead, second); prev = second; continue; }
        const said = tail ? L.weave(lead, tail) : lead;
        lines.push(said); prev = said;
      }
    }
    // A fight's read keeps one line (L.shortRead), so there the facts come before the moment.
    const read = { lines: (fight ? [...lines, now, ...spare] : [sure, open, now, ...lines, ...spare]).filter(Boolean), missed };
    return Object.defineProperty(read, "sure", { value: fight ? "" : sure });
  };

  // ---- the voice library (1.47.0, the owner's "a setting for each of the voices ... more dynamic", look B, and "a library
  // that can be prosed from": looks 2 and 3) ----
  /** How often a voice tells a Size Up, and its weight in the draw; how much it says. */
  L.SIZEUP_OFTEN = Object.freeze({ off: 0, some: 1, often: 3 });
  L.SIZEUP_MUCH = Object.freeze(["brief", "full"]);
  /** The key a voice of the GM's own is drawn by. */
  L.ownSizeUpKey = (id) => `own:${String(id ?? "").replace(/[^a-z0-9-]/gi, "")}`;
  /**
   * Each voice's row as this world set it: { often, much }. With nothing set, the campaign's voice alone tells every Size Up,
   * in full, as before. Once the GM sets one row the window saves them all, so a voice not saved is off.
   */
  L.sizeUpRows = (saved = {}, { ids = L.VOICES, campaign = "plain" } = {}) => {
    const set = saved && typeof saved === "object" && Object.keys(saved).length > 0;
    return Object.fromEntries(ids.map((id) => {
      if (!set) return [id, { often: id === campaign ? "often" : "off", much: "full" }];
      const r = saved[id] ?? {};
      return [id, { often: r.often in L.SIZEUP_OFTEN ? r.often : "off", much: L.SIZEUP_MUCH.includes(r.much) ? r.much : "full" }];
    }));
  };
  /** Whether the rows differ from the campaign's voice alone. */
  L.sizeUpMixed = (rows = {}) => Object.values(rows).filter((r) => (L.SIZEUP_OFTEN[r?.often] ?? 0) > 0).length > 1;
  /** The voice that tells this read, drawn by weight from those switched on (`roll` in [0, 1)); null when every one is off. */
  L.pickSizeUpVoice = (rows = {}, roll = Math.random()) => {
    const on = Object.entries(rows).map(([id, r]) => [id, L.SIZEUP_OFTEN[r?.often] ?? 0]).filter(([, w]) => w > 0);
    const total = on.reduce((n, [, w]) => n + w, 0);
    if (!total) return null;
    let at = Math.min(Math.max(Number(roll) || 0, 0), 0.999999) * total;
    for (const [id, w] of on) { if (at < w) return id; at -= w; }
    return on.at(-1)[0];
  };

  /**
   * A creature's coat (1.47.0): its kind lends a beast "glossy plumage" or a "scaled hide" at random, so a wolf could be told in
   * feathers. Known by its name (a wolf has fur, an eagle feathers, a spider a shell), then for a beast by how it moves (a
   * swimmer that barely walks is slick, a flier feathered). The words that replace its kind's, or null.
   */
  const COATS = {
    fur: { hide: ["matted pelt", "thick coat", "coarse fur", "shaggy pelt", "bristling fur"], maw: ["bared teeth", "snapping jaws", "long fangs", "wide jaws"] },
    feathers: { hide: ["glossy plumage", "ruffled plumage", "dark plumage", "barred plumage"], maw: ["hooked beak", "cruel beak", "curved beak"], tread: ["taloned stride", "raking step", "hopping gait"] },
    scales: { hide: ["scaled hide", "hard scaly hide", "ridged scale-coat", "horned scaly hide"], maw: ["snapping jaws", "wide jaws", "needle teeth"] },
    shell: { hide: ["hard shell", "chitin shell", "jointed shell", "armoured carapace"], maw: ["clicking mandibles", "hooked mandibles", "dripping mandibles"], tread: ["skittering gait", "jointed stride", "scuttling gait"] },
    slick: { hide: ["slick skin", "wet hide", "smooth grey skin", "cold slick hide"], maw: ["gaping mouth", "rows of teeth", "wide jaws"], tread: ["sweeping tail", "powerful stroke", "sinuous glide"] },
    hide: { hide: ["thick hide", "tough hide", "rough coat", "heavy hide"], maw: ["bared teeth", "snapping jaws", "wide jaws"] },
    bone: { hide: ["bone frame", "yellowed frame", "bleached frame", "bony frame"], frame: ["fleshless", "bony", "rattling", "bare-boned"], eyes: ["empty sockets", "dim sockets", "hollow sockets"], maw: ["grinning jaw", "bare teeth", "lipless grin"], tread: ["rattling step", "clattering stride", "stiff gait"] },
    ghost: { hide: ["tattered shroud", "smoky form", "shadowy shape", "misty shroud", "drifting shroud"], tread: ["silent glide", "soundless drift", "drifting glide"], maw: ["hollow mouth", "wailing mouth", "gaping mouth"] },
    // 1.56.0: an ooze is a mass that slides, with no legs or skin of a beast's.
    ooze: { hide: ["quivering mass", "slick membrane", "glistening bulk", "rippling body"], frame: ["shapeless", "quivering", "sagging", "glistening"], eyes: ["no eyes at all", "a blind surface", "a shiver of sense"], maw: ["engulfing folds", "dissolving bulk", "sucking folds"], tread: ["slow slide", "creeping ooze", "rippling crawl"] }
  };
  /** 1.56.0: an ooze, a pudding, a jelly, a slime or a gelatinous cube, by its kind or its name. */
  const OOZE_NAME = /\b(?:oozes?|puddings?|jell(?:y|ies)|slimes?|gelatinous|cubes?)\b/i;
  const NATURAL_COATS = new Set([COATS.fur, COATS.feathers, COATS.scales, COATS.shell, COATS.slick, COATS.hide, COATS.ooze]);
  /** 1.56.0: the coats with no legs to stand on, no lungs, or no skin (see L.VOICE_LIMBS). */
  L.voiceBodyOf = (coat) => ({ limbless: coat === COATS.ghost || coat === COATS.ooze, skinless: coat === COATS.ghost || coat === COATS.bone || coat === COATS.ooze });
  /** 1.54.2: the undead that are bare bone (a skeleton, a dracolich, a flameskull) wear no skin. */
  const BONE_NAME = /\b(?:skeletons?|skeletal|bones?|boneclaws?|dracoliche?s?|demiliche?s?|flameskulls?|skulls?)\b/i;
  /** The ghost's coat (1.48.3): a shroud and a glide, for any kind. */
  L.ghostCoat = () => COATS.ghost;
  const COAT_NAMES = [
    ["fur", /\b(owlbear|wolf|wolves|worg|bear|boar|cat|lion|tiger|panther|leopard|lynx|cougar|ape|baboon|rat|bat|dog|mastiff|jackal|hyena|badger|weasel|wolverine|fox|rabbit|hare|elk|deer|stag|moose|horse|pony|mule|camel|goat|ram|ox|cow|bull|bison|yak|mammoth|mastodon|otter|beaver|squirrel|mouse|mole|skunk|yeti|hound|sabre|saber|displacer)s?\b/i],
    ["feathers", /\b(eagle|hawk|owl|raven|crow|vulture|bird|roc|falcon|parrot|gull|albatross|penguin|goose|swan|heron|axe beak|cockatrice|griffon|hippogriff|peryton)s?\b/i],
    ["shell", /\b(spider|scorpion|crab|beetle|wasp|bee|centipede|insect|tick|ant|lobster|turtle|tortoise|dragonfly|mantis|ankheg|locust|hornet|roach|umber hulk|bulette)s?\b/i],
    ["scales", /\b(snake|serpent|viper|python|adder|cobra|lizard|crocodile|alligator|constrictor|iguana|gecko|basilisk|behir|hydra|\w*saurus|triceratops|pteranodon|deinonychus|velociraptor)s?\b/i],
    ["slick", /\b(shark|fish|eel|frog|toad|octopus|squid|whale|dolphin|seal|orca|quipper|piranha|jellyfish|ray|kraken|salmon|catfish|newt|leech|slug)s?\b/i],
    ["hide", /\b(elephant|rhinoceros|rhino|hippopotamus|hippo|boar)s?\b/i]
  ];
  L.voiceCoat = ({ name = "", kind = "other", fly = 0, swim = 0, walk = 30, type = "" } = {}) => {
    if (/^ooze\b/i.test(String(type ?? "").trim()) || (kind !== "undead" && OOZE_NAME.test(String(name ?? "")))) return COATS.ooze;
    if (kind === "undead") return BONE_NAME.test(String(name ?? "")) ? COATS.bone : null;
    if (kind !== "beast" && kind !== "monstrosity") return null;
    const hit = COAT_NAMES.find(([, re]) => re.test(String(name ?? "")));
    if (hit) return COATS[hit[0]];
    if (kind !== "beast") return null;
    if (Number(swim) > 0 && Number(walk) <= 10) return COATS.slick;
    if (Number(fly) > 0) return COATS.feathers;
    return COATS.hide;
  };

  /**
   * The headings a voice of the GM's own is written under (1.47.0), each to what it tells: a fact, the opening ("_certain",
   * every band), or a moment. Several words may name one heading ("Big" is Large). `needs` are the words a line must carry.
   */
  L.SIZEUP_HEADINGS = Object.freeze([
    { label: "Opening", to: "_certain", say: ["opening", "first words"] },
    { label: "Tiny", to: "size.tiny" }, { label: "Small", to: "size.small" }, { label: "Large", to: "size.large", say: ["big"] },
    { label: "Huge", to: "size.huge" }, { label: "Gargantuan", to: "size.gargantuan" },
    { label: "A few of its kind", to: "pack.few", say: ["a few", "few of its kind"] }, { label: "Many of its kind", to: "pack.many", say: ["many", "a pack"] },
    ...["walks", "flies", "swims", "burrows", "climbs"].flatMap((w) => [
      { label: w[0].toUpperCase() + w.slice(1), to: `move.${w === "flies" ? "fly" : w.replace(/s$/, "")}` },
      { label: `${w[0].toUpperCase() + w.slice(1)} fast`, to: `move.${w === "flies" ? "fly" : w.replace(/s$/, "")}.fast` }]),
    { label: "Light armour", to: "armour.light", say: ["light armor", "unarmoured", "unarmored"] }, { label: "Armoured", to: "armour.medium", say: ["armored", "medium armour", "medium armor"] },
    { label: "Heavy armour", to: "armour.heavy", say: ["heavy armor"] },
    { label: "Fights with", to: "fights" }, { label: "Gifts", to: "gifts" }, { label: "Spells", to: "spells" },
    { label: "Breath", to: "trait.breath" }, { label: "Regenerates", to: "trait.regen" }, { label: "Pack tactics", to: "trait.packtactics" }, { label: "Magic resistance", to: "trait.magicres" },
    { label: "Incorporeal", to: "trait.incorporeal", say: ["passes through walls", "incorporeal movement"] }, { label: "Flyby", to: "trait.flyby", say: ["fly by", "hit and away"] },
    { label: "Sneak attack", to: "trait.sneak", say: ["sneak attack"] }, { label: "Climbs walls", to: "trait.climb", say: ["spider climb"] }, { label: "Keen senses", to: "trait.keen", say: ["keen smell", "keen hearing", "keen sight"] }, { label: "False appearance", to: "trait.disguise", say: ["looks like an object"] }, { label: "Charge", to: "trait.charge", say: ["pounce", "charges"] }, { label: "Parry", to: "trait.parry", say: ["parries"] }, { label: "Frightful", to: "trait.fear", say: ["frightful presence", "horrifying"] }, { label: "Shapechanger", to: "trait.shape", say: ["changes shape", "change shape"] }, { label: "Fey ancestry", to: "trait.feyanc", say: ["cannot be charmed"] }, { label: "Amphibious", to: "trait.amphibious", say: ["breathes water"] },
    { label: "Truesight", to: "truesight" }, { label: "Blindsight", to: "blindsight" }, { label: "Sees in the dark", to: "dark", say: ["darkvision"] },
    { label: "Unhurt", to: "hale", say: ["hale", "unharmed"] }, { label: "Bloodied", to: "bloodied", say: ["hurt", "wounded"] }, { label: "Near death", to: "neardeath" },
    { label: "Weak to", to: "weak" }, { label: "Flaw", to: "frailty", say: ["flaws", "frailty"] }, { label: "Shrugs off", to: "resists", say: ["resists"] }, { label: "Ignores", to: "ignores", say: ["immune to"] },
    { label: "Weakest save", to: "weaksave" }, { label: "Feeble", to: "feeble" }, { label: "Slow", to: "slow" }, { label: "Blind in the dark", to: "nodark" },
    { label: "Thin guard", to: "thinguard" }, { label: "Legendary resistance", to: "legres" }, { label: "Resistance spent", to: "legresspent", say: ["legendary resistance spent"] },
    ...L.VOICE_MOMENTS.map((m) => ({ label: { kinfallen: "Its kin fallen", body: "A body nearby", rain: "Rain", snow: "Snow", fog: "Fog", night: "Night" }[m], to: `_moment.${m}` }))
  ].map((h) => Object.freeze({ ...h, needs: FACT.get(h.to)?.needs ?? [] })));
  const headingKey = (x) => String(x ?? "").toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  const HEADING_OF = new Map(L.SIZEUP_HEADINGS.flatMap((h) => [h.label, ...(h.say ?? [])].map((w) => [headingKey(w), h])));
  /** The heading a line names ("# Flies fast", "## big"), or null. */
  L.sizeUpHeading = (text) => HEADING_OF.get(headingKey(text)) ?? null;
  const BASE_OF = new Map([["plain", "plain"], ["the skald", "norse"], ["skald", "norse"], ["norse", "norse"], ["van richten", "gothic"], ["gothic", "gothic"], ["the wandering scholar", "sage"], ["wandering scholar", "sage"], ["scholar", "sage"], ["sage", "sage"], ["vecna", "vecna"]]);
  /**
   * A voice of the GM's own read from prose (1.47.0): "Name:" and "Built on:" lines, then a heading for each thing it tells and
   * a line (or several) under it, each a sentence. What it leaves out the voice it is built on says. Returns { name, base,
   * lines: { heading's `to`: [lines] }, problems: [{ line, reason }] }: a line missing the word it must carry, a word in braces
   * nothing fills, or a heading it does not know, each with its line number.
   */
  L.sizeUpVoiceFromProse = (text = "") => {
    const out = { name: "", base: null, lines: {}, problems: [] };
    let at = null;
    String(text ?? "").split(/\r?\n/).forEach((raw, i) => {
      const line = raw.trim(), n = i + 1;
      if (!line) return;
      const meta = /^(name|built on)\s*:\s*(.+)$/i.exec(line.replace(/^#+\s*/, ""));
      if (meta && !at) { if (/^name/i.test(meta[1])) out.name = meta[2].trim(); else out.base = BASE_OF.get(headingKey(meta[2])) ?? null; return; }
      if (/^#+\s*/.test(line)) {
        const h = L.sizeUpHeading(line.replace(/^#+\s*/, ""));
        // Lines under a heading it does not know are left with it: the heading is the one fault told.
        at = h ?? false;
        if (!h) out.problems.push({ line: n, reason: "heading", heading: line.replace(/^#+\s*/, "") });
        return;
      }
      if (at === false) return;
      if (!at) { out.problems.push({ line: n, reason: "noHeading" }); return; }
      let x = line.replace(/^[-*]\s+/, "").replace(/\s*[\u2014\u2013]\s*/g, ", ");
      x = x[0].toUpperCase() + x.slice(1);
      if (!/[.!?]["']?$/.test(x)) x += ".";
      for (const m of x.matchAll(/\{(\w+)\}/g)) if (![...L.VOICE_WORDS, ...at.needs].includes(m[1])) out.problems.push({ line: n, reason: "word", word: m[1] });
      for (const w of at.needs) if (!x.includes(`{${w}}`)) out.problems.push({ line: n, reason: "needs", word: w, heading: at.label });
      (out.lines[at.to] ??= []).push(x);
    });
    return out;
  };
  /** How many headings a voice has written, of all there are. */
  L.sizeUpWritten = (read) => ({ written: L.SIZEUP_HEADINGS.filter((h) => (read?.lines?.[h.to] ?? []).length).length, of: L.SIZEUP_HEADINGS.length });
  /**
   * A voice of the GM's own as a bank voice (1.47.0): the voice it is built on, with its own lines over it. Its own lines are
   * whole sentences (`own`, never joined to a tail); its opening stands for every band; its moments over the base's.
   */
  L.ownSizeUpVoice = (own = {}, bank = null) => {
    const read = L.sizeUpVoiceFromProse(own?.prose ?? "");
    const base = bank?.voices?.[own?.base] ?? bank?.voices?.plain ?? {};
    const v = { ...base, _moment: { ...(base._moment ?? {}) }, _momentKind: JSON.parse(JSON.stringify(base._momentKind ?? {})) };
    for (const [to, list] of Object.entries(read.lines)) {
      if (to === "_certain") v._certain = Object.fromEntries(L.VOICE_CERTAIN.map((b) => [b, list]));
      else if (to.startsWith("_moment.")) { const m = to.slice(8); v._moment[m] = list; for (const k of Object.keys(v._momentKind)) delete v._momentKind[k][m]; }
      else v[to] = { lead: list, tail: [], own: true };
    }
    return v;
  };
  /** A voice written back as prose under its headings (1.47.0): to download, or to start a new one from a copy. */
  L.sizeUpVoiceToProse = (v = {}, { name = "", base = "" } = {}) => {
    const out = [];
    if (name) out.push(`Name: ${name}`);
    if (base) out.push(`Built on: ${base}`);
    for (const h of L.SIZEUP_HEADINGS) {
      const list = h.to === "_certain" ? [...new Set(Object.values(v._certain ?? {}).flat())] : h.to.startsWith("_moment.") ? (v._moment?.[h.to.slice(8)] ?? []) : (v[h.to]?.lead ?? []);
      if (!list.length) continue;
      out.push("", `# ${h.label}`, ...list);
    }
    return `${out.join("\n").trim()}\n`;
  };

  /** A voice's prose to start a new one from: its name left for the GM to give (or `name`), the rest as it was. */
  L.sizeUpCopyText = (prose = "", name = "") => {
    const body = String(prose ?? "").split(/\r?\n/).filter((l) => !/^#*\s*name\s*:/i.test(l)).join("\n").trim();
    return name ? `Name: ${name}\n${body}\n` : `${body}\n`;
  };

  /**
   * A line bank held to the contract: every voice has every fact with three lead and three tail lines or more; a lead opens
   * with a capital and ends with a stop, a tail opens small (it is joined after a comma) and ends with a stop; only the
   * known words in braces, the fact's own among them; no dash, no line over 26 words, none twice; every kind has two or
   * more of each word. Returns the faults, none when it holds.
   */
  L.checkVoiceBank = (bank = {}, { need = 8, needOther = 4 } = {}) => {
    const bad = [], seen = new Set();
    const ok = new Set([...L.VOICE_WORDS, "list", "ability", "count"]);
    for (const voice of L.VOICES) for (const f of L.VOICE_FACTS) for (const part of ["lead", "tail"]) {
      const list = bank?.voices?.[voice]?.[f.id]?.[part] ?? [];
      if (list.length < need) bad.push(`${voice} ${f.id} ${part}: ${list.length} lines, ${need} needed`);
      for (const x of list) {
        const at = `${voice} ${f.id} ${part}: "${x}"`;
        if (seen.has(x)) bad.push(`${at} is written twice`); seen.add(x);
        if (!/[.!?]$/.test(x)) bad.push(`${at} has no stop`);
        if (part === "lead" && !/^[A-Z]/.test(x)) bad.push(`${at} must open with a capital`);
        if (part === "tail" && !/^[a-z]/.test(x)) bad.push(`${at} must open small: it follows a comma`);
        // 1.48.1: a tail is woven after any lead, so it may not claim the lead as its cause or its place.
        if (part === "tail" && /^(?:for|so|because|since|as|where|nor|therefore|thus|hence)\b/.test(x)) bad.push(`${at} opens on "${x.split(/\s+/)[0]}", which ties it to a lead it never sees`);
        if (/[\u2014\u2013]/.test(x)) bad.push(`${at} has a dash`);
        if (x.split(/\s+/).length > 26) bad.push(`${at} is over 26 words`);
        for (const m of x.matchAll(/\{(\w+)\}/g)) if (!ok.has(m[1])) bad.push(`${at} uses {${m[1]}}`);
        // {list} may be one name or several ("fire" or "fire, cold"), so nothing may agree with it in number.
        if (/\{list\}\s+(?:is|are|was|were|has|have|does|do|stir|stirs|die|dies|make|makes|serve|serves|bite|bites|hurt|hurts)\b/i.test(x)) bad.push(`${at} has a verb agreeing with {list}`);
        if (/\{list\}/.test(x) && /\b(?:them|they|those|these|either|both|each)\b/i.test(x)) bad.push(`${at} points back at {list} with a word of number`);
        // 1.48.3: a list may be one name ("its gifts are Incorporeal Movement"), so no line counts on several.
        if (/\b(?:are|were)\s+(?:\w+\s+)?\{list\}|\{list\} all (?!day\b)|\b(?:gifts|spells|weapons|attacks) of \{list\}|\bthe (?:spells|gifts|weapons) \{list\}/i.test(x)) bad.push(`${at} reads wrong when {list} is one name`);
        if ((x.match(/\{list\}/g) ?? []).length > 1) bad.push(`${at} names {list} twice`);
        // {frame} is one word of build ("rangy"): it always stands before a noun, never alone.
        if (/\{frame\}(?! [a-z])/.test(x)) bad.push(`${at} has {frame} with no noun after it`);
        for (const n of f.needs ?? []) if (!x.includes(`{${n}}`)) bad.push(`${at} must carry {${n}}`);
        for (const w of ["list", "ability", "count"]) if (x.includes(`{${w}}`) && !(f.needs ?? []).includes(w)) bad.push(`${at} has {${w}}, which this fact never fills`);
      }
    }
    // The moments by kind (0.184.0): the same contract, for each kind that has its own.
    for (const voice of L.VOICES) for (const kind of L.MOMENT_KINDS) for (const k of L.VOICE_MOMENTS) {
      const list = bank?.voices?.[voice]?._momentKind?.[kind]?.[k] ?? [];
      if (list.length < needOther) bad.push(`${voice} _momentKind.${kind}.${k}: ${list.length} lines, ${needOther} needed`);
      for (const x of list) {
        const at = `${voice} _momentKind.${kind}.${k}: "${x}"`;
        if (seen.has(x)) bad.push(`${at} is written twice`); seen.add(x);
        if (!/^[A-Z]/.test(x) || !/[.!?]$/.test(x)) bad.push(`${at} must be a whole sentence`);
        if (/[\u2014\u2013]/.test(x)) bad.push(`${at} has a dash`);
        if (/\{frame\}(?! [a-z])/.test(x)) bad.push(`${at} has {frame} with no noun after it`);
        for (const fw of x.matchAll(/\{(\w+)\}/g)) if (!L.VOICE_WORDS.includes(fw[1])) bad.push(`${at} has {${fw[1]}}, which nothing fills`);
      }
    }
    // The moments and the band lines: whole sentences, no fact's words, four or more of each.
    for (const voice of L.VOICES) for (const [part, keys] of [["_moment", L.VOICE_MOMENTS], ["_certain", L.VOICE_CERTAIN]]) for (const k of keys) {
      const list = bank?.voices?.[voice]?.[part]?.[k] ?? [];
      if (list.length < needOther) bad.push(`${voice} ${part}.${k}: ${list.length} lines, ${needOther} needed`);
      for (const x of list) {
        const at = `${voice} ${part}.${k}: "${x}"`;
        if (seen.has(x)) bad.push(`${at} is written twice`); seen.add(x);
        if (!/^[A-Z]/.test(x) || !/[.!?]$/.test(x)) bad.push(`${at} must be a whole sentence`);
        if (/[\u2014\u2013]/.test(x)) bad.push(`${at} has a dash`);
        if (x.split(/\s+/).length > 26) bad.push(`${at} is over 26 words`);
        for (const m of x.matchAll(/\{(\w+)\}/g)) if (!L.VOICE_WORDS.includes(m[1])) bad.push(`${at} uses {${m[1]}}`);
        if (/\{frame\}(?! [a-z])/.test(x)) bad.push(`${at} has {frame} with no noun after it`);
      }
    }
    // 1.48.3: a ghost's armour lines, lead and tail, held to a fact's contract.
    for (const voice of L.VOICES) for (const id of ["armour.light", "armour.medium", "armour.heavy"]) for (const part of ["lead", "tail"]) {
      const list = bank?.voices?.[voice]?._ghost?.[id]?.[part] ?? [];
      if (list.length < needOther) bad.push(`${voice} _ghost.${id} ${part}: ${list.length} lines, ${needOther} needed`);
      for (const x of list) {
        const at = `${voice} _ghost.${id} ${part}: "${x}"`;
        if (seen.has(x)) bad.push(`${at} is written twice`); seen.add(x);
        if (!/[.!?]$/.test(x)) bad.push(`${at} has no stop`);
        if (part === "lead" && !/^[A-Z]/.test(x)) bad.push(`${at} must open with a capital`);
        if (part === "tail" && !/^[a-z]/.test(x)) bad.push(`${at} must open small: it follows a comma`);
        if (part === "tail" && /^(?:for|so|because|since|as|where|nor|therefore|thus|hence)\b/.test(x)) bad.push(`${at} opens on "${x.split(/\s+/)[0]}", which ties it to a lead it never sees`);
        if (/[\u2014\u2013]/.test(x)) bad.push(`${at} has a dash`);
        if (x.split(/\s+/).length > 26) bad.push(`${at} is over 26 words`);
        for (const m of x.matchAll(/\{(\w+)\}/g)) if (!L.VOICE_WORDS.includes(m[1])) bad.push(`${at} uses {${m[1]}}`);
      }
    }
    for (const k of L.VOICE_KINDS) for (const w of L.VOICE_WORDS) {
      const list = bank?.kinds?.[k]?.words?.[w] ?? [];
      if (list.length < 2) bad.push(`kind ${k}: {${w}} needs 2 words or more`);
      if (w === "frame") for (const x of list) if (/\s/.test(String(x).trim())) bad.push(`kind ${k}: {frame} "${x}" must be one word of build`);
    }
    return bad;
  };

  /** Opening lines for named creatures held to their rules: one or more each, whole sentences, no braces, no dash, at most 32 words. */
  L.checkOpeners = (map = {}) => {
    const bad = [];
    for (const [name, list] of Object.entries(map ?? {})) {
      if (!Array.isArray(list) || !list.length) { bad.push(`${name}: no line`); continue; }
      for (const x of list) {
        const at = `${name}: "${x}"`;
        if (!/^[A-Z"]/.test(x) || !/[.!?"]$/.test(x)) bad.push(`${at} must be a whole sentence`);
        if (/[{}\u2014\u2013]/.test(x)) bad.push(`${at} has a brace or a dash`);
        if (x.split(/\s+/).length > 32) bad.push(`${at} is over 32 words`);
      }
    }
    return bad;
  };
  /** A creature's opening lines from a book's openers, by its name as the monster book matches it (a trailing number dropped). */
  L.openerFor = (map, name) => {
    const n = L.normName?.(String(name ?? "").replace(/\s*\(?\d+\)?\s*$/, "")) ?? "";
    if (!n || !map) return [];
    for (const [k, list] of Object.entries(map)) if (L.normName(k) === n) return Array.isArray(list) ? list : [];
    return [];
  };

  /**
   * An opening line held to the creature's own sheet (0.170.0): only a plain contradiction is caught, since a book's words are
   * prose, not rules ("a huge man" may be Medium). Gargantuan words on a Medium or smaller sheet, big words on a Tiny one, the
   * creature called tiny when it is Large or more (a part of it may be: tiny forearms, tiny eyes), and wings on something that
   * neither flies, swims nor comes as a swarm. `sheet`: { size, fly, swim, swarm }. Returns the reasons, none when it fits.
   */
  const SIZE_RANK = { tiny: 0, sm: 1, small: 1, med: 2, medium: 2, lg: 3, large: 3, huge: 4, grg: 5, gargantuan: 5 };
  const PART = /^(?:ears?|eyes?|head|heads|forearms?|forelimbs?|arms?|legs?|feet|paws?|teeth|tusks?|horns?|wings?|hands?|fists?|jaws?|claws?|mouths?|nose|tongue|insects?|flies|glimmers?|blossoms?|flowers?|houses?|crossbow|blade|knife|scales?|spines?|hooks?|barbs?|flames?|sparks?|motes?|lights?)\b/i;
  const asCreature = (x, re) => [...x.matchAll(re)].some((m) => !x.slice(m.index + m[0].length).split(/[\s,]+/).filter(Boolean).slice(0, 2).some((w) => PART.test(w)));
  L.openerMisfits = (line = "", { size = null, fly = null, swim = 0, swarm = false } = {}) => {
    const x = String(line ?? ""), bad = [], rank = SIZE_RANK[String(size ?? "").toLowerCase()];
    if (rank !== undefined) {
      if (rank <= 2 && /\b(gargantuan|colossal|mountainous)\b/i.test(x)) bad.push("gargantuan words on a Medium or smaller sheet");
      if (rank === 0 && asCreature(x, /\b(huge|enormous|massive|towering|vast|hulking|immense)\b/gi)) bad.push("big words on a Tiny sheet");
      if (rank >= 3 && !swarm && asCreature(x, /\b(tiny|minute)\b/gi)) bad.push("called tiny on a Large or bigger sheet");
    }
    if (fly !== null && !(Number(fly) > 0) && !(Number(swim) > 0) && !swarm && /\b(wings?|winged|wingbeats?)\b/i.test(x)) bad.push("wings on a sheet that neither flies nor swims");
    return bad;
  };
  /** The parts of a sheet an opening line is held to. */
  L.openerSheet = (actor) => ({ size: actor?.system?.traits?.size ?? null, fly: actor ? Number(actor.system?.attributes?.movement?.fly ?? 0) || 0 : null,
    swim: Number(actor?.system?.attributes?.movement?.swim ?? 0) || 0, swarm: !!actor?.system?.details?.type?.swarm });

  // ---- in the world ----
  let mindsAt = null;
  /** 1.21.0: the fight-read nerve lines in each voice (data/fight-minds.json), read once; null when it cannot be read (the plain lines stand). */
  L.loadMindBank = () => (mindsAt ??= (async () => {
    try { const res = await globalThis.fetch(`modules/${L.ID}/data/fight-minds.json`); return res?.ok ? await res.json() : null; } catch (err) { console.warn(`${L.ID} | fight minds`, err); return null; }
  })().then((bank) => { if (!bank) mindsAt = null; return bank; }));
  /** The voice a Size Up speaks in now: the villain who tells it, else the book's voice, else the opener set (1.21.0, for the fight minds). */
  L.voiceNameNow = () => {
    const book = L.voiceNow?.() ?? null;
    const teller = L.sizeUpTeller?.(L.packById?.(L.campaignNow?.()), L.setting?.("sizeUpVillain"));
    return teller ?? L.voiceForBook?.(book, L.openerSetNow?.() ?? "plain") ?? "plain";
  };
  let bankAt = null;
  const overlayAt = new Map();
  /**
   * 1.49.0: a campaign's own lines for a voice (the Raiders Skald, from the companion module module) laid over the bank's:
   * each entry it has replaces the bank's whole, the rest stand. Pure.
   */
  L.mergeVoiceOverlay = (bank, overlay) => {
    if (!bank?.voices || !overlay?.voices) return bank;
    const voices = { ...bank.voices };
    for (const [v, entries] of Object.entries(overlay.voices)) if (voices[v] && entries && typeof entries === "object") voices[v] = { ...voices[v], ...entries };
    // 1.57.0: a campaign's own motif for a voice (the Raiders Skald's völv, ravens and bones), told once a read like the Norns.
    const motifs = overlay.motifs && typeof overlay.motifs === "object" ? { ...(bank.motifs ?? {}), ...overlay.motifs } : null;
    return motifs ? { ...bank, voices, motifs } : { ...bank, voices };
  };
  /**
   * The line bank, read once from the module's data. Null when it cannot be read: the plain lines stand, and it is asked for again
   * next time (0.175.0, audit: one failed read left the voice off for the whole session). 1.49.0: with the companion module
   * module on, the campaign's own voice lines (data/sizeup-voice-<campaign>.json there) are laid over it.
   */
  const baseBank = () => (bankAt ??= (async () => {
    try { const res = await globalThis.fetch(`modules/${L.ID}/data/sizeup-voice.json`); return res?.ok ? await res.json() : null; } catch (err) { console.warn(`${L.ID} | Size Up voice`, err); return null; }
  })().then((bank) => { if (!bank) bankAt = null; return bank; }));
  L.loadVoiceBank = async () => {
    const bank = await baseBank();
    if (!bank) return null;
    let campaign = null;
    try { campaign = L.examplesOn?.() ? L.campaignNow?.() ?? null : null; } catch { campaign = null; }
    if (!campaign || !L.EXAMPLES_DATA) return bank;
    if (!overlayAt.has(campaign)) overlayAt.set(campaign, (async () => {
      try { const res = await globalThis.fetch(`${L.EXAMPLES_DATA}/sizeup-voice-${campaign}.json`, { cache: "no-store" }); return res?.ok ? L.mergeVoiceOverlay(bank, await res.json()) : bank; } catch { return bank; }
    })());
    return overlayAt.get(campaign);
  };
  /**
   * A Size Up's lines in the voice (0.168.0): what `observeLines` and `foeContext` see, gathered again with L.voiceCapture
   * as their wording, told by L.voicedRead. `gather(t)` returns the lines for a wording; `max` keeps a fight read short (the
   * first so many facts). Null when the voice is off, the bank is missing or nothing was told, so the plain lines stand.
   */
  /**
   * What is around a creature right now (0.169.0): how many more of its kind stand within 60 feet, whether any of its kind
   * lie dead there, whether any body lies within 30 feet, the scene's weather, and whether it is dark. Never a hidden token.
   */
  L.CREATURE_NEAR_FEET = 60;
  L.creatureNow = (tokenDoc) => {
    const scene = tokenDoc?.parent ?? null, actor = tokenDoc?.actor ?? null;
    const size = Number(scene?.grid?.size ?? 100) || 100, per = Number(scene?.grid?.distance ?? 5) || 5;
    const mid = (d) => ({ x: Number(d.x ?? 0) + (Number(d.width ?? 1) * size) / 2, y: Number(d.y ?? 0) + (Number(d.height ?? 1) * size) / 2 });
    const feet = (a, b) => (Math.hypot(mid(a).x - mid(b).x, mid(a).y - mid(b).y) / size) * per;
    const kin = (d) => d.actor && (d.actorId === tokenDoc?.actorId || L.normName(String(d.actor.name ?? "")) === L.normName(String(actor?.name ?? "")));
    const near = (scene?.tokens?.contents ?? []).filter((d) => d.id !== tokenDoc?.id && !d.hidden && d.actor);
    const others = near.filter((d) => kin(d) && !L.isBody?.(d.actor) && feet(d, tokenDoc) <= L.CREATURE_NEAR_FEET).length;
    const kinFallen = near.some((d) => kin(d) && L.isBody?.(d.actor) && feet(d, tokenDoc) <= L.CREATURE_NEAR_FEET);
    const body = near.some((d) => L.isBody?.(d.actor) && feet(d, tokenDoc) <= 30);
    const dark = Number(scene?.environment?.darknessLevel ?? scene?.darkness ?? 0) >= 0.5;
    return { extra: [L.voiceSizeFact(actor?.system?.traits?.size), L.voicePackFact(others)].filter(Boolean),
      moment: L.voiceMoment({ kinFallen, body, weather: scene?.weather ?? null, night: dark }) };
  };
  const openersAt = new Map();
  /** A monster book's opening lines (0.169.0): the module's, with the companion module' own creatures over them when it is on. */
  L.loadOpeners = (book) => {
    if (!book || !/^[a-z]+$/.test(book)) return Promise.resolve({});
    // A file that is not there (404) is none; a read that failed is asked for again next time (0.175.0, audit).
    if (!openersAt.has(book)) openersAt.set(book, (async () => {
      let failed = false;
      const get = async (url) => { try { const res = await globalThis.fetch(url, { cache: "no-store" }); if (res?.ok) return await res.json(); if (!(res?.status >= 400 && res.status < 500)) failed = true; return {}; } catch { failed = true; return {}; } };
      const out = { ...(await get(`modules/${L.ID}/data/sizeup-openers-${book}.json`)), ...(L.EXAMPLES_DATA ? await get(`${L.EXAMPLES_DATA}/sizeup-openers-${book}.json`) : {}) };
      if (failed) openersAt.delete(book);
      return out;
    })());
    return openersAt.get(book);
  };
  /**
   * `extra`: the facts the stat block gives that the plain read never told (its size, how many of its kind are with it);
   * `moment` the moment's key; `band` the roll's band, or null for a roll that earned nothing; `fight` keeps it short.
   */
  /**
   * Whether a creature's book opener would tell what it truly is (0.175.0, audit): a masked face, or a token going by another name
   * than its stat block's ("Old Mother" on a Night Hag), keeps it. A plain number on a token ("Wolf 3", "Wolf (2)") is no disguise.
   */
  L.openerDisguised = ({ masked = false, tokenName = null, actorName = "" } = {}) => {
    if (masked) return true;
    if (tokenName === null || tokenName === undefined) return false;
    const base = (n) => L.normName(String(n ?? "").trim().replace(/\s*\(\d+\)$/, "").replace(/\s+\d+$/, ""));
    return base(tokenName) !== base(actorName);
  };
  /**
   * The voice this read is told in (1.47.0): drawn from the library's rows, else the campaign's voice as before. { id (a bank
   * voice or own:<id>), much, minds (the bank voice the fight's nerve lines speak in), mixed (more than one voice is on, so the
   * card names its teller), name (who tells it) }. Null when no voice is on: the plain lines stand.
   */
  L.sizeUpOwnVoices = () => [...(L.setting?.("sizeUpOwnVoices") ?? [])].filter((v) => v?.id && v?.name);
  L.sizeUpVoiceIds = () => [...L.VOICES, ...L.sizeUpOwnVoices().map((v) => L.ownSizeUpKey(v.id))];
  L.sizeUpRowsNow = () => L.sizeUpRows(L.setting?.("sizeUpVoices") ?? {}, { ids: L.sizeUpVoiceIds(), campaign: L.voiceNameNow() });
  L.sizeUpVoiceName = (id, t = (k) => k) => (String(id).startsWith("own:") ? (L.sizeUpOwnVoices().find((v) => L.ownSizeUpKey(v.id) === id)?.name ?? id.slice(4)) : t(`LOREKEEPER.SizeLib.${id}`));
  L.sizeUpVoiceForRead = ({ roll = Math.random(), only = null } = {}) => {
    if (L.setting?.("sizeUpVoice") === false) return null;
    const rows = L.sizeUpRowsNow();
    const id = only ?? L.pickSizeUpVoice(rows, roll);
    if (!id) return null;
    const own = String(id).startsWith("own:") ? L.sizeUpOwnVoices().find((v) => L.ownSizeUpKey(v.id) === id) : null;
    if (String(id).startsWith("own:") && !own) return null;
    return { id, own, much: rows[id]?.much ?? "full", minds: own ? (L.VOICES.includes(own.base) ? own.base : "plain") : id, mixed: L.sizeUpMixed(rows) || !!own };
  };
  /** What this session has heard (1.47.0): the lines told, and how often each creature was read, so the next telling is new. */
  L.sizeUpHeard = new Set();
  L.sizeUpTimes = new Map();
  L.sizeUpTelling = (key) => { const n = L.sizeUpTimes.get(key) ?? 0; L.sizeUpTimes.set(key, n + 1); return n; };
  L.voicedLines = async (gather, { actor = null, seed = "", max = Infinity, t = (k) => k, extra = [], moment = null, band = undefined, fight = false, name = "", masked = false, tokenName = null, told = undefined, used = L.sizeUpHeard } = {}) => {
    if (L.setting?.("sizeUpVoice") === false) return null;
    const bank = await L.loadVoiceBank();
    if (!bank) return null;
    // In a fight what the stat block tells (how fast, what to watch) goes before its size and kin.
    const facts0 = L.voiceFacts(gather(L.voiceCapture)), more = extra.filter(Boolean);
    const facts = (fight ? [...facts0, ...more] : [...more, ...facts0]).slice(0, max);
    if (!facts.length && !moment) return null;
    const book = L.voiceNow?.() ?? null;
    // 1.47.0: the library's draw, made once for the whole read (the caller passes it to each part); null: no voice is on.
    const pick = told === undefined ? L.sizeUpVoiceForRead() : told;
    if (!pick) return null;
    const campaignTeller = L.sizeUpTeller(L.packById?.(L.campaignNow?.()), L.setting?.("sizeUpVillain"));
    // A villain who tells it (Vecna) speaks with his own opening lines first; a voice that is a book's speaks with that book's.
    const teller = pick.id === "vecna" ? "vecna" : null;
    const BOOK_OF = { norse: "skald", gothic: "vanrichten", sage: "sage", vecna: "vecna" };
    const own = BOOK_OF[pick.own ? pick.minds : pick.id] ?? null;
    const sets = [...new Set([book, campaignTeller && pick.id === campaignTeller ? campaignTeller : null, own].filter(Boolean))];
    let openers = {};
    for (const b of sets) openers = { ...openers, ...(await L.loadOpeners(b)) };
    const kind = L.voiceKind(actor?.system?.details?.type?.value);
    // A 2024 name the book knows only as an alias ("Goblin Warrior" for its Goblin) takes that entry's opening lines (1.1.0).
    let found = L.openerFor(openers, name || actor?.name);
    if (!found.length && typeof L.loadMonsterBook === "function") for (const b of [own, book].filter(Boolean)) {
      const hit = L.monsterEntry?.(await L.loadMonsterBook(b).catch(() => null), name || actor?.name);
      if (hit && (found = L.openerFor(openers, hit.name)).length) break;
    }
    const opener = band !== undefined && !L.openerDisguised({ masked, tokenName, actorName: actor?.name ?? name }) ? found.filter((x) => !actor || !L.openerMisfits(x, L.openerSheet(actor)).length) : [];
    const mv = actor?.system?.attributes?.movement ?? {};
    const feats = (actor?.items?.contents ?? actor?.items ?? []).filter?.((i) => i?.type === "feat").map((i) => i.name) ?? [];
    const ghost = L.voiceIncorporeal({ name: name || actor?.name, feats });
    const bloodless = L.voiceBloodless({ type: actor?.system?.details?.type?.value, name: name || actor?.name, ghost });
    const coat = ghost ? L.ghostCoat() : L.voiceCoat({ name: name || actor?.name, kind, type: actor?.system?.details?.type?.value, fly: Number(mv.fly) || 0, swim: Number(mv.swim) || 0, walk: mv.walk === undefined ? 30 : Number(mv.walk) || 0 });
    const voice = pick.own ? L.ownSizeUpVoice(pick.own, bank) : pick.id;
    const wingless = L.voiceWingless({ hover: mv.hover, name: name || actor?.name });
    let world = null;
    try { world = L.campaignNow?.() ?? null; } catch { world = null; }
    const read = L.voicedRead(facts, { bank, voice, kind, seed, band, moment, opener, fight, brief: pick.much === "brief", used, coat, wingless, ghost, bloodless, world, name: name || actor?.name || "", plain: (f) => (f.plain ?? (f.key ? t(f.key, f.words) : "")) });
    if (!read.lines.length) return null;
    // The line of how sure the roll is (0.170.0) steps aside when the whisper opens with the campaign's or a hero's own line.
    if (read.sure) Object.defineProperty(read.lines, "sure", { value: read.sure });
    // A teller's read (0.185.0) keeps its own opening: the whisper gives it no other (whisper.js).
    if (teller) Object.defineProperty(read.lines, "teller", { value: teller });
    // 1.47.0: with more than one voice on, the card names who tells it.
    if (pick.mixed) Object.defineProperty(read.lines, "toldBy", { value: L.sizeUpVoiceName(pick.id, t) });
    return read.lines;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/sizeup-voice.js");
