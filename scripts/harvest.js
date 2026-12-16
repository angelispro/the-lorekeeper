globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// A page's text split into the three bands a knowledge roll can earn. The
// split is a heuristic over headings (real ones and the Strahd import's
// run-in titles), read-aloud boxes and secret blocks; a GM ruling replaces
// it for any subject where it reads wrong (rulings.js).
(() => {
  const L = globalThis.Lorekeeper;

  const words = (list) => list.map((s) => s.toLowerCase());
  /**
   * Where a heading sends the text under it. `drop` is GM craft that is never
   * lore (how to play the NPC, which movies to channel). Anything not listed
   * keeps the band it is in: Learned until the first Secret heading, Secret
   * after it. See the spec's Refinements section for where each word came from.
   */
  L.HEADING_BANDS = Object.freeze({
    drop: words(["Inspirations", "Inspiration", "Resonance", "Emotions", "Balancing", "Enemies", "How this page reads"]),
    common: words(["Persona"]),
    learned: words(["Relationships", "Morale", "Location", "Legend", "Lore", "Background", "Description", "Appearance"]),
    secret: words(["Motivations", "Secrets", "Secret", "Tactics", "Treasure", "Lair", "Lair Actions", "Developments", "Development",
      "Aftermath", "Progression", "Encounter Ideas", "Encounter Idea", "Plot Tracker", "Statistics", "GM Notes", "DM Notes",
      "Behind the Scenes", "What's Really Going On", "Truth", "The Truth", "Running", "Running the Encounter", "Roleplaying", "Hooks"])
  });

  const headingKey = (text) => L.normName(text).replace(/[.:;,!?]+$/, "").trim();

  /**
   * @param {string} text  a heading's text
   * @param {string[]} [extraSecret]  the GM's own GM-only headings, lowercased
   * @returns {"drop"|"common"|"learned"|"secret"|null}
   */
  L.headingBand = (text, extraSecret = []) => {
    const key = headingKey(text);
    if (!key) return null;
    for (const band of ["drop", "common", "learned", "secret"]) if (L.HEADING_BANDS[band].includes(key)) return band;
    if (extraSecret.map((s) => headingKey(s)).includes(key)) return "secret";
    return null;
  };

  const STAT_LEAD = /^(Armor Class|Hit Points|Speed|Challenge|Saving Throws|Skills|Senses|Languages|Damage|Condition|Proficiency Bonus)\b/i;
  const ABILITY = /^(STR|DEX|CON|INT|WIS|CHA)\b/;
  const NUMBERS_ONLY = /^[\d\s()+\-–d,./%]+$/;
  /** A statblock line, never lore: it is dropped whole. */
  L.isStatNoise = (text) => {
    const t = String(text ?? "").trim();
    return !t || STAT_LEAD.test(t) || ABILITY.test(t) || NUMBERS_ONLY.test(t);
  };

  const GM_NUMBER = /\bDC\s*\d+|\b\d+\s+hit points|\bAC\s*\d+|\bCR\s*\d+/i;
  /**
   * Prose kept, numbers the party could not know gone: first any parenthetical
   * carrying one, then any whole sentence still carrying one.
   */
  L.cutGmNumbers = (text) => {
    let t = String(text ?? "").replace(/\s*\(([^()]*)\)/g, (m, inner) => (GM_NUMBER.test(inner) ? "" : m));
    const sentences = t.match(/[^.!?]+[.!?]+["”’)]*\s*|[^.!?]+$/g) ?? [t];
    t = sentences.filter((s) => !GM_NUMBER.test(s)).join("");
    return t.replace(/\s+/g, " ").trim();
  };

  /**
   * Every block of a page in order, with the band it lands in and why (0.60.0: "Show how it reads"):
   * `why` is first (the first paragraph, what anyone knows), carried (where the page already was), heading (under a
   * heading the band table names), readAloud, secretBlock, drop (under a heading that is never lore), stat (a
   * statblock line) or numbers (nothing left once the numbers the party could not know are cut). `kept` is what a
   * roll reads: empty when nothing is. The harvest below is these marks' kept lines, so the two never disagree.
   * @param {string} html
   * @param {{extraSecret?: string[]}} [options]
   * @returns {Array<{kind: "heading"|"para", text: string, band: string|null, why?: string, kept?: string, runIn?: string|null}>}
   */
  const PLACEHOLDER = /^\[[^[\]]+\]$/;
  L.harvestMarks = (html, { extraSecret = [] } = {}) => {
    const marks = [];
    let current = "learned";  // where body text goes now; the first body paragraph is Common by the rule below
    let currentWhy = "carried";
    let bandSet = false;      // a heading the band table names has spoken
    let sawReadAloud = false;
    let firstBodyDone = false;
    let dropping = false;
    let dropHeading = null;
    let locked = false;       // once a heading said Secret, unknown headings stay Secret
    const onHeading = (text) => {
      const band = L.headingBand(text, extraSecret);
      dropping = band === "drop";
      dropHeading = dropping ? String(text ?? "").trim() : null;
      if (band === "secret") locked = true;
      if (band && band !== "drop") { current = band; currentWhy = "heading"; bandSet = true; }
      else if (!band) { current = locked ? "secret" : (current === "common" ? "learned" : current); currentWhy = "carried"; }
      return band;
    };
    const mark = (b, band, why) => {
      const text = String(b.text ?? "");
      let kept = "", reason = why;
      if (band !== "drop") {
        if (L.isStatNoise(text)) reason = "stat";
        else { kept = L.cutGmNumbers(text); if (!kept) reason = "numbers"; }
      }
      marks.push({ kind: "para", text, band, why: reason, kept, runIn: b.runIn ?? null, ...(band === "drop" ? { under: dropHeading } : {}) });
    };
    for (const b of L.blocks(html)) {
      if (b.kind === "heading") { const band = onHeading(b.text); marks.push({ kind: "heading", text: String(b.text ?? "").trim(), band }); continue; }
      if (b.runIn) onHeading(b.runIn);
      if (b.secret) { mark(b, "secret", "secretBlock"); continue; }
      if (b.readAloud) { sawReadAloud = true; mark(b, "common", "readAloud"); continue; }
      if (dropping) { mark(b, "drop", "drop"); continue; }
      // A placeholder of the template (0.60.0), wholly in square brackets, is never read: written over, it is.
      // It uses up the first paragraph's slot (player audit): written over, the next one is still Hunters, as it always was.
      if (PLACEHOLDER.test(String(b.text ?? "").trim())) { marks.push({ kind: "para", text: String(b.text ?? ""), band: "drop", why: "placeholder", kept: "", runIn: b.runIn ?? null }); if (!b.runIn) firstBodyDone = true; continue; }
      let band = current, why = currentWhy;
      if (!firstBodyDone && !b.runIn && !bandSet) {
        // The first body paragraph is what anyone knows (even under a heading
        // the band table does not name), unless a read-aloud box already said
        // what anyone knows; then the body is the GM's gloss.
        band = sawReadAloud ? "learned" : "common";
        why = sawReadAloud ? "carried" : "first";
      }
      if (!b.runIn) firstBodyDone = true;
      mark(b, band, why);
    }
    return marks;
  };

  /**
   * @param {string} html
   * @param {{extraSecret?: string[]}} [options]
   * @returns {{common: string[], learned: string[], secret: string[]}}
   */
  L.harvest = (html, options = {}) => {
    const bands = { common: [], learned: [], secret: [] };
    for (const m of L.harvestMarks(html, options)) if (m.kind === "para" && m.kept && bands[m.band]) bands[m.band].push(m.kept);
    return bands;
  };

  // ---- A face's page written from its dossier (0.60.0: "A and C") ----
  /** The writing window's prose as a page: paragraphs by blank lines, lines joined; a line begun with # a heading. */
  L.loreProseToHtml = (prose) => {
    const out = [];
    let para = [];
    const flush = () => { if (para.length) out.push(`<p>${L.escape(para.join(" "))}</p>`); para = []; };
    for (const raw of String(prose ?? "").split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) { flush(); continue; }
      const h = /^#+\s*(.+)$/.exec(line);
      if (h) { flush(); out.push(`<h3>${L.escape(h[1].trim())}</h3>`); continue; }
      para.push(line);
    }
    flush();
    return out.join("");
  };
  /** A page read back into the window's prose: headings as # lines, paragraphs by blank lines, a run-in title kept. */
  L.lorePageToProse = (html) => L.blocks(html ?? "").map((b) => (b.kind === "heading" ? `# ${b.text}` : b.runIn ? `${b.runIn}. ${b.text}` : b.text)).filter((x) => String(x ?? "").trim()).join("\n\n");
  /** A page the window would flatten: read-aloud or secret boxes, tables, lists or pictures. */
  // A run-in title too (review, 0.60.0): written back as plain text it would move its lines to another tier.
  // Anything the window does not write itself (data audit): a tag beyond its <p> and <h3>, or one of Foundry's @ links.
  const PLAIN_TAGS = new Set(["p", "h3"]);
  L.lorePageIsRich = (html) => {
    const s = String(html ?? "");
    if (/@\w+\[/.test(s)) return true;
    for (const m of s.matchAll(/<\/?([a-z][a-z0-9]*)\b/gi)) if (!PLAIN_TAGS.has(m[1].toLowerCase())) return true;
    return L.blocks(s).some((b) => b.readAloud || b.secret || b.runIn || b.kind === "row" || b.kind === "item");
  };
  /** A new page for Foundry's own editor: three placeholders to write over, and how the page reads (never read itself). */
  L.HOW_HEADING = "How this page reads";
  L.loreTemplateHtml = ({ name = "", dcs = L.DEFAULT_DCS, t = (k) => k } = {}) => {
    // A name with square brackets of its own would end a placeholder early (review): they are left out of it.
    const plain = String(name ?? "").replace(/[[\]]/g, "");
    const p = (k) => `<p>${L.escape(t(k, { name: plain }))}</p>`;
    // The How heading is the drop word itself, in any language (review): the reader knows it by these words.
    return `${p("LOREKEEPER.WriteLore.TemplateFolk")}${p("LOREKEEPER.WriteLore.TemplateHunters")}<h3>Secrets</h3>${p("LOREKEEPER.WriteLore.TemplateFew")}`
      + `<h3>${L.escape(L.HOW_HEADING)}</h3><p>${L.escape(t("LOREKEEPER.WriteLore.How", { common: dcs.common, learned: dcs.learned, secret: dcs.secret }))}</p>`;
  };

  /** The Bazaar's Bestiary Harvest and Raiders Harvest books, split by their fixed shape. */
  L.isBestiaryJournal = (journalName) => /Bestiary Harvest|Raiders Harvest/i.test(String(journalName ?? ""));

  /**
   * A Bestiary page: the what-line is Common; parts rows (first cell: the
   * part's name and its lore line, never DC or price), the killing-blow line
   * and carried-item rows are Learned; recipe rows are Secret.
   */
  L.harvestBestiary = (html) => {
    const bands = { common: [], learned: [], secret: [] };
    let section = "learned";
    for (const b of L.blocks(html)) {
      if (b.kind === "heading") { section = /recipe/i.test(b.text) ? "secret" : "learned"; continue; }
      if (b.classes.includes("gb-saga-what")) { bands.common.push(b.text); continue; }
      if (b.kind === "row") { bands[section].push(b.text); continue; }
      if (b.classes.includes("gb-saga-cause")) bands.learned.push(b.text);
      // The statblock link paragraph and anything else is skipped.
    }
    return bands;
  };

  /** A page's name as shown: the Strahd import's kind prefixes gone. */
  L.displayName = (pageName) => String(pageName ?? "").replace(/^(Profile|Lore|Combat|Item|Handout)\s+-\s+(Profile:\s*)?/i, "").trim();
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/harvest.js");
