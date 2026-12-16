globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Run them all (0.49.0). Each run plays
// part of the Lorekeeper on throwaway things: a scene with a wolf, a guard
// and a named stranger, a player who never logs in and their character. The
// real answer paths are handed the throwaway player's rolls (no dice, no
// roll card), the record and The Lore are read back, and every verdict comes
// from rehearse-model.js. Clearing up takes out every document the run made,
// tagged with its run, and every trace in the record: the faces, the ties,
// the factions and the marks of play its fight added.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const esc = (s) => L.escape(s);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const warn = (what, err) => console.warn(`${L.ID} | rehearsal: ${what}`, err);
  const isLeadGM = () => !!game.user?.isGM && !(game.users?.activeGM && !game.users.activeGM.isSelf);
  const J = (step, facts) => L.REHEARSAL_JUDGES[step](facts);

  /** The system's own creature by name, renamed when asked, unlinked; else a plain one. */
  const creature = async (sourceName, plain) => {
    try {
      const pack = game.packs?.get?.("dnd5e.monsters") ?? null;
      const index = pack ? await pack.getIndex() : null;
      const entry = index?.find?.((e) => e.name === sourceName);
      const doc = entry ? await pack.getDocument(entry._id) : null;
      if (doc) { const data = game.actors.fromCompendium(doc); return { ...data, prototypeToken: { ...(data.prototypeToken ?? {}), actorLink: false } }; }
    } catch (err) { warn(`the system's ${sourceName}`, err); }
    return { name: sourceName, type: "npc", ...plain, prototypeToken: { name: sourceName, actorLink: false } };
  };

  /** The whispers to the throwaway player made since a count of messages. */
  const whispersSince = (ctx, from) => game.messages.contents.slice(from).filter((m) => (m.whisper ?? []).includes(ctx.player.id));

  /** The pages of the GM's lore journal written for throwaway faces (0.61.0). */
  const ownPages = (j, keys) => (j?.pages?.contents ?? []).filter((p) => keys.has(p.getFlag?.(L.ID, "writtenFor"))).map((p) => p.id);
  /** A journal the run made, out of the lore sources again. */
  const dropSources = async (gone) => {
    const src = L.setting("sources") ?? [];
    if (gone.length && src.some((s) => s.type === "journal" && gone.includes(s.id))) { try { await L.setSources(src.filter((s) => !(s.type === "journal" && gone.includes(s.id))), { chosen: false }); } catch (err) { warn("the sources", err); } }
  };

  /** The names a run uses: the stage stops before making anything if a real face, actor or lore page answers to one (review). */
  const runNames = () => [t("LOREKEEPER.Rehearse.Name.Stranger"), t("LOREKEEPER.Rehearse.Name.Alias"), t("LOREKEEPER.Rehearse.Name.Character")];

  /**
   * What any earlier run left (a reload or a closed window skips the clear-up): its actors, scenes and players,
   * their faces in the record and their pages, swept before a new stage. Returns how many things it took.
   */
  const sweep = async () => {
    const actors = game.actors.filter((a) => L.isRehearsalThing(a));
    const scenes = game.scenes.filter((x) => L.isRehearsalThing(x));
    const users = game.users.filter((u) => !u.isGM && L.isRehearsalThing(u));
    // An interrupted run's throwaway factions (and their feuds and pages), found by their tag (review, 0.54.0).
    const factions = (L.getRecord().factions ?? []).filter((f) => f.rehearsal).map((f) => f.id);
    // A lore journal an interrupted run made (0.61.0), tagged by it.
    const ownJournals = game.journal.filter((j) => j.getFlag?.(L.ID, "ownLore") && L.isRehearsalThing(j));
    if (!actors.length && !scenes.length && !users.length && !factions.length && !ownJournals.length && !game.messages.some((m) => L.isRehearsalThing(m))) return 0;
    const keys = new Set(actors.map((a) => `Actor.${a.id}`));
    for (const j of game.journal.filter((x) => x.getFlag?.(L.ID, "ownLore"))) { const ids = ownPages(j, keys); if (ids.length) { try { await j.deleteEmbeddedDocuments("JournalEntryPage", ids); } catch (err) { warn("sweep: a page of Your lore", err); } } }
    const gone = [];
    for (const j of ownJournals) { if (!(j.pages?.contents ?? []).some((p) => !keys.has(p.getFlag?.(L.ID, "writtenFor")))) { try { await j.delete(); gone.push(j.id); } catch (err) { warn("sweep: Your lore", err); } } }
    await dropSources(gone);
    for (const journal of [L.loreJournal?.(), L.dramatisJournal?.()]) {
      const ids = (journal?.pages?.contents ?? []).filter((p) => keys.has(p.getFlag?.(L.ID, L.FLAGS.subjectKey))).map((p) => p.id);
      if (ids.length) { try { await journal.deleteEmbeddedDocuments("JournalEntryPage", ids); } catch (err) { warn("sweep: a page", err); } }
    }
    try { await L.serial(async () => { await L.saveRecord(L.rehearsalStripRecord(L.getRecord(), { keys: [...keys], factions })); }); } catch (err) { warn("sweep: the record", err); }
    try { const lore = L.loreJournal?.(); if (lore && factions.length) await L.syncOverview(lore, L.getRecord()); } catch (err) { warn("sweep: The Lore", err); }
    for (const x of scenes) { try { await x.delete(); } catch (err) { warn("sweep: a scene", err); } }
    for (const a of actors) { try { await a.delete(); } catch (err) { warn("sweep: an actor", err); } }
    for (const u of users) { try { await u.delete(); } catch (err) { warn("sweep: a player", err); } }
    // An interrupted run's tagged chat lines (the tie's, the theory's), and The Lore's index without its faces (review).
    let cards = 0;
    for (const m of game.messages.filter((m) => L.isRehearsalThing(m))) { try { await m.delete(); cards += 1; } catch (err) { warn("sweep: a card", err); } }
    try { const lore = L.loreJournal?.(); if (lore && keys.size) await L.syncOverview(lore, L.publicRecord(L.getRecord())); } catch (err) { warn("sweep: The Lore", err); }
    return actors.length + scenes.length + users.length + factions.length + gone.length + cards;
  };

  /**
   * The stage: a throwaway player who cannot log in (a random password no one is shown; a Player, since Foundry 13
   * refuses a role-less user ownership of its character, live), their character, a wolf, a
   * guard and a made-up stranger on a throwaway scene. Nothing is made when a real face, actor or lore page
   * already answers to one of the run's names; a throwaway linked to a real face by name is unlinked.
   */
  const stage = async (ctx) => {
    if (!isLeadGM()) throw new Error(t("LOREKEEPER.Rehearse.NotActive"));
    const names = runNames();
    const clash = L.rehearsalNameClash(L.getRecord(), names);
    for (const n of names) if (!clash.includes(n) && game.actors.some((a) => !L.isRehearsalThing(a) && L.normName(a.name) === L.normName(n))) clash.push(n);
    const stranger = names[0];
    if (!clash.includes(stranger) && L.matchPages({ key: "Actor.rehearsal", name: stranger, names: [stranger], kind: "People" }, L.sourcePages()).length) clash.push(stranger);
    if (clash.length) { ctx.clash = clash; return false; }
    // What the Lorekeeper had before, so journals and a folder this run makes are taken away with it.
    ctx.made = { journals: new Set(game.journal.contents.map((j) => j.id)), folders: new Set(game.folders.contents.map((f) => f.id)) };
    const tag = { [L.ID]: { rehearsal: ctx.run } };
    ctx.player = await User.create({ name: t("LOREKEEPER.Rehearse.Name.Player"), role: CONST.USER_ROLES.PLAYER, password: foundry.utils.randomID(24), flags: tag });
    const make = async (data) => { const a = await Actor.create(foundry.utils.mergeObject(data, { flags: tag }, { inplace: false })); ctx.actors.push(a.id); return a; };
    ctx.character = await make({ name: t("LOREKEEPER.Rehearse.Name.Character"), type: "character", ownership: { default: 0, [ctx.player.id]: 3 } });
    ctx.wolf = await make(await creature("Wolf", { system: { details: { type: { value: "beast" }, cr: 0.25 } } }));
    ctx.guard = await make(await creature("Guard", { system: { details: { type: { value: "humanoid" }, cr: 0.125 }, abilities: { int: { value: 10 } } } }));
    ctx.stranger = await make({ name: stranger, type: "npc", system: { details: { type: { value: "humanoid" } }, abilities: { int: { value: 12 } } }, prototypeToken: { actorLink: false } });
    ctx.scene = await Scene.create({ name: t("LOREKEEPER.Rehearse.Name.Scene"), active: false, navigation: false, width: 1400, height: 1000, flags: tag });
    const at = async (a, x, y) => (await a.getTokenDocument({ x, y, flags: tag })).toObject();
    await ctx.scene.createEmbeddedDocuments("Token", [await at(ctx.wolf, 200, 200), await at(ctx.guard, 400, 200), await at(ctx.stranger, 600, 200), await at(ctx.character, 400, 500)]);
    // The guard's persona is rolled by the placing GM's own hook, and a new actor may be linked by name: a moment for both.
    // Tokens become someone by themselves only once a new world's setup is done (0.59.0, review).
    for (let i = 0; i < 20 && (L.personasAuto?.() ?? L.setting("personas") !== false) && !L.personaOf?.(ctx.token(ctx.guard)); i++) await wait(150);
    await wait(300);
    for (const id of ctx.actors) { const a = game.actors.get(id); if (a?.getFlag?.(L.ID, "faceOf")) { try { await a.unsetFlag(L.ID, "faceOf"); } catch (err) { warn("unlinking a throwaway", err); } } }
    return true;
  };

  /**
   * A throwaway player's roll as dnd5e makes it (its own skill roll, not posted) wrapped as the message dnd5e
   * writes, read by the Lorekeeper's own reading of a roll, then answered: so an ok means a player's roll is
   * read and answered. `bonus` steers the total (no dice to luck). Returns the whisper it made, and whether it read.
   */
  const playerRoll = async (ctx, { skill, bonus, flags }) => {
    const hook = Hooks.once("dnd5e.preRollSkillV2", (config) => { for (const r of config.rolls ?? []) r.parts = [...(r.parts ?? []), String(bonus)]; });
    let rolls = null;
    try { rolls = await ctx.character.rollSkill({ skill }, { configure: false }, { create: false }); } finally { Hooks.off("dnd5e.preRollSkillV2", hook); }
    const roll = Array.isArray(rolls) ? rolls[0] : rolls ?? null;
    return { id: foundry.utils.randomID(), author: ctx.player, speaker: { actor: ctx.character.id, alias: ctx.character.name, scene: ctx.scene.id, token: null },
      rolls: roll ? [roll] : [], flags: { dnd5e: { roll: { type: "skill", skillId: skill } }, [L.ID]: flags }, timestamp: Date.now() };
  };
  const sizeUp = async (ctx, actor, { bonus, skill = "nat", social = false } = {}) => {
    const tok = ctx.token(actor);
    const message = await playerRoll(ctx, { skill, bonus, flags: { sizeUp: { subjectKey: L.subjectFromToken(tok).key, tokenId: tok.id, sceneId: ctx.scene.id, characterId: ctx.character.id, social } } });
    const row = L.readRoll(message, { gmRolls: false, actorImg: () => null, skills: [...L.SKILLS, "ins"] });
    const flag = L.readSizeUp(message);
    if (!row || !flag) return { card: null, unread: true };
    const from = game.messages.size;
    await L.answerSizeUp(message, row, { flag });
    await wait(200);
    return { card: whispersSince(ctx, from).at(-1) ?? null, unread: false };
  };

  // ---- the runs: each fills ctx.out[step] with a verdict ----
  const RUNS = {
    install: async (ctx) => { ctx.out.install = J("install", L.installNow?.() ?? null); },

    // The session saga (0.82.0, the Grand Bazaar's Saga run): what the next End the session would tell, read from the world and
    // never written; a page told from made-up moments in memory; the session's start and count left where they were.
    saga: async (ctx) => {
      const marks = () => JSON.stringify(L.setting("sagaMarks") ?? {});
      const before = marks();
      try {
        const got = await L.sagaGatherNow();
        ctx.out.sagaNext = J("sagaNext", { kills: got.kills.length, moments: got.events.length, deals: got.market.length, rolls: got.records.length });
      } catch (err) { ctx.out.sagaNext = L.rehearsalFault(err); }
      try {
        const coin = game.system?.id === "sw5e" ? "credits" : "gold";
        ctx.out.sagaPage = J("sagaPage", L.sagaRehearsalPage({ who: t("LOREKEEPER.Rehearse.Name.Character"), bazaar: !!L.bazaarSagaApi?.(), t, coin }));
      } catch (err) { ctx.out.sagaPage = L.rehearsalFault(err); }
      ctx.out.sagaMarks = J("sagaMarks", { same: marks() === before });
    },

    sizeup: async (ctx) => {
      const key = `Actor.${ctx.wolf.id}`;
      const kept = !!L.setting("privateKnowledge");
      const miss = await sizeUp(ctx, ctx.wolf, { bonus: -40 });
      ctx.out.missed = miss.unread ? J("read", { unread: true }) : J("missed", { sent: !!miss.card, callOut: miss.card ? L.callOutAllowed(miss.card, { userId: ctx.player.id }) : true });
      const hit = await sizeUp(ctx, ctx.wolf, { bonus: 40 });
      const card = hit.card;
      const record = L.getRecord();
      const held = L.heldBands(record, key, { viewerId: ctx.player.id });
      const page = L.subjectPage(L.loreJournal(), key);
      const content = String(card?.content ?? "");
      const bands = (content.match(/<h4\b/g) ?? []).length;
      const clues = !!L.clueModeOn?.();
      ctx.out.read = J("read", { unread: hit.unread, lore: bands > 0 || held.length > 0, whispered: !!card, held, page: !!page, private: kept, clues });
      ctx.out.folded = J("folded", { bands, folded: /class="lk-whisper-more"/.test(content), clues });
      const model = L.dossierModel(record, key, { isGM: false, viewerId: ctx.player.id, t });
      // The Seen tab (0.78.0) is what the reader saw, beside the tiers: not a tier named otherwise (found live in 0.88.0: every
      // Size up since 0.78 keeps Seen lines, so this step failed).
      ctx.out.dossier = J("dossier", { labels: (model?.tabs ?? []).filter((x) => x.id !== "seen").map((x) => x.label), tiers: L.BANDS.map((b) => t(`LOREKEEPER.Tier.${b}`)), sizedUp: String(model?.ledger ?? "").includes(t("LOREKEEPER.Ledger.SizedUp")) });
      const text = String(page?.text?.content ?? "");
      const today = L.localDate(new Date().toISOString());
      ctx.out.dates = J("dates", { private: kept, mode: L.dateMode(), calendar: !!L.stampDate().gameDate, realDate: !!today && text.includes(today), rawMoment: /\d{4}-\d{2}-\d{2}T\d{2}:/.test(text), noPlay: !(L.sessionClock(record).moments ?? []).length });
    },

    social: async (ctx) => {
      const on = L.personasAuto?.() ?? L.setting("personas") !== false;
      const tok = ctx.token(ctx.guard);
      const persona = L.personaOf?.(tok) ?? null;
      ctx.out.persona = J("persona", { on, renamed: !!persona && tok.name !== ctx.guard.name, name: tok.name });
      const read = await sizeUp(ctx, ctx.guard, { bonus: 20, skill: "ins", social: true });
      ctx.out.social = read.unread ? J("read", { unread: true }) : J("social", { sent: !!read.card });
      ctx.out.unrecorded = J("unrecorded", { persona: !!persona, met: L.getRecord().subjects[L.subjectFromToken(ctx.token(ctx.guard)).key]?.met?.count ?? 0 });
    },

    meetings: async (ctx) => {
      await fight(ctx);
      const record = L.getRecord();
      const strangerKey = `Actor.${ctx.stranger.id}`, wolfKey = `Actor.${ctx.wolf.id}`;
      const cards = L.corkModel(record, { isGM: true, t }).columns.flatMap((c) => c.cards.map((x) => x.key));
      ctx.out.board = J("board", { named: cards.includes(strangerKey), plain: cards.includes(wolfKey) });
      await L.maskFace(L.subjectFromToken(ctx.token(ctx.stranger)), { alias: t("LOREKEEPER.Rehearse.Name.Alias") });
      const masked = L.getRecord();
      const seen = JSON.stringify([L.dossierModel(masked, strangerKey, { isGM: false, viewerId: ctx.player.id, t }), L.webModel(masked, { isGM: false, viewerId: ctx.player.id, factions: true })]);
      ctx.out.mask = J("mask", { leaked: seen.includes(ctx.stranger.name) });
      const id = await L.addFactionNow({ name: t("LOREKEEPER.Rehearse.Name.Faction"), rehearsal: ctx.run });
      ctx.factions.push(id);
      await L.setFactionsNow(strangerKey, [id]);
      const gm = L.corkModel(L.getRecord(), { isGM: true, t });
      const offered = L.legendOffers(L.corkLegendHtml({ factions: gm.factions, isGM: true, layers: { factions: true }, t }), id);
      await L.removeFactionNow(id);
      const after = L.getRecord();
      ctx.out.faction = J("faction", { offered, removed: !(after.factions ?? []).some((f) => f.id === id) && !(after.subjects[strangerKey]?.factions ?? []).includes(id) });
      // Learned by a roll (0.54.0): the wolf in a throwaway faction at feud with another, read high; the whisper's
      // line, the membership kept (the party's, or the player's while knowledge is private), the feud known.
      if (!L.factionRollsOn?.()) { ctx.out.learned = J("learned", { off: true }); return; }
      if (!L.getRecord().subjects[wolfKey]) await sizeUp(ctx, ctx.wolf, { bonus: 40 });
      const kin = await L.addFactionNow({ name: t("LOREKEEPER.Rehearse.Name.Faction"), rehearsal: ctx.run });
      const rivals = await L.addFactionNow({ name: t("LOREKEEPER.Rehearse.Name.Feud"), rehearsal: ctx.run });
      ctx.factions.push(kin, rivals);
      await L.setFactionsNow(wolfKey, [kin]);
      await L.addFeudNow({ a: kin, b: rivals, bond: "enemy" });
      const read = await sizeUp(ctx, ctx.wolf, { bonus: 40 });
      const now = L.getRecord();
      const e = now.subjects[wolfKey] ?? {};
      const feud = (now.feuds ?? []).find((f) => f.a === kin && f.b === rivals);
      ctx.out.learned = J("learned", { line: /lk-learned/.test(String(read.card?.content ?? "")), kept: (e.factionsKnown ?? []).includes(kin) || (e.factionsKnownBy?.[ctx.player.id] ?? []).includes(kin), feud: !!feud && L.feudSeen(feud, ctx.player.id) });
      await L.removeFactionNow(kin);
      await L.removeFactionNow(rivals);
    },

    // The faction board (0.58.0): what 0.56.0 and 0.57.0 asked the GM to check by hand, pressed as the
    // GM's buttons press it and read as the throwaway player. The wolf is unmasked, the stranger stays hooded and is made
    // the head; the run's faction is swept with the others.
    factionboard: async (ctx) => {
      await fight(ctx);
      const wolfKey = `Actor.${ctx.wolf.id}`, strangerKey = `Actor.${ctx.stranger.id}`;
      if (!L.getRecord().subjects[wolfKey]) await sizeUp(ctx, ctx.wolf, { bonus: 40 });
      const steps = L.REHEARSAL_RUNS.find((r) => r.id === "factionboard").steps;
      if (!L.getRecord().subjects[wolfKey] || !L.getRecord().subjects[strangerKey]) {
        // Why it could not set up (review): fights off and no stranger is worth a look; anything else is a fault naming the faces.
        const fightOn = L.setting("facesOn") !== false && L.setting("combatCounts") !== false;
        const strangerMissing = !L.getRecord().subjects[strangerKey];
        const setUp = strangerMissing && !fightOn ? J("fight", { on: false }) : J("revealed", { noFaces: true });
        for (const s of steps.filter((x) => x !== "hud")) ctx.out[s] = setUp;
      }
      else {
        const viewer = { isGM: false, viewerId: ctx.player.id };
        const id = await L.addFactionNow({ name: t("LOREKEEPER.Rehearse.Name.Faction"), rehearsal: ctx.run });
        ctx.factions.push(id);
        for (const k of [wolfKey, strangerKey]) await L.setFactionsNow(k, [...(L.getRecord().subjects[k]?.factions ?? []), id]);
        const namesOf = (k) => { const e = L.getRecord().subjects[k] ?? {}; return [e.name, e.mask?.realName, k === strangerKey ? ctx.stranger.name : null].filter(Boolean); };
        const boardFor = () => L.factionBoard(L.getRecord(), viewer).find((f) => f.id === id) ?? null;
        const cards = (b) => (b ? [b.head, ...b.members].filter(Boolean) : []);
        const leaks = (b, keys) => { const s = JSON.stringify(b ?? {}); return cards(b).some((c) => c.hooded && (c.key || c.name)) || keys.flatMap(namesOf).some((n) => s.includes(n)); };
        const hiddenBefore = !boardFor();
        // As the hood button presses it (0.58.0).
        await L.toggleFactionRevealNow(id, "hood");
        let b = boardFor();
        ctx.out.revealed = J("revealed", { hiddenBefore, shown: !!b, hoods: cards(b).filter((c) => c.hooded).length, total: cards(b).length, leaked: leaks(b, [wolfKey, strangerKey]) });
        const clue = t("LOREKEEPER.Rehearse.Name.Clue");
        // A player's board holds only those the party met (0.77.0), so the wolf is met before its clue (0.90.0: the step
        // failed in every world since, the wolf being only sized up).
        if (!(L.getRecord().subjects[wolfKey]?.met?.count > 0)) await L.meetNow(L.subjectOfKey(wolfKey));
        await L.setCluesNow(wolfKey, id, [clue]);
        await L.revealClueNow(wolfKey, id);
        b = boardFor();
        ctx.out.clue = J("clue", { shown: cards(b).some((c) => c.hooded && (c.clues ?? []).includes(clue)), leaked: leaks(b, [wolfKey, strangerKey]) });
        await L.setMembershipKnownNow(wolfKey, id, true);
        b = boardFor();
        const others = cards(b).filter((c) => c.key !== wolfKey);
        ctx.out.unmasked = J("unmasked", { named: cards(b).some((c) => !c.hooded && c.key === wolfKey && c.name === L.getRecord().subjects[wolfKey]?.name), othersHooded: others.length > 0 && others.every((c) => c.hooded) });
        await L.setFactionHeadNow(id, strangerKey);
        b = boardFor();
        const gm = L.factionBoard(L.getRecord(), { isGM: true }).find((f) => f.id === id);
        ctx.out.headed = J("headed", { gm: gm?.head?.key === strangerKey, hooded: !!b?.head?.hooded, leaked: leaks(b, [strangerKey]) });
        const card = (k) => L.tokenFactionCard(L.getRecord(), k, viewer);
        // A wolf the player has not met in this world's settings has no card to show: worth a look, not a fault.
        ctx.out.hovercard = L.isPlayerVisible(L.getRecord().subjects[wolfKey]) ? J("hovercard", { hoodedNone: !card(strangerKey), unmaskedShows: !!card(wolfKey)?.factions?.some((f) => f.id === id) })
          : J("hovercard", { unseen: true });
        await L.removeFactionNow(id);
      }
      // The token's button (0.57.0): a stock token with no persona offers one, pressing names it, then it offers Roll again.
      if (L.setting("personas") === false) { ctx.out.hud = J("hud", { on: false }); return; }
      const [doc] = await ctx.scene.createEmbeddedDocuments("Token", [(await ctx.guard.getTokenDocument({ x: 800, y: 200, flags: { [L.ID]: { rehearsal: ctx.run } } })).toObject()]);
      for (let i = 0; i < 20 && !L.personaOf(doc); i++) await wait(150);
      await doc.update({ name: ctx.guard.prototypeToken.name, [`flags.${L.ID}.-=persona`]: null });
      const button = () => { const el = globalThis.document.createElement("div"); el.innerHTML = '<div class="col left"></div>'; L.hudPersona({ object: { document: doc } }, el); return el.querySelector(".lk-hud-persona"); };
      const first = button();
      const give = !!first?.querySelector(".fa-user-plus");
      first?.click();
      for (let i = 0; i < 20 && !L.personaOf(doc); i++) await wait(150);
      ctx.out.hud = J("hud", { on: true, give, given: !!L.personaOf(doc) && doc.name !== ctx.guard.prototypeToken.name, reroll: !!button()?.querySelector(".fa-dice") });
    },

    // The story so far (0.58.0: "lets do 1 and 2"): more of what the checklist asked the GM to try by hand,
    // pressed as the buttons and a player's client press it, on the stranger, and read as the throwaway player.
    story: async (ctx) => {
      await fight(ctx);
      const strangerKey = `Actor.${ctx.stranger.id}`, wolfKey = `Actor.${ctx.wolf.id}`;
      // Run alone, the wolf may never have been read: the tie needs it in the record.
      if (!L.getRecord().subjects[wolfKey]) await sizeUp(ctx, ctx.wolf, { bonus: 40 });
      const steps = L.REHEARSAL_RUNS.find((r) => r.id === "story").steps;
      if (!L.getRecord().subjects[strangerKey]) {
        const fightOn = L.setting("facesOn") !== false && L.setting("combatCounts") !== false;
        const setUp = fightOn ? J("befell", { noFaces: true }) : J("fight", { on: false });
        for (const s of steps) ctx.out[s] = setUp;
        return;
      }
      // The tie's and the verdict's lines to the table, swept with the run's other cards.
      // Only the run's own lines (review: a real read's whisper made meanwhile is never taken).
      const keepCards = (from) => { for (const m of game.messages.contents.slice(from)) if (m.author?.id === game.user.id && (m.flags?.[L.ID]?.tie || m.flags?.[L.ID]?.theory)) ctx.messages.add(m.id); };
      const asPlayer = () => L.dossierModel(L.getRecord(), strangerKey, { isGM: false, viewerId: ctx.player.id, t });
      const line = t("LOREKEEPER.Rehearse.Name.Befell");
      await L.addBefell(L.subjectOfKey(strangerKey), line);
      ctx.out.befell = J("befell", { written: String(L.subjectPage(L.loreJournal(), strangerKey)?.text?.content ?? "").includes(line) });
      await L.setStandingNow(strangerKey, -2);
      const d = asPlayer();
      ctx.out.standing = J("standing", { shown: !d?.plainCreature && d?.standing?.value === -2 && d?.standing?.label === t(`LOREKEEPER.Standing.${L.standingWord(-2)}`) });
      // The wolf met on the rehearsal's own scene (review): a player's web shows only faces the party has met.
      if (L.getRecord().subjects[wolfKey]) await L.recordMeetingNow(L.subjectOfKey(wolfKey), { how: "fought", sceneId: ctx.scene.id, scene: ctx.scene.name, at: new Date().toISOString(), gameDate: null, party: [] });
      // Made as the GM draws one on the Web (0.62.0): its kind and words, then one way, the stranger's toward the wolf.
      const drawn = await L.makeTieNow({ a: strangerKey, b: wolfKey, bond: "ally", label: t("LOREKEEPER.Rehearse.Name.Tie") });
      if (drawn) await L.editTieNow(strangerKey, wolfKey, { from: strangerKey });
      if (!L.getRecord().subjects[wolfKey]) { ctx.out.tie = J("tie", { noWolf: true }); ctx.out.webtie = J("webtie", { noWolf: true }); }
      else if (!L.canRevealTie(L.getRecord(), strangerKey, wolfKey)) { ctx.out.tie = J("tie", { unseen: true }); ctx.out.webtie = J("webtie", { unseen: true }); }
      else {
        const lines = () => [strangerKey, wolfKey].map((k) => (L.getRecord().subjects[k]?.befell ?? []).length);
        const [sb, wb] = lines();
        const from = game.messages.size;
        let revealed = false;
        try { revealed = await L.revealTieNow(strangerKey, wolfKey); } finally { keepCards(from); }
        const [sa, wa] = lines();
        const web = L.webModel(L.getRecord(), { isGM: false, viewerId: ctx.player.id });
        ctx.out.tie = J("tie", { revealed: !!revealed, both: sa > sb && wa > wb, web: (web?.threads ?? []).some((x) => x.kind === "bond" && L.tieKey(x.a, x.b) === L.tieKey(strangerKey, wolfKey) && !x.dashed) });
        // Where the player reads it: the ledger beside their web with its words, and its arrow on the thread.
        const ledger = L.webLedger(L.getRecord(), strangerKey, { isGM: false, viewerId: ctx.player.id });
        const row = ledger?.rows?.find((x) => x.other === wolfKey);
        // The tie, not the met-together thread the two also have (found live).
        const thread = (web?.threads ?? []).find((x) => x.kind === "bond" && L.tieKey(x.a, x.b) === L.tieKey(strangerKey, wolfKey));
        ctx.out.webtie = J("webtie", { drawn: !!drawn, words: row?.label === t("LOREKEEPER.Rehearse.Name.Tie"), oneWay: row?.way === "out" && thread?.from === strangerKey });
      }
      // As the player's client sends it (L.pinTheoryNow's socket), then judged by the GM.
      const text = t("LOREKEEPER.Rehearse.Name.Theory");
      L.onTheorySocket({ type: "theory", key: strangerKey, text, by: ctx.player.id, at: new Date().toISOString() });
      const theoryOf = () => (L.getRecord().subjects[strangerKey]?.theories ?? []).find((x) => x.text === text) ?? null;
      for (let i = 0; i < 20 && !theoryOf(); i++) await wait(150);
      const th = theoryOf();
      const gmSees = !!L.dossierModel(L.getRecord(), strangerKey, { isGM: true, t })?.theories?.some((x) => x.text === text);
      if (th) { const from = game.messages.size; try { await L.judgeTheoryNow(strangerKey, th.id, true); } finally { keepCards(from); } }
      ctx.out.theory = J("theory", { arrived: !!th, gmSees, proved: !!asPlayer()?.theories?.some((x) => x.text === text && x.verdictLabel === t("LOREKEEPER.Theory.VerdictTrue")) });
      const e = L.getRecord().subjects[strangerKey];
      const rows = L.timelineModel(L.getRecord(), { isGM: false, viewerId: ctx.player.id, t }).filter((r) => r.key === strangerKey);
      const times = rows.map((r) => Date.parse(r.at ?? "") || 0);
      const firstAt = e?.met?.meetings?.[0]?.at ?? null;
      ctx.out.timeline = J("timeline", { befell: rows.some((r) => r.text === line), met: !!firstAt && rows.some((r) => r.at === firstAt), newestFirst: times.every((x, i) => i === 0 || times[i - 1] >= x) });
      const dp = L.dramatisPage(strangerKey);
      ctx.out.dramatis = J("dramatis", { page: !!dp, named: !!dp && `${dp.name ?? ""} ${dp.text?.content ?? ""}`.includes(ctx.stranger.name) });
      const shownName = L.publicRecord(L.getRecord()).subjects?.[strangerKey]?.name ?? "";
      const index = (L.loreJournal()?.pages?.contents ?? []).find((p) => p.getFlag?.(L.ID, L.FLAGS.index));
      ctx.out.index = J("index", { listed: !!shownName && String(index?.text?.content ?? "").includes(shownName) });
    },

    ask: async (ctx) => {
      await fight(ctx);
      const strangerKey = `Actor.${ctx.stranger.id}`;
      const name = L.getRecord().subjects[strangerKey]?.name ?? ctx.stranger.name;
      // Asked only when the name finds the stranger the run made: an ask writes to whatever face it finds (review).
      if (L.resolveAsk(L.getRecord(), name, { chapter: L.currentChapter?.() ?? "", viewerId: ctx.player.id }) !== strangerKey) { ctx.out.answer = J("answer", { clash: true }); ctx.out.again = L.rehearsalWaiting(); return; }
      const message = await playerRoll(ctx, { skill: "inv", bonus: 40, flags: { askAround: { name, characterId: ctx.character.id } } });
      const from = game.messages.size;
      if (L.readAsk(message)) await L.answerAsk(message);
      await wait(200);
      ctx.out.answer = J("answer", { sent: whispersSince(ctx, from).length > 0 });
      ctx.out.again = J("again", { noRoll: L.askNoRoll(L.getRecord(), strangerKey, { viewerId: ctx.player.id, characterKey: `Actor.${ctx.character.id}`, now: Date.now() }) });
    },

    // Your own campaign (0.61.0: "Lets do them all"): 0.59.0 and 0.60.0 pressed through the module's own
    // functions on the stranger and the wolf. Last of the runs: it merges the two.
    yours: async (ctx) => {
      await fight(ctx);
      const strangerKey = `Actor.${ctx.stranger.id}`, wolfKey = `Actor.${ctx.wolf.id}`;
      if (!L.getRecord().subjects[strangerKey]) {
        // Worth a look, not a fault, where fights are no meetings (review): the stranger is never met then.
        const fightOn = L.setting("facesOn") !== false && L.setting("combatCounts") !== false;
        for (const s of ["writelore", "reads", "factionsed", "undo"]) ctx.out[s] = fightOn ? J("befell", { noFaces: true }) : J("fight", { on: false });
      }
      else {
        // Lore written for the stranger, read as a roll reads it; the journal tagged when the run made it, so a sweep finds it.
        const lines = t("LOREKEEPER.Rehearse.Name.Lore");
        const page = await L.saveOwnLore(strangerKey, L.loreProseToHtml(lines));
        const journal = page?.parent ?? null;
        if (journal && !ctx.made?.journals?.has(journal.id)) { try { await journal.setFlag(L.ID, "rehearsal", ctx.run); } catch (err) { warn("tagging Your lore", err); } }
        const first = lines.split(/\n\s*\n/)[0].trim();
        // The new page's hook reads the sources again in the background: the read waits for them, as a player's roll would find them.
        await wait(300);
        if (!L.sourcesReady?.()) await L.loadSourcePages();
        const lore = await L.loreFor(L.subjectOfKey(strangerKey));
        ctx.out.writelore = J("writelore", { page: !!page && page.getFlag?.(L.ID, "writtenFor") === strangerKey, read: (lore.harvested?.common ?? []).includes(first) && lore.sourceUuid === page?.uuid,
          notSource: !!page && !L.sourcePages().some((p) => p.uuid === page.uuid) });
        const reads = await L.readsNow(strangerKey);
        ctx.out.reads = J("reads", { source: reads.source, own: !!page && reads.uuid === page.uuid, tiers: reads.tiers.map((x) => x.count) });
        // The Factions editor on a throwaway faction: renamed (its old name kept), a member added by name.
        const name = t("LOREKEEPER.Rehearse.Name.EdFaction"), renamed = t("LOREKEEPER.Rehearse.Name.EdRenamed");
        const id = await L.addFactionNow({ name, colour: "#d4b25f", rehearsal: ctx.run });
        if (id) ctx.factions.push(id);
        await L.setFactionLookNow(id, { name: renamed, colour: "#2f5d8a" });
        const keys = L.subjectKeysByName(L.getRecord(), ctx.stranger.name);
        if (keys.length === 1) await L.setFactionsNow(keys[0], [...(L.getRecord().subjects[keys[0]]?.factions ?? []), id]);
        const f = (L.getRecord().factions ?? []).find((x) => x.id === id);
        const model = L.factionsEditorModel(L.getRecord(), { selected: id });
        ctx.out.factionsed = J("factionsed", { renamed: f?.name === renamed && f?.colour === "#2f5d8a", alias: (f?.aliases ?? []).includes(name), member: !!model.current?.members?.some((m) => m.key === strangerKey) });
      }
      // Persona names of a test list, rolled from the module's tables as a persona is; the GM's own names never written.
      const own = { mode: "only", kinds: { humanoid: { first: [t("LOREKEEPER.Rehearse.Name.FirstName")], epithet: [] } } };
      const tables = L.withOwnNames(await L.loadPersonaTables(), L.personaCampaign(), own);
      const rolled = Array.from({ length: 5 }, (_, i) => L.rollPersonaName({ tables, campaign: L.personaCampaign(), category: "humanoid", seed: `${ctx.run}-${i}` })?.first);
      ctx.out.names = J("names", { all: rolled.every((x) => x === t("LOREKEEPER.Rehearse.Name.FirstName")) });
      // A pack made from this world, read back from its file and its journal's pages, installed and removed (in memory only).
      const made = L.packFromWorld({ title: t("LOREKEEPER.Rehearse.Name.Pack"), parts: L.PACK_PARTS, profiles: {}, record: L.getRecord(), names: own, voice: null });
      const names = (p) => (p?.factions ?? []).map((x) => x.name).join("|");
      const file = L.packFromFile(JSON.stringify(made));
      const back = L.packFromJournal(L.packJournalPages(made, { t }).map((p) => ({ part: p.part, html: p.html })), { title: made.title });
      const packId = `${ctx.run}`.toLowerCase().replace(/[^a-z0-9-]/g, "");
      const installed = L.registerPack({ ...file.pack, id: packId, installed: true }) && !!L.packById(packId)?.installed;
      const removed = L.unregisterPack(packId) && !L.packById(packId);
      ctx.out.packs = J("packs", { file: !file.problem && names(file.pack) === names(made) && JSON.stringify(file.pack.names) === JSON.stringify(made.names), journal: !back.problems.length && names(back.pack) === names(made), installed, removed });
      if (!L.getRecord().subjects[strangerKey]) return;
      // A merge keeps the record first, naming the tool; the GM's own backup put straight back.
      if (!L.getRecord().subjects[wolfKey]) await sizeUp(ctx, ctx.wolf, { bonus: 40 });
      if (!L.getRecord().subjects[wolfKey]) { ctx.out.undo = J("undo", { noFaces: true }); return; }
      // In memory while the run merges (0.61.0, after the review): the GM's five backups are never touched, even by a reload.
      const indexWas = JSON.stringify(L.setting("recordBackups") ?? []);
      let b = null;
      L.rehearsalBackups = [];
      try { await L.mergeFacesNow(wolfKey, strangerKey); b = L.rehearsalBackups[0] ?? null; }
      finally { L.rehearsalBackups = null; }
      ctx.out.undo = J("undo", { saved: !!b?.record?.subjects?.[wolfKey], named: b?.tool === "LOREKEEPER.Merge.Button", putBack: JSON.stringify(L.setting("recordBackups") ?? []) === indexWas });
    }
  };

  /** The fight with the stranger, once per press: a combat made in memory and never saved, handed to the meeting hook. */
  const fight = async (ctx) => {
    if (ctx.fought) return;
    ctx.fought = true;
    const on = L.setting("facesOn") !== false && L.setting("combatCounts") !== false;
    const combat = new Combat.implementation({
      _id: foundry.utils.randomID(), scene: ctx.scene.id, active: false, flags: { [L.ID]: { rehearsal: ctx.run } },
      combatants: [
        { _id: foundry.utils.randomID(), tokenId: ctx.token(ctx.stranger).id, sceneId: ctx.scene.id, actorId: ctx.stranger.id, initiative: 10 },
        { _id: foundry.utils.randomID(), tokenId: ctx.token(ctx.character).id, sceneId: ctx.scene.id, actorId: ctx.character.id, initiative: 12 }
      ]
    });
    // The moment of the fight, so only the mark of play it adds is taken out again.
    ctx.fightAt = new Date().toISOString();
    if (on) await L.meetFromCombat(combat, { starting: true });
    ctx.out.fight = J("fight", { on, met: L.getRecord().subjects[`Actor.${ctx.stranger.id}`]?.met?.count ?? 0 });
  };

  /**
   * Everything this run made, gone, each step on its own so one failure stops none of the rest: its cards,
   * its pages in The Lore and the Dramatis Personae (the cast index re-sorted, The Lore's index rewritten),
   * the record's traces (faces, ties, factions, its fight's mark of play), journals and a folder it made,
   * the scene, the actors, the player.
   */
  const clearUp = async (ctx) => {
    const keys = new Set(ctx.actors.map((id) => `Actor.${id}`));
    for (const id of ctx.messages) { try { await game.messages.get(id)?.delete(); } catch (err) { warn("a card", err); } }
    // Pages written for a throwaway face in the GM's lore journal (0.61.0, the run Your own campaign).
    for (const j of game.journal.filter((x) => x.getFlag?.(L.ID, "ownLore"))) { const ids = ownPages(j, keys); if (ids.length) { try { await j.deleteEmbeddedDocuments("JournalEntryPage", ids); } catch (err) { warn("a page of Your lore", err); } } }
    for (const journal of [L.loreJournal?.(), L.dramatisJournal?.()]) {
      const ids = (journal?.pages?.contents ?? []).filter((p) => keys.has(p.getFlag?.(L.ID, L.FLAGS.subjectKey))).map((p) => p.id);
      if (ids.length) { try { await journal.deleteEmbeddedDocuments("JournalEntryPage", ids); } catch (err) { warn("a page", err); } }
    }
    try { await L.serial(async () => {
      const now = L.getRecord();
      await L.saveRecord(L.rehearsalStripRecord(now, { keys: [...keys], factions: ctx.factions, factionsWere: ctx.factionsWere, feudsWere: ctx.feudsWere, tiesWere: ctx.tiesWere, tiesDismissedWere: ctx.tiesDismissedWere, playStamps: L.rehearsalMarks(now.playStamps, ctx.playStamps, ctx.fightAt) }));
    }); } catch (err) { warn("the record", err); }
    try { if (L.dramatisJournal?.()) await L.sortDramatis(L.getRecord()); } catch (err) { warn("the Dramatis Personae", err); }
    try { const lore = L.loreJournal?.(); if (lore) await L.syncOverview(lore, L.publicRecord(L.getRecord())); } catch (err) { warn("The Lore", err); }
    // Journals and a folder the run made (a world that had no Lore before), never one that was there.
    if (ctx.made) {
      const gone = [];
      // A Your lore made during the run is taken only when nothing but the run's pages was ever in it (review).
      for (const j of game.journal.filter((x) => !ctx.made.journals.has(x.id) && ["lore", "dramatis", "rulings", "ownLore"].some((k) => x.getFlag?.(L.ID, k)) && (!x.getFlag?.(L.ID, "ownLore") || !(x.pages?.contents ?? []).length))) { try { await j.delete(); gone.push(j.id); } catch (err) { warn("a journal", err); } }
      await dropSources(gone);
      for (const f of game.folders.filter((x) => x.type === "JournalEntry" && !ctx.made.folders.has(x.id) && L.isOwnFolderName(x.name) && !(x.contents ?? []).length)) { try { await f.delete(); } catch (err) { warn("a folder", err); } }
    }
    try { await ctx.scene?.delete(); } catch (err) { warn("the scene", err); }
    for (const id of ctx.actors) { try { await game.actors.get(id)?.delete(); } catch (err) { warn("an actor", err); } }
    try { await ctx.player?.delete(); } catch (err) { warn("the player", err); }
    await wait(200);
    const record = L.getRecord();
    const pagesLeft = [L.loreJournal?.(), L.dramatisJournal?.()].reduce((n, j) => n + (j?.pages?.contents ?? []).filter((p) => keys.has(p.getFlag?.(L.ID, L.FLAGS.subjectKey)) || ctx.factions.includes(p.getFlag?.(L.ID, L.FLAGS.faction))).length, 0)
      + game.journal.filter((x) => x.getFlag?.(L.ID, "ownLore")).reduce((n, j) => n + ownPages(j, keys).length, 0);
    const left = game.actors.filter((a) => L.isRehearsalThing(a, ctx.run)).length + game.scenes.filter((s) => L.isRehearsalThing(s, ctx.run)).length
      + game.users.filter((u) => L.isRehearsalThing(u, ctx.run)).length + [...ctx.messages].filter((id) => game.messages.has(id)).length
      + [...keys].filter((k) => record.subjects?.[k]).length + pagesLeft
      + (record.factions ?? []).filter((f) => ctx.factions.includes(f.id)).length
      + (record.feuds ?? []).filter((f) => ctx.factions.includes(f.a) || ctx.factions.includes(f.b)).length
      + L.rehearsalMarks(record.playStamps, ctx.playStamps, ctx.fightAt).length;
    return J("cleanup", { left });
  };

  /**
   * One press: the runs asked for (all of them, or one), on one stage, cleared up at the end. `report`
   * hears every verdict as it lands. Installed correctly needs no stage. What an earlier run left is
   * swept first, and the voice warning keeps quiet for the length of the press.
   */
  L.runRehearsal = async (which = null, report = () => {}) => {
    const runs = which ? L.REHEARSAL_RUNS.filter((r) => r.id === which) : L.REHEARSAL_RUNS;
    const results = {};
    if (!game.user?.isGM) return results;
    const ctx = { run: `rehearsal-${foundry.utils.randomID(8)}`, actors: [], factions: [], messages: new Set(), out: {}, playStamps: [...(L.getRecord().playStamps ?? [])], factionsWere: L.getRecord().factions, tiesWere: L.getRecord().ties, tiesDismissedWere: L.getRecord().tiesDismissed, feudsWere: L.getRecord().feuds,
      token: (actor) => ctx.scene?.tokens?.find?.((x) => x.actorId === actor?.id) ?? null };
    const note = (runId, step, verdict) => { (results[runId] ??= {})[step] = verdict; report(results); };
    // Only this Gamemaster's own cards about the run's things (review: a player's message is never swept).
    const watcher = Hooks.on("createChatMessage", (m) => {
      if (m.author?.id === game.user.id && ((ctx.player && (m.whisper ?? []).includes(ctx.player.id)) || L.isRehearsalThing(m, ctx.run) || (ctx.scene && m.speaker?.scene === ctx.scene.id) || ctx.actors.includes(m.speaker?.actor))) ctx.messages.add(m.id);
    });
    L.rehearsing = true;
    L.rehearsalRun = ctx.run;
    let staged = false;
    try {
      if (runs.some((r) => r.id !== "install" && !r.noStage)) { try { await sweep(); } catch (err) { warn("sweeping an earlier run", err); } }
      for (const r of runs) {
        if (r.id !== "install" && !r.noStage && !staged) {
          let made = false;
          try { made = await stage(ctx); }
          catch (err) { warn("stage", err); note(r.id, "stage", J("stage", { ok: false, why: String(err?.message ?? err) })); break; }
          if (!made) { note(r.id, "stage", J("stage", { clash: ctx.clash ?? [] })); break; }
          staged = true;
          note(r.id, "stage", J("stage", { ok: true }));
        }
        try { await RUNS[r.id](ctx); } catch (err) { warn(r.id, err); for (const s of r.steps) if (!ctx.out[s] && s !== "stage") ctx.out[s] = L.rehearsalFault(err); }
        for (const s of r.steps) if (s !== "stage") note(r.id, s, ctx.out[s] ?? L.rehearsalWaiting());
        if (r.id === "ask" && ctx.out.fight && !results.ask?.fight) note("ask", "fight", ctx.out.fight);
      }
    } finally {
      Hooks.off("createChatMessage", watcher);
      if (staged || ctx.player || ctx.actors.length) {
        try { note("cleanup", "cleanup", await clearUp(ctx)); } catch (err) { warn("clearing up", err); note("cleanup", "cleanup", L.rehearsalFault(err)); }
      }
      L.rehearsing = false;
      L.rehearsalRun = null;
    }
    // A run whose every step came back ok ticks the changes it checks in What's new (0.58.0).
    try { await L.tickRehearsedNow?.(results); } catch (err) { warn("what's new", err); }
    return results;
  };

  const { ApplicationV2 } = foundry.applications.api;
  /** The rehearsal's window: a button per run and Run them all, every step's verdict beneath as it lands. */
  class LorekeeperRehearsal extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      id: "the-lorekeeper-rehearsal", tag: "div", classes: ["lorekeeper", "lorekeeper-rehearsal"],
      window: { title: "LOREKEEPER.Rehearse.Title", icon: "fa-solid fa-list-check", resizable: true },
      position: { width: 560, height: 680 }
    };
    results = {};
    busy = false;
    async _renderHTML() {
      const pill = (status) => `<span class="lk-rh-pill ${esc(status)}">${esc(t(`LOREKEEPER.Rehearse.Status.${status}`))}</span>`;
      const stepRow = (step, verdict) => `<li>${pill(verdict.status)}<b>${esc(t(L.rehearsalStepLabel(step)))}</b><small>${esc(t(verdict.key, verdict.data))}</small></li>`;
      const runs = [...L.REHEARSAL_RUNS.map((r) => r.id), "cleanup"].filter((id) => this.results[id]);
      const body = runs.map((id) => {
        const steps = this.results[id];
        const title = id === "cleanup" ? t("LOREKEEPER.Rehearse.Step.cleanup") : t(L.rehearsalRunLabel(id));
        return `<section class="lk-rh-run"><h3>${pill(L.rehearsalSummary(Object.values(steps)))} ${esc(title)}</h3><ul>${Object.entries(steps).map(([s, v]) => stepRow(s, v)).join("")}</ul></section>`;
      }).join("");
      const buttons = `<button type="button" data-lk-rehearse="all" class="lk-rh-all"${this.busy ? " disabled" : ""}><i class="fa-solid fa-forward"></i> ${esc(t("LOREKEEPER.Rehearse.RunAll"))}</button>`
        + L.REHEARSAL_RUNS.map((r) => `<button type="button" data-lk-rehearse="${esc(r.id)}"${this.busy ? " disabled" : ""}>${esc(t(L.rehearsalRunLabel(r.id)))}</button>`).join("");
      return `<div class="lk-rehearsal"><p class="lk-muted">${esc(t("LOREKEEPER.Rehearse.Lead"))}</p><div class="lk-rh-buttons">${buttons}</div>${body}</div>`;
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      content.querySelectorAll("[data-lk-rehearse]").forEach((b) => b.addEventListener("click", () => this.#run(b.dataset.lkRehearse === "all" ? null : b.dataset.lkRehearse)));
    }
    async #run(which) {
      if (this.busy) return;
      // Busy from the first press (final review: a second press while the question was open started a second run).
      this.busy = true;
      // Players connected could see a throwaway faction on their board for a moment (review): asked first.
      const players = game.users.filter((u) => u.active && !u.isGM && !L.isRehearsalThing(u));
      if (players.length && !(await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Rehearse.Title") }, rejectClose: false,
        content: `<p>${esc(t("LOREKEEPER.Rehearse.PlayersOn", { n: players.length, names: players.map((u) => u.name).join(", ") }))}</p>` }))) { this.busy = false; return; }
      this.results = {};
      this.render();
      try { await L.runRehearsal(which, (results) => { this.results = structuredClone(results); this.render(); }); }
      finally { this.busy = false; this.render(); }
    }
  }

  let window_ = null;
  /** The rehearsal's window, the Gamemaster's alone. */
  L.openRehearsal = () => {
    if (!game.user?.isGM) return null;
    window_ ??= new LorekeeperRehearsal();
    window_.render({ force: true });
    return window_;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/rehearse.js");
