globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Marks on the token and the who-knows grid. Pure.
(() => {
  const L = globalThis.Lorekeeper;

  const GLYPH = Object.freeze({ common: "◔", learned: "◑", secret: "●" });
  // A viewer's highest tier: the party's, and their own private ones; the GM's view (no viewer) holds them all.
  const highest = (entry, viewerId = null) => [...L.BANDS].reverse().find((b) => entry?.bands?.[b] && (!viewerId || !entry.bands[b].privateTo || entry.bands[b].privateTo.includes(viewerId))) ?? null;

  /**
   * What a token wears for its viewer: the band the party holds, who read it
   * in this fight, whether one of the viewer's own characters did, and
   * whether one of them sized it up within the hour. Null when the viewer
   * may not see the face at all.
   */
  L.tokenMarks = (entry, { combatId = null, isGM = false, characterKeys = [], now = Date.now(), viewerId = null } = {}) => {
    if (!entry) return null;
    if (!isGM && !(L.mayView ? L.mayView(entry, viewerId) : L.isPlayerVisible(entry))) return null;
    const readThisFight = combatId ? Object.entries(entry.read ?? {}).filter(([, c]) => c === combatId).map(([k]) => k) : [];
    return { band: highest(entry, isGM ? null : viewerId), readThisFight, mine: characterKeys.some((k) => readThisFight.includes(k)), sized: characterKeys.some((k) => L.sizeUpFresh(entry, k, now)) };
  };

  /** The glyphs drawn: the band's disc, then how many read it this fight. */
  L.markGlyphs = (marks) => {
    if (!marks) return [];
    const out = [];
    if (marks.band) out.push(GLYPH[marks.band]);
    if (marks.readThisFight?.length) out.push(String(marks.readThisFight.length));
    return out;
  };

  /** Faces against characters: the band the party holds, and per character whether they sized up, read in a fight or asked around. Met faces first, by name. */
  L.whoKnows = (record, characters = [], { t = (k) => k } = {}) => {
    const rows = [];
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      if (e.extra) continue;
      rows.push({ key, name: e.mask?.realName || e.name, band: highest(e), met: (e.met?.count ?? 0) > 0 || L.isPlayerVisible(e),
        cells: characters.map((c) => ({ key: c.key, sized: !!e.sizedUp?.[c.key], read: !!e.read?.[c.key], asked: !!e.asked?.[c.key] })) });
    }
    rows.sort((a, b) => (Number(b.met) - Number(a.met)) || a.name.localeCompare(b.name));
    return { characters: characters.map((c) => ({ key: c.key, name: c.name })), rows, bandLabel: (b) => (b ? t(`LOREKEEPER.Tier.${b}`) : "") };
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/marks.js");
