globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Your own voices (0.41.0): a book of creature lore in one writer's style,
// like the Skald's and Van Richten's, installed from a plain-text or JSON
// file. Pure: text in, the book's own shape out (name to aliases, common,
// learned, secret). voices-world.js installs, downloads and warns.
(() => {
  const L = globalThis.Lorekeeper;
  const BANDS = ["common", "learned", "secret"];
  const blank = () => ({ aliases: [], common: [], learned: [], secret: [] });
  const lines = (v) => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]).map((x) => String(x ?? "").replace(/\s+/g, " ").trim()).filter(Boolean);
  const hasLines = (e) => BANDS.some((b) => e[b].length);

  /**
   * A narrator (1.5.0, the owner's "more customizable ... a placeholder as a wandering scholar but the ability to import as
   * well"): the lines that open a whisper by skill and band, the words that say how sure a clue is, the lines for a reveal and
   * for the GM telling the party, and a Size Up's first words. A voice file may carry them beside its creatures; a world whose
   * monster voice is that voice then hears them. Slots: "<skill>.<band>", "tell", "reveal", "frame.<level>", "opening", and "away" (2026-11-27: the first line of the card that tells the table the world moved while they were away).
   */
  const SKILL_WORDS = Object.freeze({ history: "his", arcana: "arc", nature: "nat", religion: "rel", insight: "ins", people: "people", any: "any" });
  const BAND_WORDS = Object.freeze({ folk: "common", common: "common", hunters: "learned", learned: "learned", few: "secret", secret: "secret" });
  const FRAME_WORDS = Object.freeze({ unsure: "low", sure: "mid", certain: "high" });
  L.NARRATION_SLOTS = Object.freeze([...Object.values(SKILL_WORDS).flatMap((k) => BANDS.map((b) => `${k}.${b}`)), "tell", "reveal", "frame.low", "frame.mid", "frame.high", "opening", "away"]);
  /** The words a file names a slot with ("history folk", "unsure", "opening"), or the slot itself, as the slot; null for none. */
  L.narrationSlot = (field) => {
    const f = String(field ?? "").trim().toLowerCase().replace(/\s+/g, " ");
    if (L.NARRATION_SLOTS.includes(f)) return f;
    if (["tell", "reveal", "opening", "away"].includes(f)) return f;
    if (FRAME_WORDS[f]) return `frame.${FRAME_WORDS[f]}`;
    const m = /^([a-z]+)[ .]([a-z]+)$/.exec(f);
    if (m && (SKILL_WORDS[m[1]] || Object.values(SKILL_WORDS).includes(m[1])) && BAND_WORDS[m[2]]) return `${SKILL_WORDS[m[1]] ?? m[1]}.${BAND_WORDS[m[2]]}`;
    return null;
  };
  /** The words a slot is written with in a file: "history folk", "unsure", "opening". */
  L.narrationWords = (slot) => {
    const [a, b] = String(slot).split(".");
    if (a === "frame") return Object.keys(FRAME_WORDS).find((k) => FRAME_WORDS[k] === b);
    if (!b) return a;
    return `${Object.keys(SKILL_WORDS).find((k) => SKILL_WORDS[k] === a)} ${{ common: "folk", learned: "hunters", secret: "few" }[b]}`;
  };
  /** A narration's lines as the language keys a set reads (LOREKEEPER.Voices.<set>.his.common and so on), each "a|b|c". */
  L.narrationKeys = (set, narration = {}) => {
    const out = {};
    for (const [slot, raw] of Object.entries(narration ?? {})) {
      const ls = lines(raw).map((x) => x.replace(/\|/g, "/")); if (!ls.length || !L.NARRATION_SLOTS.includes(slot)) continue;
      const [a, b] = slot.split(".");
      const key = a === "frame" ? `LOREKEEPER.Frames.${set}.${b}` : a === "opening" ? `LOREKEEPER.Openers.${set}.any` : `LOREKEEPER.Voices.${set}.${slot}`;
      out[key] = ls.join("|");
    }
    return out;
  };
  /** A set's narration read back from the language file (the Wandering Scholar's, to start your own from). */
  L.narrationFromLang = (set, localize = (k) => k) => {
    const out = {};
    for (const slot of L.NARRATION_SLOTS) {
      const key = Object.keys(L.narrationKeys(set, { [slot]: "x" }))[0];
      const line = localize(key);
      if (line && line !== key) out[slot] = line.split("|").map((x) => x.trim()).filter(Boolean);
    }
    return out;
  };
  /** The set an installed voice's narration is read under: "own-<id>". */
  L.ownNarratorSet = (id) => `own-${String(id ?? "").replace(/[^a-z0-9-]/gi, "")}`;

  /** A voice's name made safe for a file name: "Old Mother Grisly" is old-mother-grisly. */
  L.voiceId = (name) => String(name ?? "").replace(/[Ææ]/g, "ae").replace(/[Øø]/g, "o").replace(/[Ðð]/g, "d").replace(/[Þþ]/g, "th").replace(/ß/g, "ss")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || voiceHash(name);
  /** A name with no Latin letters ("Ворон") gets an id of its own from its letters, so two such voices never share one (0.49.0). */
  function voiceHash(name) {
    let h = 5381;
    for (const ch of String(name ?? "")) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0;
    return `voice-${h.toString(36)}`;
  }

  /** The line of a file a character offset falls on, counted from 1. */
  const lineAt = (src, offset) => String(src).slice(0, Math.max(0, offset)).split(/\r?\n/).length;
  /** The line a JSON key first appears on, or 0 when it cannot be found. */
  const lineOfKey = (src, key) => { const at = String(src).indexOf(JSON.stringify(String(key))); return at < 0 ? 0 : lineAt(src, at); };

  /** A file's name as a voice's: "the-fens-witch.json" is The Fens Witch. */
  const nameFromFile = L.voiceNameFromFile = (fileName) => String(fileName ?? "").replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").trim().replace(/\b\w/g, (c) => c.toUpperCase()) || "My Voice";

  /**
   * Read a voice file. Plain text (voice:, then creature: blocks of aliases:,
   * common:, learned:, secret: lines, a blank line between) or JSON ({ voice,
   * creatures } or a bare map like the built-in books). Every mistake comes
   * back with its line; a creature with no lines is skipped and named.
   *
   * @returns {{name: string, book: object, problems: Array<{line: number, reason: string}>, skipped: string[]}}
   */
  L.parseVoice = (text, { fileName = "" } = {}) => {
    const src = String(text ?? "");
    const problems = [];
    const book = {};
    const narration = {};
    let name = "";
    if (!src.trim()) return { name: nameFromFile(fileName), book, narration, problems: [{ line: 0, reason: "The file is empty." }], skipped: [] };
    if (src.trim().startsWith("{")) {
      let data = null;
      // A JSON mistake names its line too (0.49.0): read from the position the parser gives, where it gives one.
      try { data = JSON.parse(src); } catch (err) {
        const pos = /position (\d+)/.exec(String(err?.message ?? ""))?.[1];
        const lc = /line (\d+)/.exec(String(err?.message ?? ""))?.[1];
        return { name: nameFromFile(fileName), book, narration, problems: [{ line: lc ? Number(lc) : pos !== undefined ? lineAt(src, Number(pos)) : 0, reason: `Not valid JSON: ${err.message}` }], skipped: [] };
      }
      name = typeof data?.voice === "string" ? data.voice.trim() : "";
      // A narrator's lines (1.5.0), by slot or by the words a text file uses ("history folk").
      for (const [k, v] of Object.entries(data?.narration && typeof data.narration === "object" ? data.narration : {})) {
        const slot = L.narrationSlot(k);
        if (!slot) { problems.push({ line: lineOfKey(src, k), reason: `"${k}" is not a narrator's line: use history, arcana, nature, religion, insight, people or any with folk, hunters or few; or tell, reveal, unsure, sure, certain or opening.` }); continue; }
        narration[slot] = [...(narration[slot] ?? []), ...lines(v)];
      }
      const creatures = data?.creatures && typeof data.creatures === "object" ? data.creatures : Object.fromEntries(Object.entries(data ?? {}).filter(([k]) => k !== "voice" && k !== "narration"));
      for (const [key, e] of Object.entries(creatures)) {
        if (!e || typeof e !== "object" || Array.isArray(e)) { problems.push({ line: lineOfKey(src, key), reason: `"${key}" is not a creature: it needs aliases, common, learned and secret lines.` }); continue; }
        book[key.trim()] = { aliases: lines(e.aliases), common: lines(e.common), learned: lines(e.learned), secret: lines(e.secret) };
      }
    } else {
      const seen = new Set();
      let cur = null;
      src.split(/\r?\n/).forEach((raw, i) => {
        const n = i + 1;
        const line = raw.trim();
        if (!line) { cur = null; return; }
        if (line.startsWith("#")) return;
        const m = /^([a-z][a-z ]*?)\s*:\s*(.*)$/i.exec(line);
        if (!m) { problems.push({ line: n, reason: "Not a line of a voice: each starts voice:, creature:, aliases:, common:, learned: or secret:." }); return; }
        const field = m[1].toLowerCase(), value = m[2].trim();
        if (field === "voice") { name = value; return; }
        // A narrator's line (1.5.0) may stand anywhere: "history folk: ...", "unsure: ...", "opening: ...".
        const slot = BANDS.includes(field) || field === "aliases" || field === "creature" ? null : L.narrationSlot(field);
        if (slot) { if (value) (narration[slot] ??= []).push(value.replace(/\s+/g, " ")); return; }
        if (field === "creature") {
          if (!value) { problems.push({ line: n, reason: "A creature needs its name." }); cur = { sink: true }; return; }
          if (seen.has(L.normName(value))) { problems.push({ line: n, reason: `${value} is in this file twice.` }); cur = { sink: true }; return; }
          seen.add(L.normName(value));
          cur = { key: value, entry: blank() };
          book[value] = cur.entry;
          return;
        }
        if (!["aliases", ...BANDS].includes(field)) { problems.push({ line: n, reason: `No such line as "${m[1]}": use aliases, common, learned or secret, or a narrator's line such as history folk, unsure or opening.` }); return; }
        if (!cur) { problems.push({ line: n, reason: `"${m[1]}" comes before any creature: start with creature: and its name.` }); return; }
        if (cur.sink || !value) return;
        if (field === "aliases") cur.entry.aliases.push(...value.split(",").map((s) => s.trim()).filter(Boolean));
        else cur.entry[field].push(value.replace(/\s+/g, " "));
      });
    }
    const skipped = Object.keys(book).filter((k) => !hasLines(book[k]));
    for (const k of skipped) delete book[k];
    if (!problems.length && !Object.keys(book).length && !Object.keys(narration).length) problems.push({ line: 0, reason: "Nothing to install: no creature in the file has a line yet." });
    return { name: name || nameFromFile(fileName), book, narration, problems, skipped };
  };

  /** A voice in plain text, as it installs back. */
  L.voiceFileText = (name, book = {}, narration = {}) => {
    const one = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
    const parts = [`voice: ${one(name)}`, ""];
    // The narrator's lines first (1.5.0), a slot at a time, each line its own row.
    const told = L.NARRATION_SLOTS.filter((s) => lines(narration?.[s]).length);
    if (told.length) {
      parts.push("# The narrator: how a whisper opens, by skill and band; how sure a clue is; a reveal; the GM telling the party.");
      for (const s of told) for (const l of lines(narration[s])) parts.push(`${L.narrationWords(s)}: ${one(l)}`);
      parts.push("");
    }
    for (const [key, e] of Object.entries(book ?? {})) {
      parts.push(`creature: ${one(key)}`);
      if ((e?.aliases ?? []).length) parts.push(`aliases: ${e.aliases.map(one).join(", ")}`);
      for (const b of BANDS) for (const l of e?.[b] ?? []) parts.push(`${b}: ${one(l)}`);
      parts.push("");
    }
    return parts.join("\n");
  };

  /** Add a file's creatures to a voice (each named creature replaced, the rest kept), or replace the voice with them. */
  L.mergeVoice = (old = {}, add = {}, mode = "add") => {
    if (mode === "replace") return { ...add };
    const names = new Set(Object.keys(add).map(L.normName));
    return { ...Object.fromEntries(Object.entries(old ?? {}).filter(([k]) => !names.has(L.normName(k)))), ...add };
  };

  /** The names a voice has nothing on, by name or alias, numbering ("Wolf (2)") read as the creature, each once. */
  L.missingInVoice = (book = {}, names = []) => {
    const out = [], seen = new Set();
    for (const raw of names ?? []) {
      const n = String(raw ?? "").replace(/\s*\(?\d+\)?\s*$/, "").trim();
      if (!n || seen.has(L.normName(n))) continue;
      seen.add(L.normName(n));
      if (!L.monsterEntry(book, n)) out.push(n);
    }
    return out;
  };

  /** A file of empty entries for creatures a voice lacks, to fill in (or have Claude fill) and install. */
  L.voiceStubs = (name, names = []) => [`voice: ${String(name ?? "").trim()}`, "", ...names.flatMap((n) => [`creature: ${n}`, "common: ", "learned: ", "secret: ", ""])].join("\n");
  /**
   * Whether a voice should have lore for an actor: a creature, or a kind of person ("Guard"); never a person
   * of the world by name (Ireena, King Cenric), who is the Dramatis Personae's, not a monster book's (0.49.0).
   */
  L.voiceWants = (actor) => {
    const type = String(L.personaTypeOf?.(actor) ?? actor?.system?.details?.type?.value ?? "").toLowerCase();
    const humanoid = /humanoid/.test(type);
    return !humanoid || !!L.genericName?.(actor?.name ?? "");
  };

  // ---- A voice from prose (0.59.0). A creature's
  // prose read into the three tiers: headings win (Folk, Hunters, Few, or Common, Learned, Secret), else paragraphs (the
  // first for the folk, the second for hunters, the rest for the few), else one paragraph's sentences (first, middle, last). ----
  const TIER_OF = { folk: "common", common: "common", hunters: "learned", learned: "learned", few: "secret", secret: "secret", secrets: "secret" };
  // "Folk: ...", "**Common:** ...", "### Learned", or a word alone on its line; "Few know that..." is no heading.
  const TIER_LINE = /^\s*(?:(#{1,6})\s*)?(?:\*\*|__)?\s*(folk|common|hunters|learned|few|secrets|secret)\b\s*(:)?\s*(?:\*\*|__)?\s*(:)?\s*(.*)$/i;
  const tierLine = (line) => {
    const m = TIER_LINE.exec(line);
    if (!m) return null;
    const rest = m[5].trim();
    return m[1] || m[3] || m[4] || !rest ? { tier: TIER_OF[m[2].toLowerCase()], rest } : null;
  };
  /** Plain text with its paragraphs kept: a journal page's HTML read as lines and blank lines, headings as their own lines. */
  const proseText = (raw) => {
    let s = String(raw ?? "").replace(/\r/g, "");
    if (/<[a-z][\s\S]*>/i.test(s)) {
      s = s.replace(/<\s*h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, "\n\n$1\n\n").replace(/<\s*br\s*\/?>/gi, "\n").replace(/<\/(?:p|div|li|blockquote)>/gi, "\n\n");
      s = L.decode(s.replace(/<[^>]+>/g, ""));
    }
    return s;
  };
  const clean = (x) => x.replace(/\s+/g, " ").trim();
  const sentences = (x) => clean(x).split(/(?<=[.!?])\s+(?=["'\u201c\u2018(]?[A-Z])/).filter(Boolean);
  /** One creature's prose as { common, learned, secret }, each a list of lines. */
  L.proseTiers = (raw) => {
    const out = { common: [], learned: [], secret: [] };
    const lines = proseText(raw).split("\n");
    if (lines.some((l) => tierLine(l))) {
      let tier = "common", entry = null, tagged = false, plain = 0;
      const end = () => { if (entry && clean(entry.text)) out[entry.tier].push(clean(entry.text)); entry = null; };
      for (const line of lines) {
        const h = tierLine(line);
        if (h) { end(); tier = h.tier; tagged = true; entry = { tier, text: h.rest }; continue; }
        if (!line.trim()) { end(); continue; }
        // Plain paragraphs before any tier word read as paragraphs do (player audit): the first for the folk, then hunters.
        if (!entry && !tagged) { tier = plain === 0 ? "common" : "learned"; plain += 1; }
        if (entry) entry.text += ` ${line}`; else entry = { tier, text: line };
      }
      end();
      return out;
    }
    const paras = proseText(raw).split(/\n\s*\n/).map(clean).filter(Boolean);
    if (paras.length >= 2) { out.common.push(paras[0]); out.learned.push(paras[1]); out.secret.push(...paras.slice(2)); return out; }
    const ss = paras.length ? sentences(paras[0]) : [];
    if (ss.length) out.common.push(ss[0]);
    if (ss.length >= 3) out.learned.push(ss.slice(1, -1).join(" "));
    if (ss.length >= 2) out.secret.push(ss[ss.length - 1]);
    return out;
  };
  /**
   * A book of prose: "voice: Name" first (optional), then a heading per creature ("# Werewolf"; "aliases: a, b" may
   * follow it), each creature's prose read by proseTiers. A heading that is a tier's word belongs to its creature.
   */
  L.proseBook = (raw) => {
    const book = { voice: null, creatures: {} };
    let name = null, body = [];
    const flush = () => {
      if (!name) return;
      const al = body.findIndex((l) => /^\s*aliases\s*:/i.test(l));
      const aliases = al >= 0 ? body[al].replace(/^\s*aliases\s*:/i, "").split(",").map((x) => x.trim()).filter(Boolean) : [];
      book.creatures[name] = { aliases, ...L.proseTiers(body.filter((_, i) => i !== al).join("\n")) };
    };
    for (const line of String(raw ?? "").replace(/\r/g, "").split("\n")) {
      const v = /^\s*voice\s*:\s*(.+)$/i.exec(line);
      if (v && !name && !book.voice) { book.voice = v[1].trim(); continue; }
      const h = /^\s*#{1,2}\s+(.+?)\s*#*\s*$/.exec(line);
      if (h && !TIER_OF[h[1].toLowerCase().replace(/:$/, "")]) { flush(); name = h[1].trim(); body = []; continue; }
      if (name) body.push(line);
    }
    flush();
    return book;
  };
  /** Prose that reads back the same: three paragraphs (or two) when each tier has one line, else a heading on every line. */
  L.tiersToProse = (entry) => {
    if (!entry) return "";
    const c = entry.common ?? [], l = entry.learned ?? [], x = entry.secret ?? [];
    if (c.length === 1 && l.length === 1 && x.length <= 1) return [...c, ...l, ...x].join("\n\n");
    return [["Folk", c], ["Hunters", l], ["Few", x]].filter(([, list]) => list.length).map(([w, list]) => list.map((y) => `${w}: ${y}`).join("\n")).join("\n\n");
  };
  /** A file of prose: creature headings ("# Werewolf") and none of the old form's "creature:" lines. */
  L.looksLikeProse = (text) => { const s = String(text ?? ""); return /^\s*#{1,2}\s+\S/m.test(s) && !/^\s*creature\s*:/im.test(s); };
  const PROSE_WORDS = {
    "LOREKEEPER.ProseInstall.AllEmpty": () => "Every creature here is empty: write something under at least one heading.",
    "LOREKEEPER.ProseInstall.NoHeadings": () => 'No creature found: start each creature with a heading line, like "# Werewolf".',
    "LOREKEEPER.ProseInstall.Empty": (d) => `${d.name} has nothing written yet, so it was left out.`
  };
  /** A voice from prose : its name from a "voice:" line, else the one given; each creature read into its tiers. */
  L.voiceFromProse = (text, { name = "", t = (k, d) => PROSE_WORDS[k]?.(d ?? {}) ?? k } = {}) => {
    const read = L.proseBook(text);
    const book = {}, skipped = [], problems = [];
    // A creature with nothing written is left out and named, not a fault (review): the rest installs.
    for (const [n, e] of Object.entries(read.creatures)) {
      if (![...e.common, ...e.learned, ...e.secret].length) { skipped.push(n); continue; }
      book[n] = e;
    }
    if (!Object.keys(read.creatures).length) problems.push({ line: 0, reason: t("LOREKEEPER.ProseInstall.NoHeadings") });
    else if (!Object.keys(book).length) problems.push({ line: 0, reason: t("LOREKEEPER.ProseInstall.AllEmpty") });
    return { name: read.voice || String(name ?? "").trim(), book, problems, skipped };
  };
  /** The three tiers as they would be read: Folk, Hunters, Few, each with its line(s) or a word that it has none. */
  L.tierPreviewHtml = (tiers, { t = (k) => k } = {}) => `<div class="lk-tiers">${[["common", "LOREKEEPER.Tier.common"], ["learned", "LOREKEEPER.Tier.learned"], ["secret", "LOREKEEPER.Tier.secret"]].map(([b, k]) => {
    const lines = tiers?.[b] ?? [];
    return `<div class="lk-tier${lines.length ? "" : " empty"}"><em>${L.escape(t(k))}</em><span>${lines.length ? lines.map((x) => L.escape(x)).join(" ") : L.escape(t("LOREKEEPER.VoiceWriter.NoLine"))}</span></div>`;
  }).join("")}</div>`;
  /**
   * The writing window's model : this world's creatures and those the voice has written, the scene's
   * first; the chosen one (else the first unwritten) with its prose, its aliases and the example's lines (the sage's).
   */
  /** The key a voice keeps a creature under: its own name, the same name in another case, or a name it has as an alias (review). */
  L.voiceKeyFor = (book, name) => {
    const n = L.normName(name);
    if (!n || !book) return null;
    if (Object.prototype.hasOwnProperty.call(book, name)) return name;
    return Object.keys(book).find((k) => L.normName(k) === n) ?? Object.keys(book).find((k) => (book[k]?.aliases ?? []).some((a) => L.normName(a) === n)) ?? null;
  };
  L.voiceWriterModel = ({ names = [], onScene = [], book = {}, example = () => null, current = null } = {}) => {
    // Each name as the voice keeps it, so one creature is one row (review: "Giant spider" beside "Giant Spider").
    const as = (n) => L.voiceKeyFor(book, n) ?? n;
    const scene = new Set((onScene ?? []).map(as));
    const all = [...new Set([...(names ?? []).map(as), ...Object.keys(book ?? {})])].filter(Boolean);
    current = current ? as(current) : current;
    const byName = (a, b) => a.localeCompare(b);
    const rows = [...all.filter((n) => scene.has(n)).sort(byName), ...all.filter((n) => !scene.has(n)).sort(byName)].map((n) => ({ name: n, onScene: scene.has(n), written: !!book?.[n] }));
    const pick = rows.find((r) => r.name === current)?.name ?? rows.find((r) => !r.written)?.name ?? rows[0]?.name ?? null;
    for (const r of rows) r.on = r.name === pick;
    const e = pick ? book?.[pick] ?? null : null;
    return { rows, written: rows.filter((r) => r.written).length, total: rows.length,
      current: pick ? { name: pick, prose: L.tiersToProse(e), aliases: (e?.aliases ?? []).join(", "), example: example(pick) } : null };
  };
  /** The writing window drawn: the list (Add one of any name), the example, one box of prose, the split below, aliases, Save and Next unwritten. */
  L.voiceWriterHtml = (model, { t = (k) => k, voiceName = "" } = {}) => {
    const e = L.escape;
    const rows = model.rows.map((r) => `<button type="button" class="lk-vw-row${r.on ? " on" : ""}${r.written ? " written" : ""}" data-lk-vw="pick" data-name="${e(r.name)}">${e(r.name)}${r.onScene ? ` <em>${e(t("LOREKEEPER.VoiceWriter.OnScene"))}</em>` : r.written ? ` <em>${e(t("LOREKEEPER.VoiceWriter.Written"))}</em>` : ""}</button>`).join("");
    const c = model.current;
    const main = c ? `<h3>${e(c.name)}</h3>`
      + (c.example ? `<div class="lk-vw-example"><small>${e(t("LOREKEEPER.VoiceWriter.Example"))}</small>${L.tierPreviewHtml(c.example, { t })}</div>` : "")
      + `<textarea data-lk-vw="prose" rows="7" placeholder="${e(t("LOREKEEPER.VoiceWriter.ProseHint"))}">${e(c.prose)}</textarea>`
      + `<div data-lk-vw-preview>${L.tierPreviewHtml(L.proseTiers(c.prose), { t })}</div>`
      + `<label class="lk-vw-aliases">${e(t("LOREKEEPER.VoiceWriter.Aliases"))} <input type="text" data-lk-vw="aliases" value="${e(c.aliases)}" /></label>`
      + `<div class="lk-vw-nav"><button type="button" data-lk-vw="save">${e(t("LOREKEEPER.VoiceWriter.Save"))}</button><button type="button" data-lk-vw="next">${e(t("LOREKEEPER.VoiceWriter.Next"))}</button></div>`
      : `<p class="lk-muted">${e(t("LOREKEEPER.VoiceWriter.Nothing"))}</p>`;
    return `<div class="lk-vw"><header class="lk-vw-head"><b>${e(voiceName)}</b><span class="lk-muted">${e(t("LOREKEEPER.VoiceWriter.Count", { n: model.written, total: model.total }))}</span></header>`
      + `<div class="lk-vw-body"><nav class="lk-vw-list">${rows}<div class="lk-vw-addrow"><input type="text" data-lk-vw="addName" placeholder="${e(t("LOREKEEPER.VoiceWriter.AddHint"))}" /><button type="button" data-lk-vw="add">${e(t("LOREKEEPER.VoiceWriter.Add"))}</button></div></nav>`
      + `<section class="lk-vw-main">${main}</section></div></div>`;
  };
  /** Install from prose drawn : the voice's name, the prose pasted or a file dropped, each creature's split, problems, Install. */
  L.proseInstallHtml = (v, { t = (k) => k, text = "" } = {}) => {
    const e = L.escape;
    const count = Object.keys(v?.book ?? {}).length;
    return `<div class="lk-pi"><label class="lk-pi-name">${e(t("LOREKEEPER.ProseInstall.Name"))} <input type="text" data-lk-pi="name" value="${e(v?.name ?? "")}" /></label>`
      + `<textarea data-lk-pi="text" rows="10" placeholder="${e(t("LOREKEEPER.ProseInstall.Paste"))}">${e(text)}</textarea>`
      + `<label class="lk-pi-drop">${e(t("LOREKEEPER.ProseInstall.Drop"))} <input type="file" data-lk-pi="file" accept=".md,.txt,text/plain,text/markdown" /></label>`
      + `<div class="lk-pi-preview">${L.proseInstallPreview(v, { t })}</div>`
      + `<button type="button" data-lk-pi="install"${count ? "" : " disabled"}>${e(t("LOREKEEPER.ProseInstall.Install", { n: count }))}</button></div>`;
  };
  /** Each creature's split and the problems, redrawn as the GM types. */
  L.proseInstallPreview = (v, { t = (k) => k } = {}) => Object.entries(v?.book ?? {}).map(([n, x]) => `<div class="lk-pi-creature"><b>${L.escape(n)}</b>${L.tierPreviewHtml(x, { t })}</div>`).join("")
    + (v?.skipped ?? []).map((n) => `<p class="lk-pi-problem">${L.escape(t("LOREKEEPER.ProseInstall.Empty", { name: n }))}</p>`).join("")
    + (v?.problems ?? []).map((p) => `<p class="lk-pi-problem">${L.escape(p.reason)}</p>`).join("");
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/voices.js");
