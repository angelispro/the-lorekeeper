globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The Dramatis Personae page's shape, the Curse of Strahd: Reloaded Profile:
// two parts, seven run-in sections. Pure: the template, filling it from a
// book page's blocks, reading a pasted draft, and merging into a page the GM
// may have edited by hand.
(() => {
  const L = globalThis.Lorekeeper;

  L.PROFILE_PARTS = Object.freeze([
    { heading: "Roleplaying Information", sections: ["Resonance", "Emotions", "Motivations", "Inspirations"] },
    { heading: "Character Information", sections: ["Persona", "Morale", "Relationships"] },
    // The table's own part: what anyone may notice of them (0.113.0, the middle band of an Insight read), what this face counts
    // as a great win or loss, and how it answers the party's treatment.
    // Heart (0.114.0): what a great Insight read finds in them, the feeling under it all and the tell that betrays it.
    { heading: "In Play", sections: ["Tells", "Heart", "Win", "Loss", "Treatment"] }
  ]);
  const SECTIONS = L.PROFILE_PARTS.flatMap((p) => p.sections);
  /** The Reloaded shape's seven: these decide whether a profile is complete; In Play is extra. */
  L.CORE_SECTIONS = Object.freeze(L.PROFILE_PARTS.slice(0, 2).flatMap((p) => p.sections));
  const HEADINGS = L.PROFILE_PARTS.map((p) => p.heading);
  const canon = (word) => SECTIONS.find((s) => s.toLowerCase() === String(word ?? "").trim().toLowerCase()) ?? null;
  const EMPTY = '<span class="lk-empty" data-text="not written yet"></span>';
  // An empty section shows its placeholder through CSS (attr(data-text)); the span holds no text, so a reader sees it as empty.
  const runIn = (name, text) => `<p><strong><em>${name}.</em></strong> ${String(text ?? "").trim() ? L.escape(text) : EMPTY}</p>`;
  // The editor saves a run-in as <em><strong>...</strong></em> and drops the ledger's class, so both shapes are read.
  const runInRe = (name) => new RegExp(`<p[^>]*>\\s*(?:<strong>\\s*<em>|<em>\\s*<strong>)\\s*${name}\\.?\\s*(?:</em>\\s*</strong>|</strong>\\s*</em>)[\\s\\S]*?</p>`, "i");
  const LEDGER = new RegExp(`<p class="lk-ledger">[\\s\\S]*?</p>|<p[^>]*>\\s*${L.LEDGER_MARK}[\\s\\S]*?</p>`);

  // The quote: one line in the face's own voice, the only part the players may see.
  L.PROFILE_QUOTE = "Quote";
  const unquote = (text) => String(text ?? "").trim().replace(/^"/, "").replace(/"$/, "").trim().replace(/^\u201C/, "").replace(/\u201D$/, "").trim();
  const quoteRunIn = (quote) => `<p><strong><em>${L.PROFILE_QUOTE}.</em></strong> \u201C${L.escape(quote)}\u201D</p>`;
  const QUOTE_RE = runInRe(L.PROFILE_QUOTE);

  /**
   * The page as a ledger card: portrait and name, the ledger beneath, the
   * quote as a rule, the two parts side by side, then any notes the GM wrote.
   * The sections stay ordinary run-in paragraphs, so the editor and the
   * readers see them as before.
   */
  L.renderProfile = ({ ledger = "", quote = "", sections = {}, name = "", img = null, notes = "" } = {}) => {
    const parts = ['<div class="lk-dramatis">', headOf(name, img, ledger)];
    if (String(quote ?? "").trim()) parts.push(quoteRunIn(String(quote).trim()));
    parts.push('<div class="lk-dramatis-cols">');
    for (const part of L.PROFILE_PARTS.slice(0, 2)) {
      parts.push('<div class="lk-col">', `<h2>${part.heading}</h2>`);
      for (const s of part.sections) parts.push(runIn(s, sections[s] ?? ""));
      parts.push("</div>");
    }
    parts.push("</div>");
    for (const part of L.PROFILE_PARTS.slice(2)) {
      parts.push('<div class="lk-dramatis-play">', `<h2>${part.heading}</h2>`);
      for (const s of part.sections) parts.push(runIn(s, sections[s] ?? ""));
      parts.push("</div>");
    }
    if (notes) parts.push(`<div class="lk-dramatis-notes">${notes}</div>`);
    parts.push("</div>");
    return parts.join("");
  };

  /** Everything on a page that is neither the ledger, the quote, a run-in nor a part heading: the GM's own notes, headings and lists included. */
  const notesOf = (html) => {
    const names = [L.PROFILE_QUOTE, ...SECTIONS];
    const pieces = [...String(html ?? "").matchAll(/<(p|h[1-6]|ul|ol|blockquote|table|pre)\b[^>]*>[\s\S]*?<\/\1>/g)].map((m) => m[0]);
    return pieces.filter((piece) => !LEDGER.test(piece) && !names.some((n) => runInRe(n).test(piece)) && !HEADINGS.some((h) => new RegExp(`<h2>\\s*${h}\\s*</h2>`, "i").test(piece)) && L.stripTags(piece).trim()).join("");
  };
  /** The run-in sections a page holds, read by their names, whether or not the page has the Profile's shape. */
  const sectionsOf = (blocks) => { const out = {}; for (const b of blocks ?? []) { const n = canon(b.runIn); if (n && !(n in out)) out[n] = b.text; } return out; };
  const HEAD_RE = /<div class="lk-dramatis-head">[\s\S]*?<\/div><\/div>/;
  const headOf = (name, img, ledger) => `<div class="lk-dramatis-head">${img ? `<img class="lk-dramatis-face" src="${L.escape(img)}" alt="" />` : ""}<div class="lk-dramatis-title">${name ? `<h1 class="lk-dramatis-name">${L.escape(name)}</h1>` : ""}${ledger}</div></div>`;

  /** A Dramatis Personae page is complete when all seven sections hold text. */
  /** An artwork or image credit ("Token artwork by Forgotten Adventures."): never a profile's text. */
  L.isCreditLine = (text) => { const s = String(text ?? "").trim(); return !!s && s.length < 160 && /^(token\s+)?(art|artwork|image|illustration|portrait)(\s+credit)?\s*(by|:)|forgotten adventures|^credits?\s*:/i.test(s); };

  /**
   * Every name a face goes by, first seen first: its real name under a mask, the name it shows,
   * its aliases and names, and the names of the actors tied to it. Fill reads a book by these.
   * (Not L.faceNames: scene.js has that, for a scene's tokens.)
   */
  L.allFaceNames = (entry, actors = []) => [...new Set([entry?.mask?.realName, entry?.name, ...(entry?.aliases ?? []), ...(entry?.names ?? []), ...(actors ?? []).map((a) => a?.name)]
    .map((n) => String(n ?? "").trim()).filter(Boolean))];

  /**
   * How a stat block's name is looked for (0.119.0), loosest last: the exact name; the same words in any order, singular
   * ("Dragon, Adult Green", "Bandits"); then a name holding every word, the one with the fewest others ("Adult Green Dragon
   * (2014)"). Each pass picks from a list of {name}.
   */
  L.statBlockPasses = (name) => {
    const words = (x) => L.normName(x).split(/[\s,()\-–]+/).filter((w) => w && !/^(?:a|an|the|of)$/.test(w)).map((w) => (w.length > 3 && /s$/.test(w) && !/ss$/.test(w) ? w.slice(0, -1) : w));
    const n = L.normName(name);
    const want = words(name);
    const same = (x) => { const w = words(x); return w.length === want.length && want.every((v) => w.includes(v)); };
    return [
      { pick: (list) => (list ?? []).find((i) => L.normName(i.name) === n) },
      { pick: (list) => (want.length ? (list ?? []).find((i) => same(i.name)) : undefined) },
      { pick: (list) => (want.length >= 2 ? (list ?? []).map((i) => ({ i, w: words(i.name) })).filter((x) => want.every((v) => x.w.includes(v))).sort((a, b) => a.w.length - b.w.length)[0]?.i : undefined) }
    ];
  };
  /** A face's lore from its book profile (0.118.0), by any of its names: the bands a knowledge roll reads, or null when it has none. */
  L.profileBookLore = (book, names = [], { teller = null } = {}) => {
    const profile = L.profileFor(book, names)?.profile;
    // Told by the campaign's villain (0.187.0): `loreBy.<teller>` holds the same bands in their words; without it, the plain lore.
    const told = teller ? profile?.loreBy?.[teller] : null;
    const lore = told && typeof told === "object" ? told : profile?.lore;
    if (!lore || typeof lore !== "object") return null;
    const band = (b) => (Array.isArray(lore[b]) ? lore[b].map((s) => String(s ?? "").trim()).filter(Boolean) : []);
    const out = { common: band("common"), learned: band("learned"), secret: band("secret") };
    return L.BANDS.some((b) => out[b].length) ? out : null;
  };
  /** The book's profile for a face by any of its names, or null: { name, profile }. */
  const bookIndex = new WeakMap();
  /** 1.85.0: a name without its trailing title ("Smith the Skald", "Hel, Lady of the Dead", "Pip (cook)"), and the title's own words. */
  L.untitled = (name) => {
    const m = /^(.+?)(?:,\s+|\s+(?=the\s)|\s+\()(.+)$/i.exec(String(name ?? "").trim());
    if (!m || /^(?:the|a|an)$/i.test(m[1])) return { short: "", words: [] };
    return { short: L.normName(m[1]), words: L.normName(m[2]).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3) };
  };
  L.profileFor = (book, names = []) => {
    if (!book || typeof book !== "object") return null;
    let byName = bookIndex.get(book);
    if (!byName) {
      byName = new Map();
      for (const [name, p] of Object.entries(book)) for (const n of [name, ...(p?.aliases ?? [])]) if (!byName.has(L.normName(n))) byName.set(L.normName(n), name);
      bookIndex.set(book, byName);
    }
    for (const n of names ?? []) { const hit = byName.get(L.normName(n)); if (hit) return { name: hit, profile: book[hit] }; }
    // 1.85.0 (the owner's titled name read as nobody: the book has it without). One side may carry a title the other leaves out, and
    // only when nothing is left to guess: a title on the table's name must be in the profile's own words, so Smith the Baker is
    // still nobody; a title in the book must be the only one of that first name.
    for (const n of names ?? []) {
      const { short, words } = L.untitled(n), hit = short && byName.get(short);
      if (!hit || !words.length) continue;
      const said = L.normName([...Object.values(book[hit]?.sections ?? {}), book[hit]?.glance ?? ""].join(" ")).split(/[^\p{L}\p{N}]+/u);
      if (words.some((w) => said.includes(w))) return { name: hit, profile: book[hit] };
    }
    for (const n of names ?? []) {
      const plain = L.normName(n);
      if (!plain) continue;
      const hits = Object.keys(book).filter((k) => L.untitled(k).short === plain);
      if (hits.length === 1) return { name: hits[0], profile: book[hits[0]] };
    }
    return null;
  };

  L.profileComplete = (html) => {
    if (!html) return false;
    const sections = L.profileFromBlocks(L.blocks(String(html)));
    return !!sections && L.CORE_SECTIONS.every((k) => String(sections[k] ?? "").trim() && !L.isCreditLine(sections[k]));
  };

  /** The quote from a page's blocks: the Quote run-in's text without its quotation marks, else "". */
  L.quoteFromBlocks = (blocks) => {
    const b = (blocks ?? []).find((x) => String(x.runIn ?? "").trim().toLowerCase() === L.PROFILE_QUOTE.toLowerCase());
    return b ? unquote(b.text) : "";
  };

  /** The seven sections from a page's blocks, or null when the page is not a Profile (no Persona, no Motivations). */
  L.profileFromBlocks = (blocks) => {
    const out = {};
    for (const b of blocks ?? []) {
      const name = canon(b.runIn);
      if (name && !(name in out)) out[name] = b.text;
    }
    if (!("Persona" in out) && !("Motivations" in out)) return null;
    for (const s of SECTIONS) out[s] ??= "";
    return out;
  };

  /**
   * A pasted draft in the Profile shape. The first line is the title when it
   * reads "Profile: Name", "Profile - Name" or carries no period; part
   * headings are skipped; a line opening with a section word and "." or ":"
   * starts that section, which runs to the next section word, part heading
   * or the end. Line endings, tabs and case do not matter.
   */
  L.parseProfilePaste = (text) => {
    const lines = String(text ?? "").replace(/\r\n?/g, "\n").replace(/\t/g, " ").split("\n").map((l) => l.trim());
    const sectionStart = /^([A-Za-z]+)\s*[.:]\s*(.*)$/;
    const isHeading = (l) => HEADINGS.some((h) => h.toLowerCase() === l.toLowerCase());
    let title = null;
    let quote = "";
    const quotes = [];
    const sections = {};
    let current = null;
    let first = true;
    const quoted = /^[\u201C"].*[\u201D"]$/;
    for (const line of lines) {
      if (!line) continue;
      if (isHeading(line)) { current = null; first = false; continue; }
      const m = sectionStart.exec(line);
      if (m && m[1].toLowerCase() === L.PROFILE_QUOTE.toLowerCase()) { if (quote) quotes.push(unquote(m[2])); else quote = unquote(m[2]); current = null; first = false; continue; }
      const name = m ? canon(m[1]) : null;
      if (name) { sections[name] = m[2].trim(); current = name; first = false; continue; }
      // A quoted line is the quote wherever it sits before the sections, even right after a bare title.
      if (!current && quoted.test(line)) { if (quote) quotes.push(unquote(line)); else quote = unquote(line); first = false; continue; }
      if (first) {
        first = false;
        const t = /^Profile\s*[:-]\s*(.+)$/i.exec(line);
        if (t) { title = t[1].trim(); first = true; continue; }
        if (!line.includes(".")) { title = line; first = true; continue; }
      }
      if (current) sections[current] = `${sections[current]} ${line}`.trim();
    }
    return { title, quote, quotes, sections };
  };

  /**
   * A document of many profiles, one after another. A profile opens at a
   * "Profile: Name" line or at a bare title: a line with no period or colon
   * that is not a part heading or a section, standing after a blank line or
   * at the top. "Name (stat block)" names the stat block the face is built on
   * when it has no actor of its own. A "Chapter." line places it in the book.
   * Each profile is then read as a paste. Lines before the first title are
   * dropped: nothing without a name can become a face.
   */
  /** The book shape as JSON: an object keyed by name, or an array of profiles carrying a name. Section words match in any case. */
  const profilesFromJson = (text) => {
    let raw = String(text ?? "").trim();
    // An AI's answer often comes in a code fence, or after a line of its own (0.117.0): the fenced object is read.
    const fenced = /```(?:json)?\s*\n?([\[{][\s\S]*?[\]}])\s*```/i.exec(raw);
    if (fenced) raw = fenced[1].trim();
    if (!/^[\[{]/.test(raw)) return null;
    let data;
    try { data = JSON.parse(raw); } catch { return null; }
    const list = Array.isArray(data) ? data.map((p) => ({ name: p?.name, ...p })) : Object.entries(data ?? {}).map(([name, p]) => ({ name, ...(p ?? {}) }));
    return list.map((p) => {
      const name = String(p.name ?? "").replace(/\s+/g, " ").trim();
      const sections = {};
      for (const [k, v] of Object.entries(p.sections ?? {})) { const c = canon(k); if (c && String(v ?? "").trim()) sections[c] = String(v).trim(); }
      const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
      const qs = (Array.isArray(p.quote) ? p.quote : [p.quote]).map((q) => unquote(str(q) ?? "")).filter(Boolean);
      return { title: name, name, block: str(p.block), chapter: str(p.chapter), quote: qs[0] ?? "", quotes: qs.slice(1), aliases: Array.isArray(p.aliases) ? p.aliases.map(String) : [], sections };
    }).filter((p) => p.name);
  };

  L.parseProfilesText = (text) => {
    const json = profilesFromJson(text);
    if (json) return json;
    const lines = String(text ?? "").replace(/\r\n?/g, "\n").replace(/\t/g, " ").split("\n").map((l) => l.trim());
    const isHeading = (l) => HEADINGS.some((h) => h.toLowerCase() === l.toLowerCase());
    const sectionStart = /^([A-Za-z]+)\s*[.:]\s*(.*)$/;
    const isSection = (l) => { const m = sectionStart.exec(l); return !!m && (!!canon(m[1]) || /^(quote|chapter)$/i.test(m[1])); };
    const profileLine = /^Profile\s*[:-]\s*(.+)$/i;
    const bareTitle = (l, prevBlank) => prevBlank && l.length <= 80 && /^[A-Za-z\u00C0-\u024F]/.test(l) && !/[.:]/.test(l) && !/^[“"]/.test(l) && !isHeading(l) && !isSection(l);
    const chunks = [];
    let prevBlank = true;
    for (const line of lines) {
      const titled = profileLine.test(line) || bareTitle(line, prevBlank);
      if (titled) chunks.push([line]);
      else if (chunks.length && line) chunks.at(-1).push(line);
      prevBlank = !line;
    }
    return chunks.map((chunk) => {
      const title = (profileLine.exec(chunk[0])?.[1] ?? chunk[0]).trim();
      const m = /^(.*?)\s*\(([^()]+)\)\s*$/.exec(title);
      const name = (m ? m[1] : title).replace(/\s+/g, " ").trim();
      const block = m ? m[2].trim() : null;
      let chapter = null;
      const rest = chunk.slice(1).filter((l) => {
        const c = /^Chapter\s*[.:]\s*(.+)$/i.exec(l);
        if (!c) return true;
        chapter = c[1].trim();
        return false;
      });
      const { quote, quotes, sections } = L.parseProfilePaste(["Profile: " + name, ...rest].join("\n"));
      return { title, name, block, chapter, quote, quotes, aliases: [], sections };
    }).filter((p) => p.name);
  };

  /**
   * The page with only the ledger line and the named sections rewritten.
   * Everything else, including paragraphs the GM added, stays as it is. A
   * section the page lacks is appended under its part's heading, which is
   * created at the end when missing; a missing ledger goes on top.
   */
  L.mergeProfile = (html, { ledger, quote, sections = {}, card = null, clearQuote = false } = {}) => {
    let out = String(html ?? "");
    // A page written before the ledger card is rebuilt as one, keeping its sections, quote, ledger and the GM's own paragraphs.
    if (card && !out.includes('class="lk-dramatis"')) {
      const blocks = L.blocks(out);
      const oldLedger = LEDGER.exec(out)?.[0] ?? "";
      out = L.renderProfile({ ledger: typeof ledger === "string" ? ledger : oldLedger, quote: typeof quote === "string" && quote.trim() ? quote.trim() : L.quoteFromBlocks(blocks), sections: sectionsOf(blocks), name: card.name, img: card.img, notes: notesOf(out) });
      ledger = undefined; quote = undefined;
    } else if (card && HEAD_RE.test(out)) {
      // The head follows the face: a reveal or a rename changes the name and the portrait.
      const currentLedger = typeof ledger === "string" ? ledger : (LEDGER.exec(out)?.[0] ?? "");
      out = out.replace(HEAD_RE, () => headOf(card.name, card.img, currentLedger));
      ledger = undefined;
    }
    if (typeof ledger === "string") out = LEDGER.test(out) ? out.replace(LEDGER, () => ledger) : ledger + out;
    // A quote cleared in the Dramatis Personae editor (0.67.0), said in so many words: its line leaves the page. An empty
    // quote alone still means "not given", so a quote typed into the page is never wiped by a resync.
    if (clearQuote && QUOTE_RE.test(out)) out = out.replace(QUOTE_RE, "");
    if (typeof quote === "string" && quote.trim()) {
      const para = quoteRunIn(quote.trim());
      if (QUOTE_RE.test(out)) out = out.replace(QUOTE_RE, () => para);
      else {
        // On a card the quote is the rule above the columns; elsewhere it goes before the first heading.
        const cols = out.indexOf('<div class="lk-dramatis-cols">');
        const at = cols !== -1 ? cols : out.search(/<h2>/);
        out = at === -1 ? out + para : out.slice(0, at) + para + out.slice(at);
      }
    }
    for (const [word, text] of Object.entries(sections)) {
      const name = canon(word);
      if (!name) continue;
      const para = runIn(name, text);
      const re = runInRe(name);
      if (re.test(out)) { out = out.replace(re, () => para); continue; }
      const part = L.PROFILE_PARTS.find((p) => p.sections.includes(name));
      const headingRe = new RegExp(`<h2>\\s*${part.heading}\\s*</h2>`, "i");
      if (!headingRe.test(out)) { out += `<h2>${part.heading}</h2>${para}`; continue; }
      // After the last run-in of this part that precedes the next part heading, else right after the heading.
      const start = out.search(headingRe);
      const nextHeading = out.slice(start + 1).search(/<h2>/);
      const end = nextHeading === -1 ? out.length : start + 1 + nextHeading;
      const chunk = out.slice(start, end);
      out = out.slice(0, start) + chunk + para + out.slice(end);
    }
    return out;
  };
  // ---- The Dramatis Personae editor (0.67.0) ----
  const FACE_KINDS = ["People", "Beasts"];
  const realNameOf = (e) => (e?.mask?.masked ? (e.mask.realName || e.name) : e?.name) || "";
  /**
   * Every character (people and beasts, met or not, extras too) under its chapter, Elsewhere last, found by any of its names;
   * the picked one with its settings and its profile together. `sections` is the picked one's Dramatis page, read by the caller.
   */
  L.dramatisEditorModel = (record, { selected = null, query = "", sections = {}, t = (k) => k } = {}) => {
    const subjects = record?.subjects ?? {};
    const q = L.normName(query);
    const byChapter = new Map();
    for (const [key, e] of Object.entries(subjects)) {
      if (!FACE_KINDS.includes(e?.kind ?? "People")) continue;
      if (q && !L.allFaceNames(e).some((n) => L.normName(n).includes(q))) continue;
      const count = e.met?.count ?? 0;
      const sub = [e.mask?.masked ? t("LOREKEEPER.Dramatis.As", { alias: e.mask.alias ?? "" }) : "", e.extra ? t("LOREKEEPER.Dramatis.ExtraMark") : "",
        count ? t("LOREKEEPER.Dramatis.Met", { count }) : t("LOREKEEPER.Dramatis.NotMet")].filter(Boolean).join(" · ");
      const ch = String(e.chapter ?? "");
      if (!byChapter.has(ch)) byChapter.set(ch, []);
      byChapter.get(ch).push({ key, name: realNameOf(e), sub, extra: !!e.extra, on: key === selected });
    }
    const order = [...[...byChapter.keys()].filter(Boolean).sort(L.chapterSort), ...(byChapter.has("") ? [""] : [])];
    const groups = order.map((ch) => ({ label: ch || t("LOREKEEPER.Faces.Elsewhere"), items: byChapter.get(ch).sort((a, b) => a.name.localeCompare(b.name)) }));
    const e = selected ? subjects[selected] : null;
    if (!e || !FACE_KINDS.includes(e.kind ?? "People")) return { query: String(query ?? ""), groups, face: null };
    const facs = record.factions ?? [], mine = e.factions ?? [];
    const standing = L.standingOf(e), count = e.met?.count ?? 0;
    const face = {
      key: selected, name: realNameOf(e), img: e.mask?.realImg || e.img || null, masked: !!e.mask?.masked, alias: e.mask?.masked ? (e.mask.alias ?? "") : "",
      metWords: count ? t("LOREKEEPER.Dramatis.Met", { count }) : t("LOREKEEPER.Dramatis.NotMet"),
      chapterChoices: [{ value: "", label: t("LOREKEEPER.Faces.Elsewhere"), selected: !e.chapter }, ...L.chaptersOf(record).map((c) => ({ value: c, label: c, selected: c === e.chapter }))],
      kind: e.kind ?? "People", kindChoices: FACE_KINDS.map((k) => ({ value: k, label: t(`LOREKEEPER.Kind.${k}`), selected: k === (e.kind ?? "People") })),
      extra: !!e.extra, standing,
      standingChoices: [-2, -1, 0, 1, 2].map((n) => ({ value: String(n), label: t(`LOREKEEPER.Standing.${L.standingWord(n)}`), selected: n === standing })),
      factions: mine.map((id) => facs.find((f) => f.id === id)).filter(Boolean).map((f) => ({ id: f.id, name: f.name })),
      factionChoices: facs.filter((f) => !mine.includes(f.id)).map((f) => ({ id: f.id, name: f.name })),
      aliases: (e.aliases ?? []).join(", "), note: String(e.gmNote ?? ""), lines: L.quotesOf(e).join("\n"),
      parts: L.PROFILE_PARTS.map((p) => ({ heading: p.heading, sections: p.sections.map((s) => ({ name: s, text: String(sections?.[s] ?? "") })) }))
    };
    return { query: String(query ?? ""), groups, face };
  };
  /** The editor drawn: the list beside, the picked character's settings then its profile; `saved` says what was saved last. */
  L.dramatisEditorHtml = (model, { t = (k) => k, saved = "" } = {}) => {
    const e = (s) => L.escape(String(s ?? ""));
    const list = `<div class="lk-dp-list"><input type="search" class="lk-dp-find" data-lk-dp-find value="${e(model.query)}" placeholder="${e(t("LOREKEEPER.Dramatis.Find"))}" aria-label="${e(t("LOREKEEPER.Dramatis.Find"))}" />`
      + model.groups.map((g) => `<h5>${e(g.label)}</h5>${g.items.map((i) => `<button type="button" class="lk-dp-item${i.on ? " on" : ""}${i.extra ? " extra" : ""}" data-lk="dpPick" data-key="${e(i.key)}"${i.on ? ' aria-current="true"' : ""}><b>${e(i.name)}</b><small>${e(i.sub)}</small></button>`).join("")}`).join("")
      + "</div>";
    const f = model.face;
    if (!f) return `<div class="lk-dp">${list}<div class="lk-dp-face"><p class="lk-muted">${e(t("LOREKEEPER.Dramatis.Pick"))}</p></div></div>`;
    const img = f.img ? `<img class="lk-dp-img" src="${e(f.img)}" alt="" />` : `<span class="lk-dp-img"></span>`;
    return `<div class="lk-dp">${list}<div class="lk-dp-face" data-key="${e(f.key)}">`
      + `<div class="lk-dp-head">${img}<div><b>${e(f.name)}</b><small>${e(f.metWords)}</small></div><span class="lk-dp-acts"><button type="button" data-lk="dpPage">${e(t("LOREKEEPER.Dramatis.Page"))}</button><button type="button" data-lk="dpDossier">${e(t("LOREKEEPER.Dramatis.Dossier"))}</button></span></div>`
      + (saved ? `<p class="lk-dp-saved" role="status">${e(saved)}</p>` : "")
      + L.dramatisFieldsHtml(f, { t }) + "</div></div>";
  };
  /**
   * One character's settings then their profile, each box saved as it is left (1.10.0: shared by the cast window, which
   * keeps the lines on a tab of their own: `lines` off). `act` names the attribute a button's action sits in.
   */
  L.dramatisFieldsHtml = (f, { t = (k) => k, lines = true, act = "data-lk" } = {}) => {
    const e = (s) => L.escape(String(s ?? ""));
    const players = `<small class="lk-set-players">${e(t("LOREKEEPER.Dramatis.PlayersSee"))}</small>`;
    const row = (label, control, see = false) => `<label class="lk-dp-row"><span>${e(t(label))}${see ? players : ""}</span>${control}</label>`;
    const opts = (choices) => choices.map((c) => `<option value="${e(c.value)}"${c.selected ? " selected" : ""}>${e(c.label)}</option>`).join("");
    const mask = f.masked
      ? `<span class="lk-dp-inline"><input type="text" data-lk-dp="alias" value="${e(f.alias)}" aria-label="${e(t("LOREKEEPER.Dramatis.MaskedAs"))}" /><button type="button" ${act}="dpReveal">${e(t("LOREKEEPER.Faces.RevealDots"))}</button><button type="button" ${act}="dpUnmask" title="${e(t("LOREKEEPER.Faces.UnmaskHint"))}">${e(t("LOREKEEPER.Faces.Unmask"))}</button></span>`
      : `<span class="lk-dp-inline"><span class="lk-muted">${e(t("LOREKEEPER.Dramatis.NotMasked"))}</span><button type="button" ${act}="dpMask">${e(t("LOREKEEPER.Faces.Mask"))}</button></span>`;
    const factions = `<div class="lk-dp-row"><span>${e(t("LOREKEEPER.Dramatis.Factions"))}</span><span class="lk-dp-inline lk-dp-chips">`
      + f.factions.map((x) => `<span class="lk-dp-chip">${e(x.name)} <button type="button" class="lk-link-button" ${act}="dpFacRemove" data-id="${e(x.id)}" aria-label="${e(t("LOREKEEPER.FactionsEd.RemoveMember"))}">✕</button></span>`).join("")
      + (f.factionChoices.length ? `<select data-lk-dp-fac aria-label="${e(t("LOREKEEPER.Dramatis.Factions"))}">${f.factionChoices.map((x) => `<option value="${e(x.id)}">${e(x.name)}</option>`).join("")}</select><button type="button" ${act}="dpFacAdd">${e(t("LOREKEEPER.Dramatis.FactionAdd"))}</button>` : "")
      + "</span></div>";
    const settings = [
      row("LOREKEEPER.Dramatis.Name", `<input type="text" data-lk-dp="name" value="${e(f.name)}" />`, !f.masked),
      row("LOREKEEPER.Faces.Chapter", `<select data-lk-dp="chapter">${opts(f.chapterChoices)}</select>`),
      row("LOREKEEPER.Dramatis.Kind", `<select data-lk-dp="kind">${opts(f.kindChoices)}</select>`),
      row("LOREKEEPER.Dramatis.Extra", `<input type="checkbox" data-lk-dp="extra"${f.extra ? " checked" : ""} />`),
      // Not a label (review): a click on the row's words would press Mask, which only Reveal undoes.
      `<div class="lk-dp-row"><span>${e(t("LOREKEEPER.Dramatis.MaskedAs"))}${f.masked ? players : ""}</span>${mask}</div>`,
      row("LOREKEEPER.Dramatis.Standing", `<select data-lk-dp="standing">${opts(f.standingChoices)}</select>`, true),
      factions,
      row("LOREKEEPER.Dramatis.Aliases", `<input type="text" data-lk-dp="aliases" value="${e(f.aliases)}" />`),
      row("LOREKEEPER.Dramatis.Note", `<textarea data-lk-dp="note" rows="2">${e(f.note)}</textarea>`)
    ].join("");
    const profile = (lines ? `<label class="lk-dp-block"><span>${e(t("LOREKEEPER.Dramatis.Lines"))}${players}<small>${e(t("LOREKEEPER.Dramatis.LinesHint"))}</small></span><textarea data-lk-dp="lines" rows="3">${e(f.lines)}</textarea></label>` : "")
      + f.parts.map((p) => `<h5>${e(p.heading)}</h5>${p.sections.map((s) => `<label class="lk-dp-block"><span>${e(s.name)}</span><textarea data-lk-dp="section" data-section="${e(s.name)}" rows="2">${e(s.text)}</textarea></label>`).join("")}`).join("");
    return `<h4>${e(t("LOREKEEPER.Dramatis.Settings"))}</h4>${settings}<h4>${e(t("LOREKEEPER.Dramatis.Profile"))}</h4>${profile}`;
  };
  // ---- Profiles with your AI (0.117.0) ----
  /** The formula as a GM reads it: the quote, then each section, in its at-a-glance words (else its recipe's first sentence). */
  L.aiFormulaRows = (formula) => {
    const shape = Object.values(formula?.output_shape ?? {})[0] ?? {};
    const glance = formula?.at_a_glance ?? {};
    const first = (name, x) => glance[name] ?? String(x ?? "").match(/^[\s\S]*?[.!?](?=\s|$)/)?.[0]?.trim() ?? String(x ?? "").trim();
    return [...(shape.quote ? [{ name: "Quote", how: first("Quote", shape.quote) }] : []), ...Object.entries(shape.sections ?? {}).map(([name, how]) => ({ name, how: first(name, how) }))];
  };
  /**
   * The file a GM hands their own AI (34B): the prompt, the formula and its rules, and as ticked the worked example, the
   * campaign's voice (with what must stay secret) and the faces still owing a profile, by name and chapter.
   */
  L.aiProfileFile = (formula, { example = true, voice = null, campaign = "", faces = [], t = (k) => k } = {}) => {
    const v = voice && (voice.setting || voice.use?.length || voice.never?.length || voice.secrets?.length) ? voice : null;
    const asks = [formula?.prompt ?? "", ...(campaign || v ? [t("LOREKEEPER.AiFile.AskCampaign")] : []), ...(faces.length ? [t("LOREKEEPER.AiFile.AskFaces")] : [t("LOREKEEPER.AiFile.AskNotes")])];
    const out = { $comment: formula?.$comment ?? "", prompt: asks.filter(Boolean).join(" ") };
    if (campaign || v) out.campaign = { ...(campaign ? { name: campaign } : {}), ...(v ? { setting: v.setting || "", words_to_use: [...(v.use ?? [])], words_never: [...(v.never ?? [])], keep_secret: [...(v.secrets ?? [])] } : {}) };
    out.output_shape = formula?.output_shape ?? {};
    out.rules = [...(formula?.rules ?? []), ...(v?.secrets?.length ? [t("LOREKEEPER.AiFile.RuleSecret")] : []), ...(v?.use?.length || v?.never?.length ? [t("LOREKEEPER.AiFile.RuleWords")] : [])];
    if (example && formula?.example) out.example = formula.example;
    if (faces.length) out.write_these = faces.map((f) => ({ name: f.name, ...(f.chapter ? { chapter: f.chapter } : {}) }));
    return out;
  };
  /** The same as text to paste into a chat: the ask on top, then the file. */
  L.aiProfileText = (file) => `${file?.prompt ?? ""}\n\n${JSON.stringify(file ?? {}, null, 2)}`;
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/profile.js");
