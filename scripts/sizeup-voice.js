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
  const WINGED_NAME = /\b(?:wings?|winged|dragons?|drak\w*|dracolich|wyverns?|bats?|gargoyles?|harp(?:y|ies)|birds?|ravens?|crows?|owls?|vrocks?|chasmes?|nightmares?|pegas\w*|griffons?|hippogriffs?|perytons?)\b/i;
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
  /**
   * 1.73.2: a fish, a whale or a serpent has no legs to stand on, no knee and no stride: its lines pass over them while the
   * voice has others, and it moves with a tail. By its name, or by a sheet that swims and cannot walk.
   */
  const LEGLESS_NAME = /(?:fish|serpent|snake|whale)s?\b|\b(?:eels?|sharks?|hafgufa|lyngbakr|aboleths?|nagas?|lampreys?|(?:purple |sea |ice )?worms?)\b/i;
  L.voiceLegless = ({ name = "", kind = "other", walk = 30, swim = 0 } = {}) => kind !== "humanoid" && kind !== "giant" && kind !== "construct"
    && (LEGLESS_NAME.test(String(name ?? "")) || (Number(swim) > 0 && Number(walk) <= 5));
  L.VOICE_STRIDES = /\b(?:legs?|knees?|feet|foot|arms?|hands?|grip|strides?|striding|steps?|footsteps?|footprints?|shoulders?|stagger\w*|stumbl\w*|limp\w*|stands? (?:taller|as tall|tall|so tall))\b/i;
  /**
   * 1.73.2: a person is told as they, she or he, never "it". A campaign's voice brings the wording (`people` in its lines:
   * each line that says "it" with a marked twin, tools/people-lines.mjs); a line with an empty twin is for creatures alone.
   */
  const SAY = { they: ["they", "them", "their", "themselves"], she: ["she", "her", "her", "herself"], he: ["he", "him", "his", "himself"] };
  L.sayPerson = (x, who = "they") => String(x ?? "")
    .replace(/<(they|them|their|themselves)>/gi, (m, k) => { const w = (SAY[who] ?? SAY.they)[SAY.they.indexOf(k.toLowerCase())]; return /^[A-Z]/.test(k) ? w[0].toUpperCase() + w.slice(1) : w; })
    .replace(/<([^|<>]+)\|([^<>]+)>/g, (m, many, one) => (SAY[who] && who !== "they" ? one : many));
  /** A line said of a person: its twin in their words, or the line as it was where it has none. */
  /**
   * 1.76.0: a plain observe line ("It fights with Rapier.") told of a person, for a calm read that has no voice to twin it:
   * "She fights with Rapier.", "They fight with Rapier.". Only for those short lines, whose "it" is always the one read.
   */
  L.personPlain = (x, who) => {
    const s = String(x ?? "");
    if (!who) return s;
    const P = { she: ["she", "her", "her"], he: ["he", "him", "his"], they: ["they", "them", "their"] }[who] ?? ["they", "them", "their"];
    const cap = (w, up) => (up ? w[0].toUpperCase() + w.slice(1) : w);
    const verb = (v) => (who !== "they" ? v : v === "is" ? "are" : v === "has" ? "have" : /(?:ss|sh|ch|x)es$/.test(v) ? v.slice(0, -2) : v.endsWith("s") && !/ss$/.test(v) ? v.slice(0, -1) : v);
    return s.replace(/\b(It|it)\s+(is|has|[a-z]+s)\b/g, (m, i, v) => (/^(?:its|is)$/.test(v) && v !== "is" ? m : `${cap(P[0], i === "It")} ${verb(v)}`))
      .replace(/\b(Its|its)\b/g, (m, i) => cap(P[2], i === "Its"))
      .replace(/\b(It|it)\b/g, (m, i) => cap(i === "It" ? P[0] : P[1], i === "It"));
  };
  L.personLine = (x, who, twins = null) => (who && twins?.[x] ? L.sayPerson(twins[x], who) : String(x ?? ""));
  /** A body's height, told of something that lies in the water: "tall as a mast", "its head is up among the crows". */
  L.VOICE_UPRIGHT = /\b(?:tall\w*|stands?|stood|tower\w*|height|among the crows|walks?|wade|could step)\b|\{tread\}/i;
  /** 1.86.0: whether a kind's opening line shows someone: a man or a woman, or a she or he and never an it. */
  L.openerPerson = (x) => !/\b(?:its?|itself)\b/i.test(String(x ?? "")) && (/\b(?:she|he|her|his|him|herself|himself)\b/i.test(x) || /(?<!\b(?:than|as|like|of|big as|long as|not) )\ban? (?:[\w'-]+ ){0,4}(?:man|woman|boy|girl)\b(?!-)/i.test(x));
  /** Who a stat block is told as: "they" for a person ("she" or "he" when the sheet says so), or null for a creature. */
  L.voicePerson = (actor, { people = false, opener = [], disguised = false, openerTold = false, glance = "", shown = "", persona = null, page = null } = {}) => {
    const d = actor?.system?.details ?? {}, type = String(d.type?.value ?? "").trim().toLowerCase();
    const speaks = () => { const l = actor?.system?.traits?.languages ?? {}; return (l.value?.size ?? l.value?.length ?? 0) > 0 || !!String(l.custom ?? "").trim(); };
    // A talking goat or a god's raven is told as the beast it looks, unless the GM keeps it among the people.
    const animal = COAT_NAMES.some(([, re]) => re.test(String(actor?.name ?? "")));
    const named = typeof L.genericName === "function" && !L.genericName(actor?.name ?? "");
    // One of a kind the book calls she or he is told so, whatever its shape.
    const told = !/^beasts?\b/.test(type) && ((named && opener.some((x) => /\b(?:she|her|he|his|him)\b/i.test(x)))
      // 1.86.0: a kind whose opening line, told on this very card, shows a man or a woman ("a gaunt man in a priest's robe").
      || (openerTold && opener.length > 0 && opener.every((x) => L.openerPerson(x))));
    // 1.76.0: someone the campaign keeps a profile for is a person, and so is a named sheet with no creature type at all.
    const is = !!actor && (told || (named && (!!String(glance ?? "").trim() || !type)) || (people && (L.readablePerson?.(actor) ?? true)) || /^humanoids?\b/.test(type)
      || (!animal && ((/^celestials?\b/.test(type) && Number(actor.system?.abilities?.int?.value) >= 10 && speaks()) || !!L.namedTalker?.({ name: actor.name }, actor))));
    if (!is) return null;
    // 1.73.2: the book's own opening line decides what the sheet does not: one that says "its" is of a creature (a Chuul that
    // can talk), "a tall woman ... her eyes" of a she. Someone met under another name or face is only ever "they".
    if (!people && !/^humanoids?\b/.test(type) && opener.some((x) => /\b(?:its?|itself)\b/i.test(x))) return null;
    // 1.82.0: a rolled someone (Vemund, on a Bandit's sheet) is who their own page and first name say, in a fight as in talk; the
    // sheet is only their trade. Someone under another name is told by the name the players see, which gives nothing away.
    // Not by their page's words, which are of their kin as often as of them.
    if (persona && !persona.face) return ["she", "he"].includes(persona.side) ? persona.side : L.namePronoun?.(persona.first || shown) ?? "they";
    if (disguised) return L.namePronoun?.(shown) ?? "they";
    const g = String(d.gender ?? "").trim().toLowerCase();
    if (/^(?:f|female|woman|she\b.*)$/.test(g)) return "she";
    if (/^(?:m|male|man|he\b.*)$/.test(g)) return "he";
    // 1.76.0: a profile's glance ("She squares her shoulders ...") says it by its first word for them.
    const first = /\b(she|her|herself|he|him|his|himself)\b/i.exec(String(glance ?? ""))?.[1]?.toLowerCase();
    if (first) return /^(?:she|her|herself)$/.test(first) ? "she" : "he";
    // A kind's opening line ("a boy in a plain wool tunic") speaks for this one only where it is told.
    const words = [...(named || openerTold ? opener : []), ...(named ? [actor.name] : [])].join(" ");
    const she = /\b(?:she|her|hers|herself|woman|girl|goddess|queen|lady|mother)\b/i.test(words), he = /\b(?:he|him|his|himself|man|boy|god|king|lord|father)\b/i.test(words);
    // 1.82.0: neither says it: their page here, then their first name.
    return she === he ? L.pagePronoun?.(page ?? {}, shown || (named ? actor.name : "")) ?? "they" : she ? "she" : "he";
  };
  /**
   * 1.76.0: a read that is no hunt: "friend" for a creature on the party's side that no player owns, "harmless" for a person
   * with nothing to fight with (no weapon, no spell, nothing that attacks or forces a save), else null.
   */
  // The glance is about them: "This small girl peers out ...", "... regards grown-ups", not "looks away when the children run past".
  const FRAIL = /^(?:this|the|a)\s+(?:[\w-]+\s+){0,3}(?:girl|boy|child|toddler|infant|baby)\b|\bregards grown-ups\b|\b(?:frail|bedridden)\b/i;
  L.calmRead = ({ disposition = null, actor = null, glance = "" } = {}) => {
    if (!actor || actor.hasPlayerOwner || (actor.type && actor.type !== "npc")) return null;
    if (Number(disposition) === 1) return "friend";
    const items = actor.items?.contents ?? actor.items ?? [];
    if (!Array.isArray(items)) return null;
    // A blank sheet says nothing either way, unless the campaign's profile shows a child or someone frail who is not
    // set against the party; otherwise only a person the sheet says cannot fight is harmless.
    const type = String(actor.system?.details?.type?.value ?? "").trim();
    if (!type && !items.length && FRAIL.test(String(glance ?? "")) && Number(disposition) >= 0) return "harmless";
    if (!/^humanoids?\b/i.test(type)) return null;
    const acts = (i) => { const a = i?.system?.activities; return a ? [...(typeof a.values === "function" ? a.values() : Object.values(a))] : []; };
    const fights = items.some((i) => i?.type === "weapon" || i?.type === "spell" || acts(i).some((a) => ["attack", "save", "damage"].includes(a?.type)));
    return fights ? null : "harmless";
  };
  /** 1.76.0: one calm line for such a read, in the voice (its `_calm`), else the plain voice's; [] with neither. */
  L.calmLines = (bank, voice, calm, seed = "", name = "") => {
    // The teller and his own are spoken of in his own words, calm or not.
    const self = name ? L.voiceSelfLines(bank?.voices?.[voice], name) : [];
    if (self.length) return [self[seedOf(`${seed}|self`) % self.length]];
    const list = bank?.voices?.[voice]?._calm?.[calm] ?? bank?.voices?.plain?._calm?.[calm] ?? [];
    return list.length ? [list[seedOf(`${seed}|calm`) % list.length]] : [];
  };
  /** 1.76.0: a voice's lines for the one who tells it and his own (its `_self`: [{ names, lines }]), by name; [] for anyone else. */
  L.voiceSelfLines = (v, name) => {
    const n = L.normName?.(L.sheetName?.(name) ?? name) ?? String(name ?? "").toLowerCase();
    const hit = (Array.isArray(v?._self) ? v._self : []).find((e) => (e?.names ?? []).some((x) => (L.normName?.(x) ?? String(x).toLowerCase()) === n));
    return (hit?.lines ?? []).filter((x) => typeof x === "string" && x.trim());
  };
  /** 1.76.0: the campaign's profile of them, where it keeps one : its glance, which says she or he when the sheet does not; "" without. */
  L.profileGlance = async (actor) => {
    try { const book = await L.loadProfileBook?.(L.campaignNow?.() ?? null); return String(L.profileFor?.(book, [actor?.name, L.sheetName?.(actor?.name)].filter(Boolean))?.profile?.glance ?? ""); } catch { return ""; }
  };
  /** The same for a read in this world (1.73.2), with the book's opening lines looked up. */
  L.personNow = async (actor, { people = false, disguised = false, openerTold = false, shown = "", persona = null, page = null } = {}) => {
    // The names that say she or he are read with the persona tables.
    try { await L.personaTablesNow?.(); } catch { /* the names then say neither */ }
    let opener = [];
    try { opener = L.openerFor(await L.loadOpeners(L.voiceNow?.() ?? null), actor?.name); } catch { opener = []; }
    return L.voicePerson(actor, { people, opener, disguised, openerTold, glance: await L.profileGlance(actor), shown, persona, page });
  };
  /** 1.76.0: a line that says the dawn or the light will help (for the undead the sun does not hurt, passed over). */
  L.VOICE_DAWN = /\b(?:dawn|sunrise|daybreak|afraid of (?:the )?light)\b/i;
  const HOLY_CURE = /\bholy water\b/i;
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
  /**
   * 1.81.0: the teller's own lines (a voice's `_told`): a fact with something of the teller in it ("It sees in the dark. I put
   * out my lantern to hide from such a thing once"). One a read at most, a sentence of its own, never one heard this session.
   * It gives away the fact it is told for and nothing else: no one and nowhere of a campaign is named in one. How many each
   * fact has: four of what nearly every read tells, two of the common, one of the rest.
   */
  const TOLD_4 = new Set(["hale", "bloodied", "neardeath", "fights", "gifts", "armour.light", "armour.medium", "armour.heavy", "dark", "move.walk", "weak", "resists", "ignores", "weaksave"]);
  const TOLD_2 = new Set(["size.large", "size.huge", "pack.few", "pack.many", "move.fly", "move.walk.fast", "spells", "trait.breath", "trait.regen", "trait.packtactics", "trait.magicres", "trait.fear", "trait.keen", "trait.sneak", "frailty", "feeble", "slow", "legres"]);
  L.toldNeed = (id) => (TOLD_4.has(id) ? 4 : TOLD_2.has(id) ? 2 : 1);
  /** The names a teller's own line may say: gods and fates the voice already swears by. Anyone else is a slip. */
  L.TOLD_NAMES = Object.freeze(["I", "Norns", "Norn", "Hel"]);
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
  const TAIL_JOINED = /^(?:and|while|though|although|yet|but|still|with|its|their|her|his)\b/;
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
  const NUMBER_WORDS = ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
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
      // 1.76.0: "three that should have held it", never a rule's number.
      if (PLAIN[key] === "legres") { const n = Number(p.data?.count); out.push({ id: "legres", words: { ...p.data, count: NUMBER_WORDS[n] ?? p.data?.count } }); continue; }
      // 1.76.0: what a flaw does rides the line that names it.
      if (key.startsWith("Observe.Flaw.")) { const named = out.findLast((f) => f.id === "frailty"); if (named) { (named.then ??= []).push({ key: p.key, words: p.data }); continue; } }
      if (PLAIN[key]) out.push({ id: PLAIN[key], words: p.data });
      else out.push({ key: p.key, words: p.data });
    }
    // 1.76.0: a climber's walls are told once: by how it moves when that leads with climbing, else by Spider Climb.
    if (out.some((f) => /^move\.climb\b/.test(f.id ?? ""))) { const at = out.findIndex((f) => f.id === "trait.climb"); if (at >= 0) out.splice(at, 1); }
    const order = new Map(L.VOICE_FACTS.map((f, i) => [f.id, i]));
    return out.map((f, i) => ({ f, i })).sort((a, b) => (order.get(a.f.id) ?? 999) - (order.get(b.f.id) ?? 999) || a.i - b.i).map((x) => x.f);
  };

  /**
   * 1.86.0: the facts of a read, kept to what helps. A plain walk, a middling guard and a large frame are what most creatures have
   * and what the map shows: each is left out while two better facts remain, and sight in the dark while four do. In a fight the
   * most telling go first, since a fight's read keeps only a line or two.
   */
  const ORDINARY = ["move.walk", "armour.medium", "size.large"];
  const WORTH = (f) => (!f.id ? 50 : /^trait\.(?:breath|regen|magicres|incorporeal|packtactics|fear)$/.test(f.id) ? 0 : /^(?:truesight|blindsight)$/.test(f.id) ? 1 : f.id === "fights" ? 2 : /^(?:trait\.|spells|gifts|frailty|legres)/.test(f.id) ? 3
    : /^move\.(?:fly|burrow|.*\.fast$)/.test(f.id) || /^armour\.(?:heavy|light)$/.test(f.id) ? 4 : ORDINARY.includes(f.id) ? 40 : 10);
  L.tellingFacts = (facts = [], { fight = false, foe = false } = {}) => {
    if (foe) return facts;
    let out = [...facts];
    for (const id of ORDINARY) if (out.length > 2) out = out.filter((f) => f.id !== id);
    if (out.length > 4) out = out.filter((f) => f.id !== "dark");
    return fight ? out.map((f, i) => ({ f, i })).sort((a, b) => WORTH(a.f) - WORTH(b.f) || a.i - b.i).map((x) => x.f) : out;
  };

  // ---- the telling ----
  const seedOf = (s) => { let n = 0; for (const ch of String(s)) n = (n * 31 + ch.codePointAt(0)) % 100003; return n; };
  // A list of names ends in "and" ("Pack Tactics and Keen Smell"), so two lists in one sentence never run together.
  const andList = (x) => { const parts = String(x).split(/,\s*/).filter(Boolean); return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : String(x); };
  const WHOSE = /^(?:its|his|her|their) /;
  // 1.86.0: arms carry whose they are ("its bite"), so a line that says it already ("dread its {list}") says it once.
  const fill = (line, words) => fillIn(WHOSE.test(String(words?.list ?? "")) ? String(line ?? "").replace(/\b(?:its|his|her|their|the|an?) \{list\}/gi, "{list}").replace(/\{list\} from (?:it|him|her|them|<them>)(?=[.,;!])/g, "{list}").replace(/(^|[.!?]["\u201D]?\s+)\{list\}/g, (m, pre) => `${pre}${String(words.list)[0].toUpperCase()}${andList(words.list).slice(1)}`) : line, words);
  const fillIn = (line, words) => String(line ?? "").replace(/\{(\w+)\}/g, (m, k) => (words[k] !== undefined && words[k] !== null && String(words[k]) !== "" ? (k === "list" ? andList(words[k]) : String(words[k])) : m));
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
  L.voiceNameClash = (name, kin = "") => {
    // 1.73.2: letters of any tongue (a Völv's noun was "lv"), the name before its title ("Ulfa" of Ulfa the Great Serpent),
    // and the kind named in brackets on the sheet ("Monstrosity (Yoten)").
    const wordsOf = (x) => String(x ?? "").replace(/\([^)]*\)/g, " ").toLowerCase().match(/\p{L}+/gu) ?? [];
    const full = String(name ?? ""), own = /^(\p{Lu}\p{L}+)(?:,| the )/u.exec(full)?.[1]?.toLowerCase() ?? "", forms = [];
    const nouns = [wordsOf(full).at(-1) ?? "", own === "the" ? "" : own, ...(String(kin ?? "").match(/\(([^)]*)\)/)?.[1] ?? "").toLowerCase().split(/[,\s]+/).filter((w) => w && !/^(?:any|race|titan|human|elf|dwarf|shapechanger)$/.test(w))];
    for (const noun of nouns) if (noun.length >= 3) forms.push(noun, `${noun}s`, `${noun}es`, ...(noun.endsWith("f") ? [`${noun.slice(0, -1)}ves`] : []), ...(noun.endsWith("y") ? [`${noun.slice(0, -1)}ies`] : []));
    for (const [re, list] of ELEMENTS) if (re.test(String(name ?? ""))) forms.push(...list.split("|"));
    return forms.length ? new RegExp(`(?<!\\p{L})(?:${[...new Set(forms)].join("|")})(?!\\p{L})`, "iu") : null;
  };
  L.voicedRead = (facts = [], { bank = null, voice = "plain", kind = "other", seed = "", plain = (f) => f.plain ?? "", band = undefined, moment = null, opener = [], fight = false, brief = false, used = null, coat = null, wingless = false, ghost = false, bloodless = false, world = null, name = "", kin = "", person = null, legless = false, holy = false, sunproof = false, told = !fight, lone = false } = {}) => {
    const v = (typeof voice === "object" && voice ? voice : null) ?? bank?.voices?.[voice] ?? bank?.voices?.plain ?? {};
    // 1.47.0: a creature's own coat (a wolf's fur, an eagle's feathers) over its kind's words.
    const kw = { ...(bank?.kinds?.[kind]?.words ?? bank?.kinds?.other?.words ?? {}), ...(coat ?? {}), ...(legless ? { tread: COATS.slick.tread } : {}) };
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
    const clash = L.voiceNameClash(name, kin);
    const starts = new Set(), said = new Set();
    // 1.73.2: a person is "they": every choice below is made on the line as written, and only what is told is put in their words.
    const twins = person ? (vid ? bank?.people?.[vid] : v._twins) || null : null;
    const tell = (x, w) => fill(twins ? L.personLine(x, person, twins) : x, w);
    const choose = (list, salt, { avoidIt = false, fits = null, avoid = null, prefer = null, opens = false, mine = false } = {}) => {
      if (fits) list = (list ?? []).filter(fits);
      if (twins && !mine) { const ok = (list ?? []).filter((x) => twins[x] !== ""); if (ok.length) list = ok; }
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
    const opensIt = (x) => /^(?:It|They|She|He)\b/.test(String(x ?? ""));
    // 1.48.2: a wingless flier's flight is told without wings while the voice has such a line.
    // 1.48.3: a ghost's armour from the voice's _ghost lines, unless the GM wrote that heading in a voice of their own.
    // 1.76.0: holy water stops a vampire's healing and nothing else's; no other healer is promised a cure.
    const linesOf = (id, part) => { if (ghost && !v[id]?.own && v._ghost?.[id]?.[part]?.length) return v._ghost[id][part]; let all = v[id]?.[part] ?? [];
      if (id === "trait.regen" && !v[id]?.own) { const blessed = all.filter((x) => HOLY_CURE.test(x)); all = holy && blessed.length ? blessed : all.filter((x) => !HOLY_CURE.test(x) || !all.some((y) => !HOLY_CURE.test(y))); }
      if (bloodless && HURT.has(id)) { const dry = all.filter((x) => !L.VOICE_BLOOD.test(x)); return dry.length ? dry : all; } if (!wingless || !/^move\.fly\b/.test(id)) return all; const bare = all.filter((x) => !L.VOICE_WINGED.test(x)); return bare.length ? bare : all; };
    // 1.54.2: a creature in its own fur, feathers, scales or shell is not told as wearing armour while the voice has another line.
    const natural = !ghost && (kind === "beast" || NATURAL_COATS.has(coat));
    // 1.56.0: no legs on a ghost or an ooze, no gasping from what does not breathe, no skin on a ghost or a skeleton.
    const body = L.voiceBodyOf(coat), limbless = ghost || body.limbless, skinless = ghost || body.skinless;
    const breathless = bloodless || kind === "undead";
    const unfit = (id, x) => (natural && /^armour\./.test(id) && L.VOICE_WORN.test(x)) || (limbless && L.VOICE_LIMBS.test(x))
      || (breathless && id !== "trait.breath" && L.VOICE_BREATH.test(x)) || (skinless && L.VOICE_SKIN.test(x)) || (legless && (L.VOICE_STRIDES.test(x) || (/^size\./.test(id) && L.VOICE_UPRIGHT.test(x))));
    // A line that does not fit the body is set aside before any other choice (a line heard earlier is better than legs on a
    // ghost); only when every line of the part misfits is one said anyway.
    const pick = (id, part, salt, opts = {}) => {
      const all = linesOf(id, part), fit = all.filter((x) => !unfit(id, x));
      return choose(fit.length ? fit : all, `${id}|${part}|${salt}`, opts);
    };
    // Before the facts (0.169.0): how sure the reader is (by the roll's band; never in a fight), the creature's own opening
    // line from the book, and the moment it stands in. 1.47.0: a Brief voice says the facts alone, without them.
    const one = (list, salt) => choose(list, salt, { opens: true });
    const sure = !fight && !brief && band !== undefined ? tell(one(v._certain?.[band ?? "none"], "certain"), words) : "";
    // The book's own opening line for this creature may name it ("the wolf pads out of the snow").
    const open = !fight && !brief ? fill(choose(opener, "opener", { opens: true, mine: true }), words) : "";
    // 0.184.0 : a beast, the undead, a made thing and a spirit each meet the moment in their own way.
    // 1.73.2: a god or a fey who is someone is no mist: the rain does not fall through them.
    // 1.76.0: nor is one of the dead who talks told by the grave (a stench in the rain, prints back to the tomb).
    const ownMoment = person && !ghost && (kind === "spirit" || kind === "undead") ? null : v._momentKind?.[kind]?.[moment];
    // 1.76.0: the dead the sun does not hurt are not told to wait for dawn.
    const sunless = (list) => { const ok = (list ?? []).filter((x) => !sunproof || !L.VOICE_DAWN.test(x)); return ok.length ? ok : list; };
    const now = moment && !brief ? tell(one(sunless(ownMoment?.length ? ownMoment : v._moment?.[moment]), `moment|${moment}`), words) : "";
    const lines = [], missed = [], spare = [];
    let prev = fight ? "" : (now || open || sure);
    // 1.81.0: one fact in the teller's own words, in two reads of three; chosen first, so the rest of the read keeps clear of
    // its words. Only a line that fits the creature whole and was not heard yet: with none, the read is told as ever.
    // A ghost's armour keeps its own lines (_ghost).
    const ownWords = (f) => (f.id && !f.then?.length && !(ghost && /^armour\./.test(f.id)) ? v._told?.[f.id] ?? [] : []).filter((x) => !used?.has(x) && !unfit(f.id, x) && !clash?.test(x) && twins?.[x] !== ""
      && !(bloodless && HURT.has(f.id) && L.VOICE_BLOOD.test(x)) && !(wingless && L.VOICE_WINGED.test(x)) && !(motif && motifs > 0 && motif.test(x)) && !(sunproof && L.VOICE_DAWN.test(x)));
    const tellers = told && !brief && facts.length > (lone ? 0 : 1) && seedOf(`${seed}|told`) % 3 ? facts.filter((f) => ownWords(f).length) : [];
    // First a fact whose line opens as nothing said yet does.
    const freshWords = (f) => ownWords(f).filter((x) => !String(x).split(/(?<=[.!?])\s+/).some((part) => starts.has(L.voiceStart(part))));
    const fresh = tellers.filter((f) => freshWords(f).length), from = fresh.length ? fresh : tellers;
    const mine = from.length ? from[seedOf(`${seed}|which`) % from.length] : null;
    const tale = mine ? tell(choose(fresh.length ? freshWords(mine) : ownWords(mine), `${mine.id}|told`, { opens: true }), { ...words, ...mine.words }) : "";
    const groups = new Map();
    for (const f of facts) {
      if (!f.id) { spare.push(plain(f)); continue; }
      if (f === mine) continue;
      const g = FACT.get(f.id)?.group ?? "watch";
      groups.set(g, [...(groups.get(g) ?? []), f]);
    }
    for (const g of ["watch", "open", "state", "comes"]) {
      // Only what the bank has words for; then two to a sentence, the second joined to the first.
      const closes = tale && (FACT.get(mine.id)?.group ?? "watch") === g ? tale : "", itNext = opensIt(closes);
      const list = (groups.get(g) ?? []).filter((f) => { const has = (v[f.id]?.lead ?? []).length > 0; if (!has) missed.push(f.id); return has; });
      for (let i = 0; i < list.length; i += 2) {
        const a = list[i], b = list[i + 1];
        // 1.76.0: what a flaw does, said after the sentence that names it.
        const thens = () => [a, b].flatMap((f) => (f?.then ?? []).map(plain)).filter(Boolean);
        // 1.54.2: a threat paired with an opening takes a lead that leaves room for the contrast (not one ending on "you").
        const wants = !!b && !v[a.id]?.own && (L.VOICE_TONE[a.id] ?? 0) * (L.VOICE_TONE[b.id] ?? 0) === -1;
        const leadLine = pick(a.id, "lead", i, { opens: true, avoidIt: itNext || opensIt(prev), avoid: wants ? (x) => L.leadEndsOnYou(x) || /\b(?:though|although|yet|but)\b/i.test(x) : null });
        const lead = fill(leadLine, { ...words, ...a.words }), leadSaid = tell(leadLine, { ...words, ...a.words });
        // A voice of the GM's own (1.47.0) writes whole sentences: they stand alone, never joined to another's tail.
        // 1.48.1: only a tail that fits this lead and this pair; a threat set against an opening is said as a contrast when
        // the voice has one. With none that fits, the second fact gets a sentence of its own.
        // A lead that already turned on "though" or "while" is not followed by a tail that turns on it again.
        const turned = /\b(?:though|although|yet|but)\b/i.test(lead), whiled = /\bwhile\b/i.test(lead);
        // 1.49.0: a lead that already ran on with ", and" takes no second "and"; one ending on "you" takes no contrast joined to it.
        const anded = /,\s+and\b/i.test(lead), aboutYou = L.leadEndsOnYou(lead);
        const against = !turned && (L.VOICE_TONE[a.id] ?? 0) * (L.VOICE_TONE[b?.id] ?? 0) === -1;
        const tailLine = b && !v[a.id]?.own ? pick(b.id, "tail", i, {
          fits: (x) => L.tailFits(x, { lead, a: a.id, b: b.id }),
          // 1.54.2: no contrast after a lead that ends on the reader ("...; you would not have noticed"); it was said apart as "Yet ...".
          avoid: (x) => ((turned || aboutYou) && TAIL_CONTRAST.test(x)) || (whiled && /^while\b/.test(x)) || (anded && /^and\b/.test(x)),
          prefer: against && !aboutYou ? (x) => TAIL_CONTRAST.test(x) : null
        }) : "";
        const turn = (x) => (whiled ? x.replace(/^while\b/, "and") : x);
        const tail = turn(fill(tailLine, { ...words, ...b?.words })), tailSaid = turn(tell(tailLine, { ...words, ...b?.words }));
        // Too long woven, or joined where it would not read: the second fact is said apart.
        const long = !!tail && wordsIn(lead) + wordsIn(tail) > L.WOVEN_MAX_WORDS;
        const apart = !!tail && !long && anded && /^and\b/.test(tail) ? L.sayApart(leadSaid, tailSaid) : null;
        if (apart) { lines.push(apart, ...thens()); prev = apart; continue; }
        if (b && (!tail || long || (anded && /^and\b/.test(tail)) || (aboutYou && TAIL_CONTRAST.test(tail)))) { const second = tell(pick(b.id, "lead", i, { opens: true, avoidIt: opensIt(lead) }), { ...words, ...b.words }); lines.push(leadSaid, second, ...thens()); prev = second; continue; }
        const said = tail ? L.weave(leadSaid, tailSaid) : leadSaid;
        lines.push(said, ...thens()); prev = said;
      }
      // The teller's own words close the part of the read they belong to (size and gait before wounds).
      if (closes) { lines.push(closes); prev = closes; }
    }
    // A fight's read keeps one line (L.shortRead), so there the facts come before the moment.
    const read = { lines: (fight ? [...lines, now, ...spare] : [sure, open, now, ...lines, ...spare]).filter(Boolean), missed };
    return Object.defineProperty(read, "sure", { value: fight ? "" : sure });
  };

  /**
   * 1.81.0: a read kept to so many lines (a fight's weak spots show three, L.shortRead): the teller's own line steps aside when
   * it would push a fact past them. The first telling is a trial, so what it did not say is not counted as heard.
   */
  L.voicedReadWithin = (facts, opts = {}, room = Infinity) => {
    if (!opts.told || !Number.isFinite(room)) return L.voicedRead(facts, opts);
    const trial = new Set(opts.used ?? []), read = L.voicedRead(facts, { ...opts, used: trial });
    if (read.lines.length > room) return L.voicedRead(facts, { ...opts, told: false });
    for (const x of trial) opts.used?.add?.(x);
    return read;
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
  /**
   * Who tells the reads, as one choice (1.87.0): "off" (plain words), "auto" (nothing set: the campaign's voice), one voice's id, or
   * "mix" where several are on. Every voice switched off reads plainly too, so it is "off".
   */
  L.tellerChoice = (saved = {}, { on = true, ids = L.VOICES, campaign = "plain" } = {}) => {
    if (on === false) return "off";
    if (!saved || typeof saved !== "object" || !Object.keys(saved).length) return "auto";
    const told = Object.entries(L.sizeUpRows(saved, { ids, campaign })).filter(([, r]) => (L.SIZEUP_OFTEN[r.often] ?? 0) > 0).map(([id]) => id);
    return told.length > 1 ? "mix" : told[0] ?? "off";
  };
  /** The library's rows with one voice telling every read; each keeps how much it says. "auto" is nothing set. */
  L.tellerRows = (id, saved = {}, { ids = L.VOICES, campaign = "plain" } = {}) => (id === "auto" ? {}
    : Object.fromEntries(Object.entries(L.sizeUpRows(saved, { ids, campaign })).map(([v, r]) => [v, { ...r, often: v === id ? "often" : "off" }])));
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
        // 1.83.0: a heading may carry its place ("[move.fly/tail]"), as the files of Voices and tells do.
        const exact = /\]$/.test(line) ? L.voiceTextHeading(line) : null, h = exact ? { ...exact, to: keyOf(exact.to) } : L.sizeUpHeading(line.replace(/^#+\s*/, ""));
        // Lines under a heading it does not know are left with it: the heading is the one fault told.
        at = h ?? false;
        if (!h) out.problems.push({ line: n, reason: "heading", heading: line.replace(/^#+\s*/, "") });
        return;
      }
      if (at === false) return;
      if (!at) { out.problems.push({ line: n, reason: "noHeading" }); return; }
      if (at.exact) {
        const got = L.voiceLineReady(pathOf(at.to), line.replace(/^[-*]\s+/, ""));
        for (const p of got.problems) out.problems.push({ line: n, reason: p.reason, word: p.word, heading: at.label });
        if (got.x) (out.lines[at.to] ??= []).push(got.x);
        return;
      }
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
  /** 1.86.0: an "it" that is no creature ("so mind you use it", "learned it the sore way", "do it now"): left as it is of a person. */
  const NOT_THEM = /\b((?:learn(?:ed|t)?|use|do|did|does|done|doubt about)) it\b|\bgot it right\b/gi;
  const twinOf = (x, verbs) => { const y = L.personTwin(String(x).replace(NOT_THEM, (m) => m.replace(/ it\b/, " \u0002")), verbs); return y === null ? null : y.replace(/\u0002/g, "it"); };
  L.ownSizeUpVoice = (own = {}, bank = null) => {
    const read = L.sizeUpVoiceFromProse(own?.prose ?? "");
    const base = bank?.voices?.[own?.base] ?? bank?.voices?.plain ?? {};
    const v = { ...base, _moment: { ...(base._moment ?? {}) }, _momentKind: JSON.parse(JSON.stringify(base._momentKind ?? {})) };
    // 1.81.0: the memories of the voice it is built on are not its own.
    delete v._told; delete v._people;
    for (const [to, list] of Object.entries(read.lines)) {
      // 1.83.0: a whole voice from a file: its joined lines, its ghosts, those for people and its own life, each at its place.
      if (to.includes("/")) {
        const k = to.split("/");
        if (k[0] === "_self") continue;
        if (FACT.has(k[0])) { v[k[0]] = { lead: read.lines[k[0]] ?? base[k[0]]?.lead ?? [], tail: list }; continue; }
        let node = v;
        for (const part of k.slice(0, -1)) node = node[part] = { ...(node[part] ?? {}) };
        node[k.at(-1)] = list; continue;
      }
      if (to === "_certain") v._certain = Object.fromEntries(L.VOICE_CERTAIN.map((b) => [b, list]));
      else if (to.startsWith("_moment.")) { const m = to.slice(8); v._moment[m] = list; for (const k of Object.keys(v._momentKind)) delete v._momentKind[k][m]; }
      else if (!read.lines[`${to}/tail`]) v[to] = { lead: list, tail: [], own: true };
    }
    // 1.83.0: its lines told of a person in their own words, as the voices that ship are: a line of theirs by its own twin, else drafted.
    if (bank?.people) {
      const known = Object.assign({}, ...Object.values(bank.people), bank.people[own?.base] ?? {}), verbs = L.twinVerbs(known), twins = { ...known };
      for (const list of Object.values(read.lines)) for (const x of list) if (!Object.hasOwn(known, x)) { const y = twinOf(x, verbs); if (y !== null) twins[x] = y; }
      Object.defineProperty(v, "_twins", { value: twins, enumerable: false });
    }
    // A tell needs an opening for each roll, so a voice with only some of them leaves them out.
    if (v._people && !["low", "mid", "high"].every((b) => v._people.frames?.[b]?.length)) v._people = { ...v._people, frames: null };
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
    // 1.82.0: a voice's words for people: enough of each, a frame ending on its colon, a remark that names no one and says nothing
    // of the one who is read (no he, she or they to mistake for them).
    for (const voice of L.VOICES) {
      const P = bank?.voices?.[voice]?._people ?? {};
      for (const level of ["low", "mid", "high"]) {
        const list = P.frames?.[level] ?? [];
        if (list.length < 6) bad.push(`${voice} people ${level}: ${list.length} frames, 6 needed`);
        for (const x of list) if (!/^[A-Z].*[^\s]:$/.test(x)) bad.push(`${voice} people ${level}: "${x}" must open with a capital and end on a colon`);
      }
      for (const [k, n] of Object.entries(L.TELL_NEED)) if ((P.remarks?.[k] ?? []).length < n) bad.push(`${voice} people ${k}: ${(P.remarks?.[k] ?? []).length} lines, ${n} needed`);
      for (const [k, list] of [...Object.entries(P.frames ?? {}), ...Object.entries(P.remarks ?? {})]) for (const x of list) {
        const at = `${voice} people ${k}: "${x}"`;
        if (seen.has(x)) bad.push(`${at} is written twice`); seen.add(x);
        if (!/^[A-Z].*[.!?:]$/.test(x)) bad.push(`${at} needs a capital and a stop`);
        if (/[\u2014\u2013{}]/.test(x)) bad.push(`${at} has a dash or a brace`);
        if (x.split(/\s+/).length > 26) bad.push(`${at} is over 26 words`);
        if (/\b(?:he|she|his|her|him|hers|himself|herself)\b/i.test(x)) bad.push(`${at} says he or she`);
        for (const m of x.matchAll(/(?<![.!?]\s)(?<!^)(?<=[\s"'])\p{Lu}[\p{L}']*/gu)) if (!L.TOLD_NAMES.includes(m[0].replace(/'.*$/, ""))) bad.push(`${at} names "${m[0]}"`);
      }
    }
    const ok = new Set([...L.VOICE_WORDS, "list", "ability", "count"]);
    for (const voice of L.VOICES) for (const f of L.VOICE_FACTS) for (const part of ["lead", "tail", "told"]) {
      const list = (part === "told" ? bank?.voices?.[voice]?._told?.[f.id] : bank?.voices?.[voice]?.[f.id]?.[part]) ?? [], want = part === "told" ? L.toldNeed(f.id) : need;
      if (list.length < want) bad.push(`${voice} ${f.id} ${part}: ${list.length} lines, ${want} needed`);
      for (const x of list) {
        const at = `${voice} ${f.id} ${part}: "${x}"`;
        if (seen.has(x)) bad.push(`${at} is written twice`); seen.add(x);
        if (!/[.!?]$/.test(x)) bad.push(`${at} has no stop`);
        if (part !== "tail" && !/^[A-Z]/.test(x)) bad.push(`${at} must open with a capital`);
        // 1.81.0: the teller's own line names no one of a campaign: every capital inside a sentence is a name.
        if (part === "told") for (const m of x.matchAll(/(?<![.!?]\s)(?<!^)(?<=[\s"'])\p{Lu}[\p{L}']*/gu)) if (!L.TOLD_NAMES.includes(m[0].replace(/'.*$/, ""))) bad.push(`${at} names "${m[0]}"`);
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
    if (!map || !L.normName) return [];
    // 1.76.0: "Marek Holt, 1st Form" and "Pell - Vampire Spawn" take the opening lines of Marek Holt and Pell.
    const tries = L.bookNameTries?.(name) ?? [L.normName(String(name ?? "").replace(/\s*\(?\d+\)?\s*$/, ""))];
    for (const n of tries) for (const [k, list] of Object.entries(map)) if (n && L.normName(k) === n) return Array.isArray(list) ? list : [];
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
  /**
   * 1.82.0: a person read with Insight, told in the voice drawn for the read: its own words before a tell (`_people.frames`, by how
   * sure the roll is) and one remark of the teller's (`_people.remarks`) after what it is about: the first look, a small sign, the
   * feeling under it, a second look, or a read that found nothing. A remark says nothing of the person: a misread one gets the same
   * remark as a true one, so its want never gives the lie away. Pure; `used` holds what was heard this session.
   */
  L.TELL_KINDS = Object.freeze({ common: "look", learned: "tell", secret: "heart" });
  L.TELL_NEED = Object.freeze({ look: 8, tell: 8, heart: 8, again: 4, missed: 5 });
  L.tellRemark = (v, kinds = [], { seed = "", used = null } = {}) => {
    const open = kinds.map((k) => ({ k, list: (v?._people?.remarks?.[k] ?? []).filter((x) => !used?.has(x)) })).filter((x) => x.list.length);
    // Two reads in three, as a Size Up's own lines are; the draw knows nothing of how the roll went.
    if (!open.length || seedOf(`${seed}|quiet`) % 3 === 0) return null;
    const { k, list } = open[seedOf(`${seed}|remark`) % open.length], line = list[seedOf(`${seed}|${k}`) % list.length];
    used?.add?.(line);
    return { kind: k, line };
  };
  /** The voice for a person's tells: the read's own draw, or null (voices off, a brief one, one without words for people, or the teller himself is read). */
  L.tellVoice = async ({ told = L.sizeUpVoiceForRead?.() ?? null, name = "" } = {}) => {
    if (!told || told.much === "brief") return null;
    const bank = await L.loadVoiceBank(), v = told.own ? L.ownSizeUpVoice(told.own, bank) : bank?.voices?.[told.id] ?? null;
    if (!v?._people || (name && L.voiceSelfLines(v, name).length)) return null;
    return { v, frames: v._people.frames ?? null, toldBy: told.mixed ? L.sizeUpVoiceName(told.id, (k) => game.i18n.localize(k)) : null };
  };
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
  /** 1.73.2: how a person's lines outside the voice's own (the fight's wounds and nerve) are told in this read's voice: a line in, their words out. */
  L.personWords = async (who, voice) => {
    const twins = who ? (await L.loadVoiceBank?.())?.people?.[voice] ?? null : null;
    // 1.76.0: and which lines no person should hear ("this thing"), so a nerve line can pass them over.
    return Object.assign((x) => L.personLine(x, who, twins), { drop: (x) => !!who && twins?.[x] === "" });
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
    for (const [v, entries] of Object.entries(overlay.voices)) if (voices[v] && entries && typeof entries === "object") {
      voices[v] = { ...voices[v], ...entries };
      // 1.81.0: a campaign that writes a voice over but has no lines of the teller's own yet does not borrow the bank's.
      if (entries.fights && !entries._told) delete voices[v]._told;
      if (entries.fights && !entries._people) delete voices[v]._people;
    }
    // 1.57.0: a campaign's own motif for a voice (the Raiders Skald's völv, ravens and bones), told once a read like the Norns.
    const motifs = overlay.motifs && typeof overlay.motifs === "object" ? { ...(bank.motifs ?? {}), ...overlay.motifs } : null;
    // 1.73.2: and its wording for a person (they, she or he), line by line.
    const people = overlay.people && typeof overlay.people === "object" ? { ...(bank.people ?? {}), ...overlay.people } : null;
    return { ...bank, voices, ...(motifs ? { motifs } : {}), ...(people ? { people } : {}) };
  };
  /**
   * The line bank, read once from the module's data. Null when it cannot be read: the plain lines stand, and it is asked for again
   * next time (0.175.0, audit: one failed read left the voice off for the whole session). 1.49.0: with the companion module
   * module on, the campaign's own voice lines (data/sizeup-voice-<campaign>.json there) are laid over it.
   */
  const baseBank = () => (bankAt ??= (async () => {
    try { const res = await globalThis.fetch(`modules/${L.ID}/data/sizeup-voice.json`); return res?.ok ? await res.json() : null; } catch (err) { console.warn(`${L.ID} | Size Up voice`, err); return null; }
  })().then((bank) => { if (!bank) bankAt = null; return bank; }));
  L.loadVoiceBankShipped = async () => {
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
  // ---- Voices and tells (1.83.0, the owner's picks C and B): every line of every voice listed, rewritten, switched off or
  // added to, kept as the GM's own changes laid over the bank, so an update never wipes them. ----
  /**
   * Every line of a voice: [{ to, x }], `to` the path it sits at ("move.fly/lead", "_people/remarks/tell"). A list of words
   * under "names" (whom the teller's own lines are for) is no line.
   */
  L.voiceLinesOf = (v = {}) => {
    const out = [];
    const walk = (x, to) => {
      if (Array.isArray(x) && x.every((y) => typeof y === "string")) { for (const y of x) out.push({ to, x: y }); return; }
      if (x && typeof x === "object") for (const [k, y] of Object.entries(x)) if (k !== "names" && y && typeof y === "object") walk(y, to ? `${to}/${k}` : k);
    };
    walk(v, "");
    return out;
  };
  /** The words a line at a path must carry ({list}), and all it may. */
  L.voiceLineWords = (to = "") => {
    const id = String(to).replace(/^_(?:told|ghost)\//, "").split("/")[0], needs = [...(FACT.get(id)?.needs ?? [])];
    return { needs, may: [...(/^_(?:people|calm|self)\b/.test(to) ? [] : L.VOICE_WORDS), ...needs] };
  };
  const NO_LOWER = /^(?:I\b|I'|\{)/;
  /**
   * A line the GM typed, made ready for its place (a stop at its end, a small first letter for one joined to another, a colon
   * for one that opens a tell) with what is wrong with it: [{ reason: "empty" | "needs" | "word", word }].
   */
  L.voiceLineReady = (to = "", text = "") => {
    let x = String(text ?? "").replace(/[<>]/g, "").replace(/\s*[\u2014\u2013]\s*/g, ", ").replace(/\s+/g, " ").trim();
    if (!x) return { x: "", problems: [{ reason: "empty" }] };
    if (/^_people\/frames\//.test(to)) x = `${x.replace(/[\s.,;:!?]+$/, "")}:`;
    else if (!/[.!?]["'\u201d\u2019]?$/.test(x)) x = `${x.replace(/[\s,;:]+$/, "")}.`;
    if (/\/tail$/.test(to)) { if (!NO_LOWER.test(x)) x = x[0].toLowerCase() + x.slice(1); } else x = x[0].toUpperCase() + x.slice(1);
    const { needs, may } = L.voiceLineWords(to), problems = [];
    for (const m of x.matchAll(/\{([^{}]*)\}/g)) if (!may.includes(m[1])) problems.push({ reason: "word", word: m[1] });
    for (const w of needs) if (!x.includes(`{${w}}`)) problems.push({ reason: "needs", word: w });
    return { x, problems };
  };
  /**
   * A line the GM wrote about "it", with its twin for a person ("<They> <walk|walks>"), as tools/people-lines.mjs drafts the
   * bank's own; "" for one no person should hear ("this thing"), null where it never says "it". `verbs` tell a verb joined on.
   */
  const TWIN_SKIP = new Set("never still also only always often seldom rarely barely hardly simply merely just even then now once soon both already yet all scarcely nearly almost surely truly plainly neither no longer".split(" "));
  const TWIN_IRR = { is: "are", was: "were", has: "have", does: "do", goes: "go", "isn't": "aren't", "doesn't": "don't", "hasn't": "haven't" };
  const TWIN_PREP = new Set("of to from with at on in by against over under behind before after upon near into through beside around about than like between past toward towards beneath above across within without off for".split(" "));
  const TWIN_CLAUSE = new Set(["though", "if", "when", "while", "until", "because", "since", "than", "as", "before", "after", "for", "that", "where"]);
  const twinBase = (w) => {
    if (TWIN_IRR[w]) return TWIN_IRR[w];
    if (!/s$/.test(w) || /(?:ss|us|ous|'s)$/.test(w) || ["always", "its", "this", "as", "less", "perhaps", "sometimes", "towards"].includes(w)) return null;
    if (/[^aeiou]ies$/.test(w) && w.length > 4) return `${w.slice(0, -3)}y`;
    if (/(?:sh|ch|ss|x|zz)es$/.test(w)) return w.slice(0, -2);
    return w.slice(0, -1);
  };
  const TWIN_MODAL = /^(?:can|cannot|could|will|would|may|might|must|shall|should|did|had|came|went|stood|knew|broke|fought|needs?)$/i;
  L.personTwin = (line = "", verbs = new Set()) => {
    const s = String(line ?? "");
    if (/\b(?:thing|creature|beast|monster|quarry|prey)\b/i.test(s)) return "";
    if (!/\b(?:it|its|itself|it's)\b/i.test(s)) return null;
    const tk = s.replace(/\b([Ii])t's\b/g, "$1t is").match(/\{\w+\}|[\p{L}'\u2019-]+|[^\p{L}{}]+|[{}]/gu) ?? [], out = [...tk];
    const word = (i) => /^[\p{L}'\u2019-]+$/u.test(tk[i] ?? "");
    const next = (i) => { let j = i + 1; while (j < tk.length && /^\s+$/.test(tk[j])) j++; return j; };
    const prev = (i) => { let j = i - 1; while (j >= 0 && /^\s+$/.test(tk[j])) j--; return j; };
    const mark = (j) => { const b = twinBase(tk[j].toLowerCase()); if (b) out[j] = `<${b}|${tk[j]}>`; };
    let subject = false;
    for (let i = 0; i < tk.length; i++) {
      const w = tk[i], lw = w.toLowerCase(), cap = /^[A-Z]/.test(w);
      if (lw === "its") { out[i] = cap ? "<Their>" : "<their>"; continue; }
      if (lw === "itself") { out[i] = "<themselves>"; continue; }
      if (lw === "it") {
        const p = prev(i), pw = (tk[p] ?? "").trim().toLowerCase();
        let j = next(i);
        while (TWIN_SKIP.has((tk[j] ?? "").toLowerCase()) && word(next(j))) j = next(j);
        const verb = word(j) && !!twinBase(tk[j].toLowerCase()), modal = TWIN_MODAL.test(tk[j] ?? "");
        const asked = ["does", "is", "was", "has"].includes(pw) && word(next(i));
        const object = !asked && (!(verb || modal) || (TWIN_PREP.has(pw) && !TWIN_CLAUSE.has(pw)));
        if (object) { out[i] = "<them>"; continue; }
        out[i] = cap ? "<They>" : "<they>"; subject = true;
        if (asked) mark(p); else if (verb) mark(j);
        continue;
      }
      if (subject && word(i) && verbs.has(w)) {
        let q = prev(i);
        while (q >= 0 && TWIN_SKIP.has((tk[q] ?? "").toLowerCase())) q = prev(q);
        if (["and", "or", "but", "nor", ","].includes((tk[q] ?? "").trim().toLowerCase())) mark(i);
      }
      if (/[.;:!?]/.test(w)) subject = false;
    }
    return out.join("");
  };
  /** The verbs a voice's twins already know ("<walk|walks>" gives walks). */
  L.twinVerbs = (twins = {}) => new Set(Object.values(twins ?? {}).flatMap((x) => [...String(x).matchAll(/<[^|<>]+\|([^<>]+)>/g)].map((m) => m[1])));
  /**
   * The GM's changes to the voices, only those with a shape a voice can use: [{ v (voice), to (path), o (the line as it ships,
   * "" for one the GM added), x (their wording) or off (never told) }].
   */
  L.voiceEditsOf = (saved) => (Array.isArray(saved) ? saved : []).filter((e) => e && typeof e.v === "string" && typeof e.to === "string" && typeof e.o === "string" && ((typeof e.x === "string" && e.x) || (e.o && e.off)));
  /**
   * A line bank with the GM's changes laid over it, the bank itself left as it was. A line gone from the bank since (an update
   * reworded it) leaves the GM's own wording in its place. A list is never emptied: with every line off, it is told as it ships.
   */
  L.applyVoiceEdits = (bank, saved) => {
    const edits = L.voiceEditsOf(saved).filter((e) => bank?.voices?.[e.v]);
    if (!edits.length) return bank;
    const voices = { ...bank.voices }, people = { ...(bank.people ?? {}) }, verbs = {};
    const byList = new Map();
    for (const e of edits) { const k = JSON.stringify([e.v, e.to]); byList.set(k, [...(byList.get(k) ?? []), e]); }
    for (const v of new Set(edits.map((e) => e.v))) { voices[v] = structuredClone(voices[v]); if (people[v]) { verbs[v] = L.twinVerbs(people[v]); people[v] = { ...people[v] }; } }
    for (const [k, list] of byList) {
      const [v, to] = JSON.parse(k), keys = to.split("/"), last = keys.pop();
      let at = voices[v];
      for (const key of keys) at = at && typeof at === "object" && Object.hasOwn(at, key) ? at[key] : null;
      const was = at && Object.hasOwn(at, last) && Array.isArray(at[last]) ? at[last] : null;
      if (!was || !was.every((x) => typeof x === "string")) continue;
      const of = new Map(list.filter((e) => e.o).map((e) => [e.o, e])), now = [];
      for (const x of was) { const e = of.get(x); if (e?.off) continue; now.push(e?.x || x); }
      for (const e of list) if (e.x && !e.off && (!e.o || !was.includes(e.o)) && !now.includes(e.x)) now.push(e.x);
      if (now.length) at[last] = now;
      if (people[v]) for (const e of list) if (e.x && !e.off) {
        const twin = people[v][e.o] === "" ? "" : L.personTwin(e.x, verbs[v]);
        if (twin !== null) people[v][e.x] = twin;
      }
    }
    return { ...bank, voices, ...(bank.people ? { people } : {}) };
  };
  /** The changes with one line changed: `x` its new wording (as it ships: no change), `off` on or off, or `clear` for as it shipped. Pure. */
  L.voiceEditPut = (saved, { v, to, o = "", x = undefined, off = undefined, clear = false, was = undefined } = {}) => {
    const list = L.voiceEditsOf(saved), same = (e) => e.v === v && e.to === to && e.o === o && (o || e.x === was);
    const old = list.find(same) ?? null, at = list.findIndex(same);
    const e = { v, to, o, ...(old?.x ? { x: old.x } : {}), ...(old?.off ? { off: true } : {}) };
    if (x !== undefined) { if (x && x !== o) e.x = x; else delete e.x; }
    if (off !== undefined) { if (off) e.off = true; else delete e.off; }
    const keep = !clear && (e.x || (o && e.off));
    if (at < 0) return keep ? [...list, e] : list;
    return keep ? list.map((y, i) => (i === at ? e : y)) : list.filter((y, i) => i !== at);
  };
  /** What a path is told for: { part ("size", "people" or "self"), key and data for its words }. */
  L.voicePlace = (to = "") => {
    const k = String(to).split("/"), fact = (id) => L.SIZEUP_HEADINGS.find((h) => h.to === id)?.label ?? id;
    const moment = (m) => fact(`_moment.${m}`);
    if (k[0] === "_certain") return { part: "size", key: `Certain.${k[1] ?? "all"}` };
    if (k[0] === "_moment") return { part: "size", key: "Plain", data: { what: moment(k[1]) } };
    if (k[0] === "_momentKind") return { part: "size", key: `Kind.${k[1]}`, data: { what: moment(k[2]) } };
    if (k[0] === "_ghost") return { part: "size", key: k[2] === "tail" ? "GhostJoined" : "Ghost", data: { what: fact(k[1]) } };
    if (k[0] === "_calm") return { part: "size", key: `Calm.${k[1]}` };
    if (k[0] === "_told") return { part: "self", key: "Told", data: { what: fact(k[1]) } };
    if (k[0] === "_self") return { part: "self", key: "Self" };
    if (k[0] === "_people") return { part: "people", key: k[1] === "frames" ? `Frame.${k[2]}` : `Remark.${k[2]}` };
    return { part: "size", key: k[1] === "tail" ? "Joined" : "Plain", data: { what: fact(k[0]) } };
  };
  const wordCount = (x) => String(x ?? "").split(/\s+/).filter(Boolean).length;
  const firstThree = (x) => String(x ?? "").toLowerCase().replace(/[^\p{L}' ]/gu, "").split(/\s+/).slice(0, 3).join(" ");
  /** Over this many words a line needs a look; so does one that opens as this many others of its voice do. */
  L.VOICE_LONG = 20;
  L.VOICE_SAME = 5;
  /** The mark a checked line is remembered by: its voice, its place and its words, so a reworded line is to be checked again. */
  L.voiceMark = (v, to, x) => { let a = 5381, b = 52711; for (const ch of `${v}|${to}|${x}`) { const c = ch.codePointAt(0); a = (a * 33 + c) >>> 0; b = (b * 31 ^ c) >>> 0; } return a.toString(36) + (b % 1296).toString(36); };
  /**
   * Every line of the shipped voices as the page lists them, the GM's changes in place: [{ id, v, to, o, x, off, mine, added,
   * checked, flags: ["long", "same"], part }]. `bank` is the bank without the changes. Pure.
   */
  L.voiceDeskRows = (bank, { edits = [], checked = [], own: ownVoices = [] } = {}) => {
    const all = L.voiceEditsOf(edits), done = new Set(checked ?? []), rows = [];
    // The GM's own voices (1.83.0) after those that ship: only what they wrote, kept in the voice itself.
    for (const { v, from } of [...L.VOICES.map((v) => ({ v })), ...ownVoices.map((o) => ({ v: L.ownSizeUpKey(o.id), from: L.ownVoiceLists(o) }))]) {
      if (!from && !bank?.voices?.[v]) continue;
      const mine = all.filter((e) => e.v === v), of = new Map(mine.filter((e) => e.o).map((e) => [JSON.stringify([e.to, e.o]), e]));
      const own = [], put = (to, o, x, e) => own.push({ id: L.voiceMark(v, to, o || `+${x}`), v, to, o, x, off: !!e?.off, mine: !!e?.x, added: !o, part: L.voicePlace(to).part, checked: done.has(L.voiceMark(v, to, x)), flags: [] });
      const lists = new Map();
      if (from) for (const [to, list] of from) lists.set(to, [...new Set(list)]);
      else for (const l of L.voiceLinesOf(bank.voices[v])) lists.set(l.to, [...(lists.get(l.to) ?? []), l.x]);
      for (const [to, list] of lists) {
        for (const o of list) { const e = of.get(JSON.stringify([to, o])); put(to, o, e?.x || o, e); }
        // One the GM wrote, and one whose shipped line an update took away.
        for (const e of mine) if (e.to === to && e.x && (!e.o || !list.includes(e.o))) own.push({ ...{ id: L.voiceMark(v, to, e.o || `+${e.x}`), v, to, o: e.o, x: e.x, off: !!e.off, mine: true, added: true, part: L.voicePlace(to).part, checked: done.has(L.voiceMark(v, to, e.x)), flags: [] } });
      }
      const starts = new Map(), opens = (r) => !/\/tail$/.test(r.to) && !r.off;
      for (const r of own) if (opens(r)) starts.set(firstThree(r.x), (starts.get(firstThree(r.x)) ?? 0) + 1);
      for (const r of own) {
        if (wordCount(r.x) > L.VOICE_LONG) r.flags.push("long");
        if (opens(r) && starts.get(firstThree(r.x)) > L.VOICE_SAME) r.flags.push("same");
      }
      rows.push(...own);
    }
    return rows;
  };
  L.VOICE_SHOWS = Object.freeze(["look", "unchecked", "mine", "off", "all"]);
  /** The rows a filter shows: by voice, part, place and words, and which (`show`). */
  L.voiceDeskFilter = (rows = [], { voice = "", part = "", to = "", show = "look", query = "" } = {}) => {
    const q = String(query ?? "").trim().toLowerCase();
    return rows.filter((r) => (!voice || r.v === voice) && (!part || r.part === part) && (!to || r.to === to) && (!q || r.x.toLowerCase().includes(q))
      && (show === "all" || (show === "look" ? r.flags.length > 0 && !r.checked && !r.off : show === "unchecked" ? !r.checked && !r.off : show === "mine" ? r.mine : r.off)));
  };
  /**
   * A told sentence cut where the voice's lines meet in it: [{ s, row }], `row` null for words that are no line of the voice
   * (a book's opening line). `rows` are those the read used; a line is known by its words with the names filled in.
   */
  L.voiceLineCuts = (said = "", rows = [], twins = null) => {
    const text = String(said ?? ""), hits = [];
    const rx = (raw) => new RegExp(String(raw).replace(/[.!?]["']?$/, "").split(/(\{\w+\}|<[^<>]+>)/).map((p) => (/^\{\w+\}$/.test(p) ? "[^.;!?]+?" : /^</.test(p) ? "[\\p{L}'\u2019]+" : p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/^(?:and|while|yet|though|but) /, "(?:$&)?"))).join(""), "iu");
    for (const r of rows) {
      const m = [twins?.[r.x], r.x].filter(Boolean).map((raw) => rx(raw).exec(text)).find(Boolean);
      if (m?.[0]) hits.push({ at: m.index, end: m.index + m[0].length, row: r, open: /\}[.!?]?$/.test(r.x) });
    }
    hits.sort((a, b) => a.at - b.at || b.end - a.end);
    const out = []; let at = 0;
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i]; if (h.at < at) continue;
      if (/[\p{L}]/u.test(text.slice(at, h.at))) out.push({ s: text.slice(at, h.at), row: null }); else h.at = at;
      const nextAt = hits.slice(i + 1).find((x) => x.at >= h.end)?.at ?? text.length, gap = text.slice(h.end, nextAt);
      // One that ends on a name filled in ("... from {list}.") runs on to the next line: where the name stops is not known.
      const end = h.open || !/[\p{L}]/u.test(gap) ? nextAt : h.end;
      out.push({ s: text.slice(h.at, end), row: h.row }); at = end;
    }
    if (at < text.length) out.push({ s: text.slice(at), row: null });
    return out;
  };
  // ---- A voice as a text file, and back (1.83.0, the owner's ask): every line under a heading that names its place, to copy
  // out, load, paste, audit and save. A heading may be the plain ones of the voice writer ("# Flies") or carry the place itself
  // ("# Flies, joined to another line [move.fly/tail]"), as the files written here do. ----
  const CALMS = ["friend", "harmless"], REMARKS = ["look", "tell", "heart", "again", "missed"], KINDS = ["beast", "undead", "construct", "spirit"];
  /** Whether a path is a place a voice keeps lines at. */
  L.voicePathOk = (to = "") => {
    const k = String(to).split("/"), n = k.length;
    if (FACT.has(k[0])) return n === 2 && ["lead", "tail"].includes(k[1]);
    if (k[0] === "_certain") return n === 2 && L.VOICE_CERTAIN.includes(k[1]);
    if (k[0] === "_moment") return n === 2 && L.VOICE_MOMENTS.includes(k[1]);
    if (k[0] === "_momentKind") return n === 3 && KINDS.includes(k[1]) && L.VOICE_MOMENTS.includes(k[2]);
    if (k[0] === "_ghost") return n === 3 && /^armour\./.test(k[1]) && FACT.has(k[1]) && ["lead", "tail"].includes(k[2]);
    if (k[0] === "_calm") return n === 2 && CALMS.includes(k[1]);
    if (k[0] === "_told") return n === 2 && FACT.has(k[1]);
    if (k[0] === "_people") return n === 3 && (k[1] === "frames" ? ["low", "mid", "high"].includes(k[2]) : k[1] === "remarks" && REMARKS.includes(k[2]));
    return k[0] === "_self" && /^_self\/\d+\/lines$/.test(to);
  };
  // A voice of the GM's own keeps its lines by the writer's names ("move.fly", "_moment.rain"); the page knows them by path.
  const pathOf = (key) => (FACT.has(key) ? `${key}/lead` : key.startsWith("_moment.") ? `_moment/${key.slice(8)}` : key);
  const keyOf = (to) => (/\/lead$/.test(to) && FACT.has(to.slice(0, -5)) ? to.slice(0, -5) : to.startsWith("_moment/") ? `_moment.${to.slice(8)}` : to);
  /**
   * 1.86.0: whether a file's headings are places in a Size Up voice ("# Walks [move.walk/lead]") and not creatures: most of
   * them are, and there are three at least, or one that carries its place.
   */
  const placed = (heads) => { const hits = heads.filter((h) => L.voiceTextHeading(h)); return hits.length * 2 > heads.length && (hits.length >= 3 || hits.some((h) => L.voiceTextHeading(h).exact)); };
  L.isSizeUpText = (text) => placed(String(text ?? "").split(/\r?\n/).map((x) => x.trim()).filter((x) => /^#+\s*\S/.test(x)));
  /** The same of a book of creature lore already read from such a file: its "creatures" are the places. */
  L.isSizeUpBook = (book) => placed(Object.keys(book ?? {}));
  /** Such a book as the file it was: each place with its lines. */
  L.sizeUpTextOfBook = (book = {}, name = "") => [`Name: ${name}`, ...Object.entries(book).flatMap(([k, e]) => ["", `# ${k}`, ...["common", "learned", "secret"].flatMap((b) => e?.[b] ?? [])])].join("\n");
  /** The heading a line names, as { to (path), label, needs, exact }, or null. "_certain" is the opening for every roll. */
  L.voiceTextHeading = (line = "") => {
    const x = String(line).replace(/^#+\s*/, "").trim(), at = /\[([^[\]]+)\]$/.exec(x)?.[1]?.trim();
    if (at) return L.voicePathOk(at) || at === "_certain" ? { to: at, label: x.replace(/\s*\[[^[\]]+\]$/, ""), needs: L.voiceLineWords(at).needs, exact: true } : null;
    const h = L.sizeUpHeading(x);
    return h ? { to: pathOf(h.to), label: h.label, needs: h.needs, exact: false } : null;
  };
  /** Lines by place written as a voice file. `words(to)` says a place in words. */
  L.voiceTextOf = (lists, { name = "", base = "", words = (to) => to } = {}) => {
    const out = [`Name: ${name}`, ...(base ? [`Built on: ${base}`] : [])];
    for (const [to, list] of lists) if (list.length) out.push("", `# ${words(to)} [${to}]`, ...list);
    return `${out.join("\n")}\n`;
  };
  /** The rows of one voice as lists by place, those switched off left out. */
  L.voiceRowLists = (rows = []) => { const m = new Map(); for (const r of rows) if (!r.off) m.set(r.to, [...(m.get(r.to) ?? []), r.x]); return m; };
  /**
   * What a file or a paste holds: [{ name, base, items: [{ n (line number), to, x }], problems: [{ n, reason, word, heading }] }], one for
   * each voice in it (a "Name:" line starts the next). Lines are made ready for their place; one that cannot be told is a problem.
   */
  L.voiceTextRead = (text = "", { name = "" } = {}) => {
    const docs = [], fresh = () => ({ name: "", base: null, items: [], problems: [] });
    let d = fresh(), at = null, begun = false;
    const done = () => { if (begun) docs.push({ ...d, name: d.name || name }); };
    String(text ?? "").replace(/^\ufeff/, "").split(/\r\n|\r|\n/).forEach((raw, i) => {
      const line = raw.trim(), n = i + 1;
      if (!line) return;
      const meta = /^(name|voice|built on)\s*:\s*(.+)$/i.exec(line.replace(/^#+\s*/, ""));
      if (meta) {
        if (/^built/i.test(meta[1])) { d.base = BASE_OF.get(headingKey(meta[2])) ?? null; return; }
        if (d.name || d.items.length || d.problems.length) { done(); d = fresh(); }
        d.name = meta[2].trim().slice(0, 60); at = null; begun = true; return;
      }
      begun = true;
      if (/^#/.test(line)) { const h = L.voiceTextHeading(line); at = h ?? false; if (!h) d.problems.push({ n, reason: "heading", heading: line.replace(/^#+\s*/, "") }); return; }
      if (at === false) return;
      if (!at) { d.problems.push({ n, reason: "noHeading" }); return; }
      const got = L.voiceLineReady(at.to, line.replace(/^[-*\u2022]\s+/, ""));
      if (got.problems.length) d.problems.push(...got.problems.map((p) => ({ n, ...p, x: got.x })));
      else d.items.push({ n, to: at.to, x: got.x });
    });
    done();
    return docs;
  };
  /** The voice a name means: one that ships, or one of the GM's own; null for a new one. */
  L.voiceNamed = (name = "", own = [], t = (k) => k) => {
    const k = headingKey(name);
    if (!k) return null;
    const mine = own.find((o) => headingKey(o.name) === k);
    return mine ? L.ownSizeUpKey(mine.id) : BASE_OF.get(k) ?? L.VOICES.find((v) => headingKey(t(`LOREKEEPER.SizeLib.${v}`)) === k) ?? null;
  };
  /**
   * What a file would change in a voice, given the voice's rows as they stand (none for a new one): { same (how many), changed: [{ row, x, n }],
   * added: [{ to, x, n }], missing: [row] (in the voice, under a heading of the file, and not in it), problems, look: [{ n, x, flags }] }.
   * Between two lines both have, as many new lines as old ones are the old ones reworded; otherwise they are new.
   */
  L.voiceTextDiff = (doc, rows = [], { shipped = false } = {}) => {
    const out = { same: 0, changed: [], added: [], missing: [], problems: [...(doc?.problems ?? [])], look: [] };
    const items = doc?.items ?? [], has = new Set(rows.map((r) => r.x)), places = new Set(rows.map((r) => r.to)), seen = new Set(), lists = new Map();
    for (const it of items) {
      // What belongs to one that ships and has no place in the other kind.
      if (it.to.startsWith("_self/") && !places.has(it.to)) { out.problems.push({ n: it.n, reason: "self" }); continue; }
      if (it.to === "_certain" && shipped) { if (rows.some((r) => r.to.startsWith("_certain/") && r.x === it.x)) out.same++; else out.problems.push({ n: it.n, reason: "opening" }); continue; }
      if (seen.has(`${it.to}|${it.x}`)) { out.problems.push({ n: it.n, reason: "twice" }); continue; }
      seen.add(`${it.to}|${it.x}`); lists.set(it.to, [...(lists.get(it.to) ?? []), it]);
    }
    for (const [to, list] of lists) {
      const now = rows.filter((r) => r.to === to), index = new Map(now.map((r, i) => [r.x, i]));
      let from = -1, wait = [];
      const close = (upto) => {
        const gap = now.slice(from + 1, Math.max(from + 1, upto)).filter((r) => !r.off && !seen.has(`${to}|${r.x}`));
        // The words it ships with, brought back.
        if (gap.length && gap.length === wait.length) wait.forEach((it, i) => out.changed.push({ row: gap[i], x: it.x, n: it.n }));
        else { for (const it of wait) out.added.push(it); out.missing.push(...gap); }
        wait = [];
      };
      for (const it of list) {
        const i = index.get(it.x);
        if (i === undefined) { if (has.has(it.x)) out.problems.push({ n: it.n, reason: "twice" }); else wait.push(it); continue; }
        out.same++;
        if (i > from) { close(i); from = i; }
      }
      close(now.length);
    }
    const starts = new Map(), all = items.filter((it) => !/\/tail$/.test(it.to));
    for (const it of all) starts.set(firstThree(it.x), (starts.get(firstThree(it.x)) ?? 0) + 1);
    for (const it of items) {
      const flags = [...(wordCount(it.x) > L.VOICE_LONG ? ["long"] : []), ...(!/\/tail$/.test(it.to) && starts.get(firstThree(it.x)) > L.VOICE_SAME ? ["same"] : [])];
      if (flags.length) out.look.push({ n: it.n, x: it.x, flags });
    }
    out.problems.sort((a, b) => a.n - b.n);
    return out;
  };
  /** The GM's changes with a file's laid in, for a voice that ships. `drop`: what the file leaves out is switched off, never the last of its place. */
  L.voiceTextApply = (saved, v, diff, rows = [], { drop = false } = {}) => {
    let edits = L.voiceEditsOf(saved);
    for (const c of diff.changed) edits = L.voiceEditPut(edits, { v, to: c.row.to, o: c.row.o, was: c.row.x, x: c.x });
    for (const a of diff.added) edits = L.voiceEditPut(edits, { v, to: a.to, o: "", x: a.x });
    if (drop) {
      const left = new Map();
      for (const r of rows) if (!r.off) left.set(r.to, (left.get(r.to) ?? 0) + 1);
      for (const a of diff.added) left.set(a.to, (left.get(a.to) ?? 0) + 1);
      for (const r of diff.missing) { if (left.get(r.to) < 2) continue; left.set(r.to, left.get(r.to) - 1); edits = L.voiceEditPut(edits, { v, to: r.to, o: r.o, was: r.x, ...(r.o ? { off: true } : { clear: true }) }); }
    }
    return edits;
  };
  // ---- Size Up lines (1.84.0, the owner's pick A, "all blocks or 1"): a voice as one text in blocks, each a thing it tells (its
  // own sentences and the ends of others together), written in as text and laid back over the voice. ----
  L.VOICE_SECTIONS = Object.freeze(["moves", "armour", "fights", "gifts", "sees", "hurt", "weak", "shrugs", "size", "pack", "traits", "moment", "sure", "calm", "self", "people"]);
  const SECTION = { move: "moves", armour: "armour", _ghost: "armour", fights: "fights", gifts: "gifts", spells: "gifts", truesight: "sees", blindsight: "sees", dark: "sees", hale: "hurt", bloodied: "hurt", neardeath: "hurt",
    weak: "weak", frailty: "weak", weaksave: "weak", feeble: "weak", slow: "weak", nodark: "weak", thinguard: "weak", resists: "shrugs", ignores: "shrugs", legres: "shrugs", legresspent: "shrugs", size: "size", pack: "pack", trait: "traits",
    _moment: "moment", _momentKind: "moment", _certain: "sure", _calm: "calm", _told: "self", _self: "self", _people: "people" };
  L.voiceSectionOf = (to = "") => SECTION[String(to).split(/[/.]/)[0]] ?? "traits";
  /** The block a place is in: its lead and its tail are one. */
  L.voiceBlockOf = (to = "") => String(to).replace(/\/(?:lead|tail)$/, "");
  /** The places given, as blocks in reading order: [{ id, section, places: [to] }]. */
  L.voiceBlocks = (places = []) => {
    const by = new Map();
    for (const to of places) { const id = L.voiceBlockOf(to); if (!by.has(id)) by.set(id, { id, section: L.voiceSectionOf(to), places: [] }); if (!by.get(id).places.includes(to)) by.get(id).places.push(to); }
    return [...by.values()].map((b, i) => ({ b, i })).sort((x, y) => L.VOICE_SECTIONS.indexOf(x.b.section) - L.VOICE_SECTIONS.indexOf(y.b.section) || x.i - y.i).map((x) => x.b);
  };
  /**
   * What the places written over would change: `drafts` a Map of place to its text, a line each; `rows` the voice's rows. Returns
   * { diff (as voiceTextDiff's), on (rows switched on again), problems: [{ to, n, reason, word }], count }. A line left alone is
   * never touched, a line taken out is switched off, and a place that ships with lines keeps at least one.
   */
  L.voiceDraftDiff = (drafts = new Map(), rows = [], { shipped = false } = {}) => {
    const live = rows.filter((r) => !r.off), items = [], on = [], problems = [], emptied = [], at = new Map();
    let k = 0;
    for (const [to, text] of drafts) {
      const here = live.filter((r) => r.to === to), known = new Set(here.map((r) => r.x)); let any = false;
      String(text ?? "").split(/\r\n|\r|\n/).forEach((raw, i) => {
        const line = raw.trim(), n = i + 1; if (!line) return;
        any = true;
        const got = known.has(line) ? { x: line, problems: [] } : L.voiceLineReady(to, line.replace(/^[-*\u2022]\s+/, ""));
        if (got.problems.length) { problems.push(...got.problems.map((p) => ({ to, n, ...p }))); return; }
        const back = known.has(got.x) ? null : rows.find((r) => r.off && r.to === to && r.x === got.x);
        if (back) { if (!on.includes(back)) on.push(back); return; }
        k++; at.set(k, { to, n }); items.push({ n: k, to, x: got.x });
      });
      if (!any && here.length) { if (shipped) problems.push({ to, n: 0, reason: "last" }); else emptied.push(...here); }
    }
    const diff = L.voiceTextDiff({ items, problems: [] }, live, { shipped });
    // A place told only by lines switched on again: all it had is taken out.
    for (const to of new Set(on.map((r) => r.to))) if (!items.some((it) => it.to === to)) diff.missing.push(...live.filter((r) => r.to === to));
    diff.missing.push(...emptied);
    problems.push(...diff.problems.map((p) => ({ ...p, ...(at.get(p.n) ?? {}) })));
    return { diff, on, problems, count: diff.changed.length + diff.added.length + diff.missing.length + on.length };
  };
  /** The GM's changes with the places written over laid in, for a voice that ships. */
  L.voiceDraftApply = (saved, v, { diff, on = [] }, rows = []) => {
    let edits = L.voiceEditsOf(saved);
    for (const r of on) edits = L.voiceEditPut(edits, { v, to: r.to, o: r.o, was: r.x, off: false });
    return L.voiceTextApply(edits, v, diff, rows.map((r) => (on.includes(r) ? { ...r, off: false } : r)), { drop: true });
  };
  /** The voice a told read is in and the block of its first line that is known, or null: for the card's own button. */
  L.voiceOfSaid = (said = [], rows = [], twins = {}) => {
    let best = null;
    for (const v of new Set(rows.map((r) => r.v))) {
      const mine = rows.filter((r) => r.v === v && !r.off), cuts = said.flatMap((s) => L.voiceLineCuts(s, mine, twins[v] ?? null)).filter((c) => c.row && c.row.x.length > 12);
      const n = cuts.reduce((sum, c) => sum + c.s.length, 0);
      if (n > (best?.n ?? 0)) best = { v, n, to: (cuts.find((c) => !/^_/.test(c.row.to)) ?? cuts[0]).row.to };
    }
    return best;
  };
  /** A voice of the GM's own, its lines by place. */
  L.ownVoiceLists = (own = {}) => new Map(Object.entries(L.sizeUpVoiceFromProse(own.prose ?? "").lines).map(([k, list]) => [pathOf(k), [...list]]));
  /** The same lists with a file's lines laid in (`drop`: what it leaves out is taken out). */
  L.ownVoiceLaid = (lists, diff, { drop = false } = {}) => {
    const now = new Map([...lists].map(([to, list]) => [to, [...list]]));
    for (const c of diff.changed) now.set(c.row.to, now.get(c.row.to).map((x) => (x === c.row.x ? c.x : x)));
    for (const a of diff.added) now.set(a.to, [...(now.get(a.to) ?? []), a.x]);
    if (drop) for (const r of diff.missing) now.set(r.to, now.get(r.to).filter((x) => x !== r.x));
    return new Map([...now].filter(([, list]) => list.length));
  };
  let editedFrom = null, editedKey = "", editedBank = null;
  /** The bank with the world's changes, worked out again only when they or the bank change. */
  const withEdits = (bank) => {
    const saved = L.setting?.("voiceEdits");
    if (!bank || !Array.isArray(saved) || !saved.length) return bank;
    const key = JSON.stringify(saved);
    if (bank !== editedFrom || key !== editedKey) { editedBank = L.applyVoiceEdits(bank, saved); editedFrom = bank; editedKey = key; }
    return editedBank;
  };
  /** The bank as a read tells it: the campaign's own lines over the module's, the GM's changes over both. */
  L.loadVoiceBank = async () => withEdits(await L.loadVoiceBankShipped());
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
  L.voicedLines = async (gather, { actor = null, seed = "", max = Infinity, t = (k) => k, extra = [], moment = null, band = undefined, fight = false, name = "", masked = false, tokenName = null, told = undefined, used = L.sizeUpHeard, person: whoNow = undefined, foe = false, personal = !fight && !foe, room = Infinity } = {}) => {
    if (L.setting?.("sizeUpVoice") === false) return null;
    const bank = await L.loadVoiceBank();
    if (!bank) return null;
    // In a fight what the stat block tells (how fast, what to watch) goes before its size and kin.
    const facts0 = L.voiceFacts(gather(L.voiceCapture)), more = extra.filter(Boolean);
    // 1.86.0: what is worth hearing first, and what is like everyone else's left out while there is more to tell.
    const factsRaw = L.tellingFacts(fight ? [...facts0, ...more] : [...more, ...facts0], { fight, foe }).slice(0, max);
    if (!factsRaw.length && !moment) return null;
    const book = L.voiceNow?.() ?? null;
    // 1.47.0: the library's draw, made once for the whole read (the caller passes it to each part); null: no voice is on.
    const pick = told === undefined ? L.sizeUpVoiceForRead() : told;
    if (!pick) return null;
    // 1.76.0: the teller sizing up himself, or his own (the voice's own teller and kin): the voice's own few words for them.
    // Said once: the weak spots' read (`foe`) of him says nothing.
    const self = L.voiceSelfLines(bank.voices?.[pick.own ? null : pick.id], name || actor?.name);
    if (self.length) return foe ? [] : [self[seedOf(`${seed}|self`) % self.length]];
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
    const person = whoNow !== undefined ? whoNow : L.voicePerson(actor, { opener: found, openerTold: opener.length > 0, disguised: L.openerDisguised({ masked, tokenName, actorName: actor?.name ?? name }), shown: masked ? "" : tokenName ?? "" }), twins = person ? (pick.own ? voice._twins : bank.people?.[pick.id]) ?? null : null;
    // 1.86.0: arms are said as a teller would: "its bite and claw", "his warhammer".
    const facts = factsRaw.map((f) => (f.id === "fights" ? { ...f, words: { ...f.words, list: L.armsSaid(f.words?.list, twins ? person : null) } } : f));
    const legless = L.voiceLegless({ name: name || actor?.name, kind, walk: mv.walk === undefined ? 30 : Number(mv.walk) || 0, swim: Number(mv.swim) || 0 });
    // 1.76.0: a ghost, a flying skull or an animated broom has no wings either, hover or no.
    const wingless = L.voiceWingless({ hover: mv.hover, name: name || actor?.name }) || ghost || (["undead", "construct"].includes(kind) && !WINGED_NAME.test(name || actor?.name || "") && !feats.some((n) => /\b(?:flyby|dive|wing)/i.test(String(n ?? ""))));
    // 1.76.0: a vampire's healing is stopped by holy water; the undead the sun does not hurt are not told to wait for dawn.
    const holy = feats.some((n) => /\bvampire weakness|\bstake to the heart\b|\bharmed by running water\b/i.test(String(n ?? "")));
    const sunproof = kind === "undead" && !feats.some((n) => /\bsun|\blight sensitivity|\bvampire weakness/i.test(String(n ?? "")));
    let world = null;
    try { world = L.campaignNow?.() ?? null; } catch { world = null; }
    const read = L.voicedReadWithin(facts, { bank, voice, kind, seed, band, moment, opener, fight, brief: pick.much === "brief", used, coat, wingless, ghost, bloodless, world, name: name || actor?.name || "", kin: actor?.system?.details?.type?.value ?? "", person, legless, holy, sunproof, told: personal, lone: foe,
      plain: (f) => (f.plain ?? (f.key ? (twins?.[t(f.key)] ? fill(L.personLine(t(f.key), person, twins), f.words ?? {}) : t(f.key, f.words)) : "")) }, room);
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
