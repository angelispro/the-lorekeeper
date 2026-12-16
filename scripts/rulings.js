globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// A GM's ruling: a page in the Lore Rulings journal that replaces the harvest
// for one subject. The GM edits it in the normal journal editor; this file
// reads it back and writes the pre-fill.
(() => {
  const L = globalThis.Lorekeeper;

  const SKILL_NAMES = { arc: "Arcana", his: "History", nat: "Nature", rel: "Religion" };
  const skillId = (name) => Object.keys(SKILL_NAMES).find((id) => SKILL_NAMES[id].toLowerCase() === String(name).toLowerCase()) ?? null;
  const DC_LINE = /^DC\s*(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)\s*$/i;
  const SKILL_LINE = /^Skill:\s*(Arcana|History|Nature|Religion)\s*$/i;
  // The tiers by every name they go by (0.67.0, found live: a ruling headed Folk / Hunters / Few was silently ignored).
  const SECTIONS = { common: "common", learned: "learned", secret: "secret", folk: "common", hunters: "learned", few: "secret",
    "what the folk say": "common", "what hunters know": "learned", "what few know": "secret", "what befell": "befell" };
  const sectionOf = (heading) => SECTIONS[L.normName(heading).replace(/^the\s+/, "").replace(/[.:]+$/, "")] ?? null;

  /**
   * @param {string} html  the ruling page's content
   * @returns {{dcs: {common: number, learned: number, secret: number}, skill: string|null, bands: {common: string[], learned: string[], secret: string[]}, befell: string[]}}
   */
  L.parseRuling = (html) => {
    const out = { dcs: { ...L.DEFAULT_DCS }, skill: null, bands: { common: [], learned: [], secret: [] }, befell: [] };
    let section = null;
    for (const b of L.blocks(html)) {
      if (b.kind === "heading") { section = sectionOf(b.text); continue; }
      const text = b.runIn ? `${b.runIn}. ${b.text}` : b.text;
      if (section === null) {
        const dc = DC_LINE.exec(text);
        if (dc) out.dcs = { common: Number(dc[1]), learned: Number(dc[2]), secret: Number(dc[3]) };
        const sk = SKILL_LINE.exec(text);
        if (sk) out.skill = skillId(sk[1]);
        continue;
      }
      if (section === "befell") out.befell.push(text);
      else out.bands[section].push(text);
    }
    return out;
  };

  /** The pre-fill for Write a ruling: the harvest under the headings the GM will edit. */
  L.rulingHtml = (bands, { dcs = L.DEFAULT_DCS, skill = null } = {}) => {
    const paras = (list) => (list ?? []).map((t) => `<p>${L.escape(t)}</p>`).join("");
    const parts = [`<p>DC ${dcs.common} / ${dcs.learned} / ${dcs.secret}</p>`];
    if (skill && SKILL_NAMES[skill]) parts.push(`<p>Skill: ${SKILL_NAMES[skill]}</p>`);
    parts.push(`<h2>Folk</h2>${paras(bands?.common)}`, `<h2>Hunters</h2>${paras(bands?.learned)}`, `<h2>Few</h2>${paras(bands?.secret)}`, "<h2>What befell</h2>");
    return parts.join("");
  };

  const flag = (page) => foundry.utils.getProperty(page, `flags.${L.ID}.subjectKey`);

  /** The ruling page for a subject key, or null. Needs the rulings journal (journal.js). */
  L.findRuling = (key) => {
    const journal = L.rulingsJournal?.();
    return journal?.pages?.find?.((p) => flag(p) === key) ?? null;
  };

  /** Create the ruling pre-filled from the harvest, flagged for the subject, and open it. */
  L.createRuling = async (subject, bands, { dcs, skill } = {}) => {
    const journal = await L.ensureRulingsJournal();
    const [page] = await journal.createEmbeddedDocuments("JournalEntryPage", [{
      name: subject.name, type: "text", text: { content: L.rulingHtml(bands, { dcs, skill }), format: 1 },
      flags: { [L.ID]: { subjectKey: subject.key } }
    }]);
    L.openPage(page);
    return page;
  };

  /** The subject's ruling: open it when one exists, else create it pre-filled. Never a second page for one key. */
  L.openRuling = async (subject, bands, opts = {}) => {
    const existing = L.findRuling(subject.key);
    if (existing) { L.openPage(existing); return existing; }
    return L.createRuling(subject, bands, opts);
  };

  /** Point an existing ruling page at a subject (after a rename, or a page the GM wrote by hand). */
  L.attachRuling = (page, key) => page.update({ [`flags.${L.ID}.subjectKey`]: key });
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/rulings.js");
