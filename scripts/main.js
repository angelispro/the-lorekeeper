globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Loads last: every hook here calls into the other scripts, and looks each
// function up on `Lorekeeper` only when the hook fires.
(() => {
  const L = globalThis.Lorekeeper;

  Hooks.once("init", () => {
    L.registerSettings();
    // 1.16.0 (E2): the finder on a key, the GM's; change it in Configure Controls.
    try { game.keybindings?.register?.(L.ID, "find", { name: "LOREKEEPER.Find.Key", hint: "LOREKEEPER.Find.KeyHint", editable: [{ key: "KeyF" }], restricted: true, onDown: () => { L.focusFinder?.(); return true; } }); } catch (err) { console.warn(`${L.ID} | finder key`, err); }
    // For campaign modules (0.98.1): the faces a text names, and the next band on one sent to players.
    const mod = game.modules.get(L.ID);
    if (mod) mod.api = Object.assign(mod.api ?? {}, { facesNamedIn: (text) => L.facesNamedIn(text), revealNext: (opts) => L.revealNextAbout(opts),
      // 1.16.0 (usability C3, E4): what siblings may use. Begin tonight takes rows (Hooks "lorekeeper.beginTonight"); a Size Up card
      // takes rows (the "lorekeeper.sizeUp" payload's `rows`); the saga reads the Raiders Suite's recap (api.epic.sagaRecap).
      beginTonight: 1, sizeUpRows: 1, sagaFeeds: 1,
      // 1.23.0 (the Scroll): play a moment of the night again, GM only, changing nothing: motion.demo("begin") or motion.demo("saga").
      motion: { demo: (name, opts) => L.motionDemo?.(name, opts) ?? null },
      // 1.29.0 (the themes plan): the campaign theme, norse, gothic, lich or scholar, for the Bestiary and Angel's Emporium.
      theme: () => L.themeNow?.() ?? "scholar",
      // 2026-11-27 (while you were away): Hooks "lorekeeper.whileAway" asks siblings for their changes while the GM's page is built
      // (away.add(change), away.note(text)); `factions()` lists the factions (the GM's) for a sibling's own "answers to" choice.
      whileAway: 1,
      factions: () => (game.user?.isGM ? (L.getRecord().factions ?? []).filter((f) => f?.id && !f.rehearsal).map((f) => ({ id: f.id, name: f.name, colour: f.colour ?? null })) : []),
      openDossier: ({ key = null, actorUuid = null } = {}) => {
        let k = key;
        if (!k && actorUuid) { const actor = globalThis.fromUuidSync?.(actorUuid); k = actor ? L.subjectFromActor?.(actor)?.key ?? null : null; }
        return k ? L.openDossier?.({ key: k }) : null;
      } });
    // Before the canvas draws a token (each takes its double click from Token's prototype then).
    try { L.patchTokenDoubleClick?.(); } catch (err) { console.warn(`${L.ID} | double click`, err); }
    // Campaign packs another module brings (0.59.0): Hooks.on("lorekeeper.registerPacks", ({ register }) => register({ id, title, ... })).
    try { Hooks.callAll("lorekeeper.registerPacks", { register: L.registerPack }); } catch (err) { console.warn(`${L.ID} | campaign packs`, err); }
    // Packs the GM installed from a file (0.60.0).
    try { for (const p of L.setting("installedPacks") ?? []) L.registerPack({ ...p, installed: true }); } catch (err) { console.warn(`${L.ID} | installed packs`, err); }
    // The dossier on a key, rebindable under Configure Controls. I by default (0.48.0): D is Foundry's own
    // key for moving a token right and panning, and the dossier took it whenever a token was selected.
    // Names for the selected NPC tokens (0.67.0): Shift+N by default,
    // rebindable under Configure Controls; the GM's only.
    // 0.130.0 (findability): the key's name says Give personas, as the button it matches does.
    game.keybindings?.register?.(L.ID, "nameSelected", { name: "LOREKEEPER.Keys.GivePersonas", hint: "LOREKEEPER.Keys.NameSelectedHint",
      editable: [{ key: "KeyN", modifiers: ["Shift"] }], restricted: true,
      onDown: () => { L.nameSelectedNow?.().catch?.((err) => console.warn(`${L.ID} | names`, err)); return true; }, precedence: CONST.KEYBINDING_PRECEDENCE?.NORMAL ?? 1 });
    game.keybindings?.register?.(L.ID, "dossier", { name: "LOREKEEPER.Keys.Dossier", hint: "LOREKEEPER.Keys.DossierHintI", editable: [{ key: "KeyI" }], onDown: () => { const key = L.dossierTarget?.(); if (!key) return false; return !!L.openDossier({ key }); }, precedence: CONST.KEYBINDING_PRECEDENCE?.NORMAL ?? 1 });
    // 0.130.0 (findability): the card on a key of the GM's choosing, none by default so nothing clashes; listed in Configure Controls.
    game.keybindings?.register?.(L.ID, "openCard", { name: "LOREKEEPER.Keys.OpenCard", hint: "LOREKEEPER.Keys.OpenCardHint", editable: [], restricted: true, onDown: () => { L.openCard?.(); return true; }, precedence: CONST.KEYBINDING_PRECEDENCE?.NORMAL ?? 1 });
    // Size up on a key, X by default: S is Foundry's own key for moving a token and panning down.
    game.keybindings?.register?.(L.ID, "readRoom", { name: "LOREKEEPER.Keys.ReadRoom", hint: "LOREKEEPER.Keys.ReadRoomHint", editable: [], onDown: () => { L.readTheRoom().catch((err) => console.warn(`${L.ID} | read the room`, err)); return true; } });
    game.keybindings?.register?.(L.ID, "sizeUp", { name: "LOREKEEPER.Keys.SizeUp", hint: "LOREKEEPER.Keys.SizeUpHint", editable: [{ key: "KeyX" }], onDown: () => { if (!L.sizeUpTarget?.()) return false; L.sizeUp().catch((err) => console.warn(`${L.ID} | size up`, err)); return true; }, precedence: CONST.KEYBINDING_PRECEDENCE?.NORMAL ?? 1 });
  });

  /** A chat line opening with one of the module's commands runs it and is not posted; a GM command from a player draws one notice; anything else passes. */
  L.onChatCommand = (text) => {
    const m = L.matchCommand?.(text);
    if (!m) return undefined;
    const isGM = !!game.user?.isGM;
    const command = L.COMMANDS.find((c) => c.name === m.name);
    if (command.gm && !isGM) { ui.notifications?.info?.(game.i18n.localize("LOREKEEPER.Help.GMOnly")); return false; }
    const run = (p) => Promise.resolve(p).catch((err) => console.warn(`${L.ID} | /${m.name}`, err));
    switch (m.name) {
      case "lore": {
        // The keys as this table bound them (0.50.0).
        const t = (k) => game.i18n.localize(k);
        const KM = foundry.helpers?.interaction?.KeyboardManager ?? globalThis.KeyboardManager;
        const display = (code) => KM?.getKeycodeDisplayString?.(code) ?? String(code).replace(/^(Key|Digit)/, "");
        const bound = (action) => L.keyLabel(game.keybindings?.get?.(L.ID, action) ?? [], display, t);
        run(ChatMessage.create({ content: L.helpHtml({ isGM, t, keys: { sizeUp: bound("sizeUp"), dossier: bound("dossier") } }), speaker: L.speaker(), whisper: [game.user.id], flags: { [L.ID]: { help: true } } }));
        break;
      }
      // 0.130.0 (findability): the card on a command.
      case "card": L.openCard(); break;
      case "web": L.openWeb(); break;
      // 1.10.0: the cast on a command.
      case "cast": if (isGM) L.openCast?.(); break;
      case "tonight": if (isGM) L.openBeginTonight?.(); break;
      case "sizeup": run(L.sizeUp(L.readTarget?.(text) ?? null)); break;
      case "room": run(L.readTheRoom()); break;
      case "ink": L.openInk(); break;
      case "timeline": L.openTimeline(); break;
      case "sessions": L.openSessions(); break;
      case "faces": L.openGallery(); break;
      case "whoknows": L.openWhoKnows(); break;
      case "night": L.openNight(); break;
      case "sessionend": run(L.sessionEnd()); break;
      case "board": L.openBoard(); break;
      case "backstory": run(L.backstoryDialog()); break;
      // No GM to keep it (0.130.0): said so, and the words go back in the chat box Foundry just emptied.
      case "question": { if (m.rest && !game.user.isGM && !game.users?.activeGM) { L.noGMHere(); L.putBackInChat(`/question ${m.rest}`); } else if (m.rest) run(L.askQuestionNow({ text: m.rest })); else L.openBoard(); break; }
      case "lorekeeper": run(L.runSelfCheck()); break;
      case "rehearse": L.openRehearsal?.(); break;
      // 0.130.0 (findability): the same Ties window as the rail's; it links to the review.
      case "ties": L.openPartyTies?.(); break;
      case "spoilers": L.openSpoilerCheck?.(); break;
      case "canon": { const c = L.parseCanon(text); if (c) run(L.sayCanon(c)); else ui.notifications?.info?.(game.i18n.localize("LOREKEEPER.Canon.Usage")); break; }
      case "lorecheck": L.openLoreCheck?.(); break;
      case "notes": run(L.readNotesDialog()); break;
      case "recap": run(L.postRecap()); break;
      case "ask": { const ask = L.parseAsk(text); if (ask) run(L.askAround(ask)); else ui.notifications?.info?.(game.i18n.localize("LOREKEEPER.Ask.Usage")); break; }
      case "dossier": { const key = L.dossierTarget?.({ selected: true }); if (key) L.openDossier({ key }); else ui.notifications?.info?.(game.i18n.localize("LOREKEEPER.Dossier.NothingChosen")); break; }
      default: return undefined;
    }
    return false;
  };

  Hooks.once("ready", async () => {
    L.applyInk?.();
    // The check before Show to players (0.81.0): the GM's client only.
    if (game.user?.isGM) { try { L.wrapShowToPlayers?.(); } catch (err) { console.warn(`${L.ID} | spoiler check`, err); } }
    // A portrait that will not load, in the Lorekeeper's own views, shows the silhouette, never a broken image (0.49.0).
    globalThis.document?.addEventListener?.("error", (ev) => { if (ev.target?.tagName === "IMG") L.portraitFallback(ev.target); }, true);
    // Every client listens: a reveal opens the page on the named players' screens.
    game.socket.on(`module.${L.ID}`, (data, senderId) => { if (!L.heardFrom(data, senderId)) return; L.onSocket(data); L.onQuestionSocket?.(data, senderId); L.onBackstorySocket?.(data, senderId); L.onCallOutSocket?.(data, senderId); L.onTheorySocket?.(data, senderId); L.onPulseSocket?.(data); L.onSlipSocket?.(data, senderId); L.onShareSocket?.(data, senderId); L.onSuspectSocket?.(data, senderId); L.onNotesSocket?.(data, senderId); L.onMarkSocket?.(data, senderId); });
    // 0.127.0 (review): a note kept in this browser before moves onto its user, once.
    L.moveBrowserNotes?.().catch((err) => console.warn(`${L.ID} | my notes`, err));
    if (!game.user.isGM) return;
    // The Second Throw's word that a failed check is thrown again (0.127.0, review): its rolls carry no mark, so its notice is heard.
    if (game.modules?.get?.("the-second-throw")?.active) game.socket.on("module.the-second-throw", (data) => { if (data?.type === "spent") L.noteSecondThrow?.(L.secondThrowSpent, data.notice); });
    // A socket never comes back to its sender (0.130.0): the GM's own second throw is heard where it is signalled.
    if (game.modules?.get?.("the-second-throw")?.active) L.hearOwnSecondThrow?.(globalThis.SecondThrow);
    // An update's backup of the notes (0.138.0), before the fixes below may change them and before What's new marks the version seen.
    try { await L.updateBackupNow?.(); } catch (err) { console.warn(`${L.ID} | the update's backup`, err); }
    // What's new since this world last ran the Lorekeeper, once per update (0.58.0); first, so nothing below can stop it.
    setTimeout(() => L.whatsNewAtLogin?.().catch((err) => console.warn(`${L.ID} | what's new`, err)), 2500);
    // A server still on an older version's file list leaves new script files unloaded: say so at once, until the world is restarted (0.48.0).
    try {
      const install = L.installNow?.();
      const trouble = L.installTrouble?.(install);
      if (trouble) ui.notifications.error(game.i18n.format(trouble === "stale" ? "LOREKEEPER.Check.InstallLoginHost" : "LOREKEEPER.Check.InstallLoginBroken",
        { built: install.built, reported: install.reported, count: (trouble === "stale" ? install.missing : install.broken).length }), { permanent: true });
    } catch (err) { console.warn(`${L.ID} | install check`, err); }
    try {
      // Looked for again while none are found (0.48.0): a world that imports its adventure after the Lorekeeper was enabled gets them at the
      // next login; never once the GM chose them, even none (0.65.0, the audit: unticked sources came back on their own), and said when found.
      // 0.175.0 (audit): the lead GM alone writes at login, so two GMs logging in together never both write the same thing.
      const lead = L.isLeadGM();
      if (lead && (!L.setting("sourcesDetected") || (!(L.setting("sources") ?? []).length && !L.setting("sourcesChosen")))) {
        const found = L.detectSources({ folders: game.folders.contents, journals: game.journal.contents });
        if (found.length) {
          await game.settings.set(L.ID, "sources", found);
          const names = found.map((s) => (s.type === "folder" ? game.folders.get?.(s.id)?.name : game.journal.get?.(s.id)?.name) ?? s.id);
          ui.notifications?.info?.(game.i18n.format("LOREKEEPER.Sources.FoundSaid", { names: names.join(", ") }));
        }
        if (!L.setting("sourcesDetected")) await game.settings.set(L.ID, "sourcesDetected", true);
      }
      await L.loadSourcePages();
      // 0.127.0 (review): the companion module off or too old in a book world, said once at login, after the sources are known.
      try { L.examplesAtLogin?.(); } catch (err) { console.warn(`${L.ID} | example campaigns`, err); }
      if (await L.repairOwnership()) ui.notifications.warn(game.i18n.localize("LOREKEEPER.Repaired"));
      // The record's marks of play, seeded once from its meetings; The Lore's pages written in the date style chosen,
      // once after it changes or this version arrives (0.49.0). Each on its own, so neither stops what follows.
      try { await L.seedPlayStampsNow?.(); } catch (err) { console.warn(`${L.ID} | play marks`, err); }
      try { await L.rewriteLoreDates?.(); } catch (err) { console.warn(`${L.ID} | dates`, err); }
      try { await L.repairKindsNow?.(); } catch (err) { console.warn(`${L.ID} | people and beasts`, err); }
      // A book page that is not a chapter gave its name as one to the faces it lists: cleared once (0.63.0).
      try { await L.tidyChaptersNow?.(); } catch (err) { console.warn(`${L.ID} | chapters`, err); }
      try { await L.restyleLoreNow?.(); } catch (err) { console.warn(`${L.ID} | the Lore's pages`, err); }
      try { await L.fillFactionAboutNow?.(); } catch (err) { console.warn(`${L.ID} | the factions' lines`, err); }
      // A table adding the Lorekeeper mid-campaign is asked, once, where the story stands.
      if (lead) setTimeout(() => L.storyAskOnce?.().catch((err) => console.warn(`${L.ID} | story`, err)), 1500);
      // A face folded before 0.30.0 lost how it was first met, and The Lore showed a raw key: repaired once, and The Lore rewritten.
      if (lead) try { const fix = L.repairMeetings(L.getRecord()); if (fix.changed) { await L.serial(async () => { await L.saveRecord(L.repairMeetings(L.getRecord()).record); }); await L.rebuildLore(); } } catch (err) { console.warn(`${L.ID} | repair meetings`, err); }
      // Actors named for a known person count as that face from the start.
      setTimeout(() => L.linkSameNamesNow?.().catch((err) => console.warn(`${L.ID} | link`, err)), 4000);
    } catch (err) {
      console.error(`${L.ID} | ready failed`, err);
    }
  });

  // v13: `controls` is a record and the token layer's group is `tokens`.
  Hooks.on("getSceneControlButtons", (controls) => {
    const group = controls.tokens;
    if (!group) return;
    group.tools[L.ID] = {
      name: L.ID,
      title: "LOREKEEPER.Title",
      icon: "fa-solid fa-book-open-reader",
      order: Object.keys(group.tools).length + 1,
      button: true,
      visible: game.user.isGM,
      onChange: () => L.openCard()
    };
    // Give personas where tokens are selected (0.58.0): the selected ones, or the scene after a question.
    group.tools["lorekeeper-personas"] = {
      name: "lorekeeper-personas",
      title: "LOREKEEPER.Persona.SceneOrSelected",
      // Its own icon (1.41.1, the owner): Table Dock's Table button is the theatre masks too, side by side on the bar.
      icon: "fa-solid fa-user-tag",
      order: Object.keys(group.tools).length + 1,
      button: true,
      // Only while personas are on, as the HUD's button (review, 0.58.0).
      visible: game.user.isGM && L.setting("personas") !== false,
      onChange: () => L.givePersonasToChosen()
    };
    // A player's home from their own toolbar (0.94.0): The Lorekeeper, People first, the Web a tab while
    // it is open to them (before, this button was the Web alone, and only then).
    group.tools["lorekeeper-web"] = {
      name: "lorekeeper-web",
      title: "LOREKEEPER.Hub.Title",
      icon: "fa-solid fa-book-open-reader",
      order: Object.keys(group.tools).length + 1,
      button: true,
      visible: !game.user.isGM,
      onChange: () => L.openHome()
    };
  });

  // 1.19.2 (D-LK2): a skill roll keeps the roller's targets as it is made, so a reload rebuilds its row with the right ones.
  Hooks.on("preCreateChatMessage", (message, data, options, userId) => {
    try {
      if (userId && userId !== game.user?.id) return;
      const stamp = L.rollTargetsStamp(message, game.user);
      if (stamp) message.updateSource(stamp);
    } catch (err) { console.warn(`${L.ID} | roll targets`, err); }
  });

  // A player's knowledge roll reaches the GM as a chat message with dnd5e's
  // skill flag; the GM's client turns it into a pending row on the card.
  Hooks.on("createChatMessage", (message) => {
    if (!game.user.isGM) return;
    // 0.133.0 (research): a roll the GM allowed from a Research request is answered as research, never a row on the card.
    if (L.readResearch?.(message)) { L.answerResearch?.(message)?.catch?.((err) => console.warn(`${L.ID} | research`, err)); return; }
    // Read the room (0.158.0): an Insight roll over everyone in sight, answered and never a row on the card.
    const room = L.readRoomRoll?.(message);
    if (room) { const rrow = L.readRoll(message, { gmRolls: !!L.setting("gmRolls"), actorImg: () => null, skills: ["ins"] }); if (rrow) L.answerRoom(message, rrow, room).catch((err) => console.warn(`${L.ID} | read the room`, err)); return; }
    // Ask around: Investigation or Persuasion, not a knowledge skill, so it is read before the knowledge rolls.
    if (L.readAsk?.(message)) { L.answerAsk(message).catch((err) => console.warn(`${L.ID} | ask around`, err)); return; }
    // The Second Throw: its second throw of a read that earned nothing is answered as that read again. Only with the module on, and
    // only the roll it said it throws; any other roll goes on below as every roll does (0.127.0, review).
    const again = game.modules?.get?.("the-second-throw")?.active ? L.rerollFlagFor?.(L.sizeUpMemory, message, { now: Date.now(), spent: L.secondThrowSpent }) : null;
    if (again) { const rrow = L.readRoll(message, { gmRolls: !!L.setting("gmRolls"), actorImg: (id) => game.actors.get(id)?.img ?? null, skills: [...L.SKILLS, "ins"] }); if (rrow) L.answerSizeUp(message, rrow, { flag: again }).catch((err) => console.warn(`${L.ID} | second throw`, err)); return; }
    // The social read rolls Insight, which is no knowledge skill: it is answered and never becomes a row on the card.
    // A roll from Try Size Up (0.100.0) is the GM's own and is answered all the same.
    // An NPC's own Size Up (1.27.0) is told where it was rolled (L.npcSizeUp): never a row, never a read.
    if (L.readSizeUp?.(message)?.npc) return;
    const trial = !!message?.flags?.[L.ID]?.sizeUp?.trial;
    if (L.readSizeUp?.(message)?.social) { const srow = L.readRoll(message, { gmRolls: trial || !!L.setting("gmRolls"), actorImg: (id) => game.actors.get(id)?.img ?? null, skills: [...L.SKILLS, "ins"] }); if (srow) L.answerSizeUp(message, srow).catch((err) => console.warn(`${L.ID} | social read`, err)); return; }
    // 1.85.0: a plain Insight check. On one person it tells their tells; on no one, the dossier open on the GM's screen says what it reaches.
    const insight = message?.flags?.[L.ID]?.sizeUp ? null : L.readRoll(message, { gmRolls: !!L.setting("gmRolls"), actorImg: () => null, skills: ["ins"] });
    if (insight) {
      const asked = L.insightFlag?.(insight);
      if (asked) { L.answerSizeUp(message, insight, { flag: asked }).catch((err) => console.warn(`${L.ID} | insight`, err)); return; }
      if (!insight.targetIds?.length && L.dossierInsight?.(insight)) return;
    }
    const row = L.readRoll(message, { gmRolls: trial || !!L.setting("gmRolls"), actorImg: (id) => game.actors.get(id)?.img ?? null });
    // A try's roll is answered but never waits on the card (0.101.0, found after 0.100.0: Tidy up left it there).
    // A Size Up answered by itself (0.175.0, audit) joins the card's list quietly, never opening it or switching its tab.
    // 1.51.0 (found in a rehearsal: two Size Ups told to the player still waited on the card, where Whisper would tell Few again): a read
    // answered by itself leaves the card once it is told; one Lorekeeper could not answer stays for the GM.
    if (row) {
      if (!trial) L.pushRow(row, { quiet: !!L.readSizeUp?.(message) });
      L.answerSizeUp(message, row).then((told) => { if (told && !trial && L.readSizeUp?.(message)) L.dismissRow?.(row.id); }).catch((err) => console.warn(`${L.ID} | size up`, err));
    }
    // A GM speaking as an NPC is the party meeting them (Faces).
    else L.meetFromMessage(message).catch((err) => console.warn(`${L.ID} | could not record the meeting`, err));
  });

  // Faces: a fight with a player character in it meets every NPC in it, when
  // it starts and whenever someone joins a fight already under way.
  const fought = (combat, options = {}) => { if (game.user.isGM && combat) L.meetFromCombat(combat, options).catch((err) => console.warn(`${L.ID} | could not record the fight`, err)); };
  // combatStart fires before the round becomes 1, so `started` is still false there.
  Hooks.on("combatStart", (combat) => fought(combat, { starting: true }));
  Hooks.on("createCombatant", (combatant) => fought(combatant?.combat ?? combatant?.parent));

  // A new actor named for a known person joins that face.
  // 1.44.2: once after a burst of new actors, and never for a compendium's (it reads every NPC in the world, so moving
  // 600 actors into a compendium with Stowage ran it 600 times: about a second each).
  const linkSoon = (globalThis.foundry?.utils?.debounce ?? ((fn) => fn))(() => { L.linkSameNamesNow?.().catch((err) => console.warn(`${L.ID} | link`, err)); }, 750);
  Hooks.on("createActor", (actor) => { if (game.user?.isGM && !actor?.pack) linkSoon(); });
  // A token placed of a masked face takes its alias at once (0.98.0); so does every token at the GM's login.
  Hooks.on("createToken", () => L.syncMaskedTokensSoon?.());
  // Faces with no art get their token's, else initials, in every Lorekeeper window (0.100.0).
  Hooks.on("renderApplicationV2", (app, el) => { if (el?.classList?.contains("lorekeeper")) { try { L.dressPortraits(el, { key: app.key ?? null }); } catch (err) { console.warn(`${L.ID} | portraits`, err); } } });
  // A combatant reads its token's name once (Foundry's prepareBaseData): a token renamed mid-fight is read again on every
  // client, so the tracker never keeps a masked face's real name, or its alias after the reveal.
  Hooks.on("updateToken", (tokenDoc, change) => {
    if (typeof change?.name !== "string") return;
    let stale = false;
    for (const combat of game.combats?.contents ?? []) for (const cb of combat.combatants?.contents ?? []) if (cb.tokenId === tokenDoc.id && !cb._source?.name) { cb.reset(); stale = true; }
    if (stale) ui.combat?.render?.();
  });
  Hooks.once("ready", () => L.syncMaskedTokensSoon?.());
  // Curse of Strahd's own animations: the blood ring reads the campaign itself; the clocks' red hangs on this class (0.148.0).
  // Every client, and again whenever the campaign is changed (0.175.0, audit: it was set once, so a change needed a reload).
  // 1.28.0, the bound book: one lk-book-<book> class too (raiders, strahd, vecna or other), which dresses the pages and the board.
  L.markCampaign = () => {
    const body = globalThis.document?.body;
    if (!body) return;
    body.classList?.toggle("lk-strahd", L.campaignNow?.() === "strahd");
    const book = L.bookNow?.() ?? "other";
    for (const b of L.BOOK_IDS ?? []) body.classList.toggle(`lk-book-${b}`, b === book);
  };
  Hooks.once("ready", () => L.markCampaign());
  Hooks.on("updateActor", (actor, changed) => {
    L.onMysteryFall?.(actor, changed).catch((err) => console.warn(`${L.ID} | mystery`, err));
  });
  // A masked face whose token name becomes visible is asked about, once.
  // Asked of the Gamemaster who changed the token, not of every GM window (0.48.0); a change from a player's side (a module) is the active GM's.
  Hooks.on("updateToken", (tokenDoc, change, options, userId) => { if (game.user.isGM && (userId === game.user.id || (!game.users?.get?.(userId)?.isGM && (!game.users?.activeGM || game.users.activeGM.isSelf)))) L.promptAutoReveal(tokenDoc, change, options).catch((err) => console.warn(`${L.ID} | reveal prompt failed`, err)); });

  // A token's faction on hover (0.57.0).
  Hooks.on("hoverToken", (token, hovered) => L.onHoverToken?.(token, hovered));
  Hooks.on("renderCombatTracker", (app, html) => { try { L.trackerNotes?.(app, html); } catch (err) { console.warn(`${L.ID} | tracker`, err); } });
  // 1.54.1: a foe's resistances, saves or effects change mid-fight (an effect on or off, Warband's Revert): its tracker pills redrawn.
  let trackerTimer = null;
  const trackerSoon = () => { clearTimeout(trackerTimer); trackerTimer = setTimeout(() => L.refreshTracker?.(), 150); };
  const inFight = (actor) => !!actor && !!game.combat?.combatants?.some?.((c) => c.actor === actor || (!actor.isToken && c.actorId === actor.id));
  Hooks.on("updateActor", (actor, changed) => { const s = changed?.system; if ((s?.traits || s?.abilities || s?.resources) && inFight(actor)) trackerSoon(); });
  for (const hook of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) Hooks.on(hook, (effect) => { const a = effect?.parent; if (a?.documentName === "Actor" && inFight(a)) trackerSoon(); });
  Hooks.on("renderTokenHUD", (app, html) => { L.hudMenu(app, html); L.hudSizeUp(app, html); L.hudPreview?.(app, html); L.hudDossier?.(app, html); L.hudSay?.(app, html); L.hudPlay?.(app, html); L.hudPersona?.(app, html); L.hudOneBook?.(app, html); });
  // The night view follows the scene.
  Hooks.on("canvasReady", () => L.refreshNight?.());
  // Marks on tokens: drawn with each token refresh, and again when the record or a fight changes.
  Hooks.on("refreshToken", (token, flags) => L.drawTokenMarks?.(token, flags));
  for (const hook of ["updateCombat", "createCombatant", "deleteCombatant", "deleteCombat", "combatStart"]) Hooks.on(hook, () => L.refreshTokenMarks?.());
  // Size Up as a feature on the sheet: using it sizes up the target, with no usage card of its own.
  // 1.43.0: false (a player's Size Up off their turn in a fight) stops the use before anything is spent.
  Hooks.on("dnd5e.preUseActivity", (activity, usage, dialog, message) => { try { if (L.preSizeUpActivity?.(activity, usage, dialog, message) === false) return false; } catch (err) { console.warn(`${L.ID} | size up feature`, err); } });
  // Tactical Mind saved a Size Up (0.177.0): the GM frees that read of the fighter's.
  Hooks.on("updateChatMessage", (message, changed) => { L.onTacticalMind?.(message, changed)?.catch?.((err) => console.warn(`${L.ID} | tactical mind`, err)); });
  // Misjudged (1.27.0): disadvantage on the next check, attack or save it takes, spent once the roll is set.
  Hooks.on("dnd5e.preRollD20Test", (config, dialog) => { try { L.onMisjudgedRoll?.(config, dialog); } catch (err) { console.warn(`${L.ID} | misjudged`, err); } });
  Hooks.on("dnd5e.postD20TestRollConfiguration", (rolls, config) => { try { L.onMisjudgedRolled?.(rolls, config); } catch (err) { console.warn(`${L.ID} | misjudged`, err); } });
  // 1.54.0: the Hunters edge, +1d4 on the reader's next attack against the foe read.
  Hooks.on("dnd5e.preRollAttackV2", (config) => { try { L.onSharpRoll?.(config); } catch (err) { console.warn(`${L.ID} | hunters edge`, err); } });
  Hooks.on("dnd5e.postD20TestRollConfiguration", (rolls, config) => { try { L.onSharpRolled?.(rolls, config); } catch (err) { console.warn(`${L.ID} | hunters edge`, err); } });
  // 1.29.1: a fight's Misjudged ends at the end of the one read's next turn; the GM clears it as the turn passes or the fight ends.
  Hooks.on("updateCombat", (combat) => { try { L.sweepMisjudged?.(combat); L.sweepSharp?.(combat); } catch (err) { console.warn(`${L.ID} | misjudged`, err); } });
  Hooks.on("deleteCombat", (combat) => { try { L.sweepMisjudged?.(combat, { over: true }); L.sweepSharp?.(combat, { over: true }); } catch (err) { console.warn(`${L.ID} | misjudged`, err); } });
  // Size Up by itself (1.37.0): a character made, handed to a player, or the world opening; one taken off a sheet stays off.
  Hooks.on("createActor", (actor) => { if (actor?.type === "character" && !actor.pack) L.autoSizeUpSoon?.(); });
  Hooks.on("updateActor", (actor, changed) => { if (actor?.type === "character" && (changed?.ownership || changed?.type)) L.autoSizeUpSoon?.(); });
  Hooks.on("updateUser", (user, changed) => { if (changed && "character" in changed) L.autoSizeUpSoon?.(); });
  Hooks.on("deleteItem", (item) => { L.onSizeUpDeleted?.(item)?.catch?.((err) => console.warn(`${L.ID} | size up taken off`, err)); });
  Hooks.once("ready", () => L.autoSizeUpSoon?.());
  Hooks.on("updateSetting", (setting) => { if (setting?.key === `${L.ID}.sizeUpAuto` && setting.value !== false && setting.value !== "false") L.autoSizeUpSoon?.(); });
  Hooks.on("dnd5e.postUseActivity", (activity) => { L.onSizeUpActivity?.(activity)?.catch?.((err) => console.warn(`${L.ID} | size up feature`, err)); });
  // The edge without midi-qol: dnd5e's own attack hooks grant the advantage and spend the edge.
  Hooks.on("dnd5e.preRollAttackV2", (config) => {
    try {
      if (game.modules?.get?.("midi-qol")?.active) return;
      const actor = config?.subject?.actor ?? config?.subject ?? null;
      const targets = [...(game.user?.targets ?? [])].map((tk) => tk?.document?.uuid ?? tk?.uuid).filter(Boolean);
      const spent = L.applyNativeEdge?.(config, { actor, targetUuids: targets, midiActive: false, advMode: CONFIG.Dice?.D20Roll?.ADV_MODE?.ADVANTAGE ?? 1 }) ?? [];
      if (spent.length) L._nativeEdgePending = spent;
    } catch (err) { console.warn(`${L.ID} | native edge`, err); }
  });
  Hooks.on("dnd5e.rollAttackV2", () => { const spent = L._nativeEdgePending ?? []; L._nativeEdgePending = null; for (const e of spent) e.delete?.().catch?.((err) => console.warn(`${L.ID} | native edge`, err)); });
  // An attack that lands on a read foe spends the attacker's edge against it.
  Hooks.on("midi-qol.AttackRollComplete", (workflow) => L.spendEdges?.(workflow)?.catch?.((err) => console.warn(`${L.ID} | edge`, err)));

  Hooks.on("renderJournalEntrySheet", (app, element) => { L.markSheet(app, element); L.injectWebButton(app, element); L.markLoreRead(app, element); });
  // Call it out: a whisper card the user may share with the table gets its button.
  // 1.16.0 (E4): a sibling's row on a Size Up card opens that module's page.
  Hooks.on("renderChatMessageHTML", (message, html) => {
    html?.querySelectorAll?.("[data-lk-sib]")?.forEach((b) => b.addEventListener("click", (ev) => {
      ev.preventDefault();
      let open = null; try { open = JSON.parse(b.dataset.lkSibOpen ?? "null"); } catch { open = null; }
      try { game.modules?.get?.(b.dataset.lkSib)?.api?.open?.(open); } catch (err) { console.warn(`${L.ID} | sibling open`, err); }
    }));
  });
  Hooks.on("renderChatMessageHTML", (message, html) => { try { L.decorateCallOut?.(message, html); } catch (err) { console.warn(`${L.ID} | call out`, err); } try { L.decorateShare?.(message, html); } catch (err) { console.warn(`${L.ID} | share`, err); } try { L.decorateLastTime?.(message, html); } catch (err) { console.warn(`${L.ID} | last time`, err); } try { L.decorateTruth?.(message, html); } catch (err) { console.warn(`${L.ID} | truth`, err); } try { L.decorateAspects?.(message, html); } catch (err) { console.warn(`${L.ID} | aspects`, err); } try { L.decorateEarned?.(message, html); } catch (err) { console.warn(`${L.ID} | ties a read turned up`, err); } try { L.decorateAway?.(message, html); L.decorateQuiet?.(message, html); L.decorateMomentVote?.(message, html); } catch (err) { console.warn(`${L.ID} | the night`, err); } });
  // The Dossier docks beside an NPC's sheet and leaves with it; it follows the record.
  for (const hook of ["renderActorSheetV2", "renderActorSheet"]) Hooks.on(hook, (app) => { try { L.dossierForSheet?.(app); } catch (err) { console.warn(`${L.ID} | dossier`, err); } });
  for (const hook of ["closeActorSheetV2", "closeActorSheet"]) Hooks.on(hook, (app) => L.closeDossierFor?.(app));
  // /web opens The Web; a player with the setting off is told so.
  /** What was typed in chat, as plain text. Foundry 14 hands the line over as HTML ("<p>/items</p>"), Foundry 13 as typed. */
  const plainChat = (text) => {
    const s = String(text ?? "");
    if (!/^\s*<p[\s>]/i.test(s)) return s.trim();
    return s.replace(/<br\b[^>]*>|<\/p>\s*<p\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00a0/g, " ")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").trim();
  };
  Hooks.on("chatMessage", (log, text) => L.onChatCommand(plainChat(text)));
  // 1.67.0: one list of what follows the record, so a GM who reads the vault again after another GM saved redraws the same.
  L.onRecordChanged = () => { L.syncFactionPagesSoon?.(); L.refreshWeb?.(); L.refreshDossiers?.(); L.refreshTimeline?.(); L.refreshGallery?.(); L.refreshWhoKnows?.(); L.refreshTokenMarks?.(); L.refreshNight?.(); L.refreshBoard?.(); L.refreshMap?.(); L.refreshCorks?.(); L.refreshAskTray?.(); L.refreshPartyCount?.(); L.refreshTracker?.(); L.syncMaskedTokensSoon?.(); };
  // The record changed: an open web follows it.
  for (const hook of ["updateSetting", "createSetting"]) Hooks.on(hook, (setting) => {
    if (setting.key === `${L.ID}.record`) L.onRecordChanged();
    if (setting.key === `${L.ID}.maskTokens`) L.syncMaskedTokensSoon?.();
    if (setting.key === `${L.ID}.currentChapter`) { L.refreshNight?.(); L.refreshCard?.(); }
    if (setting.key === `${L.ID}.tokenMarks`) L.refreshTokenMarks?.();
    if (setting.key === `${L.ID}.playersWeb`) L.closeWebIfBarred?.();
    // Dates read another way (0.49.0): every open view follows, and The Lore's pages are written again.
    if (setting.key === `${L.ID}.dates`) { L.refreshCard?.(); L.refreshDossiers?.(); L.refreshTimeline?.(); L.refreshCorks?.(); L.rewriteLoreDates?.().catch?.((err) => console.warn(`${L.ID} | dates`, err)); }
    // A voice installed or removed on another Gamemaster's screen is read afresh here too (0.49.0).
    if (setting.key === `${L.ID}.voices`) L.resetMonsterBooks?.();
  });

  // The source cache follows the world: any page change, or a change to the
  // sources setting, reads the sources again (GM only; players keep no cache).
  const refresh = () => {
    if (!game.user.isGM) return;
    L.invalidateSources();
    L.loadSourcePages().catch((err) => console.warn(`${L.ID} | could not reload the lore sources`, err));
  };
  for (const hook of ["createJournalEntryPage", "updateJournalEntryPage", "deleteJournalEntryPage"]) Hooks.on(hook, (page, changes) => { L.forgetTownOut?.(page)?.catch?.((err) => console.warn(`${L.ID} | town`, err)); refresh(); if (hook === "updateJournalEntryPage" && foundry.utils.hasProperty(changes ?? {}, "text.content")) L.cardRulingChanged?.(page); });
  Hooks.on("updateSetting", (setting) => { if (setting.key === `${L.ID}.sources`) refresh(); });
  Hooks.on("createSetting", (setting) => { if (setting.key === `${L.ID}.sources`) refresh(); });
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/main.js");
