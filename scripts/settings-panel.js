globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The Settings tab (0.41.0): every option of the module in one place, in
// groups, each saved the moment it changes; and the colours panel, by role,
// shared by the GM's tab and a player's window. Pure: values and words in,
// HTML out. ink.js and card.js bind it to the world.
(() => {
  const L = globalThis.Lorekeeper;
  const esc = (s) => L.escape(String(s ?? ""));

  /**
   * The groups and what each holds, by setting key; `button` rows open a window of their own (0.59.0:
   * grouped by what the GM is deciding). `players` marks what players see; `requires` a module that must be on, or a list
   * of which any one will do (0.96.1: the Raiders Suite now carries the Mark and Downtime); `hint` a hint of its own (a
   * campaign-neutral one where the first named a campaign); `label` words of its own (the saga's, 0.82.0).
   */
  L.SETTINGS_GROUPS = Object.freeze([
    { id: "campaign", gm: true, rows: [{ key: "campaign", kind: "pack", players: true }, { key: "theme", kind: "choice", choices: [["auto", "LOREKEEPER.Theme.auto"], ["norse", "LOREKEEPER.Theme.norse"], ["gothic", "LOREKEEPER.Theme.gothic"], ["lich", "LOREKEEPER.Theme.lich"], ["scholar", "LOREKEEPER.Theme.scholar"]] }, { key: "bookTitle", kind: "text" }, { key: "bookCover", kind: "bool", label: "LOREKEEPER.Settings.bookShut", hint: "LOREKEEPER.Settings.bookShutHint", more: true },
      { key: "dates", kind: "choice", choices: [["sessions", "LOREKEEPER.Dates.sessions"], ["real", "LOREKEEPER.Dates.real"]], players: true, more: true },
      // A pack from this world, and one installed (0.60.0: "A and C"): as a file, or as a journal to edit.
      { button: "packSave", label: "LOREKEEPER.PackFile.Save", hint: "LOREKEEPER.PackFile.SaveHint", more: true }, { button: "packInstall", label: "LOREKEEPER.PackFile.Install", hint: "LOREKEEPER.PackFile.InstallHint", more: true },
      { button: "packRemove", label: "LOREKEEPER.PackFile.Remove", hint: "LOREKEEPER.PackFile.RemoveHint", more: true },
      { button: "packJournal", label: "LOREKEEPER.PackFile.MakeJournal", hint: "LOREKEEPER.PackFile.MakeJournalHint", more: true }, { button: "packExport", label: "LOREKEEPER.PackFile.Export", hint: "LOREKEEPER.PackFile.ExportHint", more: true }],
      tools: ["gettingStarted", "addGuide", "addExample", "trySizeUp"] },
    // The journals and folders the lore is read from, as a tree to tick (0.49.0); drawn by sourcesPanelHtml.
    // Catch up (0.95.0) in place of Story so far, Read the chapters, Read the chat log and Read my notes.
    { id: "sources", gm: true, rows: [], tools: ["catchUp"] },
    // The Factions editor (0.60.0: "B and C"); drawn by factionsEditorHtml.
    { id: "factions", gm: true, rows: [] },
    // This world's own persona names (0.60.0); drawn by personaNamesPanelHtml.
    { id: "names", gm: true, rows: [] },
    // How the party learns comes first (0.94.0).
    { id: "learn", gm: true, rows: [{ key: "learnBy", kind: "choice", choices: [["clues", "LOREKEEPER.LearnBy.clues"], ["bands", "LOREKEEPER.LearnBy.bands"]], hint: "LOREKEEPER.Settings.learnByHintPlain", players: true },
      { key: "dcs", kind: "text", players: true }, { key: "rollOpens", kind: "choice", label: "LOREKEEPER.RollOpens.Setting", hint: "LOREKEEPER.RollOpens.SettingHint", choices: [["always", "LOREKEEPER.RollOpens.always"], ["closed", "LOREKEEPER.RollOpens.closed"], ["never", "LOREKEEPER.RollOpens.never"]] }, { key: "popup", kind: "bool", players: true }, { key: "privateKnowledge", kind: "bool", players: true },
      { key: "rumours", kind: "bool", players: true }, { key: "factionRolls", kind: "choice", choices: [["auto", "LOREKEEPER.FactionRolls.auto"], ["on", "LOREKEEPER.FactionRolls.on"], ["off", "LOREKEEPER.FactionRolls.off"]], hint: "LOREKEEPER.Settings.factionRollsHintPack", players: true },
      // 1.37.0: Size Up given by itself to every player character.
      { key: "sizeUpAuto", kind: "bool", label: "LOREKEEPER.SizeAuto.Setting", hint: "LOREKEEPER.SizeAuto.SettingHint", players: true, more: true },
      { key: "sizeUpsPerFight", kind: "number", label: "LOREKEEPER.Fight.CapSetting", hint: "LOREKEEPER.Fight.CapSettingHint", players: true },
      { key: "sizeUpPeoplePerFight", kind: "range", range: { min: 0, max: 8, step: 1 }, zero: "LOREKEEPER.Fight.PeopleNone", label: "LOREKEEPER.Fight.PeopleSetting", hint: "LOREKEEPER.Fight.PeopleSettingHint", players: true, more: true },
      { key: "sizeUpBonus", kind: "bool", label: "LOREKEEPER.SizeBonus.Setting", hint: "LOREKEEPER.SizeBonus.SettingHint", players: true, more: true },
      // 1.0.0 (trimmed): how much a read of a person tells, as one choice; its switches only under Custom.
      { key: "readDepth", kind: "choice", label: "LOREKEEPER.ReadDepth.Setting", hint: "LOREKEEPER.ReadDepth.SettingHint", choices: [["full", "LOREKEEPER.ReadDepth.full"], ["simple", "LOREKEEPER.ReadDepth.simple"], ["custom", "LOREKEEPER.ReadDepth.custom"]], players: true },
      { key: "sizeUpAsk", kind: "bool", label: "LOREKEEPER.SizeAsk.Setting", hint: "LOREKEEPER.SizeAsk.SettingHint", players: true },
      { key: "insightReads", kind: "bool", label: "LOREKEEPER.InsightReads.Setting", hint: "LOREKEEPER.InsightReads.SettingHint", players: true },
      { key: "insightTruth", kind: "bool", label: "LOREKEEPER.Truth.Setting", hint: "LOREKEEPER.Truth.SettingHint", custom: true },
      // 0.134.0: what Lorekeeper tells by itself leaves out what the spoiler check flags.
      { key: "spoilerGuard", kind: "bool", label: "LOREKEEPER.Spoiler.Guard", hint: "LOREKEEPER.Spoiler.GuardHint" },
      { key: "spoilerMeet", kind: "bool", label: "LOREKEEPER.Spoiler.Meet", hint: "LOREKEEPER.Spoiler.MeetHint", more: true },
      { key: "aspectsOn", kind: "bool", label: "LOREKEEPER.Aspects.Setting", hint: "LOREKEEPER.Aspects.SettingHint", more: true },
      { key: "momentReads", kind: "bool", label: "LOREKEEPER.Moment.Setting", hint: "LOREKEEPER.Moment.SettingHint", custom: true },
      { key: "healthSizeUp", kind: "bool", label: "LOREKEEPER.Health.Setting", hint: "LOREKEEPER.Health.SettingHint", players: true, more: true },
      { key: "kinReads", kind: "bool", label: "LOREKEEPER.Kin.Setting", hint: "LOREKEEPER.Kin.SettingHint", players: true, custom: true },
      { key: "talkersRead", kind: "bool", label: "LOREKEEPER.Talkers.Setting", hint: "LOREKEEPER.Talkers.SettingHint", players: true, custom: true },
      { key: "misreads", kind: "bool", label: "LOREKEEPER.Misread.Setting", hint: "LOREKEEPER.Misread.SettingHint", custom: true },
      // 1.50.0: the Size Up moment on the map, and Van Richten's way when he tells it.
      { key: "sizeUpLook", kind: "choice", label: "LOREKEEPER.SizeLook.Setting", hint: "LOREKEEPER.SizeLook.SettingHint", choices: [["voice", "LOREKEEPER.SizeLook.voice"], ["eye", "LOREKEEPER.SizeLook.eye"], ["seal", "LOREKEEPER.SizeLook.seal"], ["ring", "LOREKEEPER.SizeLook.ring"]] },
      { key: "vanRichtenWay", kind: "choice", label: "LOREKEEPER.SizeLook.VrSetting", hint: "LOREKEEPER.SizeLook.VrSettingHint", choices: [["light", "LOREKEEPER.SizeLook.light"], ["salt", "LOREKEEPER.SizeLook.salt"], ["undead", "LOREKEEPER.SizeLook.undead"]], more: true },
      // The formula for any AI (0.117.0), beside the voice it carries.
      { button: "aiProfiles", label: "LOREKEEPER.AiFile.Title", hint: "LOREKEEPER.AiFile.ButtonHint", more: true },
      { button: "mysteries", label: "LOREKEEPER.Mystery.Title", hint: "LOREKEEPER.Settings.MysteriesHint" }, { key: "mysteryLift", kind: "bool", players: true, more: true },
      // What each band reveals and what the bands are called (0.101.0): a window each.
      { button: "factsTable", label: "LOREKEEPER.Facts.Title", hint: "LOREKEEPER.Facts.HintFight" }, { button: "bandWords", label: "LOREKEEPER.BandWords.Title", hint: "LOREKEEPER.BandWords.Hint" }],
      tools: ["spoilerSweep", "giveSizeUp"] },
    // Voices and tells (1.83.0): every voice setting in one place, under the page that reads and edits their lines (L.mountVoiceDesk).
    // 1.87.0: who tells the reads is one choice over the library's rows and its switch (L.setTellerNow), no setting of its own.
    { id: "voices", gm: true, rows: [{ key: "teller", kind: "teller", label: "LOREKEEPER.Teller.Label", hint: "LOREKEEPER.Teller.Hint", virtual: true },
      { button: "voiceDesk", label: "LOREKEEPER.VoiceDesk.Every", hint: "LOREKEEPER.VoiceDesk.EveryHint" }, { key: "sizeUpVoice", kind: "bool", label: "LOREKEEPER.SizeVoice.Setting", hint: "LOREKEEPER.SizeVoice.SettingHintPlain" },
      { button: "sizeUpVoices", label: "LOREKEEPER.SizeLib.Title", hint: "LOREKEEPER.SizeLib.Hint" },
      { key: "sizeUpVillain", kind: "bool", label: "LOREKEEPER.SizeVoice.Villain", hint: "LOREKEEPER.SizeVoice.VillainHint" },
      { key: "monsterVoice", kind: "voice", hint: "LOREKEEPER.Settings.monsterVoiceHintPack", players: true },
      { key: "openerVoice", kind: "choice", label: "LOREKEEPER.OpenerVoice.Setting", hint: "LOREKEEPER.OpenerVoice.SettingHint", choices: [["auto", "LOREKEEPER.OpenerVoice.auto"], ["norse", "LOREKEEPER.OpenerVoice.norse"], ["gothic", "LOREKEEPER.OpenerVoice.gothic"], ["plain", "LOREKEEPER.OpenerVoice.plain"]], players: true },
      { button: "voice", label: "LOREKEEPER.CampVoice.Button", hint: "LOREKEEPER.CampVoice.ButtonHintAi" },
      { button: "aspects", label: "LOREKEEPER.Aspects.Tables", hint: "LOREKEEPER.Aspects.TablesHint" },
      { button: "heroLines", label: "LOREKEEPER.HeroLines.Title", hint: "LOREKEEPER.HeroLines.Hint" }] },
    { id: "people", gm: true, rows: [{ key: "facesOn", kind: "bool", players: true }, { key: "speechCounts", kind: "bool", more: true }, { key: "combatCounts", kind: "bool", more: true }, { key: "playersWeb", kind: "bool", players: true }, { key: "doubleClickDossier", kind: "bool", players: true, more: true }, { key: "hudOneBook", kind: "bool", label: "LOREKEEPER.HudBook.Setting", hint: "LOREKEEPER.HudBook.SettingHint", more: true }, { key: "maskStrangers", kind: "bool" }, { key: "maskTokens", kind: "bool", players: true, when: "maskStrangers" }, { key: "spoilerCheck", kind: "bool", more: true },
      { key: "personas", kind: "bool", hint: "LOREKEEPER.Settings.personasHintAny", players: true },
      { key: "personaLore", kind: "bool", label: "LOREKEEPER.PersonaLore.Setting", hint: "LOREKEEPER.PersonaLore.SettingHint", more: true },
      { key: "askTray", kind: "bool", label: "LOREKEEPER.AskTray.Setting", hint: "LOREKEEPER.AskTray.SettingHint" },
      // 0.132.0 (faction clocks, look A): whether players see the clocks the GM shows, on factions they know.
      { key: "factionClocksShown", kind: "bool", label: "LOREKEEPER.FactionClock.PlayersSee", hint: "LOREKEEPER.FactionClock.PlayersSeeHint", players: true }],
      // Fill in the gaps (0.95.0) in place of Pages with nothing, Draft lore, Fill from the book and Read profiles from text.
      // Ties (0.95.0) in place of Ties and factions to look at and Ties and the party.
      tools: ["partyTies", "gaps", "heroHomes", "foldFaces", "personasScene"] },
    // The session (0.129.0): the clock and what the saga tells, also drawn on the card's Session tab.
    { id: "session", gm: true, rows: [
      // The session clock (0.84.0): its switch and its numbers.
      { key: "sessionClock", kind: "bool", label: "LOREKEEPER.SessionClock.Setting.on", hint: "LOREKEEPER.SessionClock.Setting.onHint" },
      { key: "sessionClockPlayers", kind: "number", label: "LOREKEEPER.SessionClock.Setting.players", hint: "LOREKEEPER.ClockSteer.NeededHint", more: true },
      { key: "beginTonight", kind: "bool", label: "LOREKEEPER.Begin.Setting", hint: "LOREKEEPER.Begin.SettingHint" },
      { key: "whileAway", kind: "bool", label: "LOREKEEPER.WhileAway.Setting", hint: "LOREKEEPER.WhileAway.SettingHint" },
      { key: "whileAwayLore", kind: "bool", label: "LOREKEEPER.Between.Setting", hint: "LOREKEEPER.Between.SettingHint", more: true },
      { key: "sessionClockStartMin", kind: "number", label: "LOREKEEPER.SessionClock.Setting.start", hint: "LOREKEEPER.SessionClock.Setting.startHint", more: true },
      { key: "sessionClockAskHours", kind: "number", label: "LOREKEEPER.SessionClock.Setting.ask", hint: "LOREKEEPER.SessionClock.Setting.askHint", more: true },
      { key: "sessionClockGraceMin", kind: "number", label: "LOREKEEPER.SessionClock.Setting.grace", hint: "LOREKEEPER.SessionClock.Setting.graceHint", more: true },
      // 1.39.0: the session ends when the table thins out: a switch, and a slider for how few is too few.
      { key: "sessionClockStopThin", kind: "bool", label: "LOREKEEPER.SessionClock.Setting.stopThin", hint: "LOREKEEPER.SessionClock.Setting.stopThinHint" },
      { key: "sessionClockStopAt", kind: "range", range: { min: 0, max: 8, step: 1 }, zero: "LOREKEEPER.SessionClock.Setting.stopAtNone", label: "LOREKEEPER.SessionClock.Setting.stopAt", hint: "LOREKEEPER.SessionClock.Setting.stopAtHint", when: "sessionClockStopThin" },
      { key: "sessionClockEmptyMin", kind: "number", label: "LOREKEEPER.SessionClock.Setting.emptyThin", hint: "LOREKEEPER.SessionClock.Setting.emptyThinHint", more: true },
      // 0.135.0 : the pill above chat and the clock's new numbers.
      { key: "sessionClockLengthMin", kind: "number", label: "LOREKEEPER.ClockPill.Length", hint: "LOREKEEPER.ClockPill.LengthHint" },
      { key: "sessionClockBreakMin", kind: "number", label: "LOREKEEPER.ClockPill.Break", hint: "LOREKEEPER.ClockPill.BreakHint", more: true },
      { key: "sessionClockWarnMin", kind: "number", label: "LOREKEEPER.ClockPill.Warn", hint: "LOREKEEPER.ClockPill.WarnHint", more: true },
      { key: "sessionClockShown", kind: "choice", label: "LOREKEEPER.ClockPill.Shown", hint: "LOREKEEPER.ClockPill.ShownHint", choices: [["gm", "LOREKEEPER.ClockPill.ShownGm"], ["all", "LOREKEEPER.ClockPill.ShownAll"]], players: true },
      { key: "lastTimeCard", kind: "bool", label: "LOREKEEPER.LastTime.Pinboard", hint: "LOREKEEPER.LastTime.SettingHint", players: true, more: true },
      // The quiet nudge (1.8.0, S4C): a whisper to the GM when a player has been quiet a while.
      { key: "quietNudge", kind: "bool", label: "LOREKEEPER.Quiet.Setting", hint: "LOREKEEPER.Quiet.SettingHint" },
      { key: "quietMin", kind: "number", label: "LOREKEEPER.Quiet.SettingMin", hint: "LOREKEEPER.Quiet.SettingMinHint", more: true },
      // The session saga (0.82.0): what End the session tells, one row of ticks (1.0.0, trimmed); harvest, market and craft only with the Grand Bazaar on.
      { key: "sagaTells", kind: "checks", label: "LOREKEEPER.Saga.Tells", hint: "LOREKEEPER.Saga.TellsHint", players: true, checks: [
        { key: "sagaBattle", label: "LOREKEEPER.Saga.Section.battle" }, { key: "sagaHarvest", label: "LOREKEEPER.Saga.Section.harvest", requires: "grand-bazaar" },
        { key: "sagaMarket", label: "LOREKEEPER.Saga.Section.market", requires: "grand-bazaar" }, { key: "sagaLore", label: "LOREKEEPER.Saga.Section.lore", requires: "grand-bazaar" },
        { key: "sagaRolls", label: "LOREKEEPER.Saga.Section.rolls" }, { key: "sagaLearned", label: "LOREKEEPER.Saga.Section.learned" },
        { key: "sagaTables", label: "LOREKEEPER.Saga.Section.tables" },
        { key: "sagaDreams", label: "LOREKEEPER.Saga.Section.dreams", requires: "rotss-suite" },
        { key: "sagaEpic", label: "LOREKEEPER.Saga.Section.epic", requires: "rotss-suite" },
        { key: "sagaFights", label: "LOREKEEPER.Saga.Section.fights", requires: "the-marshal" },
        { key: "sagaStash", label: "LOREKEEPER.Saga.Section.stash", requires: "party-stash" },
        { key: "sagaHeirlooms", label: "LOREKEEPER.Saga.Section.heirlooms", requires: "ancestral-weapons" }] },
      // Tables the players roll (1.4.0): a RollTable folder of the world's, picked from a list.
      { key: "trackedTables", kind: "tableFolder", label: "LOREKEEPER.Tracked.Setting", hint: "LOREKEEPER.Tracked.SettingHintShelf", players: true }] },
    // The Dramatis Personae editor (0.67.0): a character's settings and profile together; drawn by dramatisEditorHtml.
    { id: "dramatis", gm: true, rows: [] },
    { id: "colours", gm: false, rows: [] },
    { id: "screen", gm: false, rows: [{ key: "tokenMarks", kind: "bool" }, { key: "readPulse", kind: "bool" }, { key: "moments", kind: "bool" }, { key: "sound", kind: "range", range: { min: 0, max: 100, step: 5 }, zero: "LOREKEEPER.Sound.Off" }, { key: "dossierWithSheet", kind: "bool" },
      // 0.132.0 (lore on the map, look A): the pins on the scene, each person's own to hide.
      { key: "lorePins", kind: "bool", label: "LOREKEEPER.MapPin.Setting", hint: "LOREKEEPER.MapPin.SettingHint" },
      // 0.135.0: the session clock's pill above chat, each person's own to hide.
      { key: "sessionClockHidden", kind: "bool", label: "LOREKEEPER.ClockPill.Hidden", hint: "LOREKEEPER.ClockPill.HiddenHint" }] },
    // For testing and for reading lore pages: out of the way .
    { id: "advanced", gm: true, rows: [{ key: "gmRolls", kind: "bool" }, { key: "gmHeadings", kind: "text" },
      // This world's choices to another world (0.60.0).
      { button: "settingsExport", label: "LOREKEEPER.SettingsCopy.Export", hint: "LOREKEEPER.SettingsCopy.ExportHint" }, { button: "settingsImport", label: "LOREKEEPER.SettingsCopy.Import", hint: "LOREKEEPER.SettingsCopy.ImportHint" },
      { button: "settingsUndo", label: "LOREKEEPER.SettingsCopy.Undo", hint: "LOREKEEPER.SettingsCopy.UndoHint" }],
      // Is it working? and Backups and moving (0.95.0) in place of Self-check, Rehearsal, Restore, Export, Import, To a compendium and Prune.
      tools: ["whatsNew", "health", "backups"] }
  ].map((g) => Object.freeze(g)));

  /**
   * The pages of Settings (1.87.0, the owner's pick A, "short pages"): what most tables change in view, the rest behind Show more.
   * Every row of SETTINGS_GROUPS a GM can set sits on one page, once; `groups` are the groups whose tools and links lead here.
   */
  L.SETTING_PAGES = Object.freeze([
    { id: "voices", groups: ["voices", "sizeup"], main: ["teller", "sizeUpVillain", "voiceDesk"], more: ["sizeUpVoices", "monsterVoice", "openerVoice", "voice", "aspects", "heroLines"] },
    { id: "learn", groups: ["learn"], main: ["learnBy", "dcs", "privateKnowledge", "rumours", "factionRolls", "popup"], more: ["factsTable", "bandWords", "rollOpens", "spoilerGuard", "spoilerMeet", "mysteries", "mysteryLift"] },
    // A read's own switches show under its choice, and only on Custom.
    { id: "reads", groups: [], main: ["readDepth", "insightTruth", "momentReads", "kinReads", "misreads", "talkersRead", "sizeUpAsk", "sizeUpsPerFight", "sizeUpLook"],
      more: ["insightReads", "sizeUpAuto", "sizeUpPeoplePerFight", "sizeUpBonus", "healthSizeUp", "vanRichtenWay", "aspectsOn", "aiProfiles"] },
    { id: "people", groups: ["people"], main: ["facesOn", "maskStrangers", "personas", "playersWeb", "askTray"], more: ["speechCounts", "combatCounts", "maskTokens", "spoilerCheck", "personaLore", "doubleClickDossier", "hudOneBook", "factionClocksShown"] },
    { id: "session", groups: ["session"], main: ["sessionClock", "sessionClockPlayers", "sessionClockLengthMin", "sessionClockShown", "beginTonight", "whileAway", "sagaTells", "trackedTables"],
      more: ["sessionClockStopThin", "sessionClockStopAt", "sessionClockEmptyMin", "sessionClockStartMin", "sessionClockAskHours", "sessionClockGraceMin", "sessionClockBreakMin", "sessionClockWarnMin", "quietNudge", "quietMin", "lastTimeCard", "whileAwayLore"] },
    { id: "screen", groups: ["screen"], main: ["sound", "moments", "tokenMarks", "lorePins"], more: ["readPulse", "dossierWithSheet", "sessionClockHidden"] },
    { id: "campaign", groups: ["campaign", "advanced"], main: ["campaign", "theme"], more: ["bookTitle", "bookCover", "dates", "packSave", "packInstall", "packRemove", "packJournal", "packExport", "settingsExport", "settingsImport", "settingsUndo", "gmRolls", "gmHeadings"] }
  ].map((p) => Object.freeze({ ...p, groups: Object.freeze(p.groups), main: Object.freeze(p.main), more: Object.freeze(p.more) })));
  /** A setting another row stands for, on no page of its own: the voice's switch is one of the teller's choices. */
  L.SETTING_STANDS_IN = Object.freeze({ sizeUpVoice: "teller" });
  /** The night's prep, under Before rather than Settings (1.87.0): lore folders, factions, names, and the door to the cast. */
  L.PREP_PAGES = Object.freeze(["sources", "factions", "names", "dramatis"]);
  /** The page a group or a setting sits on now: the setting's own first, then the group's; null for one Settings does not have. */
  L.settingsPageOf = (group = null, key = null) => {
    const k = key ? L.SETTING_STANDS_IN[key] ?? key : null;
    const holds = k ? L.SETTING_PAGES.find((p) => p.main.includes(k) || p.more.includes(k)) : null;
    if (holds) return holds.id;
    if (L.PREP_PAGES.includes(group) || group === "colours") return group;
    return L.SETTING_PAGES.find((p) => p.id === group || p.groups.includes(group))?.id ?? null;
  };

  /** What a press on a button row does, where it is not opening something (1.85.0). */
  const BUTTON_DO = Object.freeze({ packSave: "LOREKEEPER.SettingsDo.save", packInstall: "LOREKEEPER.SettingsDo.install", packRemove: "LOREKEEPER.SettingsDo.remove", packJournal: "LOREKEEPER.SettingsDo.make",
    packExport: "LOREKEEPER.SettingsDo.save", settingsExport: "LOREKEEPER.SettingsDo.save", settingsImport: "LOREKEEPER.SettingsDo.bringIn", settingsUndo: "LOREKEEPER.SettingsDo.undo" });

  /**
   * The tools that were the Faces tab's Tools menu (0.60.0): each now at the foot of the Settings group
   * whose subject it changes ("Do now"), and the windows opened during play beside the card's tabs. Each is a card action;
   * `open` ones open a window, the rest run (most ask first).
   */
  L.TOOLS = Object.freeze({
    gettingStarted: { icon: "fa-compass", label: "LOREKEEPER.GettingStarted.Title", hint: "LOREKEEPER.GettingStarted.Hint", open: true },
    addGuide: { icon: "fa-book-bookmark", label: "LOREKEEPER.Guide.Button", hint: "LOREKEEPER.Guide.HintAll" },
    addExample: { icon: "fa-user-plus", label: "LOREKEEPER.Example.Button", hint: "LOREKEEPER.Example.HintAll" },
    trySizeUp: { icon: "fa-magnifying-glass", label: "LOREKEEPER.Try.Button", hint: "LOREKEEPER.Try.Hint" },
    story: { icon: "fa-book-open", label: "LOREKEEPER.Story.Button", hint: "LOREKEEPER.Story.Hint", open: true },
    readBooks: { icon: "fa-book", label: "LOREKEEPER.Faces.ReadBooks", hint: "LOREKEEPER.Faces.ReadBooksTitle" },
    readChat: { icon: "fa-comments", label: "LOREKEEPER.Faces.ReadChat", hint: "LOREKEEPER.Faces.ReadChatTitle" },
    fillProfiles: { icon: "fa-feather", label: "LOREKEEPER.Fill.Button", hint: "LOREKEEPER.Fill.Hint" },
    importProfiles: { icon: "fa-file-import", label: "LOREKEEPER.Import.Button", hint: "LOREKEEPER.Import.LeadAi", open: true },
    readNotes: { icon: "fa-feather-pointed", label: "LOREKEEPER.ReadNotes.Title", hint: "LOREKEEPER.ReadNotes.ToolHint", open: true },
    // 0.130.0 (findability): Merge duplicates, the many-face twin of the Faces tab's Merge.
    foldFaces: { icon: "fa-layer-group", label: "LOREKEEPER.Fold.Merge", hint: "LOREKEEPER.Fold.Hint" },
    // 0.130.0 (findability): the hint names Shift+N, the key that does the same for a selection.
    personasScene: { icon: "fa-user-tag", label: "LOREKEEPER.Persona.SceneOrSelected", hint: "LOREKEEPER.Persona.SceneOrSelectedHintKey" },
    giveSizeUp: { icon: "fa-magnifying-glass", label: "LOREKEEPER.Feature.Give", hint: "LOREKEEPER.Feature.GiveActionHint" },
    tieReview: { icon: "fa-people-arrows", label: "LOREKEEPER.Review.Title", hint: "LOREKEEPER.Review.Hint", open: true },
    partyTies: { icon: "fa-link", label: "LOREKEEPER.TieDesk.Title", hint: "LOREKEEPER.TieDesk.Hint", open: true },
    thinPages: { icon: "fa-scroll", label: "LOREKEEPER.Thin.Title", hint: "LOREKEEPER.Thin.Hint", open: true },
    // 0.133.0 (the spoiler check): every line a roll could tell, flagged where it may spoil.
    spoilerSweep: { icon: "fa-shield-halved", label: "LOREKEEPER.Spoiler.Title", hint: "LOREKEEPER.Spoiler.Hint", open: true },
    draftLore: { icon: "fa-feather-pointed", label: "LOREKEEPER.Draft.Title", hint: "LOREKEEPER.Draft.Hint", open: true },
    gaps: { icon: "fa-puzzle-piece", label: "LOREKEEPER.Gaps.Title", hint: "LOREKEEPER.Gaps.Hint", open: true },
    catchUp: { icon: "fa-clock-rotate-left", label: "LOREKEEPER.CatchUp.Title", hint: "LOREKEEPER.CatchUp.Hint", open: true },
    health: { icon: "fa-stethoscope", label: "LOREKEEPER.Health.Title", hint: "LOREKEEPER.Health.Hint", open: true },
    backups: { icon: "fa-box-archive", label: "LOREKEEPER.Backups.Title", hint: "LOREKEEPER.Backups.Hint", open: true },
    heroHomes: { icon: "fa-house-flag", label: "LOREKEEPER.Home.Title", hint: "LOREKEEPER.Home.Hint", open: true },
    whatsNew: { icon: "fa-star", label: "LOREKEEPER.WhatsNew.Button", hint: "LOREKEEPER.WhatsNew.Hint", open: true },
    selfCheck: { icon: "fa-stethoscope", label: "LOREKEEPER.Check.Title", hint: "LOREKEEPER.Check.Hint" },
    rehearse: { icon: "fa-list-check", label: "LOREKEEPER.Rehearse.TitleAll", hint: "LOREKEEPER.Rehearse.Hint", open: true },
    prune: { icon: "fa-scissors", label: "LOREKEEPER.Prune.Title", hint: "LOREKEEPER.Prune.Button" },
    restoreBackup: { icon: "fa-clock-rotate-left", label: "LOREKEEPER.Restore.TitleAny", hint: "LOREKEEPER.Restore.HintEvery" },
    exportRecord: { icon: "fa-download", label: "LOREKEEPER.Tools.Export", hint: "LOREKEEPER.Tools.ExportHint" },
    importRecord: { icon: "fa-upload", label: "LOREKEEPER.Tools.Import", hint: "LOREKEEPER.Tools.ImportHint" },
    toCompendium: { icon: "fa-box-archive", label: "LOREKEEPER.Compendium.Button", hint: "LOREKEEPER.Compendium.HintGm" },
    // 0.130.0 (findability): Scene at a glance, not a second "Tonight" beside the Session tab's; the Questions board, not a second "Board".
    openNight: { icon: "fa-moon", label: "LOREKEEPER.Night.Glance", hint: "LOREKEEPER.Night.Hint", open: true },
    openBoard: { icon: "fa-thumbtack", label: "LOREKEEPER.Board.QuestionsTitle", hint: "LOREKEEPER.Board.Hint", open: true },
    recap: { icon: "fa-scroll", label: "LOREKEEPER.Recap.Title", hint: "LOREKEEPER.Recap.Hint" },
    openWeb: { icon: "fa-circle-nodes", label: "LOREKEEPER.Web.Open", hint: "LOREKEEPER.Web.OpenHint", open: true },
    // 1.28.0: the faction's page, the one place a faction is defined.
    openFactionPage: { icon: "fa-flag", label: "LOREKEEPER.Room.Door.Factions", hint: "LOREKEEPER.Room.Hint.before.factions", open: true },
    whoKnows: { icon: "fa-table-cells", label: "LOREKEEPER.WhoKnows.Title", hint: "LOREKEEPER.WhoKnows.Hint", open: true },
    openTimeline: { icon: "fa-timeline", label: "LOREKEEPER.Happened.Title", hint: "LOREKEEPER.Happened.Hint", open: true },
    openSessions: { icon: "fa-book-open", label: "LOREKEEPER.Sessions.Title", hint: "LOREKEEPER.Sessions.Hint", open: true },
    openGallery: { icon: "fa-people-group", label: "LOREKEEPER.Gallery.Title", hint: "LOREKEEPER.Gallery.Hint", open: true },
    // 1.31.0: the Dramatis Personae has a door in Before (it had only /cast and the Settings door).
    openCast: { icon: "fa-masks-theater", label: "LOREKEEPER.CastBook.Title", hint: "LOREKEEPER.Room.Hint.before.cast", open: true },
    // 1.38.0: the tables the players roll, made and kept here.
    openTables: { icon: "fa-table-list", label: "LOREKEEPER.Tables.Title", hint: "LOREKEEPER.Room.Hint.table.tables", open: true },
    // 1.84.0: a voice's whole text, to read and write.
    // 1.87.0: the prep that sat in Settings.
    openSources: { icon: "fa-folder-open", label: "LOREKEEPER.SettingsTab.sources", hint: "LOREKEEPER.SettingsLead.sources", open: true },
    openNames: { icon: "fa-signature", label: "LOREKEEPER.SettingsTab.names", hint: "LOREKEEPER.SettingsLead.names", open: true },
    openVoiceLines: { icon: "fa-align-left", label: "LOREKEEPER.VoiceLines.Title", hint: "LOREKEEPER.Room.Hint.table.voices", open: true }
  });
  /** What a group's own panel draws (consistency audit), for the search: each finds its group. */
  L.SETTINGS_EXTRAS = Object.freeze([
    { group: "colours", label: "LOREKEEPER.Table.Title" }, { group: "voices", label: "LOREKEEPER.Voices.Create" }, { group: "voices", label: "LOREKEEPER.Voices.FromProse" }, { group: "voices", label: "LOREKEEPER.Voices.Install" }, { group: "voices", label: "LOREKEEPER.VoiceDesk.Whole" }, { group: "voices", label: "LOREKEEPER.VoiceDesk.View.read", desk: "read" }, { group: "voices", label: "LOREKEEPER.VoiceDesk.View.list", desk: "list" }, { group: "voices", label: "LOREKEEPER.VoiceDesk.View.files", desk: "files" },
    { group: "factions", label: "LOREKEEPER.FactionsEd.Add" }, { group: "dramatis", label: "LOREKEEPER.Dramatis.Find" }, { group: "dramatis", label: "LOREKEEPER.Dramatis.Profile" }, { group: "names", label: "LOREKEEPER.Names.Roll" }, { group: "names", label: "LOREKEEPER.Names.Paste" }, { group: "names", label: "LOREKEEPER.Names.File" }
  ]);
  /** The windows opened during play, as small buttons beside the card's tabs. */
  // What happened (0.95.0) holds the timeline, the sessions and Previously: one button for the three.
  // 0.130.0 (findability): Ties on the rail too, under The story; it stays in Settings > Tools as well.
  L.VIEW_BUTTONS = Object.freeze(["openNight", "openBoard", "openWeb", "whoKnows", "partyTies", "openTimeline", "openGallery"]);
  /** The windows the rail keeps under At the table (0.103.0, 2B); the rest are under The story. */
  L.RAIL_TABLE = Object.freeze(["openNight"]);
  /**
   * The card's three rooms by moment (1.25.0, the owner's look B, 2026-11-22): Before, At the table, After, and a gear for setup.
   * Each room's doors are the five or six places that moment needs, a line each to say what it is for; the rest of the room sits
   * in one Also line. A door is a tab of the card (`tab`) or a card action that opens a window (`action`). Labels reuse the
   * words the places already have; the hint is the room's own (LOREKEEPER.Room.Hint.<room>.<door>).
   */
  L.ROOMS = Object.freeze([
    { id: "before", icon: "fa-feather-pointed", doors: [
      { key: "plan", tab: "session", icon: "fa-flag", label: "LOREKEEPER.Room.Door.Plan" },
      { key: "notes", action: "readNotes" }, { key: "prep", action: "writePrep", icon: "fa-scroll", label: "LOREKEEPER.Prep.Button" },
      { key: "previously", action: "sessionPrevious", icon: "fa-scroll", label: "LOREKEEPER.SessionClock.PostPreviously" },
      // 1.31.0: The cast (the Dramatis Personae) takes The Web's door in Before; The Web leads the Also line.
      { key: "faces", tab: "faces" }, { key: "cast", action: "openCast" }],
      // 1.40.0 (pick A): each link in one room only. Ties and Fill in the gaps are After's doors, the Pinboard is At the table's.
      also: [{ action: "openWeb" }, { action: "openFactionPage" }, { action: "openSources" }, { action: "openNames" }, { action: "spoilerSweep" }, { action: "catchUp" }, { action: "lastTime", icon: "fa-thumbtack", label: "LOREKEEPER.LastTime.Pinboard" }] },
    { id: "table", icon: "fa-dice-d20", doors: [
      { key: "lore", tab: "lore" }, { key: "scene", tab: "scene" }, { key: "faces", tab: "faces" }, { key: "night", action: "openNight" },
      { key: "map", tab: "map" }, { key: "session", tab: "session" }, { key: "tables", action: "openTables" }],
      also: [{ action: "beginTonight", icon: "fa-door-open", label: "LOREKEEPER.Begin.Title" }, { action: "openBoard" }, { action: "whoKnows" }, { action: "loreCheck", icon: "fa-scale-balanced", label: "LOREKEEPER.LoreCheck.Button" },
        { action: "rollsNight", icon: "fa-dice-d20", label: "LOREKEEPER.Rolls.Heading" }] },
    { id: "after", icon: "fa-book-skull", doors: [
      { key: "end", action: "sagaEnd", icon: "fa-flag-checkered", label: "LOREKEEPER.Saga.Window" },
      { key: "session", tab: "session", icon: "fa-book-skull", label: "LOREKEEPER.Room.Door.Sagas" },
      { key: "timeline", action: "openTimeline" }, { key: "ties", action: "partyTies" }, { key: "gaps", action: "gaps" }, { key: "gallery", action: "openGallery", label: "LOREKEEPER.Rail.Gallery" }],
      // 1.40.0: Who knows is At the table's, the spoiler sweep Before's, Backups the gear's door.
      also: [{ action: "nextTime", icon: "fa-thumbtack", label: "LOREKEEPER.NextTime.Button" }, { action: "openSessions" }] },
    { id: "setup", icon: "fa-gear", gear: true, doors: [
      { key: "settings", tab: "settings" }, { key: "look", action: "openLook", icon: "fa-palette", label: "LOREKEEPER.SettingsTab.look" },
      { key: "start", action: "gettingStarted" }, { key: "health", action: "health" }, { key: "whatsNew", action: "whatsNew" }, { key: "backups", action: "backups" }],
      also: [] }
  ]);
  const ROOM_TAB = Object.freeze({ lore: { icon: "fa-book-open-reader", label: "LOREKEEPER.Tab.Lore", action: "tabLore" }, faces: { icon: "fa-masks-theater", label: "LOREKEEPER.Tab.Faces", action: "tabFaces" },
    scene: { icon: "fa-map", label: "LOREKEEPER.Tab.Scene", action: "tabScene" }, session: { icon: "fa-hourglass-half", label: "LOREKEEPER.SessionTab.Tab", action: "tabSession" },
    map: { icon: "fa-circle-nodes", label: "LOREKEEPER.Tab.Map", action: "tabMap" }, settings: { icon: "fa-gear", label: "LOREKEEPER.Tab.Settings", action: "tabSettings" } });
  const ROOM_IDS = Object.freeze(L.ROOMS.map((r) => r.id));
  /** The room a moment of the night opens on: before a session, during it, after it. */
  L.roomForMoment = (moment) => ({ during: "table", after: "after" })[moment] ?? "before";
  /** The room a tab belongs to when something opens the card on it: the room open now if it holds that tab, else the tab's home. */
  L.roomOfTab = (tab, current = null) => {
    const room = L.ROOMS.find((r) => r.id === current);
    if (room?.doors.some((d) => d.tab === tab)) return room.id;
    if (tab === "settings") return "setup";
    return "table";
  };
  /**
   * What the card draws for the rooms. `room` the room open, `tab` the card's tab ("room" for the room's own page), `counts`
   * the tabs' counts ({ lore, scene, faces }), `has(action)` whether a card action exists. Returns the strip of rooms, the open
   * room's doors (the first is the big one) and its Also line, and whether the room's page or a tab shows.
   */
  L.roomsModel = ({ room = "table", tab = "room", counts = {}, fresh = {}, has = () => true, t = (k) => k } = {}) => {
    const id = ROOM_IDS.includes(room) ? room : "table";
    const open = L.ROOMS.find((r) => r.id === id);
    const door = (d, i) => {
      const base = d.tab ? ROOM_TAB[d.tab] : (L.TOOLS[d.action] ?? {});
      const action = d.tab ? ROOM_TAB[d.tab].action : d.action;
      const count = d.tab && Number(counts[d.tab]) > 0 ? Number(counts[d.tab]) : 0;
      return { key: d.key ?? action, action, tab: d.tab ?? "", icon: d.icon ?? base.icon ?? "fa-circle", label: t(d.label ?? base.label ?? action),
        hint: d.key ? t(`LOREKEEPER.Room.Hint.${id}.${d.key}`) : "", count, countLabel: count ? t(d.tab === "lore" ? "LOREKEEPER.Room.Waiting" : d.tab === "faces" ? "LOREKEEPER.Room.CountAll" : "LOREKEEPER.Room.Count", { n: count }) : "",
        big: i === 0, active: d.tab ? d.tab === tab : d.key === "look" && tab === "look", isTab: !!d.tab, isNew: !!d.tab && !!fresh[d.tab] && d.tab !== tab };
    };
    const doors = open.doors.filter((d) => d.tab || has(d.action)).map(door);
    // 1.85.0 (settings look A): the rest of the room is rows like its doors, so each says what it is for.
    const said = (d) => { const own = `LOREKEEPER.Room.HintAlso.${d.action}`, words = t(own); return words !== own ? words : t(L.TOOLS[d.action]?.hint ?? ""); };
    const also = open.also.filter((d) => has(d.action)).map((d, i) => ({ ...door(d, i + 1), big: false, hint: said(d) }));
    return {
      rooms: L.ROOMS.map((r) => ({ id: r.id, icon: r.icon, gear: !!r.gear, label: t(`LOREKEEPER.Room.${r.id}`), sub: t(`LOREKEEPER.Room.Sub.${r.id}`), on: r.id === id })),
      room: id, roomLabel: t(`LOREKEEPER.Room.${id}`), doors, also, hasAlso: also.length > 0, isRoomPage: tab === "room"
    };
  };

  // ---- 1.30.0: one box finds everything (the owner's pick C): windows, tools and settings beside faces, places, factions, pages ----
  /** The kinds the box finds beyond the record's, in the order they are listed. */
  L.FIND_MORE = Object.freeze(["windows", "tools", "settings"]);
  const ROOM_OF = (action) => (L.ROOMS.find((r) => r.doors.some((d) => d.action === action) || r.also.some((d) => d.action === action))?.id ?? null);
  /**
   * The windows, tools and settings a query names (pure). Windows are the card's tabs and the tools that open a window; tools
   * are the rest (End the session, Post Previously...); settings come from the Settings search. `has(action)` drops what the
   * card cannot do. Each hit says where it lives.
   */
  L.findDoors = (query, { has = () => true, settings = [], t = (k) => k, limit = 6 } = {}) => {
    const q = L.normName(query);
    const out = { windows: [], tools: [], settings: [] };
    if (!q || q.length < 2) return out;
    const rank = (text) => { const n = L.normName(text); if (!n.includes(q)) return 0; if (n === q) return 4; if (n.startsWith(q)) return 3; return new RegExp(`(^|[^a-z0-9])${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(n) ? 2 : 1; };
    const roomWord = (action) => { const r = ROOM_OF(action); return r ? t(`LOREKEEPER.Room.${r}`) : ""; };
    for (const [tab, label] of [["lore", "LOREKEEPER.Tab.Lore"], ["faces", "LOREKEEPER.Tab.Faces"], ["scene", "LOREKEEPER.Tab.Scene"], ["session", "LOREKEEPER.SessionTab.Tab"], ["map", "LOREKEEPER.Tab.Map"], ["settings", "LOREKEEPER.Tab.Settings"]]) {
      const r = rank(t(label)); if (r) out.windows.push({ kind: "windows", tab, name: t(label), where: t("LOREKEEPER.Find.Where.tab"), r: r + 0.5 });
    }
    for (const [action, tool] of Object.entries(L.TOOLS ?? {})) {
      if (!has(action)) continue;
      const name = t(tool.label ?? action), r = Math.max(rank(name), tool.hint ? rank(t(tool.hint)) - 2 : 0);
      if (r > 0) out[tool.open ? "windows" : "tools"].push({ kind: tool.open ? "windows" : "tools", action, name, where: roomWord(action) || t("LOREKEEPER.Find.Where.tools"), r });
    }
    // The rooms' own doors that are not tools (Begin tonight, End the session, Write the prep...), by their room's words.
    const seen = new Set([...out.windows, ...out.tools].map((h) => h.action).filter(Boolean));
    for (const room of L.ROOMS) for (const d of [...room.doors, ...room.also]) {
      if (!d.action || !d.label || L.TOOLS?.[d.action] || seen.has(d.action) || !has(d.action)) continue;
      const name = t(d.label), r = rank(name);
      if (r) { seen.add(d.action); out.tools.push({ kind: "tools", action: d.action, name, where: t(`LOREKEEPER.Room.${room.id}`), r }); }
    }
    for (const h of settings) out.settings.push({ kind: "settings", group: h.group, key: h.key ?? null, name: h.label ?? h.text ?? "", where: h.groupLabel ?? "", r: rank(h.label ?? h.text ?? "") || 1 });
    for (const k of L.FIND_MORE) { out[k].sort((a, b) => b.r - a.r || String(a.name).localeCompare(String(b.name))); out[k] = out[k].slice(0, limit); }
    return out;
  };
  /**
   * What fits right now, shown before anything is typed (pure): the rolls waiting, the faces on this scene, then the night's next
   * step (Begin tonight before a session, End the session in one, Sessions and sagas after).
   */
  L.findRightNow = ({ waiting = 0, onScene = 0, moment = "before", t = (k) => k } = {}) => {
    const out = [];
    if (waiting > 0) out.push({ kind: "windows", tab: "lore", name: t("LOREKEEPER.Find.Now.waiting", { n: waiting }), where: t("LOREKEEPER.Room.table") });
    if (onScene > 0) out.push({ kind: "windows", tab: "scene", name: t("LOREKEEPER.Find.Now.scene", { n: onScene }), where: t("LOREKEEPER.Room.table") });
    if (moment === "during") out.push({ kind: "tools", action: "sagaEnd", name: t("LOREKEEPER.Saga.Window"), where: t("LOREKEEPER.Room.after") });
    else if (moment === "after") out.push({ kind: "windows", tab: "session", name: t("LOREKEEPER.Room.Door.Sagas"), where: t("LOREKEEPER.Room.after") });
    else out.push({ kind: "tools", action: "beginTonight", name: t("LOREKEEPER.Begin.Title"), where: t("LOREKEEPER.Room.before") });
    return out;
  };
  /** The last things found and opened (pure): this one first, no repeats, at most `most`. */
  L.findLatelyTake = (list = [], hit = null, most = 6) => {
    if (!hit?.kind) return Array.isArray(list) ? list.slice(0, most) : [];
    const id = (h) => [h.kind, h.key ?? h.id ?? h.uuid ?? h.tab ?? h.action ?? h.group ?? h.name].join(":");
    const keep = { kind: hit.kind, name: hit.name, ...Object.fromEntries(["key", "id", "uuid", "tab", "action", "group"].filter((k) => hit[k]).map((k) => [k, hit[k]])) };
    return [keep, ...(Array.isArray(list) ? list : []).filter((h) => id(h) !== id(keep))].slice(0, most);
  };

  /** The windows of play shown beside the card's tabs (0.100.0); the rest sit under More. */
  L.VIEW_MAIN = Object.freeze(["openNight", "openWeb", "whoKnows"]);

  // ---- Settings to another world (0.60.0): the world's choices, never its journals, files or record. ----
  /** The settings that travel: every GM row of the tab and the table's colours. */
  // Never what belongs to one world (player audit): its campaign, its own GM-only headings, its dream speakers' names.
  L.PORTABLE_SETTINGS = Object.freeze([...L.SETTINGS_GROUPS.filter((g) => g.gm).flatMap((g) => g.rows.filter((r) => !r.virtual).flatMap((r) => (r.checks ? r.checks.map((c) => c.key) : [r.key]))).filter(Boolean).filter((k) => !["campaign", "gmHeadings"].includes(k)), "tableInk"]);
  /** What a file would change here: each setting, from this world's value to the file's. */
  L.settingsChanges = (settings = {}, get = () => undefined) => Object.entries(settings).filter(([k, v]) => JSON.stringify(get(k)) !== JSON.stringify(v)).map(([key, to]) => ({ key, from: get(key), to }));
  // The tier colours' hints by the tiers' own names (0.67.0, found live: "The Common tier", "Band headings").
  const TIER_HINTS = Object.freeze({ headings: "LOREKEEPER.Colours.RoleHintTier.headings", folk: "LOREKEEPER.Colours.RoleHintTier.folk", hunters: "LOREKEEPER.Colours.RoleHintTier.hunters", few: "LOREKEEPER.Colours.RoleHintTier.few" });
  /** How many colours a set of colours sets (each surface of each role counts). */
  const coloursSet = (v) => Object.values(v ?? {}).reduce((n, x) => n + (x && typeof x === "object" ? coloursSet(x) : String(x ?? "").trim() ? 1 : 0), 0);
  /**
   * A setting's value as the load question shows it (live re-check): a switch On or Off, words as they are; colours by how many
   * they set (0.67.0, found live: both sides read "(the table's colours)").
   */
  L.settingShown = (v, t = (k) => k) => (typeof v === "boolean" ? t(v ? "LOREKEEPER.SettingsCopy.On" : "LOREKEEPER.SettingsCopy.Off")
    : v && typeof v === "object" ? (coloursSet(v) === 1 ? t("LOREKEEPER.SettingsCopy.ColoursSetOne") : coloursSet(v) ? t("LOREKEEPER.SettingsCopy.ColoursSet", { n: coloursSet(v) }) : t("LOREKEEPER.SettingsCopy.ColoursNone")) : String(v ?? ""));
  /** The file: the module, its version, each setting's value. */
  L.settingsFile = ({ get = () => undefined, version = "" } = {}) => ({ module: L.ID, version, settings: Object.fromEntries(L.PORTABLE_SETTINGS.map((k) => [k, get(k)])) });
  /** A file read back: only known settings of the kind their defaults are; anything else named as skipped; another file refused. */
  L.settingsFromFile = (text, { voices = null, packs = null } = {}) => {
    let data = null;
    try { data = JSON.parse(String(text ?? "")); } catch { data = null; }
    if (!data || data.module !== L.ID || typeof data.settings !== "object" || !data.settings) return { problem: "This is not a Lorekeeper settings file.", problemKey: "LOREKEEPER.SettingsCopy.NotAFile" };
    const kind = (v) => (Array.isArray(v) ? "array" : v === null ? "null" : typeof v);
    const settings = {}, skipped = [];
    // A voice of another world's own, or a campaign pack this world lacks, is never named here (review, 0.60.0).
    const lacking = (k, v) => (k === "monsterVoice" && Array.isArray(voices) && /^custom:/.test(String(v)) && !voices.includes(String(v).slice(7)))
      || (k === "campaign" && Array.isArray(packs) && !["auto", "none"].includes(v) && !packs.includes(v));
    for (const [k, v] of Object.entries(data.settings)) {
      if (L.PORTABLE_SETTINGS.includes(k) && kind(v) === kind(L.settingDefault?.(k)) && !lacking(k, v)) settings[k] = v; else skipped.push(k);
    }
    if (!Object.keys(settings).length) return { problem: "The file holds no settings this version knows.", problemKey: "LOREKEEPER.SettingsCopy.NoSettings", skipped };
    return { settings, skipped, version: data.version ?? "" };
  };

  /**
   * What the tab shows a viewer: the GM every group (a group of other modules' rows only with one of them on), a player
   * their colours and their own screen. `get` reads a setting's value; `voices` are the installed ones; `active(id)` says
   * whether a module is on; `packs`, `detected` and `pack` are the campaign packs, the one the sources name, the one in use.
   */
  L.settingsModel = ({ isGM = false, get = () => null, t = (k) => k, voices = [], active = () => false, packs = [], detected = null, pack = null, tableFolders = [], teller = null } = {}) => {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    // The headings this person folded (0.178.0), read like any setting.
    const folded = new Set([get("settingsFolded") ?? []].flat().map(String));
    const detectedTitle = packs.find((p) => p.id === detected)?.title ?? null;
    const readDepth = L.readDepthNow?.(get) ?? "full";
    // 1.40.0 (the owner's pick A, "it reads with a bunch of stuff"): a row shows one short line (LOREKEEPER.Short.<id>) and keeps
    // its whole explanation behind a ?; a long name has a shorter one (LOREKEEPER.ShortName.<id>). Words not written stay as they were.
    const has = (k) => { const v = t(k); return v && v !== k ? v : null; };
    const brief = (id, label, hint, players = false) => {
      const line = has(`LOREKEEPER.Short.${id}`), name = has(`LOREKEEPER.ShortName.${id}`);
      // 1.87.0: what players see is said with the rest of the explanation, not on the row.
      return { label: name ?? label, ...(line && hint ? { hint: line, full: players ? `${hint} ${t("LOREKEEPER.SettingsTab.PlayersSeeFull")}` : hint, helpText: t("LOREKEEPER.SettingsTab.MoreHelp") } : { hint }) };
    };
    const row = (r) => {
      if (r.button) return { button: r.button, doText: t(BUTTON_DO[r.button] ?? "LOREKEEPER.Tools.Open"), ...brief(r.button, t(r.label), t(r.hint)), ...(r.more ? { more: true } : {}) };
      // One row of ticks (1.0.0): each its own setting, saved as it is ticked.
      if (r.kind === "checks") {
        const checks = r.checks.filter((c) => !c.requires || [c.requires].flat().some(active)).map((c) => ({ key: c.key, label: t(c.label), value: !!get(c.key) }));
        return { key: r.key, kind: "checks", ...brief(r.key, t(r.label), t(r.hint), !!r.players), checks, players: !!r.players, yoursText: t("LOREKEEPER.SettingsTab.Yours"), playersText: t("LOREKEEPER.SettingsTab.PlayersSee"),
          changed: checks.some((c) => { const d = L.settingDefault?.(c.key); return d !== undefined && c.value !== d; }) };
      }
      // Who tells the reads: the choices and the one chosen come from the voice library.
      if (r.kind === "teller") return { key: r.key, kind: "choice", label: t(r.label), hint: t(r.hint), value: teller.value, choices: teller.choices, changed: teller.value !== "auto",
        yoursText: t("LOREKEEPER.SettingsTab.Yours"), resetText: t("LOREKEEPER.SettingsTab.Reset"), resetHint: t("LOREKEEPER.SettingsTab.ResetHint") };
      const value = get(r.key), dflt = L.settingDefault?.(r.key);
      return {
        key: r.key, kind: r.kind, ...brief(r.key, t(r.label ?? `LOREKEEPER.Settings.${r.key}`), t(r.hint ?? `LOREKEEPER.Settings.${r.key}Hint`), !!r.players), value, onText: t("LOREKEEPER.SettingsCopy.On"), offText: t("LOREKEEPER.SettingsCopy.Off"), yoursText: t("LOREKEEPER.SettingsTab.Yours"),
        players: !!r.players, playersText: t("LOREKEEPER.SettingsTab.PlayersSee"),
        changed: value !== null && value !== undefined && dflt !== undefined && !same(value, dflt), resetText: t("LOREKEEPER.SettingsTab.Reset"), resetHint: t("LOREKEEPER.SettingsTab.ResetHint"),
        ...(r.kind === "voice" ? { choices: [["auto", t("LOREKEEPER.Voice.autoPack")], ...(L.MODULE_VOICES ?? ["skald", "vanrichten"]).map((v) => [v, t(`LOREKEEPER.Voice.${v}`)]),
          ...voices.map((v) => [`custom:${v.id}`, v.name]), ["off", t("LOREKEEPER.Voice.off")]] } : {}),
        ...(r.kind === "pack" ? { choices: [["auto", detectedTitle ? t("LOREKEEPER.Campaign.auto", { title: detectedTitle }) : t("LOREKEEPER.Campaign.autoNone")], ...packs.map((p) => [p.id, p.title]), ["none", t("LOREKEEPER.Campaign.none")]] } : {}),
        ...(r.kind === "choice" ? { choices: r.choices.map(([v, k]) => [v, t(k)]) } : {}),
        ...(r.kind === "tableFolder" ? { choices: [["", t("LOREKEEPER.Tracked.None")], ...tableFolders.map((f) => [String(f.id), String(f.name)]),
          ...(value && !tableFolders.some((f) => String(f.id) === String(value)) ? [[String(value), t("LOREKEEPER.Tracked.FolderGone")]] : [])] } : {}),
        ...(r.kind === "range" ? { range: r.range, zeroText: t(r.zero ?? "LOREKEEPER.Fight.PeopleNone") } : {}),
        ...(r.key === "readDepth" ? { value: readDepth } : {}),
        ...(r.more ? { more: true } : {})
      };
    };
    const groups = L.SETTINGS_GROUPS.filter((g) => isGM || !g.gm).map((g) => {
      // A read's switches show under Custom only (1.0.0).
      // 1.40.0: a row that only matters while a switch is on (`when`) shows only then: the players-left slider, masked tokens.
      const rows = g.rows.filter((r) => (!r.requires || [r.requires].flat().some(active)) && (!r.custom || readDepth === "custom") && (!r.when || !!(get(r.when) ?? L.settingDefault?.(r.when))) && !r.hidden && (r.kind !== "teller" || !!teller));
      // A group of other modules' rows, none on: not shown.
      const tools = (g.tools ?? []).filter((a) => L.TOOLS[a]).map((a) => ({ action: a, icon: L.TOOLS[a].icon, label: t(L.TOOLS[a].label), hint: t(L.TOOLS[a].hint), open: !!L.TOOLS[a].open }));
      const drawn = rows.map(row);
      return g.rows.length && !rows.length ? null : { id: g.id, label: t(g.id === "colours" ? "LOREKEEPER.SettingsTab.look" : `LOREKEEPER.SettingsTab.${g.id}`), rows: drawn, tools, changed: drawn.some((r) => r.changed) };
    }).filter(Boolean);
    const all = groups.flatMap((g) => g.rows), rowsOf = (keys) => keys.map((k) => all.find((r) => (r.key ?? r.button) === k)).filter(Boolean);
    const pages = L.SETTING_PAGES.map((p) => {
      const main = rowsOf(p.main), more = rowsOf(p.more), mine = more.filter((r) => r.changed).length;
      return { id: p.id, groups: p.groups, label: t(`LOREKEEPER.SettingsTab.${p.id}`), main, more, moreOpen: folded.has(`+${p.id}.more`), changed: [...main, ...more].some((r) => r.changed),
        moreText: t(mine ? "LOREKEEPER.SettingsTab.MoreYours" : "LOREKEEPER.SettingsTab.More", { n: more.length, mine }), lessText: t("LOREKEEPER.SettingsTab.Fewer") };
    }).filter((p) => p.main.length || p.more.length);
    return { isGM, groups, pages, pack };
  };

  // Reset beside "yours" (1.87.0), so every control ends on the same line.
  const resetHtml = (r) => `<button type="button" class="lk-set-reset" data-lk="settingReset" data-key="${esc(r.key)}" data-kind="${esc(r.kind)}" title="${esc(r.resetHint)}">${esc(r.resetText)}</button>`;
  /** Few and short choices stand side by side; more, or longer words, stay a list. */
  const SEG_MOST = 4, SEG_WORDS = 36;
  const sideBySide = (choices) => choices.length > 1 && choices.length <= SEG_MOST && choices.reduce((n, [, label]) => n + String(label).length, 0) <= SEG_WORDS;
  const rowHtml = (r, model = {}) => {
    const help = r.full ? `<span class="lk-set-q" role="button" tabindex="0" data-lk="settingHelp" aria-expanded="false" aria-label="${esc(r.helpText)}" data-tooltip="${esc(r.full)}">?</span>` : "";
    const words = `<span class="lk-set-words"><b>${esc(r.label)}</b>${help}${r.changed && r.yoursText ? `<span class="lk-set-yours">${esc(r.yoursText)}</span>` : ""}${r.changed && r.resetText ? resetHtml(r) : ""}${r.players && !r.full ? `<span class="lk-set-players">${esc(r.playersText)}</span>` : ""}${r.hint ? `<small>${esc(r.hint)}</small>` : ""}`
      + `${r.full ? `<small class="lk-set-full" hidden>${esc(r.full)}</small>` : ""}</span>`;
    // 1.85.0 (settings look A): the words say what it is, the button only what a press does.
    if (r.button) return `<div class="lk-set-row">${words}<button type="button" data-lk="${esc(r.button)}" aria-label="${esc(r.label)}">${esc(r.doText ?? r.label)}</button></div>`;
    const cls = `lk-set-row${r.changed ? " changed" : ""}`;
    const select = () => `<select data-setting="${esc(r.key)}">${r.choices.map(([v, label]) => `<option value="${esc(v)}"${v === r.value ? " selected" : ""}>${esc(label)}</option>`).join("")}</select>`;
    if (r.kind === "bool") return `<label class="${cls}">${words}<span class="lk-set-on" aria-hidden="true">${esc(r.value ? r.onText : r.offText)}</span><input type="checkbox" role="switch" class="lk-set-switch" data-setting="${esc(r.key)}"${r.value ? " checked" : ""} /></label>`;
    if (r.kind === "checks") return `<div class="lk-set-row lk-set-checks${r.changed ? " changed" : ""}">${words}<span class="lk-set-ticks">${r.checks.map((c) => `<label><input type="checkbox" data-setting="${esc(c.key)}"${c.value ? " checked" : ""} /> ${esc(c.label)}</label>`).join("")}</span></div>`;
    if (r.kind === "voice") return `<label class="${cls}">${words}${select()}</label><div class="lk-voices" data-lk-voices></div>`;
    if (r.kind === "pack") {
      const p = model.pack;
      return `<label class="${cls}">${words}${select()}</label>${p ? `<div class="lk-set-pack"><b>${esc(p.title)}</b>${(p.tags ?? []).map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : ""}`;
    }
    if (r.kind === "choice" && sideBySide(r.choices)) return `<div class="${cls}">${words}<span class="lk-set-seg" role="radiogroup" aria-label="${esc(r.label)}">${r.choices.map(([v, label]) => `<label><input type="radio" name="lk-seg-${esc(r.key)}" data-setting="${esc(r.key)}" value="${esc(v)}"${v === r.value ? " checked" : ""} /><span>${esc(label)}</span></label>`).join("")}</span></div>`;
    if (r.kind === "choice" || r.kind === "tableFolder") return `<label class="${cls}">${words}${select()}</label>`;
    // A number (0.84.0, the session clock's): saved as a number.
    if (r.kind === "number") return `<label class="${cls}">${words}<input type="number" min="0" step="any" data-setting="${esc(r.key)}" value="${esc(r.value)}" /></label>`;
    // A slider (0.167.0): saved as a number when let go; its number beside it, 0 told in words.
    if (r.kind === "range") {
      const { min = 0, max = 10, step = 1 } = r.range ?? {};
      const n = Number(r.value) || 0;
      return `<label class="${cls} lk-set-slide">${words}<span class="lk-set-slider"><input type="range" min="${min}" max="${max}" step="${step}" data-setting="${esc(r.key)}" value="${esc(n)}" />`
        + `<output data-zero="${esc(r.zeroText)}">${esc(n === 0 ? r.zeroText : n)}</output></span></label>`;
    }
    return `<label class="${cls}">${words}<input type="text" data-setting="${esc(r.key)}" value="${esc(r.value)}" /></label>`;
  };

  /** The head every settings page opens with (1.85.0, settings look A): its name, and one line on what it is for. */
  L.settingsHeadHtml = (id, { label = "", t = (k) => k } = {}) => {
    const key = `LOREKEEPER.SettingsLead.${id}`, lead = t(key);
    return `<header class="lk-set-head"><h3>${esc(label || t(id === "tools" ? "LOREKEEPER.SettingsTab.Section.tools" : `LOREKEEPER.SettingsTab.${id}`))}</h3>${lead !== key ? `<p>${esc(lead)}</p>` : ""}</header>`;
  };

  /** A page of Settings (1.87.0): what most tables change, then the rest behind Show more, kept open on this screen once opened. */
  L.settingsHtml = (model, pageId) => {
    const p = model.pages.find((x) => x.id === pageId) ?? model.pages.find((x) => x.groups.includes(pageId)) ?? model.pages[0];
    if (!p) return "";
    const draw = (rows) => rows.map((r) => rowHtml(r, model)).join("");
    const more = p.more.length ? `<details class="lk-set-more" data-lk-fold="${esc(p.id)}.more"${p.moreOpen ? " open" : ""}><summary><span class="lk-more-shut">${esc(p.moreText)}</span><span class="lk-more-open">${esc(p.lessText)}</span></summary>${draw(p.more)}</details>` : "";
    return `<div class="lk-set-group" data-group="${esc(p.id)}">${draw(p.main)}${more}</div>`;
  };
  /** One row alone, by its key: the voice desk opens with who tells the reads. "" when the model has none. */
  L.settingRowHtml = (model, key) => { const r = model.groups.flatMap((g) => g.rows).find((x) => (x.key ?? x.button) === key); return r ? rowHtml(r, model) : ""; };

  /** A group's Do now (0.60.0): its tools, each a card action, below its options; "" for a group with none. */
  L.toolsHtml = (model, groupId, { t = (k) => k } = {}) => {
    const g = model?.groups?.find((x) => x.id === groupId);
    if (!g?.tools?.length) return "";
    return `<div class="lk-set-do"><h4>${esc(t("LOREKEEPER.Tools.DoNow"))}</h4>${g.tools.map((x) => `<div class="lk-set-row lk-set-tool"><span class="lk-set-words"><b>${esc(x.label)}</b><small>${esc(x.hint)}</small></span>`
      + `<button type="button" data-action="${esc(x.action)}"><i class="fa-solid ${esc(x.icon)}"></i> ${esc(t(x.open ? "LOREKEEPER.Tools.Open" : "LOREKEEPER.Tools.Run"))}</button></div>`).join("")}</div>`;
  };

  // ---- Find a setting or tool (0.61.0) ----
  /**
   * Every match from every group the viewer has: a group by its name, a setting or a button row by its words or hint,
   * a Do now tool by its words or hint; each with its group. At most 40; "" finds nothing.
   */
  L.settingsSearch = (model, query, { t = (k) => k } = {}) => {
    const q = L.normName(query);
    if (!q) return [];
    const hit = (...texts) => texts.some((x) => L.normName(x).includes(q));
    const out = [];
    // 1.87.0: by page, then the pages that are no list of settings (look and feel, and the prep under Before).
    const groups = model?.groups ?? [], pages = model?.pages ?? [];
    const paged = new Set(pages.flatMap((p) => p.groups));
    const units = [...pages.map((p) => ({ id: p.id, label: p.label, rows: [...p.main, ...p.more], held: groups.filter((g) => p.groups.includes(g.id)) })),
      ...groups.filter((g) => !paged.has(g.id)).map((g) => ({ id: g.id, label: g.label, rows: [], held: [g] }))];
    for (const u of units) {
      const where = { group: u.id, groupLabel: u.label };
      if (hit(u.label)) out.push({ kind: "group", ...where, label: u.label, hint: "" });
      for (const r of u.rows) {
        // Its key too: plain words ("personas", "dcs") a GM may know it by.
        // 1.40.0: the whole explanation behind the ? is searched too, and the long name.
        if (!hit(r.label, r.hint, r.full ?? "", r.key ?? r.button)) continue;
        out.push(r.button ? { kind: "button", ...where, button: r.button, label: r.label, hint: r.hint } : { kind: "setting", ...where, key: r.key, label: r.label, hint: r.hint });
      }
      for (const x of L.SETTINGS_EXTRAS.filter((e) => u.held.some((g) => g.id === e.group))) { const label = t(x.label); if (hit(label)) out.push({ kind: "extra", ...where, label, hint: "", ...(x.desk ? { desk: x.desk } : {}) }); }
      for (const x of u.held.flatMap((g) => g.tools ?? [])) if (hit(x.label, x.hint, x.action)) out.push({ kind: "tool", ...where, action: x.action, icon: x.icon, open: x.open, label: x.label, hint: x.hint });
    }
    // A group by its name first, then whatever is named for it, then a word found only in a hint; the groups' order within each.
    const rank = (h) => (h.kind === "group" ? 0 : L.normName(h.label).includes(q) ? 1 : 2);
    return out.map((h, i) => ({ h, i })).sort((a, b) => rank(a.h) - rank(b.h) || a.i - b.i).map(({ h }) => h).slice(0, 40);
  };
  /** The words with the first match marked, safely. */
  const marked = (text, query) => {
    const s = String(text ?? ""), q = String(query ?? "").trim();
    const i = q ? s.toLowerCase().indexOf(q.toLowerCase()) : -1;
    return i < 0 ? esc(s) : `${esc(s.slice(0, i))}<mark>${esc(s.slice(i, i + q.length))}</mark>${esc(s.slice(i + q.length))}`;
  };
  /** The matches in place of a group: each with its group and what to press; nothing found said. */
  L.settingsSearchHtml = (results, { query = "", t = (k) => k } = {}) => {
    if (!results?.length) return `<div class="lk-set-results"><p class="lk-muted">${esc(t("LOREKEEPER.SettingsSearch.None", { query }))}</p></div>`;
    const control = (h) => (h.kind === "tool" ? `<button type="button" data-action="${esc(h.action)}"><i class="fa-solid ${esc(h.icon)}"></i> ${esc(t(h.open ? "LOREKEEPER.Tools.Open" : "LOREKEEPER.Tools.Run"))}</button>`
      : h.kind === "button" ? `<button type="button" data-lk="${esc(h.button)}">${esc(h.label)}</button>`
        : `<button type="button" data-lk="settingsGo" data-group="${esc(h.group)}"${h.key ? ` data-key="${esc(h.key)}"` : ""}${h.desk ? ` data-desk="${esc(h.desk)}"` : ""}>${esc(t("LOREKEEPER.SettingsSearch.Go"))}</button>`);
    return `<div class="lk-set-results"><h4>${esc(t("LOREKEEPER.SettingsSearch.Count", { n: results.length, query }))}</h4>${results.map((h) => `<div class="lk-set-row lk-set-hit"><span class="lk-set-words"><b>${marked(h.label, query)}</b>`
      + `${h.hint ? `<small>${marked(h.hint, query)}</small>` : ""}<em class="lk-set-in">${esc(h.groupLabel)}</em></span>${control(h)}</div>`).join("")}</div>`;
  };

  /** Every group's Do now in one list, each under its group's name. */
  L.allToolsHtml = (model, { t = (k) => k } = {}) => {
    const groups = (model?.groups ?? []).filter((g) => g.tools?.length);
    return `<div class="lk-set-alltools"><p class="lk-muted">${esc(t("LOREKEEPER.SettingsTab.ToolsLead"))}</p>${groups.map((g) => `<h4>${esc(g.label)}</h4>${g.tools.map((x) => `<div class="lk-set-row lk-set-tool"><span class="lk-set-words"><b>${esc(x.label)}</b><small>${esc(x.hint)}</small></span>`
      + `<button type="button" data-action="${esc(x.action)}"><i class="fa-solid ${esc(x.icon)}"></i> ${esc(t(x.open ? "LOREKEEPER.Tools.Open" : "LOREKEEPER.Tools.Run"))}</button></div>`).join("")}`).join("")}</div>`;
  };

  /**
   * The pages down the side (1.87.0): the find box, each page with a mark where something is the GM's own, and Tools. On the prep
   * pages under Before only those are listed. A player's window has its two groups and nothing to search.
   */
  L.settingsNavHtml = (model, pageId, { query = "", t = (k) => k, tools = false } = {}) => {
    const q = String(query ?? "").trim();
    const btn = (id, label, changed = false) => { const on = id === pageId && !q && !tools;
      return `<button type="button" data-lk="settingsGroup" data-group="${esc(id)}"${on ? ' class="on" aria-current="true"' : ""}>${esc(label)}${changed ? `<span class="lk-set-dot" title="${esc(t("LOREKEEPER.SettingsTab.ChangedHere"))}"></span>` : ""}</button>`; };
    if (!model.isGM) return `<nav class="lk-set-nav">${model.groups.map((g) => btn(g.id, g.label, g.changed)).join("")}</nav>`;
    if (L.PREP_PAGES.includes(pageId) && !q && !tools) return `<nav class="lk-set-nav lk-set-nav-prep">${model.groups.filter((g) => L.PREP_PAGES.includes(g.id)).map((g) => btn(g.id, g.label)).join("")}</nav>`;
    const words = t("LOREKEEPER.SettingsSearch.Placeholder");
    return `<nav class="lk-set-nav"><input type="search" class="lk-set-search" name="lk-settings-search" data-lk-set-search placeholder="${esc(words)}" value="${esc(query)}" aria-label="${esc(words)}" />`
      + model.pages.map((p) => btn(p.id, p.label, p.changed)).join("")
      + `<button type="button" class="lk-set-tools${tools && !q ? " on" : ""}" data-lk="settingsTools"${tools && !q ? ' aria-current="true"' : ""}>${esc(t("LOREKEEPER.SettingsTab.Section.tools"))}</button>`
      + `<p class="lk-set-nav-note">${esc(t("LOREKEEPER.SettingsTab.PrepNote"))}</p></nav>`;
  };

  /**
   * The colours panel: whose colours (a GM's choice), the presets, the seven
   * roles on both surfaces showing what the one setting them would see, two
   * samples drawn in the live colours, and Foundry's own text and hints.
   */
  L.colourPanelHtml = ({ isGM = false, target = "mine", table = {}, mine = {}, place = "parchment" } = {}, t = (k) => k) => {
    // One place at a time (0.125.0): Windows, Journal pages, Chat; chat's text is Foundry's.
    const at = ["dark", "parchment", "chat"].includes(place) ? place : "parchment";
    const who = isGM && target === "table" ? "table" : "mine";
    // What a swatch shows: the colours being set over what lies beneath them.
    const shown = who === "table" ? L.inkResolve({ table }) : L.inkResolve({ table, mine });
    const own = L.inkMigrate(who === "table" ? table : mine);
    const switcher = isGM ? `<div class="lk-colours-who"><span>${esc(t("LOREKEEPER.Colours.For"))}</span>${["table", "mine"].map((w) => `<button type="button" data-lk="inkTarget" data-target="${w}" aria-pressed="${w === who}"${w === who ? ' class="on"' : ""}>${esc(w === "table" ? t("LOREKEEPER.Colours.Table") : t("LOREKEEPER.Colours.Mine"))}</button>`).join("")}</div>` : "";
    const presets = `<div class="lk-colours-presets">${Object.entries(L.INK_PRESETS).map(([id, p]) => `<button type="button" data-lk="inkPreset" data-preset="${id}"><i style="background:${p.roles.text.dark}"></i><i style="background:${p.roles.headings.dark}"></i>${esc(t(`LOREKEEPER.Colours.Preset.${id}`))}</button>`).join("")}</div>`;
    const cell = (role, surface) => {
      const value = shown.roles[role.id][surface];
      const set = !!L.inkColour(own.roles?.[role.id]?.[surface], "");
      return `<td><input type="color" data-ink-role="${role.id}" data-ink-surface="${surface}" value="${esc(L.inkHex(value) ?? "#000000")}" title="${esc(t(`LOREKEEPER.Colours.Source.${set ? "set" : who === "table" ? "default" : shown.source[role.id][surface]}`))}" />`
        + `<span class="lk-hard"${L.hardToRead(value, surface) ? "" : " hidden"}>${esc(t("LOREKEEPER.Colours.Hard"))}</span>`
        + (set ? `<button type="button" class="lk-colours-clear" data-lk="inkClear" data-role="${role.id}" data-surface="${surface}" title="${esc(t(`LOREKEEPER.Colours.Clear.${who}`))}" aria-label="${esc(t(`LOREKEEPER.Colours.Clear.${who}`))}">&times;</button>` : "")
        + `</td>`;
    };
    const placeCell = (r) => (at === "chat" && !r.chat ? `<td><span class="lk-colours-foundry-own">${esc(t("LOREKEEPER.Colours.FoundryChat"))}</span></td>` : cell(r, at));
    const rows = L.INK_ROLES.map((r) => `<tr><th scope="row">${esc(t(`LOREKEEPER.Colours.Role.${r.id}`))}<small>${esc(t(TIER_HINTS[r.id] ?? `LOREKEEPER.Colours.RoleHint.${r.id}`))}</small></th>${placeCell(r)}</tr>`).join("");
    const tabs = `<div class="lk-colours-places" role="tablist">${["dark", "parchment", "chat"].map((p) => `<button type="button" role="tab" data-lk="inkPlace" data-place="${p}" aria-selected="${p === at}"${p === at ? ' class="on"' : ""}>${esc(t(`LOREKEEPER.Colours.Place.${p}`))}</button>`).join("")}</div>`
      + `<p class="lk-muted lk-colours-place-hint">${esc(t(`LOREKEEPER.Colours.PlaceHint.${at}`))}</p>`;
    const table_ = `<table class="lk-colours-roles"><tbody>${rows}</tbody></table>`;
    const chatSample = (side) => `<div class="lk-colours-sample lk-sample-chat lk-sample-chat-${side}"><small class="lk-s-where">${esc(t(`LOREKEEPER.Colours.SampleChat.${side}`))}</small><b class="lk-s-head">${esc(t("LOREKEEPER.Glimpse.Band.learned"))}</b><p class="lk-s-text">${esc(t("LOREKEEPER.Colours.SampleText"))}</p><span class="lk-sample-tiers"><i class="lk-s-folk">&#9670; ${esc(t("LOREKEEPER.Tier.common"))}</i> <i class="lk-s-hunters">&#9670; ${esc(t("LOREKEEPER.Tier.learned"))}</i> <i class="lk-s-few">&#9670; ${esc(t("LOREKEEPER.Tier.secret"))}</i></span><p class="lk-s-threads">${esc(t("LOREKEEPER.Colours.SampleThread"))}</p></div>`;
    const samples = at === "chat" ? `<div class="lk-colours-samples">${chatSample("dark")}${chatSample("light")}</div>` : `<div class="lk-colours-samples lk-colours-samples-${at}">`
      + `<div class="lk-colours-sample lk-sample-dark"><span class="lk-sample-tiers"><i class="lk-s-folk">&#9670; ${esc(t("LOREKEEPER.Tier.common"))}</i> <i class="lk-s-hunters">&#9670; ${esc(t("LOREKEEPER.Tier.learned"))}</i> <i class="lk-s-few">&#9670; ${esc(t("LOREKEEPER.Tier.secret"))}</i></span><b class="lk-s-head">${esc(t("LOREKEEPER.Glimpse.Band.learned"))}</b><p class="lk-s-text">${esc(t("LOREKEEPER.Colours.SampleText"))}</p><p class="lk-s-quiet">${esc(t("LOREKEEPER.Colours.SampleQuiet"))}</p><p class="lk-s-threads">${esc(t("LOREKEEPER.Colours.SampleThread"))}</p></div>`
      + `<div class="lk-colours-sample lk-sample-parchment"><b class="lk-s-head">${esc(t("LOREKEEPER.Glimpse.Band.learned"))}</b><p class="lk-s-text">${esc(t("LOREKEEPER.Colours.SampleText"))}</p><p class="lk-s-quiet">${esc(t("LOREKEEPER.Colours.SampleQuiet"))}</p><span class="lk-sample-tiers"><i class="lk-s-folk">&#9670; ${esc(t("LOREKEEPER.Tier.common"))}</i> <i class="lk-s-hunters">&#9670; ${esc(t("LOREKEEPER.Tier.learned"))}</i> <i class="lk-s-few">&#9670; ${esc(t("LOREKEEPER.Tier.secret"))}</i></span></div>`
      + `</div>`;
    const foundry = `<div class="lk-colours-foundry">${["foundryText", "foundryDim"].map((k) => `<label class="lk-set-row"><span class="lk-set-words"><b>${esc(t(`LOREKEEPER.Ink.${k}`))}</b><small>${esc(t(`LOREKEEPER.Ink.${k}Hint`))}</small></span><input type="text" data-ink-foundry="${k}" value="${esc(own[k] ?? "")}" placeholder="${esc(t("LOREKEEPER.Ink.Leave"))}" /></label>`).join("")}</div>`;
    const reset = `<footer class="lk-colours-foot"><button type="button" data-lk="inkReset">${esc(t(`LOREKEEPER.Colours.Reset.${who}`))}</button></footer>`;
    return `<div class="lk-colours" data-target="${who}" data-place="${at}">${switcher}<p class="lk-muted">${esc(t(`LOREKEEPER.Colours.Lead.${who}`))}</p>${presets}${tabs}<div class="lk-colours-body">${table_}${samples}</div>${foundry}${reset}</div>`;
  };

  /** One change to a set of colours: a role on a surface (an empty value clears it), or Foundry's text or hints. Only colours are kept. */
  L.inkEdit = (ink = {}, { role = null, surface = null, foundry = null, value = "" } = {}) => {
    const out = structuredClone(L.inkMigrate(ink ?? {}));
    out.roles ??= {};
    const v = L.inkColour(value, "");
    if (foundry) { out[foundry] = v; return out; }
    if (!role || !surface) return out;
    if (v) (out.roles[role] ??= {})[surface] = v;
    else if (out.roles[role]) { delete out.roles[role][surface]; if (!Object.keys(out.roles[role]).length) delete out.roles[role]; }
    return out;
  };

  /** A preset over a set of colours: every role filled from it, Foundry's own colours left as they were. */
  L.inkWithPreset = (ink = {}, presetId = "lorekeeper") => {
    const base = L.inkMigrate(ink ?? {});
    const p = L.INK_PRESETS[presetId] ?? L.INK_PRESETS.lorekeeper;
    return { ...base, roles: structuredClone(p.roles) };
  };
  // ---- the lore sources (0.49.0) ----
  /**
   * The world's journal folders and journals as a tree to tick: folders by name, then the journals beside
   * them, a folder's journals shown when it is open; a ticked folder's contents ticked with it ("inherited",
   * not to be unticked alone). A filter shows what matches and opens the folders on its way. Journal
   * compendiums follow. `descendants(folderId)` serves toggleSource.
   *
   * @param {{folders: Array<{id, name, parent}>, journals: Array<{id, name, folder, pages}>, packs: Array<{id, name}>, sources: Array<{type, id}>, open?: Set<string>, query?: string}} world
   */
  L.sourcesTree = ({ folders: allFolders = [], journals: allJournals = [], packs = [], sources = [], open = new Set(), query = "" } = {}) => {
    // Never the Lorekeeper's own folder or journals (review): its GM-only Dramatis would become lore, The Lore would read itself.
    const ownFolders = new Set(allFolders.filter((f) => f.own).map((f) => f.id));
    const folders = allFolders.filter((f) => !f.own);
    const journals = allJournals.filter((j) => !j.own && !ownFolders.has(j.folder));
    const q = String(query ?? "").trim().toLowerCase();
    const has = (type, id) => (sources ?? []).some((s) => s.type === type && s.id === id);
    const byName = (a, b) => String(a.name).localeCompare(String(b.name), undefined, { sensitivity: "base", numeric: true });
    const kids = new Map(), held = new Map();
    for (const f of folders) { const p = f.parent ?? null; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(f); }
    for (const j of journals) { const p = j.folder ?? null; if (!held.has(p)) held.set(p, []); held.get(p).push(j); }
    const folderIds = new Set(folders.map((f) => f.id));
    const parentOf = new Map(folders.map((f) => [f.id, f.parent ?? null]));
    const count = (id) => (held.get(id) ?? []).length + (kids.get(id) ?? []).reduce((n, c) => n + count(c.id), 0);
    const matches = (x) => !q || String(x.name ?? "").toLowerCase().includes(q);
    // Under a filter: a folder is shown when it or anything inside matches, and opened when something inside does.
    const wanted = (id) => matches(folders.find((f) => f.id === id) ?? {}) || (held.get(id) ?? []).some(matches) || (kids.get(id) ?? []).some((c) => wanted(c.id));
    const opensFor = (id) => (held.get(id) ?? []).some(matches) || (kids.get(id) ?? []).some((c) => wanted(c.id));
    const rows = [];
    const walk = (parent, depth, inherited) => {
      for (const f of [...(kids.get(parent) ?? [])].sort(byName)) {
        if (q && !wanted(f.id)) continue;
        const checked = has("folder", f.id);
        const isOpen = q ? opensFor(f.id) : open.has(f.id);
        rows.push({ kind: "folder", id: f.id, name: f.name, depth, count: count(f.id), checked, inherited, open: isOpen, hasChildren: count(f.id) > 0 || (kids.get(f.id) ?? []).length > 0 });
        if (isOpen) walk(f.id, depth + 1, inherited || checked);
      }
      for (const j of [...(held.get(parent) ?? [])].sort(byName)) {
        if (q && !matches(j)) continue;
        rows.push({ kind: "journal", id: j.id, name: j.name, depth, pages: Number(j.pages) || 0, checked: has("journal", j.id), inherited });
      }
    };
    walk(null, 0, false);
    // Journals whose folder is not a journal folder of this world sit at the top level.
    for (const j of journals.filter((x) => x.folder && !folderIds.has(x.folder)).sort(byName)) if (!q || matches(j)) rows.push({ kind: "journal", id: j.id, name: j.name, depth: 0, pages: Number(j.pages) || 0, checked: has("journal", j.id), inherited: false });
    for (const p of [...packs].sort(byName)) if (!q || matches(p)) rows.push({ kind: "pack", id: p.id, name: p.name, depth: 0, checked: has("pack", p.id), inherited: false });
    const descendants = (id) => {
      const fs = new Set(), js = new Set();
      const down = (fid) => { for (const c of kids.get(fid) ?? []) { fs.add(c.id); down(c.id); } for (const j of held.get(fid) ?? []) js.add(j.id); };
      down(id);
      return { folders: fs, journals: js };
    };
    const folderOf = new Map(journals.map((j) => [j.id, j.folder ?? null]));
    return { rows, query: String(query ?? ""), descendants, parentOf, folderOf };
  };

  /** The folders to open at first so every source being read shows ticked: the folders on the way to each (live, 0.49.0). */
  L.sourcesOpenAt = (sources = [], { folders = [], journals = [] } = {}) => {
    const parentOf = new Map(folders.map((f) => [f.id, f.parent ?? null]));
    const folderOf = new Map(journals.map((j) => [j.id, j.folder ?? null]));
    const open = new Set();
    for (const s of sources ?? []) {
      let at = s.type === "folder" ? parentOf.get(s.id) ?? null : s.type === "journal" ? folderOf.get(s.id) ?? null : null;
      for (let guard = 0; at && guard < 50; guard++) { open.add(at); at = parentOf.get(at) ?? null; }
    }
    return open;
  };

  /** Whether a source is read already through a ticked folder above it (Look for them again adds nothing of those). */
  L.sourceCovered = (sources = [], item, tree) => {
    const ticked = new Set((sources ?? []).filter((s) => s.type === "folder").map((s) => s.id));
    let at = item?.type === "journal" ? tree?.folderOf?.get?.(item.id) ?? null : item?.type === "folder" ? tree?.parentOf?.get?.(item.id) ?? null : null;
    for (let guard = 0; at && guard < 50; guard++) { if (ticked.has(at)) return true; at = tree?.parentOf?.get?.(at) ?? null; }
    return false;
  };

  /** The sources with one ticked or unticked; a folder ticked takes in what was ticked inside it, so no page is read twice. */
  L.toggleSource = (sources = [], item, on, tree = null) => {
    let next = (sources ?? []).filter((s) => !(s.type === item.type && s.id === item.id));
    if (!on) return next;
    if (item.type === "folder" && tree?.descendants) {
      const inside = tree.descendants(item.id);
      next = next.filter((s) => !(s.type === "folder" && inside.folders.has(s.id)) && !(s.type === "journal" && inside.journals.has(s.id)));
    }
    return [...next, { type: item.type, id: item.id }];
  };

  /** The Lore sources group: what it is, a filter, Look for them again, then the tree and the compendiums. */
  L.sourcesPanelHtml = (tree, t = (k) => k) => {
    const icon = { folder: "fa-folder", journal: "fa-book", pack: "fa-box-archive" };
    const row = (r) => {
      const toggle = r.kind === "folder" && r.hasChildren
        ? `<button type="button" class="lk-link-button lk-src-toggle" data-lk="sourcesOpen" data-id="${esc(r.id)}" aria-expanded="${r.open ? "true" : "false"}"><i class="fa-solid ${r.open ? "fa-caret-down" : "fa-caret-right"}"></i></button>`
        : `<span class="lk-src-toggle"></span>`;
      const box = `<input type="checkbox" data-lk-source-type="${esc(r.kind)}" data-lk-source-id="${esc(r.id)}"${r.checked || r.inherited ? " checked" : ""}${r.inherited ? ` disabled title="${esc(t("LOREKEEPER.Sources.Inherited"))}"` : ""} />`;
      const n = r.kind === "folder" ? t("LOREKEEPER.Sources.Inside", { count: r.count }) : r.kind === "journal" ? t("LOREKEEPER.Sources.Pages", { count: r.pages }) : "";
      return `<li class="lk-src lk-src-${esc(r.kind)}${r.checked ? " on" : ""}" style="--depth:${Number(r.depth) || 0}">${toggle}<label>${box} <i class="fa-solid ${icon[r.kind]}"></i> ${esc(r.name)}</label><span class="lk-src-n">${esc(n)}</span></li>`;
    };
    const journals = tree.rows.filter((r) => r.kind !== "pack");
    const packs = tree.rows.filter((r) => r.kind === "pack");
    return `<div class="lk-sources"><p class="lk-muted">${esc(t("LOREKEEPER.Sources.Lead"))}</p>`
      + `<div class="lk-sources-bar"><input type="search" data-lk-sources-filter value="${esc(tree.query)}" placeholder="${esc(t("LOREKEEPER.Sources.Filter"))}" /><button type="button" data-lk="sourcesDetect"><i class="fa-solid fa-magnifying-glass"></i> ${esc(t("LOREKEEPER.Sources.Detect"))}</button></div>`
      + `<h4>${esc(t("LOREKEEPER.Sources.Journals"))}</h4><ul class="lk-sources-tree">${journals.map(row).join("")}</ul>`
      + (packs.length ? `<h4>${esc(t("LOREKEEPER.Sources.Packs"))}</h4><ul class="lk-sources-tree">${packs.map(row).join("")}</ul>` : "")
      + `</div>`;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/settings-panel.js");
