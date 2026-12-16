globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Ask around: a player's character asks the town about a name. Pure: the
// command, the name's face, the band earned, and the once-a-day stamp.
// The world side (glimpse-world.js) rolls and answers.
(() => {
  const L = globalThis.Lorekeeper;
  const DAY_MS = 24 * 60 * 60 * 1000;

  L.ASK_SKILLS = Object.freeze(["inv", "per"]);

  /** "/ask Name", "/ask per Name" or "/ask inv Name"; null for anything else. */
  L.parseAsk = (text) => {
    const m = /^\/ask\s+(?:(inv|per)\s+)?(.+)$/i.exec(String(text ?? "").trim());
    if (!m) return null;
    const name = m[2].replace(/\s+/g, " ").trim();
    return name ? { skill: (m[1] ?? "inv").toLowerCase(), name } : null;
  };

  /**
   * The face a name points at: the shown name, an alias, or, for a face
   * that is not masked, the real name. A masked face's real name is a
   * secret the town does not know.
   */
  L.resolveAsk = (record, name, { chapter = "", viewerId = undefined } = {}) => {
    const n = L.normName(name);
    if (!n) return null;
    const hits = [];
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      if (e.extra) continue;
      // Asked by a player (0.47.1): only a face they can see answers. An unmet one is a name no one knows, the same
      // as a name that does not exist, so /ask neither spoils the prepared cast nor tells which names are real.
      if (viewerId !== undefined && !(L.mayView ? L.mayView(e, viewerId) : L.isPlayerVisible(e))) continue;
      // A masked face answers to its alias alone: its other names are the real person's (0.67.0 review: a rename put the old
      // real name among them).
      const names = [e.name, ...(!e.mask?.masked && Array.isArray(e.aliases) ? e.aliases : [])];
      if (!e.mask?.masked) names.push(e.mask?.realName);
      if (names.some((x) => L.normName(x) === n)) hits.push([key, e]);
    }
    if (!hits.length) return null;
    // Two faces of one name: the current chapter's wins.
    return (chapter && hits.find(([, e]) => (e.chapter ?? "") === chapter))?.[0] ?? hits[0][0];
  };

  /** Investigation and Persuasion read the band straight; a knowledge skill earns one lower. */
  L.askBand = ({ total, skill, dcs = L.DEFAULT_DCS } = {}) => L.earnedBand({ total, skill, natural: L.ASK_SKILLS.includes(skill) ? skill : "inv", dcs }).band;

  /** One ask per character per face per day. */
  L.askFresh = (entry, characterKey, now = Date.now()) => {
    const at = Date.parse(entry?.asked?.[characterKey] ?? "");
    return Number.isFinite(at) && now - at < DAY_MS;
  };
  L.stampAsk = (record, subjectKey, characterKey, at) => {
    const next = structuredClone(record);
    const e = next.subjects?.[subjectKey];
    if (!e) return next;
    e.asked = { ...(e.asked ?? {}), [characterKey]: at };
    return next;
  };

  /**
   * The town told someone everything it had (an ask that reached the Few and found nothing new), and what
   * that asker held then (0.48.0). Kept a day: the GM may give the town more to say.
   */
  L.stampTownOut = (record, subjectKey, held, at) => {
    const next = structuredClone(record);
    const e = next.subjects?.[subjectKey];
    if (e) e.townOut = { held: [...(held ?? [])], at };
    return next;
  };

  /** Every face's told-out mark gone: the GM wrote a ruling or changed a lore page, so the town may know more (review, 0.48.0). */
  L.clearTownOut = (record) => {
    const next = structuredClone(record);
    let changed = false;
    for (const e of Object.values(next?.subjects ?? {})) if (e.townOut) { delete e.townOut; changed = true; }
    return { record: next, changed };
  };

  /**
   * An ask the asker's own screen can answer with no roll at the table (0.48.0): "fresh" when this character
   * asked about the face today, "nothingMore" when the party holds all three tiers, or when someone holding no
   * more than this asker heard the town out today. Otherwise null: roll.
   */
  L.askNoRoll = (record, key, { viewerId = null, characterKey = "", now = Date.now() } = {}) => {
    const entry = record?.subjects?.[key];
    if (!entry) return null;
    if (characterKey && L.askFresh(entry, characterKey, now)) return "fresh";
    const held = L.heldBands(record, key, { viewerId });
    if (L.BANDS.every((b) => held.includes(b))) return "nothingMore";
    const out = entry.townOut;
    const at = Date.parse(out?.at ?? "");
    if (out && Number.isFinite(at) && now - at < DAY_MS && (out.held ?? []).every((b) => held.includes(b))) return "nothingMore";
    return null;
  };

  /** A rumour for a failed ask: a Common line borrowed from another face of the same chapter (else any) the party holds Common on; null when none. */
  L.rumourFor = (record, key, random = Math.random) => {
    const subjects = record?.subjects ?? {};
    const target = subjects[key];
    // Only what the party holds: a tier one player knows privately is theirs to tell (0.47.1).
    const pool = Object.entries(subjects).filter(([k, e]) => k !== key && !e.extra && e.bands?.common?.text?.length && !e.bands.common.privateTo);
    const same = target?.chapter ? pool.filter(([, e]) => (e.chapter ?? "") === target.chapter) : [];
    const from = same.length ? same : pool;
    if (!from.length) return null;
    const [, e] = from[Math.min(from.length - 1, Math.floor(random() * from.length))];
    const lines = e.bands.common.text;
    return { name: e.name, line: lines[Math.min(lines.length - 1, Math.floor(random() * lines.length))] };
  };

  // ---- Rumours to hand out (0.132.0): a few lines the GM gives the table, one of them false. ----
  /** A rumour is short: a whole line when it fits, else its opening sentences up to this length. */
  const RUMOUR_SHORT = 200;
  /**
   * What of a lore line is told as a rumour (0.132.1, found on Raiders: the shortest sentence of "... In the south they sing
   * that the Edgares never lost a field. In the north they sing it differently." was told alone): the whole line when it is
   * short, else its first sentences while they fit, the first one at least. Never a sentence that leans on the one before.
   */
  const rumourOf = (line, split) => {
    const s = String(line ?? "").replace(/\s+/g, " ").trim();
    if (s.length <= RUMOUR_SHORT) return s;
    const parts = split(s).map((x) => String(x ?? "").trim()).filter(Boolean);
    let out = parts[0] ?? s;
    for (const p of parts.slice(1)) { if (`${out} ${p}`.length > RUMOUR_SHORT) break; out = `${out} ${p}`; }
    return out;
  };
  /** A lore line as a rumour tells it: whole when short, else its opening sentences (0.134.0, for the letter too). */
  L.rumourLine = (line) => rumourOf(line, (l) => (typeof L.clueSentences === "function" ? L.clueSentences(l) : [l]));
  /**
   * A line about someone else told as if about `name` (0.132.1): their name in it becomes this one's ("Fyrkat steps between the
   * völv and the blade" of King Cenric reads "Cenric steps between ..."); a line that names no one is told as Of {name}.
   */
  /** A name's own word, past a title: "King Cenric Edgare" is Cenric, "Mother Guhnbarg" Guhnbarg; "" for none. */
  const ownName = (n) => String(n ?? "").split(/\s+/).find((w) => w.length > 2 && !/^(?:king|queen|jarl|lady|lord|sir|mother|father|sister|brother|the|old|young)$/i.test(w)) ?? "";
  /** Whose pronouns a text uses most: "he", "she", or null when neither leads. */
  const pronounOf = (text) => {
    const s = ` ${String(text ?? "").toLowerCase()} `;
    const he = (s.match(/\b(?:he|him|his|himself)\b/g) ?? []).length, she = (s.match(/\b(?:she|her|hers|herself)\b/g) ?? []).length;
    return he > she ? "he" : she > he ? "she" : null;
  };
  /** Whether a borrowed line can be told of someone else: it names whose it is, or opens on a person ("He buys rounds"). */
  const retellable = (line, fromName) => {
    const s = String(line ?? "");
    const named = [String(fromName ?? "").trim(), ownName(fromName)].filter(Boolean).some((n) => s.toLowerCase().includes(n.toLowerCase()));
    return named || /^(?:he|she|they|his|her|their)\b/i.test(s.trim());
  };
  const retell = (line, fromName, name, t) => {
    const s = String(line ?? "");
    const full = String(fromName ?? "").trim(), first = ownName(fromName);
    // Said as people say it, by their own name; a description ("the frightened stranger") whole.
    const target = String(name ?? "").trim(), short = /^[A-Z\u00C0-\u00DE]/.test(target) ? ownName(target) || target : target;
    const re = (n) => new RegExp(`(^|[^A-Za-z\u00C0-\u024F])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[^A-Za-z\u00C0-\u024F])`, "g");
    if (full && re(full).test(s)) return s.replace(re(full), (m, lead) => `${lead}${short}`);
    if (first && re(first).test(s)) return s.replace(re(first), (m, lead) => `${lead}${short}`);
    return t("LOREKEEPER.Rumours.Of", { name: target, line: s });
  };
  /**
   * Rumours to hand out (0.132.0). `keys`: the faces and places nearby; `lore`: key -> its Folk lines from the lore lookup (or its
   * harvested bands, of which only Folk is read), the record's own Folk words added. Gives `n` rumours: `n - falses` true ones,
   * from different nearby faces first and from the same faces again when too few are near (0.132.1: one face on the scene gave
   * one rumour), preferring lines the party does not hold yet, never a Hunters or Few line, masked names masked; and `falses`
   * (one): another face's Folk line told as about one of these (L.rumourFor's, from what the party holds, else one of `decoys`,
   * {name, line} from faces elsewhere: 0.132.1, a new campaign holds nothing and drew no false one). Shuffled, no two alike;
   * nothing at all when no nearby face has Folk lore.
   * @returns {Array<{text: string, true: boolean, key: string|null, line: string|null, about: string, from: string, label: string}>}
   */
  L.drawRumours = (record, { keys = [], lore = {}, n = 3, random = Math.random, t = (k) => k, falses = 1, perKey = 1, decoys = [] } = {}) => {
    const subjects = record?.subjects ?? {};
    const pick = (list) => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
    const mask = (l) => (typeof L.maskLabel === "function" ? L.maskLabel(record, l) : String(l ?? ""));
    const split = (l) => (typeof L.clueSentences === "function" ? L.clueSentences(l) : [l]);
    const near = [...new Set((keys ?? []).filter((k) => subjects[k] && !subjects[k].extra))];
    const used = new Set();
    // Each nearby face's Folk lines, as rumours, none with a sentence its Hunters or Few also say.
    const pools = new Map(near.map((key) => {
      const e = subjects[key];
      const got = lore?.[key];
      const bandOf = (b) => (Array.isArray(got) ? (b === "common" ? got : []) : got?.[b] ?? []);
      const deeper = new Set(["learned", "secret"].flatMap((b) => [...bandOf(b), ...(e.bands?.[b]?.text ?? [])]).flatMap(split).map((l) => L.normName(l)));
      const held = new Set((e.bands?.common && !e.bands.common.privateTo ? e.bands.common.text ?? [] : []).flatMap(split).map((l) => L.normName(l)));
      const seen = new Set();
      const lines = [...bandOf("common"), ...(e.bands?.common?.text ?? [])].map((l) => rumourOf(l, split))
        .filter((l) => { const k = L.normName(l); return l && !split(l).some((s) => deeper.has(L.normName(s))) && !seen.has(k) && seen.add(k); });
      // A line another one already says in full is not told again (0.132.1: a held clue and its whole line were drawn as two).
      const norm = lines.map((l) => L.normName(l));
      const whole = lines.filter((l, i) => !norm.some((o, j) => j !== i && o.length > norm[i].length && o.includes(norm[i])));
      return [key, whole.map((line) => ({ line, held: split(line).every((s) => held.has(L.normName(s))) }))];
    }).filter(([, lines]) => lines.length));
    if (!pools.size) return [];
    const wantTrue = Math.max(1, (Number(n) || 3) - Math.max(0, Number(falses) || 0));
    const out = [];
    const order = [...pools.keys()];
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const rounds = Math.max(1, Number(perKey) || 1, Math.ceil(wantTrue / order.length));
    for (let round = 0; round < rounds && out.length < wantTrue; round++) {
      for (const key of order) {
        if (out.length >= wantTrue) break;
        const left = pools.get(key).filter((x) => !used.has(L.normName(mask(x.line))));
        if (!left.length) continue;
        // New to the party first.
        const fresh = left.filter((x) => !x.held);
        const got = pick(fresh.length ? fresh : left);
        // A line that never names them ("He buys rounds...") is told with whose it is (found live), so a player knows who it is about.
        const shown = subjects[key].name, first = L.normName(ownName(shown) || String(shown ?? "").split(/\s+/)[0] || "");
        const text = first && !L.normName(mask(got.line)).includes(first) ? t("LOREKEEPER.Rumours.Of", { name: mask(shown), line: mask(got.line) }) : mask(got.line);
        used.add(L.normName(mask(got.line)));
        out.push({ text, true: true, key, line: got.line, about: subjects[key].name, from: subjects[key].name, label: t("LOREKEEPER.Rumours.True") });
      }
    }
    // The false ones: another face's Folk line, never one of the nearby faces' own (those would be true), told as about one of them.
    const others = { ...record, subjects: Object.fromEntries(Object.entries(subjects).filter(([k]) => !near.includes(k))) };
    const spare = (decoys ?? []).filter((d) => d?.line && d?.name && !near.includes(d.key));
    // Told of a person nearby, never of a place ("The inn keeps a wagon" would say nothing).
    const people = order.filter((k) => (subjects[k].kind ?? "People") === "People");
    // One line borrowed once: two false ones from it told of two people would give each other away.
    const borrowed = new Set();
    for (let f = 0; f < (people.length ? Math.max(0, Number(falses) || 0) : 0); f++) {
      let made = null;
      for (let tries = 0; tries < 16 && !made; tries++) {
        const target = pick(people);
        const r = L.rumourFor({ ...others, subjects: { ...others.subjects, [target]: subjects[target] } }, target, random) ?? (spare.length ? pick(spare) : null);
        // Never "she" of a king (0.132.1, found on Raiders), nor a line about no one in particular told as theirs.
        const told = r ? rumourOf(r.line, split) : "";
        // Theirs from all their lore, Hunters and Few too: a Folk line may never say "he".
        const got = lore?.[target], deep = Array.isArray(got) ? got : ["common", "learned", "secret"].flatMap((b) => got?.[b] ?? []);
        const theirs = pronounOf([...deep, ...["common", "learned", "secret"].flatMap((b) => subjects[target].bands?.[b]?.text ?? [])].join(" ")), mine = pronounOf(told);
        const fits = !!told && retellable(told, r.name) && !(theirs && mine && theirs !== mine);
        const text = fits ? mask(retell(told, r.name, subjects[target].name, t)) : "";
        if (text && !used.has(L.normName(text)) && !borrowed.has(L.normName(r.line))) made = { text, true: false, key: null, line: null, about: subjects[target].name, from: r.name, borrowed: r.line, label: t("LOREKEEPER.Rumours.False") };
      }
      if (!made) break;
      used.add(L.normName(made.text));
      borrowed.add(L.normName(made.borrowed));
      out.push(made);
    }
    for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  };
  /**
   * Word about the party (Angel's Emporium's word travels, its api.wordHeard): what the town a scene is near has heard of
   * the party's deeds, drawn before the place's own rumours. Each is talk, not lore: `true: false` with no key, so handing
   * one out records nothing learned, and `word: true` so the GM's list and the whisper say what it is. Newest first, at
   * most `max`, no two alike, a name the party has not learned masked. `heard` is the Emporium's rumours as it gives them:
   * {text, actorUuid, actorName, at, heardIn}.
   * @returns {Array<{text: string, true: false, word: true, key: null, line: null, actorUuid: string, about: string, heardIn: string[]}>}
   */
  L.wordRumours = (heard, { record = null, max = 2 } = {}) => {
    const mask = (l) => (record && typeof L.maskLabel === "function" ? L.maskLabel(record, l) : String(l ?? ""));
    const seen = new Set();
    return (Array.isArray(heard) ? heard : [])
      .filter((r) => r && String(r.text ?? "").trim())
      .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0))
      .map((r) => ({ text: mask(String(r.text).trim()), true: false, word: true, key: null, line: null, actorUuid: String(r.actorUuid ?? ""),
        about: String(r.actorName ?? ""), heardIn: (Array.isArray(r.heardIn) ? r.heardIn : []).map(String).filter(Boolean) }))
      .filter((r) => { const k = L.normName(r.text); return !seen.has(k) && seen.add(k); })
      .slice(0, Math.max(0, Number(max) || 0));
  };
  /** "Drifthall", "Drifthall and Ironwood", "Drifthall, Ironwood and Karagos". */
  L.wordPlaces = (places, t = (k, d) => `${d?.list} ${d?.last}`) => {
    const list = (places ?? []).filter(Boolean);
    return list.length > 1 ? t("LOREKEEPER.Rumours.Word.And", { list: list.slice(0, -1).join(", "), last: list.at(-1) }) : String(list[0] ?? "");
  };
  /** The small line under a word rumour: about you (a single listener whose character it is about) or the party, and where it is heard. */
  L.wordNote = (rumour, { you = false, t = (k) => k } = {}) => [
    t(you ? "LOREKEEPER.Rumours.Word.AboutYou" : "LOREKEEPER.Rumours.Word.AboutParty"),
    rumour?.heardIn?.length ? t("LOREKEEPER.Rumours.Word.HeardIn", { places: L.wordPlaces(rumour.heardIn, t) }) : ""
  ].filter(Boolean).join(" ");
  // ---- 0.133.0 (research in downtime): a player asks to research a face or place they know; the GM allows it; then they roll ----
  /** The skills research takes: the four knowledge skills, and Investigation (read straight, as Ask around reads it). */
  L.RESEARCH_SKILLS = Object.freeze(["arc", "his", "nat", "rel", "inv"]);
  /** A request's states, in order: asked, then allowed or refused; an allowed one becomes rolled when its roll is answered. */
  L.RESEARCH_STATES = Object.freeze(["asked", "allowed", "refused", "rolled"]);
  const RESEARCH_MOVES = { asked: ["allowed", "refused"], allowed: ["rolled", "refused"], refused: ["allowed"], rolled: [] };
  const researchOf = (record) => (Array.isArray(record?.research) ? record.research : []);
  const researchId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  /** Settled requests kept, newest last; the open ones are never dropped. */
  L.RESEARCH_KEEP = 50;
  /**
   * A request added to record.research: { id, key, skill, by, byName, characterId, at, state: "asked" }. A player already
   * waiting on one for this face gets that one back (`already`), nothing added. A face the record lacks, an extra, a skill
   * research does not take, or no asker: nothing.
   * @returns {{record: object, id: string|null, already?: boolean}}
   */
  L.addResearch = (record, { key, skill, by = null, byName = "", characterId = null, at = new Date().toISOString(), id = null } = {}) => {
    const e = record?.subjects?.[key];
    if (!e || e.extra || !L.RESEARCH_SKILLS.includes(skill) || !by) return { record, id: null };
    const open = researchOf(record).find((r) => r.by === by && r.key === key && (r.state === "asked" || r.state === "allowed"));
    if (open) return { record, id: open.id, already: true };
    const next = structuredClone(record);
    const list = researchOf(next);
    const settled = list.filter((r) => r.state === "refused" || r.state === "rolled");
    const drop = new Set(settled.slice(0, Math.max(0, settled.length - L.RESEARCH_KEEP + 1)).map((r) => r.id));
    const made = { id: id ?? researchId(), key, skill, by, byName: String(byName ?? "").trim().slice(0, 80), characterId, at, state: "asked" };
    next.research = [...list.filter((r) => !drop.has(r.id)), made];
    return { record: next, id: made.id };
  };
  /** A request moved to a state its present one allows (asked to allowed or refused, allowed to rolled, ...); what a roll found kept with it. */
  L.setResearchState = (record, id, state, { at = new Date().toISOString(), total = null, band = null } = {}) => {
    const r = researchOf(record).find((x) => x.id === id);
    if (!r || !(RESEARCH_MOVES[r.state] ?? []).includes(state)) return record;
    const next = structuredClone(record);
    const n = next.research.find((x) => x.id === id);
    n.state = state;
    n.stateAt = at;
    if (state === "rolled") { n.total = Number.isFinite(Number(total)) && total !== null ? Number(total) : null; n.band = band ?? null; }
    return next;
  };
  /** One request by its id, else null. */
  L.researchById = (record, id) => researchOf(record).find((r) => r.id === id) ?? null;
  /** The requests waiting on the GM (asked), oldest first. */
  L.researchWaiting = (record) => researchOf(record).filter((r) => r.state === "asked");
  /** A player's requests the GM allowed that are still to roll. */
  L.researchAllowedFor = (record, userId) => researchOf(record).filter((r) => r.state === "allowed" && !!userId && r.by === userId);
  /** Whether a player may ask to research this face now: one they may see, with no request of theirs on it waiting. */
  L.researchCanAsk = (record, key, viewerId) => {
    const e = record?.subjects?.[key];
    return !!e && !e.extra && !!viewerId && (L.mayView ? L.mayView(e, viewerId) : L.isPlayerVisible(e))
      && !researchOf(record).some((r) => r.by === viewerId && r.key === key && (r.state === "asked" || r.state === "allowed"));
  };
  /** The request list, newest first: every one for the GM (real names); a player's own only (the name they know). */
  L.researchList = (record, { isGM = false, viewerId = null } = {}) => researchOf(record)
    .filter((r) => isGM || (!!viewerId && r.by === viewerId))
    .map((r) => { const e = record?.subjects?.[r.key]; return { ...r, name: e ? (isGM ? (e.mask?.realName || e.name) : e.name) : "" }; })
    .sort((a, b) => (Date.parse(b.at ?? "") || 0) - (Date.parse(a.at ?? "") || 0));
  /** The research flag a roll carries, else null. */
  L.readResearch = (message) => {
    const f = message?.flags?.[L.ID]?.research;
    return f && typeof f === "object" && f.id ? { id: String(f.id), key: String(f.key ?? ""), characterId: f.characterId ?? null } : null;
  };

  /** The ask-around flag a roll carries, else null. */
  L.readAsk = (message) => {
    const f = message?.flags?.[L.ID]?.askAround;
    return f && typeof f === "object" ? { name: String(f.name ?? ""), characterId: f.characterId ?? null } : null;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/ask.js");
