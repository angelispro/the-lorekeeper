globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// A campaign pack as a file and as a journal (0.60.0: "A and C"):
// made from this world's own profiles, factions and feuds, persona names and
// voice; read back from a file or from a pack journal's pages, everything odd
// inside left out; installed packs registered like the module's own.
(() => {
  const L = globalThis.Lorekeeper;

  L.PACK_FORMAT = 1;
  L.PACK_PARTS = Object.freeze(["profiles", "factions", "names", "voice"]);
  const DEFAULT_COLOUR = "#d4b25f";
  const COLOUR = /^#[0-9a-f]{6}$/i;
  const SLUG = /^[a-z][a-z0-9-]*$/;
  const str = (v) => (v === null || v === undefined ? "" : String(v)).replace(/\s+/g, " ").trim();
  const strs = (list) => (Array.isArray(list) ? list : []).map(str).filter(Boolean);
  // "auto" and "none" are the campaign setting's own words (review): a pack never takes them.
  const RESERVED = ["auto", "none"];
  const idFor = (title) => { const s = L.slug(title); return !s ? "" : /^[a-z]/.test(s) && !RESERVED.includes(s) ? s : `pack-${s}`; };
  const kinds = () => L.PERSONA_NAME_KINDS ?? ["humanoid", "fiend", "celestial", "fey", "giant", "dragon", "default"];

  /** A faction as a pack carries it: no id, no reveal state. */
  const cleanFaction = (f) => ({ name: str(f?.name), colour: COLOUR.test(str(f?.colour)) ? str(f.colour).toLowerCase() : DEFAULT_COLOUR, aliases: strs(f?.aliases), about: str(f?.about) });
  const cleanFactions = (list) => {
    const seen = new Set();
    return (Array.isArray(list) ? list : []).map(cleanFaction).filter((f) => f.name && !seen.has(L.normName(f.name)) && seen.add(L.normName(f.name)));
  };
  /** Feuds by faction name: both named in the pack, a kind the module knows, one a pair. */
  const cleanFeuds = (list, factions) => {
    const names = new Map(factions.map((f) => [L.normName(f.name), f.name]));
    const kindsOk = L.FEUD_KINDS ?? ["enemy", "rival", "ally", "sworn"];
    const pairs = new Set();
    const out = [];
    for (const f of Array.isArray(list) ? list : []) {
      const a = names.get(L.normName(f?.a)), b = names.get(L.normName(f?.b)), bond = str(f?.bond).toLowerCase();
      if (!a || !b || a === b || !kindsOk.includes(bond)) continue;
      const pair = [a, b].sort().join("\u0000");
      if (pairs.has(pair)) continue;
      pairs.add(pair);
      out.push({ a, b, bond, label: str(f?.label) });
    }
    return out;
  };
  /** Persona names as the world setting keeps them: added or only these, the kinds the module knows. */
  const cleanNames = (n) => {
    if (!n || typeof n !== "object") return null;
    const out = { mode: n.mode === "only" ? "only" : "add", kinds: {} };
    for (const k of kinds()) {
      const v = n.kinds?.[k];
      if (!v) continue;
      const first = strs(v.first), epithet = strs(v.epithet);
      if (first.length || epithet.length) out.kinds[k] = { first, epithet };
    }
    return Object.keys(out.kinds).length ? out : null;
  };
  /** A voice: one of the module's by its name, or the GM's own with its book. */
  const cleanVoice = (v) => {
    if (typeof v === "string") return (L.MODULE_VOICES ?? ["sage", "skald", "vanrichten"]).includes(v) ? v : null;
    if (!v || typeof v !== "object" || !str(v.name)) return null;
    const book = {};
    for (const [name, e] of Object.entries(v.book ?? {})) {
      const n = str(name);
      if (!n || !e || typeof e !== "object") continue;
      const entry = { aliases: strs(e.aliases), common: strs(e.common), learned: strs(e.learned), secret: strs(e.secret) };
      if (entry.common.length || entry.learned.length || entry.secret.length) book[n] = entry;
    }
    return Object.keys(book).length ? { name: str(v.name), book } : null;
  };
  /** Profiles in the book's shape, through the profile reader so a section word is one the module knows. */
  const cleanProfiles = (p) => {
    if (!p || typeof p !== "object" || Array.isArray(p)) return null;
    const out = {};
    for (const x of L.parseProfilesText(JSON.stringify(p))) {
      if (!Object.keys(x.sections ?? {}).length && !x.quote) continue;
      out[x.name] = { ...(x.chapter ? { chapter: x.chapter } : {}), quote: x.quote ?? "", aliases: x.aliases ?? [], sections: x.sections ?? {} };
    }
    return Object.keys(out).length ? out : null;
  };

  /**
   * A pack made from this world (A): only the parts ticked. `record` gives the factions (a rehearsal's left out) and the
   * feuds by their factions' names; `voice` is one of the module's by name or { name, book } for the GM's own.
   */
  L.packFromWorld = ({ title = "", parts = [], profiles = null, record = {}, names = null, voice = null, personas = "default", factionRolls = "on" } = {}) => {
    const has = (p) => parts.includes(p);
    const real = (record?.factions ?? []).filter((f) => !f.rehearsal);
    const factions = has("factions") ? cleanFactions(real) : [];
    const byId = new Map(real.map((f) => [f.id, f.name]));
    const feuds = has("factions") ? cleanFeuds((record?.feuds ?? []).map((f) => ({ a: byId.get(f.a), b: byId.get(f.b), bond: f.bond, label: f.label })), factions) : [];
    const t = str(title);
    // No words to be found by (review): a pack named for this world would clash with the book's own pack; it is chosen, or given words.
    return { lorekeeperPack: L.PACK_FORMAT, id: idFor(t), title: t, match: [], personas: str(personas) || "default", factionRolls: factionRolls === "off" ? "off" : "on",
      profiles: has("profiles") ? cleanProfiles(profiles) : null, factions, feuds, names: has("names") ? cleanNames(names) : null, voice: has("voice") ? cleanVoice(voice) : null };
  };

  /** What a pack holds, for the install question and Settings. */
  L.packHolds = (pack) => ({
    profiles: Object.keys(pack?.profiles ?? {}).length, factions: (pack?.factions ?? []).length, feuds: (pack?.feuds ?? []).length,
    names: Object.values(pack?.names?.kinds ?? {}).reduce((n, k) => n + k.first.length + k.epithet.length, 0),
    voice: typeof pack?.voice === "string" ? pack.voice : pack?.voice?.name ?? null, creatures: Object.keys(pack?.voice?.book ?? {}).length
  });

  /** A pack file read (A): the pack with anything odd inside left out, and what it holds; or the problem's key. */
  L.packFromFile = (text) => {
    let data;
    try { data = JSON.parse(String(text ?? "")); } catch { return { problemKey: "LOREKEEPER.PackFile.NotJson", problem: true }; }
    if (!data || typeof data !== "object" || !("lorekeeperPack" in data)) return { problemKey: "LOREKEEPER.PackFile.NotPack", problem: true };
    if (!(Number(data.lorekeeperPack) >= 1) || Number(data.lorekeeperPack) > L.PACK_FORMAT) return { problemKey: "LOREKEEPER.PackFile.Newer", problem: true };
    const title = str(data.title);
    if (!title) return { problemKey: "LOREKEEPER.PackFile.NoTitle", problem: true };
    const factions = cleanFactions(data.factions);
    const pack = { lorekeeperPack: L.PACK_FORMAT, id: SLUG.test(str(data.id)) && !RESERVED.includes(str(data.id)) ? str(data.id) : idFor(title), title, match: strs(data.match).map((w) => w.toLowerCase()),
      personas: SLUG.test(str(data.personas)) ? str(data.personas) : "default", factionRolls: data.factionRolls === "off" ? "off" : "on",
      profiles: cleanProfiles(data.profiles), factions, feuds: cleanFeuds(data.feuds, factions), names: cleanNames(data.names), voice: cleanVoice(data.voice) };
    if (!pack.id) return { problemKey: "LOREKEEPER.PackFile.NoTitle", problem: true };
    return { pack, holds: L.packHolds(pack) };
  };

  // ---- The pack journal (C): a page a part, in the forms the guide teaches. ----
  const KIND_HEADINGS = { humanoid: "People", fiend: "Fiends", celestial: "Celestials", fey: "Fey", giant: "Giants", dragon: "Dragons", default: "Everyone else" };
  const lines = (list) => list.filter((l) => l !== null && l !== undefined && String(l).trim()).map((l) => `<p>${L.escape(l)}</p>`).join("");
  /** Factions as lines: Faction:, Colour:, Also:, the line about it; then a Feud: line a feud. */
  L.factionsToText = ({ factions = [], feuds = [] } = {}) => [
    ...factions.flatMap((f) => [`Faction: ${f.name}`, `Colour: ${f.colour}`, f.aliases?.length ? `Also: ${f.aliases.join(", ")}` : null, f.about || null]),
    ...feuds.map((f) => `Feud: ${f.a} / ${f.b}: ${f.bond}.${f.label ? ` ${f.label}` : ""}`)].filter((x) => x !== null);
  /** The Factions page read back; a line it cannot read is returned as a problem. */
  L.parseFactionsText = (text) => {
    const factions = [], rawFeuds = [], problems = [];
    let cur = null;
    for (const raw of String(text ?? "").split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      let m;
      if ((m = /^Faction\s*:\s*(.+)$/i.exec(line))) { cur = { name: m[1].trim(), colour: DEFAULT_COLOUR, aliases: [], about: "" }; factions.push(cur); continue; }
      if ((m = /^Feud\s*:\s*(.+?)\s*\/\s*(.+?)\s*:\s*([a-z]+)\s*\.?\s*(.*)$/i.exec(line))) {
        if (!(L.FEUD_KINDS ?? []).includes(m[3].toLowerCase())) { problems.push(line); continue; }
        rawFeuds.push({ a: m[1], b: m[2], bond: m[3].toLowerCase(), label: m[4], line });
        continue;
      }
      if (/^Feud\s*:/i.test(line) || !cur) { problems.push(line); continue; }
      if ((m = /^Colou?r\s*:\s*(.+)$/i.exec(line))) { cur.colour = m[1].trim(); continue; }
      if ((m = /^Also\s*:\s*(.+)$/i.exec(line))) { cur.aliases.push(...m[1].split(",").map((x) => x.trim()).filter(Boolean)); continue; }
      cur.about = cur.about ? `${cur.about} ${line}` : line;
    }
    const clean = cleanFactions(factions);
    const feuds = cleanFeuds(rawFeuds, clean);
    for (const f of rawFeuds) if (!feuds.some((x) => x.label === str(f.label) && L.normName(x.a) === L.normName(f.a) && L.normName(x.b) === L.normName(f.b))) problems.push(f.line);
    return { factions: clean, feuds, problems };
  };
  /** Persona names as the one list: a mode line, then a heading a kind with first: and epithets: lines. */
  L.namesToText = (names) => (!names ? [] : [`mode: ${names.mode}`, ...Object.entries(names.kinds ?? {}).flatMap(([k, v]) => [`## ${KIND_HEADINGS[k] ?? k}`, v.first.length ? `first: ${v.first.join(", ")}` : null, v.epithet.length ? `epithets: ${v.epithet.join(", ")}` : null])].filter(Boolean));
  /** A voice as prose, every line with its tier's word so it reads back the same. */
  L.voiceToText = (voice) => (!voice || typeof voice !== "object" ? [] : [`voice: ${voice.name}`, ...Object.entries(voice.book ?? {}).flatMap(([n, e]) => [`# ${n}`, e.aliases?.length ? `aliases: ${e.aliases.join(", ")}` : null,
    ...e.common.map((x) => `Folk: ${x}`), ...e.learned.map((x) => `Hunters: ${x}`), ...e.secret.map((x) => `Few: ${x}`)])].filter(Boolean));
  /** Profiles in the guide's form, an Also: line for a profile's other names. */
  L.profilesToText = (profiles) => Object.entries(profiles ?? {}).flatMap(([name, p]) => [`Profile: ${name}`, p.aliases?.length ? `Also: ${p.aliases.join(", ")}` : null, p.chapter ? `Chapter: ${p.chapter}` : null,
    p.quote ? `"${p.quote}"` : null, ...Object.entries(p.sections ?? {}).map(([s, v]) => `${s}. ${v}`)]).filter(Boolean);

  /** The journal's pages (C): about, profiles, factions, names, voice; each opened by a hint in square brackets. */
  L.packJournalPages = (pack, { t = (k) => k } = {}) => {
    const hint = (part) => `[${t(`LOREKEEPER.PackFile.Hint.${part}`)}]`;
    const voiceWord = typeof pack?.voice === "string" ? pack.voice : "";
    return [
      { part: "about", name: t("LOREKEEPER.PackFile.Page.about"), html: lines([hint("about"), `Pack: ${pack?.title ?? ""}`, `Words: ${(pack?.match ?? []).join(", ")}`, voiceWord ? `Voice: ${voiceWord}` : null, `Names from: ${pack?.personas ?? "default"}`, `Rolls teach factions: ${pack?.factionRolls ?? "on"}`]) },
      { part: "profiles", name: t("LOREKEEPER.PackFile.Part.profiles"), html: lines([hint("profiles"), ...L.profilesToText(pack?.profiles)]) },
      { part: "factions", name: t("LOREKEEPER.PackFile.Part.factions"), html: lines([hint("factions"), ...L.factionsToText(pack ?? {})]) },
      { part: "names", name: t("LOREKEEPER.PackFile.Part.names"), html: lines([hint("names"), ...L.namesToText(pack?.names)]) },
      { part: "voice", name: t("LOREKEEPER.PackFile.Part.voice"), html: lines([hint("voice"), ...L.voiceToText(pack?.voice)]) }
    ];
  };
  /** A page's lines: a heading as a # line, a hint in square brackets left out. */
  const pageLines = (html) => L.blocks(html ?? "").map((b) => (b.kind === "heading" ? `# ${b.text}` : b.runIn ? `${b.runIn}. ${b.text}` : b.text)).map((l) => String(l ?? "").trim()).filter((l) => l && !/^\[[^[\]]*\]$/.test(l));
  /** A pack read back from its journal's pages (C); the lines it could not read are the problems. */
  L.packFromJournal = (pages, { title = "" } = {}) => {
    const of = (part) => pageLines((pages ?? []).find((p) => p.part === part)?.html);
    const problems = [];
    const about = Object.fromEntries(of("about").map((l) => /^([A-Za-z ]+?)\s*:\s*(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1].toLowerCase(), m[2].trim()]));
    const t = str(about.pack) || str(title);
    // Profiles: an Also: line taken out before the profile reader sees the rest.
    const aliases = {};
    let who = null;
    const profileLines = of("profiles").filter((l) => {
      const p = /^Profile\s*[:-]\s*(.+)$/i.exec(l);
      if (p) { who = p[1].replace(/\s*\([^()]*\)\s*$/, "").trim(); return true; }
      const a = /^Also\s*:\s*(.+)$/i.exec(l);
      if (a && who) { (aliases[who] ??= []).push(...a[1].split(",").map((x) => x.trim()).filter(Boolean)); return false; }
      return true;
    });
    const read = L.parseProfilesText(profileLines.join("\n"));
    const profiles = Object.fromEntries(read.map((p) => [p.name, { ...(p.chapter ? { chapter: p.chapter } : {}), quote: p.quote ?? "", aliases: aliases[p.name] ?? [], sections: p.sections ?? {} }]));
    const fac = L.parseFactionsText(of("factions").join("\n"));
    problems.push(...fac.problems);
    const nameLines = of("names");
    const mode = nameLines.map((l) => /^mode\s*:\s*(add|only)\s*$/i.exec(l)).find(Boolean)?.[1]?.toLowerCase() ?? "add";
    const names = cleanNames({ mode, kinds: L.parsePersonaNames(nameLines.filter((l) => !/^mode\s*:/i.test(l)).join("\n")) });
    const voiceLines = of("voice");
    const prose = voiceLines.length ? L.voiceFromProse(voiceLines.join("\n"), { name: t }) : null;
    const voice = prose && Object.keys(prose.book ?? {}).length ? cleanVoice({ name: prose.name || t, book: prose.book }) : cleanVoice(about.voice ?? null);
    const words = strs(String(about.words ?? "").split(",")).map((w) => w.toLowerCase());
    const pack = { lorekeeperPack: L.PACK_FORMAT, id: idFor(t), title: t, match: words, personas: SLUG.test(str(about["names from"])) ? str(about["names from"]) : "default",
      factionRolls: /^off$/i.test(str(about["rolls teach factions"])) ? "off" : "on", profiles: cleanProfiles(profiles), factions: fac.factions, feuds: fac.feuds, names, voice };
    return { pack, problems };
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/packs.js");
