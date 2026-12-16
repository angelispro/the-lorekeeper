globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The session saga in a running world (0.82.0, moved here from the Grand
// Bazaar's saga-ui.js and rolls-ui.js): End the session gathers the night
// (the Bazaar's hand-over when it is on, the Deeds for battle otherwise, the
// chat log's dice and the hit points the party lost), writes a page of The
// Saga for the players, posts a card linking it and begins the next session.
// Rolls of the Night posts the night's dice now. The telling is saga.js.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const esc = (s) => L.escape(s);
  const activeGM = () => !!game.user?.isGM && !(game.users?.activeGM && !game.users.activeGM.isSelf);
  const ROLLS_KEEP = 2000;

  /**
   * The Grand Bazaar's hand-over, when it is on and offers it (gb.api.sagaApi 1 or later; 2, its 0.142.0, adds tallyStrike
   * and tallyMove. Found building 0.85.0: "=== 1" read nothing from 0.142.0); else null.
   */
  L.bazaarSagaApi = () => {
    const gb = game.modules?.get?.("grand-bazaar");
    return gb?.active && Number(gb.api?.sagaApi) >= 1 && typeof gb.api.sagaRecords === "function" ? gb.api : null;
  };
  /**
   * The Raiders Suite's dreams, when it is on and offers them (its api.mark, sagaApi 1 or later, with sagaRecords); else null.
   * An older suite (no mark, or a mark without sagaApi) reads as none, and so does one that throws while asked.
   */
  L.markSagaApi = () => {
    try {
      const suite = game.modules?.get?.("rotss-suite");
      const mark = suite?.active ? suite.api?.mark : null;
      return mark && Number(mark.sagaApi) >= 1 && typeof mark.sagaRecords === "function" ? mark : null;
    } catch (err) { console.warn(`${L.ID} | the Raiders Suite's dreams`, err); return null; }
  };
  /**
   * Marshal's fights, when it is on and offers them (its api.fights; it carries no version number); else null. One that
   * throws while asked reads as none.
   */
  /** 1.16.0 (E4): the Raiders Suite's recap for the saga, when it offers one (api.epic, sagaApi 1 or later, with sagaRecap); else null. */
  L.epicSagaApi = () => {
    try {
      const suite = game.modules?.get?.("rotss-suite");
      const epic = suite?.active ? suite.api?.epic : null;
      return epic && Number(epic.sagaApi) >= 1 && typeof epic.sagaRecap === "function" ? epic : null;
    } catch (err) { console.warn(`${L.ID} | the Raiders Suite's recap`, err); return null; }
  };
  /** The Suite's recap of a span, or null. */
  L.epicRecap = (since = 0, until = Date.now()) => {
    const api = L.epicSagaApi();
    if (!api) return null;
    try { const r = api.sagaRecap({ since, until }); return r && Array.isArray(r.paragraphs) ? r : null; } catch (err) { console.warn(`${L.ID} | the Raiders Suite's recap`, err); return null; }
  };
  /**
   * 1.18.0: Raiders Campaign Journals' recap of a span (api.recapApi 1 or later): the choices decided, clocks moved and
   * beats landed, one line each; [] when it is off, older or throws. GM secrets: only the GM's wrap-up shows them.
   */
  L.journalsRecap = (since = 0, until = Date.now()) => {
    try {
      const mod = game.modules?.get?.("raiders-campaign-journals");
      const api = mod?.active ? mod.api : null;
      if (!api || Number(api.recapApi) < 1 || typeof api.recap !== "function") return [];
      const got = api.recap(since, until);
      return Array.isArray(got) ? got.map((x) => String(x?.text ?? "")).filter(Boolean) : [];
    } catch (err) { console.warn(`${L.ID} | Raiders Campaign Journals' recap`, err); return []; }
  };
  /** 1.68.0: Table Dock's light tonight (api.lightTonight, api 4 or later), one line for the GM; "" when it is off, older or throws. */
  L.lightTonight = () => {
    try {
      const mod = game.modules?.get?.("table-dock");
      const api = mod?.active ? mod.api : null;
      if (!game.user?.isGM || !api || Number(api.version) < 4 || typeof api.lightTonight !== "function") return "";
      return String(api.lightTonight() ?? "");
    } catch (err) { console.warn(`${L.ID} | Table Dock's light tonight`, err); return ""; }
  };
  L.marshalFightsApi = () => {
    try {
      const marshal = game.modules?.get?.("the-marshal");
      return marshal?.active && typeof marshal.api?.fights === "function" ? marshal.api : null;
    } catch (err) { console.warn(`${L.ID} | Marshal's fights`, err); return null; }
  };
  /** 1.42.0: Party Stash, when it is on and hands over its log (api.moves(since)); else null. */
  L.stashSagaApi = () => {
    try {
      const mod = game.modules?.get?.("party-stash");
      return mod?.active && typeof mod.api?.moves === "function" ? mod.api : null;
    } catch (err) { console.warn(`${L.ID} | Party Stash's log`, err); return null; }
  };
  /** 1.63.0: Ancestral Weapons, when it is on and tells what its heirlooms gained (api.sagaSpan(since, until)); else null. */
  L.heirloomsSagaApi = () => {
    try {
      const mod = game.modules?.get?.("ancestral-weapons");
      return mod?.active && typeof mod.api?.sagaSpan === "function" ? mod.api : null;
    } catch (err) { console.warn(`${L.ID} | Ancestral Weapons' heirlooms`, err); return null; }
  };
  /** What the heirlooms gained in a span (since, until], kept by L.sagaHeirloomRecords; null when Ancestral Weapons is off or throws. */
  L.heirloomSpan = (since = 0, until = Date.now()) => {
    const api = L.heirloomsSagaApi();
    if (!api) return null;
    try { return L.sagaHeirloomRecords(api.sagaSpan(since, until)); } catch (err) { console.warn(`${L.ID} | Ancestral Weapons' heirlooms`, err); return null; }
  };
  /** What moved in the party's stash in a span (since, until], as L.sagaStashRecords keeps it; null when Party Stash is off or throws. */
  L.partyStashSpan = (since = 0, until = Date.now()) => {
    const api = L.stashSagaApi();
    if (!api) return null;
    try { return L.sagaStashRecords(api.moves(since), { since, until }); } catch (err) { console.warn(`${L.ID} | Party Stash's log`, err); return null; }
  };
  /** The world's coin, for the market's lines: credits in an SW5E world. */
  const coin = () => (game.system?.id === "sw5e" ? "credits" : "gold");
  /** An actor's name now, by uuid or id; null when it is gone. */
  const nameOf = (id) => {
    const key = String(id ?? "");
    if (!key) return null;
    let actor = null;
    try { actor = key.includes(".") ? globalThis.fromUuidSync?.(key) ?? null : game.actors?.get?.(key) ?? null; } catch { actor = null; }
    return actor?.name ?? null;
  };
  /** The party: a player character's name by actor id, else null. */
  const isPC = (actorId) => {
    const actor = game.actors?.get?.(actorId);
    return actor && actor.type === "character" && actor.hasPlayerOwner ? actor.name : null;
  };

  /**
   * The dreams delivered in a span (since, until], oldest first, each hero under the name their actor has now; none when the
   * suite is off, older, or throws (warned, and the saga carries on). Only who dreamt and the dream's title go on.
   */
  L.markDreams = (since = 0, until = Date.now()) => {
    const api = L.markSagaApi();
    if (!api) return [];
    let got = [];
    try { got = api.sagaRecords({ since, until }); } catch (err) { console.warn(`${L.ID} | the Raiders Suite's dreams`, err); return []; }
    return L.sagaDreamRecords(got, { since, until }).map((r) => ({ ...r, hero: (r.uuid && nameOf(r.uuid)) || r.hero }));
  };

  /**
   * The fights that ended in a span (since, until], oldest first, as the players may hear them (L.sagaFightsShown: no name
   * the record keeps from them); none when Marshal is off or throws (warned, and the saga carries on).
   */
  L.marshalFights = (since = 0, until = Date.now(), { record = L.getRecord(), party = L.partyCharacters?.() ?? [] } = {}) => {
    const api = L.marshalFightsApi();
    if (!api) return [];
    let got = [];
    try { got = api.fights(); } catch (err) { console.warn(`${L.ID} | Marshal's fights`, err); return []; }
    return L.sagaFightsShown(record, L.sagaFightRecords(got, { since, until }), { heroes: (party ?? []).map((c) => c?.name) });
  };

  // ---- where the last session ended ----
  /**
   * The marks the saga goes on from: the Lorekeeper's own, else (once, on the active GM's client) the Grand Bazaar's,
   * kept here with the hit points it had counted, so the count carries on and nothing is told twice.
   */
  L.sagaMarksNow = async ({ write = true } = {}) => {
    const api = L.bazaarSagaApi();
    let gb = null;
    const own = L.setting("sagaMarks");
    if (!(own && typeof own === "object" && "since" in own) && api?.sagaMarks) { try { gb = api.sagaMarks(); } catch (err) { console.warn(`${L.ID} | Angel's Emporium's saga marks`, err); } }
    const out = L.sagaMarksFrom(own, gb, { now: Date.now(), worldNow: Number(game.time?.worldTime) || 0 });
    if (out.adopt && write && activeGM()) {
      await game.settings.set(L.ID, "sagaMarks", out.marks);
      if (out.taken.length) await game.settings.set(L.ID, "rollsTaken", L.sagaMergeTaken(L.rollsTaken(), out.taken, ROLLS_KEEP));
    }
    return out.marks;
  };

  // ---- the hit points the party lost (Rolls of the Night) ----
  /** The hit points lost, as the world keeps them. */
  L.rollsTaken = () => { const list = L.setting("rollsTaken"); return Array.isArray(list) ? list : []; };
  let takenChain = Promise.resolve();
  const keepTaken = (entry) => {
    takenChain = takenChain.then(() => game.settings.set(L.ID, "rollsTaken", [...L.rollsTaken(), entry].slice(-ROLLS_KEEP)))
      .catch((err) => console.warn(`${L.ID} | could not keep the hit points lost`, err));
    return takenChain;
  };
  const hpSeen = new Map();
  /**
   * A player character's hit points went down: kept by the active GM. Every client hears updateActor, whoever changed
   * it (the Bazaar's preUpdateActor heard only the GM's own changes); what they had comes with dnd5e's update (its
   * options.dnd5e.hp, the value before), else the last value this client saw.
   */
  L.onRollsActor = (actor, change, options = {}) => {
    const next = foundry.utils.getProperty(change ?? {}, "system.attributes.hp.value");
    if (next === undefined || next === null) return null;
    const id = actor?.uuid ?? actor?.id;
    const before = options?.dnd5e?.hp?.value ?? hpSeen.get(id);
    hpSeen.set(id, next);
    if (!activeGM() || L.rehearsing) return null;
    const entry = L.rollsTakenFrom(actor, change, Date.now(), before ?? null);
    if (entry) keepTaken(entry);
    return entry;
  };

  /** The night's dice and hit points, since the last saga until now: each hero's numbers and the awards. */
  const nightOf = (since, until) => {
    const records = L.rollsRead(game.messages?.contents ?? [], { since, until, isPC });
    const taken = L.sagaCurrentNames({ taken: L.rollsTaken().filter((x) => (Number(x?.at) || 0) > since && (Number(x?.at) || 0) <= until) }, nameOf).taken;
    return { records, taken };
  };
  /**
   * 1.36.1: the party's heroes at 0 hit points now, by name (a night's rehearsal told Halvard "rose" and "still standing" at 0).
   * Only for a span that ends about now: an old span's end is not now.
   */
  L.heroesDownNow = () => (L.partyCharacters?.() ?? []).map((c) => game.actors?.get?.(c.id)).filter((a) => {
    const hp = a?.system?.attributes?.hp;
    return hp && Number(hp.max) > 0 && Number(hp.value) <= 0;
  }).map((a) => a.name);
  L.SAGA_DOWN_NOW_MIN = 120;
  const downAt = (until) => { try { return Number(until) >= Date.now() - L.SAGA_DOWN_NOW_MIN * 60000 ? L.heroesDownNow() : []; } catch { return []; } };
  /** The night's awards, read now. */
  L.rollsOfTheNight = async (now = Date.now()) => {
    const { since } = await L.sagaMarksNow({ write: false });
    const { records, taken } = nightOf(since, now);
    return L.rollsAwards(records, taken, { down: downAt(now) });
  };
  /** Post Rolls of the Night to everyone, without ending the session. GM only. */
  L.postRollsOfTheNight = async () => {
    if (!game.user?.isGM) return null;
    const result = await L.rollsOfTheNight();
    const msg = await ChatMessage.create({ content: L.rollsCardHtml(result, t), speaker: { alias: t("LOREKEEPER.Rolls.Speaker"), scene: null, actor: null, token: null }, flags: { [L.ID]: { rolls: true } } });
    ui.notifications?.info?.(t("LOREKEEPER.Rolls.Posted"));
    return msg;
  };

  // ---- The Saga ----
  /** The journal pages go into: the Lorekeeper's own The Saga, else the one the Grand Bazaar kept. */
  L.sagaJournal = () => game.journal?.find?.((j) => j?.flags?.[L.ID]?.saga) ?? game.journal?.find?.((j) => j?.flags?.["grand-bazaar"]?.saga) ?? null;

  /**
   * What a span tells, without writing anything (0.83.0): the Bazaar's records, the Deeds, the notes of its sessions (all of
   * those whose day starts in it, else the ones named), the meetings, and the night's dice when asked.
   */
  L.sagaGatherSpan = ({ since = 0, until = Date.now(), sessionKeys = null, sections = null } = {}) => {
    const api = L.bazaarSagaApi();
    let bazaar = null;
    if (api?.sagaRecords) { try { bazaar = api.sagaRecords({ since, until }); } catch (err) { console.warn(`${L.ID} | Angel's Emporium's saga records`, err); } }
    const record = L.getRecord();
    const party = (L.partyCharacters?.() ?? []).map((c) => ({ id: c.id, name: c.name }));
    const keys = sessionKeys ?? L.sagaSessionKeysIn(record, since, until);
    const got = L.sagaGather({ bazaar, record, since, until, sessionKeys: keys, characters: party });
    // 0.133.0 (hunches, faction clocks): hunches proved and clocks moved in the span are told among the lines that name no hero.
    try { got.lines = [...got.lines, ...(L.hunchSagaLines?.(record, since, until, { t }) ?? []), ...(L.clockSagaLines?.(record, since, until, { t, playersSee: !!L.setting("factionClocksShown") }) ?? [])]; } catch (err) { console.warn(`${L.ID} | hunches and clocks`, err); }
    const named = L.sagaCurrentNames({ kills: got.kills, events: got.events, market: got.market }, nameOf);
    const night = !sections || sections.rolls ? nightOf(since, until) : { records: [], taken: [] };
    // The Pinboard's night (0.107.0, 17C and 18): faces by the names the players know.
    const shown = new Map((L.webModel?.(record, { isGM: false })?.nodes ?? []).map((n) => [n.key, n.name]));
    const boardNight = L.boardNight?.(record, { since, until, names: (k) => shown.get(k) ?? null }) ?? { strings: [], notes: [], empty: true };
    // The night's dreams (the Raiders Suite's), when asked.
    const dreams = !sections || sections.dreams ? L.markDreams(since, until) : [];
    // The night's fights (Marshal's), when asked.
    const fights = !sections || sections.fights ? L.marshalFights(since, until, { record, party }) : [];
    // 1.16.0 (E4): the Suite's recap, when asked.
    const epic = !sections || sections.epic ? L.epicRecap(since, until) : null;
    // 1.42.0: the party's stash (Party Stash's), when asked.
    const stash = !sections || sections.stash ? L.partyStashSpan(since, until) : null;
    // 1.63.0: what the heirlooms gained (Ancestral Weapons'), when asked.
    const heirlooms = !sections || sections.heirlooms ? L.heirloomSpan(since, until) : null;
    return { ...got, ...named, ...night, sessionKeys: keys, bazaar: !!api, boardNight, dreams, fights, epic, stash, heirlooms, down: downAt(until) };
  };
  /** What End the session would tell now: for the window, the rehearsal and the write. */
  L.sagaGatherNow = async ({ until = Date.now(), sections = null } = {}) => {
    const marks = await L.sagaMarksNow({ write: false });
    return { marks, ...L.sagaGatherSpan({ since: marks.since, until, sections }) };
  };
  /**
   * 0.133.0 (the weekly letter): one true rumour for the letter, on the GM's client (the lore is read there): a Folk line of a
   * face the whole party knows, never masked nor a plain stat block, that the party does not hold yet; null when there is none.
   */
  L.letterRumour = async (record = L.getRecord(), { random = Math.random, tries = 12 } = {}) => {
    if (!game.user?.isGM) return null;
    const known = (held) => new Set((held?.text ?? []).flatMap((l) => L.clueSentences?.(l) ?? [l]).map((s) => L.normName(s)));
    const pool = Object.entries(record?.subjects ?? {}).filter(([k, e]) => !e.extra && L.isPlayerVisible(e) && !(e.mask?.masked && !e.mask?.revealed) && !L.plainFace(record, k)
      && (!e.bands?.common || e.bands.common.privateTo || e.bands.common.partial));
    for (let i = pool.length - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    for (const [key, e] of pool.slice(0, tries)) {
      const subject = L.recordSubject?.(key);
      if (!subject) continue;
      let lore = null;
      try { lore = await L.loreFor(subject); } catch (err) { console.warn(`${L.ID} | letter rumour`, err); continue; }
      const held = e.bands?.common && !e.bands.common.privateTo ? known(e.bands.common) : new Set();
      // 0.134.0: never what the spoiler check flags, and a whole thought as Draw rumours tells it (not "In the north they sing it differently.").
      const common = (L.spoilerSafeNow?.(key, lore?.harvested, { sourceUuid: lore?.sourceUuid, ruling: !!lore?.ruling, rec: record }) ?? lore?.harvested)?.common ?? [];
      // What of each line the party does not hold yet, its sentences kept together.
      const fresh = common.map((l) => (L.clueSentences?.(L.rumourLine?.(l) ?? l) ?? [l]).filter((x) => !held.has(L.normName(x))).join(" ").trim()).filter(Boolean);
      if (fresh.length) return { key, name: e.name, line: fresh[Math.min(fresh.length - 1, Math.floor(random() * fresh.length))] };
    }
    return null;
  };
  /**
   * The weekly letter now (0.133.0): the last session's span (L.letterSpan from the saga's marks, the notes or the night of
   * play), the campaign's voice, and on the GM's client one true rumour. Returns the letter's text, ready to copy.
   */
  /** The letter copied for the table's chat (0.132.0); where the clipboard is refused, shown to copy by hand. */
  L.copyLetterNow = async () => {
    if (!game.user?.isGM) return null;
    const text = await L.letterNow();
    if (!text) return null;
    try { await navigator.clipboard.writeText(text); ui.notifications?.info?.(t("LOREKEEPER.Letter.Copied")); return text; } catch { /* shown below */ }
    await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Letter.Copy") }, position: { width: 560 }, rejectClose: false,
      content: `<textarea rows="16" readonly style="width:100%">${L.escape(text)}</textarea>`, ok: { label: t("LOREKEEPER.Letter.Done") } });
    return text;
  };
  L.letterNow = async ({ voice = null, rumour = true } = {}) => {
    const record = L.getRecord();
    const span = L.letterSpan(record, { marks: L.setting("sagaMarks"), now: Date.now() });
    const said = rumour && game.user?.isGM ? await L.letterRumour(record).catch(() => null) : null;
    const v = voice ?? L.packById?.(L.campaignNow?.())?.voice ?? null;
    return L.letterText(record, { since: span.since, until: span.until, t, voice: v, rumour: said, playersSee: !!L.setting("factionClocksShown") });
  };
  /** A page's words for what was gathered: the dice's numbers and honours when asked. */
  const tellPage = (title, got, asked, worldDays = null) => L.sagaPage({ title, kills: got.kills, events: got.events, market: got.market, deeds: got.deeds, meetings: got.meetings, lines: got.lines,
    heroStats: asked.rolls ? L.rollsByHero(got.records, got.taken) : {}, awards: asked.rolls ? L.rollsAwards(got.records, got.taken, { down: got.down ?? [] }).awards ?? [] : [],
    worldDays, sections: asked, t, coin: coin(), unseen: t("LOREKEEPER.Saga.Unseen"), board: L.boardParagraph?.(got.boardNight, { t }) ?? "", learned: got.learned ?? [], tables: got.tables ?? [], dreams: got.dreams ?? [], fights: got.fights ?? [], epic: got.epic ?? null, stash: got.stash ?? null, heirlooms: got.heirlooms ?? null, down: got.down ?? [] });
  /** A new page in The Saga (made when missing, in the Lorekeeper's folder, for the players to read). */
  const newPage = async (pageData) => {
    const existing = L.sagaJournal();
    if (existing) return (await existing.createEmbeddedDocuments("JournalEntryPage", [pageData]))?.[0] ?? null;
    const folder = await L.ensureFolder?.();
    const entry = await JournalEntry.create({
      name: t("LOREKEEPER.Saga.Journal"), folder: folder?.id ?? null,
      // For the players: they read it; the GM writes it.
      ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS?.OBSERVER ?? 2 },
      flags: { [L.ID]: { saga: true } },
      pages: [pageData]
    });
    return entry?.pages?.contents?.[0] ?? null;
  };

  let writing = Promise.resolve();
  const oneAtATime = (fn) => { const run = writing.then(fn); writing = run.catch(() => {}); return run; };
  /**
   * End the session: tell everything since the last end in a page of The Saga, and begin the next session now. Nothing to
   * tell in the sections asked for, nothing written and the session goes on. GM only, one at a time.
   */
  /**
   * Keep something said aloud (0.191.0): a fact the GM made up at the table goes into that face's lore as
   * the party heard it, dated, so the dossier, What we know, the session's log, the saga and the spoiler check know it. Nothing
   * is whispered: it was already said. `key`, or a `name`, or the token selected or targeted.
   */
  L.sayCanon = async ({ key = null, name = null, text = "", band = "common" } = {}) => {
    if (!game.user?.isGM) return null;
    const words = String(text ?? "").trim();
    if (!words) return null;
    const record = L.getRecord();
    const tok = (globalThis.canvas?.tokens?.controlled?.[0] ?? [...(game.user?.targets ?? [])][0])?.document ?? null;
    const found = key ?? (name ? L.faceByNames(record, [name]) : tok ? L.subjectFromToken(tok)?.key : null);
    const subject = found ? (L.recordSubject?.(found) ?? L.subjectOfKey?.(found)) : null;
    if (!subject) { ui.notifications?.warn?.(t("LOREKEEPER.Canon.NoFace", { name: name ?? "" })); return null; }
    const stamp = L.stampDate();
    const line = /[.!?]$/.test(words) ? words : `${words}.`;
    const next = await L.serial(async () => { const r = L.reveal(L.getRecord(), { subject, texts: { [L.BANDS.includes(band) ? band : "common"]: [line] }, by: { userId: game.user.id, actorName: "" }, at: stamp.at, gameDate: stamp.gameDate, partial: { [band]: true }, how: "canon" }); await L.saveRecord(r); return r; });
    try { await L.syncSubject?.(next, subject.key); } catch (err) { warn("could not write The Lore", err); }
    ui.notifications?.info?.(t("LOREKEEPER.Canon.Kept", { name: next.subjects?.[subject.key]?.name ?? subject.name, line }));
    L.refreshCard?.();
    return next;
  };
  /**
   * The check (0.191.0): one issue at a time, the two tellings side by side. The pages of the faces
   * the party was told lore of are read once as it opens, so a line the page no longer says shows.
   */
  let checkWin = null;
  const checkClass = () => class LorekeeperLoreCheck extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-check", tag: "div", classes: ["lorekeeper", "lorekeeper-check"], window: { title: "LOREKEEPER.LoreCheck.Title", icon: "fa-solid fa-scale-balanced", resizable: true }, position: { width: 620, height: "auto" } };
    at = 0; pages = null; reading = false;
    issues() { return L.loreCheck(L.getRecord(), { pageLines: (k) => (this.pages?.has(k) ? this.pages.get(k) : null) }); }
    async readPages() {
      this.reading = true;
      const rec = L.getRecord(), keys = [...new Set((rec.told ?? []).filter((x) => x.key && (x.kind === "lore" || x.kind === "ask")).map((x) => x.key))];
      const pages = new Map();
      for (const key of keys) {
        try { const subject = L.recordSubject?.(key); if (!subject) continue; const got = await L.loreFor(subject, { warn: false }); if (got?.failed) continue; pages.set(key, L.BANDS.flatMap((b) => got?.harvested?.[b] ?? [])); } catch (err) { warn("check", err); }
      }
      this.pages = pages; this.reading = false; this.render();
    }
    async _renderHTML() {
      if (!this.pages && !this.reading) this.readPages();
      const names = new Map((game.actors?.contents ?? []).map((a) => [`Actor.${a.id}`, a.name]));
      return L.loreCheckHtml(this.issues(), { at: this.at, reading: !this.pages, t, charName: (k) => names.get(k) ?? "",
        pageNow: (x) => { const lines = this.pages?.get(x.key) ?? []; return lines.slice(0, 3).join(" "); } });
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      const go = (action, fn) => { for (const el of content.querySelectorAll(`[data-action="${action}"]`)) el.addEventListener("click", (ev) => { ev.preventDefault(); Promise.resolve(fn(el)).catch((err) => warn("check", err)); }); };
      const issue = (el) => this.issues().find((x) => x.id === el.dataset.id) ?? null;
      const settle = async (x, opts = {}) => { if (!x) return; await L.serial(async () => { await L.saveRecord(L.settleCheck(L.getRecord(), x, opts)); }); this.render(); };
      go("checkPrev", () => { this.at = Math.max(0, this.at - 1); this.render(); });
      go("checkNext", () => { this.at += 1; this.render(); });
      go("checkKeepA", (el) => { const x = issue(el); return settle(x, { keep: x?.a?.value }); });
      go("checkKeepB", (el) => { const x = issue(el); return settle(x, { keep: x?.b?.value }); });
      go("checkSettle", (el) => settle(issue(el)));
      go("checkOpen", (el) => L.openDossier?.({ key: el.dataset.key }));
      go("checkTruth", async (el) => {
        const x = issue(el);
        if (!x) return;
        const actor = game.actors?.get?.(String(x.character).replace(/^Actor\./, ""));
        const users = (game.users?.contents ?? []).filter((u) => !u.isGM && actor?.testUserPermission?.(u, "OWNER")).map((u) => u.id);
        const line = L.correctionLine(x.misread, { name: x.name, t });
        if (line && users.length) await ChatMessage.create({ content: `<div class="lk-whisper"><p class="lk-opener">${L.escape(line)}</p></div>`, speaker: L.speaker(), whisper: [...new Set([...users, game.user.id])] });
        await settle(x, { keep: "clear" });
      });
    }
    async close(options) { checkWin = null; return super.close(options); }
  };
  L.openLoreCheck = () => { if (!game.user?.isGM) return null; checkWin ??= new (checkClass())(); checkWin.render({ force: true }); return checkWin; };
  /** Told tonight for the Session tab (0.191.0): tonight's session by its number. */
  L.toldTonight = (record = L.getRecord()) => { try { return L.toldTonightModel(record, { session: (L.sessionNumberNow?.() ?? null), t }); } catch (err) { warn("told tonight", err); return null; } };
  /** The same from a face's page or the card: a box for the words, then kept. */
  L.sayCanonDialog = async (key) => {
    if (!game.user?.isGM) return null;
    const name = L.getRecord().subjects?.[key]?.name ?? "";
    const text = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Canon.Title", { name }) },
      content: `<p>${L.escape(t("LOREKEEPER.Canon.Ask", { name }))}</p><textarea name="canon" rows="3" style="width:100%"></textarea>`,
      ok: { label: t("LOREKEEPER.Canon.Keep"), callback: (event, button) => button.form.elements.canon.value }, rejectClose: false });
    return text ? L.sayCanon({ key, text }) : null;
  };
  L.writeSaga = ({ title = "", sections = {}, until = null, byClock = false, wrap = true } = {}) => {
    if (!game.user?.isGM) return Promise.resolve(null);
    return oneAtATime(async () => {
      // The session ends now (or when the session clock says it ended, 0.84.0): anything kept while the page is written is the next one's.
      const now = Number(until) || Date.now();
      await L.sagaMarksNow();
      const asked = L.sagaSectionsAsked(sections, { bazaar: !!L.bazaarSagaApi(), mark: !!L.markSagaApi(), marshal: !!L.marshalFightsApi(), epic: !!L.epicSagaApi(), stash: !!L.stashSagaApi(), heirlooms: !!L.heirloomsSagaApi() });
      const got = await L.sagaGatherNow({ until: now, sections: asked });
      const { since, count } = got.marks;
      // 1.19.2: never a second page of the same name.
      // 1.23.0: the session's number is kept on the page, for the seal at the saga's foot.
      const number = L.sessionNumberNow?.() ?? count + 1;
      const name = L.freeSagaName(String(title ?? "").trim() || t("LOREKEEPER.Saga.SessionN", { n: L.sessionNumberNow?.() ?? count + 1 }),
        L.sagaPages().map((p) => p?.name), { session: (n) => t("LOREKEEPER.Saga.SessionN", { n }) });
      // How long the world turned since the last session ended (-1: not kept).
      const worldNow = Number(game.time?.worldTime) || 0;
      const worldSince = Number(got.marks.worldSince);
      const d = game.time?.calendar?.days;
      const perDay = Number(d?.secondsPerMinute) * Number(d?.minutesPerHour) * Number(d?.hoursPerDay);
      const worldDays = worldSince >= 0 && worldNow >= worldSince ? (worldNow - worldSince) / (Number.isFinite(perDay) && perDay > 0 ? perDay : 86400) : null;
      const told = tellPage(name, got, asked, worldDays);
      if (told.empty) { ui.notifications?.info?.(t("LOREKEEPER.Saga.Nothing")); return null; }
      // 1.8.0 (S6, S3A): where things stand closes the page; who came is kept on it, for the catch-up letter.
      const cliff = L.cliffNow?.() ?? null;
      const cliffHere = cliff && Date.parse(cliff.at ?? "") >= (Number(since) || 0) ? cliff : null;
      const attended = L.seenTonight?.() ?? [];
      const page = await newPage({ name, type: "text", text: { content: told.html + (cliffHere ? L.cliffHtml(cliffHere, { t }) : ""), format: 1 }, flags: { [L.ID]: { saga: true, since, until: now, attended, number, ...(cliffHere ? { cliff: cliffHere.text } : {}) } } });
      // Written here and now: where the GM reads it, its words bleed in once (look.js).
      L.sagaWrittenNow?.(page);
      // Where the session just written began (0.96.0): what players learned from then on is new to them since last session.
      await game.settings.set(L.ID, "sagaMarks", { since: now, count: count + 1, worldSince: worldNow, lastSince: since });
      // 1.8.0: the night closed: who came starts again, beats reached leave and the rest carry over.
      try { await L.nightClosed?.({ until: now }); } catch (err) { console.warn(`${L.ID} | the night closed`, err); }
      // 0.132.0 (secrets for tonight): secrets found before this session began leave the list; this session's stay for the prep.
      try { await L.serial(async () => { const before = L.getRecord(); const next = L.secretsSessionEnd?.(before, { since: Number(since) || 0 }) ?? before; if (next !== before) await L.saveRecord(next); }); } catch (err) { console.warn(`${L.ID} | secrets at the session's end`, err); }
      // 0.135.0 (faction clocks): each clock that moves by itself takes one step (the active GM's hand), told in the next saga.
      try { await L.autoTickClocksNow?.(new Date(now + 1).toISOString()); } catch (err) { console.warn(`${L.ID} | faction clocks at the session's end`, err); }
      // A manual end while the session clock runs ends the clock too: no second saga (0.84.0).
      if (!byClock) await L.clockManualEnded?.(now);
      // The board's night for the table (0.107.0): a card to everyone, and a section on the journal page.
      if (got.boardNight && !got.boardNight.empty) {
        try { await L.postBoardNight(name, got.boardNight); } catch (err) { console.warn(`${L.ID} | the board's night`, err); }
      }
      // The session wrapped (0.96.0): the story and what to prep, on this GM's screen.
      if (wrap) try { L.openWrapUp?.({ page, since, until: now }); } catch (err) { console.warn(`${L.ID} | wrap up`, err); }
      return page;
    });
  };

  /**
   * The board's night told to the table (18A + 18C): one chat card for everyone, and a section at the top of The board's nights,
   * a page of The Saga (made the first time), newest session first.
   */
  L.postBoardNight = async (session, night) => {
    if (!game.user?.isGM || !night || night.empty) return null;
    const list = L.boardNightHtml(night, { t });
    await ChatMessage.create({ content: `<div class="lk-night-card"><h3>${L.escape(t("LOREKEEPER.Board.NightTitle"))}</h3>${list}</div>`,
      speaker: { alias: t("LOREKEEPER.Cork.Pinboard"), scene: null, actor: null, token: null }, flags: { [L.ID]: { boardNight: true } } });
    const section = `<h3>${L.escape(session)}</h3>${list}`;
    const page = L.sagaPages().find((p) => p?.flags?.[L.ID]?.boardNights);
    if (page) return page.update({ "text.content": section + String(page.text?.content ?? "") });
    return newPage({ name: t("LOREKEEPER.Board.NightsPage"), type: "text", text: { content: section, format: 1 }, flags: { [L.ID]: { boardNights: true } } });
  };

  /**
   * Last time at the board (0.109.0): as a session starts, one card to everyone with what the table left
   * at the board last session and what is still open. Nothing before the first saga, nothing when there is nothing to say.
   */
  L.postLastTime = async ({ manual = false } = {}) => {
    // The GM's own press (0.109.1) posts it whatever the setting, which is only about the clock's.
    if (!game.user?.isGM || (!manual && L.setting("lastTimeCard") === false)) return null;
    const marks = L.setting("sagaMarks") ?? {};
    const until = Number(marks.since) || 0;
    if (!until) return null;
    const record = L.getRecord();
    const shown = new Map((L.webModel?.(record, { isGM: false })?.nodes ?? []).map((n) => [n.key, n.name]));
    // The night's dreams (the Raiders Suite's) too, unless the saga was told to leave them out.
    const dreams = L.setting("sagaDreams") === false ? [] : L.markDreams(Number(marks.lastSince) || 0, until);
    // And the night's fights (Marshal's), on the same terms.
    const fights = L.setting("sagaFights") === false ? [] : L.marshalFights(Number(marks.lastSince) || 0, until, { record });
    const model = L.lastTimeModel(record, { since: Number(marks.lastSince) || 0, until, names: (k) => shown.get(k) ?? null, dreams, fights });
    if (model.empty) return null;
    let when = "";
    try { when = new Date(until).toLocaleDateString(undefined, { day: "numeric", month: "long" }); } catch { when = ""; }
    return ChatMessage.create({ content: L.lastTimeHtml(model, { t, when }), speaker: { alias: t("LOREKEEPER.Cork.Pinboard"), scene: null, actor: null, token: null }, flags: { [L.ID]: { lastTime: true } } });
  };
  /** Its button opens the Pinboard on whoever presses it. */
  L.decorateLastTime = (message, html) => {
    if (!message?.flags?.[L.ID]?.lastTime) return;
    html?.querySelector?.("[data-lk-open-pinboard]")?.addEventListener("click", () => L.openWeb?.({ mode: "board" }));
  };

  /** Every page of The Saga the Lorekeeper wrote (or the Bazaar, before 0.82.0), with its span when it keeps one. */
  L.sagaPages = () => (game.journal?.contents ?? game.journal?.filter?.(() => true) ?? []).filter((j) => L.isSagaJournal(j)).flatMap((j) => j.pages?.contents ?? []);
  /**
   * The page a notes session's saga goes on (0.83.0): its own (flags.session), else an End the session page whose span
   * covers the session's day; null when there is none yet.
   */
  L.sagaPageFor = (key, spans = L.sagaSessionSpans(L.getRecord(), Date.now())) => {
    const s = spans.find((x) => x.key === key);
    if (!s) return null;
    const pages = L.sagaPages();
    const flags = (p) => p?.flags?.[L.ID] ?? {};
    return pages.find((p) => flags(p).session === key)
      ?? pages.find((p) => flags(p).saga && !flags(p).session && Number.isFinite(Number(flags(p).since)) && Number(flags(p).since) < s.since && s.since <= Number(flags(p).until)) ?? null;
  };
  /**
   * Write or rewrite a notes session's saga (0.83.0): its span, or the span of the page that
   * already covers it, told again; a page found has its words replaced (its name and id kept), never a second page. The
   * session count and where the last session ended are never touched. GM only, one at a time.
   */
  L.writeSessionSaga = (key) => {
    if (!game.user?.isGM) return Promise.resolve(null);
    return oneAtATime(async () => {
      const record = L.getRecord();
      const spans = L.sagaSessionSpans(record, Date.now());
      const s = spans.find((x) => x.key === key);
      if (!s) return null;
      const page = L.sagaPageFor(key, spans);
      const f = page?.flags?.[L.ID] ?? {};
      const own = !page || f.session === key || !Number.isFinite(Number(f.since));
      const since = own ? s.since : Number(f.since);
      const until = own ? s.until : Number(f.until);
      const keys = [...new Set([...(own ? [] : L.sagaSessionKeysIn(record, since, until)), key])];
      const asked = L.sagaSectionsAsked(Object.fromEntries(L.SAGA_SECTIONS.map((x) => [x.key, L.setting(x.setting) !== false])), { bazaar: !!L.bazaarSagaApi(), mark: !!L.markSagaApi(), marshal: !!L.marshalFightsApi(), epic: !!L.epicSagaApi(), stash: !!L.stashSagaApi(), heirlooms: !!L.heirloomsSagaApi() });
      const title = page?.name || s.label || t("LOREKEEPER.Saga.Journal");
      const told = tellPage(title, L.sagaGatherSpan({ since, until, sessionKeys: keys, sections: asked }), asked);
      if (told.empty) { ui.notifications?.info?.(t("LOREKEEPER.Saga.Nothing")); return null; }
      if (page) {
        await page.update({ "text.content": told.html });
        ui.notifications?.info?.(t("LOREKEEPER.Saga.Rewritten", { title }));
        return page;
      }
      const made = await newPage({ name: title, type: "text", text: { content: told.html, format: 1 }, flags: { [L.ID]: { saga: true, session: key, since, until } } });
      if (made) ui.notifications?.info?.(t("LOREKEEPER.Saga.Written", { title }));
      return made;
    });
  };

  /** Say where the new page is: a card to everyone with its link, and the page opened for the GM, who can show it. */
  L.announceSaga = async (page, { open = true } = {}) => {
    try {
      // 1.23.0: the card carries the session's seal; new on a screen, its words bleed in and the seal lands (look.js).
      await ChatMessage.create({ speaker: L.speaker(), flags: { [L.ID]: { saga: true } },
        content: `<div class="lk-saga-card"><p>${t("LOREKEEPER.Saga.Card", { link: `@UUID[${page.uuid}]{${esc(page.name ?? "")}}` })}</p>${L.waxSealHtml?.(L.sagaSealOf?.(page), { t }) ?? ""}</div>` });
      if (open) L.openPage?.(page);
    } catch (err) {
      console.warn(`${L.ID} | the saga's card could not be posted`, err);
    }
  };

  /** The Sessions window's line for the GM: the session the next saga tells, and since when. */
  L.sagaNextLine = () => {
    const { marks } = L.sagaMarksFrom(L.setting("sagaMarks"), null);
    let since = "";
    try { since = marks.since ? new Date(marks.since).toLocaleString() : t("LOREKEEPER.Saga.Never"); } catch { since = ""; }
    return t("LOREKEEPER.Saga.Next", { session: t("LOREKEEPER.Saga.SessionN", { n: L.sessionNumberNow?.() ?? marks.count + 1 }), since });
  };

  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
  let instance = null;
  /** End the session: the page's title, the date, what it tells, and Write the saga. GM only. */
  class LorekeeperSagaEnd extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-lorekeeper-saga-end", tag: "div", classes: ["lorekeeper", "lorekeeper-saga-end"],
      window: { title: "LOREKEEPER.Saga.Window", icon: "fa-solid fa-book-skull", resizable: true },
      position: { width: 440, height: "auto" },
      actions: { write: LorekeeperSagaEnd.#onWrite, notYet: LorekeeperSagaEnd.#onNotYet, endOpen: LorekeeperSagaEnd.#onOpen, endAgain: LorekeeperSagaEnd.#onAgain }
    };
    static PARTS = { body: { template: "modules/the-lorekeeper/templates/saga-end.hbs" } };

    /** The title the GM typed, kept through a redraw. */
    typed = "";
    /** The cliffhanger typed, kept through a redraw (null: not typed yet). */
    cliffTyped = null;
    /** Keep or Let go, by a persona's token (1.10.0), kept through a redraw. */
    personaPicks = {};
    /** 1.16.0 (C4, the owner's B): the window's step (choose, writing, done), each end step's state, and what was written. */
    step = "choose";
    progress = {};
    links = {};
    /** 1.23.0 (the Scroll): the bleed-in of the saga just written, kept through a redraw so it plays once. */
    bleed = null;

    async _prepareContext() {
      const { marks } = L.sagaMarksFrom(L.setting("sagaMarks"), (() => { try { return L.bazaarSagaApi()?.sagaMarks?.() ?? null; } catch { return null; } })());
      const bazaar = !!L.bazaarSagaApi();
      const mark = !!L.markSagaApi();
      const marshal = !!L.marshalFightsApi();
      let date = "";
      try { date = new Date().toLocaleDateString(); } catch { date = ""; }
      // 1.8.0 (S1A): every step of the end in one window, a tick each, as the GM left them last time.
      const on = L.endStepsNow?.() ?? Object.fromEntries((L.END_STEPS ?? []).map((s) => [s, true]));
      const shifts = (() => { try { return (L.webShiftSuggestions?.(L.getRecord(), { since: Number(marks.since) || 0, until: Date.now(), t }) ?? []).length; } catch { return 0; } })();
      let since = "";
      try { since = new Date(L.setting("lastRecapAt") || Date.now() - 7 * 86400000).toLocaleString(); } catch { since = ""; }
      const cliff = L.cliffNow?.();
      const sessionN = L.sessionNumberNow?.() ?? marks.count + 1;
      // 1.10.0 (D7A): tonight's personas under their step, a Keep or a Let go each; what was picked is kept through a redraw.
      const personas = (() => { try { return L.tonightPersonasNow?.() ?? []; } catch { return []; } })().map((p) => ({ ...p, keep: this.personaPicks[p.uuid] === "keep", go: this.personaPicks[p.uuid] === "go",
        line: [p.role, p.scene, p.read ? t("LOREKEEPER.PersonaNight.Read") : "", p.spoke ? t("LOREKEEPER.PersonaNight.Spoke") : ""].filter(Boolean).join(" \u00b7 ") }));
      // 1.16.0 (C4): steps two and three.
      const stepWord = (s) => t(`LOREKEEPER.EndStep.${s === "export" ? "exportSlot" : s}`, { n: 0 });
      const writing = Object.entries(this.progress).map(([key, status]) => ({ key, label: stepWord(key), status, word: t(`LOREKEEPER.EndThree.${status}`), done: status === "done", failed: status === "failed" }));
      const links = this.links ?? {};
      // 1.23.0: the saga's opening words on the last step, under its seal.
      const sagaPage = this.step === "done" && links.saga ? await Promise.resolve(fromUuid(links.saga)).catch(() => null) : null;
      const story = sagaPage ? L.wrapUpStory(sagaPage.text?.content ?? "") : "";
      return {
        told: story ? { title: sagaPage.name ?? "", story, seal: L.waxSealHtml(L.sagaSealOf(sagaPage), { t }) } : null,
        stepChoose: this.step === "choose", stepWriting: this.step === "writing", stepDone: this.step === "done",
        stepTabs: ["choose", "writing", "done"].map((s, i) => ({ key: s, label: t(`LOREKEEPER.EndThree.Tab.${s}`), numeral: ["i", "ii", "iii"][i], on: this.step === s })),
        writing, links: { saga: links.saga ?? null, timeline: links.timeline ?? null, wrap: !!links.wrap, backup: links.backup ? t("LOREKEEPER.EndThree.BackupSlot", { slot: links.backup === true ? "" : links.backup }) : "" },
        personas,
        title: this.typed || t("LOREKEEPER.Saga.SessionN", { n: sessionN }), date, bazaar, since,
        cliff: this.cliffTyped ?? (cliff && Number(cliff.session) === Number(sessionN) ? cliff.text : ""),
        steps: (L.END_STEPS ?? []).map((s) => ({ key: s, checked: !!on[s], label: t(`LOREKEEPER.EndStep.${s === "shifts" && !shifts ? "shiftsNone" : s === "personas" && !personas.length ? "personasNone" : s === "export" ? "exportSlot" : s}`, { n: s === "personas" ? personas.length : shifts }), saga: s === "saga", personas: s === "personas" && personas.length > 0 })),
        sections: L.sagaSectionsShown({ bazaar, mark, marshal, epic: !!L.epicSagaApi(), stash: !!L.stashSagaApi(), heirlooms: !!L.heirloomsSagaApi() }).map((s) => ({ key: s.key, label: t(s.label), checked: L.setting(s.setting) !== false }))
      };
    }

    _onRender() {
      this.element?.querySelector?.('input[name="title"]')?.addEventListener("input", (event) => { this.typed = String(event.target.value ?? ""); });
      this.element?.querySelector?.('textarea[name="cliff"]')?.addEventListener("input", (event) => { this.cliffTyped = String(event.target.value ?? ""); });
      // The saga's own ticks fold under its step, and go grey with it.
      for (const r of this.element?.querySelectorAll?.("[data-persona] input[type=radio]") ?? []) r.addEventListener("change", () => { const id = r.closest("[data-persona]")?.dataset?.persona; if (id) this.personaPicks[id] = r.value; });
      const saga = this.element?.querySelector?.('input[name="step-saga"]');
      const fold = this.element?.querySelector?.(".lk-end-sections");
      const sync = () => { if (fold) fold.classList.toggle("off", !saga?.checked); };
      saga?.addEventListener("change", sync); sync();
      if (this.step === "done" && this.bleed) try { L.bleedIn?.(this.element?.querySelector?.(".lk-saga-told"), this.bleed); } catch (err) { console.warn(`${L.ID} | saga bleed`, err); }
    }

    static async #onNotYet() { this.close(); }
    /** 1.16.0 (C4): open what the end wrote, only when the GM asks. */
    static async #onOpen(event, target) {
      const what = target?.dataset?.open;
      if (what === "wrap" && this.links.wrap) { const page = this.links.saga ? await fromUuid(this.links.saga) : null; return L.openWrapUp?.({ page, ...this.links.wrap }); }
      if (what === "backups") return L.openBackups?.();
      const uuid = this.links[what];
      if (uuid) { const page = await fromUuid(uuid); if (page) L.openPage?.(page); }
    }
    /** Back to the first step, for another night. */
    static #onAgain() { this.step = "choose"; this.progress = {}; this.links = {}; this.bleed = null; return this.render(); }

    static async #onWrite(event, target) {
      const form = target?.closest?.(".lk-saga-end");
      const title = String(form?.querySelector?.('input[name="title"]')?.value ?? "");
      const cliff = String(form?.querySelector?.('textarea[name="cliff"]')?.value ?? "");
      const sections = Object.fromEntries(L.SAGA_SECTIONS.map((s) => [s.key, !!form?.querySelector?.(`input[name="${s.key}"]`)?.checked]));
      const steps = Object.fromEntries((L.END_STEPS ?? []).map((s) => [s, !!form?.querySelector?.(`input[name="step-${s}"]`)?.checked]));
      target.disabled = true;
      try {
        const ids = [...(form?.querySelectorAll?.("[data-persona]") ?? [])].map((row) => row.dataset.persona);
        const personas = L.personaChoices(ids, (id) => this.personaPicks[id] ?? "");
        // 1.16.0 (C4, the owner's B): the window stays, each step ticks as it goes, and nothing else opens.
        this.step = "writing";
        this.progress = Object.fromEntries((L.END_STEPS ?? []).filter((s) => steps[s]).map((s) => [s, "waiting"]));
        this.links = {};
        await this.render();
        const done = await L.endSessionNow({ title, sections, cliff, steps, personas, quiet: true, onStep: (key, status) => { this.progress[key] = status; this.render(); } });
        if (done) { this.typed = ""; this.cliffTyped = null; this.personaPicks = {}; this.links = done.links ?? {}; }
        this.bleed = this.links.saga ? L.sagaBleedTake?.("end", { uuid: this.links.saga }) ?? null : null;
        this.step = "done";
        await this.render();
      } finally { target.disabled = false; }
    }
  }
  L.SagaEnd = LorekeeperSagaEnd;
  /** Open End the session, for a GM. */
  L.openSagaEnd = () => {
    if (!game.user?.isGM) return null;
    instance ??= new LorekeeperSagaEnd();
    // 1.16.0 (C4): a window left on its last step opens fresh for the next night.
    if (instance.step === "done" && !instance.rendered) { instance.step = "choose"; instance.progress = {}; instance.links = {}; instance.bleed = null; }
    instance.render({ force: true });
    return instance;
  };

  Hooks.on("updateActor", (actor, change, options) => { try { L.onRollsActor(actor, change, options); } catch (err) { console.warn(`${L.ID} | rolls of the night`, err); } });
  // The Grand Bazaar's marks taken over once, on the active GM's client, while it is still there to ask.
  Hooks.once("ready", () => { if (activeGM()) L.sagaMarksNow().catch((err) => console.warn(`${L.ID} | saga marks`, err)); });
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/saga-world.js");
