globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The module's settings. Since 0.41.0 every option is set in the Settings tab
// of the Lorekeeper's window (a player's own in Your colours and screen), and
// Configure Settings shows one button that opens it. That button's class is
// in ink.js, a file every install of the module has: a menu naming a class
// from a file the server has not reloaded stops every setting (the Bazaar's lesson).
(() => {
  const L = globalThis.Lorekeeper;

  const SETTINGS = {
    record: { scope: "world", config: false, type: Object, default: {} },
    // The bound book (1.28.0): the book's own name on its board and title page, "" for the campaign's; the board's swing on this screen.
    bookTitle: { scope: "world", config: false, type: String, default: "", onChange: () => L.refreshCard?.() },
    // 1.29.0: the campaign theme, "auto" (the campaign's) or one of norse, gothic, lich, scholar; the Bestiary and the Emporium follow it.
    theme: { scope: "world", config: false, type: String, default: "auto", onChange: () => { L.markCampaign?.(); L.refreshCard?.(); } },
    // 1.29.0: this player's own loudness for Lorekeeper's sounds, 0 (none) to 100; under Foundry's interface volume.
    sound: { scope: "client", config: false, type: Number, default: 40 },
    bookCover: { scope: "client", config: false, type: Boolean, default: true },
    sources: { scope: "world", config: false, type: Array, default: [] },
    // The campaign pack (0.59.0): "auto" by the sources, a pack's id, or "none".
    campaign: { scope: "world", config: false, type: String, default: "auto", onChange: () => { L.markCampaign?.(); if (!game.user?.isGM) return; L.readyProfileBook?.(); L.refreshWeb?.(); } },
    // This world's own persona names (0.60.0): added to the module's, or alone.
    personaNames: { scope: "world", config: false, type: Object, default: { mode: "add", kinds: {} } },
    // 1.71.0: the folder a persona's token art comes from: a folder per role, female and male in each.
    personaArt: { scope: "world", config: false, type: Object, default: { source: "data", path: "" } },
    // Campaign packs installed from a file (0.60.0): each registered at start like the module's own.
    installedPacks: { scope: "world", config: false, type: Array, default: [], onChange: () => L.reloadInstalledPacks?.() },
    // The last five backups' index (0.61.0): each a file in the world's folder (backups/slot-N.json).
    recordBackups: { scope: "world", config: false, type: Array, default: [] },
    // The chapters this GM folded on the Faces tab (0.60.0).
    facesCollapsed: { scope: "client", config: false, type: Array, default: [] },
    // 1.68.0: the tab each face's dossier was last left on, on this computer ({ face key: tab id }, the newest 300).
    dossierTabs: { scope: "client", config: false, type: Object, default: {} },
    dossierRecent: { scope: "client", config: false, type: Object, default: {} },
    // A world new to the Lorekeeper whose GM has not finished Getting started: tokens are not renamed by themselves (0.59.0).
    setupPending: { scope: "world", config: false, type: Boolean, default: false },
    // What's new (0.58.0): the version this world last opened it for, where its list starts, the changes tried.
    whatsNewSeen: { scope: "world", config: false, type: String, default: "" },
    whatsNewFrom: { scope: "world", config: false, type: String, default: "" },
    // After an update (0.138.0): the backup taken before the login's fixes ({ version, at, faces }), and the version the card was posted for.
    updateBackup: { scope: "world", config: false, type: Object, default: {} },
    updateCardFor: { scope: "world", config: false, type: String, default: "" },
    whatsNewTicks: { scope: "world", config: false, type: Array, default: [] },
    sourcesDetected: { scope: "world", config: false, type: Boolean, default: false },
    // The GM chose the lore sources (0.65.0): none ticked then stays none, never looked for again at login.
    sourcesChosen: { scope: "world", config: false, type: Boolean, default: false },
    // What the last Load settings replaced (0.65.0), for Undo the last load.
    settingsUndo: { scope: "world", config: false, type: Object, default: null },
    gmHeadings: { name: "LOREKEEPER.Settings.gmHeadings", hint: "LOREKEEPER.Settings.gmHeadingsHint", scope: "world", config: false, type: String, default: "" },
    dcs: { name: "LOREKEEPER.Settings.dcs", hint: "LOREKEEPER.Settings.dcsHint", scope: "world", config: false, type: String, default: "10 / 15 / 20" },
    gmRolls: { name: "LOREKEEPER.Settings.gmRolls", hint: "LOREKEEPER.Settings.gmRollsHint", scope: "world", config: false, type: Boolean, default: false },
    // 1.16.0 (D-LK1): what a player's roll does to the GM's card.
    // 1.16.0 (E3): the GM's Lorekeeper HUD buttons as one book, and which one a plain click runs.
    hudOneBook: { name: "LOREKEEPER.HudBook.Setting", hint: "LOREKEEPER.HudBook.SettingHint", scope: "client", config: false, type: Boolean, default: true },
    hudFavourite: { scope: "client", config: false, type: String, default: "dossier" },
    rollOpens: { name: "LOREKEEPER.RollOpens.Setting", hint: "LOREKEEPER.RollOpens.SettingHint", scope: "client", config: false, type: String, default: "closed" },
    popup: { name: "LOREKEEPER.Settings.popup", hint: "LOREKEEPER.Settings.popupHint", scope: "world", config: false, type: Boolean, default: true },
    // How the party learns (0.88.0): a clue at a time, or a whole band at a time as before.
    learnBy: { name: "LOREKEEPER.Settings.learnBy", hint: "LOREKEEPER.Settings.learnByHintPlain", scope: "world", config: false, type: String, default: "clues", choices: { clues: "LOREKEEPER.LearnBy.clues", bands: "LOREKEEPER.LearnBy.bands" } },
    privateKnowledge: { name: "LOREKEEPER.Settings.privateKnowledge", hint: "LOREKEEPER.Settings.privateKnowledgeHint", scope: "world", config: false, type: Boolean, default: false },
    personas: { name: "LOREKEEPER.Settings.personas", hint: "LOREKEEPER.Settings.personasHintScenes", scope: "world", config: false, type: Boolean, default: true },
    facesOn: { name: "LOREKEEPER.Settings.facesOn", hint: "LOREKEEPER.Settings.facesOnHint", scope: "world", config: false, type: Boolean, default: true },
    speechCounts: { name: "LOREKEEPER.Settings.speechCounts", hint: "LOREKEEPER.Settings.speechCountsHint", scope: "world", config: false, type: Boolean, default: true },
    combatCounts: { name: "LOREKEEPER.Settings.combatCounts", hint: "LOREKEEPER.Settings.combatCountsHint", scope: "world", config: false, type: Boolean, default: true },
    playersWeb: { name: "LOREKEEPER.Settings.playersWeb", hint: "LOREKEEPER.Settings.playersWebHint", scope: "world", config: false, type: Boolean, default: true },
    // The monster book's voice when no page of the GM's matches a creature: by the sources, the Skald, Van Richten, or none.
    monsterVoice: { name: "LOREKEEPER.Settings.monsterVoice", hint: "LOREKEEPER.Settings.monsterVoiceHint", scope: "world", config: false, type: String, default: "auto", choices: { auto: "LOREKEEPER.Voice.auto", sage: "LOREKEEPER.Voice.sage", skald: "LOREKEEPER.Voice.skald", vanrichten: "LOREKEEPER.Voice.vanrichten", off: "LOREKEEPER.Voice.off" } },
    // Each user's own ink: the Lorekeeper's text colours, and optionally Foundry's. Set from the Ink window, not the settings list.
    ink: { scope: "client", config: false, type: Object, default: {}, onChange: () => L.applyInk?.() },
    // The GM's colours for the whole table (0.41.0); each person's own (ink) lies over them, role by role.
    tableInk: { scope: "world", config: false, type: Object, default: {}, onChange: () => L.applyInk?.() },
    // The table's look (0.103.0): a preset, an accent, a text size, the portraits; and each person's own screen over it (4C).
    look: { scope: "world", config: false, type: Object, default: {}, onChange: () => { L.applyLook?.(); L.applyInk?.(); L.refreshCard?.(); } },
    // The table colour (window frame): "" follows a sibling module, then the campaign, then Sea; or sea, blood, forest, slate, own.
    tableColour: { scope: "world", config: false, type: String, default: "", onChange: () => { L.applyTable?.(); L.refreshCard?.(); } },
    tableColourOwn: { scope: "world", config: false, type: Object, default: {}, onChange: () => { L.applyTable?.(); L.refreshCard?.(); } },
    railFolded: { scope: "client", config: false, type: Boolean, default: false },
    // The Web's View drawer (0.103.0): this person's own view; the GM's saved ones; the one players start from.
    webLook: { scope: "client", config: false, type: Object, default: {}, onChange: () => { L.refreshWeb?.(); L.refreshMap?.(); } },
    webLooks: { scope: "world", config: false, type: Array, default: [] },
    // The Pinboard's look (0.104.0): a board of the GM's own (a preset or an image), card paper, whether players draw.
    boardLook: { scope: "world", config: false, type: Object, default: {}, onChange: () => { L.refreshCorks?.(); L.refreshBoardLook?.(); } },
    // The GM's own board packs (0.105.0): made in Board look or imported from another GM's file.
    boardPacks: { scope: "world", config: false, type: Array, default: [], onChange: () => L.refreshBoardLook?.() },
    // When this player last opened Answers (0.106.0): the GM's answers since then are new.
    answersSeen: { scope: "client", config: false, type: Number, default: 0 },
    // The Pinboard's practice cards (0.109.0, 20C): tried or skipped on this screen, never shown again here.
    pinboardPracticed: { scope: "client", config: false, type: Boolean, default: false },
    pinboardPracticeTried: { scope: "client", config: false, type: Array, default: [] },
    pinboardGmPracticed: { scope: "client", config: false, type: Boolean, default: false },
    pinboardGmPracticeTried: { scope: "client", config: false, type: Array, default: [] },
    // The asking tray (0.109.0, 22A) folded on this GM's screen.
    askTrayFolded: { scope: "client", config: false, type: Boolean, default: false, onChange: () => L.refreshAskTray?.() },
    webPlayersLook: { scope: "world", config: false, type: Object, default: {}, onChange: () => { if (!game.user?.isGM) { L.refreshWeb?.(); L.refreshMap?.(); } } },
    myScreen: { scope: "client", config: false, type: Object, default: {}, onChange: () => { L.applyLook?.(); L.applyInk?.(); L.refreshCard?.(); } },
    // Voices of the GM's own (0.41.0): each a file in the world's folder, listed here as { id, name, file, count, installedAt }.
    voices: { scope: "world", config: false, type: Array, default: [] },
    // The record as it stood before the last import, and when the last recap was posted.
    recordBackup: { scope: "world", config: false, type: Object, default: {} },
    lastRecapAt: { scope: "world", config: false, type: String, default: "" },
    // Whether a Size Up teaches factions and feuds (0.54.0): Auto is on, except in Curse of Strahd ("hidden unless i change it").
    factionRolls: { name: "LOREKEEPER.Settings.factionRolls", hint: "LOREKEEPER.Settings.factionRollsHint", scope: "world", config: false, type: String, default: "auto", choices: { auto: "LOREKEEPER.FactionRolls.auto", on: "LOREKEEPER.FactionRolls.on", off: "LOREKEEPER.FactionRolls.off" } },
    // 0.133.0 (faction clocks): whether players see the clocks the GM shows on factions they know; off until the GM turns it on.
    factionClocksShown: { scope: "world", config: false, type: Boolean, default: false, onChange: () => { L.refreshWeb?.(); L.refreshCorks?.(); L.drawMapPins?.(); } },
    // How a date reads when the world keeps no campaign calendar (0.49.0): the session it fell in, or the real day.
    dates: { name: "LOREKEEPER.Settings.dates", hint: "LOREKEEPER.Settings.datesHint", scope: "world", config: false, type: String, default: "sessions", choices: { sessions: "LOREKEEPER.Dates.sessions", real: "LOREKEEPER.Dates.real" } },
    // The date style The Lore's pages were last written in, so a change (or this version's first login) rewrites them once.
    loreDates: { scope: "world", config: false, type: String, default: "" },
    loreStyle: { scope: "world", config: false, type: Number, default: 0 },
    webFactions: { scope: "client", config: false, type: Boolean, default: false },
    // A failed Ask around still hears something: a rumour borrowed from another face, marked as such.
    rumours: { name: "LOREKEEPER.Settings.rumours", hint: "LOREKEEPER.Settings.rumoursHint", scope: "world", config: false, type: Boolean, default: true },
    // The other modules: dreams that name a face, and studies that finish, show the hero something of them.
    // Creatures the GM keeps a mystery, by name: a read of one gives only what the eye sees.
    mysteries: { scope: "world", config: false, type: Array, default: [] },
    // The ring on a creature's token when a read lands, on this client.
    readPulse: { name: "LOREKEEPER.SizeLook.Pulse", hint: "LOREKEEPER.SizeLook.PulseHint", scope: "client", config: false, type: Boolean, default: true },
    // The table's moments on this client (0.150.0): the small ones on the map and in chat, and the titles across the screen.
    // When this person last opened What happened and the gallery, by world (0.155.0): what is new since then moves once.
    storySeen: { scope: "client", config: false, type: Object, default: {} },
    moments: { name: "LOREKEEPER.Settings.moments", hint: "LOREKEEPER.Settings.momentsHint", scope: "client", config: false, type: Boolean, default: true },
    // Whether the GM was asked where the story stands (a table adding the Lorekeeper mid-campaign).
    storyAsked: { scope: "world", config: false, type: Boolean, default: false },
    chaptersTidied: { scope: "world", config: false, type: Boolean, default: false },
    chaptersKept: { scope: "world", config: false, type: Array, default: [], onChange: () => L.refreshCard?.() },
    // A mystery lifts when one of it falls in play.
    mysteryLift: { scope: "world", config: false, type: Boolean, default: true, name: "LOREKEEPER.Settings.mysteryLift", hint: "LOREKEEPER.Settings.mysteryLiftHint" },
    // Where the campaign stands: the chapter the night view, the recap and Ask around lean on.
    currentChapter: { scope: "world", config: false, type: String, default: "" },
    // 1.15.0 (D-LK2): the roll messages the card is done with (answered, told nothing, dismissed), so a reload brings back only the waiting ones.
    rowsHandled: { scope: "world", config: false, type: Object, default: {} },
    // 1.15.0 (D-LK2): Read my notes remembers the transcript tick.
    notesTranscript: { scope: "world", config: false, type: Boolean, default: false },
    // Marks on tokens: each user's own.
    tokenMarks: { name: "LOREKEEPER.Settings.tokenMarks", hint: "LOREKEEPER.Settings.tokenMarksHint", scope: "client", config: false, type: Boolean, default: true },
    // 0.132.0 (lore on the map): the pins on the scene, each user's own to hide.
    lorePins: { name: "LOREKEEPER.MapPin.Setting", hint: "LOREKEEPER.MapPin.SettingHint", scope: "client", config: false, type: Boolean, default: true, onChange: () => L.drawMapPins?.() },
    // Each user's own notes on faces, by key: the window shows each user only their own. 0.127.0 (review): kept on the user, not the browser, so they follow the player and a shared browser shows them to no one else; like every world setting the data reaches each client, so the hint promises only what the window does (MyNoteHintOwn).
    playerNotes: { scope: "user", config: false, type: Object, default: {} },
    // Read my notes (0.69.0): the other names the GM's weekly notes use, one "name = who" a line, kept for next week.
    notesNames: { scope: "world", config: false, type: String, default: "" },
    // A player's double click on a token they do not own opens its face's dossier, not a sheet (0.71.0, the ask).
    // 0.134.0: what Lorekeeper tells by itself (Ask around, rumours, research, the letter) leaves out what the spoiler check flags.
    // 0.134.0: a note to the GM when someone met for the first time could spoil.
    spoilerMeet: { name: "LOREKEEPER.Spoiler.Meet", hint: "LOREKEEPER.Spoiler.MeetHint", scope: "world", config: false, type: Boolean, default: true },
    spoilerGuard: { name: "LOREKEEPER.Spoiler.Guard", hint: "LOREKEEPER.Spoiler.GuardHint", scope: "world", config: false, type: Boolean, default: true },
    spoilerCheck: { name: "LOREKEEPER.Settings.spoilerCheck", hint: "LOREKEEPER.Settings.spoilerCheckHint", scope: "world", config: false, type: Boolean, default: true },
    doubleClickDossier: { name: "LOREKEEPER.Settings.doubleClickDossier", hint: "LOREKEEPER.Settings.doubleClickDossierHint", scope: "world", config: false, type: Boolean, default: true },
    // What each band reveals and what the bands are called (0.101.0).
    sizeUpFacts: { name: "LOREKEEPER.Facts.Title", scope: "world", config: false, type: Object, default: {} },
    sizeUpFightOnly: { name: "LOREKEEPER.Facts.FightOnly", scope: "world", config: false, type: Boolean, default: true },
    bandWords: { name: "LOREKEEPER.BandWords.Title", scope: "world", config: false, type: Object, default: {} },
    // Masking by itself (0.167.0, the toggle): a named NPC whose nameplate hides the name is met as a stranger.
    maskStrangers: { name: "LOREKEEPER.Settings.maskStrangers", hint: "LOREKEEPER.Settings.maskStrangersHint", scope: "world", config: false, type: Boolean, default: true },
    maskTokens: { name: "LOREKEEPER.Settings.maskTokens", hint: "LOREKEEPER.Settings.maskTokensHint", scope: "world", config: false, type: Boolean, default: true },
    // The session saga (0.82.0, from the Grand Bazaar): what End the session tells by default (the window can leave one out of a page).
    sagaBattle: { name: "LOREKEEPER.Saga.Setting.battle", hint: "LOREKEEPER.Saga.Setting.battleHint", scope: "world", config: false, type: Boolean, default: true },
    sagaHarvest: { name: "LOREKEEPER.Saga.Setting.harvest", hint: "LOREKEEPER.Saga.Setting.harvestHint", scope: "world", config: false, type: Boolean, default: true },
    sagaMarket: { name: "LOREKEEPER.Saga.Setting.market", hint: "LOREKEEPER.Saga.Setting.marketHint", scope: "world", config: false, type: Boolean, default: true },
    sagaLore: { name: "LOREKEEPER.Saga.Setting.lore", hint: "LOREKEEPER.Saga.Setting.loreHint", scope: "world", config: false, type: Boolean, default: true },
    sagaLearned: { name: "LOREKEEPER.Saga.Setting.learned", hint: "LOREKEEPER.Saga.Setting.learnedHint", scope: "world", config: false, type: Boolean, default: true },
    sagaTables: { name: "LOREKEEPER.Saga.Setting.tables", hint: "LOREKEEPER.Saga.Setting.tablesHint", scope: "world", config: false, type: Boolean, default: true },
    sagaRolls: { name: "LOREKEEPER.Saga.Setting.rolls", hint: "LOREKEEPER.Saga.Setting.rollsHint", scope: "world", config: false, type: Boolean, default: true },
    // The night's dreams, from the Raiders Suite's hand-over (its api.mark): in the saga and on the Last time card.
    // 1.16.0 (C3): Begin tonight opens when a session begins.
    beginTonight: { name: "LOREKEEPER.Begin.Setting", hint: "LOREKEEPER.Begin.SettingHint", scope: "world", config: false, type: Boolean, default: true },
    // 2026-11-27 (while you were away, look A): faction clocks move with time away and the GM reads one page at Begin tonight;
    // nothing shows until a clock is set to move with time away. The page itself (its seed, the GM's picks) is the GM's.
    whileAway: { name: "LOREKEEPER.WhileAway.Setting", hint: "LOREKEEPER.WhileAway.SettingHint", scope: "world", config: false, type: Boolean, default: true },
    whileAwayPage: { scope: "world", config: false, type: Object, default: {} },
    // Between the nights: the players' "The world moved" card kept on a page in the Lore, newest first; off takes the page out.
    whileAwayLore: { name: "LOREKEEPER.Between.Setting", hint: "LOREKEEPER.Between.SettingHint", scope: "world", config: false, type: Boolean, default: true, onChange: () => L.syncFactionPagesSoon?.() },
    sagaEpic: { name: "LOREKEEPER.Saga.Section.epic", hint: "LOREKEEPER.Saga.EpicHint", scope: "world", config: false, type: Boolean, default: true },
    sagaDreams: { name: "LOREKEEPER.Saga.Setting.dreams", hint: "LOREKEEPER.Saga.Setting.dreamsHint", scope: "world", config: false, type: Boolean, default: true },
    // The night's fights, from Marshal's records (its api.fights): in the saga and on the Last time card.
    sagaFights: { name: "LOREKEEPER.Saga.Setting.fights", hint: "LOREKEEPER.Saga.Setting.fightsHint", scope: "world", config: false, type: Boolean, default: true },
    // 1.42.0: the party's stash, from Party Stash's log (its api.moves): what went in, who took what, what was sold.
    sagaStash: { name: "LOREKEEPER.Saga.Setting.stash", hint: "LOREKEEPER.Saga.Setting.stashHint", scope: "world", config: false, type: Boolean, default: true },
    // 1.63.0: what the heirlooms gained, from Ancestral Weapons (its api.sagaSpan): points, deeds, upgrades, rarity.
    sagaHeirlooms: { name: "LOREKEEPER.Saga.Setting.heirlooms", hint: "LOREKEEPER.Saga.Setting.heirloomsHint", scope: "world", config: false, type: Boolean, default: true },
    // The session clock (0.84.0): a session starts, asks at three hours and ends itself half an hour later.
    sessionClock: { name: "LOREKEEPER.SessionClock.Setting.on", hint: "LOREKEEPER.SessionClock.Setting.onHint", scope: "world", config: false, type: Boolean, default: true, onChange: () => { L.clockRedraw?.(); L.refreshCard?.(); } },
    sessionClockPlayers: { name: "LOREKEEPER.SessionClock.Setting.players", hint: "LOREKEEPER.ClockSteer.NeededHint", scope: "world", config: false, type: Number, default: 0, onChange: () => L.clockRedraw?.() },
    sessionClockStartMin: { name: "LOREKEEPER.SessionClock.Setting.start", hint: "LOREKEEPER.SessionClock.Setting.startHint", scope: "world", config: false, type: Number, default: 10 },
    sessionClockAskHours: { name: "LOREKEEPER.SessionClock.Setting.ask", hint: "LOREKEEPER.SessionClock.Setting.askHint", scope: "world", config: false, type: Number, default: 3 },
    sessionClockGraceMin: { name: "LOREKEEPER.SessionClock.Setting.grace", hint: "LOREKEEPER.SessionClock.Setting.graceHint", scope: "world", config: false, type: Number, default: 30 },
    // 0.135.0 : who sees it, a break, a warning, a length; and hidden on one screen.
    // 0.136.0: the session count put right (sessions played before Lorekeeper kept count); set from the Session tab.
    sessionNumberShift: { scope: "world", config: false, type: Number, default: 0, onChange: () => { L.clockRedraw?.(); L.refreshCard?.(); } },
    sessionClockShown: { name: "LOREKEEPER.ClockPill.Shown", hint: "LOREKEEPER.ClockPill.ShownHint", scope: "world", config: false, type: String, default: "gm", onChange: () => L.clockRedraw?.() },
    sessionClockBreakMin: { name: "LOREKEEPER.ClockPill.Break", hint: "LOREKEEPER.ClockPill.BreakHint", scope: "world", config: false, type: Number, default: 0 },
    sessionClockWarnMin: { name: "LOREKEEPER.ClockPill.Warn", hint: "LOREKEEPER.ClockPill.WarnHint", scope: "world", config: false, type: Number, default: 10 },
    sessionClockLengthMin: { name: "LOREKEEPER.ClockPill.Length", hint: "LOREKEEPER.ClockPill.LengthHint", scope: "world", config: false, type: Number, default: 0 },
    sessionClockHidden: { name: "LOREKEEPER.ClockPill.Hidden", hint: "LOREKEEPER.ClockPill.HiddenHint", scope: "client", config: false, type: Boolean, default: false, onChange: () => L.clockRedraw?.() },
    sessionClockEmptyMin: { name: "LOREKEEPER.SessionClock.Setting.emptyThin", hint: "LOREKEEPER.SessionClock.Setting.emptyThinHint", scope: "world", config: false, type: Number, default: 20 },
    // 1.39.0 (the GM: a switch and a slider): end the session by itself when the table thins to this many players or fewer.
    sessionClockStopThin: { name: "LOREKEEPER.SessionClock.Setting.stopThin", hint: "LOREKEEPER.SessionClock.Setting.stopThinHint", scope: "world", config: false, type: Boolean, default: true, onChange: () => L.clockRedraw?.() },
    sessionClockStopAt: { name: "LOREKEEPER.SessionClock.Setting.stopAt", hint: "LOREKEEPER.SessionClock.Setting.stopAtHint", scope: "world", config: false, type: Number, range: { min: 0, max: 8, step: 1 }, default: 1, onChange: () => L.clockRedraw?.() },
    // The running session: kept in the world, so a GM's reload or a restart keeps it; every GM's notice and hourglass follow it.
    // Last time at the board (0.109.0, 21A): a card to everyone as a session starts. The asking tray (22A) for GMs over the scene.
    // Reads that answer the moment (0.111.0): the voice of opening lines, reads a fight allows, the GM's Is it true? card.
    // Hero lines (0.140.0): how often a hero's own line opens their whisper (never, some, half, always); the lines sit on each hero.
    heroLinesShare: { scope: "world", config: false, type: String, default: "some" },
    openerVoice: { name: "LOREKEEPER.OpenerVoice.Setting", hint: "LOREKEEPER.OpenerVoice.SettingHint", scope: "world", config: false, type: String, default: "auto" },
    sizeUpsPerFight: { name: "LOREKEEPER.Fight.CapSetting", hint: "LOREKEEPER.Fight.CapSettingHint", scope: "world", config: false, type: Number, default: 2 },
    // How many different characters may size up in one fight (0.167.0, the GM: "a stopping point for how many people can size up
    // in a combat"); 0 is no limit. Drawn as a slider on the Learn tab.
    sizeUpPeoplePerFight: { name: "LOREKEEPER.Fight.PeopleSetting", hint: "LOREKEEPER.Fight.PeopleSettingHint", scope: "world", config: false, type: Number, range: { min: 0, max: 8, step: 1 }, default: 0 },
    // Aspects for faces with no profile (0.115.0): on, tied to the world's faces, and the GM's own table lines by tone.
    aspectsOn: { name: "LOREKEEPER.Aspects.Setting", hint: "LOREKEEPER.Aspects.SettingHint", scope: "world", config: false, type: Boolean, default: true },
    sizeUpVoice: { name: "LOREKEEPER.SizeVoice.Setting", hint: "LOREKEEPER.SizeVoice.SettingHintPlain", scope: "world", config: false, type: Boolean, default: true },
    // The campaign's villain tells the Size Up (0.185.0): Vecna, in Eve of Ruin, mocking the reader. Off, the book's voice.
    // Size Up by itself (1.37.0): every player character gets it as it is made or handed to a player.
    sizeUpAuto: { name: "LOREKEEPER.SizeAuto.Setting", hint: "LOREKEEPER.SizeAuto.SettingHint", scope: "world", config: false, type: Boolean, default: true },
    // The Size Up moment (1.50.0, owner approved 2026-12-04): told by the voice, the appraising eye, ink and seal, or the old
    // carved ring; and Van Richten's way when he tells it (the lantern's light, salt and stakes, or salt and stakes on the undead).
    sizeUpLook: { name: "LOREKEEPER.SizeLook.Setting", hint: "LOREKEEPER.SizeLook.SettingHint", scope: "world", config: false, type: String, default: "voice" },
    vanRichtenWay: { name: "LOREKEEPER.SizeLook.VrSetting", hint: "LOREKEEPER.SizeLook.VrSettingHint", scope: "world", config: false, type: String, default: "light" },
    sizeUpVillain: { name: "LOREKEEPER.SizeVoice.Villain", hint: "LOREKEEPER.SizeVoice.VillainHint", scope: "world", config: false, type: Boolean, default: true },
    // The voice library (1.47.0): each voice's how often and how much, and the voices the GM wrote. Set in its own window.
    sizeUpVoices: { scope: "world", config: false, type: Object, default: {} },
    sizeUpOwnVoices: { scope: "world", config: false, type: Array, default: [] },
    // Voices and tells (1.83.0): the GM's own wording over the voices' lines, and which lines they have checked.
    voiceEdits: { scope: "world", config: false, type: Array, default: [] },
    voiceChecked: { scope: "world", config: false, type: Array, default: [] },
    // How much a read of a person tells (1.0.0, trimmed): Full, Simple, or Custom with its switches; picking Full or Simple sets them.
    readDepth: { name: "LOREKEEPER.ReadDepth.Setting", hint: "LOREKEEPER.ReadDepth.SettingHint", scope: "world", config: false, type: String, default: "full", onChange: (v) => L.applyReadDepth?.(v) },
    momentReads: { name: "LOREKEEPER.Moment.Setting", hint: "LOREKEEPER.Moment.SettingHint", scope: "world", config: false, type: Boolean, default: true },
    // Health moves a Size Up (0.171.0).
    // Size Up costs a bonus action in a fight (0.173.0): one a round, asked before a second, marked on the tracker.
    sizeUpBonus: { name: "LOREKEEPER.SizeBonus.Setting", hint: "LOREKEEPER.SizeBonus.SettingHint", scope: "world", config: false, type: Boolean, default: true },
    // 0.180.0 : a reader of the same calling reads better; a read that misses badly is sure of something false.
    kinReads: { name: "LOREKEEPER.Kin.Setting", hint: "LOREKEEPER.Kin.SettingHint", scope: "world", config: false, type: Boolean, default: true },
    // 0.184.0 : a named creature that can talk is read as a person out of a fight.
    talkersRead: { name: "LOREKEEPER.Talkers.Setting", hint: "LOREKEEPER.Talkers.SettingHint", scope: "world", config: false, type: Boolean, default: true },
    misreads: { name: "LOREKEEPER.Misread.Setting", hint: "LOREKEEPER.Misread.SettingHint", scope: "world", config: false, type: Boolean, default: true },
    healthSizeUp: { name: "LOREKEEPER.Health.Setting", hint: "LOREKEEPER.Health.SettingHint", scope: "world", config: false, type: Boolean, default: true },
    // A persona's own lore on a knowledge roll (0.124.0).
    personaLore: { name: "LOREKEEPER.PersonaLore.Setting", hint: "LOREKEEPER.PersonaLore.SettingHint", scope: "world", config: false, type: Boolean, default: true },
    aspectsTie: { name: "LOREKEEPER.Aspects.Tie", hint: "LOREKEEPER.Aspects.TieHint", scope: "world", config: false, type: Boolean, default: true },
    aspectTables: { scope: "world", config: false, type: Object, default: {} },
    // Each campaign's voice for Tells and Heart (0.116.0, 33C): setting, words used and never used, what stays secret.
    campaignVoice: { scope: "world", config: false, type: Object, default: {} },
    sizeUpAsk: { name: "LOREKEEPER.SizeAsk.Setting", hint: "LOREKEEPER.SizeAsk.SettingHint", scope: "world", config: false, type: Boolean, default: true },
    insightReads: { name: "LOREKEEPER.InsightReads.Setting", hint: "LOREKEEPER.InsightReads.SettingHint", scope: "world", config: false, type: Boolean, default: true },
    insightTruth: { name: "LOREKEEPER.Truth.Setting", hint: "LOREKEEPER.Truth.SettingHint", scope: "world", config: false, type: Boolean, default: true },
    lastTimeCard: { name: "LOREKEEPER.LastTime.Pinboard", hint: "LOREKEEPER.LastTime.SettingHint", scope: "world", config: false, type: Boolean, default: true },
    askTray: { name: "LOREKEEPER.AskTray.Setting", hint: "LOREKEEPER.AskTray.SettingHint", scope: "world", config: false, type: Boolean, default: true, onChange: () => L.refreshAskTray?.() },
    sessionClockState: { scope: "world", config: false, type: Object, default: {}, onChange: () => { L.clockRedraw?.(); L.refreshCard?.(); } },
    // Where the last session ended ({ since, count, worldSince }): empty until the first saga, or until the Bazaar's are taken over once.
    sagaMarks: { scope: "world", config: false, type: Object, default: {} },
    // The hit points player characters lost, kept as they fall, for Rolls of the Night (the newest 2000).
    rollsTaken: { scope: "world", config: false, type: Array, default: [] },
    // Which parts under a dossier's face this user keeps open (0.128.0).
    dossierFolds: { scope: "client", config: false, type: Object, default: {} },
    // The dossier docking beside an NPC sheet: each user's own choice.
    dossierWithSheet: { name: "LOREKEEPER.Settings.dossierWithSheet", hint: "LOREKEEPER.Settings.dossierWithSheetHint", scope: "client", config: false, type: Boolean, default: true },
    // The headings this person folded in the Settings tab (0.178.0), by heading id.
    settingsFolded: { scope: "client", config: false, type: Array, default: [] },
    // Tables the players roll (1.4.0): the RollTable folder the GM picks, and the GM's list of its tables for players' screens
    // ({ id, name, left, total, done }), since a player may not see the tables themselves.
    trackedTables: { name: "LOREKEEPER.Tracked.Setting", hint: "LOREKEEPER.Tracked.SettingHintShelf", scope: "world", config: false, type: String, default: "", onChange: () => { L.trackedTablesChanged?.(); L.refreshTables?.(); } },
    trackedTablesList: { scope: "world", config: false, type: Array, default: [], onChange: () => { L.refreshWeb?.(); L.tablesPillRedraw?.(); } },
    // The night, end to end (1.8.0): End the session's ticks, tonight's beats, the cliffhanger, Next time, who came, letters sent, the quiet nudge.
    endSteps: { scope: "world", config: false, type: Object, default: {} },
    sessionBeats: { scope: "world", config: false, type: Array, default: [], onChange: () => L.refreshCard?.() },
    cliffhanger: { scope: "world", config: false, type: Object, default: {} },
    nextTime: { scope: "world", config: false, type: Object, default: {}, onChange: () => { L.refreshCard?.(); L.refreshWeb?.(); } },
    sessionSeen: { scope: "world", config: false, type: Object, default: {} },
    awaySent: { scope: "world", config: false, type: Object, default: {} },
    quietNudge: { name: "LOREKEEPER.Quiet.Setting", hint: "LOREKEEPER.Quiet.SettingHint", scope: "world", config: false, type: Boolean, default: true },
    quietMin: { name: "LOREKEEPER.Quiet.SettingMin", hint: "LOREKEEPER.Quiet.SettingMinHint", scope: "world", config: false, type: Number, default: 60 }
  };

  /**
   * The headings (0.178.0): every setting a GM or player can set sits under one plain heading, a few
   * headings to each group of the Settings tab, in the order drawn. `keys` holds setting keys and the tab's button rows; a button
   * stands for the settings its window sets (What each band reveals holds the facts and Weak spots only in a fight). Kept here, not
   * in settings-panel.js, so Configure Settings can use them on a server that has not loaded the tab.
   */
  L.SETTING_HEADINGS = Object.freeze([
    { id: "campaign", group: "campaign", label: "LOREKEEPER.SetHead.campaign", keys: ["campaign", "theme", "bookTitle", "bookCover", "dates"] },
    { id: "voices", group: "voices", label: "LOREKEEPER.SetHead.voices", keys: ["teller", "voiceDesk", "sizeUpVoice", "sizeUpVoices", "sizeUpVillain", "monsterVoice", "openerVoice", "voice", "aspects", "heroLines"] },
    { id: "packs", group: "campaign", label: "LOREKEEPER.SetHead.packs", keys: ["packSave", "packInstall", "packRemove", "packJournal", "packExport"] },
    { id: "learnHow", group: "learn", label: "LOREKEEPER.SetHead.learnHow", keys: ["learnBy", "dcs", "bandWords", "rollOpens", "popup", "privateKnowledge", "rumours", "factionRolls"] },
    { id: "sizeUp", group: "learn", label: "LOREKEEPER.SetHead.sizeUp", keys: ["sizeUpAuto", "sizeUpAsk", "sizeUpsPerFight", "sizeUpPeoplePerFight", "sizeUpBonus", "healthSizeUp", "sizeUpLook", "vanRichtenWay", "factsTable", "sizeUpFacts", "sizeUpFightOnly"] },
    { id: "readPeople", group: "learn", label: "LOREKEEPER.SetHead.readPeople", keys: ["readDepth", "insightReads", "insightTruth", "aspectsOn", "aspectsTie", "momentReads", "kinReads", "misreads", "talkersRead", "aiProfiles"] },
    { id: "spoilers", group: "learn", label: "LOREKEEPER.SetHead.spoilers", keys: ["spoilerGuard", "spoilerMeet", "mysteries", "mysteryLift"] },
    { id: "meeting", group: "people", label: "LOREKEEPER.SetHead.meeting", keys: ["facesOn", "speechCounts", "combatCounts", "maskStrangers", "maskTokens", "spoilerCheck"] },
    { id: "personas", group: "people", label: "LOREKEEPER.SetHead.personas", keys: ["personas", "personaLore"] },
    { id: "table", group: "people", label: "LOREKEEPER.SetHead.table", keys: ["playersWeb", "doubleClickDossier", "hudOneBook", "factionClocksShown", "askTray"] },
    { id: "clock", group: "session", label: "LOREKEEPER.SetHead.clock", keys: ["sessionClock", "sessionClockShown", "sessionClockPlayers", "beginTonight", "whileAway", "whileAwayLore", "sessionClockStartMin", "sessionClockLengthMin", "sessionClockAskHours", "sessionClockGraceMin", "sessionClockBreakMin", "sessionClockWarnMin", "sessionClockStopThin", "sessionClockStopAt", "sessionClockEmptyMin", "quietNudge", "quietMin"] },
    { id: "saga", group: "session", label: "LOREKEEPER.SetHead.saga", keys: ["lastTimeCard", "sagaTells", "sagaBattle", "sagaHarvest", "sagaMarket", "sagaLore", "sagaRolls", "sagaLearned", "sagaTables", "sagaDreams", "sagaEpic", "sagaFights", "sagaStash", "sagaHeirlooms"] },
    { id: "tables", group: "session", label: "LOREKEEPER.SetHead.tables", keys: ["trackedTables"] },
        { id: "onMap", group: "screen", label: "LOREKEEPER.SetHead.onMap", keys: ["tokenMarks", "readPulse", "lorePins"] },
    { id: "motion", group: "screen", label: "LOREKEEPER.SetHead.motion", keys: ["moments", "sound", "dossierWithSheet", "sessionClockHidden"] },
    { id: "testing", group: "advanced", label: "LOREKEEPER.SetHead.testing", keys: ["gmRolls", "gmHeadings"], startFolded: true },
    { id: "copy", group: "advanced", label: "LOREKEEPER.SetHead.copy", keys: ["settingsExport", "settingsImport", "settingsUndo"] }
  ].map((h) => Object.freeze({ ...h, keys: Object.freeze(h.keys) })));
  /** The settings with words of their own: every one a GM or player can see and set somewhere. */
  L.settingsListed = () => Object.keys(SETTINGS).filter((k) => SETTINGS[k].name);
  /** The heading a setting or button row sits under, or null. */
  L.settingHeadingOf = (key) => L.SETTING_HEADINGS.find((h) => h.keys.includes(key)) ?? null;
  /** The folded headings with one folded or opened; null when nothing changes. */
  L.foldsAfter = (folded, id, shut) => {
    const now = [...new Set((Array.isArray(folded) ? folded : []).map(String))];
    if (!id || now.includes(id) === !!shut) return null;
    return shut ? [...now, id] : now.filter((x) => x !== id);
  };
  /**
   * How much a read tells (1.0.0, trimmed): the switches each choice sets, and which the world has now, by its switches;
   * "custom" when the GM chose it or the switches match neither.
   */
  L.READ_SWITCHES = Object.freeze(["insightTruth", "momentReads", "kinReads", "talkersRead", "misreads"]);
  L.READ_DEPTHS = Object.freeze({ full: Object.freeze({ insightTruth: true, momentReads: true, kinReads: true, talkersRead: true, misreads: true }),
    simple: Object.freeze({ insightTruth: true, momentReads: true, kinReads: false, talkersRead: false, misreads: false }) });
  L.readDepthNow = (get = L.setting) => {
    if (get("readDepth") === "custom") return "custom";
    const on = (k) => get(k) !== false;
    return Object.entries(L.READ_DEPTHS).find(([, p]) => L.READ_SWITCHES.every((k) => on(k) === p[k]))?.[0] ?? "custom";
  };
  /** Full or Simple chosen: the GM's client sets the switches to match; Custom leaves them as they are. */
  L.applyReadDepth = async (v) => {
    const p = L.READ_DEPTHS[v];
    if (!p || !game.user?.isGM) return;
    for (const k of L.READ_SWITCHES) if (L.setting(k) !== p[k]) await game.settings.set(L.ID, k, p[k]);
    L.refreshCard?.();
  };
  /** Saves a heading folded or opened on this screen; one that starts folded, or a More, keeps "+id" while open. */
  L.saveFold = (id, shut) => {
    const starts = String(id).endsWith(".more") || !!L.SETTING_HEADINGS.find((h) => h.id === id)?.startFolded;
    const next = starts ? L.foldsAfter(L.setting("settingsFolded"), `+${id}`, !shut) : L.foldsAfter(L.setting("settingsFolded"), id, shut);
    if (next) game.settings.set(L.ID, "settingsFolded", next)?.catch?.((err) => console.warn(`${L.ID} | settings fold`, err));
  };
  /**
   * Configure Settings on a server that has not loaded the Settings tab (every option is listed there then): each heading over its
   * settings, with how many, folding at a press as the tab does.
   */
  L.dressFoundrySettings = (html) => {
    const root = typeof html?.querySelector === "function" ? html : html?.[0];
    const tab = root?.querySelector?.(`section.tab[data-tab="${L.ID}"]`) ?? root?.querySelector?.(`[data-tab="${L.ID}"]`);
    if (!tab || tab.querySelector(".lk-fset-head")) return;
    const rowOf = (key) => tab.querySelector(`[name="${L.ID}.${key}"]`)?.closest?.(".form-group") ?? null;
    const first = tab.querySelector(".form-group");
    if (!first) return;
    const mark = globalThis.document.createComment("lk-headings");
    first.before(mark);
    const folded = new Set(L.setting("settingsFolded") ?? []);
    const t = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));
    const frag = globalThis.document.createDocumentFragment();
    for (const h of L.SETTING_HEADINGS) {
      const rows = h.keys.map(rowOf).filter(Boolean);
      if (!rows.length) continue;
      const head = globalThis.document.createElement("h3");
      head.className = "lk-fset-head";
      head.innerHTML = `<button type="button" data-lk-fold="${L.escape(h.id)}"><span>${L.escape(t(h.label))}</span>`
        + `<span class="lk-set-fold-n" title="${L.escape(t("LOREKEEPER.SetHead.Count", { n: rows.length }))}">${rows.length}</span></button>`;
      const btn = head.querySelector("button");
      const fold = (shut) => { head.classList.toggle("folded", shut); btn.setAttribute("aria-expanded", shut ? "false" : "true"); for (const r of rows) r.classList.toggle("lk-fset-hidden", shut); };
      fold(folded.has(h.id));
      btn.addEventListener("click", (ev) => { ev.preventDefault(); const shut = !head.classList.contains("folded"); fold(shut); L.saveFold(h.id, shut); });
      frag.append(head, ...rows);
    }
    mark.replaceWith(frag);
  };

  /**
   * 1.45.0: Foundry's own Configure Settings list takes the Settings tab's short lines (1.40.0). A Lorekeeper row there whose
   * hint has one (LOREKEEPER.Short.<key>; a menu's key is the part after the dot of "the-lorekeeper.<key>") shows that line,
   * with the whole hint behind a small ? that opens under it. With the tab that is the one button, Lorekeeper settings; on a
   * server still serving the old list of files, every option listed there. Players' rows too; a second render changes nothing.
   */
  L.shortenFoundryHints = (html) => {
    const root = typeof html?.querySelector === "function" ? html : html?.[0];
    if (!root?.querySelector) return;
    const t = (k) => game.i18n.localize(k);
    const rows = [
      ...[...(game.settings?.settings ?? [])].filter(([, cfg]) => cfg?.config).map(([id, cfg]) => [id, `[name="${id}"]`, cfg]),
      ...[...(game.settings?.menus ?? [])].map(([id, cfg]) => [id, `button[data-key="${id}"]`, cfg])
    ];
    for (const [id, selector, cfg] of rows) {
      if (cfg?.namespace !== L.ID || typeof cfg.hint !== "string" || !String(id).startsWith(`${L.ID}.`)) continue;
      const shortKey = `LOREKEEPER.Short.${String(id).slice(L.ID.length + 1)}`;
      if (!game.i18n.has(shortKey)) continue;
      const hint = root.querySelector(selector)?.closest?.(".form-group")?.querySelector?.(".hint");
      if (!hint || hint.dataset.lkShort) continue;
      hint.dataset.lkShort = "1";
      const help = L.escape(t("LOREKEEPER.SettingsTab.MoreHelp"));
      hint.innerHTML = `${L.escape(t(shortKey))} <details class="lk-fhelp"><summary title="${help}" aria-label="${help}">?</summary><span class="lk-fhelp-full">${L.escape(t(cfg.hint))}</span></details>`;
    }
  };

  /** A setting's registered default (0.59.0: Settings dots a setting changed from it and offers Reset). */
  L.settingDefault = (key) => { const d = SETTINGS[key]?.default; return d && typeof d === "object" ? structuredClone(d) : d; };
  L.registerSettings = () => {
    // A server still serving the old list of files has not loaded the Settings tab (settings-panel.js): every option stays in Configure Settings until the world restarts.
    const tab = !!L.settingsModel;
    for (const [key, data] of Object.entries(SETTINGS)) game.settings.register(L.ID, key, { ...data, ...(data.name && !tab ? { config: true } : {}) });
    // Every option in Configure Settings, then: under the tab's headings (0.178.0).
    // 1.45.0: and either way, each long hint there one short line with a ? (L.shortenFoundryHints).
    Hooks.on("renderSettingsConfig", (app, html) => {
      if (!tab) { try { L.dressFoundrySettings(html); } catch (err) { console.warn(`${L.ID} | settings headings`, err); } }
      try { L.shortenFoundryHints(html); } catch (err) { console.warn(`${L.ID} | settings short lines`, err); }
    });
    // One button in Configure Settings: the GM's Settings tab, or a player's colours and screen.
    if (L.SettingsMenu && tab) game.settings.registerMenu(L.ID, "settingsMenu", { name: "LOREKEEPER.SettingsMenu.Name", label: "LOREKEEPER.SettingsMenu.Label", hint: "LOREKEEPER.SettingsMenu.HintFold", icon: "fa-solid fa-sliders", type: L.SettingsMenu, restricted: false });
  };

  /** A setting's value, or its default when the world cannot answer. */
  L.setting = (key) => {
    try {
      const v = game.settings.get(L.ID, key);
      return v === undefined ? structuredClone(SETTINGS[key]?.default) : v;
    } catch {
      return structuredClone(SETTINGS[key]?.default);
    }
  };

  /** The three DCs from "10 / 15 / 20"; the defaults when the line does not parse. */
  L.dcsSetting = () => {
    const m = /^\s*(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(String(L.setting("dcs") ?? ""));
    return m ? { common: Number(m[1]), learned: Number(m[2]), secret: Number(m[3]) } : { ...L.DEFAULT_DCS };
  };

  /** The GM's own GM-only headings, lowercased. */
  L.extraSecret = () => String(L.setting("gmHeadings") ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  /** What a Load settings replaces, kept so Undo the last load can put it back (0.65.0). */
  L.settingsUndoOf = (changes, { file = "", at = null } = {}) => ({ file, at, values: (changes ?? []).map((c) => ({ key: c.key, value: c.from })) });
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/settings.js");
