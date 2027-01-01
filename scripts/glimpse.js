globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Size up: what a player learns of a creature from one roll, scaled by the
// result. Pure; the world side rolls, reads the flag and sends.
(() => {
  const L = globalThis.Lorekeeper;
  const HOUR_MS = 60 * 60 * 1000;
  // 1.76.0: where no labels are given, an ability is still said as a word ("Strength", never "str").
  const ABILITY_WORDS = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };

  /** "a medium undead": the size and type words the sheet uses, lower-cased, through the language file. */
  L.creatureLook = (actor, { labels = { sizes: {}, types: {} }, t = (k) => k } = {}) => {
    const sizeKey = String(actor?.system?.traits?.size ?? "").toLowerCase();
    const typeKey = String(L.typeSpelled ? L.typeSpelled(actor?.system?.details?.type?.value) : actor?.system?.details?.type?.value ?? "").toLowerCase();
    const size = String(labels.sizes?.[sizeKey] ?? "").toLowerCase();
    // 1.73.2: an imported sheet types the book's note in ("Humanoid (Any Race)"); no one says it.
    const type = String(labels.types?.[typeKey] ?? typeKey.replace(/\s*\(any\b[^)]*\)/, "")).toLowerCase();
    if (!size && !type) return t("LOREKEEPER.Glimpse.LookUnknown");
    if (!type) return t("LOREKEEPER.Glimpse.LookSize", { size });
    if (!size) return t("LOREKEEPER.Glimpse.LookType", { type });
    return t("LOREKEEPER.Glimpse.Look", { size, type });
  };

  /** A word for the creature's challenge against the character's level; never a number. */
  L.dangerWord = (cr, level) => {
    if (cr === null || cr === undefined || level === null || level === undefined) return null;
    const c = Number(cr), l = Number(level);
    if (!Number.isFinite(c) || !Number.isFinite(l) || l <= 0) return null;
    if (c < l / 4) return "harmless";
    if (c < l / 2) return "wary";
    if (c <= l) return "dangerous";
    return "deadly";
  };

  /**
   * What the roll earns. Below Common: nothing but the look. From Common up:
   * the danger word and every earned band the party does not hold, in full.
   */
  L.glimpseFor = ({ total, skill, natural = null, dcs = L.DEFAULT_DCS, held = [], harvested = {}, danger = null } = {}) => {
    const { band } = L.earnedBand({ total, skill, natural, dcs });
    if (!band) return { band: null, danger: null, texts: {} };
    // Every earned band the party lacks, whole: a held band is never a partial one, or a later roll could never finish it.
    const texts = {};
    for (const b of L.bandsToSend(band, held)) texts[b] = [...(harvested[b] ?? [])];
    for (const b of Object.keys(texts)) if (!texts[b].length) delete texts[b];
    return { band, danger: danger ?? null, texts };
  };

  /**
   * Three rolls on one face, side by side (0.100.0): a miss, one just over Common and one over
   * Secret, each with the band it earns and the first line it would hand; nothing is rolled, sent or kept.
   */
  L.sizeUpSamples = ({ harvested = {}, dcs = L.DEFAULT_DCS } = {}) => [Math.max(1, dcs.common - 4), dcs.common + 1, dcs.secret + 1].map((total) => {
    const { band } = L.earnedBand({ total, skill: "his", dcs });
    const sent = band ? L.bandsToSend(band, []).filter((b) => (harvested[b] ?? []).length) : [];
    const deepest = sent.at(-1) ?? null;
    return { total, band, deepest, bands: sent.length, line: deepest ? String(harvested[deepest][0] ?? "") : "" };
  });
  L.sizeUpSamplesHtml = (samples = [], { name = "", t = (k) => k } = {}) => `<div class="lk-try-three">${samples.map((x) => `<div class="lk-try-sample">`
    + `<span class="lk-try-total">${x.total}</span><b>${L.escape(name)}</b>`
    + `<span class="lk-try-band${x.deepest ? ` lk-tier-${L.escape(x.deepest)}` : ""}">${L.escape(x.deepest ? t(`LOREKEEPER.Tier.${x.deepest}`) : t("LOREKEEPER.Try.Nothing"))}</span>`
    + `<p>${L.escape(x.line || t("LOREKEEPER.Try.OnlyLook"))}</p>${x.bands > 1 ? `<small class="lk-muted">${L.escape(t("LOREKEEPER.Try.AndMore"))}</small>` : ""}</div>`).join("")}</div>`;

  /** A character's glimpse of a subject stays fresh for an hour. */
  // 1.86.0: of the same kind of read: a look at how they fight is no repeat of a talk with them. A stamp with no kind counts for both.
  L.sizeUpFresh = (entry, characterKey, now = Date.now(), mode = null) => {
    const was = entry?.sizedUpAs?.[characterKey] ?? null;
    if (mode && was && was !== mode) return false;
    const at = Date.parse(entry?.sizedUp?.[characterKey] ?? "");
    return Number.isFinite(at) && now - at < HOUR_MS;
  };
  L.stampSizeUp = (record, subjectKey, characterKey, at, mode = null) => {
    const next = structuredClone(record);
    const e = next.subjects?.[subjectKey];
    if (!e) return next;
    e.sizedUp = { ...(e.sizedUp ?? {}), [characterKey]: at };
    if (mode) e.sizedUpAs = { ...(e.sizedUpAs ?? {}), [characterKey]: mode };
    return next;
  };

  // ---- the fight read ----
  const listOf = (trait) => {
    const v = trait?.value;
    const base = v instanceof Set ? [...v] : Array.isArray(v) ? v : [];
    const raw = String(trait?.custom ?? "").split(";").map((x) => x.trim()).filter(Boolean);
    // 1.73.2: an imported sheet types the rule out, its first words often ticked as types already ("bludgeoning, piercing" and
    // then "And Slashing From Nonmagical Attacks"): told as the blows it means.
    const ran = raw.some((x) => /^and\s+slashing\b.*non-?\s?magical/i.test(x));
    return { base: ran ? base.filter((k) => !/^(?:bludgeoning|piercing|slashing)$/.test(k)) : base, custom: raw.map(L.sheetHarm).filter(Boolean) };
  };
  /** A harm as a teller would say it (1.73.2): "Bludgeoning, Piercing, And Slashing From Nonmagical Attacks" is nonmagical blows. */
  L.sheetHarm = (text) => String(text ?? "").replace(/\s+senses\b.*$/i, "").replace(/\s*\([^)]*\)/g, "")
    .replace(/(?:non-?\s?magical\s+)?(?:bludgeoning,?\s*(?:and\s+)?)?(?:piercing,?\s*)?(?:and\s+)?slashing(?:\s+(?:damage\s+)?from\s+non-?\s?magical\s+(?:attacks|weapons)(.*))?$/i, (m, but) => {
      if (!/non-?\s?magical/i.test(m)) return m.replace(/^and\s+/i, "");
      const metal = /silver/i.test(but ?? "") ? "silver" : /adamantine/i.test(but ?? "") ? "adamantine" : "";
      return metal ? `blows neither magical nor ${metal}` : "nonmagical blows";
    }).trim();
  const named = (keys, labels) => keys.map((k) => labels?.[k] ?? k);
  // dnd5e 5.3 moved a creature's senses under senses.ranges and warns on the old keys; read the new place first (1.19.2).
  const SENSE_KEYS = ["darkvision", "blindsight", "tremorsense", "truesight"];
  /** An actor's sense ranges ({ darkvision, blindsight, tremorsense, truesight }) from senses.ranges, else the old keys. Pure. */
  L.senseRanges = (senses) => {
    const s = senses && typeof senses === "object" ? senses : {};
    const r = s.ranges && typeof s.ranges === "object" ? s.ranges : null;
    return Object.fromEntries(SENSE_KEYS.map((k) => [k, r ? r[k] : s[k]]));
  };
  const saveOf = (ability) => { const s = ability?.save; const n = Number(typeof s === "object" && s !== null ? s.value : s); return Number.isFinite(n) ? n : null; };

  // ---- What each band reveals (0.101.0): every fact Size Up can tell, the band that unlocks it ----
  /**
   * The facts in their groups, each with the band it unlocks at as before (`def`); "any" is any roll, even a miss, "off"
   * never. The new ones start off, so a world sees no change until its GM chooses.
   */
  L.SIZEUP_FACTS = Object.freeze([
    { id: "moves", group: "glance", def: "any" }, { id: "armour", group: "glance", def: "any" }, { id: "exactAc", group: "glance", def: "off", isNew: true },
    { id: "weapons", group: "glance", def: "any" }, { id: "hurt", group: "glance", def: "off", isNew: true }, { id: "wounds", group: "glance", def: "common" }, { id: "nerve", group: "glance", def: "common" }, { id: "senses", group: "glance", def: "common" },
    { id: "weak", group: "weak", def: "learned" }, { id: "resists", group: "weak", def: "learned" }, { id: "ignores", group: "weak", def: "learned" },
    { id: "weakSave", group: "weak", def: "learned" }, { id: "slow", group: "weak", def: "learned" }, { id: "blind", group: "weak", def: "learned" },
    { id: "thinGuard", group: "weak", def: "learned" }, { id: "feeble", group: "weak", def: "learned" },
    { id: "legres", group: "power", def: "learned" }, { id: "how", group: "power", def: "learned" }, { id: "gifts", group: "power", def: "secret" },
    { id: "spells", group: "power", def: "off", isNew: true }
  ].map((f) => Object.freeze(f)));
  L.FACT_BANDS = Object.freeze(["off", "any", "common", "learned", "secret"]);
  const DEF_FACTS = Object.fromEntries(L.SIZEUP_FACTS.map((f) => [f.id, f.def]));
  /** Ready-made choices: today's, a stingier and a more generous one, and one that gives numbers. */
  L.SIZEUP_PRESETS = Object.freeze({
    now: DEF_FACTS,
    stingy: { ...DEF_FACTS, senses: "learned", weak: "secret", resists: "secret", ignores: "secret", weakSave: "secret", slow: "secret", blind: "secret", thinGuard: "secret", feeble: "secret", legres: "secret", how: "secret" },
    generous: { ...DEF_FACTS, senses: "any", hurt: "any", weak: "common", resists: "common", ignores: "common", weakSave: "learned", slow: "common", blind: "common", thinGuard: "common", feeble: "learned", gifts: "learned", spells: "learned" },
    numbers: { ...DEF_FACTS, exactAc: "learned", hurt: "common", spells: "secret" }
  });
  /** A world's choices over the defaults; anything unknown is dropped. */
  L.factConfig = (saved = {}) => Object.fromEntries(L.SIZEUP_FACTS.map((f) => [f.id, L.FACT_BANDS.includes(saved?.[f.id]) ? saved[f.id] : f.def]));
  /** Which preset these choices are, or null for the GM's own mix. */
  L.factPreset = (cfg) => Object.entries(L.SIZEUP_PRESETS).find(([, p]) => L.SIZEUP_FACTS.every((f) => p[f.id] === cfg[f.id]))?.[0] ?? null;
  const RANK = { any: 0, common: 1, learned: 2, secret: 3 };
  /** Whether a fact is told to a read that earned `band` (null: a miss, which still sees what any roll sees). */
  L.factShown = (cfg, id, band) => { const at = (cfg ?? DEF_FACTS)[id] ?? DEF_FACTS[id]; return at !== "off" && at !== undefined && (at === "any" || (!!band && RANK[band] >= RANK[at])); };

  /** 1.86.1: a condition as what can be done to someone ("charmed", "knocked prone"), or null for one with no such word. */
  const DONE_TO = { prone: "knocked prone", unconscious: "knocked out", exhaustion: "exhausted", bleeding: "made to bleed", burning: "set alight" };
  L.conditionSaid = (c) => { const k = String(c ?? "").trim().toLowerCase(); return DONE_TO[k] ?? (/^[a-z]+ed$/.test(k) ? k : null); };

  /**
   * What a reader learns of a foe mid-fight, as lines through the language
   * file: what it is weak to, what it shrugs off, what it ignores, its
   * weakest save, and how it fights when its Morale is written.
   */
  L.foeContext = (actor, { sections = {}, labels = {}, t = (k) => k, band = "secret", facts = null } = {}) => {
    const traits = actor?.system?.traits ?? {};
    const lines = [];
    // Each line only where the world's choices tell it at this band (0.101.0); without choices, as before.
    const shown = (id) => L.factShown(facts ?? DEF_FACTS, id, band);
    const push = (id, line) => { if (shown(id)) lines.push(line); };
    const join = (keys, custom, map) => [...named(keys, map), ...custom].join(", ");
    const dv = listOf(traits.dv), dr = listOf(traits.dr), di = listOf(traits.di), ci = listOf(traits.ci);
    const weak = join(dv.base, dv.custom, labels.damage);
    if (weak) push("weak", t("LOREKEEPER.Fight.Weak", { list: weak }));
    const resists = join(dr.base, dr.custom, labels.damage);
    if (resists) push("resists", t("LOREKEEPER.Fight.Resists", { list: resists }));
    // 1.86.1: a condition is no harm ("no hurting it with Charmed"), so it has a plain line of its own; one with no word for it stays.
    const held = [...ci.base, ...ci.custom].map((c) => [c, L.conditionSaid(c)]), calm = held.map(([, w]) => w).filter(Boolean), odd = (x) => held.some(([c, w]) => c === x && !w);
    const ignores = [join(di.base, di.custom, labels.damage), join(ci.base.filter(odd), ci.custom.filter(odd), labels.conditions)].filter(Boolean).join(", ");
    if (ignores) push("ignores", t("LOREKEEPER.Fight.Ignores", { list: ignores }));
    if (calm.length) push("ignores", t("LOREKEEPER.Fight.Steady", { what: calm.length > 1 ? `${calm.slice(0, -1).join(", ")} or ${calm.at(-1)}` : calm[0] }));
    const saves = Object.entries(actor?.system?.abilities ?? {}).map(([k, a]) => [k, saveOf(a)]).filter(([, n]) => n !== null);
    if (saves.length) { saves.sort((a, b) => a[1] - b[1]); push("weakSave", t("LOREKEEPER.Fight.WeakSave", { ability: labels.abilities?.[saves[0][0]] ?? ABILITY_WORDS[saves[0][0]] ?? saves[0][0] })); }
    // Soft spots off the stat block, each only when true.
    const attrs = actor?.system?.attributes ?? {};
    const move = attrs.movement ?? {};
    const walk = Number(move.walk);
    const otherWays = ["fly", "swim", "burrow", "climb"].some((k) => Number(move[k]) > 0);
    if (Number.isFinite(walk) && walk > 0 && walk < 30 && !otherWays) push("slow", t("LOREKEEPER.Fight.Slow"));
    const senses = L.senseRanges(attrs.senses);
    const sensesKnown = SENSE_KEYS.some((k) => senses[k] !== undefined);
    if (sensesKnown && !SENSE_KEYS.some((k) => Number(senses[k]) > 0)) push("blind", t("LOREKEEPER.Fight.Blind"));
    const ac = Number(attrs.ac?.value);
    if (Number.isFinite(ac) && ac > 0 && ac <= 12) push("thinGuard", t("LOREKEEPER.Fight.ThinGuard"));
    const feeble = Object.entries(actor?.system?.abilities ?? {}).filter(([, a]) => Number.isFinite(Number(a?.value)) && Number(a.value) <= 6).map(([k]) => labels.abilities?.[k] ?? ABILITY_WORDS[k] ?? k);
    if (feeble.length) push("feeble", t("LOREKEEPER.Fight.Feeble", { list: feeble.join(", ") }));
    const legres = actor?.system?.resources?.legres ?? {};
    if (Number(legres.max) > 0) push("legres", Number(legres.value) > 0 ? t("LOREKEEPER.Fight.LegRes", { count: Number(legres.value) }) : t("LOREKEEPER.Fight.LegResSpent"));
    const how = String(sections?.Morale ?? "").trim();
    if (how) push("how", t("LOREKEEPER.Fight.How", { text: how }));
    return lines;
  };

  /**
   * The same read as foeContext, cut to the few short tags the combat tracker carries beside the foe (0.97.0)
   * : what hurts it, what it shrugs off, what it ignores, its weakest save, its legendary resistance left.
   */
  L.foeTags = (actor, opts = {}) => L.foeTagKinds(actor, opts).map((x) => x.text);
  /** The same tags with the fact each one tells (1.54.1), so the tracker can redraw a kept tag from the creature as it is now. */
  L.foeTagKinds = (actor, { labels = {}, t = (k) => k, band = "secret", facts = null } = {}) => {
    const traits = actor?.system?.traits ?? {};
    const tags = [];
    const shown = (id) => L.factShown(facts ?? DEF_FACTS, id, band);
    const join = (trait, map) => { const x = listOf(trait); return [...named(x.base, map), ...x.custom].join(", "); };
    const weak = join(traits.dv, labels.damage);
    if (weak && shown("weak")) tags.push({ kind: "weak", text: t("LOREKEEPER.FightTag.Weak", { list: weak }) });
    const resists = join(traits.dr, labels.damage);
    if (resists && shown("resists")) tags.push({ kind: "resists", text: t("LOREKEEPER.FightTag.Resists", { list: resists }) });
    const ignores = [join(traits.di, labels.damage), join(traits.ci, labels.conditions)].filter(Boolean).join(", ");
    if (ignores && shown("ignores")) tags.push({ kind: "ignores", text: t("LOREKEEPER.FightTag.Ignores", { list: ignores }) });
    const saves = Object.entries(actor?.system?.abilities ?? {}).map(([k, a]) => [k, saveOf(a)]).filter(([, n]) => n !== null).sort((a, b) => a[1] - b[1]);
    if (saves.length && shown("weakSave")) tags.push({ kind: "weakSave", text: t("LOREKEEPER.FightTag.WeakSave", { ability: labels.abilities?.[saves[0][0]] ?? saves[0][0] }) });
    const legres = actor?.system?.resources?.legres ?? {};
    if (Number(legres.max) > 0 && shown("legres")) tags.push({ kind: "legres", text: t("LOREKEEPER.FightTag.LegRes", { count: Number(legres.value) || 0 }) });
    return tags;
  };
  /**
   * A fight tag split into its lead words and the rest (0.167.0, for the tracker's chips): "resists Acid, Fire" is
   * ["resists ", "Acid, Fire"]. The lead is read off this language's own tag words; a tag none matches is all rest.
   */
  L.fightTagParts = (tag, t = (k) => k) => {
    const text = String(tag ?? "");
    const MARK = "\u0001";
    for (const key of ["LOREKEEPER.FightTag.Weak", "LOREKEEPER.FightTag.Resists", "LOREKEEPER.FightTag.Ignores", "LOREKEEPER.FightTag.WeakSave", "LOREKEEPER.FightTag.LegRes"]) {
      const lead = String(t(key, { list: MARK, ability: MARK, count: MARK }) ?? "").split(MARK)[0];
      if (lead && lead !== key && text.startsWith(lead) && text.length > lead.length) return [lead, text.slice(lead.length)];
    }
    return ["", text];
  };
  const TAG_KINDS = { "LOREKEEPER.FightTag.Weak": "weak", "LOREKEEPER.FightTag.Resists": "resists", "LOREKEEPER.FightTag.Ignores": "ignores", "LOREKEEPER.FightTag.WeakSave": "weakSave", "LOREKEEPER.FightTag.LegRes": "legres" };
  /** Which fact a kept tag tells (1.54.1), read off its lead words in this language; null for a tag none matches. */
  L.fightTagKind = (tag, t = (k) => k) => {
    const text = String(tag ?? "");
    const MARK = "\u0001";
    for (const [key, kind] of Object.entries(TAG_KINDS)) {
      const lead = String(t(key, { list: MARK, ability: MARK, count: MARK }) ?? "").split(MARK)[0];
      if (lead && lead !== key && text.startsWith(lead)) return kind;
    }
    return null;
  };
  /**
   * The tracker's tags as the creature stands now (1.54.1, the owner: pills stayed behind). Each kept tag is redrawn from
   * the token's own actor: a resistance an effect gave and lost (a Warband ritual, a buff, Revert) leaves the pill or
   * shortens it, the legendary resistance left counts down, and each fact shows once (two reads of a creature that
   * changed in between kept both words). Only facts the party was told are shown, at the band the notes hold now: a
   * tier the GM took back takes its facts with it. A tag no fact matches is kept as it was.
   */
  L.liveFightTags = (tags = [], actor, { labels = {}, t = (k) => k, facts = null, band = null } = {}) => {
    const live = actor ? L.foeTagKinds(actor, { labels, t, facts, band: band ?? "secret" }) : [];
    const out = [], seen = new Set();
    for (const tag of tags ?? []) {
      const kind = L.fightTagKind(tag, t);
      if (kind && seen.has(kind)) continue;
      if (kind) seen.add(kind);
      const text = kind ? (actor ? live.find((x) => x.kind === kind)?.text : tag) : tag;
      if (text && !out.includes(text)) out.push(text);
    }
    return out;
  };
  /** What a fight read taught, kept on the face for this fight (0.97.0): the tags, who read it, who may see them. */
  L.stampFightNotes = (record, key, { combatId, tags = [], by = "", privateTo = null, band = null, at = new Date().toISOString() } = {}) => {
    const e = record?.subjects?.[key];
    if (!e || !combatId || !tags.length) return record;
    const next = structuredClone(record);
    const was = next.subjects[key].fightNotes;
    const same = was?.combat === combatId;
    // 0.127.0 (review): the one id L.privateRecipient gives is a reader, not letters to spread.
    const ids = L.privateIds(privateTo);
    // The band the reads earned (1.54.1), the best of this fight's: what a tier taken back is measured against.
    const best = [same ? was.band : null, band].filter((b) => L.BANDS.includes(b)).sort((a, b) => L.BANDS.indexOf(b) - L.BANDS.indexOf(a))[0] ?? null;
    next.subjects[key].fightNotes = { combat: combatId, tags: [...new Set([...(same ? was.tags ?? [] : []), ...tags])], by: same && was.by ? was.by : by, at, ...(best ? { band: best } : {}),
      // Seen by everyone once anyone may see them; kept to its readers while every read was private.
      privateTo: same && !was.privateTo ? null : ids ? [...new Set([...(same ? L.privateIds(was.privateTo) ?? [] : []), ...ids])] : null };
    return next;
  };
  /** The tags this viewer may see on a face in this fight, or none. */
  L.fightNotesFor = (entry, combatId, { isGM = false, viewerId = null } = {}) => {
    const f = entry?.fightNotes;
    if (!f || !combatId || f.combat !== combatId) return [];
    if (!isGM && f.privateTo && !L.privateHas(f.privateTo, viewerId)) return [];
    return f.tags ?? [];
  };

  /** The facts' and groups' words, a literal map so every key is in the language file (0.101.0). */
  const FACT_WORDS = {
    moves: ["LOREKEEPER.Facts.Fact.moves", "LOREKEEPER.Facts.Fact.movesHint"], armour: ["LOREKEEPER.Facts.Fact.armour", "LOREKEEPER.Facts.Fact.armourHint"],
    exactAc: ["LOREKEEPER.Facts.Fact.exactAc", "LOREKEEPER.Facts.Fact.exactAcHint"], weapons: ["LOREKEEPER.Facts.Fact.weapons", "LOREKEEPER.Facts.Fact.weaponsHint"],
    hurt: ["LOREKEEPER.Facts.Fact.hurt", "LOREKEEPER.Facts.Fact.hurtHint"], wounds: ["LOREKEEPER.Facts.Fact.wounds", "LOREKEEPER.Facts.Fact.woundsHint"], nerve: ["LOREKEEPER.Facts.Fact.nerve", "LOREKEEPER.Facts.Fact.nerveHint"], senses: ["LOREKEEPER.Facts.Fact.senses", "LOREKEEPER.Facts.Fact.sensesHint"],
    weak: ["LOREKEEPER.Facts.Fact.weak", "LOREKEEPER.Facts.Fact.weakHint"], resists: ["LOREKEEPER.Facts.Fact.resists", "LOREKEEPER.Facts.Fact.resistsHint"],
    ignores: ["LOREKEEPER.Facts.Fact.ignores", "LOREKEEPER.Facts.Fact.ignoresHint"], weakSave: ["LOREKEEPER.Facts.Fact.weakSave", "LOREKEEPER.Facts.Fact.weakSaveHint"],
    slow: ["LOREKEEPER.Facts.Fact.slow", "LOREKEEPER.Facts.Fact.slowHint"], blind: ["LOREKEEPER.Facts.Fact.blind", "LOREKEEPER.Facts.Fact.blindHint"],
    thinGuard: ["LOREKEEPER.Facts.Fact.thinGuard", "LOREKEEPER.Facts.Fact.thinGuardHint"], feeble: ["LOREKEEPER.Facts.Fact.feeble", "LOREKEEPER.Facts.Fact.feebleHint"],
    legres: ["LOREKEEPER.Facts.Fact.legres", "LOREKEEPER.Facts.Fact.legresHint"], how: ["LOREKEEPER.Facts.Fact.how", "LOREKEEPER.Facts.Fact.howHint"],
    gifts: ["LOREKEEPER.Facts.Fact.gifts", "LOREKEEPER.Facts.Fact.giftsHint"], spells: ["LOREKEEPER.Facts.Fact.spells", "LOREKEEPER.Facts.Fact.spellsHint"]
  };
  const GROUP_WORDS = { glance: "LOREKEEPER.Facts.Group.glance", weak: "LOREKEEPER.Facts.Group.weak", power: "LOREKEEPER.Facts.Group.power" };
  const BAND_COL = { off: "LOREKEEPER.Facts.Col.off", any: "LOREKEEPER.Facts.Col.any", common: "LOREKEEPER.Tier.common", learned: "LOREKEEPER.Tier.learned", secret: "LOREKEEPER.Tier.secret" };
  const PRESET_WORDS = { stingy: "LOREKEEPER.Facts.Preset.stingy", now: "LOREKEEPER.Facts.Preset.now", generous: "LOREKEEPER.Facts.Preset.generous", numbers: "LOREKEEPER.Facts.Preset.numbers" };
  /**
   * The table of what each band reveals (0.101.0): presets above, a row a fact under its group with a
   * choice of band, the new facts marked, and whether weak spots are told only in a fight. HTML, every word escaped.
   */
  L.factsTableHtml = (cfg, { fightOnly = true, t = (k) => k } = {}) => {
    const e = L.escape, preset = L.factPreset(cfg);
    const head = `<div class="lk-facts-presets">${Object.keys(L.SIZEUP_PRESETS).map((p) => `<button type="button" data-lk-preset="${p}" class="${p === preset ? "on" : ""}" aria-pressed="${p === preset}">${e(t(PRESET_WORDS[p]))}</button>`).join("")}</div>`;
    const cols = `<div class="lk-facts-row lk-facts-head"><span></span>${L.FACT_BANDS.map((b) => `<span class="lk-facts-col lk-tier-${b}">${e(t(BAND_COL[b]))}</span>`).join("")}</div>`;
    const rows = Object.keys(GROUP_WORDS).map((g) => `<h4 class="lk-facts-group">${e(t(GROUP_WORDS[g]))}</h4>` + L.SIZEUP_FACTS.filter((f) => f.group === g).map((f) => {
      const [label, hint] = FACT_WORDS[f.id];
      return `<div class="lk-facts-row"><span class="lk-facts-name">${e(t(label))}${f.isNew ? ` <span class="lk-facts-new">${e(t("LOREKEEPER.Facts.New"))}</span>` : ""}<small>${e(t(hint))}</small></span>`
        + L.FACT_BANDS.map((b) => `<label class="lk-facts-cell"><input type="radio" name="fact-${f.id}" data-lk-fact="${f.id}" value="${b}"${cfg[f.id] === b ? " checked" : ""} aria-label="${e(`${t(label)}: ${t(BAND_COL[b])}`)}" /></label>`).join("") + `</div>`;
    }).join("")).join("");
    const fight = `<label class="lk-check lk-facts-fight"><input type="checkbox" data-lk-fightonly${fightOnly ? " checked" : ""} /> ${e(t("LOREKEEPER.Facts.FightOnly"))}</label><p class="lk-muted">${e(t("LOREKEEPER.Facts.FightOnlyHint"))}</p>`;
    return `<div class="lk-facts"><p class="lk-muted">${e(t("LOREKEEPER.Facts.Lead"))}</p>${head}${cols}${rows}${fight}</div>`;
  };

  // ---- mysteries ----
  const bare = (n) => L.normName(String(n ?? "").replace(/\s*\(?\d+\)?\s*$/, ""));
  /** A creature the GM keeps a mystery: its actor flagged, or its actor or token name on the list. */
  L.isMystery = ({ actor = null, tokenName = "" } = {}, names = []) => {
    if (!actor) return false;
    if (actor.flags?.[L.ID]?.mystery) return true;
    const list = new Set((names ?? []).map(bare));
    return list.has(bare(actor.name)) || (!!tokenName && list.has(bare(tokenName)));
  };
  /** A name on or off the mystery list. */
  /** A name without its leading article, for lines that bring their own ("You study the {name}"). */
  L.dropArticle = (name) => String(name ?? "").replace(/^the\s+/i, "");
  /** A paragraph's first sentence ("Mr." and its kin do not end one). */
  L.firstSentence = (text) => {
    const s = String(text ?? "").trim();
    const re = /[.!?](?=\s+[A-Z"“‘(])/g; let m;
    while ((m = re.exec(s))) { const before = s.slice(0, m.index).split(/\s+/).pop(); if (/^(Mr|Mrs|Ms|Dr|St|Mt|Sr|Jr|Lt|Capt|Gen)$/i.test(before)) continue; return s.slice(0, m.index + 1); }
    return s;
  };
  /** A fight read, kept short: one seen line, the three most useful fight notes, the newest lore's first sentence. The full text still goes to The Lore. */
  L.shortRead = ({ lead = [], foe = [], texts = {} } = {}) => {
    const newest = [...L.BANDS].reverse().find((b) => texts[b]?.length);
    return { lead: lead.slice(0, 1), foe: foe.slice(0, 3), shown: newest ? { [newest]: [L.firstSentence(texts[newest][0])] } : {} };
  };

  /** The three marks on a read: earned by this roll, already held, or still locked. */
  L.tierPips = ({ earned = null, held = [] } = {}) => {
    const reach = earned ? L.BANDS.indexOf(earned) : -1;
    return Object.fromEntries(L.BANDS.map((b, i) => [b, held.includes(b) ? "held" : i <= reach ? "earned" : "locked"]));
  };
  /** The ring's colour for a tier: the folk's wheat, the hunters' steel, the few's violet. */
  L.TIER_COLOURS = { common: 0x8fb27c, learned: 0xd9a441, secret: 0xd2584a, none: 0x8a8378 };

  /**
   * The carved ring (0.147.0): a stone band round the token with sixteen runes cut in it, and fire that runs along
   * them as far as the read went. The runes are strokes, not a font, so every player's machine draws them alike: each is a list of
   * lines, x and y running pairs inside a box from -1 to 1.
   */
  L.RING_RUNES = [
    [[-.4, -1, -.4, 1], [-.4, -.1, .4, -.7], [-.4, .35, .4, -.25]], [[-.4, 1, -.4, -1, .4, -.2, .4, 1]], [[-.4, -1, -.4, 1], [-.4, -.5, .35, 0, -.4, .5]], [[-.4, -1, -.4, 1], [-.4, -.7, .4, -.1], [-.4, -.2, .4, .4]],
    [[-.4, 1, -.4, -1, .4, -.5, -.4, 0, .4, 1]], [[.35, -.6, -.35, 0, .35, .6]], [[-.45, -1, .45, 1], [.45, -1, -.45, 1]], [[-.4, 1, -.4, -1, .4, -.45, -.4, .1]],
    [[-.4, -1, -.4, 1], [.4, -1, .4, 1], [-.4, -.35, .4, .35]], [[0, -1, 0, 1], [-.4, -.4, .4, .4]], [[0, -1, 0, 1]], [[-.1, -.8, -.5, -.2, -.1, .2], [.1, -.2, .5, .2, .1, .8]],
    [[0, -1, 0, 1], [0, -.85, .4, -.45], [0, .85, -.4, .45]], [[-.4, -1, -.4, 1], [-.4, -1, .1, -.55, .45, -.85], [-.4, 1, .1, .55, .45, .85]], [[0, -1, 0, 1], [-.45, -.75, 0, -.1, .45, -.75]], [[.35, -1, -.35, -.25, .35, .25, -.35, 1]]
  ];
  const RING = { rise: 300, cut: 60, cutStep: 10, cutLength: 160, fire: 380, fireStep: 55, burn: 320, hold: 1100, fade: 500, failHold: 100, failFade: 300 };
  /** How many runes burn: a third of the ring for the folk, two thirds for hunters, all of it for the few; a spark that dies for nothing. */
  L.ringReach = (band) => ({ common: 5, learned: 11, secret: 16 })[band] ?? 3;
  /** When the fire has done, in milliseconds: the tier's name rises then. */
  L.ringFireEnd = (band) => RING.fire + L.ringReach(band) * RING.fireStep;
  /**
   * The ring `ms` in: `alpha` of it all, `cut` (how far each rune is cut in, 0 to 1), `lit` (how far each burns) and `flash` (how
   * white-hot it is as it catches). A failed read's spark goes out again. `done` once it has faded.
   */
  L.ringFrame = (band, ms) => {
    const failed = !(band in { common: 1, learned: 1, secret: 1 }), reach = L.ringReach(band), fireEnd = L.ringFireEnd(band);
    const hold = failed ? RING.failHold : RING.hold, fade = failed ? RING.failFade : RING.fade;
    const clamp = (x) => Math.min(1, Math.max(0, x));
    const alpha = clamp(ms / RING.rise) * (1 - clamp((ms - fireEnd - hold) / fade));
    const cut = [], lit = [], flash = [];
    for (let i = 0; i < L.RING_RUNES.length; i++) {
      cut.push(clamp((ms - RING.cut - i * RING.cutStep) / RING.cutLength));
      const k = i < reach ? clamp((ms - RING.fire - i * RING.fireStep) / RING.burn) : 0;
      lit.push(failed ? Math.sin(k * Math.PI) : Math.min(1, k * 4));
      flash.push(k > 0 && k < 1 ? 1 - k : 0);
    }
    return { alpha, cut, lit, flash, done: ms >= fireEnd + hold + fade };
  };

  /**
   * Strahd's blood ring (0.148.0): an iron band, a drop that bursts on it, and blood that
   * floods the groove as far as the read went, runs straight down over the token and the map in drips, and spatters as it goes.
   * The iron goes first; the blood lingers. The drips and spatter are fixed lists, so every ring bleeds alike.
   */
  const spread = (i, a, b) => ((i + 1) * a % b) / b;
  L.BLOOD_DRIPS = Array.from({ length: 24 }, (_, i) => ({ at: (i + 0.5 + spread(i, 7, 11) * 0.6) * 15, length: 14 + spread(i, 13, 17) * 56, width: 1.8 + spread(i, 5, 7) * 2.4, lag: spread(i, 3, 13) * 500 }));
  L.BLOOD_SPATTER = Array.from({ length: 36 }, (_, i) => ({ at: (i + spread(i, 5, 9)) * 10, out: 18 + spread(i, 11, 19) * 44, size: 0.8 + spread(i, 7, 23) * 2.2, side: i % 3 === 0 ? -1 : 1 }));
  const BLOOD = { rise: 320, fall: 180, burst: 440, floodPerThird: 340, floodBase: 300, drip: 1000, hold: 800, ironFade: 400, bloodLag: 200, bloodFade: 500, failHold: 400 };
  const bloodDepth = (band) => ({ common: 1, learned: 2, secret: 3 })[band] ?? 0;
  /** When the blood has run as far as it will, in milliseconds: the tier's name rises then. */
  L.bloodFireEnd = (band) => { const n = bloodDepth(band); return BLOOD.burst + (n ? BLOOD.floodBase + n * BLOOD.floodPerThird : 0); };
  /** How thick the blood lies at a point of the groove: never even. */
  L.bloodWidth = (deg) => 6.5 + 2.2 * Math.sin(deg * 0.13) + 1.6 * Math.sin(deg * 0.37 + 1);
  /**
   * The ring `ms` in: `iron` and `blood` (each one's alpha), `drop` (the falling drop, 0 to 1, null out of the air), `sweep` (degrees
   * of groove flooded), `drips` and `spatter` as they stand now. A failed read is one drop that bursts small and dries.
   */
  L.bloodFrame = (band, ms) => {
    const n = bloodDepth(band), end = L.bloodFireEnd(band), hold = n ? BLOOD.hold : BLOOD.failHold;
    const clamp = (x) => Math.min(1, Math.max(0, x)), ease = (x) => 1 - (1 - x) ** 3;
    const iron = clamp(ms / BLOOD.rise) * (1 - clamp((ms - end - hold) / BLOOD.ironFade));
    const blood = 1 - clamp((ms - end - hold - BLOOD.bloodLag) / BLOOD.bloodFade);
    const flood = n ? clamp((ms - BLOOD.burst) / (end - BLOOD.burst)) : 0, sweep = n * 120 * ease(flood);
    const passed = (at) => BLOOD.burst + (n ? (end - BLOOD.burst) * (1 - Math.cbrt(1 - Math.min(0.999, at / (n * 120)))) : 0);
    const drips = L.BLOOD_DRIPS.filter((d, i) => (n ? d.at <= sweep : i === 0)).map((d) => {
      const k = clamp((ms - passed(d.at) - d.lag * 0.6) / BLOOD.drip);
      return { at: n ? d.at : 0, width: n ? d.width : 2, length: (n ? d.length : 16) * ease(k) };
    });
    const spatter = L.BLOOD_SPATTER.filter((p) => p.at <= Math.max(sweep, n ? 0 : 30)).map((p) => ({ at: p.at, size: p.size, out: p.side * p.out * ease(clamp((ms - passed(n ? p.at : 0)) / 260)) }));
    return { iron, blood, drop: ms >= BLOOD.fall && ms < BLOOD.burst ? (ms - BLOOD.fall) / (BLOOD.burst - BLOOD.fall) : null, burst: ms >= BLOOD.burst, sweep, drips, spatter, failed: !n, done: ms >= end + hold + BLOOD.bloodLag + BLOOD.bloodFade };
  };

  /**
   * The table's moments (0.150.0: "build all three"). Each is timing alone here, drawn in glimpse-world.js: a mask that
   * splits and falls, a mystery's name burning in on the fallen token, a clue flying to its pips.
   */
  const unit = (x) => Math.min(1, Math.max(0, x));
  L.maskFrame = (ms) => { const k = unit((ms - 350) / 950); return { shift: k * 0.75, drop: k * k * 1.5, turn: k * 0.55, alpha: 1 - k * k, nameAt: 800, done: k >= 1 }; };
  L.liftFrame = (name, ms) => { const length = String(name ?? "").length, shown = Math.min(length, Math.floor(Math.max(0, ms - 300) / 70)), full = 300 + length * 70;
    return { shown, shade: 0.55 * unit(ms / 300), alpha: 1 - unit((ms - full - 1100) / 400), done: ms >= full + 1500 }; };
  /** The mark of a first meeting (0.157.0): a ring closes, the seal drops onto the token, both hold, both fade. */
  L.meetFrame = (ms) => { const land = unit((ms - 700) / 280), fade = unit((ms - 2600) / 600); return { ring: unit(ms / 700), seal: land, scale: 1 + (1 - land) * (1 - land) * 1.2, alpha: 1 - fade, nameAt: 720, done: ms >= 3200 }; };
  /** Which rune a face's seal bears: always the same one for the same token. */
  L.meetRune = (id) => { let n = 0; for (const ch of String(id ?? "")) n = (n * 31 + ch.codePointAt(0)) % 100003; return n % L.RING_RUNES.length; };
  /** How many first meetings may mark the map at once, and how far apart: a fight with a crowd in it stays readable. */
  L.MEET_MARKS = Object.freeze({ most: 3, gap: 450, span: 6000 });
  /** How long a new mark waits, given when the marks of this burst began; null when the burst has had its fill. */
  L.meetWait = (burst, now, { most, gap, span } = L.MEET_MARKS) => {
    const live = burst.filter((at) => now - at < span);
    return live.length >= most ? null : live.length * gap;
  };
  L.clueFrame = (ms) => ({ fly: unit(ms / 500), lit: unit((ms - 480) / 200), alpha: 1 - unit((ms - 1500) / 400), done: ms >= 1900 });
  /** The most pips drawn beside a token; a longer tally shows its last ones. */
  L.cluePips = (known, total, most = 9) => { const count = Math.min(total, most), lit = Math.max(1, Math.min(count, known - Math.max(0, total - most))); return { count, lit }; };
  /** How a read's card inks in: a word every 60 ms, a long card quicker, so none takes more than a second and a half. */
  L.inkStep = (words) => Math.min(60, 1500 / Math.max(1, words));

  /** A body: a creature at no hit points, looked at anew whatever was read of it in the fight. */
  L.isBody = (actor) => { const hp = Number(actor?.system?.attributes?.hp?.value); return !!actor && (Number.isFinite(hp) && hp <= 0 || !!actor.statuses?.has?.("dead")); };
  /**
   * 1.73.1, the owner: sizing up the dead is an autopsy. The first band is given whatever the roll; each of the other two is this
   * much harder than on the living. The lore and the skill are the ones any Size Up of the creature uses.
   */
  L.AUTOPSY_HARDER = 5;
  L.autopsyDcs = (dcs = L.DEFAULT_DCS) => ({ ...L.dcsWithFame(dcs, L.AUTOPSY_HARDER), common: -99 });
  /** Did this update drop a creature to nothing? */
  L.fellNow = (changed) => { const v = changed?.system?.attributes?.hp?.value; return typeof v === "number" && v <= 0; };
  /** The mystery list without the fallen creature's kind. */
  L.liftMysteryNames = (names = [], { actorName = "", tokenName = "" } = {}) => {
    const gone = new Set([actorName, tokenName].filter(Boolean).map(bare));
    return (names ?? []).filter((n) => !gone.has(bare(n)));
  };
  L.toggleMysteryName = (names = [], name) => {
    const n = bare(name);
    if (!n) return [...(names ?? [])];
    return (names ?? []).some((x) => bare(x) === n) ? (names ?? []).filter((x) => bare(x) !== n) : [...(names ?? []), String(name).trim()];
  };

  // ---- Size Up as a feature on the sheet ----
  const SIZE_UP_ACTIVITY = "lkSizeUpUtility0";
  L.SIZE_UP_ACTIVITY = SIZE_UP_ACTIVITY;
  // 1.27.0, the owner: "a size up as an action can provide more contextual information ... with the choice of a social/combat
  // size up". The feat's second use: an action, asked Social or Combat, the full read in a fight or out, every DC 2 lower in a fight.
  const SIZE_UP_ACTION = "lkSizeUpAction01";
  L.SIZE_UP_ACTION = SIZE_UP_ACTION;
  L.ACTION_DC_DROP = 2;
  // 1.29.1, the owner's art: a raider's eye under the axe, in place of Foundry's yellow target.
  L.SIZE_UP_IMG = `modules/${L.ID}/assets/size-up.webp`;
  L.SIZE_UP_OLD_IMG = "icons/skills/targeting/target-glowing-yellow.webp";
  // 1.29.1, the owner: "the bonus action can be used and the other is for what we talked about". The two uses named for what they
  // are in dnd5e's picker, and the description says what an NPC gets. The names they had before, swapped by Give Size Up.
  const OLD_USE_NAMES = { [SIZE_UP_ACTIVITY]: ["Size Up"], [SIZE_UP_ACTION]: ["Size Up (action)"] };
  /** The feat's description: the quick read, the close study, and what an NPC gets (1.29.1). */
  L.sizeUpDescription = (t = (k) => k) => ["LOREKEEPER.Feature.BonusDescription", "LOREKEEPER.SizeAction.Description", "LOREKEEPER.SizeAction.NpcDescription"].map((k) => `<p>${L.escape(t(k))}</p>`).join("");
  const actionActivity = (t) => ({ _id: SIZE_UP_ACTION, type: "utility", name: t("LOREKEEPER.SizeAction.UseName"), activation: { type: "action", value: 1 }, range: { units: "ft", value: 60 }, target: { affects: { type: "creature", count: "1" } } });
  /**
   * A dnd5e feat the party carries: one utility activity, a bonus action against one creature (0.173.0, the GM: "it requires a
   * bonus action similar to how it is done for CPR"), flagged so using it sizes the target up. midi-qol spends the bonus action
   * from the activation type, as it does for Chris's Premades.
   */
  L.sizeUpItemData = ({ t = (k) => k } = {}) => ({
    name: t("LOREKEEPER.Feature.Name"),
    type: "feat",
    img: L.SIZE_UP_IMG,
    system: {
      description: { value: L.sizeUpDescription(t) },
      activities: { [SIZE_UP_ACTIVITY]: { _id: SIZE_UP_ACTIVITY, type: "utility", name: t("LOREKEEPER.Feature.QuickName"), activation: { type: "bonus", value: 1 }, range: { units: "ft", value: 60 }, target: { affects: { type: "creature", count: "1" } } },
        [SIZE_UP_ACTION]: actionActivity(t) }
    },
    flags: { [L.ID]: { sizeUp: true } }
  });
  L.isSizeUpItem = (item) => !!item?.flags?.[L.ID]?.sizeUp;
  /** The activities of a Size Up item, as a list (dnd5e keeps a collection, its source an object). */
  const activitiesOf = (item) => { const a = item?.system?.activities; if (!a) return []; if (typeof a.contents !== "undefined") return [...a.contents]; if (typeof a.values === "function" && !Array.isArray(a)) return [...a.values()]; return Object.values(a); };
  /**
   * A Size Up given before 0.173.0: an activity still costs an action. What to change, with what it was kept on the item first
   * (flags.the-lorekeeper.sizeUpBefore), so the GM can see or put back the old cost. Null when nothing needs changing.
   */
  L.sizeUpBonusUpdate = (item, { t = (k) => k } = {}) => {
    if (!L.isSizeUpItem(item)) return null;
    // The action use (1.27.0) is meant to cost an action: only the quick use is ever made a bonus action.
    const acts = activitiesOf(item).filter((a) => a && (a._id ?? a.id) !== SIZE_UP_ACTION && (a.activation?.type ?? "action") !== "bonus");
    if (!acts.length) return null;
    const update = { _id: item.id ?? item._id };
    const before = { activities: {} };
    for (const a of acts) {
      const id = a._id ?? a.id;
      before.activities[id] = { type: a.activation?.type ?? "action", value: a.activation?.value ?? 1 };
      update[`system.activities.${id}.activation.type`] = "bonus";
      update[`system.activities.${id}.activation.value`] = 1;
    }
    // Our own wording only: a description the GM wrote themself is kept.
    const desc = String(item.system?.description?.value ?? "");
    if (desc === `<p>${L.escape(t("LOREKEEPER.Feature.Description"))}</p>`) { before.description = desc; update["system.description.value"] = `<p>${L.escape(t("LOREKEEPER.Feature.BonusDescription"))}</p>`; }
    update[`flags.${L.ID}.sizeUpBefore`] = before;
    return update;
  };
  /** Characters whose Size Up still costs an action, with the updates for each. */
  L.staleSizeUps = (actors = [], { t = (k) => k } = {}) => actors.filter((a) => a?.type === "character").map((actor) => {
    const updates = (actor.items?.contents ?? actor.items ?? []).map?.((i) => L.sizeUpBonusUpdate(i, { t })).filter(Boolean) ?? [];
    return updates.length ? { actor, updates } : null;
  }).filter(Boolean);

  // ---- Size Up as a bonus action in a fight (0.173.0) ----
  /**
   * How midi-qol tracks a character's bonus action: "check" when it asks before a second one and spends it on an item's use
   * (enforceBonusActions "all" or the actor's type), "show" when it only marks it (displayOnly), else null (midi off or not tracking).
   */
  L.midiBonusMode = (midi, actorType) => {
    if (!midi || typeof midi.hasUsedBonusAction !== "function") return null;
    let how = null;
    try { how = (typeof midi.configSettings === "function" ? midi.configSettings() : midi.configSettings)?.enforceBonusActions ?? null; } catch { how = null; }
    if (how === "all" || (how && how === actorType)) return "check";
    if (how === "displayOnly") return "show";
    return null;
  };
  /** The round a character last sized up in a fight, as Lorekeeper keeps it (null when never). */
  L.fightBonusRound = (record, combatId, characterKey) => { const r = record?.fightBonus?.[combatId]?.[characterKey]; return Number.isFinite(Number(r)) && r !== null ? Number(r) : null; };
  /** Lorekeeper's own mark that a character spent their bonus action sizing up in this round; fights no longer running are dropped. */
  L.stampFightBonus = (record, combatId, characterKey, round, { live = null } = {}) => {
    const next = structuredClone(record ?? {});
    const all = next.fightBonus ?? {};
    for (const id of Object.keys(all)) if (live && !live.includes(id) && id !== combatId) delete all[id];
    all[combatId] = { ...(all[combatId] ?? {}), [characterKey]: Number(round) || 0 };
    next.fightBonus = all;
    return next;
  };
  /**
   * 1.43.0 (the owner: "it should just block players from doing it when its not their turn"): the fight under way that holds this
   * character, when it is someone else's turn in it; null when the character may size up now (out of a fight, a fight not begun,
   * a fight they are not in, or their own turn). Pure over the combats given.
   */
  L.offTurnFight = (combats = [], characterId = null) => {
    if (!characterId) return null;
    const mine = (cb) => !!cb && (cb.actorId === characterId || cb.actor?.id === characterId);
    for (const c of combats) {
      if (!c?.started) continue;
      const list = c.combatants?.contents ?? c.combatants ?? [];
      if (!Array.from(list).some(mine)) continue;
      if (!mine(c.combatant)) return c;
    }
    return null;
  };
  /**
   * Is this character's bonus action already gone this round? midi-qol's own mark when it tracks bonus actions (it knows of other
   * bonus actions too, and resets on their turn), else Lorekeeper's mark of a Size Up in this round.
   */
  L.bonusSpent = ({ record, combatId, characterKey, round, midiMode = null, midiUsed = false } = {}) => {
    if (midiMode) return !!midiUsed;
    const r = L.fightBonusRound(record, combatId, characterKey);
    return r !== null && r === Number(round);
  };
  /** The tracker's chip for a character who sized up in this fight: how many reads of how many, and whether this round's bonus action went on it. */
  L.trackerSizeUpChip = ({ record, combatId, characterKey, round, cap = 0, t = (k) => k } = {}) => {
    const n = L.fightReadsOf(record, combatId, characterKey);
    const thisRound = L.fightBonusRound(record, combatId, characterKey) === Number(round);
    if (!n && !thisRound) return null;
    const count = cap > 0 ? t("LOREKEEPER.SizeBonus.CountOf", { n, cap }) : t("LOREKEEPER.SizeBonus.Count", { n });
    return { text: count, now: thisRound, title: t(thisRound ? "LOREKEEPER.SizeBonus.ChipNow" : "LOREKEEPER.SizeBonus.Chip", { n }) };
  };

  /** Whether a use of the feat is its action use (1.27.0): ours by id, else any use of it that costs an action. */
  L.isSizeUpAction = (activity) => !!activity && ((activity._id ?? activity.id) === SIZE_UP_ACTION || (activity.activation?.type === "action" && activitiesOf(activity.item).some((a) => (a._id ?? a.id) !== (activity._id ?? activity.id) && a.activation?.type === "bonus")));
  /** A Size Up given before 1.27.0, on any sheet: the action use added, our own description brought up to date. Null when it has one. */
  L.sizeUpActionUpdate = (item, { t = (k) => k } = {}) => {
    if (!L.isSizeUpItem(item) || activitiesOf(item).some((a) => (a?._id ?? a?.id) === SIZE_UP_ACTION)) return null;
    const update = { _id: item.id ?? item._id, [`system.activities.${SIZE_UP_ACTION}`]: actionActivity(t) };
    const desc = String(item.system?.description?.value ?? "");
    if (ourDescriptions(t).includes(plainHtml(desc))) update["system.description.value"] = L.sizeUpDescription(t);
    return update;
  };
  // Foundry keeps an item's description with the apostrophes and quotes L.escape wrote as entities put back (found live, 1.29.1),
  // so our own wording is told by its text, not its spelling.
  const plainHtml = (h) => String(h ?? "").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"');
  /** Every description Lorekeeper has given Size Up, so only our own wording is ever brought up to date. */
  const ourDescriptions = (t) => [["LOREKEEPER.Feature.Description"], ["LOREKEEPER.Feature.BonusDescription"], ["LOREKEEPER.Feature.BonusDescription", "LOREKEEPER.SizeAction.DescriptionWas"],
    ["LOREKEEPER.Feature.BonusDescription", "LOREKEEPER.SizeAction.Description"]].map((ks) => plainHtml(ks.map((k) => `<p>${L.escape(t(k))}</p>`).join("")));
  /**
   * A Size Up whose uses still carry the old names or whose description is our older wording (1.29.1): the new names and the
   * description with the NPC line. A name or a description the GM wrote is kept. Null when nothing needs changing.
   */
  L.sizeUpWordsUpdate = (item, { t = (k) => k } = {}) => {
    if (!L.isSizeUpItem(item)) return null;
    const update = {};
    const named = { [SIZE_UP_ACTIVITY]: t("LOREKEEPER.Feature.QuickName"), [SIZE_UP_ACTION]: t("LOREKEEPER.SizeAction.UseName") };
    for (const a of activitiesOf(item)) {
      const id = a?._id ?? a?.id;
      if (OLD_USE_NAMES[id]?.includes(a?.name) && a.name !== named[id]) update[`system.activities.${id}.name`] = named[id];
    }
    const desc = String(item.system?.description?.value ?? "");
    if (plainHtml(desc) !== plainHtml(L.sizeUpDescription(t)) && ourDescriptions(t).includes(plainHtml(desc))) update["system.description.value"] = L.sizeUpDescription(t);
    return Object.keys(update).length ? { _id: item.id ?? item._id, ...update } : null;
  };
  /** Every sheet carrying a Size Up with no action use yet, PC or NPC, with the update for each. */
  L.sizeUpsWithoutAction = (actors = [], { t = (k) => k } = {}) => actors.map((actor) => {
    const updates = (actor?.items?.contents ?? actor?.items ?? []).map?.((i) => L.sizeUpActionUpdate(i, { t })).filter(Boolean) ?? [];
    return updates.length ? { actor, updates } : null;
  }).filter(Boolean);
  /** A Size Up still wearing the old yellow target (or no picture): the owner's art in its place (1.29.1). A picture the GM chose is kept. */
  L.sizeUpIconUpdate = (item) => (L.isSizeUpItem(item) && (!item.img || item.img === L.SIZE_UP_OLD_IMG) ? { _id: item.id ?? item._id, img: L.SIZE_UP_IMG } : null);
  /** The picture, the use names and the description brought up to date together (1.29.1); null when all are current. */
  L.sizeUpFreshen = (item, { t = (k) => k } = {}) => {
    const u = { ...(L.sizeUpIconUpdate(item) ?? {}), ...(L.sizeUpWordsUpdate(item, { t }) ?? {}) };
    return Object.keys(u).length ? u : null;
  };
  /** Every sheet whose Size Up still wears the old icon, old names or our older description, with the updates for each. */
  L.sizeUpsWithOldIcon = (actors = [], { t = (k) => k } = {}) => actors.map((actor) => {
    const updates = (actor?.items?.contents ?? actor?.items ?? []).map?.((i) => L.sizeUpFreshen(i, { t })).filter(Boolean) ?? [];
    return updates.length ? { actor, updates } : null;
  }).filter(Boolean);
  /** The DC shift a Size Up takes (1.27.0): the action in a fight lowers every band by 2; added to health's shift. */
  L.actionShift = ({ action = false, inFight = false } = {}) => (action && inFight ? -L.ACTION_DC_DROP : 0);
  /** The skill an action Size Up rolls: Social is Insight; Combat the creature's own lore skill, History for folk. */
  L.sizeUpModeSkill = (mode, subject) => (mode === "social" ? "ins" : L.sizeUpSkill(subject) ?? "his");

  // ---- Misjudged (1.27.0) ----
  /**
   * A Size Up gone wrong: disadvantage on the next check, attack or save against the one read (`tokenUuid`): a PC's natural 1, an
   * NPC's miss or natural 1 (1.29.1, the owner: "if they fail its a disadvantage on their next roll against that person"; `any`
   * is kept for marks made by 1.27.0 to 1.29.0). Spent on that roll; in a fight gone at the end of the one read's next turn
   * (`until`, 1.29.1, the owner: "until the opponents next turn"), outside one after a minute.
   */
  L.MISJUDGED_SECONDS = 60;
  /** The words a Misjudged line uses for the one read (1.78.0): "it" and "its" for a creature, "them" and "their" for a person. */
  L.misjudgedWords = (creature = false) => (creature ? { them: "it", their: "its" } : { them: "them", their: "their" });
  L.misjudgedEffect = ({ foeName = "", tokenUuid = null, foeKey = null, any = false, combat = null, until = null, img = null, creature = false, t = (k) => k } = {}) => ({
    name: any ? t("LOREKEEPER.Misjudged.NameAny") : t("LOREKEEPER.Misjudged.Name", { foe: foeName }),
    img: img ?? "icons/svg/daze.svg",
    description: any ? t("LOREKEEPER.Misjudged.HintAny") : t("LOREKEEPER.Misjudged.HintWho", { foe: foeName, ...L.misjudgedWords(creature) }),
    // In a fight Foundry's own count is a backstop of two rounds; `until` ends it at the end of the one read's next turn.
    duration: combat ? { rounds: 2, combat: combat.id ?? null, startRound: combat.round ?? null, startTurn: combat.turn ?? null } : { seconds: L.MISJUDGED_SECONDS },
    changes: [],
    flags: { [L.ID]: { misjudged: { any: !!any, tokenUuid: any ? null : tokenUuid, foeKey: any ? null : foeKey, until: combat ? until : null } } }
  });
  /** What a Misjudged effect is, or null. */
  L.misjudgedOf = (effect) => { const m = effect?.flags?.[L.ID]?.misjudged; return m && typeof m === "object" ? { any: !!m.any, tokenUuid: m.tokenUuid ?? null, until: m.until ?? null } : null; };
  /**
   * Where a Misjudged mark ends in a fight: the end of the turn of the token read (by id), its next turn, so the one after this if
   * it is acting now. A token not in the fight: a round from now.
   */
  L.misjudgedUntil = (combat, tokenId) => {
    if (!combat) return null;
    const round = Number(combat.round) || 0, turn = Number(combat.turn) || 0;
    const i = (combat.turns ?? []).findIndex((c) => (c?.tokenId ?? c?.token?.id ?? null) === tokenId);
    if (i < 0) return { combatId: combat.id ?? null, round: round + 1, turn };
    return { combatId: combat.id ?? null, round: i > turn ? round : round + 1, turn: i };
  };
  /** Is a fight's Misjudged mark past its end? Its fight gone, or the fight moved past the end of that turn. A mark with no `until` never is. */
  L.misjudgedLapsed = (m, combat) => {
    const u = m?.until;
    if (!u) return false;
    if (!combat || (u.combatId && combat.id !== u.combatId)) return true;
    const round = Number(combat.round) || 0, turn = Number(combat.turn) || 0;
    return round > u.round || (round === u.round && turn > u.turn);
  };
  /**
   * Does this roll take the Misjudged disadvantage? `kinds` are the roll's dnd5e hook names. Initiative and death saves never do.
   * Against the creature means: the roller targets it, or the roll came off its own card, or (a check or save) it is its turn.
   */
  L.misjudgedTakes = (m, { kinds = [], targets = [], source = null, turn = null } = {}) => {
    if (!m || !kinds.includes("d20Test")) return false;
    if (kinds.some((k) => ["initiative", "initiativeDialog", "deathSave"].includes(k))) return false;
    if (m.any) return true;
    if (!m.tokenUuid) return false;
    if (targets.includes(m.tokenUuid) || source === m.tokenUuid) return true;
    return !kinds.includes("attack") && turn === m.tokenUuid;
  };
  /**
   * Put the disadvantage on a roll about to be made (found live under midi-qol): the process config for dnd5e, each roll's own
   * options for midi, and the dialog's default button, which midi has already set (advantage met by disadvantage is a plain roll).
   */
  L.misjudgedApply = (config, dialog = null, ADV = { ADVANTAGE: 1, NORMAL: 0, DISADVANTAGE: -1 }) => {
    if (!config) return;
    config.disadvantage = true;
    for (const r of config.rolls ?? []) if (r && typeof r === "object") { r.options ??= {}; r.options.disadvantage = true; }
    const o = dialog?.options;
    if (o && (o.defaultButton !== undefined || o.advantageMode !== undefined)) {
      const had = o.defaultButton === "advantage" || o.advantageMode === ADV.ADVANTAGE;
      o.defaultButton = had ? "normal" : "disadvantage";
      o.advantageMode = had ? ADV.NORMAL : ADV.DISADVANTAGE;
    }
  };
  /** An NPC's Size Up of a PC, told as an outcome: Secret is an edge on its next attack, a miss or a natural 1 Misjudged, else nothing. */
  L.npcSizeUpOutcome = ({ band = null, natural = null } = {}) => (natural === 1 || !band ? "misjudged" : band === "secret" ? "edge" : "none");
  /** The boxed line at the foot of a PC's card when the die showed 1 (pick 3 A). */
  L.misjudgedNoteHtml = ({ character = "", foe = "", inFight = true, creature = false, t = (k) => k } = {}) =>
    `<p class="lk-misjudged"><b>${L.escape(t("LOREKEEPER.Misjudged.NatOne"))}</b> ${L.escape(t(inFight ? "LOREKEEPER.Misjudged.LineWho" : "LOREKEEPER.Misjudged.LineOutWho", { character, foe, them: L.misjudgedWords(creature).them }))}</p>`;

  /**
   * The GMs' card for an NPC's Size Up (1.27.0, the owner's pick 2 B): the size up plate with the NPC as the reader, the seals as
   * far as it got, a chip naming what it got. Needs L.whisperHtml (whisper.js).
   */
  L.npcReadHtml = ({ reader = "", img = null, target = "", skill = "", total = 0, natural = null, band = null, outcome = "none", action = false, inFight = false, t = (k) => k } = {}) => {
    const chip = { misjudged: ["bad", "LOREKEEPER.NpcRead.ChipMisjudged"], edge: ["good", "LOREKEEPER.NpcRead.ChipEdge"], none: ["", "LOREKEEPER.NpcRead.ChipNone"] }[outcome] ?? ["", "LOREKEEPER.NpcRead.ChipNone"];
    const said = t(outcome === "misjudged" ? (inFight ? "LOREKEEPER.NpcRead.Misjudged" : "LOREKEEPER.NpcRead.MisjudgedOut") : outcome === "edge" ? "LOREKEEPER.NpcRead.Edge" : "LOREKEEPER.NpcRead.None", { reader, target });
    const one = natural === 1 ? `<b>${L.escape(t("LOREKEEPER.Misjudged.NatOne"))}</b> ` : "";
    const lower = action && inFight ? ` ${L.escape(t("LOREKEEPER.SizeAction.Lower", { n: L.ACTION_DC_DROP }))}` : "";
    const note = `<p class="lk-npc-read"><span class="lk-npc-chip ${chip[0]}">${L.escape(t(chip[1]))}</span> ${one}${L.escape(said)}${lower}</p>`;
    const html = L.whisperHtml({ subjectName: reader, bands: [], opener: null, pageUuid: null, plain: true, tiers: L.tierPips({ earned: band, held: [] }), notes: [note], t,
      face: { name: reader, img, look: t("LOREKEEPER.NpcRead.Look", { target, skill, total }) } });
    return html.replace('<div class="lk-whisper">', '<div class="lk-whisper lk-npc-card">');
  };

  /** Player characters who do not carry Size Up yet. */
  L.needsSizeUp = (actors = []) => actors.filter((a) => a?.type === "character" && a.hasPlayerOwner && !(a.items?.contents ?? a.items ?? []).some?.((i) => L.isSizeUpItem(i)));
  // 1.37.0, the owner: "make it automatic". Who gets Size Up by itself: a player character without it, unless someone took it off
  // that sheet (the flag sizeUpOff, set as it was deleted; Give Size Up clears it).
  L.autoSizeUpWho = (actors = []) => L.needsSizeUp(actors).filter((a) => !a?.flags?.[L.ID]?.sizeUpOff);

  // ---- what anyone can see ----
  const NOT_GIFTS = /^(multiattack|spellcasting|innate spellcasting|legendary actions?|lair actions?|reactions?|regional effects?|description|unusual nature|special equipment|trigger|attack|move|detect)$/i;
  /** 1.49.0: a legendary or lair action filed as a feature (Detect, Wing Attack, Teleport (Costs 2 Actions)) is not a gift. */
  L.isLegendaryFeat = (i) => /^(?:legendary|lair|mythic)$/.test(String(i?.system?.activation?.type ?? ""))
    || [...(i?.system?.activities?.values?.() ?? Object.values(i?.system?.activities ?? {}))].some((a) => /^(?:legendary|lair|mythic)$/.test(String(a?.activation?.type ?? "")))
    || /\(costs? \d+ actions?\)/i.test(String(i?.name ?? ""));
  const itemsOf = (actor) => (actor?.items?.contents ?? actor?.items ?? []);
  /** A trait that works against its bearer (1.48.2): Sunlight Sensitivity, Vampire Weaknesses, Antimagic Susceptibility, Forbiddance. */
  // 1.76.0: a gift that works on others' weakness (Feed on Weakness, Invoke Weakness, an Aversion Ray) is no flaw.
  L.isFrailty = (name) => /\b(?:sensitivity|hypersensitivity|susceptibility|weakness(?:es)?|aversion|forbiddance|vulnerability)\b|\bfear of\b|\bharmed by running water\b|\bstake to the heart\b/i.test(String(name ?? ""))
    && !/^(?:feed on|invoke|exploit|sense|detect)\b|\bray\b|:/i.test(String(name ?? "").trim());
  /** 1.76.0: what a flaw does, told after it is named: the language keys for the sheet's flaws, at most two. */
  const FLAW_SAYS = [["LOREKEEPER.Observe.Flaw.vampire", /\bvampire weakness/i], ["LOREKEEPER.Observe.Flaw.hyper", /\bsunlight hypersensitivity\b/i], ["LOREKEEPER.Observe.Flaw.sunweak", /\bsunlight weakness\b/i],
    ["LOREKEEPER.Observe.Flaw.sun", /\bsun(?:light)? sensitivity\b/i], ["LOREKEEPER.Observe.Flaw.light", /\blight sensitivity\b/i], ["LOREKEEPER.Observe.Flaw.antimagic", /\bantimagic susceptibility\b/i],
    ["LOREKEEPER.Observe.Flaw.fire", /\baversion (?:to|of) fire\b/i], ["LOREKEEPER.Observe.Flaw.shock", /\bshock susceptibility\b/i], ["LOREKEEPER.Observe.Flaw.water", /\bwater susceptibility\b/i],
    ["LOREKEEPER.Observe.Flaw.cold", /\bcold sensitivity\b/i], ["LOREKEEPER.Observe.Flaw.forbid", /^forbiddance\b/i],
    ["LOREKEEPER.Observe.Flaw.running", /\bharmed by running water\b/i], ["LOREKEEPER.Observe.Flaw.stake", /\bstake to the heart\b/i]];
  const SUN_FLAWS = /\.(?:hyper|sun|sunweak|light|running|stake)$/;
  L.flawSays = (names = []) => {
    const keys = [...new Set(names.map((n) => FLAW_SAYS.find(([, re]) => re.test(String(n ?? "")))?.[0]).filter(Boolean))];
    // A vampire's weaknesses already name the sun.
    return (keys.some((k) => k.endsWith(".vampire")) ? keys.filter((k) => !SUN_FLAWS.test(k)) : keys).slice(0, 2);
  };
  // Chris's Premades gives every placed token the same universal actions (0.47.1): the rules' Grapple, Hide, Dash and the
  // like, plus its own Check Cover, Underwater, Fall and Squeeze. They are not what makes this creature dangerous.
  const UNIVERSAL = new Set(["readyAction", "readySpell", "underwater", "fall", "search", "checkCover", "disengage", "grapple", "stabilize", "hide", "help", "dash", "dodge", "shove", "squeeze", "influence", "study", "utilize", "magic"]);
  // 1.86.1: or its one item that opens a list of them all, named Generic Actions, "Generic Actions (2014)" in its compendium.
  // 1.87.2: CPR 2 (Foundry 14) marks them through CAT (flags.cat.automation) and names them by system.identifier, kebab-case,
  // with a few more of its own (Jump, Knock Out, Hold Breath).
  const kebab = (key) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  const UNIVERSAL_CAT = new Set([...[...UNIVERSAL].map(kebab), "generic-actions", "jump", "knock-out", "hold-breath", "healing-surge", "ready"]);
  const fromCprTwo = (item) => !!item?.flags?.cat?.automation?.source || /^Compendium\.chris-premades\.(CPRMisc|cpr-)/.test(String(item?._stats?.compendiumSource ?? ""));
  L.isUniversalAction = (item) => {
    const id = item?.flags?.["chris-premades"]?.info?.identifier;
    if (UNIVERSAL.has(id) || id === "genericActions" || /^generic actions\b/i.test(String(item?.name ?? "").trim())) return true;
    return fromCprTwo(item) && UNIVERSAL_CAT.has(String(item?.system?.identifier ?? ""));
  };
  /**
   * 1.73.2: a sheet's name as a teller would say it: "Acid Spit (Recharge 4-6)" is Acid Spit, "Longsword +1" is a Longsword,
   * "Magic Weapons." has no stop of its own. A name that is nothing else is left as it was.
   */
  // 1.76.0: one line of a roll table filed as its own item ("Eye Rays: 1: Devour Magic Ray", "1-2: Blazing Red").
  const OPTION = /^(?:(.+?):\s*)?\d+(?:\s*[\u2013\u2014-]\s*\d+)?:\s*(.+)$/;
  L.sheetName = (name) => {
    const raw = String(name ?? "").trim();
    // 1.76.0: and "Greataxe - 2H", "Legendary Resistance 3/Day", "Wall Of Fire" (a small word mid-name said small).
    const x = raw.replace(/\s*[([][^)\]]*[)\]]/g, "").replace(/^variant:\s*/i, "").replace(/,?\s*\+\d+\b/g, "").replace(/\s*-\s*(?:\d+|two|one)[- ]?h(?:and(?:s|ed)?)?$/i, "").replace(/\s+\d+\/d(?:ay)?$/i, "").replace(OPTION, "$2").replace(/\s+thrown$/i, "").replace(/[\s.,;:]+$/, "")
      .replace(/(\S\s+)(And|Or|Of|The|With|From|In|To)(?=\s)/g, (m, before, w) => before + w.toLowerCase()).trim();
    return x || raw;
  };
  /**
   * 1.86.0: entries that say when a blow comes, not what it is struck with ("Bonus Strike (Dagger)", "Riposte", "Retaliate"):
   * a teller never names them as weapons.
   */
  const NOT_ARMS = /^(?:bonus (?:strike|attack|action)|retaliat\w*|riposte|multi-?attack|opportunity attack|reactive (?:strike|attack)|reaction|legendary (?:strike|attack|action)|extra attack|(?:melee|ranged) (?:weapon )?attack|attack|snap)\b/i;
  L.armsOf = (names = []) => names.filter((n) => !NOT_ARMS.test(L.sheetName(n)));
  // What a teller says small ("its bite"): plain words for arms and bodies. Anything else keeps the sheet's capitals ("its Psychic Rend").
  const ARM_WORDS = new Set(("arm arms axe axes barbed battleaxe beak beam bite bites blade blades bow breath brutal chain chilling claw claws club constrict crossbow dagger daggers dart darts fang fangs fire fist fists flail foot gaze glaive gore grasp greataxe greatclub greatsword halberd "
    + "hammer hand hands handaxe hand-axe harpoon heavy hoof hooves horn horns icy javelin javelins kick knife knives lance large light long longbow longsword mace maul maw morningstar net pike pincer pincers poison poisonous proboscis pseudopod quarterstaff ram rapier rock rocks scimitar scythe seax shield short shortbow shortsword sickle skeggøx slam slams sling snaky hair spear spears spike spikes spiked spine spines spittle spit staff sting stinger stomp stone strike sword swords tail talon talons tendril tendrils tentacle tentacles throwing touch trident tusk tusks unarmed warhammer war web whip wing wings withering").split(" "));
  /** 1.86.0: arms as a teller says them, theirs: "its bite, claw", "his warhammer". `who` is she, he or they for a person. */
  L.armsSaid = (list = "", who = null) => {
    const said = String(list).split(/,\s*/).filter(Boolean).map((x) => (/^unarmed strikes?$/i.test(x) ? (who ? "bare hands" : "body") : x.split(/\s+/).every((w) => ARM_WORDS.has(w.toLowerCase())) ? x.toLowerCase() : x));
    return said.length ? `${{ she: "her", he: "his", they: "their" }[who] ?? "its"} ${[...new Set(said)].join(", ")}` : "";
  };
  L.sheetNames = (names = []) => {
    // 1.76.0: a roll table's lines ("Eye Rays: 1: ...") are not told beside the table itself ("Eye Rays").
    const heads = new Set(names.map((n) => L.sheetName(n).toLowerCase()));
    names = names.filter((n) => { const m = /^(.+?):\s/.exec(String(n ?? "").trim()); return !m?.[1] || !heads.has(m[1].toLowerCase()); });
    const all = [...new Map(names.map(L.sheetName).filter(Boolean).map((x) => [x.toLowerCase(), x])).values()], have = new Set(all.map((x) => x.toLowerCase()));
    return all.filter((x) => { const m = /^(?:hurl(?:ed)?|throw|thrown)\s+(.+)$|^(.+?)\s+(?:throw|toss)$/i.exec(x); return !m || !have.has((m[1] ?? m[2]).toLowerCase()); });
  };
  /**
   * What a reader observes of a creature, scaled by the band the roll
   * earned. Any roll, even a miss: how it moves, how protected it looks,
   * what it fights with. From Common: its senses. At Secret: its gifts by
   * name (the traits on its sheet). Plain words, never numbers.
   */
  L.observeLines = (actor, { band = null, t = (k) => k, facts = null } = {}) => {
    const attrs = actor?.system?.attributes;
    if (!attrs) return [];
    const lines = [];
    // Each line where the world's choices tell it (0.101.0); without choices, as before.
    const shown = (id) => L.factShown(facts ?? DEF_FACTS, id, band);
    const move = attrs.movement ?? {};
    const ways = [["fly", "Fly"], ["swim", "Swim"], ["burrow", "Burrow"], ["climb", "Climb"]].filter(([k]) => Number(move[k]) > 0).map(([, w]) => t(`LOREKEEPER.Observe.${w}`));
    const walk = Number(move.walk);
    if (Number.isFinite(walk) && walk > 0) ways.push(t("LOREKEEPER.Observe.Walk"));
    const fastest = Math.max(0, ...["walk", "fly", "swim", "burrow", "climb"].map((k) => Number(move[k]) || 0));
    if (ways.length && shown("moves")) lines.push(t(fastest >= 40 ? "LOREKEEPER.Observe.MovesFast" : "LOREKEEPER.Observe.Moves", { ways: ways.join(", ") }));
    const ac = Number(attrs.ac?.value);
    // The number in place of the words, where the GM gives numbers.
    if (Number.isFinite(ac) && ac > 0 && shown("exactAc")) lines.push(t("LOREKEEPER.Observe.Ac", { ac }));
    else if (Number.isFinite(ac) && ac > 0 && shown("armour")) {
      // 1.48.3: a creature with no body (Incorporeal Movement, a ghost) is told by how hard it is to catch, not by hide or harness.
      const ghost = !!L.voiceIncorporeal?.({ name: actor?.name, feats: itemsOf(actor).filter((i) => i?.type === "feat").map((i) => i.name) });
      lines.push(t(`LOREKEEPER.Observe.${ghost ? "Ghost" : "Armour"}.${ac <= 12 ? "light" : ac <= 16 ? "medium" : "heavy"}`));
    }
    const weapons = L.armsOf(itemsOf(actor).filter((i) => i?.type === "weapon").map((i) => i.name).filter(Boolean));
    if (weapons.length && shown("weapons")) lines.push(t("LOREKEEPER.Observe.Fights", { list: L.sheetNames(weapons).slice(0, 4).join(", ") }));
    const hp = attrs.hp ?? {}, now = Number(hp.value), max = Number(hp.max);
    if (shown("hurt") && Number.isFinite(now) && max > 0) lines.push(t(now / max >= 0.75 ? "LOREKEEPER.Observe.Hale" : now / max > 0.35 ? "LOREKEEPER.Observe.Bloodied" : "LOREKEEPER.Observe.NearDeath"));
    if (shown("senses")) {
      const s = L.senseRanges(attrs.senses);
      if (Number(s.truesight) > 0) lines.push(t("LOREKEEPER.Observe.Truesight"));
      if (Number(s.blindsight) > 0 || Number(s.tremorsense) > 0) lines.push(t("LOREKEEPER.Observe.Blind"));
      if (Number(s.darkvision) > 0) lines.push(t("LOREKEEPER.Observe.Dark"));
    }
    if (shown("gifts")) {
      const feats = itemsOf(actor).filter((i) => i?.type === "feat" && !NOT_GIFTS.test(String(i.name ?? "").trim()) && !L.isLegendaryFeat(i) && !L.isUniversalAction(i) && !L.isSizeUpItem(i)
        // 1.73.2: an order a companion is given ("Attack (companion action)") is no gift of its own.
        && !/\(companion action\)/i.test(String(i.name ?? ""))).map((i) => i.name).filter(Boolean);
      // 1.48.2: a trait that works against it (Sunlight Sensitivity) is its flaw, told as an opening, never among its gifts.
      // 1.49.0: Legendary Resistance with uses on the sheet is told by its count (Fight.LegRes) in the same read, not twice.
      const counted = Number(actor?.system?.resources?.legres?.max) > 0;
      // 1.76.0: with no count on the sheet, "Legendary Resistance (3/Day)" is told by what it does too, never by its rule's name.
      const legres = !counted ? feats.find((n) => /^legendary resistance\b/i.test(String(n ?? "").trim())) : null;
      const gifts = feats.filter((n) => !L.isFrailty(n) && !/^legendary resistance\b/i.test(String(n ?? "").trim())), flaws = feats.filter((n) => L.isFrailty(n));
      if (gifts.length) lines.push(t("LOREKEEPER.Observe.Gifts", { list: L.sheetNames(gifts).slice(0, 5).join(", ") }));
      if (legres) lines.push(t("LOREKEEPER.Fight.LegRes", { count: Number(/(\d+)\s*\/\s*d/i.exec(legres)?.[1]) || 3 }));
      if (flaws.length) lines.push(t("LOREKEEPER.Observe.Frailty", { list: L.sheetNames(flaws).slice(0, 3).join(", ") }));
      if (flaws.length) for (const k of L.flawSays(flaws)) lines.push(t(k));
    }
    if (shown("spells")) {
      const spells = itemsOf(actor).filter((i) => i?.type === "spell").map((i) => i.name).filter(Boolean);
      if (spells.length) lines.push(t("LOREKEEPER.Observe.Spells", { list: L.sheetNames(spells).slice(0, 5).join(", ") }));
    }
    return lines;
  };

  // ---- what the party has seen, kept ----
  const SEEN_CAP = 12;
  L.SEEN_CAP = SEEN_CAP;
  const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  /** Every masked face's real name in a line replaced by its alias, longest names first. */
  const hideNames = (record, line) => {
    const masked = Object.values(record?.subjects ?? {}).filter((e) => e?.mask?.masked && e.mask.realName).sort((a, b) => b.mask.realName.length - a.mask.realName.length);
    let out = String(line ?? "");
    for (const e of masked) out = out.replace(new RegExp(`\\b${escRe(e.mask.realName)}\\b`, "gi"), e.mask.alias || e.name);
    return out;
  };
  /** What the party saw of a creature, kept on its entry for The Lore: no repeats, the newest kept past the cap, masked names hidden. */
  L.addSeen = (record, key, lines = [], { at = new Date().toISOString(), privateTo = null } = {}) => {
    const entry = record?.subjects?.[key];
    const clean = (lines ?? []).map((l) => hideNames(record, l).trim()).filter(Boolean);
    if (!entry || !clean.length) return record;
    const next = structuredClone(record);
    const e = next.subjects[key];
    const all = [...(e.seen?.lines ?? [])];
    // 0.175.0 (audit): a private read's lines are its reader's (seen.mine), off The Lore's page until they share or the party sees the same.
    const ids = L.privateIds?.(privateTo) ?? null;
    if (ids) {
      const mine = { ...(e.seen?.mine ?? {}) };
      for (const id of ids) { const own = [...(mine[id] ?? [])]; for (const l of clean) if (!all.includes(l) && !own.includes(l)) own.push(l); mine[id] = own.slice(-SEEN_CAP); }
      e.seen = { lines: all, mine, at };
      return next;
    }
    for (const l of clean) if (!all.includes(l)) all.push(l);
    e.seen = { lines: all.slice(-SEEN_CAP), at, ...(e.seen?.mine ? { mine: e.seen.mine } : {}) };
    return next;
  };
  /** A reader's private Seen lines made the party's (0.175.0), when they share what they read. */
  L.shareSeen = (record, key, userId) => {
    const e = record?.subjects?.[key], own = e?.seen?.mine?.[userId];
    if (!own?.length) return record;
    const next = structuredClone(record), seen = next.subjects[key].seen;
    seen.lines = [...new Set([...(seen.lines ?? []), ...own])].slice(-SEEN_CAP);
    delete seen.mine[userId];
    if (!Object.keys(seen.mine).length) delete seen.mine;
    return next;
  };

  /**
   * Whether a read may say no tales are told of them (0.127.0, review): nothing found, the pages were read, and the campaign's
   * book is not the companion module' with that module off (examplesMissingFor where it is known, else that test alone).
   */
  L.noLoreFound = ({ harvested = null, failed = false } = {}) => !L.BANDS.some((b) => harvested?.[b]?.length) && !failed
    && !(L.examplesMissingFor?.() ?? (!!L.isExamplesFile?.(L.packById?.(L.campaignNow?.())?.profiles) && !L.examplesOn?.()));

  /**
   * What an Insight read found in a person, kept on their face (0.126.0: "keep that as pieces of lore about
   * the same person"). Emotions, Tells and Heart (the read's three bands) stay true of a person, so each band read is kept with
   * who read it and when; the mood and what they wanted are of that moment, so the last read keeps them, dated. A band read
   * privately stays the readers' own; read in the open once, it is the party's. `available` is every band the face has to
   * read, so the dossier can say honestly what is left; `noLore` (true or false, as the read found it) says whether any talk
   * of them exists at all.
   */
  L.keepRead = (record, key, { lines = {}, band = null, moment = [], by = null, byName = "", at = new Date().toISOString(), gameDate = null, privateTo = null, available = null, noLore = null } = {}) => {
    const entry = record?.subjects?.[key];
    if (!entry) return record;
    const next = structuredClone(record);
    const e = next.subjects[key];
    const reads = (e.reads ??= {});
    if (typeof noLore === "boolean") e.noLore = noLore;
    if (Array.isArray(available)) reads.available = L.BANDS.filter((b) => available.includes(b));
    const upto = band ? L.BANDS.slice(0, L.BANDS.indexOf(band) + 1) : [];
    // 0.127.0 (review): L.privateRecipient gives one id, which 0.126.0 spread into its letters; a band's old letters are its reader.
    const ids = L.privateIds(privateTo);
    const who = (was) => (!ids ? null : [...new Set([...(L.privateIds(was?.privateTo, was?.by) ?? []), ...ids])]);
    // Dated as every other stamp is, by the campaign's calendar when it keeps one (0.127.0, review).
    const date = gameDate ? { gameDate } : {};
    let kept = false;
    const told = {};
    for (const b of upto) {
      const text = (lines?.[b] ?? []).map((l) => hideNames(record, String(l ?? "")).trim()).filter(Boolean);
      if (!text.length) continue;
      told[b] = text;
      const was = reads[b];
      // A private read of a band the party holds in the open leaves the party's read as it was (0.127.0, review).
      if (was && !was.privateTo && ids) continue;
      // Read in the open once, the party's for good; else everyone who read it privately.
      const priv = who(was);
      // Told once, kept (0.191.0): the reading this one replaces stays in the face's history, never lost.
      if (was?.text?.length && JSON.stringify(was.text) !== JSON.stringify(text)) reads.history = [...(reads.history ?? []), { band: b, text: was.text, by: was.by ?? null, byName: was.byName ?? "", at: was.at ?? null, ...(was.gameDate ? { gameDate: was.gameDate } : {}), ...(was.privateTo ? { privateTo: was.privateTo } : {}) }].slice(-L.READ_HISTORY);
      reads[b] = { text, by, byName, at, ...date, ...(priv ? { privateTo: priv } : {}) };
      kept = true;
    }
    const now = (moment ?? []).map((l) => hideNames(record, String(l ?? "")).trim()).filter(Boolean);
    // The party's last mood is never made one reader's own (0.127.0, review).
    if ((kept || now.length) && !(ids && reads.last && !reads.last.privateTo)) reads.last = { lines: now, by, byName, at, ...date, ...(ids ? { privateTo: ids } : {}) };
    // 0.132.0 (secrets for tonight): a planted line the read told ticks itself in the same save; a read's bands are not lore, so by line only.
    return typeof L.secretsFoundIn === "function" ? L.secretsFoundIn(next, { key, texts: told, by, byName, at, how: "read", lineOnly: true }) : next;
  };
  /** The reads this viewer may see: every band for the GM, a private one only for those who read it. */
  L.readsVisible = (entry, { viewerId = null, isGM = false } = {}) => {
    const reads = entry?.reads ?? {};
    // A reader's id spread into letters (0.126.0) still lets that reader see it (0.127.0, review).
    const mayRead = (x) => !!x && (isGM || !x.privateTo || L.privateHas(x.privateTo, viewerId, x.by));
    const bands = Object.fromEntries(L.BANDS.filter((b) => mayRead(reads[b]) && reads[b].text?.length).map((b) => [b, reads[b]]));
    return { bands, last: mayRead(reads.last) && reads.last.lines?.length ? reads.last : null, available: reads.available ?? null };
  };
  /** The bands still to read in a face, for this viewer: of the ones it has, those not yet read. Null when it was never read. */
  L.readsLeft = (entry, opts = {}) => {
    const seen = L.readsVisible(entry, opts);
    if (!seen.available) return null;
    return seen.available.filter((b) => !seen.bands[b]);
  };
  /**
   * The read half of a dossier's Lore (0.126.0): the three Insight bands, each with who read it and when, an empty one dashed,
   * and the last read's mood. `when(stamp)` words a date; `you` says "you" to a player and "the party" to the GM.
   */
  L.readHalfHtml = ({ entry, name = "", viewerId = null, isGM = false, when = () => "", t = (k) => k } = {}) => {
    const esc = (x) => L.escape(x);
    const seen = L.readsVisible(entry, { viewerId, isGM });
    const head = `<h4 class="lk-half-head">${esc(t(isGM ? "LOREKEEPER.ReadHalf.HeadGM" : "LOREKEEPER.ReadHalf.Head", { name }))}</h4>`;
    const pips = `<div class="lk-read-pips">${L.BANDS.map((b) => `<i class="lk-read-pip lk-read-${b}${seen.bands[b] ? " on" : ""}">&#9670; ${esc(t(`LOREKEEPER.ReadBand.${b}`))}</i>`).join("")}</div>`;
    if (!Object.keys(seen.bands).length && !seen.last) return `<div class="lk-half lk-half-read">${head}${pips}<p class="lk-muted">${esc(t("LOREKEEPER.ReadHalf.None", { name }))}</p></div>`;
    const by = (x) => [x.byName, when(x)].filter(Boolean).join(" · ");
    const bands = L.BANDS.map((b) => {
      const x = seen.bands[b];
      if (!x) return (seen.available ?? L.BANDS).includes(b) ? `<div class="lk-read-band lk-read-${b} empty"><span class="lk-read-lab">${esc(t(`LOREKEEPER.ReadBand.${b}`))}</span><p class="lk-muted">${esc(t("LOREKEEPER.ReadHalf.NotYet"))}</p></div>` : "";
      return `<div class="lk-read-band lk-read-${b}"><span class="lk-read-lab">${esc(t(`LOREKEEPER.ReadBand.${b}`))} <em>${esc(by(x))}</em></span>${x.text.map((l) => `<p>${esc(l)}</p>`).join("")}</div>`;
    }).join("");
    // Told before (0.191.0): every reading a later one replaced, kept and shown, oldest first.
    const older = (typeof L.readHistoryOf === "function" ? L.readHistoryOf(entry, { isGM, viewerId }) : []).filter((x) => !x.current);
    const history = older.length ? `<details class="lk-read-history"><summary>${esc(t("LOREKEEPER.ReadHalf.Before", { n: older.length }))}</summary><ul>${older.map((x) => `<li><span class="lk-read-lab">${esc(t(`LOREKEEPER.ReadBand.${x.band}`))} <em>${esc(by(x))}</em></span> ${esc((x.text ?? []).join(" "))}</li>`).join("")}</ul></details>` : "";
    const last = seen.last ? `<div class="lk-read-moment"><b>${esc(t("LOREKEEPER.ReadHalf.Last", { who: seen.last.byName || t("LOREKEEPER.ReadHalf.Someone"), name, when: when(seen.last) }))}</b>${seen.last.lines.map((l) => `<p>${esc(l)}</p>`).join("")}</div>` : "";
    return `<div class="lk-half lk-half-read">${head}${pips}${bands}${last}${history}</div>`;
  };

  /** One read of a foe per character per fight. */
  L.readThisFight = (entry, characterKey, combatId) => !!combatId && entry?.read?.[characterKey] === combatId;
  L.stampRead = (record, subjectKey, characterKey, combatId) => {
    const next = structuredClone(record);
    const e = next.subjects?.[subjectKey];
    if (!e) return next;
    e.read = { ...(e.read ?? {}), [characterKey]: combatId };
    return next;
  };

  /**
   * The edge: one round of advantage on attacks against that token alone,
   * through midi-qol's conditional flag. Inert without midi-qol.
   */
  L.edgeEffect = ({ foeName, foeKey, tokenUuid, combatId, img = null, t = (k, d) => `Read: ${d?.foe ?? ""}` } = {}) => ({
    name: t("LOREKEEPER.Fight.EdgeName", { foe: foeName }),
    img: img ?? "icons/svg/eye.svg",
    duration: { rounds: 1 },
    changes: [{ key: "flags.midi-qol.advantage.attack.all", mode: 5, value: `targetUuid === "${tokenUuid}"`, priority: 20 }],
    flags: { [L.ID]: { edge: { foeKey, tokenUuid, combatId } } }
  });
  /**
   * 1.54.0, the Hunters edge (the owner picked it over flanking and a size change): a fight read that reaches Hunters, not Few,
   * gives the reader +1d4 on their next attack against that foe, by itself with no question to the GM. It lasts to the end of
   * the reader's next turn (`until`, as Misjudged's), outside a fight a minute, and is spent on that one attack roll. Few keeps
   * its own edge (advantage, the GM choosing). Needs no midi-qol: the die joins the attack roll's own parts.
   */
  L.SHARP_DIE = "1d4";
  L.sharpEffect = ({ foeName = "", foeKey = null, tokenUuid = null, combat = null, until = null, img = null, t = (k) => k } = {}) => ({
    name: t("LOREKEEPER.Fight.SharpName", { foe: foeName, die: L.SHARP_DIE }),
    img: img ?? "icons/svg/eye.svg",
    description: t("LOREKEEPER.Fight.SharpHint", { foe: foeName, die: L.SHARP_DIE }),
    duration: combat ? { rounds: 2, combat: combat.id ?? null, startRound: combat.round ?? null, startTurn: combat.turn ?? null } : { seconds: L.MISJUDGED_SECONDS },
    changes: [],
    flags: { [L.ID]: { sharp: { tokenUuid, foeKey, until: combat ? until : null } } }
  });
  /** What a Hunters edge is, or null. */
  L.sharpOf = (effect) => { const s = effect?.flags?.[L.ID]?.sharp; return s && typeof s === "object" && s.tokenUuid ? { tokenUuid: s.tokenUuid, until: s.until ?? null } : null; };
  /** Does this roll take the Hunters edge? Only an attack roll, made with that foe targeted. */
  L.sharpTakes = (s, { kinds = [], targets = [] } = {}) => !!s?.tokenUuid && kinds.includes("attack") && targets.includes(s.tokenUuid);
  /** Add the die to the attack about to be rolled (its first roll's parts, read when dnd5e builds the roll). */
  L.sharpApply = (config, die = L.SHARP_DIE) => {
    const r = config?.rolls?.[0];
    if (!r || typeof r !== "object") return false;
    r.parts = [...(Array.isArray(r.parts) ? r.parts : []), die];
    return true;
  };
  /** An edge is spent once an attack lands on its foe. */
  L.edgeSpent = (effect, targetUuids = []) => {
    const edge = effect?.flags?.[L.ID]?.edge;
    return !!edge?.tokenUuid && targetUuids.includes(edge.tokenUuid);
  };

  // ---- the monster book ----
  /** A creature's bands from a monster book, by name or alias; a numbered token name ("Wolf 3", "Wolf (3)") is the creature. */
  /** One entry's three bands, its lines trimmed and blanks dropped. */
  const entryBands = (e) => { const band = (b) => (Array.isArray(e?.[b]) ? e[b].map((s) => String(s ?? "").trim()).filter(Boolean) : []); return { common: band("common"), learned: band("learned"), secret: band("secret") }; };
  L.monsterLore = (book, name) => {
    if (!book || typeof book !== "object") return null;
    // 1.76.1: the name as written first, so an entry whose own name ends in a number ("Giant Abomination CR4", "Maw
    // (Chapter 12)") is read, then without a token's number.
    const tries = [...new Set([L.normName(name), L.normName(String(name ?? "").replace(/\s*\(?\d+\)?\s*$/, ""))])].filter(Boolean);
    for (const n of tries) for (const [key, e] of Object.entries(book)) {
      if (L.normName(key) === n || (Array.isArray(e?.aliases) && e.aliases.some((a) => L.normName(a) === n))) {
        const band = (b) => (Array.isArray(e[b]) ? e[b].map((s) => String(s ?? "").trim()).filter(Boolean) : []);
        return { common: band("common"), learned: band("learned"), secret: band("secret") };
      }
    }
    return null;
  };
  /**
   * 1.76.0: the names a sheet may be filed under in a book, nearest first: as written, then without a form ("Marek Holt,
   * 1st Form"), a role after a dash ("Pell - Vampire Spawn") or a title after a comma ("Halla, First Prisoner").
   */
  L.bookNameTries = (name) => {
    const raw = String(name ?? "").replace(/\s*\(?\d+\)?\s*$/, "").trim();
    const forms = [raw, raw.replace(/,?\s*\b\d+(?:st|nd|rd|th)\s+form$/i, ""), raw.replace(/\s+[-\u2013\u2014]\s+.*$/, ""), raw.replace(/,\s+.*$/, "")];
    return [...new Set(forms.map((x) => L.normName(x.trim())).filter(Boolean))];
  };
  // 1.83.1: each book's names are read once: a normalized name (or alias) -> the first entry it stands for. Every creature of the
  // world looked up in two books, name by name, froze the GM's screen for over a second just after the world loaded.
  const bookIndex = new WeakMap();
  const indexOf = (book) => {
    const kept = bookIndex.get(book);
    if (kept) return kept;
    const names = new Map();
    for (const [key, e] of Object.entries(book)) for (const x of [key, ...(Array.isArray(e?.aliases) ? e.aliases : [])]) { const n = L.normName(x); if (!names.has(n)) names.set(n, key); }
    bookIndex.set(book, names); // a book is never changed in place: an edited voice is read from its file again
    return names;
  };
  L.monsterEntry = (book, name) => {
    if (!book || typeof book !== "object") return null;
    const names = indexOf(book);
    for (const n of L.bookNameTries(name)) { const key = names.get(n); if (key !== undefined) return { name: key, lore: entryBands(book[key]) }; }
    return null;
  };

  // ---- lore worth the name ----
  /** A harvest table (what a carcass gives, for the Bazaar) is never lore. */
  L.isHarvestPage = ({ journalName = "", html = "" } = {}) => /harvest/i.test(String(journalName)) || /what its body gives/i.test(String(html));
  /** A book citation ("Large beast. Monsters of Grimnir, p. 414") is never a line of lore. */
  const CITATION = /^(tiny|small|medium|large|huge|gargantuan)\s+[a-z ()]+?(,\s*challenge\s*[\d/]+)?\.\s*[^.]*?(\bp\.\s*\d+|#\d+)/i;
  /** The line under a magic item's name ("Ring, very rare (requires attunement)"): its page is about the item, never a creature. */
  L.isItemLine = (line) => /^\s*(?:ring|wondrous item|weapon|armou?r|potion|rod|staff|wand|scroll|adventuring gear)\b[^.]{0,60},\s*(?:common|uncommon|rare|very rare|legendary|artifact|unique|rarity varies)\b/i.test(String(line ?? ""));
  L.dropCitations = (lines = []) => (lines ?? []).filter((l) => !CITATION.test(String(l ?? "").trim()));
  /** The Skald's (or Van Richten's) book fills every band a page leaves empty, so a creature always has what a teller said. */
  L.fillFromBook = (harvested = {}, book = null) => {
    const out = {};
    for (const b of L.BANDS) out[b] = (harvested?.[b] ?? []).length ? [...harvested[b]] : [...(book?.[b] ?? [])];
    return out;
  };

  /** The module's own voices (0.59.0: the sage, for any campaign, SRD creatures only), and the one a world with no pack's voice hears. */
  L.MODULE_VOICES = Object.freeze(["sage", "skald", "vanrichten"]);
  L.DEFAULT_VOICE = "sage";
  /**
   * Which voice tells the monster book: the setting, else the campaign pack's (0.59.0: the GM's choice, else the one the
   * sources name), else Van Richten where the sources name Ravenloft, else the default; "off" is none.
   */
  L.monsterBookFor = ({ voice = "auto", roots = [], pack = null, none = false } = {}) => {
    if (voice === "off") return null;
    if (L.MODULE_VOICES.includes(voice)) return voice;
    // A voice of the GM's own, installed with the world (0.41.0).
    if (String(voice ?? "").startsWith("custom:")) return voice;
    // My own campaign (no pack): the default, never a pack the sources would have named (review).
    if (none) return L.DEFAULT_VOICE;
    const p = pack ?? L.packById?.(L.activePackId?.({ roots }) ?? null) ?? null;
    if (p?.voice) return p.voice;
    if (!p && (roots ?? []).some((r) => /ravenloft/i.test(String(r)))) return "vanrichten";
    return L.DEFAULT_VOICE;
  };

  /** The skill a Size up rolls: the subject's natural skill, else Nature for a creature and History for a person with no type on the sheet. */
  L.sizeUpSkill = (subject) => L.naturalSkill(subject, null) ?? (subject?.kind === "Beasts" ? "nat" : subject?.kind === "People" ? "his" : null);
  /** Out of a fight, a person is read with Insight (the social read); in a fight, or for a creature, the knowledge skill. */
  /**
   * Whether Size up out of a fight may read someone's face (review, 0.50.0): a rolled persona, or a face that is
   * someone (named, or a stat block the GM made someone of). A plain stat block ("Raider", a person since Raiders' types
   * are read as words) is read as what it is, with a knowledge roll, as it was before.
   */
  L.sizeUpHasProfile = ({ record = null, subject = null, persona = null } = {}) => {
    if (persona) return true;
    const key = subject?.key ?? null;
    const entry = key ? record?.subjects?.[key] : null;
    if (entry) return !(typeof L.plainFace === "function" && L.plainFace(record, key));
    return !(typeof L.genericName === "function" && L.genericName(subject?.name ?? ""));
  };

  /**
   * Who is read as a person (0.184.0). A humanoid always was. Now also a face the record files under
   * People whatever its stat block says (Strahd is undead, and a person), and, where the world allows it, anyone with a name of
   * their own who can talk (a tongue and Intelligence 4 or more) and whose kind the people lines fit (a giant, a fey, the undead,
   * an aberration). A "Hill Giant" or a "Ghost" with no name stays a creature.
   */
  L.namedTalker = (subject, actor) => {
    if (!actor || !L.readablePerson(actor) || (typeof L.genericName === "function" && L.genericName(subject?.name ?? ""))) return false;
    const sys = actor.system ?? {}, tongues = sys.traits?.languages?.value;
    const speaks = (tongues?.size ?? tongues?.length ?? 0) > 0 || !!String(sys.traits?.languages?.custom ?? "").trim();
    return speaks && Number(sys.abilities?.int?.value) >= 4;
  };
  /** 1.86.0: a creature that only wears a rolled name: a persona with no face of its own, on a sheet that is no person's kind. */
  L.namedBeast = (persona, actor) => !!persona && !persona.face && !!actor && !/^(?:humanoid|giant|fey|celestial|$)/i.test(String(actor.system?.details?.type?.value ?? "").trim());
  /**
   * 1.86.0: a read says a name once. `lines` as told; the card has named them already, so "Old Smith" that begins a
   * sentence or follows "that" and does something is "he" or "she", "Old Smith's" is "his" or "her", and any other is the
   * first name. Of a "they" only the first name is used, since the verb would have to change with it. A name that opens on a
   * title or "The" is kept whole.
   */
  const TITLE = /^(?:the|a|an|old|captain|mother|father|brother|sister|lord|lady|king|queen|prince|princess|jarl|sir|dame|saint|st|master|elder|chief|priest|priestess|uncle|aunt|baron|count|countess|doctor|dr|mr|mrs|ms|madam|van|völv|blacksmith)\.?$/i;
  L.nameOnce = (lines = [], name = "", who = null) => {
    const full = String(name ?? "").trim(); if (!full) return [...lines];
    const first = full.split(/\s+/)[0], short = /\s/.test(full) && first.length > 1 && /^\p{L}/u.test(first) && !TITLE.test(first) ? first.replace(/,$/, "") : full;
    const esc = full.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), P = { she: ["she", "her"], he: ["he", "his"] }[who] ?? null;
    const re = new RegExp(`(?<!\\p{L})${esc}(['\u2019]s)?(?![\\p{L}])`, "gu"), up = (w) => w[0].toUpperCase() + w.slice(1);
    return lines.map((line) => String(line ?? "").replace(re, (m, own, at, whole) => {
      const before = whole.slice(0, at), after = whole.slice(at + m.length), opens = /(?:^|[.!?]["'\u201D\u2019]?\s+)$/.test(before);
      if (!P) return `${short}${own ?? ""}`;
      if (own) return opens || /:\s*$/.test(before) ? up(P[1]) : P[1];
      // Doing something: a verb follows at once ("Smith swings", "that Smith has"), never "Smith and".
      const does = /^\s+(?!(?:and|or|of|with|from|in|on|at|to|by|as|the)\b)[a-z]/.test(after);
      if (does && (opens || /:\s*$/.test(before))) return up(P[0]);
      if (does && /(?:,|;|\b(?:that|when|while|if|because|as|and|but|before|after|where|how|what))\s+$/i.test(before)) return P[0];
      return short;
    }));
  };
  L.personSubject = (subject, { actor = null, entry = null, talkers = true } = {}) => {
    if (!subject || subject.kind === "People") return subject;
    if (subject.kind !== "Beasts") return subject;
    return entry?.kind === "People" || (talkers && L.namedTalker(subject, actor)) ? { ...subject, kind: "People" } : subject;
  };
  L.sizeUpSkillFor = ({ subject, inFight = false, hasProfile = true } = {}) => (!inFight && hasProfile && subject?.kind === "People" ? "ins" : L.sizeUpSkill(subject));

  // ---- the social read ----
  // "St." and its kind end no sentence (0.66.0: "the bones of St. Andral" was cut after "St.").
  const ABBREV = /\b(St|Dr|Mr|Mrs|Ms)\./g;
  // 1.76.1: a quote that closes after the stop stays with its sentence ("worse than knights.' He bet well.").
  const sentences = (text) => String(text ?? "").replace(ABBREV, "$1\u0000").match(/[^.!?]+[.!?]+["'\u201D\u2019]*|[^.!?]+$/g)?.map((s) => s.replace(/\u0000/g, ".").trim()).filter(Boolean) ?? [];
  /**
   * The book's GM text a profile can carry (0.66.0, the spoiler audit): a sentence opening with the book's stat
   * parenthetical, its name cut ("(NE frost giant with 180 hit points) is the jarl..."), or one telling "In truth...".
   */
  const BOOK_TEXT = (s) => /^\(/.test(s) || /\bin truth\b/i.test(s);
  /** A section's sentences a player may hear: the book's GM text dropped, then the numbers and statblock lines lore reads drop. */
  const playerSentences = (text) => sentences(text).filter((s) => !BOOK_TEXT(s))
    .map((s) => L.cutGmNumbers?.(s) ?? s).filter((s) => s && !(L.isStatNoise?.(s) ?? false));
  /**
   * A person read in conversation, from the profile: what they show
   * (Emotions), what they want (Motivations), what only they know (the
   * Persona's "Only ..." sentence, and nothing when it has none: 0.66.0, its
   * last sentence was most often the book's GM text). Every line passes the
   * filters above. Null without a profile.
   */
  /** The stock "Name most often feels a, b, c and d." is a GM's note: said to a player it is "Name seems a and b." Any other words stand. */
  L.plainFeeling = (line, { t = null } = {}) => {
    const m = /^(\S+).*? most often feels (.+?)\.?$/i.exec(String(line ?? "").trim());
    if (!m || !t) return line;
    const [a, b] = m[2].split(/,\s*(?:and\s+)?|\s+and\s+/).map((x) => x.trim()).filter(Boolean);
    return b ? t("LOREKEEPER.Social.SeemsTwo", { name: m[1], a, b }) : t("LOREKEEPER.Social.SeemsOne", { name: m[1], a });
  };
  /**
   * A face's page with the book's Glance laid on it (0.159.0), so a first read is new without touching the page. The GM's own words win:
   * Emotions changed from the book's, and not the stock line, and the Glance stays away.
   */
  L.withGlance = (sections = {}, profile = null) => {
    const out = { ...sections };
    const glance = String(profile?.glance ?? "").trim(), own = String(sections?.Emotions ?? "").trim();
    const theirs = !!own && L.normName(own) !== L.normName(profile?.sections?.Emotions ?? "") && !/ most often feels /i.test(own);
    if (glance && !String(sections?.Glance ?? "").trim() && !theirs) out.Glance = glance;
    // The book's newer Tells and Heart (0.160.0): a page still holding a line an earlier book wrote reads the book's new one, with
    // nothing to paste; a line the GM wrote or changed stays.
    const was = new Set(profile?.was ?? []);
    for (const k of ["Tells", "Heart"]) {
      const page = String(sections?.[k] ?? "").trim(), book = String(profile?.sections?.[k] ?? "").trim();
      if (page && book && L.readKey(page) !== L.readKey(book) && was.has(L.contentHash(L.readKey(page)))) out[k] = book;
      // 1.85.0: a page with none of its own reads the book's, unless the GM has made this person their own.
      if (!page && book && !theirs) out[k] = book;
    }
    return Object.keys(out).length === Object.keys(sections ?? {}).length && Object.keys(out).every((k) => out[k] === sections?.[k]) ? sections : out;
  };
  /** A line as the book's earlier versions are known by (0.160.0): letters and digits only, so Foundry's quotes and spaces never matter. */
  L.readKey = (s) => String(s ?? "").toLowerCase().replace(/&[a-z]+;|&#\d+;/g, " ").replace(/[^a-z0-9\u00c0-\u024f]+/g, "");
  L.socialRead = (sections = {}, { t = null } = {}) => {
    // The first read (0.159.0): what anyone would notice, from the book's Glance, else the Emotions line said as a person would.
    const glance = playerSentences(sections?.Glance).join(" ");
    const emotions = glance || L.plainFeeling(playerSentences(sections?.Emotions).join(" "), { t });
    // The middle band reads their Tells when written (0.113.0, the GM: what they want hid too much; visual cues and what others
    // know of them instead), else their Motivations as before.
    const motivations = playerSentences(String(sections?.Tells ?? "").trim() ? sections.Tells : sections?.Motivations).join(" ");
    const persona = sentences(sections?.Persona);
    if (!String(sections?.Emotions ?? "").trim() && !String(sections?.Motivations ?? "").trim() && !String(sections?.Tells ?? "").trim() && !String(sections?.Heart ?? "").trim() && !persona.length) return null;
    // The top band reads their Heart when written (0.114.0, the GM: a plan or a fact cannot be read in a face; what they feel
    // underneath, and what gives it away, can), else the Persona's Only sentence as before. The Only sentence stays lore's.
    const heart = playerSentences(sections?.Heart).join(" ");
    const only = heart || (persona.filter((s) => /^only\b/i.test(s)).flatMap(playerSentences)[0] ?? "");
    return { common: emotions ? [emotions] : [], learned: motivations ? [motivations] : [], secret: only ? [only] : [] };
  };

  // ---- Clues that add up (0.88.0) ----
  /** A band's lines as clues, one sentence each. */
  L.clueSentences = (line) => sentences(line);
  L.clueList = (harvested = {}) => Object.fromEntries(L.BANDS.map((b) => [b, (harvested?.[b] ?? []).flatMap((l) => sentences(l))]));
  /** Each clue a read turns: one, and one more for every five over the band's DC, three at most. */
  L.CLUE_STEP = 5;
  L.CLUE_MAX = 3;
  const knownOf = (held) => new Set((held?.text ?? []).flatMap((l) => sentences(l)).map((s) => L.normName(s)));
  /** Whether a band is the viewer's to build on: held by the party (or privately by them) and not yet whole. */
  const heldFor = (held, viewerId) => !!held && (!held.privateTo || !viewerId || held.privateTo.includes(viewerId));
  /**
   * The clues a read turns (0.88.0): from the lowest band up to the one earned, the first the party does not know, as many as
   * the roll earns. A band held whole (every band of a world that learned band by band) is never added to. `partial` says
   * which bands are still not whole after; `totals` how many clues each band has, so a player's dossier can count them.
   * @returns {{texts: object, partial: object, totals: object}}
   */
  L.cluesFor = ({ band = null, total = 0, dcs = L.DEFAULT_DCS, harvested = {}, entryBands = {}, viewerId = null, count = null, prefer = null } = {}) => {
    const list = L.clueList(harvested);
    const totals = Object.fromEntries(L.BANDS.map((b) => [b, list[b].length]));
    if (!band) return { texts: {}, partial: {}, totals };
    let n = count ?? Math.min(L.CLUE_MAX, 1 + Math.max(0, Math.floor((Number(total) - Number(dcs?.[band] ?? L.DEFAULT_DCS[band])) / L.CLUE_STEP)));
    const texts = {}, partial = {};
    // Each earned band the viewer may still add to, with the clues it does not know yet.
    const open = [];
    for (const b of L.BANDS.slice(0, L.BANDS.indexOf(band) + 1)) {
      const held = heldFor(entryBands?.[b], viewerId) ? entryBands[b] : null;
      if (held && !held.partial) continue;
      const known = knownOf(held);
      open.push({ b, fresh: list[b].filter((s) => !known.has(L.normName(s))), take: [] });
    }
    // What the party is chasing comes first, from any band the roll earned (0.111.0, 26A): a clue naming a face they strung to this one.
    if (prefer) for (const o of open) for (const s of o.fresh) if (n > 0 && prefer(s)) { o.take.push(s); n -= 1; }
    // Then the lowest band up, as written.
    for (const o of open) for (const s of o.fresh) if (n > 0 && !o.take.includes(s)) { o.take.push(s); n -= 1; }
    for (const o of open) if (o.take.length) { texts[o.b] = o.take; partial[o.b] = o.fresh.length > o.take.length; }
    return { texts, partial, totals };
  };
  /** An autopsy's clues (1.73.1): the first band whole, and the roll's own clues spent on the deeper bands alone. */
  L.autopsyClues = ({ band = null, harvested = {}, ...rest } = {}) => {
    const given = L.cluesFor({ ...rest, band: "common", harvested, count: Infinity });
    if (!band || band === "common") return given;
    const deep = L.cluesFor({ ...rest, band, harvested: { ...harvested, common: [] } });
    return { texts: { ...given.texts, ...deep.texts }, partial: { ...given.partial, ...deep.partial }, totals: given.totals };
  };
  /**
   * How much of a face the party knows, by its clues (0.88.0): each band's known and total, for the dossier's "4 of 9". Null
   * for a face whose clues were never counted (a world that learned band by band).
   */
  L.clueCount = (entry, { viewerId = null } = {}) => {
    const totals = entry?.clueTotals;
    if (!totals) return null;
    const per = L.BANDS.map((b) => {
      const held = heldFor(entry.bands?.[b], viewerId) ? entry.bands[b] : null;
      const total = Number(totals[b]) || 0;
      const known = !held ? 0 : held.partial ? Math.min(total, knownOf(held).size) : total;
      return { band: b, known, total };
    });
    return { per, known: per.reduce((n, x) => n + x.known, 0), total: per.reduce((n, x) => n + x.total, 0) };
  };

  /**
   * Lore drafted from a face's profile (0.87.0), for the GM to tick: Folk from the
   * Persona's public line ("To the Lutan, Trandil is ...") and how they look; Hunters from Motivations (written to be told),
   * and the Relationships' first sentence unticked (a GM section); Few from the "Only ... knows that" sentence, and the first
   * "In truth" sentence unticked (it may spoil). Only the bands in `bands` are drafted; a masked face's lines all come
   * unticked (its profile may name who it is). Every line passes the filters the social read uses.
   * @returns {Array<{band: string, text: string, tick: boolean, from: string, hint?: string}>}
   */
  L.draftLore = (sections = {}, { bands = L.BANDS, masked = false } = {}) => {
    const out = [];
    const add = (band, text, from, tick = true, hint = "") => {
      const s = String(text ?? "").replace(/\s+/g, " ").trim();
      if (!s || !bands.includes(band) || out.some((x) => x.text === s)) return;
      out.push({ band, text: s, tick: tick && !masked, from, ...(hint || masked ? { hint: masked ? "masked" : hint } : {}) });
    };
    const persona = sentences(sections?.Persona);
    // The first "To ..." sentence, if it is a public one (never "To those he trusts", "To Hel's own").
    const first = persona.find((s) => /^To\s/i.test(s));
    const pub = first && !/^To (?:those|his|her|their|him|me)\b/i.test(first) && !/^To [^,]{0,40}\b(?:own|trust\w*|know\w*|closest|inner|few|secret\w*|initiates?)\b/i.test(first) ? first : "";
    if (pub) add("common", playerSentences(pub)[0] ?? "", "Persona");
    // "They wear" as well as "He wears".
    const look = persona.find((s) => /^(?:He|She|They)\s+(?:wears?|carr(?:y|ies)|has|have|bears?|keeps?|dress(?:es)?|walks?|speaks?|stands?|smells?)\b/.test(s));
    if (look) add("common", playerSentences(look)[0] ?? "", "Persona");
    // Hunters from their Tells, written to be noticed (0.113.0), else from Motivations.
    const tells = playerSentences(sections?.Tells).join(" ");
    const motive = tells || playerSentences(sections?.Motivations).join(" ");
    if (motive) add("learned", motive, tells ? "Tells" : "Motivations");
    const rel = playerSentences(sections?.Relationships)[0];
    if (rel) add("learned", rel, "Relationships", false, "gm");
    const only = persona.filter((s) => /^only\b/i.test(s)).flatMap(playerSentences)[0];
    // Once learned it is no longer theirs alone: "Only Trandil knows that they ..." reads "Few know that they ...".
    // "Only Dmitri knows the extent of ..." reads "Few know the extent of ..." (0.89.0: not "Few know that the extent").
    if (only) add("secret", only.replace(/^Only\s+.+?\s+knows?\s+(that\s+)?/i, (m, that) => (that ? "Few know that " : "Few know ")), "Persona");
    // The truth the book keeps for the GM: offered, never ticked.
    const truth = persona.find((s) => /^in truth\b/i.test(s));
    if (truth) add("secret", truth.replace(/^in truth,?\s*/i, "").replace(/^\w/, (c) => c.toUpperCase()), "Persona", false, "spoil");
    return out;
  };
  /**
   * A face's own lore page from what it has and the lines ticked (0.87.0): Folk first, as one paragraph; each Hunters line a
   * paragraph; Few under a Secrets heading. What the face already had is kept, in its band, ahead of the new lines.
   */
  L.draftProse = (have = {}, lines = []) => {
    const of = (band) => [...(have?.[band] ?? []), ...(lines ?? []).filter((x) => x.band === band && String(x.text ?? "").trim()).map((x) => String(x.text).trim())];
    const folk = of("common"), hunters = of("learned"), few = of("secret");
    // With no Folk line the first paragraph would be read as Folk: a Lore heading keeps Hunters as Hunters (0.88.2, found live: Vefir).
    return [folk.join(" "), ...(hunters.length && !folk.length ? [`# ${L.LORE_HEADING}`] : []), ...hunters, ...(few.length ? [`# ${L.SECRETS_HEADING}`, ...few] : [])].filter(Boolean).join("\n\n");
  };
  L.SECRETS_HEADING = "Secrets";
  L.LORE_HEADING = "Lore";

  /**
   * The lines an Insight read sends for the tiers earned, every masked face's real name hidden (0.80.4, found checking 0.66 on
   * the real Raiders data: reading "the frightened stranger" said "Sister Small most often feels ..."). Surnames too.
   */
  L.socialLines = (record, read, band) => {
    if (!read || !band) return [];
    const mask = (l) => (typeof L.maskLabel === "function" ? L.maskLabel(record, l) : hideNames(record, l));
    return L.BANDS.slice(0, L.BANDS.indexOf(band) + 1).flatMap((b) => read[b] ?? []).map(mask);
  };

  /** The profile an Insight read draws on (0.46.0): a persona's own sections; a promoted character's (or anyone's) page. */
  L.socialSectionsFor = (tokenDoc, pageSections = () => ({})) => {
    const p = (tokenDoc?.flags ?? tokenDoc?._source?.flags)?.[L.ID ?? "the-lorekeeper"]?.persona;
    return p && !p.face ? (p.sections ?? {}) : (pageSections() ?? {});
  };

  /** The size-up flag a roll carries, else null. */
  /** What a roll of Read the room asked about, or null (0.158.0). */
  L.readRoomRoll = (message) => {
    const f = message?.flags?.[L.ID]?.roomRead;
    return f && typeof f === "object" && Array.isArray(f.tokenIds) ? { sceneId: f.sceneId ?? null, characterId: f.characterId ?? null, tokenIds: f.tokenIds.map(String).slice(0, L.ROOM_CAP) } : null;
  };
  L.readSizeUp = (message) => {
    const f = message?.flags?.[L.ID]?.sizeUp;
    // 1.27.0: the action use (`action`, Social or Combat in `mode`) and an NPC's own read (`npc`, answered where it was rolled).
    return f && typeof f === "object" ? { subjectKey: f.subjectKey ?? null, tokenId: f.tokenId ?? null, sceneId: f.sceneId ?? null, characterId: f.characterId ?? null, look: f.look ?? "", social: !!f.social, reroll: !!f.reroll, place: !!f.place, item: !!f.item, itemUuid: f.itemUuid ?? null,
      action: !!f.action, mode: f.mode === "social" || f.mode === "combat" ? f.mode : null, npc: !!f.npc } : null;
  };

  /**
   * How a face's lore reads (0.60.0: "B with the DC from C"): the source's blocks in order, each paragraph
   * with its tier and the DC that earns it (or why it is not read), a count a tier, and every warning. `source` is
   * page (the marks of a page), bestiary (a Bestiary page's bands), ruling (a ruling's bands), book (no page; a voice's
   * lines) or none. A tier a page leaves empty is filled from `book`, as loreFor fills it; a ruling stands alone.
   */
  L.readsModel = ({ source = "none", marks = [], bands = null, book = null, bookName = "", dcs = L.DEFAULT_DCS, pageName = "", journalName = "", uuid = null, profile = false, own = false, t = (k) => k } = {}) => {
    const tier = (b) => t(`LOREKEEPER.Tier.${b}`);
    const tagOf = (b) => t("LOREKEEPER.Reads.Tag", { dc: dcs?.[b] ?? "", tier: tier(b) });
    const blocks = [];
    const unknown = [];
    if (source === "page") {
      for (const m of marks ?? []) {
        if (m.kind === "heading") { if (m.band === null && m.text) unknown.push(m.text); blocks.push({ kind: "heading", text: m.text, known: m.band !== null }); continue; }
        let band = m.band, tag;
        if (band === "drop") tag = m.why === "placeholder" ? t("LOREKEEPER.Reads.Placeholder") : t("LOREKEEPER.Reads.Dropped", { heading: m.under ?? "" });
        else if (!m.kept) { tag = t(m.why === "stat" ? "LOREKEEPER.Reads.Stat" : "LOREKEEPER.Reads.Numbers"); band = "drop"; }
        else if (!(L.dropCitations?.([m.kept]) ?? [m.kept]).length) { tag = t("LOREKEEPER.Reads.Citation"); band = "drop"; }
        else tag = tagOf(band);
        blocks.push({ kind: "para", band, tag, text: band === "drop" ? m.text : m.kept, runIn: m.runIn ?? null, cut: band !== "drop" && L.normName(m.kept) !== L.normName(m.text), src: own ? "own" : "page" });
      }
    } else {
      const lines = source === "book" ? book : bands;
      for (const b of L.BANDS) for (const line of lines?.[b] ?? []) blocks.push({ kind: "para", band: b, tag: tagOf(b), text: String(line ?? ""), runIn: null, cut: false, src: source === "book" ? "book" : source === "ruling" ? "ruling" : "page" });
    }
    // Where each line comes from (0.123.0): a band the page leaves empty shows the book's lines in their
    // place, each marked, so the GM sees every line a roll can hand and whose it is.
    const pageFills = source === "page" || source === "bestiary";
    if (pageFills) for (const b of L.BANDS) {
      if (blocks.some((x) => x.kind === "para" && x.band === b)) continue;
      const add = (book?.[b] ?? []).map((line) => ({ kind: "para", band: b, tag: tagOf(b), text: String(line ?? ""), runIn: null, cut: false, src: "book" }));
      if (!add.length) continue;
      // In band order (found live: Vefir's book Folk came after the page's Few): before the first line of a later band, and the
      // heading over it.
      const later = L.BANDS.slice(L.BANDS.indexOf(b) + 1);
      let at = blocks.findIndex((x) => x.kind === "para" && later.includes(x.band));
      if (at < 0) at = blocks.length;
      else while (at > 0 && blocks[at - 1].kind === "heading") at -= 1;
      blocks.splice(at, 0, ...add);
    }
    let prev = null;
    for (const b of blocks) { if (b.kind !== "para") continue; b.start = b.band !== prev; prev = b.band; }
    // A band read only from the book can be made the GM's own (Make it mine); a ruling's never (it decides alone).
    for (const b of blocks) if (b.kind === "para" && b.start && b.band !== "drop") b.mine = source !== "ruling" && blocks.filter((x) => x.kind === "para" && x.band === b.band).every((x) => x.src === "book");
    const fills = source === "page" || source === "bestiary";
    const tiers = L.BANDS.map((b) => {
      const count = blocks.filter((x) => x.kind === "para" && x.band === b && (x.src !== "book" || source === "book")).length;
      return { band: b, dc: dcs?.[b] ?? null, tag: tagOf(b), count, fromBook: fills && !count ? (book?.[b] ?? []).length : 0 };
    });
    const warnings = [];
    if (fills) {
      for (const x of tiers) {
        if (x.count) continue;
        // A band the book fills is shown in place now (0.123.0), so only a band nobody fills is warned of.
        if (!x.fromBook) warnings.push(t(`LOREKEEPER.Reads.Empty.${x.band}`, { dc: x.dc ?? "" }));
      }
      if (unknown.length) warnings.push(t("LOREKEEPER.Reads.Unknown", { headings: unknown.join(", ") }));
    } else if (source === "ruling") {
      for (const x of tiers) if (!x.count) warnings.push(t("LOREKEEPER.Reads.RulingEmpty", { tier: tier(x.band), dc: x.dc ?? "" }));
    }
    const note = source === "ruling" ? t("LOREKEEPER.Reads.Ruling") : source === "book" ? t("LOREKEEPER.Reads.Book", { voice: bookName }) : source === "none" ? t("LOREKEEPER.Reads.None")
      : profile ? t("LOREKEEPER.Reads.Profile") : "";
    const from = pageName ? t(journalName ? "LOREKEEPER.Reads.FromIn" : "LOREKEEPER.Reads.From", { page: pageName, journal: journalName }) : "";
    return { source, from, note, uuid, blocks, tiers, unknown, warnings, bookName };
  };

  /** The view: the three tiers with their DCs, a colour bar a paragraph, the DC where a run of one tier begins, the warnings. */
  L.readsHtml = (model, { t = (k) => k } = {}) => {
    const e = L.escape;
    if (!model) return "";
    const head = [model.from ? `<span>${e(model.from)}</span>` : "", model.uuid ? `<button type="button" class="lk-link-button" data-action="readsPage" data-uuid="${e(model.uuid)}"><i class="fa-solid fa-book-open"></i> ${e(t("LOREKEEPER.Reads.Open"))}</button>` : ""].filter(Boolean).join(" ");
    const legend = model.tiers.map((x) => `<span class="lk-reads-key lk-band-${x.band}" title="${e(t("LOREKEEPER.Reads.KeyHint", { n: x.count }))}">${e(x.tag)} <small>${x.count || (x.fromBook ? "+" : "0")}</small></span>`).join("");
    const body = model.blocks.map((b) => {
      if (b.kind === "heading") return `<div class="lk-reads-h${b.known ? "" : " unknown"}">${e(b.text)}${b.known ? "" : ` <small>${e(t("LOREKEEPER.Reads.UnknownMark"))}</small>`}</div>`;
      const mine = b.mine ? ` <button type="button" class="lk-reads-mine" data-action="readsMine" data-band="${e(b.band)}" title="${e(t("LOREKEEPER.Reads.MineHint"))}"><i class="fa-solid fa-pen-nib"></i> ${e(t("LOREKEEPER.Reads.Mine"))}</button>` : "";
      const tag = b.start || b.band === "drop" ? `<span class="lk-reads-tag">${e(b.tag)}${mine}</span>` : "";
      const lead = b.runIn ? `<b>${e(b.runIn)}.</b> ` : "";
      const cut = b.cut ? ` <small class="lk-reads-cut">${e(t("LOREKEEPER.Reads.Cut"))}</small>` : "";
      // Whose line it is (36A): your page, the page it is read from, or the book.
      const SRC = { own: "LOREKEEPER.Reads.SrcOwn", page: "LOREKEEPER.Reads.SrcPage", book: "LOREKEEPER.Reads.SrcBook" };
      const src = b.band !== "drop" && SRC[b.src] ? ` <span class="lk-reads-src ${e(b.src)}" title="${e(b.src === "book" ? t("LOREKEEPER.Reads.SrcBookHint", { voice: model.bookName ?? "" }) : model.from ?? "")}">${e(t(SRC[b.src]))}</span>` : "";
      return `<div class="lk-reads-p lk-band-${b.band}${b.src === "book" ? " from-book" : ""}">${tag}${lead}${e(b.text)}${cut}${src}</div>`;
    }).join("");
    const note = model.note ? `<p class="lk-reads-note">${e(model.note)}</p>` : "";
    const warn = model.warnings.length ? `<ul class="lk-reads-warn">${model.warnings.map((w) => `<li><i class="fa-solid fa-triangle-exclamation"></i> ${e(w)}</li>`).join("")}</ul>` : "";
    return `<div class="lk-reads">${head ? `<p class="lk-reads-from">${head}</p>` : ""}<div class="lk-reads-legend">${legend}</div>${note}<div class="lk-reads-body">${body}</div>${warn}</div>`;
  };

  /** The writing window's read of its prose as it is typed: Show how it reads' own view (0.60.0). */
  L.loreWriterPreview = (prose, { dcs = L.DEFAULT_DCS, extraSecret = [], t = (k) => k } = {}) =>
    L.readsHtml(L.readsModel({ source: "page", marks: L.harvestMarks(L.loreProseToHtml(prose), { extraSecret }), dcs, own: true, t }), { t });
  /** The writing window for a face's page (0.60.0, the A): one box of prose, its read below, Save and Edit in Foundry. */
  L.loreWriterHtml = ({ name = "", prose = "", rich = false, readFrom = null, dcs = L.DEFAULT_DCS, extraSecret = [], t = (k) => k } = {}) => {
    const e = L.escape;
    const over = readFrom ? `<p class="lk-lw-over"><i class="fa-solid fa-circle-info"></i> ${e(t("LOREKEEPER.WriteLore.Over", { page: readFrom }))}</p>` : "";
    const warn = rich ? `<p class="lk-lw-rich"><i class="fa-solid fa-triangle-exclamation"></i> ${e(t("LOREKEEPER.WriteLore.Rich"))}</p>` : "";
    return `<div class="lk-lw"><p class="lk-lw-lead">${e(t("LOREKEEPER.WriteLore.Lead", { name }))}</p>${over}${warn}`
      + `<textarea data-lk-lw="prose" rows="12" spellcheck="true" placeholder="${e(t("LOREKEEPER.WriteLore.Example"))}">${e(prose)}</textarea>`
      + `<div class="lk-lw-preview" data-lk-lw-preview>${L.loreWriterPreview(prose, { dcs, extraSecret, t })}</div>`
      + `<footer class="lk-lw-foot"><button type="button" data-lk-lw="foundry"><i class="fa-solid fa-pen-to-square"></i> ${e(t("LOREKEEPER.WriteLore.Edit"))}</button>`
      + `<button type="button" data-lk-lw="save"><i class="fa-solid fa-floppy-disk"></i> ${e(t("LOREKEEPER.WriteLore.Save"))}</button></footer></div>`;
  };

  // ---- Reads that answer the moment (0.111.0) ----
  /** How sure a clue sounds, by how far the roll beat its band's DC: 0 to 2 unsure, 8 or more certain. */
  L.FRAME_LOW = 2;
  L.FRAME_HIGH = 8;
  L.frameLevel = (margin) => (margin <= L.FRAME_LOW ? "low" : margin >= L.FRAME_HIGH ? "high" : "mid");
  /** The skills that have frames of their own; any other reads with the "any" frames. */
  L.FRAME_SKILLS = Object.freeze(["his", "arc", "nat", "rel", "ins", "people"]);
  const pipes = (line) => String(line ?? "").split("|").map((x) => x.trim()).filter(Boolean);
  /** A skill's frames at a level, from the language file: "a|b|c". */
  L.framesFor = (skill, level, { t = (k) => k, teller = null } = {}) => {
    // A key the language file does not have comes back as itself: no frames, not the key as one.
    const read = (k) => pipes(t(k)).filter((x) => !x.startsWith("LOREKEEPER."));
    // Where the campaign's villain tells it (0.186.0), the frames are his, whatever the skill.
    const his = teller ? read(`LOREKEEPER.Frames.${teller}.${level}`) : [];
    if (his.length) return his;
    const own = L.FRAME_SKILLS.includes(skill) ? read(`LOREKEEPER.Frames.${skill}.${level}`) : [];
    return own.length ? own : read(`LOREKEEPER.Frames.any.${level}`);
  };
  /** Words that start a sentence and are no name, lowered after a frame that runs on ("If the tales are right, the ..."). */
  const COMMON_START = new Set(["a", "an", "the", "it", "its", "it's", "he", "she", "they", "his", "her", "their", "this", "that", "these", "those", "there", "one", "some", "no", "every", "each", "only", "in", "on", "at", "to", "from", "when", "if", "most", "many", "few", "all", "none", "nobody", "something", "someone", "once", "never", "even", "both", "as", "with", "without", "after", "before", "since", "though", "what", "who", "where", "how", "you", "your", "we", "our", "any", "more", "less", "much"]);
  /** A frame and a line as one sentence: after a colon the line keeps its capital; after anything else a common word is lowered. */
  L.joinFrame = (frame, line) => {
    const text = String(line ?? "");
    if (/:$/.test(frame)) return `${frame} ${text}`;
    const first = text.match(/^[A-Za-z']+/)?.[0] ?? "";
    return `${frame} ${COMMON_START.has(first.toLowerCase()) ? first.toLowerCase() + text.slice(first.length) : text}`;
  };
  const seedOf = (s) => { let n = 0; for (const ch of String(s)) n = (n * 31 + ch.codePointAt(0)) % 100003; return n; };
  /**
   * Clues as the reader says them (25A with 27B): each band's lines opened by a frame in the skill's words, unsure when the roll
   * barely made that band, plain in the middle, certain when it beat it by far. Seeded by the face, so a card never uses one
   * frame twice and a re-send reads the same. Only what is shown: the record and The Lore keep the plain lines.
   */
  L.sayClues = (texts = {}, { total = 0, dcs = L.DEFAULT_DCS, skill = "any", seed = "", t = (k) => k, first = null, frames = null, teller = L.tellerNow?.() ?? null } = {}) => {
    const out = {};
    let used = 0;
    for (const band of L.BANDS) {
      const lines = texts?.[band];
      if (!Array.isArray(lines) || !lines.length) continue;
      const level = L.frameLevel(Number(total) - Number(dcs?.[band] ?? L.DEFAULT_DCS[band]));
      // 1.82.0: a Size Up voice telling a person's tells opens them its own way (its `_people.frames`).
      const pool = frames?.[level]?.length ? frames[level] : L.framesFor(skill, level, { t, teller });
      out[band] = lines.map((line) => {
        // The card's first line may be told by somewhere real (0.112.0, 30B): "In Vallaki they say:".
        const own = used === 0 && typeof first === "function" ? first(level) : null;
        if (own) { used += 1; return L.joinFrame(own, line); }
        if (!pool.length) return line;
        const frame = pool[(seedOf(`${seed}|${band}`) + used++) % pool.length];
        return L.joinFrame(frame, line);
      });
    }
    return out;
  };

  /** Opening lines in the campaign's own voice (24A): norse (the first set), gothic or plain. */
  L.OPENER_SETS = Object.freeze(["norse", "gothic", "plain"]);
  /** The set in use: the GM's pick, else the campaign pack's tone, else plain. */
  L.openerSetFor = (setting = "auto", pack = null) => (L.OPENER_SETS.includes(setting) ? setting : L.OPENER_SETS.includes(pack?.tone) ? pack.tone : "plain");

  /**
   * The faces the party is chasing beside this one (26A): the other end of every string to it not yet judged, with the
   * words a clue would name them by (their name, the real one behind a mask, and a first name of four letters or more).
   */
  L.chasedFaces = (record, key) => {
    const out = [];
    for (const s of record?.suspicions ?? []) {
      if (s.verdict || (s.a !== key && s.b !== key)) continue;
      const other = s.a === key ? s.b : s.a;
      const e = record?.subjects?.[other];
      if (!e || out.some((x) => x.key === other)) continue;
      const names = [e.name, e.mask?.realName].filter(Boolean);
      const words = [...new Set(names.flatMap((n) => [n, String(n).replace(/^the\s+/i, "").split(/\s+/)[0]]).map((w) => L.normName(w)).filter((w) => w.length >= 4))];
      out.push({ key: other, name: e.name, words, label: s.label ?? "" });
    }
    return out;
  };
  /** Whether a clue names one of the chased faces, as a whole word. */
  L.touchesChase = (sentence, chased = []) => {
    const s = ` ${L.normName(sentence).replace(/[^a-z0-9'À-ɏ]+/g, " ")} `;
    return chased.filter((c) => c.words.some((w) => s.includes(` ${w.replace(/[^a-z0-9'À-ɏ]+/g, " ").trim()} `)));
  };

  /** A face's mood for the scene, set by the GM on its token (28A). */
  L.MOODS = Object.freeze(["calm", "afraid", "angry", "lying", "hiding", "grieving"]);
  /** The mood line an Insight read hands: a hint at the first band, said plainly from the second. */
  L.moodLine = (mood, band, { name = "", t = (k) => k } = {}) => {
    if (!L.MOODS.includes(mood) || !band) return "";
    return t(`LOREKEEPER.Mood.Read.${mood}.${band === "common" ? "hint" : "plain"}`, { name });
  };

  /** What the GM may say of what a person just told the reader (28B), and the tell each gives. */
  L.TRUTHS = Object.freeze(["true", "half", "lie", "hiding"]);
  /**
   * The giveaway in a face's Heart (0.118.0): "her eyes go to Pip" from "Maren is fiercely protective...; her eyes go to Pip
   * whenever a stranger steps aboard". The clause after the semicolon (or a closing ", her ..."), without its "whenever ...";
   * empty when the Heart has no such clause.
   */
  L.heartCue = (heart, name = "") => {
    const h = String(heart ?? "").trim();
    // Which pronoun the Heart itself uses, for a giveaway that opens on the name (0.160.0: "Kala smiles very hard ...").
    const count = (re) => (h.match(re) ?? []).length;
    const she = count(/\b(?:she|her|herself)\b/gi), he = count(/\b(?:he|him|his|himself)\b/gi), it = count(/\b(?:it|its|itself)\b/g);
    const P = she > he && she >= it ? ["she", "her"] : he > she && he >= it ? ["he", "his"] : it > 0 && it > she && it > he ? ["it", "its"] : ["they", "their"];
    const short = String(name ?? "").split(/\s+/).filter((w) => /^[A-Z]/.test(w) && !/^(?:The|Lady|Lord|Sir|Father|Mother|Brother|Sister|Jarl|Captain|King|Queen|Baron|Baroness|Count|Countess|Master|Mistress|Doctor|Dame|Old|Mad)$/.test(w));
    const SUBJ = /^((?:[A-Z][\w\u00c0-\u024f-]*)(?:\s+(?:and|of|the|von|van|de|der)\s+[A-Z][\w\u00c0-\u024f-]*|\s+[A-Z][\w\u00c0-\u024f-]*)*)(['\u2019]s)?,?\s+(.+)$/;
    const PRON = /^(?:her|his|their|its|she|he|they|the)\b/i;
    const SOFT = /^(?:is|are|was|feels?|loves?|hates?|fears?|dreads?|longs?|carries|carry|lives?|holds?|wears?|has|have|cares?|wants?|aches?|misses|miss|nurses?|hides?|keeps?|enjoys?|takes?|grieves?|copes?|blames?|believes?|would|once)\b/i;
    const isName = (w) => short.includes(w);
    const shape = (raw) => {
      let c = String(raw ?? "").trim().replace(/[.!?]+$/, "");
      c = c.replace(/^(?:now and then|sometimes|often|in a fight|between [^,]+|at times)\s*,?\s*/i, "");
      if (/^(?:whenever|when|each time|every time|any time|as soon as|if|the moment|while|at|as|in|on|under|with)\b/i.test(c)) {
        // "whenever X, her mouth tightens", or with no comma "when Torkel is named she lifts her horn".
        const ci = c.indexOf(","), after = ci >= 0 ? c.slice(ci + 1).trim() : "";
        // The first "she ..." or "her eyes ..." in it, never "her family" or "his brother".
        const pm = [...c.matchAll(/\s((?:she|he|they)\s.*|(?:her|his|their|its)\s+(?:\w+\s+)?(\w+).*)$/gi)].find((x) => !x[2] || BODY.test(x[2]));
        c = after && (PRON.test(after) || isName(after.split(/[\s',\u2019]/)[0])) ? after : pm ? pm[1] : after;
      }
      // "Speak kindly to him and he flinches", "Ask what drew them and their eyes brighten".
      const first = c.split(/[\s',\u2019]/)[0];
      if (!PRON.test(c) && !isName(first) && !/^[A-Z][\w-]*\s+(?:and|of)\s+[A-Z]/.test(c)) c = c.match(/\band\s+((?:she|he|they|it|her|his|their|its)\b.*)$/i)?.[1] ?? c;
      // The name as its pronoun: "Ikasa's ears flatten", "Kala smiles", "Hannel and Algra straighten", "Meek, whenever ..., plucks".
      const m = c.match(SUBJ);
      if (m && (short.some((w) => m[1].split(/\s+/).includes(w)) || (!short.length && !PRON.test(c)))) {
        const pair = /\sand\s/.test(m[1]), pr = pair ? ["they", "their"] : P;
        let rest = m[3];
        if (/^,/.test(c.slice(m[1].length + (m[2]?.length ?? 0)))) rest = rest.replace(/^[^,]+,\s*/, "");
        if (m[2]) c = `${pr[1]} ${rest}`;
        else if (SOFT.test(rest)) return "";
        else c = `${pr[0]} ${rest}`;
      }
      if (/^(?:she|he|they|it)\s/i.test(c) && SOFT.test(c.replace(/^\S+\s+/, ""))) return "";
      c = c.replace(/\s*,?\s*\b(?:whenever|when|each time|every time|any time|as soon as|if|the moment|while|until|before|after|though|as though|at (?:any|every|each|the) mention|as (?:each|every|if|the|a))\b.*$/i, "").replace(/,\s*as\b.*$/i, "").replace(/,+$/, "").trim();
      const words = c.split(/\s+/).filter(Boolean).length;
      // A giveaway does something: "her eyes fill", never "its real smile" or "her and she looks away".
      return PRON.test(c) && words >= 3 && words <= 16 && !/^\S+\s+(?:and|the|a|an|away|then|only)\b/i.test(c) && /\b\w+(?:s|ed|en)\b/.test(c.replace(/^\S+\s+/, "")) ? c : "";
    };
    // The old shape first (after the semicolon), then each sentence: the first that reads as a giveaway with a body in it.
    // A "whenever" or "when" partway through ("..., and whenever X her shoulders sag") is a giveaway of its own.
    const parts = [...(h.includes(";") ? [h.slice(h.indexOf(";") + 1)] : []), ...sentences(h).flatMap((x) => x.split(/;\s*/)).flatMap((x) => [x, ...x.split(/,?\s+and\s+(?=(?:whenever|when|at any mention)\b)/i).slice(1)])];
    const found = parts.map(shape).filter(Boolean);
    return found.find((c) => BODY.test(c)) ?? "";
  };
  /** The tell the reader sees, one of the truth's lines picked by the face; and from the second band, what it means. */
  /**
   * Whether a stat block can be read as a person's (0.161.0, found live: "Fenrir the Great Wolf wears a ribbon"): no beast, monster,
   * god or thing; a vampire or a hag still can.
   */
  // The type's first word: worlds store "Beast (Yoten)" and "Humanoid (Human)" as well as "beast".
  const NOT_PEOPLE = /^\s*(?:beasts?|monstrosity|monstrosities|dragons?|oozes?|plants?|elementals?|constructs?|celestials?|fiends?|swarm)\b/i;
  L.sheetPerson = (actor) => !!actor && !NOT_PEOPLE.test(String(actor.system?.details?.type?.value ?? ""));
  /**
   * The otherworldly kinds (0.187.0): a fiend, a celestial and a dragon are no folk, so the people lines do
   * not fit them, but one with a name who talks is someone. Each has lines of its own, and is read from those alone.
   */
  L.OTHER_KINDS = Object.freeze(["fiend", "celestial", "dragon"]);
  L.otherKind = (actor) => { const type = String(actor?.system?.details?.type?.value ?? "").trim().toLowerCase(); return L.OTHER_KINDS.find((k) => type === k || type.startsWith(`${k}s`) || type.startsWith(`${k} `)) ?? null; };
  /** Whoever a read in the moment can be made for: folk, and the otherworldly kinds. */
  L.readablePerson = (actor) => L.sheetPerson(actor) || !!L.otherKind(actor);
  /**
   * How a person's stat block answers (0.161.0, the A): the tell for a truth said by what they are, their manner (a smooth
   * talker, a sour one, a menacing one) twice over, their trade next, their build and gear once. None, and the stock lines stay.
   */
  const TRUTH_MANNER = new Set(["charming", "sour", "menacing", "deceiver", "clever", "dull", "watchful"]);
  L.statTruthTells = (truth, traits = [], { name = "", tone = "plain", t = (k) => k } = {}) => {
    const said = (trait) => pipes(t(`LOREKEEPER.Truth.Stat.${trait}.${truth}`, { name })).filter((x) => !x.startsWith("LOREKEEPER.")).map((x) => toneWords(x, tone, t));
    const manner = traits.filter((x) => TRUTH_MANNER.has(x)).flatMap(said), role = traits.filter((x) => ROLES.has(x)).flatMap(said);
    const rest = traits.filter((x) => !TRUTH_MANNER.has(x) && !ROLES.has(x)).flatMap(said);
    return [...manner, ...manner, ...role, ...role, ...rest];
  };
  L.truthLines = (truth, band, { name = "", seed = "", heart = "", traits = [], tone = "plain", t = (k) => k } = {}) => {
    if (!L.TRUTHS.includes(truth)) return [];
    if (!band) return [t("LOREKEEPER.Truth.Unsure", { name })];
    // Their own giveaway, from their Heart (0.118.0): a lie from Maren sounds like Maren. The plain truth keeps the stock lines.
    const cue = truth === "true" ? "" : L.heartCue(heart, name);
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    const low = (s) => (/^(?:Her|His|Their|Its|She|He|They|The)\b/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
    const stat = cue ? [] : L.statTruthTells(truth, traits, { name, tone, t });
    const tells = cue ? [t(`LOREKEEPER.Truth.Own.${truth}`, { name, cue: low(cue), Cue: cap(cue) })] : stat.length ? stat : pipes(t(`LOREKEEPER.Truth.Tell.${truth}`, { name }));
    const tell = tells.length ? tells[seedOf(`${seed}|${truth}`) % tells.length] : "";
    return [tell, band === "common" ? "" : t(`LOREKEEPER.Truth.Means.${truth}`, { name })].filter(Boolean);
  };

  /**
   * How a creature stands right now (29A), for a read that has nothing new to tell: how hurt, its conditions, the mood its
   * token wears. Empty when there is nothing to say.
   */
  L.liveState = (actor, { mood = null, conditions = {}, t = (k) => k } = {}) => {
    const hp = actor?.system?.attributes?.hp ?? {};
    const max = Number(hp.max) || 0, value = Number(hp.value);
    const parts = [];
    if (max > 0 && Number.isFinite(value)) {
      const f = value / max;
      parts.push(t(`LOREKEEPER.Live.Hurt.${f >= 1 ? "whole" : f > 0.75 ? "scratched" : f > 0.5 ? "hurt" : f > 0.25 ? "bloodied" : f > 0 ? "failing" : "down"}`));
    }
    for (const c of actor?.statuses ?? []) if (conditions[c]) parts.push(String(conditions[c]).toLowerCase());
    if (L.MOODS.includes(mood)) parts.push(t(`LOREKEEPER.Mood.Word.${mood}`));
    return parts.length ? t("LOREKEEPER.Live.Line", { state: parts.join(", ") }) : "";
  };

  // ---- Named people speak in a voice of their own (0.112.0) ----
  /** A read of a named person out of a fight is told as talk about a person, not as a bestiary: hearsay, reputation. */
  L.isPeopleRead = (subject, { inFight = false, body = false } = {}) => !inFight && !body && (subject?.kind ?? "People") === "People";
  /** A place as players may hear it: no chapter, act or arc before it, no map code. */
  L.plainPlace = (place) => String(place ?? "").replace(/^\s*(?:chapter|act|arc|part|book)\s+[\w.]+\s*[:.\-]\s*/i, "").trim();
  /**
   * Who tells of a face (30B): a faction of theirs this reader knows, for what only some would know (the Hunters and Few);
   * else the place the party knows them by (the GM's place, else where they were first met, never Foundry's starting scene).
   * Null when neither is known; a masked face's own faction is never named.
   */
  L.peopleVoice = (record, key, { viewerId = null, band = "common", placeOf = (e) => String(e?.place ?? "").trim() } = {}) => {
    const e = record?.subjects?.[key];
    if (!e) return null;
    const masked = !!e.mask?.masked && !e.mask?.revealed;
    const byId = new Map((record.factions ?? []).map((f) => [f.id, f]));
    const faction = masked ? null : (e.factions ?? []).map((id) => byId.get(id)).find((f) => f && L.factionSeenOn?.(record, f, key, viewerId));
    const place = L.plainPlace(placeOf(e));
    if (faction && band !== "common") return { kind: "faction", name: faction.name };
    if (place) return { kind: "place", name: place };
    return faction ? { kind: "faction", name: faction.name } : null;
  };
  /** The voice's lead for a level of certainty: "In Vallaki they say:", "Everyone in Vallaki knows:". */
  L.peopleVoiceLead = (voice, level, { t = (k) => k, seed = "" } = {}) => {
    if (!voice) return null;
    const lines = pipes(t(`LOREKEEPER.Voice.${voice.kind}.${level}`, { place: voice.name, faction: voice.name })).filter((x) => !x.startsWith("LOREKEEPER."));
    return lines.length ? lines[seedOf(`${seed}|${voice.name}|${level}`) % lines.length] : null;
  };

  /** What a person wants from the party this scene, set by the GM on the token beside the mood (31A). */
  L.INTENTS = Object.freeze(["help", "info", "coin", "mislead", "rid", "stall", "recruit"]);
  /** An Insight read's line for it: a hint at the first band, said plainly from the second. */
  L.intentLine = (intent, band, { name = "", t = (k) => k } = {}) => {
    if (!L.INTENTS.includes(intent) || !band) return "";
    return t(`LOREKEEPER.Intent.Read.${intent}.${band === "common" ? "hint" : "plain"}`, { name });
  };
  /** How the face stands toward the party, as a read hears it (31B): from the first band. */
  L.towardLine = (entry, band, { name = "", t = (k) => k } = {}) => (!entry || !band ? "" : t(`LOREKEEPER.Intent.Toward.${L.standingWord(entry.standing)}`, { name }));

  // ---- Aspects for faces with no profile (0.115.0, the idea with picks 32A, 32B and 32C) ----
  /** Five small details, each from a table in the campaign's tone: how they look, what they smell of, a habit, a small love and a worry. */
  L.ASPECT_KINDS = Object.freeze(["look", "smell", "habit", "loves", "worries"]);
  /**
   * Two people on one map who would read alike (1.2.0, the owner's picks B1 and B3): two or more of the same details, or the
   * same first line. `people` is [{ id, name, aspects, first }]; `left` the pairs the GM said to leave ("a|b", either order).
   * Pure.
   */
  L.ALIKE_SAME = 2;
  L.alikePairs = (people = [], { left = [] } = {}) => {
    const norm = (x) => String(x ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const gone = new Set((left ?? []).flatMap((p) => { const [a, b] = String(p).split("|"); return [`${a}|${b}`, `${b}|${a}`]; }));
    const out = [];
    for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) {
      const a = people[i], b = people[j];
      if (!a?.id || !b?.id || a.id === b.id || gone.has(`${a.id}|${b.id}`)) continue;
      const same = L.ASPECT_KINDS.filter((k) => norm(a.aspects?.[k]) && norm(a.aspects?.[k]) === norm(b.aspects?.[k]));
      const firstSame = !!norm(a.first) && norm(a.first.replaceAll(a.name ?? "", "")) === norm(String(b.first ?? "").replaceAll(b.name ?? "", ""));
      if (same.length >= L.ALIKE_SAME || firstSame) out.push({ a: a.id, b: b.id, aName: a.name, bName: b.name, same, firstSame });
    }
    return out;
  };
  /** The tables for a tone: the GM's own lines where written (a kind of theirs replaces the module's whole), else the module's. */
  L.aspectTables = (tone = "plain", own = {}, { t = (k) => k } = {}) => Object.fromEntries(L.ASPECT_KINDS.map((k) => {
    const mine = (own?.[tone]?.[k] ?? []).map((x) => String(x ?? "").trim()).filter(Boolean);
    const base = pipes(t(`LOREKEEPER.Aspects.${tone}.${k}`)).filter((x) => !x.startsWith("LOREKEEPER."));
    return [k, mine.length ? mine : base.length ? base : pipes(t(`LOREKEEPER.Aspects.plain.${k}`)).filter((x) => !x.startsWith("LOREKEEPER."))];
  }));
  /**
   * A face's aspects (32B): each kind picked from its table by the face's seed and how often that kind was rolled again; a kind
   * the GM kept or typed holds. The same face always gets the same aspects until rolled again.
   */
  /**
   * What has been said this session (0.174.0): two different people never get the same line in one evening.
   * A line belongs to whoever was given it first; the next person whose seed lands on it takes the next free one. The same
   * person keeps their own line on every read, so nothing a player was told changes. `memory`: { owner: Map, mine: Map }.
   */
  L.newReadMemory = () => ({ owner: new Map(), mine: new Map() });
  /** The memory as plain data, and back (1.1.0): kept on the GM's screen for the session, so a reload forgets nothing. */
  L.readMemoryToData = (m) => ({ owner: [...(m?.owner ?? new Map())], mine: [...(m?.mine ?? new Map())].map(([who, slots]) => [who, [...slots]]) });
  L.readMemoryFromData = (d) => {
    const m = L.newReadMemory();
    const pairs = (x) => (Array.isArray(x) ? x.filter((p) => Array.isArray(p) && p.length === 2) : []);
    try { for (const [k, v] of pairs(d?.owner)) m.owner.set(String(k), String(v)); for (const [who, slots] of pairs(d?.mine)) m.mine.set(String(who), new Map(pairs(slots).map(([s, v]) => [String(s), String(v)]))); } catch { return L.newReadMemory(); }
    return m;
  };
  const PRONOUN_WORD = /^(?:he|she|they|him|her|them|his|hers|their|theirs|himself|herself|themselves|is|are|has|have|does|do|the|a|an)$/;
  /** A line as the memory knows it: no name, no pronoun, no verb ending, so "She keeps" and "They keep" are one line. */
  L.lineKey = (text = "", name = "") => {
    let x = String(text ?? "").toLowerCase();
    for (const n of [String(name ?? "").toLowerCase(), ...String(name ?? "").toLowerCase().split(/\s+/)].filter((w) => w.length > 2)) x = x.split(n).join(" ");
    return x.replace(/[^a-z\u00c0-\u024f\s'-]/g, " ").split(/\s+/).filter((w) => w && !PRONOUN_WORD.test(w)).map((w) => (w.length > 3 ? w.replace(/(?:es|s)$/, "") : w)).join(" ");
  };
  /**
   * One line of a pool for one person: theirs from earlier this session if they have one; else the seed's pick, moved on past
   * lines other people hold (when `claim`; a look that only peeks takes the seed's pick). Every line held: the seed's pick.
   */
  L.readFresh = (memory, who, slot, list = [], idx = 0, { name = "", claim = true } = {}) => {
    if (!list.length) return "";
    const at = ((idx % list.length) + list.length) % list.length;
    if (!memory || !who) return list[at];
    const mine = memory.mine.get(who) ?? new Map();
    const had = mine.get(slot);
    if (had !== undefined) { const again = list.find((x) => L.lineKey(x, name) === had); if (again !== undefined) return again; }
    if (!claim) return list[at];
    let pick = list[at];
    for (let i = 0; i < list.length; i += 1) {
      const x = list[(at + i) % list.length], holder = memory.owner.get(L.lineKey(x, name));
      if (holder === undefined || holder === who) { pick = x; break; }
    }
    const key = L.lineKey(pick, name);
    if (!memory.owner.has(key)) memory.owner.set(key, who);
    mine.set(slot, key); memory.mine.set(who, mine);
    return pick;
  };
  L.rollAspects = (seed, tables, { rolls = {}, own = {}, fresh = null } = {}) => Object.fromEntries(L.ASPECT_KINDS.map((k) => {
    const typed = String(own?.[k] ?? "").trim();
    if (typed) return [k, typed];
    const list = tables?.[k] ?? [];
    const at = (seedOf(`${seed}|${k}`) + (Number(rolls?.[k]) || 0)) % (list.length || 1);
    // A roll again (0.174.0) is a new slot, so the memory never hands back the line the GM rolled away from.
    return [k, list.length ? (fresh ? fresh(`aspect.${k}.${Number(rolls?.[k]) || 0}`, list, at) : list[at]) : ""];
  }));
  /** Every kind not kept rolled once more (Roll again); the kept stay. */
  L.rerollAspects = (state = {}, { kinds = L.ASPECT_KINDS } = {}) => {
    const rolls = { ...(state.rolls ?? {}) };
    for (const k of kinds) if (!(state.kept ?? []).includes(k) && !String(state.own?.[k] ?? "").trim()) rolls[k] = (Number(rolls[k]) || 0) + 1;
    return { ...state, rolls };
  };
  /**
   * Aspects from the stat block (0.153.0). What an
   * actor's name, gear, spells, scores and skills say about them, as trait names; each trait has its own lines in LOREKEEPER.Aspects.Stat.
   */
  // 0.172.0, fourteen more callings : a captain, a knight, a gladiator, a berserker, a pirate, a mercenary (a
  // veteran is one), a thug or tough, a warrior apart from the watch, an acolyte apart from a priest, a druid, a thief and an
  // assassin apart from a spy, a servant and a gravedigger. A name may hold two ("Pirate Captain"): both are traits, the first
  // in COMPOSE_ROLES speaks.
  const ROLE_TRAITS = [
    ["captain", /\b(?:captains?|sergeants?|commanders?|lieutenants?|marshals?|warlords?|bosses|boss|crime lords?|ringleaders?|quartermasters?)\b/i],
    ["knight", /\b(?:knights?|paladins?|squires?|cavaliers?|templars?)\b/i],
    ["gladiator", /\b(?:gladiators?|pit fighters?|champions?|duell?ists?|prizefighters?|wrestlers?)\b/i],
    ["berserker", /\b(?:berserk(?:er)?s?|ulfh[eé][dð]nar)\b/i],
    ["pirate", /\b(?:pirates?|corsairs?|buccaneers?|privateers?)\b/i],
    ["mercenary", /\b(?:mercenar(?:y|ies)|sellswords?|hirelings?|free ?blades?|veterans?|hired swords?)\b/i],
    ["enforcer", /\b(?:thugs?|toughs?|bruisers?|enforcers?|leg-?breakers?)\b/i],
    ["guard", /\b(?:guards?|watch(?:man|men)?|sentr(?:y|ies)|militia|gatekeepers?|jailers?|gaolers?|wardens?)\b/i],
    ["warrior", /\b(?:warriors?|soldiers?|huscarls?|housecarls?|spear(?:man|men)|infantry|shield-?maid(?:en)?s?)\b/i],
    ["rough", /\b(?:bandits?|brigands?|raiders?|reavers?|ruffians?|cutthroats?|outlaws?|highway(?:man|men))\b/i],
    ["cult", /\b(?:cultists?|fanatics?|zealots?)\b/i],
    ["acolyte", /\b(?:acolytes?|novices?|initiates?|deacons?|altar (?:boy|girl)s?)\b/i],
    ["druid", /\b(?:druids?|archdruids?|shamans?|wise (?:woman|women|man|men)|hedge-?witch(?:es)?)\b/i],
    ["priest", /\b(?:priest(?:ess)?|clerics?|godi|gothi|v[oö]lva|seer|monk|abbot|nun|father|mother superior)\b/i],
    ["noble", /\b(?:noble|jarl|lord|lady|burgomaster|thane|baron(?:ess)?|count(?:ess)?|king|queen|prince(?:ss)?|chieftain)\b/i],
    ["servant", /\b(?:servants?|maids?|butlers?|stewards?|valets?|chamberlains?|housekeepers?|footm[ae]n)\b/i],
    ["merchant", /\b(?:merchants?|traders?|peddlers?|shopkeep(?:er)?s?|vendors?)\b/i],
    ["innkeep", /\b(?:innkeep(?:er)?s?|barkeep(?:er)?s?|tavern\w*|brewers?|alewife|cooks?)\b/i],
    ["hunter", /\b(?:scouts?|hunters?|rangers?|trackers?|trappers?)\b/i],
    ["sailor", /\b(?:sailors?|shipwrights?|oars(?:man|men)|fisher(?:man|men|woman)?|helms(?:man|men)|boatwrights?)\b/i],
    ["bard", /\b(?:skalds?|bards?|minstrels?|singers?|performers?|maestros?)\b/i],
    ["arcane", /\b(?:mages?|archmages?|wizards?|apprentices?|warlocks?|sorcer(?:er|ess)s?|witch(?:es)?|alchemists?)\b/i],
    ["smith", /\b(?:smiths?|blacksmiths?|armou?rers?)\b/i],
    ["healer", /\b(?:healers?|herbalists?|midwi(?:fe|ves))\b/i],
    ["assassin", /\b(?:assassins?|killers?|poisoners?|hired blades?)\b/i],
    ["thief", /\b(?:thie(?:f|ves)|cutpurses?|pickpockets?|burglars?|footpads?)\b/i],
    ["sneak", /\b(?:spy|spies|smugglers?|informants?|spymasters?)\b/i],
    ["scholar", /\b(?:scholars?|sages?|scribes?|librarians?|archivists?|historians?|clerks?)\b/i],
    ["gravedigger", /\b(?:gravediggers?|undertakers?|sextons?|morticians?|grave-?robbers?)\b/i],
    ["common", /\b(?:commoners?|farmers?|thralls?|villagers?|peasants?|laborers?|labourers?|shepherds?|townsfolk)\b/i],
    // 0.174.0, folk named for their kind : with no job in the name, a goblin reads as a goblin. A job
    // still speaks first ("Hobgoblin Captain" is a captain), and the kind's looks and habits are worked in beside it.
    ["hobgoblin", /\bhobgoblins?\b/i],
    ["goblin", /\b(?<!hob)goblins?\b/i],
    ["bugbear", /\bbugbears?\b/i],
    ["orc", /\b(?:orcs?|half-orcs?|orogs?)\b/i],
    ["kobold", /\bkobolds?\b/i],
    ["gnoll", /\bgnolls?\b/i],
    ["lizardfolk", /\b(?:lizardfolk|lizard ?(?:man|men|king|queen))\b/i],
    ["drow", /\b(?:drow|dark el(?:f|ves))\b/i],
    ["duergar", /\b(?:duergar|grey dwar(?:f|ves)|gray dwar(?:f|ves))\b/i],
    ["deepgnome", /\b(?:deep gnomes?|svirfneblin)\b/i],
    ["merfolk", /\b(?:merfolk|mer(?:man|men|maid|maids)|tritons?)\b/i],
    ["sahuagin", /\bsahuagin\b/i],
    ["grimlock", /\bgrimlocks?\b/i],
    ["lycan", /\b(?:were(?:wol(?:f|ves)|rats?|boars?|bears?|tigers?|ravens?)|lycanthropes?)\b/i],
    ["familiar", /\b(?:vampire (?:familiars?|thralls?|servants?)|renfields?)\b/i]
  ];
  /** The kinds among the callings (0.174.0): read last, after any job. */
  L.KIND_ROLES = Object.freeze(["hobgoblin", "goblin", "bugbear", "orc", "kobold", "gnoll", "lizardfolk", "drow", "duergar", "deepgnome", "merfolk", "sahuagin", "grimlock", "lycan", "familiar"]);
  const ROLES = new Set([...ROLE_TRAITS.map(([trait]) => trait), "fiend", "celestial", "dragon"]);
  const HIDDEN_ROLES = new Set(["cult", "sneak", "thief", "assassin", "lycan", "familiar"]);
  // What a trained skill and a feature say of someone (0.180.0).
  const SKILL_TRAITS = [["ath", "athletic"], ["acr", "nimble"], ["per", "smooth"], ["ins", "shrewd"], ["sur", "weathered"], ["ani", "beastfriend"],
    ["arc", "lettered"], ["his", "lettered"], ["rel", "lettered"], ["nat", "lettered"], ["prf", "showy"], ["inv", "prying"], ["slt", "lightfingered"]];
  const FEAT_TRAITS = [[/^multiattack\b/i, "drilled"], [/^parry\b/i, "parrier"], [/^pack tactics\b/i, "pack"], [/^keen (?:hearing|smell|sight|senses)/i, "keen"],
    [/^brave\b/i, "brave"], [/^sunlight sensitivity\b/i, "dayshy"], [/^(?:reckless|aggressive|rampage)\b/i, "reckless"]];
  /** What someone carries and casts (0.187.0), for the tools that check them. */
  L.GEAR_TRAITS = Object.freeze(["sword", "axe", "spear", "hammer", "greatweapon", "leather", "mail", "holy", "focus", "instrument", "flame", "storm", "frost", "mender", "beguiler", "deathtouched", "seer"]);
  /** Every trait the sheet alone gives (0.180.0), for the tools that check them. */
  L.SHEET_TRAITS = Object.freeze(["wise", "heedless", ...new Set(SKILL_TRAITS.map(([, x]) => x)), "travelled", "green", "renowned", ...FEAT_TRAITS.map(([, x]) => x)]);
  L.statTraits = (actor, { name = "" } = {}) => {
    if (!actor) return [];
    const sys = actor.system ?? {}, words = `${name} ${actor.name ?? ""}`, traits = new Set();
    // A fiend, a celestial or a dragon is read as that and nothing else (0.187.0): no guard's boots on a dragon.
    const other = L.otherKind(actor);
    if (other) return [other];
    for (const [trait, re] of ROLE_TRAITS) if (re.test(words)) traits.add(trait);
    const items = [...(actor.items?.contents ?? actor.items ?? [])];
    const gear = (test) => items.some((i) => i.type !== "spell" && i.type !== "feat" && test(i));
    const kind = (i) => String(i.system?.type?.value ?? i.system?.armor?.type ?? "");
    if (gear((i) => i.type === "equipment" && kind(i) === "heavy")) traits.add("heavy");
    if (gear((i) => i.type === "equipment" && kind(i) === "shield")) traits.add("shield");
    if (gear((i) => i.type === "weapon" && /\b(?:bow|longbow|shortbow|crossbow)\b/i.test(`${i.name} ${i.system?.type?.baseItem ?? ""}`))) traits.add("archer");
    if (gear((i) => i.type === "weapon" && /\b(?:dagger|knife|stiletto)\b/i.test(i.name ?? ""))) traits.add("blade");
    // 0.187.0, what they carry and cast : the weapon at hand, lighter armour, a holy symbol, a caster's
    // tools, an instrument; and what their spells do, by name for fire, storm, cold and healing, by school for the rest.
    const wname = (i) => `${i.name ?? ""} ${i.system?.type?.baseItem ?? ""}`;
    const weapon = (re) => gear((i) => i.type === "weapon" && re.test(wname(i)));
    const twoHands = (i) => { const p = i.system?.properties; return !!(p?.has?.("two") ?? (Array.isArray(p) ? p.includes("two") : p?.two)); };
    if (weapon(/sword|scimitar|rapier|sabre|cutlass/i)) traits.add("sword");
    if (weapon(/axe/i)) traits.add("axe");
    if (weapon(/spear|javelin|trident|\bpike\b|\blance\b/i)) traits.add("spear");
    if (weapon(/\b(?:mace|club|greatclub|maul|flail|morningstar|cudgel)\b|hammer/i)) traits.add("hammer");
    if (gear((i) => i.type === "weapon" && !/bow/i.test(wname(i)) && (twoHands(i) || /\b(?:great(?:sword|axe|club)|maul|halberd|glaive|pike)\b/i.test(wname(i))))) traits.add("greatweapon");
    if (gear((i) => i.type === "equipment" && kind(i) === "light")) traits.add("leather");
    if (gear((i) => i.type === "equipment" && kind(i) === "medium")) traits.add("mail");
    if (gear((i) => /holy symbol|\bamulet\b|reliquary|prayer beads/i.test(i.name ?? ""))) traits.add("holy");
    if (gear((i) => /spellbook|arcane focus|\bwand\b|\borb\b|component pouch|^staff\b|\bstaff of\b/i.test(i.name ?? ""))) traits.add("focus");
    if (gear((i) => (i.type === "tool" && String(i.system?.type?.value ?? "") === "music") || /\b(?:lute|flute|drum|lyre|pipes|fiddle|viol|bagpipes|shawm|dulcimer)\b/i.test(i.name ?? ""))) traits.add("instrument");
    // (Sacred Flame burns nothing: it is light, not fire.)
    const spells = items.filter((i) => i.type === "spell"), cast = (re) => spells.some((i) => !/^sacred flame$/i.test(String(i.name ?? "").trim()) && re.test(i.name ?? ""));
    const school = (s) => spells.filter((i) => String(i.system?.school ?? "") === s).length;
    if (cast(/\b(?:fire|flame|flames|flaming|burning|scorching|fireball|incendiary)\b/i)) traits.add("flame");
    if (cast(/lightning|thunder|shocking|\bstorm\b/i) && !cast(/^ice storm$/i)) traits.add("storm"); else if (cast(/lightning|thunder|shocking/i)) traits.add("storm");
    if (cast(/\b(?:frost|ice|cold|sleet|frostbite)\b/i)) traits.add("frost");
    // Someone trained in Medicine is a healer already (0.153.0): their spells say nothing more.
    if (cast(/\b(?:cure|healing|heal|restoration|revivify)\b/i) && !(Number(sys.skills?.med?.value ?? sys.skills?.med?.proficient) >= 1)) traits.add("mender");
    if (school("enc") + school("ill") >= 2) traits.add("beguiler");
    if (school("nec") >= 2) traits.add("deathtouched");
    if (school("div") >= 2) traits.add("seer");
    if (items.some((i) => i.type === "spell")) { const by = String(sys.attributes?.spellcasting ?? ""); traits.add(by === "int" ? "arcane" : by === "wis" ? "priest" : "caster"); }
    const score = (a) => Number(sys.abilities?.[a]?.value);
    if (score("str") >= 16) traits.add("strong"); if (score("str") <= 8) traits.add("slight");
    if (score("dex") >= 16) traits.add("quick"); if (score("con") >= 16) traits.add("stout");
    if (score("con") <= 8) traits.add("sickly"); if (score("int") >= 16) traits.add("clever");
    if (score("int") <= 8) traits.add("dull"); if (score("cha") >= 16) traits.add("charming");
    if (score("cha") <= 8) traits.add("sour");
    const skilled = (k) => Number(sys.skills?.[k]?.value ?? sys.skills?.[k]?.proficient) >= 1;
    if (skilled("ste")) traits.add("sneak"); if (skilled("prc")) traits.add("watchful");
    if (skilled("med")) traits.add("healer"); if (skilled("itm")) traits.add("menacing");
    if (skilled("dec")) traits.add("deceiver");
    if (Number(sys.details?.cr) >= 3) traits.add("veteran");
    // 0.180.0, more of the sheet : Wisdom, the rest of the skills, the tongues they speak, how dangerous
    // the stat block is at either end, and what its features say of how it fights and senses.
    if (score("wis") >= 16) traits.add("wise"); if (score("wis") <= 8) traits.add("heedless");
    for (const [k, trait] of SKILL_TRAITS) if (skilled(k)) traits.add(trait);
    const tongues = sys.traits?.languages?.value, spoken = tongues?.size ?? tongues?.length ?? 0;
    if (spoken >= 3) traits.add("travelled");
    const cr = sys.details?.cr;
    if (cr !== null && cr !== undefined && cr !== "" && Number(cr) === 0) traits.add("green");
    // A name folk know would give away someone passing for ordinary.
    if (Number(cr) >= 8 && ![...traits].some((x) => HIDDEN_ROLES.has(x))) traits.add("renowned");
    const feats = items.filter((i) => i.type === "feat").map((i) => String(i.name ?? ""));
    for (const [re, trait] of FEAT_TRAITS) if (feats.some((n) => re.test(n))) traits.add(trait);
    const align = String(sys.details?.alignment ?? "").toLowerCase();
    // "Any non-good alignment" is not kind (0.170.0), nor "any non-evil" evil; "any" alone is neither.
    if (/\bevil\b/.test(align) && !/non-?\s*evil/.test(align)) traits.add("evil"); else if (/\bgood\b/.test(align) && !/non-?\s*good/.test(align)) traits.add("kind");
    return [...traits];
  };
  /**
   * How alike two stat blocks read (0.172.0): everything their sheet gives a read that the tone's own tables do not (their calling's
   * giveaways, doings, sayings and night lines, every aspect line their traits bring, how they answer Is it true?), as a set of
   * lines; two sets' overlap is the share of those lines they have in common. A stat block with none reads only from the tables.
   */
  L.sheetPool = (actor, { name = "", t = (k) => k } = {}) => {
    const traits = L.statTraits(actor, { name: name || actor?.name || "" }), role = L.composeRole(traits, name || actor?.name || "");
    const lines = new Set();
    const add = (key) => { for (const x of pipes(t(key))) if (!x.startsWith("LOREKEEPER.")) lines.add(x); };
    if (role) for (const k of ["give", "doing", "said", "night"]) add(`LOREKEEPER.Compose.Role.${role}.${k}`);
    for (const tr of traits) { for (const k of L.ASPECT_KINDS) add(`LOREKEEPER.Aspects.Stat.${tr}.${k}`); for (const k of ["true", "half", "lie", "hiding"]) add(`LOREKEEPER.Truth.Stat.${tr}.${k}`); }
    return { role, traits, lines };
  };
  L.readSameness = (people = {}, { t = (k) => k, over = 0.6 } = {}) => {
    const rows = Object.entries(people).map(([label, actor]) => ({ label, ...L.sheetPool(actor, { t }) }));
    const pairs = [];
    for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
      const A = rows[i].lines, B = rows[j].lines;
      const both = [...A].filter((x) => B.has(x)).length, all = new Set([...A, ...B]).size;
      const share = all ? both / all : 1;
      if (share >= over && rows[i].label.replace(/ \(\d+\)$/, "") !== rows[j].label.replace(/ \(\d+\)$/, "")) pairs.push({ a: rows[i].label, b: rows[j].label, share: Math.round(share * 100) / 100 });
    }
    return { rows, pairs: pairs.sort((x, y) => y.share - x.share), noRole: rows.filter((r) => !r.role).map((r) => r.label) };
  };
  /**
   * A tone's tables with a face's traits worked in: what they are (a guard) three times over, what their scores and gear say twice,
   * the table's own once, so most rolls speak of the stat block and a few do not. A kind the GM wrote their own lines for stays theirs. Words in square brackets are the tone's own.
   */
  /** [meat], [drink], [bread] and [holy] in a tone's own words. */
  const toneWords = (line, tone, t) => String(line ?? "").replace(/\[(\w+)\]/g, (m, w) => { const v = t(`LOREKEEPER.Aspects.Word.${tone}.${w}`); return v.startsWith("LOREKEEPER.") ? t(`LOREKEEPER.Aspects.Word.plain.${w}`) : v; });
  L.aspectTablesFor = (tables, traits = [], { tone = "plain", own = {}, t = (k) => k } = {}) => {
    return Object.fromEntries(L.ASPECT_KINDS.map((k) => {
      if ((own?.[tone]?.[k] ?? []).some((x) => String(x ?? "").trim())) return [k, tables[k]];
      const said = (trait) => pipes(t(`LOREKEEPER.Aspects.Stat.${trait}.${k}`)).filter((x) => !x.startsWith("LOREKEEPER.")).map((x) => toneWords(x, tone, t));
      const role = traits.filter((x) => ROLES.has(x)).flatMap(said), rest = traits.filter((x) => !ROLES.has(x)).flatMap(said);
      // An otherworldly kind has only its own lines (0.187.0): the tone's tables are folk's.
      if (role.length && traits.some((x) => L.OTHER_KINDS.includes(x))) return [k, role];
      return [k, role.length || rest.length ? [...role, ...rest, ...role, ...rest, ...role, ...(tables[k] ?? [])] : tables[k]];
    }));
  };

  /**
   * One small thing the sheet shows (0.161.0, the B): a face read from its own lines gets one look or habit from its stat
   * block, a smell only when neither has one, and never a line whose things its own lines already name. The same face, the same line.
   */
  // Found live: a charm or a sour manner from the scores can quarrel with how a face is written (a sneering king "laughs at your
  // joke"), and "they" sits wrongly beside a Glance that says "she": neither is used here.
  const DETAIL_SKIP = new Set(["charming", "sour", "dull", "menacing", "deceiver", "evil", "kind", "wise", "heedless", "smooth", "shrewd", "showy", "brave", "reckless", "green", "renowned", "pack", "beguiler", "deathtouched"]);
  L.sheetDetail = (traits = [], { name = "", seed = "", tone = "plain", against = "", t = (k) => k } = {}) => {
    const of = (k) => traits.filter((x) => !DETAIL_SKIP.has(x)).flatMap((trait) => pipes(t(`LOREKEEPER.Aspects.Stat.${trait}.${k}`))).filter((x) => !x.startsWith("LOREKEEPER.") && !/\b(?:they|their|them|themselves)\b/i.test(x)).map((x) => toneWords(x, tone, t));
    const under = [String(against ?? "")];
    const kinds = seedOf(`${seed}|detail`) % 2 ? ["habit", "look", "smell"] : ["look", "habit", "smell"];
    for (const k of kinds) {
      const pool = of(k).filter((x) => freshAgainst(x, under, name).ok);
      if (pool.length) return t(`LOREKEEPER.Aspects.Detail.${k}`, { name, [k]: pool[seedOf(`${seed}|detail|${k}`) % pool.length] });
    }
    return "";
  };

  /**
   * What Insight sees of how a face is right now (0.154.0): hurt, poisoned, afraid or worn out, from the sheet at this moment. Folk see
   * the hint; a deeper read knows what it means. Never kept: it is true only while it is true.
   */
  L.woundStage = (actor) => {
    const hp = actor?.system?.attributes?.hp, value = Number(hp?.value), max = Number(hp?.effectiveMax ?? hp?.max);
    if (!Number.isFinite(value) || !(max > 0) || value <= 0 || value >= max) return null;
    const f = value / max;
    return f > 0.75 ? "scratched" : f > 0.5 ? "hurt" : f > 0.25 ? "bloodied" : "failing";
  };
  /**
   * How health moves a Size Up (0.171.0): every band's roll needed shifts by
   * the live token's state. Unhurt or barely scratched +2, hurt 0, bloodied -2, failing -4. A body, or no hit points, moves nothing.
   */
  L.HEALTH_SHIFT = { fresh: 2, scratched: 2, hurt: 0, bloodied: -2, failing: -4 };
  L.healthShiftOf = (actor) => {
    const hp = actor?.system?.attributes?.hp, value = Number(hp?.value), max = Number(hp?.effectiveMax ?? hp?.max);
    if (!Number.isFinite(value) || !(max > 0) || L.isBody(actor)) return { stage: null, shift: 0 };   // 1.73.3: marked dead with hit points left is no "Unhurt"
    const stage = value >= max ? "fresh" : L.woundStage(actor);
    return { stage, shift: L.HEALTH_SHIFT[stage] ?? 0 };
  };
  /** What the card says of it, or "" when it moves nothing. */
  L.healthLine = ({ stage, shift } = {}, { t = (k) => k } = {}) => {
    const key = { fresh: "LOREKEEPER.Health.Line.fresh", scratched: "LOREKEEPER.Health.Line.scratched", bloodied: "LOREKEEPER.Health.Line.bloodied", failing: "LOREKEEPER.Health.Line.failing" }[stage];
    return shift && key ? t(key, { n: Math.abs(shift) }) : "";
  };
  const WOUND_STATUSES = ["poisoned", "frightened", "exhaustion", "diseased", "charmed"];
  // What else a read out of a fight may see on someone (0.180.0): bound, blind, deaf or on the ground.
  const MOMENT_AILS = [...WOUND_STATUSES, "restrained", "blinded", "deafened", "prone"];
  /** What ails someone right now, the first that shows, else null. */
  L.ailOf = (actor) => MOMENT_AILS.find((s) => !!actor?.statuses?.has?.(s) || (s === "exhaustion" && Number(actor?.system?.attributes?.exhaustion) > 0)) ?? null;
  L.MOMENT_AILS = Object.freeze(MOMENT_AILS);
  L.woundLines = (actor, band, { name = "", seed = "", t = (k) => k } = {}) => {
    if (!actor || !band) return [];
    const level = band === "common" ? "hint" : "plain";
    const say = (key) => { const all = pipes(t(`LOREKEEPER.Wound.${key}.${level}`, { name })); return all.length ? all[seedOf(`${seed}|${key}`) % all.length] : ""; };
    const stage = L.woundStage(actor), tired = Number(actor.system?.attributes?.exhaustion) > 0;
    const has = (s) => !!actor.statuses?.has?.(s) || (s === "exhaustion" && tired);
    return [...(stage ? [say(stage)] : []), ...MOMENT_AILS.filter(has).map(say)];
  };
  /**
   * How a foe is holding up in a fight (0.156.0): one line for how hurt it is and at most one for what ails it, in
   * the "It" of a fight read. Bone, stone and slime do not bleed. What the world's table of bands allows; a body has no line.
   */
  const HOLLOW = ["undead", "construct", "elemental", "ooze", "plant"];
  L.fightWoundLines = (actor, band, { seed = "", t = (k) => k, facts = null, say = (x) => x, person = null } = {}) => {
    if (!actor || L.isBody(actor)) return [];
    if (!L.factShown(facts, "wounds", band)) return [];
    const level = !band || band === "common" ? "hint" : "plain";
    // 1.76.0: one of the dead who talks (a vampire lord, a knight who would not rest) is hurt as a person is, not as a machine breaks.
    const type = String(actor.system?.details?.type?.value ?? "").toLowerCase().split(/[\s(]/)[0];
    const kind = person && type === "undead" ? "dead" : HOLLOW.includes(type) ? "hollow" : "flesh";
    const stage = L.woundStage(actor);
    const hurt = stage ? pipes(t(`LOREKEEPER.FightWound.${kind}.${stage}.${level}`)) : [];
    const lines = hurt.length ? [hurt[seedOf(`${seed}|${stage}`) % hurt.length]] : [];
    if (kind === "flesh") {
      const ails = WOUND_STATUSES.filter((s) => actor.statuses?.has?.(s));
      const said = ails.length ? pipes(t(`LOREKEEPER.FightWound.status.${ails[0]}.${level}`)) : [];
      if (said.length) lines.push(said[seedOf(`${seed}|${ails[0]}`) % said.length]);
    }
    return lines.map(say);
  };
  /**
   * A person's nerve in a fight (0.163.0): "breaking" (failing, or bloodied with as many of their side down as standing, or
   * bloodied and afraid, or the last of three), "shaken" (bloodied, losing, or afraid), "led" (someone they look to is still
   * up), "bold" (unhurt, none of theirs down, and more of them than of the foe), else null. `alliesUp` leaves themselves out.
   */
  L.fightNerve = ({ stage = null, mood = null, alliesUp = 0, alliesDown = 0, foesUp = 0, leader = null } = {}) => {
    const losing = alliesDown > 0 && alliesDown >= alliesUp;
    if (stage === "failing" || (stage === "bloodied" && (losing || mood === "afraid")) || (alliesUp === 0 && alliesDown >= 2)) return "breaking";
    if (stage === "bloodied" || losing || mood === "afraid") return "shaken";
    if (leader) return "led";
    return !stage && alliesDown === 0 && alliesUp > 0 && alliesUp + 1 > foesUp ? "bold" : null;
  };
  /** The nerve line a fight read hands, where the world's table of bands allows: a hint for Folk, plainly from Hunters. */
  L.fightNerveLines = (nerve, band, { seed = "", other = "", t = (k) => k, facts = null } = {}) => {
    if (!nerve || !L.factShown(facts, "nerve", band)) return [];
    const all = pipes(t(`LOREKEEPER.FightNerve.${nerve}.${!band || band === "common" ? "hint" : "plain"}`, { other })).filter((x) => !x.startsWith("LOREKEEPER."));
    return all.length ? [all[seedOf(`${seed}|nerve|${nerve}`) % all.length]] : [];
  };
  /**
   * Read the room (0.158.0): one Insight roll over everyone in sight, told as a short paragraph. A loose
   * feel and never a Size Up: nothing from a face's profile, nothing kept. Folk hear how the room sits and the one who stands out, Hunters
   * up to four, the Few everyone in sight, said plainly, with what any of them wants. `people` are {name, generic, mood, intent, wounds, habits}.
   */
  L.ROOM_CAP = 6;
  const ROOM_SAID = Object.freeze({ common: 1, learned: 4, secret: L.ROOM_CAP });
  const ROOM_TENSE = ["afraid", "angry", "lying", "hiding"];
  L.roomState = (people = []) => {
    if (people.some((p) => ROOM_TENSE.includes(p.mood) || p.wounds?.length)) return "tense";
    if (people.some((p) => p.mood === "grieving")) return "heavy";
    return people.some((p) => p.mood === "calm") ? "easy" : "still";
  };
  const roomStands = (p) => (p.mood && p.mood !== "calm" ? 4 : p.wounds?.length ? 3 : p.memory ? 2 : p.tie || p.mood ? 1 : 0);
  /** What hangs over a room (0.163.0): a body, the weather, the hour; null in a plain room. */
  L.roomAir = ({ body = false, weather = null, night = false } = {}) => (body ? "body" : WEATHER[weather] ?? (night ? "night" : null));
  L.roomTelling = ({ people = [], band = null, seed = "", air = null, t = (k) => k } = {}) => {
    const one = (key, data = {}, salt = "") => { const all = pipes(t(key, data)); return all.length ? all[seedOf(`${seed}|${key}|${salt}`) % all.length] : ""; };
    if (!band) return [one("LOREKEEPER.Room.Nothing")];
    const level = band === "secret" ? "plain" : "hint";
    // Three Guards are one Guard told once: the one with the most to tell.
    const ranked = [...people].sort((a, b) => roomStands(b) - roomStands(a));
    const groups = new Map();
    for (const p of ranked) { const g = groups.get(p.name) ?? { ...p, count: 0 }; g.count += 1; groups.set(p.name, g); }
    const faces = [...groups.values()];
    const shown = (p) => (p.count > 1 ? t("LOREKEEPER.Room.One", { name: p.name }) : p.generic ? t("LOREKEEPER.Room.The", { name: p.name }) : p.name);
    const tells = (p) => {
      const name = shown(p);
      // Who they keep looking at and what they remember of the party (0.163.0), before the habits anyone has.
      return [p.mood ? one(`LOREKEEPER.Room.Mood.${p.mood}.${level}`, { name }, p.name) : "", p.wounds?.length ? p.wounds[0].replaceAll("{name}", name) : "",
        p.memory ? one(`LOREKEEPER.Memory.Read.${p.memory}.${level}`, { name }, p.name) : "", p.tie && p.count <= 1 ? one("LOREKEEPER.Room.Tie", { name, other: p.tie }, p.name) : "",
        ...(p.habits ?? []).map((habit) => t("LOREKEEPER.Room.Habit", { name, habit }))].filter(Boolean);
    };
    // Two people are not told in the same words: the second is told by something else, or waits among the rest.
    const told = [], said = new Set(), bare = (p, line) => line.replaceAll(shown(p), "");
    for (const p of faces) {
      const line = tells(p).find((l) => !said.has(bare(p, l)));
      if (!line || told.length >= (ROOM_SAID[band] ?? 1)) continue;
      said.add(bare(p, line)); told.push({ ...p, line });
    }
    const lines = [one(`LOREKEEPER.Room.Open.${L.roomState(people)}`), air ? one(`LOREKEEPER.Room.Air.${air}`) : ""];
    // Who the room looks to, from Hunters up (0.180.0); never someone whose own line already went unsaid for being one of many.
    const leader = band !== "common" ? L.roomLeader(people) : null;
    if (leader) lines.push(one("LOREKEEPER.Room.Leads", { name: shown(groups.get(leader.name) ?? leader) }, leader.name));
    for (const p of told) {
      lines.push(p.line);
      if (band === "secret" && p.intent) lines.push(L.intentLine(p.intent, band, { name: shown(p), t }));
    }
    if (!told.length) lines.push(one("LOREKEEPER.Room.Empty"));
    else if (told.length < faces.length) lines.push(one("LOREKEEPER.Room.Rest"));
    return lines.filter(Boolean);
  };
  /** A name told with "The" (The Thrall): a job or a kind, one word or all job words; "Hild Half-Troll" is someone's. */
  L.roomPlainName = (name) => {
    const words = L.normName?.(name ?? "")?.split(/\s+/).filter(Boolean) ?? [];
    if (!L.genericName?.(name) || /^(?:the|a|an)$/i.test(words[0] ?? "")) return false;
    return words.length === 1 || words.every((w) => !!L.GENERIC_WORD?.test(w));
  };
  /** Who a read of the room takes in: anyone a person would read, a beast no, whatever the record calls them (many named faces carry Beasts). */
  L.isRoomFolk = ({ kind = null, type = "", mood = null, intent = null } = {}) => !!mood || !!intent || kind === "People" || String(type).toLowerCase() === "humanoid";
  /** The card a read of the room whispers. */
  L.roomCardHtml = ({ character = "", lines = [], t = (k) => k } = {}) => `<div class="lk-whisper lk-room"><p class="lk-room-head">${L.escape(t("LOREKEEPER.Room.Head", { character }))}</p><p class="lk-room-told">${L.escape(lines.join(" "))}</p></div>`;

  /** The roles a line names in braces, "{the cobbler}"; its words without the braces when no face is tied to one. */
  L.aspectRoles = (line) => [...String(line ?? "").matchAll(/\{([^{}]+)\}/g)].map((m) => m[1].trim());
  L.tieAspect = (line, resolve = () => null) => String(line ?? "").replace(/\{([^{}]+)\}/g, (m, role) => resolve(role.trim()) || role.trim());
  /** Other words a role goes by, for finding the face who holds it. */
  const ROLE_WORDS = { cobbler: ["cobbler", "shoemaker", "bootmaker"], shoemaker: ["shoemaker", "cobbler"], baker: ["baker", "bakery"], smith: ["smith", "blacksmith"], blacksmith: ["blacksmith", "smith"],
    priest: ["priest", "priestess", "father", "cleric"], innkeeper: ["innkeeper", "innkeep", "tavern keeper", "alewife", "barkeep"], healer: ["healer", "herbalist", "midwife"],
    burgomaster: ["burgomaster", "mayor"], jarl: ["jarl", "chieftain"], skald: ["skald", "bard"], fisher: ["fisher", "fisherman", "fisherwoman"], boatwright: ["boatwright", "shipwright"], gravedigger: ["gravedigger", "sexton"] };
  /** The words a role is known by: "the cobbler" is a cobbler, a shoemaker or a bootmaker. */
  L.roleWords = (role) => { const w = String(role ?? "").toLowerCase().replace(/^(?:the|a|an|her|his|their)\s+/, "").trim(); return ROLE_WORDS[w] ?? [w]; };
  /** The face holding a role, among faces given with their words: the first whose words name it. */
  L.faceForRole = (role, faces = []) => {
    const words = L.roleWords(role).filter(Boolean);
    return faces.find((f) => words.some((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?\\b`, "i").test(f.words ?? ""))) ?? null;
  };
  /** What an Insight read hands from a face's aspects: how they look, then their Tells, then their Heart (a template each, picked by seed). */
  L.aspectRead = (aspects = {}, { name = "", seed = "", t = (k) => k } = {}) => {
    const pick = (key, data) => { const all = pipes(t(key, data)); return all.length ? all[seedOf(`${seed}|${key}`) % all.length] : ""; };
    const has = (...ks) => ks.every((k) => String(aspects[k] ?? "").trim());
    return {
      common: has("look") ? [pick("LOREKEEPER.Aspects.Line.folk", { name, ...aspects })] : [],
      learned: has("smell", "habit") ? [pick("LOREKEEPER.Aspects.Line.tells", { name, ...aspects })] : [],
      secret: has("loves", "worries") ? [pick("LOREKEEPER.Aspects.Line.heart", { name, ...aspects })] : []
    };
  };

  // ---- Reads in the moment (0.162.0) ----
  /**
   * What is true of a face right now, for a read of someone with no Tells or Heart of their own (a persona, the GM's own face,
   * a generic token): `hurt` (a wound stage), `mood` (the GM's), `night`, `company` ("tie" with `other` someone their page names
   * standing near, "crowd" for three or more others, "alone", else null) and `toward` (a standing word). Pure: the world gathers it.
   */
  L.MOMENT_COMPANY = Object.freeze(["tie", "crowd", "alone"]);
  /** What the GM may mark that the party did to a face (0.163.0, they remember). */
  L.MEMORIES = Object.freeze(["paid", "threatened", "helped", "wronged", "spared", "caught"]);
  L.MEMORY_DAYS = 14;
  /**
   * What a face remembers of the party: the GM's newest mark, else how its standing moved in the last two weeks ("warmer",
   * "cooler"), else null.
   */
  L.memoryOf = ({ marks = [], standingLog = [], now = Date.now() } = {}) => {
    const mark = [...(marks ?? [])].reverse().find((x) => L.MEMORIES.includes(x?.kind));
    if (mark) return mark.kind;
    const last = (standingLog ?? []).at(-1);
    if (!last || Number(last.to) === Number(last.from)) return null;
    const age = now - Date.parse(last.at ?? "");
    return Number.isFinite(age) && age <= L.MEMORY_DAYS * 86400000 ? (Number(last.to) > Number(last.from) ? "warmer" : "cooler") : null;
  };
  /** What they remember, as a read of a face with its own lines says it: a hint at the first band, plainly from the second. */
  L.memoryLine = (memory, band, { name = "", seed = "", t = (k) => k } = {}) => {
    if (!memory || !band) return "";
    const all = pipes(t(`LOREKEEPER.Memory.Read.${memory}.${band === "common" ? "hint" : "plain"}`, { name })).filter((x) => !x.startsWith("LOREKEEPER."));
    return all.length ? all[seedOf(`${seed}|memory|${memory}`) % all.length] : "";
  };
  const WEATHER = { rain: "rain", rainStorm: "rain", snow: "snow", blizzard: "snow", fog: "fog" };
  L.momentOf = ({ hurt = null, mood = null, night = false, others = [], ties = "", toward = null, memory = null, weather = null, body = false, ail = null } = {}) => {
    // By whole words, whatever follows them ("her father.", "the jarl's"), and a plural too.
    const text = new Set(String(ties ?? "").toLowerCase().match(/[a-z\u00c0-\u024f]+/g) ?? []);
    const named = (o) => String(o?.name ?? "").toLowerCase().split(/[\s,'\u2019-]+/).filter((w) => w.length >= 4 && !/^(?:the|with|from)$/.test(w)).some((w) => text.has(w) || text.has(`${w}s`));
    const tie = (others ?? []).find(named) ?? null;
    const company = tie ? "tie" : (others ?? []).length >= 3 ? "crowd" : (others ?? []).length === 0 ? "alone" : null;
    return { hurt: ["hurt", "bloodied", "failing"].includes(hurt) ? hurt : null, mood: L.MOODS.includes(mood) ? mood : null, night: !!night, company, other: tie?.name ?? null,
      toward: ["hostile", "wary", "warm", "devoted"].includes(toward) ? toward : null,
      memory: [...L.MEMORIES, "warmer", "cooler"].includes(memory) ? memory : null, weather: WEATHER[weather] ?? null, body: !!body, ail: MOMENT_AILS.includes(ail) ? ail : null };
  };
  /** Whether a face speaks for itself (0.162.0): a Glance, Tells or Heart of its own, so it is read as written and never composed. */
  L.ownReadLines = (sections = {}) => ["Glance", "Tells", "Heart"].some((k) => String(sections?.[k] ?? "").trim());
  /** A name told in a read: a plain job as "the guard", anyone's own name as written. */
  const readName = (name) => { const n = String(name ?? "").trim(); return L.roomPlainName?.(n) || (/^\S+$/.test(n) && ROLE_TRAITS.some(([, re]) => re.test(n))) ? `the ${n.toLowerCase()}` : n; };
  /**
   * 1.82.0: what is known of a kind, told of one of them who is a she: the books say "he" of an outlaw. Only a line that says he and
   * never she; shown so, never kept so.
   */
  L.kindSaidAs = (text, who = null) => {
    const x = String(text ?? "");
    if (who !== "she" || !/\b(?:he|him|his|himself)\b/i.test(x) || /\b(?:she|her|hers)\b/i.test(x)) return x;
    const as = (w, y) => (/^[A-Z]/.test(w) ? y[0].toUpperCase() + y.slice(1) : y);
    return x.replace(/\bhis\b(?=\s*(?:[.,;:!?]|$))/gi, (w) => as(w, "hers")).replace(/\b(?:himself|him|his|he)\b/gi, (w) => as(w, { himself: "herself", him: "her", his: "her", he: "she" }[w.toLowerCase()]));
  };
  /** 1.82.0: a line kept "they" for anyone (a mood, a wound, what they want of you), in the word the read settled on. */
  L.lineSaidAs = (text, sections = {}) => {
    const P = PRONOUNS[sections?.[SAID_AS]] ?? PRONOUNS.they;
    return P.pron === "they" ? String(text ?? "") : ownPronouns(String(text ?? "").replace(/\bthey (let|answer|stand)\b/g, `${P.pron} $1s`), P);
  };
  /** An aspect said of this person: "under their breath" becomes "under her breath" for a she. */
  const ownPronouns = (text, P) => (P.pron === "they" ? String(text ?? "") : String(text ?? "").replace(/\bthemselves\b/g, `${P.obj}self`).replace(/\btheirs\b/g, P.pron === "she" ? "hers" : "his").replace(/\btheir\b/g, P.poss).replace(/\bthem\b/g, P.obj).replace(/\bthey are\b/g, `${P.pron} is`).replace(/\bthey\b/g, P.pron));
  /**
   * A read for a face with no Tells or Heart (0.162.0): what anyone sees, a doing and what folk say, the feeling under it and a
   * giveaway of its own, to the books' rules (never the Only sentence), with what is true right now woven in. `sections` is their
   * page or persona (may be empty), `aspects` their five details, `moment` from L.momentOf. Null with nothing to build from.
   * @returns {{common: string[], learned: string[], secret: string[], woven: string[]}|null}
   */
  /** The trades and callings with lines of their own (0.165.0), first match wins; a hidden one is never told of someone with a name. */
  L.COMPOSE_ROLES = Object.freeze(["captain", "knight", "gladiator", "berserker", "pirate", "mercenary", "enforcer", "guard", "warrior", "rough", "cult", "acolyte", "druid", "priest", "noble", "servant", "merchant", "smith", "innkeep", "sailor", "hunter", "bard", "scholar", "healer", "arcane", "assassin", "thief", "sneak", "gravedigger", "common", ...L.KIND_ROLES, ...L.OTHER_KINDS]);
  // A lycanthrope and a vampire's thrall pass for ordinary folk: never told of someone with a name, and their lines never say it.
  // A plain token: a one-word job, or a name that is nothing but the calling's own words ("Vampire Familiar 2").
  const onlyItsWords = (r, name) => { const n = String(name ?? "").replace(/\s*\(?\d+\)?\s*$/, "").trim(), m = n.match(ROLE_TRAITS.find(([x]) => x === r)?.[1] ?? /$^/); return !!m && m[0].length === n.length; };
  // Someone named for their kind (0.174.0) is read as it before a job their name does not say: a Goblin's Stealth makes no spy
  // of it, a Drow's spells no priest. A job the name does say ("Drow Mage", "Orc Scout") still speaks first.
  const nameSays = (r, name) => !!ROLE_TRAITS.find(([x]) => x === r)?.[1].test(String(name ?? ""));
  /**
   * Who is asking matters (0.180.0): a reader who knows someone's calling from the inside reads
   * them better. By the character's class, background, kind, tools and trained skills against the calling the read speaks in.
   * `who` is { classes, background, kind, skills, tools, tongues } in lower case; returns the reason ("class", "background",
   * "kind", "skill", "tool") or null.
   */
  const KIN = {
    captain: { classes: ["fighter", "paladin"], background: /soldier|knight|officer|marine|watch|guard/ }, knight: { classes: ["paladin", "fighter"], background: /knight|noble|squire|soldier/ },
    gladiator: { classes: ["fighter", "barbarian", "monk"], background: /gladiator|entertainer|pit|athlete/ }, berserker: { classes: ["barbarian"], background: /outlander|tribe|raider/ },
    pirate: { classes: [], background: /pirate|sailor|smuggler|marine|fisher/, tools: /navigator|vehicle.*water|water/ }, mercenary: { classes: ["fighter"], background: /mercenar|soldier|veteran|sellsword/ },
    enforcer: { classes: ["barbarian"], background: /criminal|enforcer|thug|gang|urchin/, skills: ["itm"] }, guard: { classes: ["fighter", "paladin"], background: /soldier|guard|watch|investigator|militia/ },
    warrior: { classes: ["fighter", "barbarian", "paladin", "ranger"], background: /soldier|militia|mercenar|knight|raider/ }, rough: { classes: ["rogue", "barbarian"], background: /criminal|outlaw|bandit|raider|urchin/ },
    cult: { classes: ["warlock"], background: /cult|haunted|acolyte|hermit/ }, acolyte: { classes: ["cleric", "paladin", "monk"], background: /acolyte|priest|temple|monk|hermit/, skills: ["rel"] },
    druid: { classes: ["druid", "ranger"], background: /hermit|outlander|herbal|wild/, skills: ["nat"] }, priest: { classes: ["cleric", "paladin"], background: /acolyte|priest|temple|hermit/, skills: ["rel"] },
    noble: { classes: [], background: /noble|courtier|knight|aristocrat|jarl|heir/ }, servant: { classes: [], background: /servant|urchin|thrall|folk hero|retainer|steward/ },
    merchant: { classes: [], background: /merchant|guild|artisan|trader|peddler/ }, smith: { classes: ["artificer"], background: /smith|artisan|guild/, tools: /smith|tinker|mason|carpenter/ },
    innkeep: { classes: [], background: /innkeep|brewer|cook|tavern/, tools: /brewer|cook/ }, sailor: { classes: [], background: /sailor|pirate|fisher|marine|shipwright/, tools: /navigator|water|carpenter/ },
    hunter: { classes: ["ranger", "druid"], background: /outlander|hunter|scout|guide|trapper/, skills: ["sur"] }, bard: { classes: ["bard"], background: /entertainer|skald|minstrel|performer/, skills: ["prf"] },
    scholar: { classes: ["wizard", "artificer"], background: /sage|scholar|scribe|cloistered|archivist/, skills: ["his"] }, healer: { classes: ["cleric", "druid"], background: /healer|hermit|herbal|midwife|physician/, skills: ["med"], tools: /herbal/ },
    arcane: { classes: ["wizard", "sorcerer", "warlock", "artificer"], background: /sage|apprentice|alchem/, skills: ["arc"] }, assassin: { classes: ["rogue"], background: /assassin|criminal|spy/, tools: /poison/ },
    thief: { classes: ["rogue"], background: /criminal|urchin|charlatan|thief|burglar/, tools: /thieves|thief/ }, sneak: { classes: ["rogue"], background: /spy|criminal|charlatan|smuggler|agent/, tools: /disguise|forgery/ },
    gravedigger: { classes: [], background: /gravedigger|undertaker|haunted|sexton/ }, common: { classes: [], background: /folk hero|farmer|commoner|labou?rer|thrall|villager|shepherd/ },
    hobgoblin: { kind: /hobgoblin/ }, goblin: { kind: /(?<!hob)goblin/ }, bugbear: { kind: /bugbear/ }, orc: { kind: /\borc|half-orc/ }, kobold: { kind: /kobold/ }, gnoll: { kind: /gnoll/ },
    lizardfolk: { kind: /lizardfolk/ }, drow: { kind: /drow|dark elf/ }, duergar: { kind: /duergar|gr[ae]y dwarf/ }, deepgnome: { kind: /deep gnome|svirfneblin/ }, merfolk: { kind: /triton|merfolk|sea elf/ },
    sahuagin: { kind: /sahuagin/ }, grimlock: { kind: /grimlock/ }, lycan: { kind: /shifter|lycan|were/ }, familiar: { kind: /dhampir/ },
    fiend: { kind: /tiefling/ }, celestial: { kind: /aasimar/ }, dragon: { kind: /dragonborn/ }
  };
  L.KIN_BONUS = 2;
  L.kinWho = (character) => {
    const items = [...(character?.items?.contents ?? character?.items ?? [])], sys = character?.system ?? {};
    const low = (x) => String(x ?? "").toLowerCase();
    const names = (type) => items.filter((i) => i.type === type).map((i) => low(`${i.system?.identifier ?? ""} ${i.name ?? ""}`));
    const skills = Object.entries(sys.skills ?? {}).filter(([, v]) => Number(v?.value ?? v?.proficient) >= 1).map(([k]) => k);
    const tools = [...Object.keys(sys.tools ?? {}), ...items.filter((i) => i.type === "tool").map((i) => `${i.name ?? ""} ${i.system?.type?.baseItem ?? ""}`)].map(low).join(" ");
    return { classes: names("class"), background: [...names("background"), low(sys.details?.background?.name ?? (typeof sys.details?.background === "string" ? sys.details.background : ""))].join(" "),
      kind: [...names("race"), ...names("species"), low(sys.details?.race?.name ?? (typeof sys.details?.race === "string" ? sys.details.race : ""))].join(" "), skills, tools };
  };
  L.kinOf = (who = {}, role = null) => {
    const k = KIN[role];
    if (!k || !who) return null;
    if (k.kind) return k.kind.test(who.kind ?? "") ? "kind" : null;
    if (k.background && k.background.test(who.background ?? "")) return "background";
    if ((k.classes ?? []).some((c) => (who.classes ?? []).some((x) => new RegExp(`\\b${c}\\b`).test(x)))) return "class";
    if (k.tools && k.tools.test(who.tools ?? "")) return "tool";
    // A trained skill alone is a thin claim: it counts only for the callings that are that skill.
    return (k.skills ?? []).some((x) => (who.skills ?? []).includes(x)) ? "skill" : null;
  };
  /** The calling a reader may be kin to: the one the read speaks in, else the first their sheet shows that is not hidden. */
  L.kinRole = (traits = [], name = "") => L.composeRole(traits, name) ?? L.COMPOSE_ROLES.find((r) => (traits ?? []).includes(r) && !HIDDEN_ROLES.has(r)) ?? null;
  /**
   * A bad roll misleads (0.180.0): a read that misses the first band by MISREAD_BY or more is sure of a
   * mood that is not there. Never the mood the GM set; with none set, something to be wary of. The same roll, the same mistake.
   */
  L.MISREAD_BY = 5;
  const MISREAD = { calm: ["lying", "hiding", "angry"], afraid: ["angry", "lying"], angry: ["afraid", "calm"], lying: ["calm", "afraid"], hiding: ["calm", "grieving"], grieving: ["angry", "hiding"] };
  /**
   * What a misread gets wrong (0.184.0): their mood, what they want from the party, or how they stand toward
   * it. One of the three by the reader and the person, so the same pair makes the same mistake; never what is so.
   * `toward` is the standing word that is true (or null); returns { kind, value }.
   */
  L.misreadOf = ({ mood = null, intent = null, toward = null, seed = "" } = {}) => {
    const kind = ["mood", "intent", "toward"][seedOf(`${seed}|misreadkind`) % 3];
    if (kind === "intent") { const from = L.INTENTS.filter((x) => x !== intent && x !== "help"); return { kind, value: from[seedOf(`${seed}|misintent`) % from.length] }; }
    if (kind === "toward") { const from = ["hostile", "warm"].filter((x) => x !== toward && !(x === "hostile" && toward === "wary") && !(x === "warm" && toward === "devoted")); return { kind, value: (from.length ? from : ["wary"])[seedOf(`${seed}|mistoward`) % (from.length || 1)] }; }
    return { kind: "mood", value: L.misreadMood(mood, seed) };
  };
  /**
   * A good read corrects a misread (0.187.0): what a character was wrongly told of someone is kept until
   * that character reads them well, and that read says so. On the person where they have a face, else on the token.
   */
  L.misreadKept = (entry, characterKey) => { const m = entry?.misreads?.[characterKey]; return m && ["mood", "intent", "toward"].includes(m.kind) ? m : null; };
  L.stampMisread = (record, key, characterKey, misread = null) => {
    if (!record?.subjects?.[key]) return record;
    const next = structuredClone(record), e = next.subjects[key], all = { ...(e.misreads ?? {}) };
    if (misread) all[characterKey] = { kind: misread.kind, value: misread.value }; else delete all[characterKey];
    if (Object.keys(all).length) e.misreads = all; else delete e.misreads;
    return next;
  };
  L.correctionLine = (misread, { name = "", t = (k) => k } = {}) => {
    if (!misread) return "";
    const line = t(`LOREKEEPER.Correct.${misread.kind}.${misread.value}`, { name });
    return line.startsWith("LOREKEEPER.") ? "" : line;
  };
  /** How often a character has read a named person (0.184.0): kept on the person, so it follows them from map to map. */
  L.looksOf = (entry, characterKey) => Number(entry?.looks?.[characterKey]) || 0;
  L.stampLook = (record, key, characterKey) => {
    if (!record?.subjects?.[key]) return record;
    const next = structuredClone(record), e = next.subjects[key];
    e.looks = { ...(e.looks ?? {}), [characterKey]: L.looksOf(e, characterKey) + 1 };
    return next;
  };
  L.isMisread = (total, dcs = L.DEFAULT_DCS) => Number.isFinite(Number(total)) && Number(total) <= Number(dcs?.common) - L.MISREAD_BY;
  L.misreadMood = (mood = null, seed = "") => { const from = MISREAD[mood] ?? ["lying", "hiding", "afraid", "angry"]; return from[seedOf(`${seed}|misread`) % from.length]; };
  /** Who the others look to (0.180.0): among three or more, someone whose calling leads, else the most dangerous by a clear margin. */
  const LEADS = ["captain", "noble", "priest", "knight"];
  L.roomLeader = (people = []) => {
    if ((people ?? []).length < 3) return null;
    const led = people.filter((p) => (p.traits ?? []).some((x) => LEADS.includes(x)));
    if (led.length === 1) return led[0];
    if (led.length > 1) return null;
    const by = [...people].sort((a, b) => (Number(b.cr) || 0) - (Number(a.cr) || 0));
    return (Number(by[0].cr) || 0) >= 1 && (Number(by[0].cr) || 0) >= 2 * (Number(by[1].cr) || 0) && (Number(by[0].cr) || 0) > (Number(by[1].cr) || 0) ? by[0] : null;
  };
  L.composeRole = (traits = [], name = "") => {
    const has = traits ?? [], kind = !!name && has.some((x) => L.KIND_ROLES.includes(x));
    return L.COMPOSE_ROLES.find((r) => has.includes(r) && (!HIDDEN_ROLES.has(r) || !!L.roomPlainName?.(name) || onlyItsWords(r, name)) && (!kind || L.KIND_ROLES.includes(r) || nameSays(r, name))) ?? null;
  };
  L.composeRead = ({ name = "", sections = {}, aspects = null, moment = null, traits = [], seed = "", t = (k) => k, fresh = null } = {}) => {
    // `fresh(slot, list, idx)` (0.174.0): the session's memory of what other people were told; without it, the seed's pick.
    const take = (slot, list, idx) => (list.length ? (fresh ? fresh(slot, list, idx) : list[idx % list.length]) : "");
    const a = aspects ?? {};
    const P = pronounsOf(sections, name);
    const lay = layersOf(sections);
    const feels = listItems(sections?.Emotions, /\b(?:feels?|shows?|displays?|seems?)\s+(.+)$/i);
    const wants = listItems(sections?.Motivations, /\bwants?\s+(.+)$/i).filter((x) => !/^(?:failing that|if|or|but|unless)\b/i.test(x) && countWords(x) <= 12);
    // Lines for what they are (0.165.0): a guard's giveaway, what folk say of a smith. Used about half the time, so the common lines still turn up.
    const role = L.composeRole(traits, name);
    // An otherworldly kind (0.187.0) is told in its own lines only: no bandage under a dragon's sleeve, no rain in a fiend's hair.
    const strict = L.OTHER_KINDS.includes(role), m0 = moment ?? {};
    const m = strict ? { mood: m0.mood, memory: m0.memory, toward: m0.toward, night: m0.night, company: m0.company === "tie" ? "tie" : null, other: m0.other } : m0;
    const who = readName(name);
    if (!who || (!a.look && !a.habit && !feels.length && !lay.world && !wants.length)) return null;
    // {s} {es} {is} {has} {does} {ies} agree with the clause's subject, the name (one person) or the pronoun; {ps} {pes} {pis} with an inner {pron}.
    const plural = P.pron === "they";
    const verbs = (sub) => (sub === "pron" && plural ? { s: "", es: "", is: "are", has: "have", does: "do", ies: "y" } : { s: "s", es: "es", is: "is", has: "has", does: "does", ies: "ies" });
    const data = { name: who, Name: firstUpper(who), pron: P.pron, Pron: firstUpper(P.pron), obj: P.obj, poss: P.poss, Poss: firstUpper(P.poss), ps: plural ? "" : "s", pes: plural ? "" : "es", pis: plural ? "are" : "is", other: m.other ?? "" };
    const roleLines = (kind, sub = "pron") => (role ? pipes(t(`LOREKEEPER.Compose.Role.${role}.${kind}`, { ...data, ...verbs(sub) })).filter((x) => !x.startsWith("LOREKEEPER.")) : []);
    const asRole = (salt, odds = 2) => !!role && (strict || seedOf(`${seed}|role|${salt}`) % odds === 0);
    const one = (key, extra = {}, sub = "pron", salt = key) => { const all = pipes(t(key, { ...data, ...verbs(sub), ...extra })).filter((x) => !x.startsWith("LOREKEEPER.")); return all.length ? all[seedOf(`${seed}|${salt}`) % all.length] : ""; };
    // A habit that is worn (an old table's "laughs a beat too late") is left out; a look sharing the habit's things gives way to their smell.
    const rawLook = ownPronouns(a.look, P).replace(/[.!?]+$/, ""), habit = stockIn(a.habit).length ? "" : ownPronouns(a.habit, P).replace(/[.!?]+$/, "");
    const look = rawLook && habit && !freshAgainst(habit, [rawLook], name).ok ? "" : rawLook;
    const smell = !look && rawLook && a.smell ? ownPronouns(a.smell, P).replace(/[.!?]+$/, "") : "";
    const woven = [];
    // What is going on round them, strongest first (0.163.0): someone they know, a body, the weather, the hour, the room.
    const round = [m.company === "tie" ? "tie" : "", m.body ? "body" : "", m.weather ?? "", m.night ? "night" : "", m.company && m.company !== "tie" ? m.company : ""].filter(Boolean);
    // Folk: what is true of them first (hurt, the GM's mood, what they remember of you), then the look, then what is round them.
    const first = firstUpper(m.hurt ? one(`LOREKEEPER.Wound.${m.hurt}.hint`, { name: who }) : m.ail ? one(`LOREKEEPER.Wound.${m.ail}.hint`, { name: who }) : m.mood ? one(`LOREKEEPER.Mood.Read.${m.mood}.hint`, { name: who })
      : m.memory ? one(`LOREKEEPER.Memory.Read.${m.memory}.hint`, { name: who }) : "");
    const nowKey = first ? "" : round[0] ?? "";
    const roleNight = nowKey === "night" && asRole("night") ? roleLines("night") : [];
    const after = roleNight.length ? take("role.night", roleNight, seedOf(`${seed}|rolenight`) % roleNight.length) : nowKey ? one(`LOREKEEPER.Compose.Now.${nowKey}`) : "";
    if (first) woven.push(m.hurt ? "hurt" : m.ail ? "ail" : m.mood ? "mood" : "memory"); else if (nowKey) woven.push(nowKey);
    const glance = look ? one("LOREKEEPER.Compose.Glance", { look }, "name") : smell ? one("LOREKEEPER.Compose.GlanceSmell", { smell }, "name") : "";
    // With no look first, a line said of "her" would have nobody to point at: it opens on the name instead.
    const lead = glance || !after || roleNight.length ? after : one(`LOREKEEPER.Compose.Now.${nowKey}`, { Pron: firstUpper(who), pron: who }, "name");
    // No look or smell to give (aspects off): what anyone would see is how they seem, from their Emotions.
    const seems = glance ? "" : L.plainFeeling(playerSentences(sections?.Emotions).join(" "), { t });
    const common = [[first, glance || seems, glance || seems ? lead : ""].filter(Boolean).map(endStop).join(" ")].filter(Boolean);
    // Hunters: a doing, shaped by the company they keep right now, then how they take to you, then what folk say or an open aim.
    // Shaped by something Folk did not already tell, when there is another thing to tell.
    const shapes = round.filter((k) => ["tie", "body", "crowd", "night", "alone"].includes(k));
    // How they take to you joins the doing as its second half, so the doing is then told plainly (one "and" a sentence).
    const takes = m.memory || m.toward;
    const shape = shapes[0] === "tie" ? "tie" : takes ? "plain" : shapes.find((k) => k !== nowKey) ?? "plain";
    const doing0 = shape === "tie" ? one("LOREKEEPER.Compose.Tells.tie", {}, "name") : (() => {
      // In a plain moment, one read in three tells what their calling does in place of their own habit; with no habit, always when it has lines.
      const mine = shape === "plain" && (!habit || asRole("doing", 3)) ? roleLines("doing", "name") : [];
      if (mine.length) return take("role.doing", mine, seedOf(`${seed}|roledoing`) % mine.length);
      if (habit) return one(`LOREKEEPER.Compose.Tells.${shape}`, { habit }, "name");
      const any = pipes(t("LOREKEEPER.Compose.Doing", { ...data, ...verbs("name") })).filter((x) => !x.startsWith("LOREKEEPER."));
      return take("doing", any, seedOf(`${seed}|LOREKEEPER.Compose.Doing`) % (any.length || 1));
    })();
    if (shape !== "plain" && (shape === "tie" || habit)) woven.push(shape);
    if (role) woven.push(`role:${role}`);
    // What they remember of you says how they take to you; else where they stand.
    // Beside someone they answer to, the doing is about that someone, and what they remember waits for the other bands.
    const toward = shape === "tie" ? "" : m.memory ? one(`LOREKEEPER.Compose.Memory.${m.memory}`) : m.toward ? one(`LOREKEEPER.Compose.Toward.${m.toward}`) : "";
    if (toward) woven.push(m.memory ? "memory" : "toward");
    // Two sentences at most: how they take to you joins the doing.
    const doing = toward ? `${doing0.replace(/[.!?]+$/, "")}, and ${toward.charAt(0).toLowerCase()}${toward.slice(1)}` : doing0;
    // What folk say never repeats a thing the first look named ("a scar for every year" beside a burn scar).
    const world = lay.world && freshAgainst(lay.world, [common.join(" ")], name).ok ? lay.world.replace(/[.!?]+$/, "") : "";
    const loves = a.loves && freshAgainst(a.loves, [common.join(" "), doing], name).ok ? ownPronouns(a.loves, P) : "";
    const said = world ? one("LOREKEEPER.Compose.Said.world", { world }) : wants.length ? one("LOREKEEPER.Compose.Said.aim", { aim: wants[seedOf(`${seed}|aim`) % wants.length] })
      : (() => {
        // Of someone with no page, what folk say of their kind, two times in three; else what they are plainly fond of.
        const kind = !loves || asRole("said", 3) || asRole("said2", 3) ? roleLines("said") : [];
        return kind.length ? take("role.said", kind, seedOf(`${seed}|rolesaid`) % kind.length) : loves ? one("LOREKEEPER.Compose.Said.love", { loves }) : "";
      })();
    const both = [doing, said].filter(Boolean).map(endStop);
    const learned = [(countWords(both.join(" ")) > 50 ? both.slice(0, 1) : both).join(" ")].filter(Boolean);
    // Few: the feeling (the GM's mood, else their wounds, else their deepest), and a giveaway set off by what is here or what weighs on them.
    const deep = feels.length ? feels[feels.length - 1] : "";
    const feelKey = m.mood ? [`LOREKEEPER.Compose.Feel.${m.mood}`, {}] : m.hurt === "failing" || m.hurt === "bloodied" ? ["LOREKEEPER.Compose.Feel.hurt", {}]
      : m.memory ? [`LOREKEEPER.Compose.Feel.memory.${m.memory}`, {}] : m.body ? ["LOREKEEPER.Compose.Feel.body", {}]
      : deep ? [`LOREKEEPER.Compose.Feel.${isNounFeeling(deep) ? "deepNoun" : "deep"}`, { deep }] : a.worries ? ["LOREKEEPER.Compose.Feel.worry", { worries: ownPronouns(a.worries, P) }] : null;
    const feelAs = (sub) => (feelKey ? one(feelKey[0], feelKey[1], sub, "feel") : "");
    // A feeling that is the worry itself is set off by talk near it, so the worry is never named twice.
    const worryFeel = feelKey?.[0] === "LOREKEEPER.Compose.Feel.worry";
    const topic = a.worries ? ownPronouns(a.worries, P) : wants[0] ?? "";
    const when = m.company === "tie" ? one("LOREKEEPER.Compose.When.tie") : m.mood === "lying" ? one("LOREKEEPER.Compose.When.lying")
      : m.hurt === "failing" || m.hurt === "bloodied" ? one("LOREKEEPER.Compose.When.hurt") : m.memory ? one("LOREKEEPER.Compose.When.memory") : m.body ? one("LOREKEEPER.Compose.When.body") : worryFeel ? one("LOREKEEPER.Compose.When.near") : topic ? one("LOREKEEPER.Compose.When.topic", { topic }) : "";
    // A giveaway the Glance and the Tells do not already use.
    const shapeB = !worryFeel && seedOf(`${seed}|shape`) % 2 === 1;
    // The giveaway, said after the pronoun (shape a) or the name (shape b); one the Glance and the Tells do not already use.
    const gives = (strict ? [] : pipes(t("LOREKEEPER.Compose.Give", { ...data, ...verbs(shapeB ? "name" : "pron") }))).filter((g) => freshAgainst(g, [common.join(" "), learned.join(" "), when], who).ok);
    const mineGives = asRole(`give|${m.company ?? ""}${m.mood ?? ""}${m.memory ?? ""}`) ? roleLines("give", shapeB ? "name" : "pron").filter((g) => freshAgainst(g, [common.join(" "), learned.join(" "), when], who).ok) : [];
    // The giveaway's slot is the moment's, so a new moment may bring a new giveaway and the same moment the same one.
    const giveSlot = `give|${m.company ?? ""}${m.mood ?? ""}${m.memory ?? ""}${m.body ? "body" : ""}`;
    const give = mineGives.length ? take(`role.${giveSlot}`, mineGives, seedOf(`${seed}|rolegive`) % mineGives.length) : gives.length ? take(giveSlot, gives, seedOf(`${seed}|${giveSlot}`) % gives.length) : "";
    const feel = feelAs(shapeB ? "pron" : "name");
    const heart = feel && when && give ? one(`LOREKEEPER.Compose.Heart.${shapeB ? "b" : "a"}`, { feel, When: when, give })
      // 1.82.0: never "Underneath it all, she is guilty underneath it all".
      .replace(/^Underneath it all, (.)(?=.*underneath it all)/, (m, c) => c.toUpperCase()) : "";
    // What this read left untold (0.180.0): their smell, what they are fond of, what weighs on them,
    // and their calling's own lines, each a whole sentence, for a second look or a reader who knows the work. Never kept.
    const toldAll = [common.join(" "), learned.join(" "), heart].join(" ");
    const untold = (x) => !!x && freshAgainst(x, [toldAll], who).ok;
    const more = [
      a.smell && untold(ownPronouns(a.smell, P)) ? one("LOREKEEPER.Compose.GlanceSmell", { smell: ownPronouns(a.smell, P).replace(/[.!?]+$/, "") }, "name", "more.smell") : "",
      ...["said", "doing", "night"].flatMap((k) => { const all = roleLines(k, k === "doing" ? "name" : "pron").filter(untold); return all.length ? [all[seedOf(`${seed}|more|${k}`) % all.length]] : []; }),
      a.loves && untold(ownPronouns(a.loves, P)) ? one("LOREKEEPER.Compose.Said.love", { loves: ownPronouns(a.loves, P) }, "pron", "more.loves") : "",
      a.worries && untold(ownPronouns(a.worries, P)) ? firstUpper(`${who} ${one("LOREKEEPER.Compose.Feel.worry", { worries: ownPronouns(a.worries, P) }, "name", "more.worry")}`) : ""
    ].filter(Boolean).map(endStop);
    const result = { common, learned, secret: heart ? [heart] : [], woven: [...new Set(woven)] };
    Object.defineProperty(result, "more", { value: more, enumerable: false });
    return result;
  };

  // ---- Tells and Heart for your campaign (0.116.0) ----
  /**
   * A campaign's voice (33C): the setting in a few lines, words it uses, words it never uses, and what stays secret. The GM's own
   * where written, else the campaign's (Raiders, Strahd, Vecna), else its tone's. Lists come as arrays.
   */
  const voiceList = (v) => (Array.isArray(v) ? v : String(v ?? "").split(/[,\n]/)).map((x) => String(x ?? "").trim()).filter(Boolean);
  L.campaignVoiceFor = (campaign = null, stored = {}, { tone = "plain", t = (k) => k } = {}) => {
    const word = (part) => {
      for (const k of [`LOREKEEPER.CampVoice.${campaign}.${part}`, `LOREKEEPER.CampVoice.${tone}.${part}`, `LOREKEEPER.CampVoice.plain.${part}`]) { const v = t(k); if (v && v !== k) return v; }
      return "";
    };
    const mine = stored?.[campaign ?? "world"] ?? {};
    const has = (k) => mine[k] !== undefined && mine[k] !== null;
    return { setting: has("setting") ? String(mine.setting) : word("setting"), use: has("use") ? voiceList(mine.use) : voiceList(word("use")),
      never: has("never") ? voiceList(mine.never) : voiceList(word("never")), secrets: has("secrets") ? voiceList(mine.secrets) : voiceList(word("secrets")) };
  };

  const STOP = new Set("about above after again against also among another around because been before being below between both but came come could does doing down during each even every from further have having here hers herself himself into itself just know knows made make many more most much must never only other over same should since some such than that their theirs them themselves then there these they this those through under until upon very want wants were what when where which while whom will with within without would your yours".split(" "));
  const wordsOf = (s) => String(s ?? "").toLowerCase().match(/[a-zÀ-ɏ']{4,}/g)?.filter((w) => !STOP.has(w)) ?? [];
  const countWords = (s) => String(s ?? "").split(/\s+/).filter(Boolean).length;
  const firstUpper = (s) => String(s ?? "").replace(/^\s*\w/, (c) => c.toUpperCase());
  const endStop = (s) => { const x = String(s ?? "").trim().replace(/[,;:\s]+$/, ""); return x && !/[.!?]$/.test(x) ? `${x}.` : x; };
  /** The Persona's layers: the public one ("To the world, ..."), one told by a group that is not a secret circle, and the Only sentence. */
  const layersOf = (sections = {}) => {
    const persona = sentences(sections?.Persona);
    const toLine = (s) => s.match(/^To\s+(.+?),\s+(?:[\w'À-ɏ-]+\s+){0,4}?(?:is|are|was)\s+(.+?)[.!?]?$/);
    const world = persona.map(toLine).find((m) => m && /^the world$/i.test(m[1]));
    const group = persona.map(toLine).find((m) => m && !/^the world$/i.test(m[1]) && !/^(?:those|him|her|them|me|his|their)\b/i.test(m[1])
      && !/\b(?:own|trust\w*|know\w*|closest|inner|few|secret\w*|initiates?|confidant\w*|intimates?)\b/i.test(m[1]));
    const only = persona.find((s) => /^only\b/i.test(s)) ?? "";
    const open = persona.filter((s) => !/^(?:only|in truth)\b/i.test(s)).join(" ");
    return { world: world?.[2] ?? "", group: group ? { who: group[1], said: group[2] } : null, only, open, look: persona.find((s) => /^(?:He|She|They)\s+(?:wears?|carr(?:y|ies)|has|have|bears?|keeps?|dress(?:es)?|walks?|speaks?|stands?|smells?)\b/.test(s)) ?? "" };
  };
  /**
   * 1.82.0: she, he or they as the read already settled it (L.personNow), carried by the sections themselves, so every line said
   * from them agrees with the fight's. Never written: it is not a section.
   */
  const SAID_AS = Symbol("said as");
  const PRONOUNS = { she: { pron: "she", obj: "her", poss: "her", s: "s", is: "is" }, he: { pron: "he", obj: "him", poss: "his", s: "s", is: "is" }, they: { pron: "they", obj: "them", poss: "their", s: "", is: "are" } };
  L.sectionsSaidAs = (sections = {}, who = null) => (PRONOUNS[who] ? { ...(sections ?? {}), [SAID_AS]: who } : sections ?? {});
  /** The word a page (or, where it says neither, the first name) gives them: "she", "he" or "they". */
  L.pagePronoun = (sections = {}, name = "") => pronounsOf(sections, name).pron;
  /** She, he or they, by the words their page uses most. */
  const pronounsOf = (sections = {}, name = "") => {
    if (sections?.[SAID_AS]) return PRONOUNS[sections[SAID_AS]];
    const text = ` ${[sections?.Persona, sections?.Relationships, sections?.Motivations, sections?.Morale].join(" ")} `.toLowerCase();
    const n = (re) => (text.match(re) ?? []).length;
    const she = n(/\b(?:she|her|hers|herself)\b/g), he = n(/\b(?:he|him|his|himself)\b/g);
    if (she > he && she > 0) return { pron: "she", obj: "her", poss: "her", s: "s", is: "is" };
    if (he > she && he > 0) return { pron: "he", obj: "him", poss: "his", s: "s", is: "is" };
    // A page that says neither (0.170.0): a persona's first name, by the persona tables' own lists.
    if (she === he) {
      const by = L.namePronoun?.(name);
      if (by === "she") return { pron: "she", obj: "her", poss: "her", s: "s", is: "is" };
      if (by === "he") return { pron: "he", obj: "him", poss: "his", s: "s", is: "is" };
    }
    return { pron: "they", obj: "them", poss: "their", s: "", is: "are" };
  };
  /** A list sentence's items: "Akaazi wants to swell the army, to keep control, and to win approval." */
  const listItems = (text, lead) => {
    const m = String(text ?? "").match(lead);
    return m ? m[1].replace(/[.!?]+$/, "").split(/,\s*(?:and\s+|or\s+)?|\s+and\s+(?=to\s|the\s|a\s|an\s|her\s|his\s|their\s)/).map((x) => x.trim()).filter(Boolean) : [];
  };
  /** The first other person their Relationships name. */
  const personOf = (sections = {}, name = "", people = null) => {
    const own = new Set(String(name ?? "").toLowerCase().split(/\s+/));
    // With the world's faces given, the first of them the Relationships name (so a place, "the Crevice of Dusk", is never taken for one).
    if (people?.length) {
      const rel = String(sections?.Relationships ?? "");
      const hit = people.filter((p) => p && !String(p).toLowerCase().split(/\s+/).some((w) => own.has(w)) && rel.includes(p)).sort((a, b) => rel.indexOf(a) - rel.indexOf(b))[0];
      return hit ?? "";
    }
    const skip = /^(?:The|A|An|He|She|They|His|Her|Their|It|To|In|On|Only|When|While|And|But)$/;
    for (const m of String(sections?.Relationships ?? "").matchAll(/(?:^|[^.]\s)((?:[A-Z][\w'À-ɏ-]+)(?:\s+(?:the\s+|of\s+|de\s+|van\s+)?[A-Z][\w'À-ɏ-]+)*)/g)) {
      const words = m[1].split(/\s+/);
      while (words.length && skip.test(words[0])) words.shift();
      const who = words.join(" ");
      if (who && !who.toLowerCase().split(/\s+/).some((w) => own.has(w))) return who;
    }
    return "";
  };
  /** The words only the Only sentence (and the GM's secrets) hold: what a line must not carry. */
  const secretWordsOf = (sections = {}, name = "") => {
    const L0 = layersOf(sections);
    // Every Persona sentence but the Only and In truth ones is the page's open side, as are Emotions and Motivations.
    const open = new Set([...wordsOf(sections?.Emotions), ...wordsOf(sections?.Motivations), ...wordsOf(L0.open), ...wordsOf(name)]);
    const only = String(L0.only).replace(/^Only\s+.+?\s+knows?\s+(?:that\s+)?/i, "");
    const names = new Set((only.match(/(?<=\s)[A-Z][\w'\u00c0-\u024f-]{3,}/g) ?? []).map((w) => w.toLowerCase()));
    return { words: [...new Set(wordsOf(only))].filter((w) => !open.has(w)), only, names };
  };
  const GENERIC = new Set("answers listening nobody else talk talks easy ease holding time hard enough twice says like across afterward again almost alone always anyone anything away back beside behind believe believes better cannot cares close come comes does done door doors down ever every everything feel feels find found give given gone good hand head heart hold home inside keep keeps kept last left life little live long look looks lost made matter means mind most name named near nearly nothing once part people place real rest rests right room seen something somewhere speak speaks still sure take tell tells than though thought told true turn until watch watching well while whole word words work world worth year years young".split(" "));
  /** Words that give away a hidden truth whatever the face. */
  const REVEAL = /\b(?:secretly|in secret|in truth|is really|truly is|true (?:name|identity|nature|self)|in disguise|disguised as|in league with|spies? for|plots? to|plans? to|schemes? to|is the hidden|was the one who)\b/i;
  /** The body words a tell shows itself by. */
  const BODY = /\b(?:eyes?|gaze|glanc\w*|look\w*|stare\w*|hands?|fingers?|knuckles?|fists?|voice|jaw|lips?|mouth|smile\w*|grin\w*|face|brow|cheeks?|shoulders?|posture|breath\w*|throat|chin|flinch\w*|stiffen\w*|blush\w*|pale\w*|trembl\w*|shak\w*|tighten\w*|clench\w*|wince\w*|sigh\w*|laugh\w*|tears?|swallow\w*|fidget\w*|touch\w*|hair|strok\w*|clutch\w*|grip\w*|hugs?|rock(?:s|ing)|pac(?:e|es|ing)|lights? up|brighten\w*|soften\w*|straighten\w*|lean\w*|stands?|stood|sits?|steps?|turns?)\b/i;
  /** What in a line gives a secret away: the GM's secret words, a run of the Only sentence's own words, or a word that says so. */
  const secretHits = (text, ctx) => {
    const low = ` ${String(text ?? "").toLowerCase()} `;
    const hits = [];
    for (const s of ctx.voice?.secrets ?? []) if (s && low.includes(String(s).toLowerCase())) hits.push(s);
    // Two of the secret's own words, at least one of them a name or a long word: "Luta's ... love", "the buyer"; never two of
    // the plain words any line has ("eyes", "back", "door", "still").
    const own = ctx.secret.words.filter((w) => !GENERIC.has(w) && !BODY.test(w) && new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(low));
    if (own.length >= 2 && own.some((w) => w.length >= 6 || ctx.secret.names.has(w))) hits.push(...own);
    const m = String(text ?? "").match(REVEAL);
    if (m) hits.push(m[0]);
    return [...new Set(hits)];
  };
  const ctxOf = (sections, { name = "", voice = null } = {}) => ({ name, voice: voice ?? { setting: "", use: [], never: [], secrets: [] }, secret: secretWordsOf(sections, name) });
  /**
   * Tells and Heart checked (33C), for the GM to see before they go on a page: short enough, a tell you can see, nothing secret,
   * and none of the words the campaign never uses. Each check says what tripped it.
   * @returns {Array<{id: string, ok: boolean, hits: string[]}>}
   */
  L.checkTellsHeart = ({ tells = "", heart = "" } = {}, sections = {}, opts = {}) => {
    const ctx = ctxOf(sections, opts);
    const both = `${tells} ${heart}`;
    const never = (ctx.voice.never ?? []).filter((w) => new RegExp(`\\b${String(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}s?\\b`, "i").test(both));
    const secret = [...secretHits(tells, ctx), ...secretHits(heart, ctx)];
    return [
      { id: "tellsShort", ok: !!String(tells).trim() && sentences(tells).length <= 2 && countWords(tells) <= 50, hits: [] },
      { id: "heartShort", ok: !!String(heart).trim() && countWords(heart) <= 40, hits: [] },
      { id: "heartTell", ok: BODY.test(String(heart)), hits: [] },
      { id: "noSecret", ok: !secret.length, hits: [...new Set(secret)] },
      { id: "voiceWords", ok: !never.length, hits: never },
      // Each band tells something the one under it did not (0.160.0): Tells past the first look, Heart a giveaway of its own.
      ...(String(opts.glance ?? "").trim() ? [{ id: "tellsFresh", ...freshAgainst(tells, [opts.glance], ctx.name) }] : []),
      { id: "heartFresh", ...freshAgainst(heart, [tells, opts.glance ?? ""], ctx.name) },
      { id: "tellsOpen", ok: !BLURB.test(sentences(tells)[0] ?? ""), hits: [(sentences(tells)[0] ?? "").match(BLURB)?.[0]].filter(Boolean) },
      { id: "stockTell", ok: !stockIn(both).length, hits: stockIn(both) }
    ];
  };
  /** The tells every writer reaches for first (0.160.0): a line with one reads like every other face's. */
  L.STOCK_TELLS = Object.freeze([/\bjaw\s+(?:tightens|clenches|sets|works|hardens)\b/i, /\bsmile\s+(?:never|does not|doesn't)\s+(?:quite\s+)?reach\w*/i,
    /\ba beat (?:too )?late\b/i, /\bknuckles?\s+(?:whiten\w*|go(?:es)? white|turn\w* white|(?:are|is) white)/i, /\bhand\s+drifts\s+to\b/i,
    /\bvoice\s+(?:softens|goes soft|drops)\b/i, /\beyes\s+narrow\b/i, /\bbreath\s+catches\b/i, /\bswallows\s+hard\b/i, /\bcolou?r\s+drains\b/i,
    /\bnever\s+quite\s+meets?\b/i, /\bfor\s+(?:just\s+)?an\s+instant\b/i]);
  const stockIn = (text) => L.STOCK_TELLS.map((re) => String(text ?? "").match(re)?.[0]).filter(Boolean);
  /** "Berghild is a tall jarl with...": a Tells that opens on who they are reads like a page, not like a read. */
  const BLURB = /^(?:[\w'\u00c0-\u024f-]+\s+){1,4}?(?:is|are|was|looks like|seems)\s+(?:a|an|the|one)\s+[\w'\u00c0-\u024f-]+/i;
  /**
   * The things a line keeps from the lines under it: the objects and doings both name, never a name (any word written with a
   * capital), a body word (how a tell shows itself), a feeling or a word any line has.
   */
  const freshAgainst = (line, under, name) => {
    const caps = new Set([line, ...under].flatMap((x) => String(x ?? "").match(/[A-Z][\w'\u00c0-\u024f-]+/g) ?? []).map((w) => w.toLowerCase()));
    const own = new Set(wordsOf(name));
    const below = new Set(under.flatMap((x) => wordsOf(x)));
    const hits = [...new Set(wordsOf(line))].filter((w) => below.has(w) && !caps.has(w) && !own.has(w) && !GENERIC.has(w) && !BODY.test(w) && !NOUN_FEELINGS.has(w) && !FEELING_WORD.test(w));
    return { ok: !hits.length, hits };
  };
  const FEELING_WORD = /^(?:afraid|angry|proud|lonely|grie\w*|fear\w*|lov\w*|hat\w*|guil\w*|asham\w*|wear\w*|tired|bitter\w*|jealous\w*|kind\w*|warm\w*|cold\w*|quiet\w*|calm\w*)$/i;
  /** The lines put right (Save the clean lines): a sentence or clause with a secret dropped, Tells cut to two sentences and 50 words, Heart to 40. */
  L.fixTellsHeart = ({ tells = "", heart = "" } = {}, sections = {}, opts = {}) => {
    const ctx = ctxOf(sections, opts);
    const clean = (list) => list.filter((x) => !secretHits(x, ctx).length);
    let ts = clean(sentences(tells)).slice(0, 2);
    while (ts.length > 1 && countWords(ts.join(" ")) > 50) ts.pop();
    let out = ts.join(" ");
    if (countWords(out) > 50) out = endStop(out.split(/\s+/).slice(0, 50).join(" "));
    // Heart by clause, so "She loves him; her eyes find him" keeps its tell when only the first half spoke a secret.
    const parts = clean(sentences(heart).flatMap((s) => s.split(/;\s*/))).map((x) => x.replace(/[.!?]+$/, "").trim()).filter(Boolean);
    let hs = parts;
    while (hs.length > 1 && countWords(hs.join("; ")) > 40) hs = hs.slice(0, -1);
    let h = hs.length ? endStop(hs.join("; ")) : "";
    if (countWords(h) > 40) h = endStop(h.split(/\s+/).slice(0, 40).join(" "));
    return { tells: firstUpper(out), heart: firstUpper(h) };
  };
  /**
   * Tells and Heart written from what the page already says (33A), in the campaign's voice, never from its secrets: how they
   * look (their own look sentence, else the tone's table), a habit, what the world calls them, what they openly want; and under
   * it all the deepest feeling their Emotions name, with a tell from the tone's table. Three drafts of each, picked by seed.
   * @returns {{tells: string[], heart: string[], read: Array<{from: string, text: string}>, keptOut: string[]}}
   */
  L.draftTellsHeart = (sections = {}, { name = "", tone = "plain", seed = "", tables = null, t = (k) => k, voice = null, people = null, glance = "" } = {}) => {
    const P = pronounsOf(sections, name);
    const lay = layersOf(sections);
    // "Hafbjorn" for Hafbjorn Bearclaw, "Father Lucian" for Father Lucian Petrovich, "Mad Mary" whole.
    const parts = String(name ?? "").split(/\s+/).filter(Boolean);
    const short = /^(?:the|a|an|lady|lord|sir|father|mother|brother|sister|old|mad|baron|baroness|jarl|captain|king|queen|prince|princess|count|countess|master|mistress|doctor|dame)$/i.test(parts[0] ?? "") ? parts.slice(0, 2).join(" ") : parts[0] ?? "";
    const tab = tables ?? L.aspectTables(tone, {}, { t });
    const pick = (list, salt) => (list?.length ? list[seedOf(`${seed}|${salt}`) % list.length] : "");
    const fill = (key, data) => t(key, { name: short, ...P, Pron: firstUpper(P.pron), Poss: firstUpper(P.poss), ...data });
    // Their own look first: "She wears a stained apron" becomes "Cyrus wears a stained apron".
    const ownLook = lay.look ? lay.look.replace(/^(?:He|She|They)\s+/, "").replace(/[.!?]+$/, "") : "";
    // Then what their Tells already say they look like, so a redraft keeps the face it had; the tone's table only after these.
    const nowCue = (sentences(sections?.Tells)[0] ?? "").replace(/[.!?]+$/, "");
    const cue = nowCue && new RegExp(`^${String(short).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s+(.+)$`).exec(nowCue)?.[1];
    // "is a centuries-old vampire with sunken eyes, who spreads her cloak wide" gives "has sunken eyes" and "spreads her cloak wide".
    const isCue = cue && /^(?:is|was)\b/.test(cue) ? cue : "";
    const withCue = [isCue.match(/\bwith\s+(.+?)(?:,|\s+who\b|$)/)?.[1]].find((x) => countWords(x) >= 2);
    const whoCue = isCue.match(/,?\s+who\s+(.+)$/)?.[1];
    const looksAll = [ownLook, cue && !isCue ? cue : "", withCue ? `has ${withCue}` : "", whoCue ?? "", pick(tab.look, "look1"), pick(tab.look, "look2")].filter(Boolean);
    // A look the first look already shows tells nothing new (0.160.0).
    const looks = glance ? looksAll.filter((x) => freshAgainst(x, [glance], name).ok) : looksAll;
    const habits = [pick(tab.habit, "habit1"), pick(tab.habit, "habit2"), pick(tab.habit, "habit3")].filter(Boolean);
    const wants = listItems(sections?.Motivations, /\bwants?\s+(.+)$/i).filter((x) => !/^(?:failing that|if|or|but|unless)\b/i.test(x));
    // "most often feels proud, watchful" as the formula has it, or "shows contempt, hunger" as a GM may write it.
    const feels = listItems(sections?.Emotions, /\b(?:feels?|shows?|displays?|seems?)\s+(.+)$/i);
    const knownText = `${lay.world} ${lay.group?.said ?? ""}`.toLowerCase();
    // "The Hallharn call him", "Father Donavich calls her".
    const many = /^(?:the|his|her|their|its|all|most|many)\b/i.test(lay.group?.who ?? "") || /s$/i.test(lay.group?.who ?? "");
    const known = lay.group ? fill("LOREKEEPER.TH.Call", { calls: many ? "call" : "calls", who: firstUpper(lay.group.who), said: lay.group.said.replace(/[.!?]+$/, "") })
      : lay.world ? fill("LOREKEEPER.TH.Known", { world: lay.world.replace(/[.!?]+$/, "") }) : "";
    const tells = [];
    for (let i = 0; i < 3; i += 1) {
      const fresh = looks.filter((x) => !knownText.includes(x.toLowerCase()));
      const look = fresh[i % Math.max(1, fresh.length)] ?? "", habit = habits[i % Math.max(1, habits.length)] ?? "";
      const want = wants[i % Math.max(1, wants.length)] ?? "";
      const first = i === 1 ? (look ? `${short} ${look}.` : habit ? `${short} ${habit}.` : "")
        : i === 2 ? (habit ? `${short} ${habit}${look ? `, and ${look.replace(/^has\b/, `${P.pron} ${P.s ? "has" : "have"}`)}` : ""}.` : look ? `${short} ${look}.` : "")
        : look && habit ? `${short} ${look} and ${habit}.` : look || habit ? `${short} ${look || habit}.` : "";
      const said = i === 2 && lay.world && lay.group ? fill("LOREKEEPER.TH.Known", { world: lay.world.replace(/[.!?]+$/, "") }) : known;
      const open = want ? fill("LOREKEEPER.TH.Open", { want: want.replace(/[.!?]+$/, "") }) : "";
      let second = said && open ? `${said.replace(/[.!?]+$/, "")}, and ${open.replace(/^\w/, (c) => c.toLowerCase())}` : said || open;
      let line = [first, second].filter(Boolean).map(endStop).join(" ");
      if (countWords(line) > 50) line = [first, said || open].filter(Boolean).map(endStop).join(" ");
      if (countWords(line) > 50) line = endStop(first || said);
      if (line && !tells.includes(line)) tells.push(line);
    }
    const deep = feels.length ? feels[feels.length - 1] : "", surface = feels[0] ?? "";
    const who = personOf(sections, name, people);
    const tellList = (k) => pipes(fill(`LOREKEEPER.TH.Tell.${tone}.${k}`, { who })).filter((x) => !x.startsWith("LOREKEEPER."));
    const tellsAll = who ? [...tellList("who"), ...pipes(fill("LOREKEEPER.TH.Tell.plain.who", { who }))] : [...tellList("any"), ...pipes(fill("LOREKEEPER.TH.Tell.plain.any", {}))];
    // Never a worn tell, nor one the first look or the Tells already use (0.160.0), while any other is left.
    const tellsFresh = tellsAll.filter((x) => !stockIn(x).length && (!glance || freshAgainst(x, [glance], name).ok));
    const tellsOf = tellsFresh.length ? tellsFresh : tellsAll;
    const heart = [];
    for (let i = 0; i < 3 && deep; i += 1) {
      const tell = pick(tellsOf, `tell${i}`).replace(/[.!?]+$/, "");
      // "how afraid she is" reads; "how wistful about the Neverwinter she remembers she is" does not, so a long feeling takes the first shape again.
      const shape = i === 2 && countWords(deep) > 2 ? 1 : i + 1;
      // A feeling named by a noun ("contempt", "a flicker of fear") takes its own shapes: "Izek is contempt" never reads.
      const noun = isNounFeeling(deep);
      const lead = fill(`LOREKEEPER.TH.Heart${noun ? "N" : ""}${noun ? i + 1 : shape}`, { deep, surface: surface && surface !== deep ? surface : noun ? "calm" : "calm" }).replace(/[.!?;]+$/, "");
      const line = endStop(`${lead}; ${tell}`);
      if (!heart.includes(line)) heart.push(line);
    }
    const read = [
      ...(feels.length ? [{ from: "Emotions", text: feels.slice(0, 3).join(", ") }] : []), ...(wants.length ? [{ from: "Motivations", text: wants[0] }] : []),
      ...(lay.world ? [{ from: "World", text: lay.world }] : []), ...(lay.group ? [{ from: "Group", text: `${lay.group.who}: ${lay.group.said}` }] : []),
      ...(ownLook ? [{ from: "Look", text: ownLook }] : []), ...(who ? [{ from: "Who", text: who }] : [])
    ];
    const keptOut = [...(lay.only ? ["only"] : []), ...((voice?.secrets ?? []).filter((s) => JSON.stringify(sections).toLowerCase().includes(String(s).toLowerCase())))];
    return { tells, heart, read, keptOut };
  };
  /** A feeling named by a noun: "a flicker of fear", "contempt", "loneliness"; "proud", "afraid of the dark" are not. */
  const NOUN_FEELINGS = new Set("contempt hunger fear grief love rage envy pride shame guilt hope dread joy sorrow longing despair anger spite scorn awe lust greed jealousy loneliness resentment bitterness ambition devotion loyalty terror horror disgust regret remorse yearning malice hatred hate sadness worry suspicion".split(" "));
  const isNounFeeling = (x) => { const w = String(x ?? "").trim().toLowerCase(); const first = w.split(/\s+/)[0] ?? ""; return /^(?:a|an|the|his|her|their|some|great|deep|quiet|old)\s/.test(w) && !/^(?:deep|quiet|old)ly\b/.test(w) ? !/^(?:the)\s+\w+(?:ed|ing)\b/.test(w) : NOUN_FEELINGS.has(first) || /(?:ness|ment|tion|sion|ity|ence|ance|dom|ship|hood|ism)$/.test(first); };
  /** What Claude is asked (33C): the rules, the campaign's voice, their page with its secret marked, and what changed, if anything. */
  L.claudePrompt = ({ name = "", sections = {}, voice = null, campaign = "", change = "", glance = "", t = (k) => k } = {}) => {
    const page = Object.entries(sections ?? {}).filter(([k, v]) => String(v ?? "").trim() && !["Tells", "Heart"].includes(k)).map(([k, v]) => `${k}: ${String(v).trim()}`).join("\n");
    const lay = layersOf(sections);
    const v = voice ?? { setting: "", use: [], never: [], secrets: [] };
    return [t("LOREKEEPER.TH.Prompt.Head", { name, campaign: campaign || t("LOREKEEPER.TH.Prompt.YourCampaign") }), t("LOREKEEPER.TH.Prompt.Rules"),
      // The ladder (0.160.0): what the first look already says, so the Tells and Heart go past it.
      t("LOREKEEPER.TH.Prompt.Ladder"), ...(String(glance ?? "").trim() ? [t("LOREKEEPER.TH.Prompt.Glance", { glance: String(glance).trim() })] : []),
      t("LOREKEEPER.TH.Prompt.Voice", { setting: v.setting || "-", use: v.use.join(", ") || "-", never: v.never.join(", ") || "-", secrets: [...v.secrets, ...(lay.only ? [lay.only] : [])].join(" / ") || "-" }),
      t("LOREKEEPER.TH.Prompt.Page", { page: page || "-" }),
      ...(String(sections?.Tells ?? "").trim() || String(sections?.Heart ?? "").trim() ? [t("LOREKEEPER.TH.Prompt.Now", { tells: sections.Tells ?? "-", heart: sections.Heart ?? "-" })] : []),
      ...(change ? [t("LOREKEEPER.TH.Prompt.Change", { change })] : []), t("LOREKEEPER.TH.Prompt.Answer")].join("\n\n");
  };
  /** Claude's answer read back: "Tells: ... Heart: ..." lines, or a JSON object with those keys. */
  L.parseTellsAnswer = (text) => {
    const raw = String(text ?? "");
    const tidy = (s) => String(s ?? "").replace(/\*\*/g, "").replace(/^[\s"'“‘]+|[\s"'”’]+$/g, "").replace(/\s+/g, " ").trim();
    const json = raw.match(/\{[\s\S]*\}/);
    if (json) { try { const o = JSON.parse(json[0]); const pickKey = (k) => Object.entries(o).find(([x]) => x.toLowerCase() === k)?.[1]; const src = o.sections ?? o; const g = (k) => Object.entries(src).find(([x]) => x.toLowerCase() === k)?.[1] ?? pickKey(k); if (g("tells") || g("heart")) return { tells: tidy(g("tells")), heart: tidy(g("heart")) }; } catch { /* not JSON: read the lines */ } }
    const part = (k, next) => raw.match(new RegExp(`(?:^|\\n)[\\s*#_-]*${k}[\\s*_]*[:\\-–]\\s*([\\s\\S]*?)(?=\\n[\\s*#_-]*(?:${next})[\\s*_]*[:\\-–]|$)`, "i"))?.[1];
    return { tells: tidy(part("tells", "heart")), heart: tidy(part("heart", "tells")) };
  };
  /**
   * What changed since their Tells and Heart were last written (33B): every What befell line since then (a deed, a tie told, a
   * line from the session notes, a theory judged) and the party learning their secret, each with a new Tells line to offer.
   * The Heart is never guessed: a change says what happened, and the GM rewrites it (with Claude, or by hand) if it moved them.
   * @returns {Array<{id: string, at: number, kind: string, cause: string, tells: string}>}
   */
  L.tellsChanges = (entry, sections = {}, { since = null, t = (k) => k } = {}) => {
    if (!entry || !String(sections?.Tells ?? "").trim()) return [];
    const from = Number(Date.parse(entry.tellsAt ?? "")) || Number(since) || null;
    if (!from) return [];
    const seen = new Set(entry.tellsSeen ?? []);
    const first = sentences(sections.Tells)[0] ?? "";
    const out = [];
    (entry.befell ?? []).forEach((b) => {
      const at = Date.parse(b?.at ?? "");
      const text = String(b?.text ?? "").trim();
      if (!text || !(at > from)) return;
      const id = `befell|${b.at}|${text.slice(0, 60)}`;
      if (seen.has(id)) return;
      out.push({ id, at, kind: "befell", cause: text, tells: [first, endStop(t("LOREKEEPER.TH.Shift.News", { news: text.replace(/[.!?]+$/, "") }))].filter(Boolean).join(" ") });
    });
    const sec = entry.bands?.secret;
    const at = Date.parse(sec?.at ?? "");
    const fact = secretWordsOf(sections).only;
    if (sec && at > from && fact && !seen.has(`secret|${sec.at}`)) {
      const plain = fact.replace(/[.!?]+$/, "").replace(/^(?:He|She|They|It|The|A|An|His|Her|Their)\b/, (w) => w.toLowerCase());
      out.push({ id: `secret|${sec.at}`, at, kind: "secret", cause: t("LOREKEEPER.TH.Shift.SecretOut"), tells: [first, endStop(t("LOREKEEPER.TH.Shift.Secret", { fact: plain }))].filter(Boolean).join(" ") });
    }
    return out.sort((a, b) => a.at - b.at);
  };
  /** Their Tells and Heart saved (from the writer or a change taken): the old pair kept for Step back (ten at most), every change before now seen. */
  /** Step back: the last pair kept put back on the page, and taken off the list. */
  L.stepBackState = (entry) => {
    const list = entry?.tellsHistory ?? [];
    if (!list.length) return null;
    const next = structuredClone(entry);
    const last = next.tellsHistory.pop();
    return { entry: next, sections: { Tells: last.Tells ?? "", Heart: last.Heart ?? "" } };
  };
  L.saveTellsState = (entry, { tells, heart, why = "" }, { now = new Date().toISOString(), old = {}, seenId = null } = {}) => {
    const next = structuredClone(entry ?? {});
    if (String(old.Tells ?? "").trim() || String(old.Heart ?? "").trim()) next.tellsHistory = [...(next.tellsHistory ?? []), { at: now, Tells: old.Tells ?? "", Heart: old.Heart ?? "", why }].slice(-10);
    // One change taken (Use it) marks only itself seen, so another still waiting is not lost; the writer's own Save starts afresh.
    if (seenId) { next.tellsSeen = [...new Set([...(next.tellsSeen ?? []), seenId])]; return { entry: next, sections: { Tells: String(tells ?? "").trim(), Heart: String(heart ?? "").trim() } }; }
    next.tellsAt = now;
    next.tellsSeen = [];
    return { entry: next, sections: { Tells: String(tells ?? "").trim(), Heart: String(heart ?? "").trim() } };
  };

  /** Size Up in a fight: how often each character has read in it (the GM: twice a fight). */
  /** Reads that count toward the limit: those made, less those a fighter saved with Tactical Mind (0.177.0). */
  L.fightReadsOf = (record, combatId, characterKey) => Math.max(0, fightReadsMade(record, combatId, characterKey) - L.fightFreeOf(record, combatId, characterKey));
  const fightReadsMade = (record, combatId, characterKey) => Number(record?.fightReads?.[combatId]?.[characterKey]) || 0;
  /** The roll cards of a character's Size Ups saved by Tactical Mind in a fight (0.177.0). */
  L.fightFreeOf = (record, combatId, characterKey) => (Array.isArray(record?.fightFree?.[combatId]?.[characterKey]) ? record.fightFree[combatId][characterKey].length : 0);
  /**
   * A Size Up saved by Tactical Mind no longer counts toward the fighter's reads this fight: the roll card is kept so it frees one
   * read once. Null when there is nothing to free (already freed, or no counted read left, as a read refused for a foe already read).
   */
  L.freeFightRead = (record, combatId, characterKey, messageId) => {
    if (!combatId || !characterKey || !messageId) return null;
    const list = record?.fightFree?.[combatId]?.[characterKey] ?? [];
    if (list.includes(messageId) || L.fightReadsOf(record, combatId, characterKey) < 1) return null;
    const next = structuredClone(record ?? {});
    next.fightFree = { ...(next.fightFree ?? {}) };
    for (const id of Object.keys(next.fightFree)) if (!next.fightReads?.[id] && id !== combatId) delete next.fightFree[id];
    next.fightFree[combatId] = { ...(next.fightFree[combatId] ?? {}), [characterKey]: [...list, messageId] };
    return next;
  };
  /** How many Second Wind uses a character has spent (dnd5e identifier, Chris's Premades identifier or the name), else null. */
  L.secondWindSpent = (actor) => {
    const item = (actor?.items?.contents ?? actor?.items ?? []).find?.((i) => i?.system?.identifier === "second-wind" || i?.flags?.["chris-premades"]?.info?.identifier === "secondWind" || /^second wind$/i.test(String(i?.name ?? "").trim()));
    const spent = Number(item?.system?.uses?.spent);
    return item && Number.isFinite(spent) ? spent : null;
  };
  /** Who has sized up in a fight (0.167.0): their character keys, in no order. */
  L.fightReadersOf = (record, combatId) => Object.entries(record?.fightReads?.[combatId] ?? {}).filter(([, n]) => Number(n) > 0).map(([k]) => k);
  /**
   * The party limit (0.167.0): once `limit` different characters have sized up in a fight, no one else may.
   * One already among them may read again (their own cap still holds). 0 is no limit.
   */
  L.fightPeopleFull = (record, combatId, characterKey, limit) => {
    const n = Math.max(0, Math.round(Number(limit) || 0));
    if (!n || !combatId) return false;
    const readers = L.fightReadersOf(record, combatId);
    return !readers.includes(characterKey) && readers.length >= n;
  };
  /** One more read in the fight; fights no longer running are dropped. */
  L.countFightRead = (record, combatId, characterKey, { live = null } = {}) => {
    const next = structuredClone(record ?? {});
    const all = next.fightReads ?? {};
    for (const id of Object.keys(all)) if (live && !live.includes(id) && id !== combatId) delete all[id];
    all[combatId] = { ...(all[combatId] ?? {}), [characterKey]: fightReadsMade(next, combatId, characterKey) + 1 };
    next.fightReads = all;
    return next;
  };

  // ---- 1.20.0: reads that answer the moment (the owner's "all", with the fight read set by a creature's mind) ----
  /** A Compose line said of a person with their own pronouns: {Pron} {s} {has} and the rest, as composeRead fills them. */
  const sayOf = (key, { name = "", sections = {}, other = "", seed = "", salt = key, t = (k) => k, extra = {} } = {}) => {
    const P = pronounsOf(sections, name), plural = P.pron === "they", who = readName(name) || name;
    const v = plural ? { s: "", es: "", is: "are", has: "have", does: "do", ies: "y" } : { s: "s", es: "es", is: "is", has: "has", does: "does", ies: "ies" };
    const data = { name: who, Name: firstUpper(who), pron: P.pron, Pron: firstUpper(P.pron), obj: P.obj, poss: P.poss, Poss: firstUpper(P.poss), ps: plural ? "" : "s", pes: plural ? "" : "es", pis: plural ? "are" : "is", other, ...v, ...extra };
    const all = pipes(t(key, data)).filter((x) => !x.startsWith("LOREKEEPER."));
    return all.length ? all[seedOf(`${seed}|${salt}`) % all.length] : "";
  };
  /**
   * What is round a person right now, for a read of someone with their own Tells (1.20.0): someone they care about near, a body,
   * the weather, the hour, the room, in that order. Their wounds, mood and memory are told by their own lines already.
   */
  L.momentNote = ({ name = "", sections = {}, moment = null, seed = "", t = (k) => k } = {}) => {
    const m = moment ?? {};
    const key = m.company === "tie" ? "tie" : m.body ? "body" : m.weather ? m.weather : m.night ? "night" : m.company ?? "";
    return key ? sayOf(`LOREKEEPER.Compose.Now.${key}`, { name, sections, other: m.other ?? "", seed, salt: `now|${key}`, t }) : "";
  };
  /**
   * Written Tells and Heart turn with each look (1.20.0): a band holding more than `size` sentences shows `size` of them, the
   * next ones this reader has not had, by how often they have looked. A hero they warm to sees one more; one they distrust one fewer.
   */
  L.rotateRead = (read, { looks = 0, level = 0, size = 2 } = {}) => {
    if (!read) return read;
    const n = Math.max(1, size + (level >= 1 ? 1 : 0) - (level <= -1 ? 1 : 0));
    const turn = (lines) => {
      const all = (lines ?? []).flatMap((l) => sentences(l)).map((x) => x.trim()).filter(Boolean);
      if (all.length <= n) return lines ?? [];
      const start = (Math.max(0, looks) * n) % all.length;
      return [Array.from({ length: n }, (_, i) => all[(start + i) % all.length]).join(" ")];
    };
    return { ...read, learned: turn(read.learned), secret: turn(read.secret) };
  };
  /** How this face feels about this one hero (1.20.0): their own feeling when they have one, else the party's standing. */
  L.heroLevel = (entry, charId) => (entry?.feelings?.[charId] ? L.feelingOf(entry, charId) : Number(entry?.standing ?? 0) || 0);
  /** A line on how open they are with this hero (1.20.0): from the second band, only when it differs from how they are with the party. */
  L.openLine = (entry, charId, band, { name = "", sections = {}, hero = "", seed = "", t = (k) => k } = {}) => {
    if (!entry || !band || band === "common" || !entry.feelings?.[charId]) return "";
    const mine = L.feelingOf(entry, charId), party = Number(entry.standing ?? 0) || 0;
    if (mine === party) return "";
    return sayOf(`LOREKEEPER.Read.Open.${mine > party ? "more" : "less"}`, { name, sections, seed, salt: `open|${charId}`, t, extra: { hero } });
  };
  /**
   * Who they keep an eye on (1.20.0): of the heroes here, the one this face feels most strongly about, warm or cold, told from the
   * second band. `heroes` are {id, name}; a hero they feel nothing about gives no line.
   */
  L.rememberHeroLine = (entry, heroes = [], band, { name = "", sections = {}, seed = "", t = (k) => k } = {}) => {
    if (!entry || !band || band === "common") return "";
    const felt = (heroes ?? []).filter((h) => entry.feelings?.[h.id]).map((h) => ({ ...h, level: L.feelingOf(entry, h.id) })).filter((h) => h.level !== 0)
      .sort((a, b) => Math.abs(b.level) - Math.abs(a.level));
    const h = felt[0];
    if (!h) return "";
    return sayOf(`LOREKEEPER.Read.Remember.${h.level > 0 ? "warm" : "cold"}`, { name, sections, seed, salt: `remember|${h.id}`, t, extra: { hero: String(h.name ?? "").split(/\s+/)[0] } });
  };
  /**
   * What kind of mind a creature fights with (1.20.0, the owner: set on its intelligence, not only for people): "mindless" (Int 1-2 and no beast,
   * or it cannot be frightened and has Int 4 or less, or undead, a construct, an ooze or a plant with Int 3 or less), "beast" (Int 3-5), "cunning" (6-9), else "person". Null with no sheet.
   */
  L.mindOf = (actor) => {
    const int = Number(actor?.system?.abilities?.int?.value);
    if (!Number.isFinite(int) || int <= 0) return null;
    const ci = actor?.system?.traits?.ci?.value;
    const fearless = ci instanceof Set ? ci.has("frightened") : Array.isArray(ci) ? ci.includes("frightened") : false;
    // A zombie (Int 3) or an ooze is no beast: the dead, the made and the formless with little mind fight without nerve.
    const type = String(actor?.system?.details?.type?.value ?? "").toLowerCase();
    // 1.73.2: a goat, a boar or a bear (Int 1-2) is a beast with a beast's nerve, not a golem: only what cannot be frightened has none.
    if (type.startsWith("beast") && !fearless && int <= 5) return "beast";
    if (int <= 2 || (fearless && int <= 4) || (["undead", "construct", "ooze", "plant"].includes(type) && int <= 3)) return "mindless";
    if (int <= 5) return "beast";
    if (int <= 9) return "cunning";
    return "person";
  };
  /**
   * A fight read's nerve line in the creature's own kind of mind (1.20.0): a person's as before, a beast's instinct, a cunning
   * thing's rough tactics, and for the mindless only that nothing will turn it. A hint for Folk, plainly from Hunters.
   */
  L.fightMindLines = (mind, nerve, band, { seed = "", other = "", t = (k) => k, facts = null, bank = null, turn = 0, say = (x) => x } = {}) => {
    const m = mind ?? "person";
    if (facts && !L.factShown(facts, "nerve", band)) return [];
    const level = !band || band === "common" ? "hint" : "plain";
    const key = m === "mindless" ? `mindless.${level}` : nerve ? `${m}.${nerve}.${level}` : "";
    if (!key) return [];
    // 1.21.0: the campaign's own voice first (data/fight-minds.json: the skald, Van Richten, the sage, Vecna, plain), each read
    // turning to the next line (`turn`, how often this creature has been read this session), so a second look says something new.
    // 1.76.0: a line no person should hear is passed over while there is another.
    let own = Array.isArray(bank?.[key]) ? bank[key] : [];
    if (typeof say.drop === "function") { const ok = own.filter((x) => !say.drop(String(x))); if (ok.length) own = ok; }
    let all = own.map((x) => say(String(x)).replace(/\{other\}/g, other || "its leader")).filter(Boolean);
    if (!all.length && m === "person") return L.fightNerveLines(nerve, band, { seed: `${seed}|${turn}`, other, t, facts });
    if (!all.length) all = pipes(t(`LOREKEEPER.FightMind.${key}`, { other })).filter((x) => !x.startsWith("LOREKEEPER."));
    return all.length ? [all[(seedOf(`${seed}|mind|${m}|${nerve ?? ""}`) + Math.max(0, Number(turn) || 0)) % all.length]] : [];
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/glimpse.js");
