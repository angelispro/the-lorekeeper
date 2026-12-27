globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Size up, the world side. A player's client rolls and flags the roll; the
// GM's client, which holds the lore sources, answers it with a glimpse.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const warn = (what, err) => console.warn(`${L.ID} | ${what}`, err);
  /** The reader's token on the creature's scene (the Size Up moment gives it the reader's part), or null. */
  const readerToken = (tokenDoc, character) => {
    const id = character?.id;
    if (!id) return null;
    const toks = tokenDoc?.parent?.tokens;
    const list = toks?.contents ?? (Array.isArray(toks) ? toks : [...(toks ?? [])]);
    return list.find((t) => t?.actorId === id && t.id !== tokenDoc.id)?.id ?? null;
  };

  // A dnd5e config entry is a string, or an object whose label (or name) is one; anything else falls back to the key.
  const labelOf = (k, v) => { const l = typeof v === "string" ? v : (v?.label ?? v?.name ?? ""); return typeof l === "string" && l ? game.i18n.localize(l) : k; };
  const table = (cfg) => Object.fromEntries(Object.entries(cfg ?? {}).map(([k, v]) => [k, labelOf(k, v)]));
  const labels = () => ({ sizes: table(CONFIG.DND5E?.actorSizes), types: table(CONFIG.DND5E?.creatureTypes) });

  /** The creature under the pointer, else the first one targeted. */
  const pickToken = () => {
    const hovered = globalThis.canvas?.tokens?.hover ?? null;
    if (hovered?.document && L.isNpcActor(hovered.actor)) return hovered.document;
    const targeted = [...(game.user?.targets ?? [])].find((tk) => L.isNpcActor(tk.actor));
    return targeted?.document ?? null;
  };
  /** A GM's own read while GM rolls are off: nothing hears it, so it is never rolled; the GM is told why (0.127.0, review). */
  const gmRollsOff = () => {
    if (!game.user?.isGM || L.setting("gmRolls")) return false;
    ui.notifications?.info?.(t("LOREKEEPER.Glimpse.GMRollsOff"));
    return true;
  };
  /** The user's character, else the first character they own on the scene. */
  const pickCharacter = () => {
    if (game.user?.character) return game.user.character;
    // A player with more than one character reads with the one whose token is selected.
    const sel = (globalThis.canvas?.tokens?.controlled ?? []).find((x) => x.actor?.type === "character" && x.actor.isOwner);
    if (sel) return sel.actor;
    const tk = (globalThis.canvas?.tokens?.placeables ?? []).find((x) => x.actor?.type === "character" && x.actor.isOwner);
    return tk?.actor ?? (game.actors?.contents ?? []).find((a) => a.type === "character" && a.isOwner) ?? null;
  };

  // ---- the monster book ----
  const books = new Map();
  /** How long a book that could not be fetched is left alone before it is asked for again (0.48.0). */
  L.BOOK_RETRY_MS = 30000;
  /**
   * The module's monster book of one voice, fetched once per session. One that could not be fetched (a
   * network blip, a voice file not there yet) is asked for again after a short wait, instead of no book
   * lore until a reload (0.48.0).
   */
  L.loadMonsterBook = async (voice) => {
    if (!voice) return null;
    const kept = books.get(voice);
    if (kept?.failedAt !== undefined && Date.now() - kept.failedAt >= L.BOOK_RETRY_MS) books.delete(voice);
    if (!books.has(voice)) {
      // A voice of the GM's own lives in the world's folder (voices-world.js); the module's two ship in its data.
      const url = voice.startsWith("custom:") ? L.voicePath?.(voice.slice(7)) : `modules/${L.ID}/data/monsters-${voice}.json`;
      const slot = {};
      slot.book = (async () => {
        let book = null;
        try { if (url) { const res = await globalThis.fetch(url, { cache: "no-store" }); book = res?.ok ? await res.json() : null; } }
        catch (err) { warn(`monster book ${voice}`, err); }
        // The module's voices hold the standard creatures; the examples module adds the books' own (0.90.0).
        // 1.73.2: where both tell a creature, the campaign's telling stands (a campaign may have gods of its own, not Odin or Thor).
        if (book && !voice.startsWith("custom:") && L.examplesOn()) {
          try { const res = await globalThis.fetch(`${L.EXAMPLES_DATA}/monsters-${voice}.json`, { cache: "no-store" }); if (res?.ok) { const own = await res.json(); book = { ...own, ...book, ...own }; } }
          catch (err) { warn(`examples monster book ${voice}`, err); }
        }
        if (!book) slot.failedAt = Date.now();
        slot.read = book;
        return book;
      })();
      books.set(voice, slot);
    }
    return books.get(voice).book;
  };
  L.resetMonsterBooks = () => books.clear();
  /** A book already fetched, without waiting for it; null when it is not here. */
  L.monsterBookNow = (voice) => books.get(voice)?.read ?? null;
  /** The voice this world speaks in (0.59.0): the setting, the campaign pack's, the sage for My own campaign. One place says it (review). */
  L.voiceNow = () => L.monsterBookFor({ voice: L.setting("monsterVoice"), roots: L.sourceRoots?.() ?? [], pack: L.packById(L.campaignNow?.()), none: L.setting("campaign") === "none" });
  /**
   * The teller's own monster book (0.187.0: "Yes, Vecna tells it"): where the campaign's villain tells what the
   * party learns (Vecna, in Eve of Ruin) and the GM has not picked a book by hand, his book speaks before the campaign's.
   */
  // 1.5.0: only a campaign's teller has a book of their own; the narrator speaks over the world's book, whatever it is.
  L.tellerBookNow = () => { const who = L.campaignTellerNow?.() ?? null, set = L.setting("monsterVoice"); return who && (!set || set === "auto") ? who : null; };
  /** A creature in the world's voice, else (a voice of the GM's own with nothing on it) in the sage's, as Size up hears it. */
  L.creatureEntryNow = async (name) => {
    const teller = L.tellerBookNow();
    if (teller) { const his = L.monsterEntry(await L.loadMonsterBook(teller), name); if (his) return his; }
    const voice = L.voiceNow();
    const entry = L.monsterEntry(await L.loadMonsterBook(voice), name);
    if (entry || !String(voice ?? "").startsWith("custom:")) return entry;
    return L.monsterEntry(await L.loadMonsterBook(L.DEFAULT_VOICE), name);
  };
  /** A creature's bands from the book of the world's voice, when the GM has no page for it; `mine` names a voice of the GM's own that had nothing. */
  const bookLore = async (subject) => {
    // The teller's book first (0.187.0): a creature it has no entry for is told from the campaign's, as before.
    const teller = L.tellerBookNow();
    if (teller) {
      const his = await L.loadMonsterBook(teller);
      for (const name of [...(subject.names ?? []), subject.name]) { const lore = L.monsterLore(his, name); if (lore) return { lore, teller }; }
    }
    const voice = L.voiceNow();
    const book = await L.loadMonsterBook(voice);
    for (const name of [...(subject.names ?? []), subject.name]) { const lore = L.monsterLore(book, name); if (lore) return { lore }; }
    // A named person of the campaign's book (0.118.0): the lore written with their profile, in the companion module.
    if (subject.kind !== "Places" && subject.kind !== "Lore") {
      try { await L.readyProfileBook?.(); } catch { /* no book this world */ }
      const lore = L.profileBookLore?.(L.currentProfileBook?.() ?? null, [...(subject.names ?? []), subject.name], { teller: L.tellerNow?.() ?? null });
      if (lore) return { lore };
    }
    const mine = voice && voice.startsWith("custom:") ? voice.slice(7) : null;
    // A voice of the GM's own with nothing on it: the sage, its example, speaks for it (0.59.0), and the GM is still told.
    if (mine) {
      const sage = await L.loadMonsterBook(L.DEFAULT_VOICE);
      for (const name of [...(subject.names ?? []), subject.name]) { const lore = L.monsterLore(sage, name); if (lore) return { lore, mine, fallback: true }; }
    }
    return { lore: null, mine };
  };
  // 0.127.0 (review): the GM's roll card fills what its page leaves empty from the same book a read gets.
  L.bookLore = bookLore;
  /** The name of the voice a book's lines are in, as Show how it reads and the card say it (0.127.0, lifted from readsNow). */
  L.bookVoiceName = (book) => {
    if (book?.fallback || !book?.lore) return t("LOREKEEPER.Voice.sage");
    const v = L.voiceNow() ?? "";
    return v.startsWith("custom:") ? (L.installedVoices?.().find((x) => x.id === v.slice(7))?.name ?? v.slice(7)) : t(`LOREKEEPER.Voice.${v}`);
  };
  /** 0.127.0 (review): a face a read found nothing on, in a book world whose the companion module is installed but off or too old: the GMs told why, once a face a session. */
  const examplesTold = new Set();
  const warnExamplesGap = (subject) => {
    const name = String(subject?.name ?? "").trim();
    const told = subject?.key ?? L.normName(name);
    if (L.rehearsing || !name || !game.user?.isGM || examplesTold.has(told) || !L.examplesInstalled?.() || !L.examplesMissingFor?.()) return false;
    examplesTold.add(told);
    const gmIds = (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
    const content = `<div class="lk-whisper"><p>${L.escape(t("LOREKEEPER.Check.ExamplesGap", { name, title: L.packTitle?.(L.campaignNow(), t) ?? "", needed: L.EXAMPLES_LORE }))}</p></div>`;
    ChatMessage.create({ content, speaker: L.speaker?.() ?? {}, whisper: gmIds, flags: { [L.ID]: { examplesGap: true } } }).catch((err) => warn("example campaigns warning", err));
    return true;
  };

  /** Whether a creature is under the pointer or targeted, so a key press with none passes on to Foundry. */
  L.sizeUpTarget = () => !!pickToken();

  /** This place, or a relic by name: the character rolls History or Arcana, flagged, and the GM's client answers from the sources. */
  L.readPlaceOrItem = async (target) => {
    // 0.127.0 (review): only the GM's client answers, so with no GM there nothing is rolled and the player is told why.
    if (L.noGMHere("LOREKEEPER.NoGM.Roll")) return null;
    // The GM's own read with GM rolls off is never answered, so it is never rolled (0.127.0, review): no stray card under a player's name.
    if (gmRollsOff()) return null;
    const character = pickCharacter();
    if (!character) return ui.notifications?.warn?.(t("LOREKEEPER.Glimpse.NoCharacter"));
    if (target?.kind === "place") {
      const scene = globalThis.canvas?.scene ?? game.scenes?.current;
      if (!scene) return ui.notifications?.warn?.(t("LOREKEEPER.Glimpse.NoTarget"));
      const flag = { sizeUp: { subjectKey: `Scene.${scene.id}`, sceneId: scene.id, characterId: character.id, look: scene.name ?? "", place: true } };
      return character.rollSkill({ skill: "his", target: L.dcsSetting().common }, { configure: false }, { data: { flags: { [L.ID]: flag } } });
    }
    const item = (character.items?.contents ?? []).find((i) => L.normName(i.name) === L.normName(target?.name)) ?? (character.items?.contents ?? []).find((i) => L.normName(i.name).includes(L.normName(target?.name)));
    if (!item) return ui.notifications?.warn?.(t("LOREKEEPER.Glimpse.NoItem", { name: target?.name ?? "" }));
    const flag = { sizeUp: { subjectKey: `Item.${item.id}`, itemUuid: item.uuid, characterId: character.id, look: item.name, item: true } };
    return character.rollSkill({ skill: L.relicSkill(), target: L.dcsSetting().common }, { configure: false }, { data: { flags: { [L.ID]: flag } } });
  };

  /** The GM's side of a place or relic read: the subject from the flag, the lore from the sources, the bands by the DCs. */
  L.answerPlaceOrItem = async (message, row, flag) => {
    const character = game.actors?.get?.(flag.characterId) ?? null;
    const roller = game.users?.get?.(row.userId) ?? { id: row.userId };
    if (!character || character.type !== "character" || !(character.testUserPermission?.(roller, "OWNER") ?? character.ownership?.[row.userId] >= 3)) return false;
    let subject = null;
    if (flag.place) { const scene = game.scenes?.get?.(flag.sceneId); subject = scene ? L.subjectFromScene(scene) : null; }
    else if (flag.item) { let item = null; try { item = await fromUuid(flag.itemUuid); } catch { item = null; } if (item && item.parent?.id === character.id) subject = L.subjectFromItem(item); }
    if (!subject || subject.key !== flag.subjectKey) return false;
    const { harvested, parsed, sourceUuid } = await L.loreFor(subject);
    const dcs = parsed?.dcs ?? L.dcsSetting();
    const natural = flag.place ? "his" : L.relicSkill();
    const heldPlace = L.heldBands(L.getRecord(), subject.key, { viewerId: row.userId ?? null });
    const glimpse = L.glimpseFor({ total: row.total, skill: row.skill, natural, dcs, held: heldPlace, harvested, danger: null });
    const tiers = L.tierPips({ earned: glimpse.band, held: heldPlace });
    const intro = flag.place ? t("LOREKEEPER.Read.Place", { name: subject.name }) : t("LOREKEEPER.Read.Item", { name: L.dropArticle(subject.name) });
    if (Object.keys(glimpse.texts).length) await L.sendReveal({ row, subject, texts: glimpse.texts, skill: row.skill, mode: "roller", userIds: [row.userId], sourceUuid, intro, tiers });
    else await L.sendLook({ subject, intro: `${intro} ${t(glimpse.band ? "LOREKEEPER.Read.Nothing" : "LOREKEEPER.Read.Failed")}`.trim(), skill: row.skill, userIds: [row.userId], bare: true });
    return true;
  };

  /** The player's side: roll the subject's natural skill, flagged as a size-up, and let the GM's client answer. */
  L.sizeUp = async (target = null, { character: given = null, trial = false, fromFeat = false, action = false, mode = null } = {}) => {
    if (target && target.kind !== "token") return L.readPlaceOrItem(target);
    // 1.27.0: an NPC's own Size Up (from the feat on its sheet) is the GM's, rolled and told here.
    if (given && given.type !== "character") return L.npcSizeUp(given, { action, mode });
    // 0.127.0 (review): only the GM's client answers, so with no GM there nothing is rolled and the player is told why.
    if (L.noGMHere("LOREKEEPER.NoGM.Roll")) return null;
    // The GM's own Size Up (the HUD's magnifier, X, /sizeup, the item) with GM rolls off is never answered, so it is never rolled
    // (0.127.0, review); Try Size Up's try is the GM's way to see one, and it passes trial.
    if (!trial && gmRollsOff()) return null;
    const tokenDoc = pickToken();
    if (!tokenDoc) return ui.notifications?.warn?.(t("LOREKEEPER.Glimpse.NoTarget"));
    // 0.188.0: a token the GM hid is no one a player can see, so a player's read of one is never rolled (the GM's client refuses it
    // too); told as no target, which gives nothing away.
    if (tokenDoc.hidden && !game.user?.isGM) return ui.notifications?.warn?.(t("LOREKEEPER.Glimpse.NoTarget"));
    const character = given ?? pickCharacter();
    if (!character) return ui.notifications?.warn?.(t("LOREKEEPER.Glimpse.NoCharacter"));
    // 1.43.0 (the owner): in a fight a player sizes up on their character's turn only. The GM is never held to it.
    if (L.sizeUpOffTurn(character)) return ui.notifications?.info?.(t("LOREKEEPER.Fight.NotYourTurn", { character: character.name }));
    // Who is a person (0.184.0): a face filed under People whatever its stat block, and a named creature that talks.
    const subject = L.personSubject(L.subjectFromToken(tokenDoc), { actor: tokenDoc.actor, entry: L.getRecord().subjects?.[L.subjectFromToken(tokenDoc)?.key] ?? null, talkers: L.setting("talkersRead") !== false });
    const inFight = !!fightOf(tokenDoc);
    // Twice a fight (0.111.0): a character who has read twice in this fight cannot size up again until it ends.
    const capFight = fightOf(tokenDoc), cap = L.fightCap();
    if (capFight && cap > 0 && L.fightReadsOf(L.getRecord(), capFight.id, `Actor.${character.id}`) >= cap) return ui.notifications?.info?.(t("LOREKEEPER.Fight.Twice", { character: character.name, n: cap }));
    // The party limit (0.167.0): told here too, so a refused read is never rolled. The GM's client checks again.
    if (capFight && L.fightPeopleFull(L.getRecord(), capFight.id, `Actor.${character.id}`, L.fightPeopleCap())) return ui.notifications?.info?.(L.fightPeopleText(capFight.id, character.name));
    // A bonus action in a fight (0.173.0): one a round. midi-qol's sheet use asks first itself; every other way asks here.
    // The action use (1.27.0) costs the action, never the bonus action.
    const bonus = capFight && !trial && !action ? L.bonusNow(character, capFight) : null;
    if (bonus?.spent && !(fromFeat && bonus.midiMode === "check")) {
      const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.SizeBonus.UsedTitle") }, rejectClose: false,
        content: `<p>${L.escape(t("LOREKEEPER.SizeBonus.UsedAsk", { character: character.name }))}</p>` });
      if (!yes) return null;
    }
    // A body is read as a creature, never in conversation: a dead werewolf is no one to talk to.
    const persona = L.personaOf?.(tokenDoc);
    // A person with no profile is read with Insight too when aspects are on (0.115.0, 32B): Lorekeeper gives them a little life.
    const aspectsOn = L.setting("aspectsOn") !== false && (subject.kind ?? "People") === "People";
    // The action use (1.27.0, pick A): the reader picks Social or Combat, in a fight or out; a body is only ever read as a foe.
    // 1.85.0 (the owner): a quick read of a person asks the same; a creature has no manners to read, so it is only ever read as a foe.
    // The owner: never once a fight has started, whoever is in it; then the quick use picks by itself, as it always has.
    // 1.86.0: a creature only wearing a rolled name (a draugr called by a name) is read as the creature it is, unasked.
    const beastly = !action && L.namedBeast(persona, tokenDoc.actor);
    const asks = action || (!trial && !beastly && !inFight && !fightHere() && (subject.kind ?? "People") === "People" && !L.isBody(tokenDoc.actor) && L.setting("sizeUpAsk") !== false);
    const modeNow = asks ? (L.isBody(tokenDoc.actor) ? "combat" : mode ?? await L.chooseSizeUpMode({ character, tokenDoc, inFight, action })) : beastly ? "combat" : null;
    if (asks && !modeNow) return null;
    const skill = modeNow ? L.sizeUpModeSkill(modeNow, subject) : L.sizeUpSkillFor({ subject, inFight: inFight || L.isBody(tokenDoc.actor), hasProfile: aspectsOn || L.sizeUpHasProfile({ record: L.getRecord(), subject, persona: persona && !persona.face ? persona : null }) });
    if (!skill) return ui.notifications?.info?.(t("LOREKEEPER.Glimpse.NoSkill"));
    const look = L.creatureLook(tokenDoc.actor, { labels: labels(), t });
    const flag = { sizeUp: { subjectKey: subject.key, tokenId: tokenDoc.id, sceneId: tokenDoc.parent?.id ?? globalThis.canvas?.scene?.id ?? null, characterId: character.id, look, social: skill === "ins", ...(trial ? { trial: true } : {}), ...(action ? { action: true } : {}), ...(modeNow ? { mode: modeNow } : {}) } };
    // The Common DC rides as the roll's target, so a miss is a failed check the Second Throw may offer to throw again.
    // The roll's target moves with health too (0.171.0), so a miss the Second Throw offers again is a miss of the shifted number.
    // Tactical Mind (0.177.0): Chris's Premades spends a Second Wind use only when the 1d10 turns a miss into a success.
    const windBefore = capFight && !trial ? L.secondWindSpent(character) : null;
    const rolled = await character.rollSkill({ skill, target: await L.sizeUpRollTarget({ social: modeNow === "social" && !inFight, subject, tokenDoc, character, shift: L.actionShift({ action, inFight }) }) }, { configure: false }, { data: { flags: { [L.ID]: flag } } });
    if (rolled && windBefore !== null && (L.secondWindSpent(character) ?? windBefore) > windBefore) await L.markTacticalMind(character, flag.sizeUp).catch((err) => warn("tactical mind", err));
    // The bonus action spent where midi-qol keeps it (its sheet use spends its own when it checks); Lorekeeper's mark is the GM's, on the answer.
    if (rolled && bonus?.midiMode && !(fromFeat && bonus.midiMode === "check") && !bonus.spent) {
      try { await globalThis.MidiQOL.setBonusActionUsed(character); } catch (err) { warn("bonus action", err); }
    }
    return rolled;
  };
  /** The roller's side: the Size Up card just made is marked as saved by Tactical Mind, and the GM frees the read (L.onTacticalMind). */
  L.markTacticalMind = async (character, sizeUp) => {
    const msg = [...(game.messages?.contents ?? [])].reverse().find((m) => { const f = m.flags?.[L.ID]?.sizeUp; return f && f.characterId === character.id && f.tokenId === sizeUp.tokenId && m.isAuthor; });
    if (!msg) return false;
    await msg.setFlag(L.ID, "tacticalMind", true);
    ui.notifications?.info?.(t("LOREKEEPER.SizeBonus.TacticalFree", { character: character.name }));
    return true;
  };
  /** The GM's side: a Size Up card marked as saved by Tactical Mind frees one read of that fighter's in the fight. */
  L.onTacticalMind = async (message, changed) => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return false;
    if (!changed?.flags?.[L.ID]?.tacticalMind) return false;
    const f = message?.flags?.[L.ID]?.sizeUp;
    const tokenDoc = f ? game.scenes?.get?.(f.sceneId)?.tokens?.get?.(f.tokenId) : null;
    const combat = tokenDoc ? fightOf(tokenDoc) : null;
    if (!combat) return false;
    let freed = false;
    await L.serial(async () => { const next = L.freeFightRead(L.getRecord(), combat.id, `Actor.${f.characterId}`, message.id); if (next) { freed = true; await L.saveRecord(next); } });
    return freed;
  };
  /** Whether Size Up costs a bonus action now, and whether this character's is already gone (0.173.0). Null out of a fight or with the setting off. */
  L.bonusNow = (character, combat) => {
    if (!combat || !character || L.setting("sizeUpBonus") === false) return null;
    const midi = game.modules?.get?.("midi-qol")?.active ? globalThis.MidiQOL : null;
    const midiMode = L.midiBonusMode(midi, character.type);
    let midiUsed = false;
    try { midiUsed = midiMode ? !!midi.hasUsedBonusAction(character) : false; } catch { midiUsed = false; }
    return { midiMode, spent: L.bonusSpent({ record: L.getRecord(), combatId: combat.id, characterKey: `Actor.${character.id}`, round: combat.round, midiMode, midiUsed }) };
  };
  /**
   * The Common DC a Size Up's roll is held to (0.175.0, audit): the number the GM's client grades it by, so "Success" on the roll is a
   * read that earns the Common band. A ruling's own DCs, else the world's moved by the face's fame; health moves either; home ground
   * adds to the roll, so it lowers the target.
   */
  L.sizeUpRollTarget = async ({ subject, tokenDoc, character, record = L.getRecord(), shift: more = 0, social = false }) => {
    let ruled = null;
    try { const ruling = L.findRuling?.(subject?.key); if (ruling) ruled = L.parseRuling(await L.pageHtml(ruling.uuid))?.dcs ?? null; } catch (err) { warn("ruling", err); }
    // `more` is the action's 2 lower in a fight (1.27.0), as the GM's client grades it.
    const shift = (!social && L.setting("healthSizeUp") !== false ? L.healthShiftOf(tokenDoc?.actor).shift : 0) + (Number(more) || 0);
    const dcs = L.dcsWithFame(ruled ?? L.faceDcs(record, subject?.key, L.dcsSetting()), shift);
    // 1.73.1: on a body the first band is given, so the roll is for the second.
    if (L.isBody(tokenDoc?.actor)) return Math.max(1, L.autopsyDcs(dcs).learned - ((character ? L.homeGround(record, subject?.key, character.id) : null)?.bonus ?? 0));
    const home = character ? L.homeGround(record, subject?.key, character.id) : null;
    return Math.max(1, (Number(dcs?.common) || L.DEFAULT_DCS.common) - (home?.bonus ?? 0));
  };

  /**
   * Read the room (0.158.0): the reader's own screen says who is in sight, so a face in the fog is never told, and the
   * GM's client tells the paragraph. Twice in an hour is told no here, on the reader's screen, so a reload forgets it: a nudge, not a rule.
   */
  const roomReads = new Map();
  const ROOM_HOUR = 3600000;
  const inRoom = (tk) => {
    const doc = tk?.document;
    if (!doc || !tk.visible || doc.hidden || !L.isNpcActor(tk.actor) || L.isBody(tk.actor)) return false;
    return L.isRoomFolk({ kind: L.subjectFromToken(doc)?.kind ?? null, type: tk.actor.system?.details?.type?.value, mood: moodOf(doc), intent: intentOf(doc) });
  };
  L.readTheRoom = async ({ character: given = null } = {}) => {
    if (L.noGMHere("LOREKEEPER.NoGM.Roll") || gmRollsOff()) return null;
    const scene = globalThis.canvas?.scene ?? null;
    const character = given ?? pickCharacter();
    if (!character) return ui.notifications?.warn?.(t("LOREKEEPER.Room.NoCharacter"));
    if (game.combat?.started && game.combat.scene?.id === scene?.id) return ui.notifications?.info?.(t("LOREKEEPER.Room.NoFight"));
    const mine = character.getActiveTokens?.()?.[0] ?? null;
    const far = (tk) => (mine ? Math.hypot(tk.center.x - mine.center.x, tk.center.y - mine.center.y) : 0);
    // Two or more people targeted are the ones read (0.180.0); else everyone in sight, nearest first.
    const aimed = [...(game.user?.targets ?? [])].filter(inRoom);
    const seen = (aimed.length >= 2 ? aimed : (globalThis.canvas?.tokens?.placeables ?? []).filter(inRoom)).sort((a, b) => far(a) - far(b)).slice(0, L.ROOM_CAP);
    if (seen.length < 2) return ui.notifications?.info?.(t("LOREKEEPER.Room.TooFew"));
    const key = `${scene.id}.${character.id}`;
    if (Date.now() - (roomReads.get(key) ?? 0) < ROOM_HOUR) return ui.notifications?.info?.(t("LOREKEEPER.Room.Again", { character: character.name }));
    const flag = { roomRead: { sceneId: scene.id, characterId: character.id, tokenIds: seen.map((tk) => tk.document.id) } };
    const rolled = await character.rollSkill({ skill: "ins" }, { configure: false }, { data: { flags: { [L.ID]: flag } } });
    if (rolled) roomReads.set(key, Date.now());
    return rolled;
  };
  const roomPerson = (doc, band) => {
    const subject = L.subjectFromToken(doc), entry = L.getRecord().subjects?.[subject.key] ?? null;
    const persona = L.personaOf?.(doc), personaRead = !!persona && !persona.face;
    const aspects = L.setting("aspectsOn") !== false ? L.aspectsFor({ tokenDoc: doc, key: subject.key }) : null;
    const name = personaRead || aspects?.home === "token" ? doc.name : (entry?.name || subject.name);
    // The Few hear what it means; everyone else what it looks like, however deep the wound.
    const wounds = L.woundLines(doc.actor, band === "secret" ? "secret" : "common", { name: "{name}", seed: doc.id, t });
    // Who they keep looking at, and what they remember of the party (0.163.0).
    const sections = personaRead ? (persona.sections ?? {}) : (L.pageSections?.(subject.key) ?? {});
    const tie = L.momentNow(doc, { sections, aspects: aspects?.aspects ?? null }).other;
    return { name, generic: L.roomPlainName(name), mood: moodOf(doc), intent: intentOf(doc), wounds, habits: [aspects?.aspects?.habit, aspects?.aspects?.look].filter(Boolean), tie, memory: L.memoryNow(doc),
      traits: L.sheetPerson(doc.actor) ? L.statTraits(doc.actor, { name: doc.name }) : [], cr: doc.actor?.system?.details?.cr ?? 0 };
  };
  L.answerRoom = async (message, row, flag) => {
    // 0.175.0 (audit): one GM tells it, the lead one, as a Size Up is told; a second GM's screen tells nothing.
    if (!L.isLeadGM()) return false;
    const scene = game.scenes?.get?.(flag.sceneId) ?? null;
    const docs = flag.tokenIds.map((id) => scene?.tokens?.get?.(id)).filter((d) => d?.actor && !d.hidden && !L.isBody(d.actor));
    const band = L.earnedBand({ total: row.total, skill: row.skill, natural: "ins", dcs: L.dcsSetting() }).band;
    const people = band ? docs.map((d) => roomPerson(d, band)) : [];
    // A body counts when it lies within reach of someone being read, not anywhere on the map.
    const size = Number(scene?.grid?.size ?? 100) || 100, per = Number(scene?.grid?.distance ?? 5) || 5;
    const mid = (d) => ({ x: Number(d.x) + (Number(d.width ?? 1) * size) / 2, y: Number(d.y) + (Number(d.height ?? 1) * size) / 2 });
    const body = (scene?.tokens?.contents ?? []).some((d) => !d.hidden && d.actor && L.isBody(d.actor) && docs.some((o) => (Math.hypot(mid(d).x - mid(o).x, mid(d).y - mid(o).y) / size) * per <= L.MOMENT_FEET));
    const air = L.roomAir({ body, weather: scene?.weather ?? null, night: Number(scene?.environment?.darknessLevel ?? scene?.darkness ?? 0) >= 0.5 });
    const lines = L.roomTelling({ people, band, seed: message.id, air, t });
    const gmIds = (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
    const character = game.actors?.get?.(flag.characterId)?.name ?? row.actorName;
    await ChatMessage.create({ content: L.roomCardHtml({ character, lines, t }), speaker: L.speaker(), whisper: [...new Set([row.userId, ...gmIds])], flags: { [L.ID]: { glimpse: true } } });
  };

  /** The lore the GM holds on a subject: a ruling as written, else the first matching page harvested, else the monster book. */
  /** A page's lore: nothing from a harvest table, no book citations. */
  L.pageLore = (page, html, subject = null) => {
    const empty = { common: [], learned: [], secret: [] };
    if (L.isHarvestPage({ journalName: page?.journalName, html })) return empty;
    const raw = L.isBestiaryJournal(page?.journalName) ? L.harvestBestiary(html) : L.harvest(html, { extraSecret: L.extraSecret() });
    // 1.73.2 (found live): a magic item's page, matched by one word of a name, is nobody's lore.
    if (/^(?:Actor|Token)\b/.test(String(subject?.key ?? "")) && L.BANDS.some((b) => (raw?.[b] ?? []).some(L.isItemLine))) return empty;
    return Object.fromEntries(L.BANDS.map((b) => [b, L.dropCitations(raw?.[b] ?? [])]));
  };
  /**
   * The lore the GM holds on a subject: a ruling as written, else the first page that is real lore, the monster book filling every band left empty.
   * `warn`: a creature's read (not the Scene tab, the self-check or a dream), so a voice of the GM's own with nothing on it tells the GM.
   */
  L.loreFor = async (subject, { warn: warnGap = false } = {}) => {
    let { harvested, parsed, sourceUuid, ruling, failed } = await L.ownLoreFor(subject);
    // A ruling is the GM's word and stands alone; anything else gets the teller's lines wherever it is silent.
    if (!ruling) {
      // Whether the GM's own pages left a band empty, before any book fills it (review: a full page warned all the same).
      const gapBefore = L.BANDS.some((b) => !harvested[b]?.length);
      const book = await bookLore(subject);
      harvested = L.fillFromBook(harvested, book.lore);
      // A voice of the GM's own speaks only its own words: a creature it has nothing on, with a band still empty, tells the GM, so it can be given.
      if (warnGap && book.mine && gapBefore && subject.kind !== "Places" && subject.kind !== "Lore") L.warnVoiceMissing?.(book.mine, subject);
      // 0.127.0 (review): nothing at all on a person or creature while the companion module is off or too old: the GMs are told why.
      if (warnGap && subject.kind !== "Places" && subject.kind !== "Lore" && !L.BANDS.some((b) => harvested[b]?.length)) warnExamplesGap(subject);
    }
    return { harvested, parsed, sourceUuid, ruling, failed };
  };
  /** The GM's own lore on a subject, before any monster book fills it (0.86.0, split from loreFor for Pages with nothing for a band). */
  L.ownLoreFor = async (subject) => {
    const ruling = L.findRuling(subject.key);
    // `failed`: the pages could not be read, so finding nothing says nothing (0.127.0, review).
    let harvested = { common: [], learned: [], secret: [] }; let parsed = null; let sourceUuid = null; let failed = false;
    try {
      if (ruling) { parsed = L.parseRuling(await L.pageHtml(ruling.uuid)); harvested = { ...harvested, ...(parsed?.bands ?? {}) }; sourceUuid = ruling.uuid; }
      else {
        // The sources are read again after any page change: a roll in that moment waits for them (0.61.0), as Ask around does.
        if (!L.sourcesReady?.()) await L.loadSourcePages?.();
        for (const page of L.matchPages(subject, L.sourcePages()).filter((p) => !L.isHarvestPage({ journalName: p.journalName }) && !L.isSceneOnlyPage(p, subject))) {
          const html = await L.pageHtml(page.uuid);
          const lore = L.pageLore(page, L.loreHtmlFor(html, subject), subject);
          if (L.BANDS.some((b) => lore[b].length)) { harvested = lore; sourceUuid = page.uuid; break; }
        }
      }
    } catch (err) { failed = true; warn("lore", err); }
    return { harvested, parsed, sourceUuid, ruling, failed };
  };

  /**
   * How a face's lore reads, for the dossier's Show how it reads (0.60.0): the page loreFor would read, worked out as
   * loreFor works it out (a ruling as written, else the first page that is real lore, a voice filling what it leaves).
   */
  /** A face as a subject with every name and the kind the record keeps (review, 0.60.0), for Show how it reads and the writer. */
  L.recordSubject = (key) => {
    const base = L.subjectOfKey?.(key) ?? null;
    const entry = L.getRecord().subjects?.[key];
    if (!base || !entry) return base;
    const real = entry.mask?.realName || entry.name;
    return { ...base, names: [...new Set([...(base.names ?? []), real, entry.name, ...(entry.aliases ?? [])].filter(Boolean))], kind: entry.kind ?? base.kind };
  };
  L.readsNow = async (key) => {
    const subject = L.recordSubject(key);
    // The face's own DCs, fame and all (0.86.0).
    const dcs = L.faceDcs(L.getRecord(), subject?.key, L.dcsSetting());
    if (!subject) return L.readsModel({ source: "none", dcs, t });
    try {
      const ruling = L.findRuling(subject.key);
      if (ruling) {
        const parsed = L.parseRuling(await L.pageHtml(ruling.uuid));
        return L.readsModel({ source: "ruling", bands: parsed?.bands ?? {}, dcs: parsed?.dcs ?? dcs, pageName: ruling.name, uuid: ruling.uuid, t });
      }
      if (!L.sourcesReady?.()) await L.loadSourcePages?.();
      const book = await bookLore(subject);
      for (const page of L.matchPages(subject, L.sourcePages()).filter((p) => !L.isHarvestPage({ journalName: p.journalName }) && !L.isSceneOnlyPage(p, subject))) {
        const html = L.loreHtmlFor(await L.pageHtml(page.uuid), subject);
        const lore = L.pageLore(page, html, subject);
        if (!L.BANDS.some((b) => lore[b].length)) continue;
        // A person with a profile is sized up by Insight against the profile: said, so the GM is not misled (review).
        const where = { book: book.lore, bookName: L.bookVoiceName(book), dcs, pageName: L.displayName(page.name), journalName: page.journalName ?? "", uuid: page.uuid, profile: L.sizeUpHasProfile({ record: L.getRecord(), subject }), own: page.writtenFor === subject.key, t };
        if (L.isBestiaryJournal(page.journalName)) return L.readsModel({ ...where, source: "bestiary", bands: lore });
        return L.readsModel({ ...where, source: "page", marks: L.harvestMarks(html, { extraSecret: L.extraSecret() }) });
      }
      if (book.lore && L.BANDS.some((b) => book.lore[b]?.length)) return L.readsModel({ source: "book", book: book.lore, bookName: L.bookVoiceName(book), dcs, t });
    } catch (err) { warn("reads", err); }
    const none = L.readsModel({ source: "none", dcs, t });
    // 0.127.0 (review): no page, and the book a person or creature would be read from is in the companion module off or too old here: the note says so.
    if (subject.kind !== "Places" && subject.kind !== "Lore" && L.examplesMissingFor?.()) none.note = t("LOREKEEPER.Reads.NoneExamples", { title: L.packTitle?.(L.campaignNow(), t) ?? "", needed: L.EXAMPLES_LORE });
    return none;
  };

  /**
   * Make it mine (0.123.0): a band read only from the book, its lines copied into the face's own page in
   * the writer, with what the page already gives, for the GM to change and keep. Nothing is written until the writer saves.
   */
  L.makeLoreMineNow = async (key, band) => {
    if (!game.user?.isGM || !L.BANDS.includes(band)) return null;
    const subject = L.recordSubject(key);
    if (!subject) return null;
    const own = await L.ownLoreFor(subject);
    if (own.ruling) return null;
    const book = await bookLore(subject);
    const lines = (book.lore?.[band] ?? []).map((text) => ({ band, text: String(text ?? "") })).filter((x) => x.text.trim());
    if (!lines.length) return null;
    return L.openLoreWriter(key, { seed: L.draftProse(own.harvested, lines) });
  };

  /** Clues that add up (0.88.0), unless this world learns band by band. */
  L.clueModeOn = () => L.setting("learnBy") !== "bands";
  /** The line under a clue read: how much of the face the reader's party knows now ("4 of 9 known"). */
  L.clueNoteLines = (clue, entry, viewerId) => {
    if (!clue || !Object.keys(clue.texts ?? {}).length) return [];
    const after = L.reveal({ subjects: { x: structuredClone(entry ?? { bands: {} }) } }, { subject: { key: "x", name: "" }, texts: clue.texts, partial: clue.partial, totals: clue.totals, at: "" }).subjects.x;
    const n = L.clueCount(after, { viewerId });
    return n && n.total ? [`<p class="lk-clue-count">${L.escape(t("LOREKEEPER.Clue.Count", { known: n.known, total: n.total }))}</p>`] : [];
  };

  /** The record with what a read taught of factions kept (0.54.0), for the read's own save. */
  const taught = (key, learning, privateTo) => (learning && typeof L.learnFactions === "function" ? L.learnFactions(L.getRecord(), key, learning, { privateTo, stamp: L.stampDate?.() }) : L.getRecord());

  /**
   * Announced for other modules (the Grand Bazaar tells what a body gives), whose lines join the card after this module's own;
   * 1.16.0 (usability E4, the owner's B): a sibling module's row inside the card ({ module, label, text, open }), in place of its own
   * card. The lines (sibling rows drawn) for the card's notes. 1.19.2: one place, so every kind of read announces itself.
   */
  const sizeUpHeard = ({ actor, tokenDoc, character, row, band = null, persona = false }) => {
    const lines = [], rows = [];
    try { if (typeof Hooks !== "undefined") Hooks.callAll("lorekeeper.sizeUp", { actor, token: tokenDoc, character, userId: row.userId, skill: row.skill, band, lines, rows, ...(persona ? { persona: true } : {}) }); }
    catch (err) { warn("size up: a sibling", err); }
    lines.push(...L.siblingRowsHtml(rows, { t }));
    return lines;
  };
  /**
   * A natural 1 on a PC's Size Up (1.27.0): Misjudged against the creature read, on the character, once a roll; the boxed line for
   * the card's foot (pick 3 A). Nothing for a try, a second throw's first roll already told, or any other die.
   */
  const misjudgedFor = new Set();
  const misjudgeNow = async ({ message, row, character, tokenDoc, foeName, combat = null, flag = {}, creature = false }) => {
    if (row?.natural !== 1 || L.isBody(tokenDoc?.actor) || message?.flags?.[L.ID]?.sizeUp?.trial || !character || !tokenDoc) return [];
    const key = row.id ?? message?.id ?? null;
    if (key && misjudgedFor.has(key)) return [];
    if (key) misjudgedFor.add(key);
    try { await character.createEmbeddedDocuments("ActiveEffect", [L.misjudgedEffect({ foeName, tokenUuid: tokenDoc.uuid, foeKey: flag.subjectKey ?? null, combat, until: L.misjudgedUntil(combat, tokenDoc.id), img: tokenDoc.texture?.src ?? null, creature, t })]); }
    catch (err) { warn(`could not mark ${character.name} misjudged`, err); return []; }
    return [L.misjudgedNoteHtml({ character: character.name, foe: foeName, inFight: !!combat, creature, t })];
  };
  /** The GM's side: a flagged roll becomes a glimpse, whispered to the roller, the row taken off the card. */
  /** The tally for the pips beside a token, when this read turned a new clue for its reader. */
  /**
   * 1.82.0: a person's page, with she, he or they settled as a fight's read settles it (found live: Vemund was "he" to Insight and
   * "they" in the fight). Someone under another name keeps the words the GM wrote for them, where there are any.
   */
  const saidAs = async ({ tokenDoc, actor, subject, entry, persona, sections }) => {
    const masked = !!entry?.mask?.masked && !entry.mask.revealed, own = L.ownReadLines(sections);
    const disguised = !!L.openerDisguised?.({ masked, tokenName: tokenDoc.name, actorName: actor?.name });
    if (disguised && own && !(persona && !persona.face)) return sections;
    const who = subject.toldAs = await L.personNow?.(actor, { people: (subject.kind ?? "People") === "People" || entry?.kind === "People", disguised, shown: masked ? entry.name : tokenDoc.name, persona, page: sections });
    if (subject.rolled) subject.saidAs = who ?? null;
    return L.sectionsSaidAs(sections, who ?? null);
  };
  const clueGained = (before, key, viewerId) => {
    if (!L.clueModeOn()) return null;
    const was = before ? L.clueCount(before, { viewerId }) : null, now = L.clueCount(L.getRecord().subjects?.[key], { viewerId });
    return now?.total && now.known > (was?.known ?? 0) ? { known: now.known, total: now.total } : null;
  };
    L.answerSizeUp = async (message, row, { flag: given = null } = {}) => {
    // One GM answers, the active one, so two GMs never whisper twice or save over each other.
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return false;
    const flag = given ?? L.readSizeUp(message);
    if (!flag?.subjectKey || !row) return false;
    if (flag.place || flag.item) return L.answerPlaceOrItem(message, row, flag);
    // The flag is the player's word: the subject must be an NPC token on a scene, and the character one the roller owns.
    const scene = game.scenes?.get?.(flag.sceneId ?? row.sceneId) ?? game.scenes?.current ?? null;
    const tokenDoc = scene?.tokens?.get?.(flag.tokenId) ?? null;
    if (!tokenDoc || !L.sizeUpTokenMatches(tokenDoc, flag.subjectKey) || !L.isNpcActor(tokenDoc.actor)) return false;
    // 0.175.0 (audit): a hidden token is no one a player can see, so it is never read for one, as Read the room never reads one.
    if (tokenDoc.hidden && !game.users?.get?.(row.userId)?.isGM) return false;
    const character = game.actors?.get?.(flag.characterId) ?? null;
    const roller = game.users?.get?.(row.userId) ?? { id: row.userId };
    if (!character || character.type !== "character" || !(character.testUserPermission?.(roller, "OWNER") ?? character.ownership?.[row.userId] >= 3)) return false;
    const actor = tokenDoc.actor;
    const record = L.getRecord();
    const entry = record.subjects[L.subjectFromToken(tokenDoc).key] ?? null;
    // Who is a person (0.184.0): as the roller's client decided, by the record and the sheet.
    const subject = L.personSubject(L.subjectFromToken(tokenDoc), { actor, entry, talkers: L.setting("talkersRead") !== false });
    const characterKey = `Actor.${flag.characterId}`;
    // A second throw (the Second Throw rerolling a read that earned nothing) is the same read again: no freshness note, no fight gate.
    const fresh = !flag.reroll && L.sizeUpFresh(entry, characterKey, Date.now(), flag.social ? "social" : "combat");
    // Twice a fight (0.111.0): every read in a fight counts, a second throw does not; past the limit, nothing.
    const fightNow = fightOf(tokenDoc), cap = L.fightCap();
    // A second look at a foe already read in this fight is refused below with how it stands now, and costs no read.
    // The action use (1.27.0) is a full read, so it is a new read even of a foe read already this fight.
    const again = fightNow && !L.isBody(actor) && !flag.action && flag.mode !== "social" && L.readThisFight(entry, characterKey, fightNow.id);
    // The party limit (0.167.0): once that many different characters have read in this fight, no one new may.
    const people = L.fightPeopleCap();
    const bonusOn = !!fightNow && !flag.reroll && !flag.trial && !flag.action && L.setting("sizeUpBonus") !== false;
    let bonusStamped = false;
    if (fightNow && !flag.reroll && !again && (cap > 0 || people > 0)) {
      // 0.175.0 (audit): checked and counted in one turn of the record's chain, so two reads at once never both take the last place.
      const refused = await L.serial(async () => {
        const now = L.getRecord();
        if (cap > 0 && L.fightReadsOf(now, fightNow.id, characterKey) >= cap) return t("LOREKEEPER.Fight.Twice", { character: character.name, n: cap });
        if (L.fightPeopleFull(now, fightNow.id, characterKey, people)) return L.fightPeopleText(fightNow.id, character.name);
        const live = (game.combats?.contents ?? []).map((c) => c.id);
        const counted = L.countFightRead(now, fightNow.id, characterKey, { live });
        // The bonus action rides in the same save as the count (0.175.0), so a fight's read stays at three saves.
        await L.saveRecord(bonusOn ? L.stampFightBonus(counted, fightNow.id, characterKey, fightNow.round, { live }) : counted);
        bonusStamped = bonusOn;
        return null;
      });
      if (refused) {
        await L.sendLook({ subject, intro: refused, skill: row.skill, userIds: [row.userId], bare: true, withHeld: false, link: false });
        return true;
      }
    }
    // The bonus action this read took, kept for the tracker and for the next Size Up this round (0.173.0).
    if (bonusOn && !bonusStamped) {
      await L.serial(async () => { await L.saveRecord(L.stampFightBonus(L.getRecord(), fightNow.id, characterKey, fightNow.round, { live: (game.combats?.contents ?? []).map((c) => c.id) })); });
    }
    // 1.27.0: a natural 1 throws the reader off this creature (Misjudged), told in a box at the foot of whatever card goes out.
    const misNote = await misjudgeNow({ message, row, character, tokenDoc, foeName: L.cardName(subject, entry), combat: fightNow, flag,
      // 1.78.0: "against it" for a creature, "against them" for a person.
      creature: subject.kind !== "People" && entry?.kind !== "People" });
    // A mystery: what the eye sees, and no tale of it; nothing learned, nothing kept, no edge.
    if (L.isMystery({ actor, tokenName: tokenDoc.name }, L.setting("mysteries") ?? [])) {
      const lvl = Number(character?.system?.details?.level ?? 0) || null;
      const dw = L.dangerWord(actor.system?.details?.cr ?? null, lvl);
      const lk = flag.look || L.creatureLook(actor, { labels: labels(), t });
      const nm = L.cardName(subject, entry);
      const intro = dw ? t("LOREKEEPER.Glimpse.IntroDanger", { name: nm, look: lk, danger: t(`LOREKEEPER.Danger.${dw}`) }) : t("LOREKEEPER.Glimpse.Intro", { name: nm, look: lk });
      const seenNow = L.observeLines(actor, { band: null, t, facts: L.factConfig(L.setting("sizeUpFacts") ?? {}) });
      // 0.175.0 (audit): what the eye saw is kept as privately as the read is.
      const seenTo = L.privateRecipient({ mode: "roller", on: !!L.setting("privateKnowledge"), userIds: [row.userId], gmIds: (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id) });
      // A natural 20 cracks it for this character alone: what the folk say, kept; the mystery stands for everyone else.
      if (row.natural === 20) {
        const { harvested, sourceUuid } = await L.loreFor(subject, { warn: true });
        if (harvested.common?.length) {
          await L.sendReveal({ row, subject, texts: { common: harvested.common }, skill: row.skill, mode: "roller", userIds: [row.userId], sourceUuid, intro: `${intro} ${t("LOREKEEPER.Mystery.Crack")}`, lead: seenNow, plain: true, notes: misNote });
          const at = new Date().toISOString();
          await L.serial(async () => { await L.saveRecord(L.stampSizeUp(L.addSeen(L.getRecord(), subject.key, seenNow, { at, privateTo: seenTo }), subject.key, characterKey, at)); });
          return true;
        }
      }
      await L.sendLook({ subject, intro, skill: row.skill, userIds: [row.userId], lead: seenNow, extra: [t("LOREKEEPER.Mystery.None")], bare: true, plain: true, withHeld: false, link: false, notes: misNote });
      // What the eye saw is kept, so the party builds a picture of the unknown thing over meetings; no tale is.
      const at = new Date().toISOString();
      await L.serial(async () => { await L.saveRecord(L.stampSizeUp(L.addSeen(L.reveal(L.getRecord(), { subject, texts: {}, at }), subject.key, seenNow, { at, privateTo: seenTo }), subject.key, characterKey, at)); });
      if (seenNow.length) { try { await L.syncSubject(L.getRecord(), subject.key); } catch (err) { warn("could not write The Lore", err); } }
      return true;
    }
    const { harvested, parsed, sourceUuid, failed: loreFailed } = await L.loreFor(subject, { warn: true });
    // Fame moves the face's DCs and home ground adds to the read (0.86.0); a ruling's own DCs stand.
    // Health (0.171.0): the live token's state moves every band, a ruling's own DCs too; the card says why.
    // 1.85.0: a read of their manner out of a fight is no look at their wounds, so they neither move it nor get a word.
    const manner = flag.mode === "social" && !fightNow;
    const health = !manner && L.setting("healthSizeUp") !== false ? L.healthShiftOf(actor) : { stage: null, shift: 0 };
    // The action in a fight (1.27.0): every band 2 lower, on top of health; the card says so.
    const actionShift = L.actionShift({ action: flag.action, inFight: !!fightNow });
    const body = L.isBody(actor);
    const living = L.dcsWithFame(parsed?.dcs ?? L.faceDcs(record, subject.key, L.dcsSetting()), health.shift + actionShift);
    const dcs = body ? L.autopsyDcs(living) : living;   // 1.73.1: a body is opened up, not sized up
    // Names no one: a masked face is told as its alias elsewhere on the card, and the token name would give it away.
    const healthSaid = [L.healthLine(health, { t }), actionShift ? t("LOREKEEPER.SizeAction.Lower", { n: -actionShift }) : "", body ? t("LOREKEEPER.Autopsy.Line", { n: L.AUTOPSY_HARDER }) : ""].filter(Boolean).join(" ");
    const home = L.homeGround(record, subject.key, character.id);
    // Who is asking matters (0.180.0): a reader who knows the calling from the inside reads a person better.
    const kinRole = flag.social && (!fightOf(tokenDoc) || flag.action || flag.mode === "social") && !L.isBody(actor) && L.setting("kinReads") !== false && L.readablePerson(actor) ? L.kinRole(L.statTraits(actor, { name: tokenDoc.name }), tokenDoc.name) : null;
    const kin = kinRole ? L.kinOf(L.kinWho(character), kinRole) : null;
    const total = row.total + (home?.bonus ?? 0) + (kin ? L.KIN_BONUS : 0);
    // 0.127.0 (review): the line names only what this reader may see; a hidden faction or a chapter is not said.
    const homeLine = (home ? ` ${L.homeLine(record, subject.key, character.id, { character: character.name, viewerId: row.userId ?? null, t })}` : "") + (kin ? ` ${t(`LOREKEEPER.Kin.Line.${kin}`, { character: character.name, bonus: L.KIN_BONUS })}` : "") + (healthSaid ? ` ${healthSaid}` : "");
    // The social read: a person out of a fight, read with Insight against their profile; what it reads of them is no lore band,
    // though from 0.112.0 it turns their lore as well, told in the people voice.
    // The action's Social read (1.27.0) is the full read of a person in a fight too, so for it the fight does not count here.
    const combatNow = flag.action || flag.mode === "social" ? null : fightOf(tokenDoc);
    if (flag.social && !combatNow && !L.isBody(actor)) {
      // A persona (0.46.0) is read from its own profile and kept on no face: the statblock's face is not this person.
      const persona = L.personaOf?.(tokenDoc);
      const personaRead = !!persona && !persona.face;
      const faceBook = personaRead ? null : L.profileFor?.(await L.readyProfileBook?.(), [...(subject.names ?? []), subject.name, entry?.name]);
      const faceSections = await saidAs({ tokenDoc, actor, subject, entry, persona, sections: L.withGlance(L.socialSectionsFor(tokenDoc, () => L.pageSections?.(subject.key) ?? {}), faceBook?.profile) });
      let read = L.socialRead(faceSections, { t });
      // No profile: their aspects, rolled now and the same on every read (0.115.0, 32B).
      const aspectUse = !read && !personaRead && L.setting("aspectsOn") !== false && (subject.kind ?? "People") === "People" ? L.aspectsFor({ tokenDoc, key: subject.key, claim: true }) : null;
      if (aspectUse) read = aspectUse.read;
      // Read in the moment (0.162.0): anyone with no lines of their own is read from their details to the
      // books' rules (never the persona's Only sentence), with what is true right now woven in.
      let composed = null, aspObj = aspectUse, aspTold = aspectUse?.aspects ?? null;
      if (L.setting("momentReads") !== false && !L.ownReadLines(faceSections) && (subject.kind ?? "People") === "People" && L.readablePerson(actor)) {
        aspObj = personaRead ? null : L.setting("aspectsOn") !== false ? (aspectUse ?? L.aspectsFor({ tokenDoc, key: subject.key, claim: true })) : null;
        const asp = personaRead ? L.personaAspectsNow?.(tokenDoc, { claim: true }) : aspObj?.aspects ?? null;
        aspTold = asp;
        const nameNow = personaRead ? (persona.first || tokenDoc.name) : aspectUse?.home === "token" ? tokenDoc.name : (entry?.name || subject.name);
        const seedNow = personaRead ? `Token.${tokenDoc.id}` : aspectUse?.seed ?? subject.key;
        composed = L.composeRead({ name: nameNow, sections: faceSections, aspects: asp, traits: L.statTraits(actor, { name: tokenDoc.name }), moment: L.momentNow(tokenDoc, { sections: faceSections, aspects: asp, entry: personaRead ? null : entry }), seed: seedNow, t, fresh: L.freshFor(seedNow, nameNow, true) });
        if (composed) read = composed;
      }
      // One small thing the sheet shows (0.161.0, the B), on a face read from its own lines: never one those lines name.
      const traits = L.readablePerson(actor) ? L.statTraits(actor, { name: tokenDoc.name }) : [];
      if (read && !composed && !aspectUse && !personaRead && L.setting("aspectsOn") !== false) {
        const against = ["Glance", "Emotions", "Tells", "Heart", "Persona"].map((k) => faceSections[k] ?? "").join(" ");
        const detail = L.sheetDetail(traits, { name: entry?.name || subject.name, seed: subject.key, tone: L.openerSetNow?.() ?? "plain", against, t });
        if (detail) read = { ...read, common: [...(read.common ?? []), detail] };
      }
      // 1.20.0: written Tells and Heart turn with each look, and show more to a hero they warm to.
      if (read && !composed && !aspectUse && !personaRead && entry) read = L.rotateRead(read, { looks: L.looksOf(entry, characterKey), level: L.heroLevel(entry, character.id) });
      if (read) {
        const band = L.earnedBand({ total, skill: row.skill, natural: "ins", dcs }).band;
        // Said as the reader says it (25A, 27B), the mood the GM set first (28A).
        const plainBands = band ? Object.fromEntries(L.BANDS.slice(0, L.BANDS.indexOf(band) + 1).map((b) => [b, L.socialLines(L.getRecord(), { [b]: read[b] ?? [] }, b)])) : {};
        // 1.82.0: in the voice drawn for the read, as a Size Up is: its own words before a tell, and one remark of the teller's.
        const teller = await L.tellVoice?.({ name: actor?.name ?? "" }) ?? null;
        const said = L.sayClues(plainBands, { total, dcs, skill: "ins", seed: subject.rolled ? `${subject.key}|${tokenDoc.id}` : subject.key, t, frames: teller?.frames ?? null });
        // A Glance is what is plainly there: "Perhaps:" in front of it only gets in the way.
        if ((faceSections.Glance || composed) && said.common) said.common = plainBands.common;
        const shown = personaRead || aspectUse?.home === "token" ? tokenDoc.name : (entry?.name || subject.name);
        const mood = L.moodLine(moodOf(tokenDoc), band, { name: shown, t });
        // What they want from the reader this scene (0.112.0, 31A), the GM's; and how they stand toward the party (31B).
        const intent = L.intentLine(intentOf(tokenDoc), band, { name: shown, t });
        // 1.20.0: how they stand toward this hero, when they feel something of their own about them; else toward the party.
        const heroEntry = entry?.feelings?.[character.id] ? { ...entry, standing: L.feelingOf(entry, character.id) } : entry;
        const toward = personaRead ? "" : L.towardLine(heroEntry, band, { name: shown, t });
        // 1.20.0: what is round them (someone they care for, a body, the weather, the hour), for a face read from its own lines;
        // how open they are with this hero against the rest; and which hero here they keep an eye on.
        const nowNote = !composed && band ? L.momentNote({ name: shown, sections: faceSections, moment: L.momentNow(tokenDoc, { sections: faceSections, entry: personaRead ? null : entry }), seed: `${subject.key}|${character.id}`, t }) : "";
        const openNote = personaRead ? "" : L.openLine(entry, character.id, band, { name: shown, sections: faceSections, hero: String(character.name ?? "").split(/\s+/)[0], seed: subject.key, t });
        const eyeNote = personaRead ? "" : L.rememberHeroLine(entry, L.heroesHere?.() ?? [], band, { name: shown, sections: faceSections, seed: `${subject.key}|${character.id}`, t });
        const wounds = L.woundLines(actor, band, { name: shown, seed: tokenDoc.id, t });
        // What they remember of the party (0.163.0): the GM's mark, or how their standing lately moved.
        const memory = L.memoryLine(L.memoryNow(tokenDoc), band, { name: shown, seed: subject.key, t });
        // A read in the moment already tells its wounds, mood and how they take to you, in its own words.
        const lines = composed ? [...(intent ? [intent] : []), ...L.BANDS.flatMap((b) => said[b] ?? []), ...[openNote, eyeNote].filter(Boolean)]
          : [...(mood ? [mood] : []), ...wounds, ...(nowNote ? [nowNote] : []), ...(intent ? [intent] : []), ...(memory ? [memory] : []), ...L.BANDS.flatMap((b) => said[b] ?? []), ...[openNote, eyeNote].filter(Boolean), ...(toward ? [toward] : [])];
        // A second look goes deeper and a reader of the same calling hears more (0.180.0): one
        // thing this read left untold each time, told and never kept. How often this character has read them rides the token.
        // On the person where they have a face of their own (0.184.0), so a second look follows them to another map; else on the token.
        const looksOnFace = !personaRead && aspectUse?.home !== "token" && !!entry;
        const looksNow = flag.reroll ? 0 : looksOnFace ? Math.max(L.looksOf(entry, characterKey), Number((tokenDoc.flags ?? tokenDoc._source?.flags)?.[L.ID]?.looks?.[character.id]) || 0) : Number((tokenDoc.flags ?? tokenDoc._source?.flags)?.[L.ID]?.looks?.[character.id]) || 0;
        // The action's Social read (1.27.0): one deeper detail, as a second look would tell.
        const looks = looksNow + (flag.action ? 1 : 0);
        let again = false;
        if (band) {
          const pool = [...(composed?.more ?? [])];
          const pick = (key, salt) => { const all = String(t(key)).split("|").map((x) => x.trim()).filter(Boolean); return all[(looks + salt) % all.length] ?? ""; };
          if (kin && pool.length) lines.push(`${pick("LOREKEEPER.Kin.Tell", 0)} ${pool.shift()}`);
          if (looks > 0) {
            const next = composed ? pool[looks - 1] : !aspectUse && !personaRead && L.setting("aspectsOn") !== false
              ? L.sheetDetail(traits, { name: entry?.name || subject.name, seed: `${subject.key}|again${looks}`, tone: L.openerSetNow?.() ?? "plain", against: [...["Glance", "Emotions", "Tells", "Heart", "Persona"].map((k) => faceSections[k] ?? ""), ...(read.common ?? [])].join(" "), t }) : "";
            if (next) { lines.push(`${pick("LOREKEEPER.Again.Lead", 1)} ${next}`); again = true; }
          }
        }
        // 1.82.0: a mood, a wound or a want is written "they" for anyone: said here in this one's word.
        for (let i = 0; i < lines.length; i++) if ([mood, intent, memory, ...wounds].includes(lines[i])) lines[i] = L.lineSaidAs(lines[i], faceSections);
        // A bad roll misleads (0.180.0): missing the first band badly, the reader is sure of a mood that is
        // not there. Told as any read is, never kept; the GM is told it was false.
        // 0.184.0 : the mistake may be their mood, what they want of the party, or how they stand toward it.
        const misread = !band && L.setting("misreads") !== false && L.isMisread(total, dcs)
          ? L.misreadOf({ mood: moodOf(tokenDoc), intent: intentOf(tokenDoc), toward: personaRead || !entry ? null : L.standingWord(entry.standing), seed: `${tokenDoc.id}|${character.id}` }) : null;
        const misreadSaid = !misread ? "" : L.lineSaidAs(misread.kind === "intent" ? L.intentLine(misread.value, "common", { name: shown, t })
          : misread.kind === "toward" ? t(`LOREKEEPER.Intent.Toward.${misread.value}`, { name: shown }) : L.moodLine(misread.value, "common", { name: shown, t }), faceSections);
        if (misread) lines.splice(0, lines.length, ...[misreadSaid].filter(Boolean));
        // 1.82.0: the teller's remark, on the line it is about. A misread gets one as a true read does: nothing on the card may say it was false.
        if (teller) {
          const kinds = misread ? (misreadSaid ? ["look"] : ["missed"]) : band ? [...L.BANDS.filter((b) => said[b]?.length).map((b) => L.TELL_KINDS[b]), ...(again ? ["again"] : [])] : ["missed"];
          const remark = L.tellRemark(teller.v, kinds, { seed: `${subject.key}|${tokenDoc.id}|${character.id}|${looks}`, used: L.sizeUpHeard });
          const about = remark && (misread ? lines[0] : remark.kind === "again" ? lines.at(-1) : said[L.BANDS.find((b) => L.TELL_KINDS[b] === remark.kind)]?.at(-1));
          const at = about ? lines.lastIndexOf(about) : -1;
          if (remark) { if (at >= 0) lines[at] = `${lines[at]} ${remark.line}`; else lines.push(remark.line); }
          if (teller.toldBy && lines.length) Object.defineProperty(lines, "toldBy", { value: teller.toldBy });
        }
        // A good read corrects a misread (0.187.0): what this character was wrongly told of them is kept until
        // they read them well, and that read opens by saying so.
        const tokenMis = (tokenDoc.flags ?? tokenDoc._source?.flags)?.[L.ID]?.misreads?.[character.id] ?? null;
        const wasWrong = looksOnFace ? L.misreadKept(entry, characterKey) : L.misreadKept({ misreads: { [characterKey]: tokenMis } }, characterKey);
        const corrected = band && wasWrong ? L.correctionLine(wasWrong, { name: shown, t }) : "";
        if (corrected) lines.unshift(corrected);
        const misChanged = !!misread || (!!band && !!wasWrong);
        // 1.86.0: the card's head and first words name them; after that a read says he, she or their first name.
        lines.splice(0, lines.length, ...L.nameOnce(lines, shown, subject.toldAs ?? null));
        let intro = t(band || misreadSaid ? "LOREKEEPER.Social.Lead" : "LOREKEEPER.Social.Nothing", { name: shown });
        if (fresh) intro = `${t("LOREKEEPER.Glimpse.Fresh", { character: character.name })} ${intro}`;
        intro += homeLine;
        // What the read teaches of their factions (0.54.0): from the Learned DC who they stand with, at the Secret one a feud.
        const learning = !personaRead && L.factionRollsOn?.() ? L.factionLearning(L.getRecord(), subject.key, band, { viewerId: row.userId }) : null;
        const learned = learning ? L.factionLearnHtml(L.getRecord(), subject.key, learning, { t, name: shown, viewerId: row.userId }) : [];
        const privateTo = L.privateRecipient({ mode: "roller", on: !!L.setting("privateKnowledge"), userIds: [row.userId], gmIds: (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id) });
        // What people say of them (0.112.0, 30A with 30B): an Insight read of a named person out of a fight turns their lore too,
        // as a Size Up would, told as talk about a person and by the place or faction the reader knows them by.
        const held = personaRead ? [] : L.heldBands(L.getRecord(), subject.key, { viewerId: row.userId ?? null });
        // A face read through its aspects is nobody in particular: its stat block's creature lore is never its own (0.115.0).
        const glimpse = personaRead || aspectUse || !band ? { texts: {} } : L.glimpseFor({ total, skill: row.skill, natural: row.skill, dcs, held, harvested });
        const chased = L.chasedFaces(L.getRecord(), subject.key);
        const clue = !personaRead && !aspectUse && band && L.clueModeOn() ? L.cluesFor({ band, total, dcs, harvested, entryBands: entry?.bands ?? {}, viewerId: row.userId ?? null, prefer: chased.length ? (s) => L.touchesChase(s, chased).length > 0 : null }) : null;
        if (clue) glimpse.texts = clue.texts;
        const { at, gameDate } = L.stampDate();
        // Share pressed before the read below is saved waits for it (final review), so it shares the read and not an older record.
        const readSaved = L.holdRead?.(subject.key);
        // 1.19.3 (found live): reading a person's face is the Size Up they spent, so it is announced like any other; a rolled
        // persona's as persona, so a sibling (the Bestiary) hears it and adds its row here. Before, it returned unheard.
        const sibLines = sizeUpHeard({ actor, tokenDoc, character, row, band: band || null, persona: personaRead });
        sibLines.push(...misNote);
        if (Object.keys(glimpse.texts).length) {
          const deepest = L.BANDS.filter((b) => glimpse.texts[b]?.length).at(-1);
          const voice = L.peopleVoice(L.getRecord(), subject.key, { viewerId: row.userId ?? null, band: deepest, placeOf });
          const saidLore = L.sayClues(glimpse.texts, { total, dcs, skill: "people", seed: subject.key, t, first: (level) => L.peopleVoiceLead(voice, level, { t, seed: subject.key }) });
          const chaseHit = [...new Set(Object.values(glimpse.texts).flat().flatMap((s) => L.touchesChase(s, chased).map((c) => c.name)))];
          const chase = chaseHit.length ? [`<p class="lk-chase"><i class="fa-solid fa-thumbtack"></i> ${L.escape(t("LOREKEEPER.Chase.First", { names: chaseHit.join(", ") }))}</p>`] : [];
          await L.sendReveal({ row, subject, texts: glimpse.texts, skill: row.skill, voice: "people", how: "read", mode: "roller", userIds: [row.userId], sourceUuid, intro, lead: lines, plain: true, tiers: L.tierPips({ earned: band, held }), shown: saidLore, notes: [...chase, ...L.clueNoteLines(clue, entry, row.userId), ...learned, ...sibLines], partial: clue?.partial ?? null, totals: clue?.totals ?? null });
        } else {
          // A private read with nothing else to tell still gets Share, for the read kept at `at` (0.127.0, review).
          const kept = !personaRead && aspectUse?.home !== "token";
          // A read of someone with no lore (a stranger, a persona) had no opening line in any campaign; where the villain tells
          // it (0.193.0, found live: Vecna's world read strangers in silence), it opens on his lines for reading people.
          intro = L.tellerOpenRead?.({ intro, band, key: subject.key, t }) ?? intro;
          await L.sendLook({ subject, intro, skill: row.skill, userIds: [row.userId], extra: lines, bare: true, notes: [...learned, ...sibLines], privateTo, share: kept && privateTo ? at : null });
        }
        // The GM's card for a face given aspects (32B): keep them as Tells and Heart, roll again, or edit on the dossier.
        if (aspectUse && !aspectUse.state.saved) await L.askAspects({ ...aspectUse, name: shown, character: character.name });
        // Is it true? (28B): the GM taps what is true of what was just said; the reader gets a tell.
        if (band && L.setting("insightTruth") !== false) await L.askTruth({ userId: row.userId, name: shown, band, seed: subject.key, character: character.name, traits });
        // The table's lore kept (0.191.0): what this read told, and a misread for the GM, go in the session's log; the details it
        // told of someone stay theirs (on the face, on the token, and for a plain token by its name in this place).
        const toldKey = personaRead || aspectUse?.home === "token" ? `Token.${tokenDoc.id}` : subject.key;
        const toldBase = { at, gameDate, key: toldKey, name: shown, by: row.userId ?? null, byName: character.name, tokenId: tokenDoc.id, place: L.placeName?.(tokenDoc.parent?.name ?? "") ?? "" };
        const toldLines = band ? L.BANDS.slice(0, L.BANDS.indexOf(band) + 1).flatMap((b) => plainBands[b] ?? []) : [];
        const toldItems = [...(band ? [{ ...toldBase, kind: "read", band, lines: [corrected, ...toldLines].filter(Boolean), privateTo, ...(aspTold ? { aspects: { look: aspTold.look ?? "", smell: aspTold.smell ?? "", habit: aspTold.habit ?? "" } } : {}) }] : []),
          ...(misread && misreadSaid ? [{ ...toldBase, kind: "misread", gm: true, lines: [misreadSaid] }] : [])];
        const toldIn = (rec) => (typeof L.addTold === "function" ? L.addTold(rec, toldItems) : rec);
        const freezeNow = !!band && !flag.reroll && !flag.trial && !!aspObj?.raw && !aspObj.state?.told && !aspObj.state?.saved;
        const sameName = (tokenDoc.parent?.tokens?.contents ?? []).filter((d) => L.normName(d.name) === L.normName(tokenDoc.name)).length === 1;
        const frozen = (rec) => {
          if (!freezeNow) return rec;
          if (aspObj.home === "record") { if (!rec.subjects?.[subject.key]) return rec; const next = structuredClone(rec); next.subjects[subject.key].aspects = { ...(aspObj.state ?? {}), told: aspObj.raw }; return next; }
          return sameName ? L.stampPlainTold(rec, L.plainToldKey(tokenDoc.parent?.id, tokenDoc.name), aspObj.raw) : rec;
        };
        if (freezeNow && aspObj.home === "token") await Promise.resolve(tokenDoc.setFlag?.(L.ID, "aspects", { ...(aspObj.state ?? {}), told: aspObj.raw })).catch((err) => warn("aspects told", err));
        if (personaRead && band && aspTold && !(tokenDoc.flags ?? {})[L.ID]?.aspectsTold) await Promise.resolve(tokenDoc.setFlag?.(L.ID, "aspectsTold", aspTold)).catch((err) => warn("aspects told", err));
        if (personaRead && toldItems.length) await L.serial(async () => { await L.saveRecord(toldIn(L.getRecord())); });
        else if (!personaRead && aspectUse?.home === "token" && (toldItems.length || freezeNow)) await L.serial(async () => { await L.saveRecord(frozen(toldIn(L.getRecord()))); });
        if (!personaRead) {
          if (band && !fresh) await L.addBefell(subject, t("LOREKEEPER.Social.Befell", { character: character.name, name: shown }));
          // What the read taught kept in the same save as the read itself (review, 0.54.0); what it found in them kept on their
          // face too (0.126.0), with whether any talk of them exists at all. Aspects rolled for one token are that
          // token's, not the face's, so they are told and not kept.
          // No word that no tales are told when the pages could not be read, or the book's lore is in the companion module and that is off (0.127.0, review).
          const noLore = L.noLoreFound({ harvested, failed: loreFailed });
          const keep = (rec) => (aspectUse?.home === "token" ? rec : L.keepRead(rec, subject.key, { lines: plainBands, band, moment: [mood, intent].filter(Boolean), by: row.userId ?? null, byName: character.name,
            at, gameDate, privateTo, available: L.BANDS.filter((b) => read[b]?.length), noLore }));
          const looked = (rec) => (band && !flag.reroll && looksOnFace ? L.stampLook(rec, subject.key, characterKey) : rec);
          const righted = (rec) => (looksOnFace && misChanged ? L.stampMisread(rec, subject.key, characterKey, misread) : rec);
          const logged = (rec) => (aspectUse?.home === "token" ? rec : frozen(toldIn(rec)));
          await L.serial(async () => { await L.saveRecord(logged(righted(looked(L.stampSizeUp(keep(taught(subject.key, learning, privateTo)), subject.key, characterKey, at, "social"))))); });
        }
        readSaved?.();
        if (misChanged && !looksOnFace) await Promise.resolve(tokenDoc.setFlag?.(L.ID, "misreads", { [character.id]: misread ? { kind: misread.kind, value: misread.value } : null })).catch((err) => warn("misreads", err));
        if (band && !flag.reroll && !looksOnFace) await Promise.resolve(tokenDoc.setFlag?.(L.ID, "looks", { ...((tokenDoc.flags ?? {})[L.ID]?.looks ?? {}), [character.id]: looksNow + 1 })).catch((err) => warn("looks", err));
        if (misread && misreadSaid) await ChatMessage.create({ content: `<div class="lk-whisper"><p class="lk-opener">${L.escape(misread.kind === "mood" ? t("LOREKEEPER.Misread.GM", { character: character.name, name: shown, mood: t(`LOREKEEPER.Mood.Word.${misread.value}`), by: dcs.common - total })
          : t("LOREKEEPER.Misread.GMSaid", { character: character.name, name: shown, said: misreadSaid, by: dcs.common - total }))}</p></div>`,
          speaker: L.speaker(), whisper: (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id), flags: { [L.ID]: { misread: true } } }).catch((err) => warn("misread", err));
        L.rememberSizeUp?.(L.sizeUpMemory, { actorId: character.id, skill: row.skill, flag, earned: band, at: Date.now() });
        L.sendPulse({ tokenId: tokenDoc.id, sceneId: tokenDoc.parent?.id ?? scene?.id ?? null, band: band || "none", userIds: [row.userId], fromId: readerToken(tokenDoc, character), clue: clueGained(entry, subject.key, row.userId) });
        return true;
      }
      // A person with nothing written yet: their look, and that they cannot be read yet; never a creature's lore.
      // (A creature read as a person only by its name or its face's kind falls to the ordinary read below, Insight counted natural.)
      if (L.subjectFromToken(tokenDoc).kind === "People") {
      const shown = L.cardName(subject, entry);
      const lk = flag.look || L.creatureLook(actor, { labels: labels(), t });
      await L.sendLook({ subject, intro: t("LOREKEEPER.Social.Unread", { name: shown, look: lk }), skill: row.skill, userIds: [row.userId], bare: true, withHeld: false, notes: misNote });
      await L.serial(async () => { await L.saveRecord(L.stampSizeUp(L.getRecord(), subject.key, characterKey, new Date().toISOString(), "social")); });
      return true;
      }
    }
    // A persona's own lore (0.124.0): a knowledge roll on a rolled person out of a fight finds what is known of
    // them, made up from their profile and aspects, the same every time; their kind's lore fills only a band they leave empty. It is
    // told, never kept on the stat block's face: that face is not this person. Keep or Make a character gives it a page.
    const personaNow = L.personaOf?.(tokenDoc);
    // 1.86.0: read as a foe on purpose (Combat picked, or a creature under a rolled name), it is sized up as any foe is.
    if (personaNow && !personaNow.face && flag.mode !== "combat" && !fightOf(tokenDoc) && L.setting("personaLore") !== false) {
      const own = L.personaLoreNow(tokenDoc);
      const bands = Object.fromEntries(L.BANDS.map((b) => [b, own[b]?.length ? own[b] : (harvested?.[b] ?? [])]));
      const band = L.earnedBand({ total, skill: row.skill, natural: flag.social || body ? row.skill : L.naturalSkill(subject, parsed), dcs }).band;
      const upto = band ? L.BANDS.slice(0, L.BANDS.indexOf(band) + 1) : [];
      const said = L.sayClues(Object.fromEntries(upto.map((b) => [b, bands[b] ?? []])), { total, dcs, skill: row.skill, seed: tokenDoc.uuid ?? subject.key, t });
      let intro = t("LOREKEEPER.Glimpse.Intro", { name: tokenDoc.name, look: flag.look || L.creatureLook(actor, { labels: labels(), t }) });
      if (fresh) intro = `${t("LOREKEEPER.Glimpse.Fresh", { character: character.name })} ${intro}`;
      intro += homeLine;
      const lines = upto.flatMap((b) => said[b] ?? []);
      // 1.19.2 (E4, found live): a rolled persona's read is announced too, so a sibling (the Bestiary) hears it and adds its row here.
      const sibLines = sizeUpHeard({ actor, tokenDoc, character, row, band: band || null, persona: true });
      sibLines.push(...misNote);
      await L.sendLook({ subject, intro, skill: row.skill, userIds: [row.userId], extra: lines.length ? lines : [t("LOREKEEPER.PersonaLore.Nothing", { name: tokenDoc.name })], bare: true, withHeld: false, link: false, notes: sibLines });
      L.sendPulse({ tokenId: tokenDoc.id, sceneId: tokenDoc.parent?.id ?? scene?.id ?? null, band: band || "none", userIds: [row.userId], fromId: readerToken(tokenDoc, character), clue: clueGained(entry, subject.key, row.userId) });
      return true;
    }
    // Insight rolled at a person with no profile: the ordinary read, Insight counted as natural so nothing is dropped for the module's own choice.
    const natural = flag.social || body ? row.skill : L.naturalSkill(subject, parsed);
    const level = Number(character?.system?.details?.level ?? 0) || null;
    // 1.51.0 (a rehearsal: a dragon at 0 HP, defeated on the tracker, still read "looks deadly" beside "Right now: down"): the down are no danger.
    const down = Number(actor.system?.attributes?.hp?.value) <= 0 || !!tokenDoc.combatant?.defeated || !!actor.statuses?.has?.("dead");
    const danger = down ? null : L.dangerWord(actor.system?.details?.cr ?? null, level);
    const heldBefore = L.heldBands(record, subject.key, { viewerId: row.userId ?? null });
    const glimpse = L.glimpseFor({ total, skill: row.skill, natural, dcs, held: heldBefore, harvested, danger });
    // Clues that add up (0.88.0): the read turns clues, as many as it earns, never a whole band at once.
    // What the party is chasing comes first (0.111.0, 26A): a clue naming a face they pulled string to from this one.
    const chased = L.chasedFaces(record, subject.key);
    const prefer = chased.length ? (s) => L.touchesChase(s, chased).length > 0 : null;
    const clue = L.clueModeOn() && glimpse.band ? (body ? L.autopsyClues : L.cluesFor)({ band: glimpse.band, total, dcs, harvested, entryBands: entry?.bands ?? {}, viewerId: row.userId ?? null, prefer }) : null;
    if (clue) glimpse.texts = clue.texts;
    const chaseHit = [...new Set(Object.values(glimpse.texts).flat().flatMap((s) => L.touchesChase(s, chased).map((c) => c.name)))];
    const tiers = L.tierPips({ earned: glimpse.band, held: heldBefore });
    const look = flag.look || L.creatureLook(actor, { labels: labels(), t });
    // The shown name (the alias while masked) leads, since the bands below are headed in plain words.
    // A persona leads under its own name, not its statblock's.
    const personaName = L.personaOf?.(tokenDoc) && !L.personaOf(tokenDoc).face ? tokenDoc.name : null;
    const shownName = personaName || entry?.name || subject.name;
    // The danger rides the card's head now (0.97.0), beside the face, so the opening line only looks.
    let intro = t("LOREKEEPER.Glimpse.Intro", { name: shownName, look });
    const head = glimpse.danger ? { danger: t("LOREKEEPER.Glimpse.DangerChip", { danger: t(`LOREKEEPER.Danger.${glimpse.danger}`) }), dangerWord: glimpse.danger } : {};
    if (fresh) intro = `${t("LOREKEEPER.Glimpse.Fresh", { character: character.name })} ${intro}`;
    intro += homeLine;
    // 1.76.0: someone on the party's side, or who cannot fight at all (a child), is never read as prey: a calm read, no edge against them.
    const calm = L.calmRead?.({ disposition: tokenDoc.disposition, actor, glance: (await L.profileGlance?.(actor)) ?? "" }) ?? null;
    // A creature in the fight: the read is a fight read, once per character per fight, with the foe's weaknesses from Learned and an edge at Secret.
    const combat = calm ? null : fightOf(tokenDoc);
    // What the reader sees for themselves, on any roll: how it moves, how protected it looks, what it fights with; its senses from Common; its gifts at Secret.
    // What each band tells, as this world chose (0.101.0).
    const facts = L.factConfig(L.setting("sizeUpFacts") ?? {});
    // In the campaign's voice and by its kind, woven (0.168.0); the plain lines where the voice is off or has no words.
    // 1.47.0: a fresh telling every read (the count of reads of it this session joins the seed), in one voice drawn from the
    // library for the whole read.
    const sections = L.pageSections?.(subject.key) ?? {}, labelsNow = fightLabels(), seedNow = `${subject.key}|${glimpse.band ?? "none"}|${L.sizeUpTelling?.(subject.key) ?? 0}`;
    const told = L.sizeUpVoiceForRead?.() ?? null;
    // What is around it (0.169.0): its size, its kin near or fallen, the weather and the dark; and how sure the roll is.
    const around = L.creatureNow?.(tokenDoc) ?? { extra: [], moment: null };
    // 1.73.2: a person is told as they, she or he in a voice that has the words (a campaign's own); a face kept under People is one whatever its sheet says.
    const isPerson = subject.kind === "People" || entry?.kind === "People";
    const hiddenNow = !!entry?.mask?.masked && !entry.mask.revealed;
    const person = (await L.personNow?.(actor, { people: isPerson, openerTold: !combat, disguised: L.openerDisguised?.({ masked: hiddenNow, tokenName: tokenDoc.name, actorName: actor?.name }),
      shown: hiddenNow ? entry.name : tokenDoc.name, persona: L.personaOf?.(tokenDoc) ?? null, page: L.pageSections?.(subject.key) ?? null })) ?? null;
    if (subject.rolled) subject.saidAs = person;
    const say = (await L.personWords?.(person, told?.minds ?? null)) ?? ((x) => x);
    const calmSaid = calm && L.setting("sizeUpVoice") !== false ? L.calmLines?.(await L.loadVoiceBank?.(), told?.minds ?? L.voiceNameNow?.() ?? "plain", calm, seedNow, actor?.name ?? "") ?? [] : [];
    const lead = calm ? [...calmSaid.map(say), ...L.observeLines(actor, { band: glimpse.band, t, facts }).map((x) => L.personPlain?.(x, person) ?? x)] : (await L.voicedLines?.((w) => L.observeLines(actor, { band: glimpse.band, t: w, facts }), { actor, seed: seedNow, max: combat && !flag.action ? 2 : Infinity, t,
      extra: around.extra, moment: around.moment, band: glimpse.band ?? null, fight: !!combat, person, name: actor?.name, masked: !!entry?.mask?.masked && !entry.mask.revealed, tokenName: tokenDoc.name, told }))
      ?? L.observeLines(actor, { band: glimpse.band, t, facts });
    // From Learned: what hurts it, what it shrugs off and ignores, its weakest save, its soft spots, how it fights. Kept under Seen either way; whispered only in a fight.
    const foe = (await L.voicedLines?.((w) => L.foeContext(actor, { sections, labels: labelsNow, t: w, band: glimpse.band, facts }), { actor, seed: `${seedNow}|foe`, max: combat && !flag.action ? 4 : Infinity, t, told, person, foe: true, personal: !!combat, room: combat && !flag.action ? 3 : Infinity }))
      ?? L.foeContext(actor, { sections, labels: labelsNow, t, band: glimpse.band, facts });
    // 1.81.0: the teller's own line, one a read: in a fight on the weak spots (the short read keeps one line of the rest), else on what is seen.
    // Weak spots out of a fight too, when the GM chose so (0.101.0); by default only a fight read whispers them.
    let send = { lead, extra: !combat && L.setting("sizeUpFightOnly") === false ? [...foe] : [], shown: null };
    // The action's Combat read (1.27.0) tells them out of a fight as well.
    // 1.86.0: how sure the roll is, then the weak spots, then the look of it.
    if (!combat && (flag.action || flag.mode === "combat")) {
      send.lead = [...(lead.sure ? [lead.sure] : []), ...foe, ...lead.filter((x) => x !== lead.sure)];
      for (const k of ["sure", "teller"]) if (lead[k]) Object.defineProperty(send.lead, k, { value: lead[k] });
    }
    // 0.175.0 (audit): Seen keeps what this read told, never weak spots it kept back or a fight read's lines it left out.
    let seenTold = [...send.lead, ...send.extra];
    // How it is holding up, as this roll sees it (0.156.0); true only now, so it is told and never kept.
    const woundsNow = combat ? L.fightWoundLines(actor, glimpse.band, { seed: tokenDoc.id, t, facts, say, person }) : [];
    // A person's nerve (0.163.0): breaking, shaken, looking to a leader, or sure of winning; true only now, like the wounds.
    // 1.20.0: every creature, worded by its mind (the owner: set on its intelligence, not only people): a beast's instinct, a
    // cunning thing's rough tactics, a person's nerve as before, and for the mindless only that nothing will turn it.
    // 1.21.0: in the campaign's own voice, and a new line on each read of the same creature.
    const nerveNow = combat && !L.isBody(actor) ? await (async () => {
      const p = L.personaOf?.(tokenDoc), secs = p && !p.face ? (p.sections ?? {}) : (L.pageSections?.(subject.key) ?? {});
      const n = L.fightNerveNow(tokenDoc, combat, { sections: secs, aspects: p && !p.face ? L.personaAspectsNow?.(tokenDoc) : null });
      // 1.73.2: a slow-witted person is no beast ("its tail is clamped"): they fight with a cunning thing's rough sense.
      const wits = L.mindOf(actor) ?? (L.sheetPerson(actor) ? "person" : null), mind = wits === "beast" && person ? "cunning" : wits;
      // 1.47.0: in the voice the read was drawn in (a voice of the GM's own speaks its base's nerve lines).
      const voice = L.setting("sizeUpVoice") === false ? "plain" : told?.minds ?? L.voiceNameNow?.() ?? "plain";
      const bank = (await L.loadMindBank?.())?.[voice] ?? null;
      const turns = (L.fightReadTurns ??= new Map()), turn = turns.get(tokenDoc.id) ?? 0;
      turns.set(tokenDoc.id, turn + 1);
      return L.fightMindLines(mind, n.nerve, glimpse.band, { seed: tokenDoc.id, other: n.other, t, facts, bank, turn, say });
    })() : [];
    const fightWounds = [...woundsNow, ...nerveNow];
    let edgeAsk = null;
    if (combat) {
      // A second look costs no read and tells how it stands now: in the same words when this roll sees them.
      if (!flag.reroll && !L.isBody(actor) && L.readThisFight(entry, characterKey, combat.id) && !flag.action) { await L.sendLook({ subject, intro: t("LOREKEEPER.Fight.Again", { character: character.name }), skill: row.skill, userIds: [row.userId], extra: fightWounds.length ? fightWounds : [liveNow(actor, tokenDoc)].filter(Boolean), bare: true, notes: misNote }); return true; }
      intro = `${say(t("LOREKEEPER.Fight.Lead"))} ${intro}`;
      // A fight read is a glance, not a page: one seen line, three fight notes, the newest lore's first sentence; the rest waits in The Lore.
      // The action's Combat read (1.27.0) is the whole page, not the glance.
      const short = flag.action ? { lead, foe, shown: null } : L.shortRead({ lead, foe, texts: glimpse.texts });
      // 1.86.0: where it is weak first, then what else is seen of it.
      send = { lead: [...fightWounds, ...short.foe, ...short.lead], extra: [], shown: short.shown };
      seenTold = [...short.lead, ...short.foe];
      // No edge against a body: there is nothing left to fight.
      // 1.86.0: asked once the read is out (below), so a player never waits on the GM for the best roll there is.
      if (glimpse.band === "secret" && !L.isBody(actor)) edgeAsk = { character, tokenDoc, combat, foeName: L.cardName(subject, entry), foeKey: subject.key };
      // 1.54.0: Hunters gives the reader +1d4 on their next attack against it, by itself.
      else if (glimpse.band === "learned" && !L.isBody(actor)) send.extra.push(...(await grantSharp({ character, tokenDoc, combat, foeName: L.cardName(subject, entry), foeKey: subject.key })));
    }
    // 1.47.0: who tells it rides the lines the card shows, however they were cut.
    if (lead?.toldBy && Array.isArray(send.lead) && !Object.hasOwn(send.lead, "toldBy")) Object.defineProperty(send.lead, "toldBy", { value: lead.toldBy });
    // Announced for other modules (the Grand Bazaar tells what a body gives),
    // whose lines join the card and the slip after this module's own.
    const lines = sizeUpHeard({ actor, tokenDoc, character, row, band: glimpse.band ?? null });
    lines.push(...misNote);
    // What the read teaches of its factions (0.54.0): a line after the lore, before other modules' own.
    const learning = !personaName && L.factionRollsOn?.() ? L.factionLearning(L.getRecord(), subject.key, glimpse.band, { viewerId: row.userId }) : null;
    if (learning) lines.unshift(...L.factionLearnHtml(L.getRecord(), subject.key, learning, { t, name: shownName, viewerId: row.userId }));
    const privateTo = L.privateRecipient({ mode: "roller", on: !!L.setting("privateKnowledge"), userIds: [row.userId], gmIds: (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id) });
    if (Object.keys(glimpse.texts).length) {
      // Said as the reader says it (25A, 27B): only the card; the record and The Lore keep the plain lines.
      // A named person out of a fight is told as talk about a person, by the place or faction the reader knows them by (0.112.0, 30A, 30B).
      const people = L.isPeopleRead(subject, { inFight: !!combat, body: L.isBody(actor) }) && !personaName;
      const voice = people ? L.peopleVoice(L.getRecord(), subject.key, { viewerId: row.userId ?? null, band: L.BANDS.filter((b) => glimpse.texts[b]?.length).at(-1), placeOf }) : null;
      const shown = L.sayClues(send.shown ?? glimpse.texts, { total, dcs, skill: people ? "people" : row.skill, seed: subject.key, t, first: people ? (level) => L.peopleVoiceLead(voice, level, { t, seed: subject.key }) : null });
      const chase = chaseHit.length ? [`<p class="lk-chase"><i class="fa-solid fa-thumbtack"></i> ${L.escape(t("LOREKEEPER.Chase.First", { names: chaseHit.join(", ") }))}</p>`] : [];
      await L.sendReveal({ row, subject, texts: glimpse.texts, skill: row.skill, voice: people ? "people" : null, mode: "roller", userIds: [row.userId], sourceUuid, intro, lead: send.lead, extra: send.extra, plain: true, tiers, shown, notes: [...chase, ...L.clueNoteLines(clue, entry, row.userId), ...lines], partial: clue?.partial ?? null, totals: clue?.totals ?? null, look: head });
    } else {
      // Nothing new to tell (29A): how it stands right now, so a read is never a blank card.
      if (glimpse.band && !fightWounds.length) { const now = liveNow(actor, tokenDoc); if (now) send.extra = [now, ...send.extra]; }
      await L.sendLook({ subject, intro, skill: row.skill, userIds: [row.userId], lead: send.lead, extra: send.extra, plain: true, tiers, notes: lines, privateTo: learning && (learning.memberships.length || learning.feud) ? privateTo : null, look: head });
    }
    // 1.86.0: the edge is asked now, and told on a card of its own when the GM gives one.
    if (edgeAsk) grantEdge(edgeAsk).then((given) => (given.length ? L.sendLook({ subject, intro: given.join(" "), skill: row.skill, userIds: [row.userId], bare: true, withHeld: false, link: false }) : null)).catch((err) => warn("edge", err));
    // A moment at the table: the creature's token rings in the tier's colour, for the reader and the GM alone.
    L.sendPulse({ tokenId: tokenDoc.id, sceneId: tokenDoc.parent?.id ?? scene?.id ?? null, band: glimpse.band || "none", userIds: [row.userId], fromId: readerToken(tokenDoc, character), clue: clueGained(entry, subject.key, row.userId) });
    // What was seen and learned of how to fight it is kept on the creature's page in The Lore; the edge is a moment, not knowledge.
    // What it taught of fighting it rides the combat tracker for the rest of the fight (0.97.0).
    const tags = combat && foe.length && L.getRecord().subjects[subject.key] ? L.foeTags(actor, { labels: fightLabels(), t, band: glimpse.band, facts }) : [];
    const stampNow = L.stampDate();
    // What the read taught kept in the same save as the read itself (review, 0.54.0); since 0.175.0 (audit) all a read keeps is one
    // change of the record and one save (it was up to five), and The Lore is written once after it.
    let seenKept = false;
    await L.serial(async () => {
      let rec = taught(subject.key, learning, privateTo);
      if (seenTold.length && rec.subjects?.[subject.key]) { rec = L.addSeen(rec, subject.key, seenTold, { privateTo }); seenKept = true; }
      if (tags.length) rec = L.stampFightNotes(rec, subject.key, { combatId: combat.id, tags, by: character.name, privateTo, band: glimpse.band ?? null });
      if (combat) {
        rec = L.addBefellEntry(rec, subject, { text: t("LOREKEEPER.Fight.Befell", { character: character.name, foe: L.cardName(subject, entry) }), at: stampNow.at, gameDate: stampNow.gameDate, by: game.user?.id ?? null });
        rec = L.stampRead(rec, subject.key, characterKey, combat.id);
      }
      await L.saveRecord(L.stampSizeUp(rec, subject.key, characterKey, new Date().toISOString(), "combat"));
    });
    if (seenKept || combat) { try { await L.syncSubject(L.getRecord(), subject.key); } catch (err) { warn("could not write The Lore", err); } }
    L.rememberSizeUp?.(L.sizeUpMemory, { actorId: character.id, skill: row.skill, flag, earned: body && glimpse.band === "common" ? null : glimpse.band, at: Date.now() });
    // The row stays on the card: the GM may still whisper more or write a ruling.
    return true;
  };

  /** The fight this token stands in, when one is under way. */
  const fightOf = (tokenDoc) => {
    const combats = [game.combat, ...(game.combats?.contents ?? [])].filter(Boolean);
    return combats.find((c) => c.started !== false && (c.combatants?.contents ?? c.combatants ?? []).some?.((cb) => cb.tokenId === tokenDoc.id)) ?? null;
  };
  /** Whether a fight has started on this scene (or one that belongs to every scene). */
  const fightHere = () => [game.combat, ...(game.combats?.contents ?? [])].some((c) => c && c.started !== false && (!c.scene || (c.scene.id ?? c.scene) === globalThis.canvas?.scene?.id));
  /** How many reads a character has in one fight; 0 is no limit. */
  L.fightCap = () => Math.max(0, Math.round(Number(L.setting("sizeUpsPerFight") ?? 2) || 0));
  /** How many different characters may size up in one fight (0.167.0); 0 is no limit. */
  L.fightPeopleCap = () => Math.max(0, Math.round(Number(L.setting("sizeUpPeoplePerFight") ?? 0) || 0));
  /** What a character turned away by the party limit is told: who already read this fight. */
  L.fightPeopleText = (combatId, name) => {
    const names = L.fightReadersOf(L.getRecord(), combatId).map((k) => game.actors?.get?.(String(k).replace(/^Actor\./, ""))?.name).filter(Boolean);
    const list = names.length ? (globalThis.Intl?.ListFormat ? new Intl.ListFormat(game.i18n?.lang ?? "en", { type: "conjunction" }).format(names) : names.join(", ")) : "";
    return list ? t("LOREKEEPER.Fight.PeopleFull", { character: name, names: list, n: names.length }) : t("LOREKEEPER.Fight.PeopleFullBare", { character: name });
  };
  /** The mood the GM gave this token for the scene (28A), else null. */
  const moodOf = (tokenDoc) => { const m = (tokenDoc?.flags ?? tokenDoc?._source?.flags)?.[L.ID]?.mood; return L.MOODS.includes(m) ? m : null; };
  L.moodOf = moodOf;
  /** What the GM said this token wants from the party this scene (31A), else null. */
  const intentOf = (tokenDoc) => { const m = (tokenDoc?.flags ?? tokenDoc?._source?.flags)?.[L.ID]?.intent; return L.INTENTS.includes(m) ? m : null; };
  L.intentOf = intentOf;
  /**
   * What is true of a face right now (0.162.0), for L.composeRead: its wounds, the mood the GM set, whether the scene is dark, the
   * people standing within 30 feet (never the party, a hidden token or a body), the words their page and details tie them to
   * others by, and how they stand toward the party.
   */
  L.MOMENT_FEET = 30;
  L.momentNow = (tokenDoc, { sections = {}, aspects = null, entry = null } = {}) => {
    const scene = tokenDoc?.parent ?? null;
    const dark = Number(scene?.environment?.darknessLevel ?? scene?.darkness ?? 0);
    const size = Number(scene?.grid?.size ?? 100) || 100, per = Number(scene?.grid?.distance ?? 5) || 5;
    const at = { x: Number(tokenDoc?.x ?? 0) + (Number(tokenDoc?.width ?? 1) * size) / 2, y: Number(tokenDoc?.y ?? 0) + (Number(tokenDoc?.height ?? 1) * size) / 2 };
    // Never themselves (found live, 1.20.0: a second token of the same face read as someone they care for standing near).
    const others = (scene?.tokens?.contents ?? []).filter((d) => d.id !== tokenDoc?.id && !(d.actorId && d.actorId === tokenDoc?.actorId) && L.normName(d.name) !== L.normName(tokenDoc?.name) && !d.hidden && d.actor && !d.actor.hasPlayerOwner && !L.isBody?.(d.actor) && L.sheetPerson(d.actor))
      .filter((d) => { const x = Number(d.x) + (Number(d.width ?? 1) * size) / 2, y = Number(d.y) + (Number(d.height ?? 1) * size) / 2; return (Math.hypot(x - at.x, y - at.y) / size) * per <= L.MOMENT_FEET; })
      .map((d) => ({ name: d.name }));
    const ties = [sections?.Relationships, sections?.Persona, sections?.Motivations, aspects?.loves, aspects?.worries].filter(Boolean).join(" ");
    // A body lying within the same reach, the scene's weather, and what they remember of the party (0.163.0).
    const near = (d) => { const x = Number(d.x) + (Number(d.width ?? 1) * size) / 2, y = Number(d.y) + (Number(d.height ?? 1) * size) / 2; return (Math.hypot(x - at.x, y - at.y) / size) * per <= L.MOMENT_FEET; };
    const body = (scene?.tokens?.contents ?? []).some((d) => d.id !== tokenDoc?.id && !d.hidden && d.actor && L.isBody?.(d.actor) && near(d));
    // What ails them (0.180.0): poisoned, afraid, bound, blind, deaf or down, as the token wears it.
    return L.momentOf({ ail: L.ailOf(tokenDoc?.actor), hurt: L.woundStage(tokenDoc?.actor), mood: moodOf(tokenDoc), night: dark >= 0.5, others, ties, toward: entry ? L.standingWord(entry.standing) : null,
      memory: L.memoryNow(tokenDoc), weather: scene?.weather ?? null, body });
  };
  /** Where a face's memory of the party is kept: a named face's on the record, between scenes; a persona's or a plain token's on its token. */
  const memoryHome = (tokenDoc) => {
    const p = L.personaOf?.(tokenDoc);
    if (p?.face) return { home: "record", key: p.face };
    if (p) return { home: "token", key: null };
    const key = L.subjectFromToken?.(tokenDoc)?.key ?? null, e = key ? L.getRecord().subjects?.[key] : null;
    return e && !L.genericName?.(e.name) ? { home: "record", key } : { home: "token", key: null };
  };
  /** The GM's marks of what the party did to this face, oldest first. */
  L.memoryMarks = (tokenDoc) => {
    const h = memoryHome(tokenDoc);
    const list = h.home === "record" ? L.getRecord().subjects?.[h.key]?.memory : (tokenDoc?.flags ?? tokenDoc?._source?.flags)?.[L.ID]?.memory;
    return Array.isArray(list) ? list : [];
  };
  /** What this face remembers of the party right now: the newest mark, else how its standing lately moved. */
  L.memoryNow = (tokenDoc) => {
    if (!tokenDoc) return null;
    const h = memoryHome(tokenDoc);
    return L.memoryOf({ marks: L.memoryMarks(tokenDoc), standingLog: h.home === "record" ? L.getRecord().subjects?.[h.key]?.standingLog ?? [] : [], now: Date.now() });
  };
  /** The GM marks what the party did to them, or clears it (kind null). The last six are kept. */
  L.markMemory = async (tokenDoc, kind = null) => {
    if (!game.user?.isGM || !tokenDoc) return false;
    const h = memoryHome(tokenDoc);
    const next = L.MEMORIES.includes(kind) ? [...L.memoryMarks(tokenDoc), { kind, at: new Date().toISOString() }].slice(-6) : [];
    if (h.home === "record") await L.serial(async () => { const rec = structuredClone(L.getRecord()); if (rec.subjects?.[h.key]) { if (next.length) rec.subjects[h.key].memory = next; else delete rec.subjects[h.key].memory; await L.saveRecord(rec); } });
    else if (next.length) await tokenDoc.setFlag(L.ID, "memory", next);
    else await tokenDoc.unsetFlag(L.ID, "memory");
    return true;
  };
  /**
   * A person's nerve in a fight right now (0.163.0): their wounds and mood, who of their side is up or down, how many of the
   * other side stand, and someone they look to: a face their page names, else the strongest of their side if stronger than they.
   */
  L.fightNerveNow = (tokenDoc, combat, { sections = {}, aspects = null } = {}) => {
    const actor = tokenDoc?.actor;
    if (!actor || !combat || L.isBody?.(actor)) return { nerve: null, other: "" };
    const scene = tokenDoc.parent, crOf = (a) => Number(a?.system?.details?.cr ?? 0) || 0;
    const down = (cb, a) => !!cb.defeated || L.isBody?.(a) || Number(a?.system?.attributes?.hp?.value ?? 1) <= 0;
    let alliesUp = 0, alliesDown = 0, foesUp = 0, strongest = null;
    for (const cb of combat.combatants?.contents ?? combat.combatants ?? []) {
      const d = scene?.tokens?.get?.(cb.tokenId), a = d?.actor ?? cb.actor;
      if (!d || !a || d.id === tokenDoc.id) continue;
      const ally = !a.hasPlayerOwner && Number(d.disposition) === Number(tokenDoc.disposition);
      if (ally) { if (down(cb, a)) alliesDown += 1; else { alliesUp += 1; if (!d.hidden && crOf(a) > crOf(actor) && crOf(a) > crOf(strongest?.actor)) strongest = d; } }
      else if (!down(cb, a) && (a.hasPlayerOwner || Number(d.disposition) === -Number(tokenDoc.disposition))) foesUp += 1;
    }
    const tie = L.momentNow(tokenDoc, { sections, aspects }).other;
    const tieUp = tie ? (scene?.tokens?.contents ?? []).some((d) => d.name === tie && !L.isBody?.(d.actor)) : false;
    const leader = tieUp ? tie : strongest?.name ?? null;
    const shown = leader && L.roomPlainName?.(leader) ? `the ${String(leader).toLowerCase()}` : leader ?? "";
    return { nerve: L.fightNerve({ stage: L.woundStage(actor), mood: moodOf(tokenDoc), alliesUp, alliesDown, foesUp, leader }), other: shown };
  };
  /** The place the party knows a face by, as the Web has it: the GM's, else where they were first met, never the starting scene. */
  const placeOf = (e) => { const first = e?.met?.first ?? null; return String(e?.place ?? "").trim() || (first && !L.isStockScene?.({ scene: first.scene, sceneId: first.sceneId }) ? L.placeName?.(first.scene) ?? "" : ""); };
  /** How it stands right now (29A), in this game's condition names. */
  const liveNow = (actor, tokenDoc) => L.liveState(actor, { mood: moodOf(tokenDoc), conditions: fightLabels().conditions, t });
  const fightLabels = () => ({ damage: table(CONFIG.DND5E?.damageTypes), conditions: table(CONFIG.DND5E?.conditionTypes), abilities: table(CONFIG.DND5E?.abilities) });

  /**
   * The edge at Secret: the GM chooses the roller's next attack against the
   * foe at advantage, every PC's next attack this round, or none. Granted as
   * a one-round effect through midi-qol's conditional flag; without midi-qol
   * the whisper tells the player to claim it from the GM.
   */
  const grantEdge = async ({ character, tokenDoc, combat, foeName, foeKey }) => {
    let choice = "none";
    try {
      choice = await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.Fight.EdgeTitle") }, content: `<p>${L.escape(t("LOREKEEPER.Fight.EdgeAsk", { character: character.name, foe: foeName }))}</p>`,
        buttons: [{ action: "yours", label: t("LOREKEEPER.Fight.EdgeYours"), icon: "fa-solid fa-crosshairs" }, { action: "shared", label: t("LOREKEEPER.Fight.EdgeShared"), icon: "fa-solid fa-users" }, { action: "none", label: t("LOREKEEPER.Fight.EdgeNone") }], rejectClose: false }) ?? "none";
    } catch (err) { warn("edge dialog", err); }
    if (choice !== "yours" && choice !== "shared") return [];
    const party = choice === "yours" ? [character] : [...new Set((combat.combatants?.contents ?? combat.combatants ?? []).map((cb) => cb.actor).filter((a) => a?.type === "character"))];
    const effect = L.edgeEffect({ foeName, foeKey, tokenUuid: tokenDoc.uuid, combatId: combat.id, img: tokenDoc.texture?.src ?? null, t });
    for (const actor of party) { try { await actor.createEmbeddedDocuments("ActiveEffect", [effect]); } catch (err) { warn(`could not grant the edge to ${actor.name}`, err); } }
    const lines = [t(choice === "yours" ? "LOREKEEPER.Fight.EdgeYoursLine" : "LOREKEEPER.Fight.EdgeSharedLine", { foe: foeName })];
    return lines;
  };

  /**
   * 1.54.0, the Hunters edge: +1d4 on the reader's next attack against the foe, put on the reader with no question. It ends at
   * the end of the reader's next turn (L.misjudgedUntil on the reader's own token), and an older one against the same foe goes.
   */
  const grantSharp = async ({ character, tokenDoc, combat, foeName, foeKey }) => {
    const own = (combat?.combatants?.contents ?? []).find((cb) => cb.actor?.id === character.id);
    const until = L.misjudgedUntil(combat, own?.tokenId ?? own?.token?.id ?? null);
    const old = (character.effects?.contents ?? []).filter((e) => L.sharpOf(e)?.tokenUuid === tokenDoc.uuid).map((e) => e.id);
    try {
      if (old.length) await character.deleteEmbeddedDocuments("ActiveEffect", old);
      await character.createEmbeddedDocuments("ActiveEffect", [L.sharpEffect({ foeName, foeKey, tokenUuid: tokenDoc.uuid, combat, until, img: tokenDoc.texture?.src ?? null, t })]);
    } catch (err) { warn(`could not give ${character.name} the Hunters edge`, err); return []; }
    return [t("LOREKEEPER.Fight.SharpLine", { foe: foeName, die: L.SHARP_DIE })];
  };

  /** An attack landed on the foe: the attacker's edge against it is spent. The active GM alone deletes. */
  L.spendEdges = async (workflow) => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return;
    const actor = workflow?.actor;
    const targets = [...(workflow?.targets ?? [])].map((tk) => tk?.document?.uuid ?? tk?.uuid).filter(Boolean);
    for (const effect of actor?.effects?.contents ?? []) if (L.edgeSpent(effect, targets)) { try { await effect.delete(); } catch (err) { warn("edge", err); } }
  };

  // ---- Ask around ----
  /** The player's side: roll Investigation or Persuasion about a name, flagged, and let the GM's client answer. */
  L.askAround = async ({ skill, name }) => {
    const character = pickCharacter();
    if (!character) return ui.notifications?.warn?.(t("LOREKEEPER.Ask.NoCharacter"));
    // A name no one here knows is answered at once on the asker's own screen, with no roll at the table (0.47.1).
    // The current chapter breaks a shared name, as the GM's answer does (review, 0.48.0).
    const known = L.resolveAsk(L.getRecord(), name, { chapter: L.currentChapter?.() ?? "", viewerId: game.user?.id });
    if (!game.user?.isGM && !known) {
      let creature = null;
      try { creature = await L.creatureEntryNow(name); } catch { /* no book */ }
      if (!creature) return ui.notifications?.info?.(t("LOREKEEPER.Ask.Unknown", { name }));
    }
    // So is an ask that can bring nothing: asked today already, or the town is told out (0.48.0). The roll used to be spent first.
    if (known) {
      const record = L.getRecord();
      const no = L.askNoRoll(record, known, { viewerId: game.user?.id ?? null, characterKey: `Actor.${character.id}`, now: Date.now() });
      if (no) return ui.notifications?.info?.(t(no === "fresh" ? "LOREKEEPER.Ask.Fresh" : "LOREKEEPER.Ask.NothingMore", { character: character.name, name: record.subjects[known]?.name ?? name }));
    }
    // 0.127.0 (review): only the GM's client answers, so with no GM there nothing is rolled and the player is told why.
    if (L.noGMHere("LOREKEEPER.NoGM.Roll")) return null;
    const flag = { askAround: { name, characterId: character.id } };
    return character.rollSkill({ skill: L.ASK_SKILLS.includes(skill) ? skill : "inv" }, { configure: false }, { data: { flags: { [L.ID]: flag } } });
  };

  /** The GM's side: a flagged ask becomes the Common band (or more) of the face the town knows by that name. */
  L.answerAsk = async (message) => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return false;
    const flag = L.readAsk(message);
    if (!flag?.name) return false;
    const skill = L.dnd5eMessage(message).skill ?? "inv";
    const total = Number(message.rolls?.[0]?.total);
    const userId = message.author?.id ?? null;
    if (!Number.isFinite(total) || !userId) return false;
    const character = game.actors?.get?.(flag.characterId) ?? null;
    const roller = game.users?.get?.(userId) ?? { id: userId };
    if (!character || character.type !== "character" || !(character.testUserPermission?.(roller, "OWNER") ?? character.ownership?.[userId] >= 3)) return false;
    const whisperTo = (content) => ChatMessage.create({ content: `<div class="lk-whisper"><p class="lk-opener">${L.escape(content)}</p></div>`, speaker: L.speaker(), whisper: [...new Set([userId, ...(game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id)])], flags: { [L.ID]: { ask: true } } }).catch((err) => warn("ask", err));
    const record = L.getRecord();
    let key = L.resolveAsk(record, flag.name, { chapter: L.currentChapter?.() ?? "", viewerId: userId });
    // A mystery is a name the town does not know.
    const mysteries = L.setting("mysteries") ?? [];
    if (key) { const a = key.startsWith("Actor.") ? game.actors?.get?.(key.slice(6)) : null; if (L.isMystery({ actor: a ?? { name: record.subjects[key]?.mask?.realName || record.subjects[key]?.name, flags: {} } }, mysteries)) { await whisperTo(t("LOREKEEPER.Ask.Unknown", { name: flag.name })); return true; } }
    if (!key && L.isMystery({ actor: { name: flag.name, flags: {} } }, mysteries)) { await whisperTo(t("LOREKEEPER.Ask.Unknown", { name: flag.name })); return true; }
    if (!key) {
      // Not a face the town knows: a creature the monster book knows gets its Common band, the folk's own talk, with nothing written.
      const entry = await L.creatureEntryNow(flag.name);
      if (entry) {
        const band = L.askBand({ total, skill, dcs: L.dcsSetting() });
        if (band && entry.lore.common.length) { try { await ChatMessage.create({ content: `<div class="lk-whisper"><p class="lk-opener">${L.escape(t("LOREKEEPER.Ask.Creature", { name: entry.name }))}</p>${entry.lore.common.map((l) => `<p>${L.escape(l)}</p>`).join("")}</div>`, speaker: L.speaker(), whisper: [...new Set([userId, ...(game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id)])], flags: { [L.ID]: { ask: true } } }); } catch (err) { warn("ask", err); } }
        else await whisperTo(t("LOREKEEPER.Ask.Failed", { name: entry.name }));
        return true;
      }
      await whisperTo(t("LOREKEEPER.Ask.Unknown", { name: flag.name })); return true;
    }
    const entry = record.subjects[key];
    const characterKey = `Actor.${character.id}`;
    if (L.askFresh(entry, characterKey, Date.now())) { await whisperTo(t("LOREKEEPER.Ask.Fresh", { character: character.name, name: entry.name })); return true; }
    const real = entry.mask?.realName || entry.name;
    const subject = { key, name: real, kind: entry.kind ?? "People", img: entry.img ?? null, names: [...new Set([real, entry.name, ...(entry.aliases ?? [])])], creatureType: null, hidden: false, uuid: null, distance: null };
    const ruling = L.findRuling(key);
    // The sources are read again after any page change: an ask in that moment waits, or it would find nothing and tell the town out (review).
    if (!L.sourcesReady?.()) await L.loadSourcePages();
    let harvested = { common: [], learned: [], secret: [] }; let parsed = null; let sourceUuid = null;
    // A read that threw found nothing, but that is no proof the town has nothing: it is not told out for it (review, 0.48.0).
    let loreOk = true;
    try {
      if (ruling) { parsed = L.parseRuling(await L.pageHtml(ruling.uuid)); harvested = { ...harvested, ...(parsed?.bands ?? {}) }; sourceUuid = ruling.uuid; }
      else {
        // The first page with lore, as a roll reads it (review, 0.60.0): an empty page of the GM's own is not the answer.
        for (const page of L.matchPages(subject, L.sourcePages()).filter((p) => !L.isHarvestPage({ journalName: p.journalName }) && !L.isSceneOnlyPage(p, subject))) {
          const lore = L.pageLore(page, L.loreHtmlFor(await L.pageHtml(page.uuid), subject), subject);
          if (L.BANDS.some((b) => lore[b].length)) { harvested = { ...harvested, ...lore }; sourceUuid = page.uuid; break; }
        }
      }
    } catch (err) { loreOk = false; warn("ask lore", err); }
    // 0.127.0 (review): a person whose lore is only in the campaign's profile book is talked of too, as Size up reads them; never the monster book (0.9.0).
    if (!ruling && subject.kind !== "Places" && subject.kind !== "Lore") {
      try { await L.readyProfileBook?.(); } catch { /* no book this world */ }
      harvested = L.fillFromBook(harvested, L.profileBookLore?.(L.currentProfileBook?.() ?? null, subject.names));
      // 0.127.0 (review): with the companion module off or too old the book could not be read, so the town is not told out on it.
      if (!L.BANDS.some((b) => harvested[b]?.length) && L.examplesMissingFor?.()) loreOk = false;
    }
    // 0.134.0: the town never repeats what the spoiler check flags (unless you said it is fine).
    harvested = L.spoilerSafeNow?.(key, harvested, { sourceUuid, ruling: !!ruling, rec: record }) ?? harvested;
    // Fame and home ground (0.86.0), as a read of the face.
    const home = L.homeGround(record, key, character.id);
    const band = L.askBand({ total: total + (home?.bonus ?? 0), skill, dcs: parsed?.dcs ?? L.faceDcs(record, key, L.dcsSetting()) });
    let texts = {};
    for (const b of L.bandsToSend(band, L.heldBands(record, key, { viewerId: userId }))) if (harvested[b]?.length) texts[b] = [...harvested[b]];
    // Clues (0.88.0): what the town says comes a clue at a time too.
    const clue = L.clueModeOn() && band && !ruling ? L.cluesFor({ band, total: total + (home?.bonus ?? 0), dcs: parsed?.dcs ?? L.faceDcs(record, key, L.dcsSetting()), harvested, entryBands: entry.bands ?? {}, viewerId: userId }) : null;
    if (clue) texts = clue.texts;
    const row = { userId, actorName: character.name };
    if (Object.keys(texts).length) await L.sendReveal({ row, subject, texts, partial: clue?.partial ?? null, totals: clue?.totals ?? null, how: "ask", notes: L.clueNoteLines(clue, entry, userId), skill: L.SKILLS.includes(skill) ? skill : "his", mode: "roller", userIds: [userId], sourceUuid, intro: `${t("LOREKEEPER.Ask.Intro", { name: entry.name })}${home ? ` ${L.homeLine(record, key, character.id, { character: character.name, viewerId: userId, t })}` : ""}` });
    else if (!band && L.setting("rumours") && L.rumourFor(record, key)) {
      // The roll failed, the town still talks: a line about someone else, passed off as about this one, and marked as rumour so the player knows the worth of it.
      const r = L.rumourFor(record, key);
      try { await ChatMessage.create({ content: `<div class="lk-whisper"><p class="lk-opener">${L.escape(t("LOREKEEPER.Ask.Rumour", { name: entry.name }))}</p><p class="lk-rumour">${L.escape(r.line)}</p><p class="lk-muted">${L.escape(t("LOREKEEPER.Ask.RumourNote"))}</p></div>`, speaker: L.speaker(), whisper: [...new Set([userId, ...(game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id)])], flags: { [L.ID]: { ask: true } } }); } catch (err) { warn("ask", err); }
    }
    else await whisperTo(t(band ? "LOREKEEPER.Ask.NothingMore" : "LOREKEEPER.Ask.Failed", { name: entry.name }));
    await L.addBefell(subject, t("LOREKEEPER.Ask.Befell", { character: character.name, name: entry.name }));
    // The best roll there is found nothing new: the town is told out, so the next ask of the day is answered without a roll (0.48.0).
    const townOut = loreOk && band === L.BANDS.at(-1) && !Object.keys(texts).length;
    const heldNow = L.heldBands(record, key, { viewerId: userId });
    await L.serial(async () => {
      const iso = new Date().toISOString();
      let next = L.stampAsk(L.getRecord(), key, characterKey, iso);
      if (townOut) next = L.stampTownOut(next, key, heldNow, iso);
      await L.saveRecord(next);
    });
    return true;
  };

  // ---- 0.133.0 (research in downtime): asked by socket, allowed on the GM's whisper card, rolled by the player, answered here ----
  const activeGMHere = () => !!game.user?.isGM && !(game.users?.activeGM && !game.users.activeGM.isSelf);
  const gmIds = () => (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
  const owns = (character, userId) => !!character && character.type === "character" && !!(character.testUserPermission?.(game.users?.get?.(userId) ?? { id: userId }, "OWNER") ?? (character.ownership?.[userId] >= 3));
  const skillName = (skill) => CONFIG.DND5E?.skills?.[skill]?.label ?? skill;
  /** The GM's whisper card for a request: who asks, about whom, with which skill, and Allow / Not now. */
  L.researchCardHtml = (req, { name = "", who = "", skill = "" } = {}) => `<div class="lk-whisper lk-research" data-lk-research="${L.escape(req.id)}"><p class="lk-opener">${L.escape(t("LOREKEEPER.Research.Card", { who, name, skill }))}</p>`
    + `<p><button type="button" data-lk-research-allow="${L.escape(req.id)}">${L.escape(t("LOREKEEPER.Research.Allow"))}</button> <button type="button" data-lk-research-refuse="${L.escape(req.id)}">${L.escape(t("LOREKEEPER.Research.NotNow"))}</button></p></div>`;
  const postResearchCard = async (req) => {
    const e = L.getRecord().subjects?.[req.key];
    const who = game.actors?.get?.(req.characterId)?.name || req.byName || game.users?.get?.(req.by)?.name || "";
    try { return await ChatMessage.create({ content: L.researchCardHtml(req, { name: e?.mask?.realName || e?.name || req.key, who, skill: skillName(req.skill) }), speaker: L.speaker(), whisper: gmIds(), flags: { [L.ID]: { researchCard: req.id } } }); } catch (err) { warn("research card", err); return null; }
  };
  const tellPlayer = (userId, text) => ChatMessage.create({ content: `<div class="lk-whisper"><p class="lk-opener">${L.escape(text)}</p></div>`, speaker: L.speaker(), whisper: [...new Set([userId, ...gmIds()].filter(Boolean))], flags: { [L.ID]: { researchNote: true } } }).catch((err) => warn("research", err));
  /** The request kept and its card posted, on the active GM's client. */
  const keepRequest = (spec) => L.serial(async () => {
    const out = L.addResearch(L.getRecord(), spec);
    if (!out.id) return null;
    if (out.already) return out.id;
    await L.saveRecord(out.record);
    await postResearchCard(L.researchById(out.record, out.id));
    return out.id;
  });
  /**
   * A player asks to research a face or place they know with a skill (L.RESEARCH_SKILLS): sent to the active GM, who gets a
   * whisper card. No GM here: a warning, nothing sent (false). The GM's own request is kept at once (its id).
   */
  L.requestResearch = async ({ key, skill } = {}) => {
    const record = L.getRecord();
    const e = record.subjects?.[key];
    if (!e || e.extra || (!game.user?.isGM && !L.mayView(e, game.user?.id ?? null))) { ui.notifications?.warn?.(t("LOREKEEPER.Research.Unknown")); return false; }
    if (!L.RESEARCH_SKILLS.includes(skill)) return false;
    const character = pickCharacter();
    if (!character) { ui.notifications?.warn?.(t("LOREKEEPER.Research.NoCharacter")); return false; }
    const spec = { key, skill, characterId: character.id, at: new Date().toISOString() };
    if (game.user?.isGM) return keepRequest({ ...spec, by: game.user.id, byName: character.name });
    if (!L.researchCanAsk(record, key, game.user?.id ?? null)) { ui.notifications?.info?.(t("LOREKEEPER.Research.Waiting", { name: e.name })); return false; }
    if (L.noGMHere()) return false;
    try { game.socket.emit(`module.${L.ID}`, { type: "researchAsk", ...spec }); } catch (err) { warn("research", err); }
    ui.notifications?.info?.(t("LOREKEEPER.Research.Asked", { name: e.name }));
    return null;
  };
  /** The socket's two legs: a request reaching the active GM, and the GM's word that a player may roll reaching that player. */
  L.onResearchSocket = (data, senderId = null) => {
    if (data?.type === "researchRoll") { if (data.userId && data.userId === game.user?.id) L.rollResearch(data.id).catch((err) => warn("research roll", err)); return; }
    if (data?.type !== "researchAsk" || !activeGMHere()) return;
    // From the one who sent it, whatever it claims; on a face they may see, with a character they own.
    const by = senderId ?? data.by ?? null;
    const e = L.getRecord().subjects?.[data.key];
    const character = game.actors?.get?.(data.characterId) ?? null;
    if (!by || !e || !L.mayView(e, by) || !owns(character, by)) return;
    keepRequest({ key: data.key, skill: data.skill, by, byName: character.name, characterId: character.id, at: data.at }).catch((err) => warn("research", err));
  };
  /** Allow: the request allowed, and the player's client told to roll (it rolls now, or from L.rollResearch once back). */
  L.allowResearchNow = (id) => L.serial(async () => {
    if (!game.user?.isGM) return false;
    const before = L.getRecord(), next = L.setResearchState(before, id, "allowed");
    if (next === before) return false;
    await L.saveRecord(next);
    const req = L.researchById(next, id);
    if (req.by === game.user.id) { L.rollResearch(id).catch((err) => warn("research roll", err)); return true; }
    try { game.socket.emit(`module.${L.ID}`, { type: "researchRoll", id, userId: req.by }); } catch (err) { warn("research", err); }
    await tellPlayer(req.by, t("LOREKEEPER.Research.Allowed", { name: next.subjects?.[req.key]?.name ?? "" }));
    return true;
  });
  /** Not now: the request refused, and the player told. */
  L.refuseResearchNow = (id) => L.serial(async () => {
    if (!game.user?.isGM) return false;
    const before = L.getRecord(), next = L.setResearchState(before, id, "refused");
    if (next === before) return false;
    await L.saveRecord(next);
    const req = L.researchById(next, id);
    await tellPlayer(req.by, t("LOREKEEPER.Research.Refused", { name: next.subjects?.[req.key]?.name ?? "" }));
    return true;
  });
  /** The player's roll for an allowed request of theirs, flagged so the GM's client answers it as research. */
  L.rollResearch = async (id) => {
    const req = L.researchById(L.getRecord(), id);
    if (!req || req.state !== "allowed" || req.by !== game.user?.id) return null;
    const own = game.actors?.get?.(req.characterId);
    const character = own?.isOwner ? own : pickCharacter();
    if (!character) { ui.notifications?.warn?.(t("LOREKEEPER.Research.NoCharacter")); return null; }
    if (L.noGMHere("LOREKEEPER.NoGM.Roll")) return null;
    return character.rollSkill({ skill: req.skill }, { configure: false }, { data: { flags: { [L.ID]: { research: { id: req.id, key: req.key, characterId: character.id } } } } });
  };
  /**
   * The GM's side of a research roll (main.js's createChatMessage, before any other read): only an allowed request, rolled by its
   * own asker with a character they own. The face's lore as any read finds it (L.loreFor: a ruling, its pages, the books, the
   * profile book included), the band the roll earns (the face's natural skill straight, another a band lower, Investigation
   * straight), a clue at a time as Size Up turns them, sent with L.sendReveal so secrets and The Lore follow. The request
   * becomes "rolled" whatever was found.
   */
  L.answerResearch = async (message) => {
    if (!activeGMHere()) return false;
    const flag = L.readResearch(message);
    const req = flag ? L.researchById(L.getRecord(), flag.id) : null;
    const userId = message?.author?.id ?? null;
    const total = Number(message?.rolls?.[0]?.total);
    if (!req || req.state !== "allowed" || req.by !== userId || req.key !== flag.key || !Number.isFinite(total)) return false;
    const character = game.actors?.get?.(flag.characterId) ?? null;
    if (!owns(character, userId)) return false;
    const record = L.getRecord();
    const entry = record.subjects?.[req.key];
    const skill = L.dnd5eMessage(message).skill ?? req.skill;
    let band = null;
    try {
      const subject = L.recordSubject?.(req.key) ?? { key: req.key, name: entry?.mask?.realName || entry?.name, kind: entry?.kind ?? "People", names: [entry?.mask?.realName, entry?.name].filter(Boolean) };
      const got = await L.loreFor(subject);
      const { parsed, sourceUuid, ruling } = got;
      // 0.134.0: research answers by itself, so it leaves out what the spoiler check flags.
      const harvested = L.spoilerSafeNow?.(req.key, got.harvested, { sourceUuid, ruling: !!ruling, rec: record }) ?? got.harvested;
      const home = L.homeGround(record, req.key, character.id);
      const dcs = parsed?.dcs ?? L.faceDcs(record, req.key, L.dcsSetting());
      band = L.earnedBand({ total: total + (home?.bonus ?? 0), skill, natural: skill === "inv" ? "inv" : L.naturalSkill(subject, parsed), dcs }).band;
      let texts = {};
      for (const b of L.bandsToSend(band, L.heldBands(record, req.key, { viewerId: userId }))) if (harvested[b]?.length) texts[b] = [...harvested[b]];
      const clue = L.clueModeOn() && band && !ruling ? L.cluesFor({ band, total: total + (home?.bonus ?? 0), dcs, harvested, entryBands: entry?.bands ?? {}, viewerId: userId }) : null;
      if (clue) texts = clue.texts;
      if (Object.keys(texts).length) await L.sendReveal({ row: { userId, actorName: character.name }, subject, texts, partial: clue?.partial ?? null, totals: clue?.totals ?? null, notes: L.clueNoteLines(clue, entry, userId),
        skill: L.SKILLS.includes(skill) ? skill : "his", mode: "roller", userIds: [userId], sourceUuid, intro: t("LOREKEEPER.Research.Intro", { character: character.name, name: entry?.name ?? "" }) });
      else await tellPlayer(userId, t(band ? "LOREKEEPER.Research.NothingMore" : "LOREKEEPER.Research.Failed", { character: character.name, name: entry?.name ?? "" }));
      await L.addBefell(subject, t("LOREKEEPER.Research.Befell", { character: character.name, name: entry?.name ?? "" }));
    } catch (err) { warn("research", err); }
    await L.serial(async () => { const before = L.getRecord(), next = L.setResearchState(before, req.id, "rolled", { total, band }); if (next !== before) await L.saveRecord(next); });
    return true;
  };
  /** The card's buttons, on a GM's screen: gone once the request is no longer waiting. */
  L.decorateResearch = (message, html) => {
    const id = message?.flags?.[L.ID]?.researchCard;
    if (!id || !html?.querySelector) return;
    const allow = html.querySelector("[data-lk-research-allow]"), refuse = html.querySelector("[data-lk-research-refuse]");
    const waiting = !!game.user?.isGM && L.researchById(L.getRecord(), id)?.state === "asked";
    for (const b of [allow, refuse]) if (b && !waiting) b.disabled = true;
    if (!waiting) return;
    allow?.addEventListener?.("click", () => L.allowResearchNow(id).then(() => { allow.disabled = true; if (refuse) refuse.disabled = true; }));
    refuse?.addEventListener?.("click", () => L.refuseResearchNow(id).then(() => { refuse.disabled = true; if (allow) allow.disabled = true; }));
  };
  // Their own listeners (0.133.0), beside the module's in main.js: the socket's legs, and the card's buttons.
  Hooks.once?.("ready", () => { try { game.socket?.on?.(`module.${L.ID}`, (data, senderId) => L.onResearchSocket(data, senderId)); } catch (err) { warn("research socket", err); } });
  // A read writes itself in (0.150.0): only a new card, once, word by word; an old one reloaded in the log just stands there.
  const inked = new Set();
  L.inkCard = (message, html) => {
    const card = html?.querySelector?.(".lk-whisper"), read = !!message?.flags?.[L.ID]?.glimpse || !!card?.querySelector?.(".lk-tiers, .lk-glimpse");
    if (!read || inked.has(message.id) || Date.now() - (message.timestamp ?? 0) > 4000 || L.setting("moments") === false) return false;
    inked.add(message.id);
    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT), nodes = [];
    while (walker.nextNode()) if (walker.currentNode.textContent.trim()) nodes.push(walker.currentNode);
    const words = nodes.flatMap((n) => n.textContent.split(/(\s+)/).filter((w) => w.trim())).length, step = L.inkStep(words);
    let i = 0;
    for (const node of nodes) {
      const frag = document.createDocumentFragment();
      for (const part of node.textContent.split(/(\s+)/)) {
        if (!part.trim()) { frag.append(part); continue; }
        const span = document.createElement("span"); span.className = "lk-ink-word"; span.style.animationDelay = `${Math.round(i++ * step)}ms`; span.textContent = part; frag.append(span);
      }
      node.replaceWith(frag);
    }
    return true;
  };
  Hooks.on?.("renderChatMessageHTML", (message, html) => { try { L.inkCard(message, html); } catch (err) { warn("ink", err); } });
  Hooks.on?.("renderChatMessageHTML", (message, html) => { try { L.decorateResearch(message, html); } catch (err) { warn("research card", err); } });

  /** A ruling written or a lore page changed: the town may know more, so no face stays told out (review, 0.48.0). The active GM writes. */
  L.forgetTownOut = (page) => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return Promise.resolve(false);
    const journal = page?.parent ?? null;
    // A rehearsal's throwaway page never clears told out; a real page changed during a run still does (review, 0.61.0).
    if (L.rehearsing && (L.isRehearsalThing?.(journal) || L.isRehearsalThing?.(game.actors?.get?.(String(page?.getFlag?.(L.ID, "writtenFor") ?? "").slice(6))))) return Promise.resolve(false);
    if (!journal) return Promise.resolve(false);
    // Read now, before the source cache is emptied for the change.
    // The GM's lore journal, or any journal named in the sources, counts too: its first page is not yet in the cache (review, 0.60.0).
    const lore = journal.id === L.rulingsJournal?.()?.id || (L.sourcePages?.() ?? []).some((p) => String(p.uuid ?? "").startsWith(`${journal.uuid}.`))
      || journal.getFlag?.(L.ID, "ownLore") || (L.setting("sources") ?? []).some((s) => s.type === "journal" && s.id === journal.id);
    if (!lore) return Promise.resolve(false);
    return L.serial(async () => {
      const { record, changed } = L.clearTownOut(L.getRecord());
      if (changed) await L.saveRecord(record);
      return changed;
    });
  };

  // ---- the Size Up feature ----
  /** Size Up used from the sheet: no usage card, the read's own roll card is enough. */
  L.preSizeUpActivity = (activity, usage, dialog, message) => {
    if (!L.isSizeUpItem(activity?.item)) return true;
    // 1.43.0: off their turn in a fight, a player's use stops here, before midi-qol or dnd5e spends the bonus action or the action.
    const actor = activity.item.actor;
    if (actor?.type === "character" && L.sizeUpOffTurn(actor)) { ui.notifications?.info?.(t("LOREKEEPER.Fight.NotYourTurn", { character: actor.name })); return false; }
    if (message) message.create = false;
    return true;
  };
  /** 1.43.0: the fight in which it is not this character's turn, for a player; null for the GM or when they may size up now. */
  L.sizeUpOffTurn = (character) => (game.user?.isGM ? null : L.offTurnFight([game.combat, ...(game.combats?.contents ?? [])].filter(Boolean), character?.id ?? null));
  /**
   * A plain Insight check on one person (1.85.0, the owner): out of a fight it is answered as their tells, as a social Size Up is.
   * The read's flag, or null when the roll is about no one person here. The targets are the ones the roller had when they rolled.
   */
  L.insightFlag = (row) => {
    if (row?.skill !== "ins" || L.setting("insightReads") === false || row.targetIds?.length !== 1 || !row.actorId) return null;
    const scene = game.scenes?.get?.(row.sceneId) ?? game.scenes?.current ?? null;
    const doc = scene?.tokens?.get?.(row.targetIds[0]) ?? null;
    if (!doc || doc.hidden || !L.isNpcActor(doc.actor) || L.isBody(doc.actor) || fightOf(doc)) return null;
    const plain = L.subjectFromToken(doc);
    const subject = L.personSubject(plain, { actor: doc.actor, entry: L.getRecord().subjects?.[plain?.key] ?? null, talkers: L.setting("talkersRead") !== false });
    if (!subject || (subject.kind ?? "People") !== "People") return null;
    return { subjectKey: subject.key, tokenId: doc.id, sceneId: scene.id, characterId: row.actorId, look: "", social: true, mode: "social" };
  };
  /** Size Up used: the item's own character (or NPC, 1.27.0) sizes up the targeted creature; its action use asks Social or Combat. */
  L.onSizeUpActivity = async (activity) => {
    const item = activity?.item;
    if (!L.isSizeUpItem(item)) return false;
    await L.sizeUp(null, { character: item.actor ?? null, fromFeat: true, action: L.isSizeUpAction(activity) });
    return true;
  };

  /**
   * The action's question (1.27.0, the owner's pick 1 A): a card for each kind, saying what it rolls and what it tells; one click
   * picks and rolls. Null when closed. The cards are the dialog's own buttons, so a click answers it.
   */
  L.chooseSizeUpMode = async ({ character, tokenDoc, inFight = false, action = true }) => {
    // 1.86.0: pressed again while it is asking: the question already open comes to the front, never a second one.
    const open = [...(foundry.applications.instances?.values?.() ?? [])].find((a) => a?.options?.classes?.includes?.("lk-mode-dialog"));
    if (open) { open.bringToFront?.(); return null; }
    const subject = L.subjectFromToken(tokenDoc);
    const skillName = (id) => { const k = CONFIG.DND5E?.skills?.[id]?.label; return k ? game.i18n.localize(k) : id; };
    const words = { social: ["LOREKEEPER.SizeAction.social", "LOREKEEPER.SizeAction.socialTells"], combat: ["LOREKEEPER.SizeAction.combat", "LOREKEEPER.SizeAction.combatTells"] };
    const card = (mode) => `<button type="button" class="lk-mode-card" data-action="${mode}"><span class="lk-mode-name">${L.escape(t(words[mode][0]))}</span>`
      + `<span class="lk-mode-skill">${L.escape(skillName(L.sizeUpModeSkill(mode, subject)))}</span><span class="lk-mode-tells">${L.escape(t(words[mode][1]))}</span></button>`;
    const content = `<p class="lk-mode-ask">${L.escape(t("LOREKEEPER.SizeAction.Ask", { character: character?.name ?? "" }))}</p><div class="lk-mode-two">${inFight ? card("combat") + card("social") : card("social") + card("combat")}</div>`
      + (inFight && action ? `<p class="lk-mode-dc">${L.escape(t("LOREKEEPER.SizeAction.Lower", { n: L.ACTION_DC_DROP }))}</p>` : "");
    try {
      return await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.SizeAction.Title", { name: tokenDoc?.name ?? "" }) }, position: { width: 460 }, classes: ["lk-mode-dialog"], content, rejectClose: false,
        buttons: [{ action: "social", label: t("LOREKEEPER.SizeAction.social") }, { action: "combat", label: t("LOREKEEPER.SizeAction.combat") }, { action: "cancel", label: t("LOREKEEPER.SizeAction.Cancel"), default: true }] }).then((r) => (r === "social" || r === "combat" ? r : null));
    } catch (err) { warn("size up mode", err); return null; }
  };

  /**
   * An NPC sizes up (1.27.0): the GM uses the feat on its sheet with someone targeted. Rolled here, told only to the GMs on the
   * plate (pick 2 B): Secret gives an edge on its next attack against them; a miss or a natural 1 leaves it Misjudged, at
   * disadvantage on its next roll against them (1.29.1), until the end of their next turn. Nothing is learned or kept.
   */
  L.npcSizeUp = async (reader, { action = false, mode = null } = {}) => {
    if (!reader?.isOwner) return null;
    const own = reader.token ?? reader.getActiveTokens?.()?.[0]?.document ?? null;
    const aimed = [...(game.user?.targets ?? [])].find((tk) => tk?.document && tk.document.uuid !== own?.uuid && tk.actor && tk.actor.id !== reader.id) ?? null;
    if (!aimed) return ui.notifications?.warn?.(t("LOREKEEPER.NpcRead.NoTarget", { name: reader.name }));
    const tokenDoc = aimed.document;
    const combat = fightOf(tokenDoc) ?? (own ? fightOf(own) : null);
    const inFight = !!combat;
    const subject = L.subjectFromToken(tokenDoc);
    const modeNow = action ? (mode ?? await L.chooseSizeUpMode({ character: reader, tokenDoc, inFight })) : (inFight ? "combat" : "social");
    if (!modeNow) return null;
    const skill = L.sizeUpModeSkill(modeNow, subject);
    const dcs = L.dcsWithFame(L.dcsSetting(), L.actionShift({ action, inFight }));
    const flag = { sizeUp: { npc: true, readerId: reader.id, tokenId: tokenDoc.id, sceneId: tokenDoc.parent?.id ?? null, mode: modeNow, ...(action ? { action: true } : {}) } };
    let rolls = null;
    // The roll is the GM's own, as the card is: the table never sees which hero the NPC was weighing up.
    try { rolls = await reader.rollSkill({ skill, target: dcs.common }, { configure: false }, { rollMode: CONST?.DICE_ROLL_MODES?.PRIVATE ?? "gmroll", data: { flags: { [L.ID]: flag } } }); } catch (err) { warn("npc size up", err); return null; }
    const roll = Array.isArray(rolls) ? rolls[0] : rolls;
    const total = Number(roll?.total);
    if (!roll || !Number.isFinite(total)) return null;
    const d20 = (roll.dice ?? []).find((d) => Number(d?.faces) === 20);
    const kept = d20?.results?.find((r) => r.active !== false && !r.discarded);
    const natural = Number.isFinite(Number(kept?.result)) ? Number(kept.result) : null;
    const band = L.earnedBand({ total, skill, natural: skill, dcs }).band;
    const outcome = L.npcSizeUpOutcome({ band, natural });
    const img = own?.texture?.src ?? reader.img ?? null;
    if (outcome === "misjudged") {
      try { await reader.createEmbeddedDocuments("ActiveEffect", [L.misjudgedEffect({ foeName: tokenDoc.name, tokenUuid: tokenDoc.uuid, foeKey: subject?.key ?? null, combat, until: L.misjudgedUntil(combat, tokenDoc.id), img: tokenDoc.texture?.src ?? null, t })]); } catch (err) { warn(`could not mark ${reader.name} misjudged`, err); }
    } else if (outcome === "edge") {
      const edge = L.edgeEffect({ foeName: tokenDoc.name, foeKey: subject?.key ?? null, tokenUuid: tokenDoc.uuid, combatId: combat?.id ?? null, img: tokenDoc.texture?.src ?? null, t });
      if (!combat) edge.duration = { seconds: L.MISJUDGED_SECONDS };
      try { await reader.createEmbeddedDocuments("ActiveEffect", [edge]); } catch (err) { warn(`could not give ${reader.name} the edge`, err); }
    }
    const skillName = (() => { const k = CONFIG.DND5E?.skills?.[skill]?.label; return k ? game.i18n.localize(k) : skill; })();
    const content = L.npcReadHtml({ reader: own?.name ?? reader.name, img, target: tokenDoc.name, skill: skillName, total, natural, band, outcome, dcs, action, inFight, t });
    const gmIds = (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
    try { await ChatMessage.create({ content, speaker: L.speaker(), whisper: gmIds, flags: { [L.ID]: { npcRead: { outcome, readerId: reader.id, tokenUuid: tokenDoc.uuid } } } }); } catch (err) { warn("npc size up card", err); }
    return { total, natural, band, outcome };
  };

  /**
   * Misjudged at work (1.27.0), on the roller's own client: dnd5e asks every check, attack and save first (dnd5e.preRollD20Test);
   * one that takes it gets disadvantage, and the effect goes once the roll is set (dnd5e.postD20TestRollConfiguration), so a roll
   * closed unrolled keeps it. One past its minute goes without a word.
   */
  const misjudgedActor = (config) => { const s = config?.subject; return s?.documentName === "Actor" ? s : s?.actor ?? s?.parent?.actor ?? null; };
  const lapsed = (effect) => {
    const m = L.misjudgedOf(effect);
    if (m?.until) return L.misjudgedLapsed(m, game.combats?.get?.(m.until.combatId) ?? null);
    const left = effect?.duration?.remaining; return typeof left === "number" && Number.isFinite(left) && left <= 0;
  };
  /** The GM clears the fight's Misjudged marks once past the end of that turn, or with the fight over (1.29.1), so none lingers on a sheet. */
  L.sweepMisjudged = (combat, { over = false } = {}) => {
    if (!game.user?.isGM || !combat) return;
    for (const c of combat.combatants?.contents ?? []) {
      const marks = (c.actor?.effects?.contents ?? []).filter((e) => { const m = L.misjudgedOf(e); return m?.until?.combatId === combat.id && (over || L.misjudgedLapsed(m, combat)); });
      if (marks.length) c.actor.deleteEmbeddedDocuments("ActiveEffect", marks.map((e) => e.id)).catch((err) => warn("misjudged sweep", err));
    }
  };
  L.onMisjudgedRoll = (config, dialog = null) => {
    const actor = misjudgedActor(config);
    if (!actor?.isOwner) return;
    const marks = (actor.effects?.contents ?? []).filter((e) => !e.disabled && L.misjudgedOf(e));
    if (!marks.length) return;
    for (const e of marks.filter(lapsed)) e.delete().catch((err) => warn("misjudged", err));
    const live = marks.filter((e) => !lapsed(e));
    const targets = [...(game.user?.targets ?? [])].map((tk) => tk?.document?.uuid).filter(Boolean);
    const card = config?.event?.target?.closest?.("[data-message-id]")?.dataset?.messageId;
    const sp = card ? game.messages?.get?.(card)?.speaker : null;
    const source = sp?.scene && sp?.token ? `Scene.${sp.scene}.Token.${sp.token}` : null;
    const c = game.combat;
    const turn = c?.started ? (c.combatant?.token?.uuid ?? null) : null;
    const kinds = config?.hookNames ?? [];
    const hit = live.find((e) => L.misjudgedTakes(L.misjudgedOf(e), { kinds, targets, source, turn }));
    if (!hit) return;
    L.misjudgedApply(config, dialog, CONFIG.Dice?.D20Roll?.ADV_MODE);
    (config.lkMisjudged ??= []).push(hit.id);
  };
  /** A Hunters edge past its end (its fight moved past the reader's next turn, or its minute gone). */
  const sharpLapsed = (effect) => {
    const s = L.sharpOf(effect);
    if (s?.until) return L.misjudgedLapsed(s, game.combats?.get?.(s.until.combatId) ?? null);
    const left = effect?.duration?.remaining; return typeof left === "number" && Number.isFinite(left) && left <= 0;
  };
  /** 1.54.0: the GM clears the fight's Hunters edges once lapsed, or with the fight over, as Misjudged's marks. */
  L.sweepSharp = (combat, { over = false } = {}) => {
    if (!game.user?.isGM || !combat) return;
    for (const c of combat.combatants?.contents ?? []) {
      const marks = (c.actor?.effects?.contents ?? []).filter((e) => { const s = L.sharpOf(e); return s?.until?.combatId === combat.id && (over || L.misjudgedLapsed(s, combat)); });
      if (marks.length) c.actor.deleteEmbeddedDocuments("ActiveEffect", marks.map((e) => e.id)).catch((err) => warn("hunters edge sweep", err));
    }
  };
  /** 1.54.0: on the roller's client, an attack with the foe targeted gets the die; the edge goes once the roll is set. */
  L.onSharpRoll = (config) => {
    const actor = misjudgedActor(config);
    if (!actor?.isOwner) return;
    const marks = (actor.effects?.contents ?? []).filter((e) => !e.disabled && L.sharpOf(e));
    if (!marks.length) return;
    for (const e of marks.filter(sharpLapsed)) e.delete().catch((err) => warn("hunters edge", err));
    const targets = [...(game.user?.targets ?? [])].map((tk) => tk?.document?.uuid).filter(Boolean);
    const hit = marks.filter((e) => !sharpLapsed(e)).find((e) => L.sharpTakes(L.sharpOf(e), { kinds: config?.hookNames ?? [], targets }));
    if (!hit || !L.sharpApply(config)) return;
    (config.lkSharp ??= []).push(hit.id);
  };
  L.onSharpRolled = (rolls, config) => {
    const ids = config?.lkSharp;
    if (!ids?.length) return;
    const actor = misjudgedActor(config);
    delete config.lkSharp;
    for (const id of ids) { const e = actor?.effects?.get?.(id); if (e) e.delete().catch((err) => warn("hunters edge", err)); }
  };
  L.onMisjudgedRolled = (rolls, config) => {
    const ids = config?.lkMisjudged;
    if (!ids?.length) return;
    const actor = misjudgedActor(config);
    delete config.lkMisjudged;
    for (const id of ids) { const e = actor?.effects?.get?.(id); if (e) e.delete().catch((err) => warn("misjudged", err)); }
  };
  /**
   * The GM gives Size Up to every player character who lacks it, and (asked first, 0.173.0) makes any Size Up still costing an
   * action a bonus action, the old cost kept on the item.
   */
  L.giveSizeUp = async ({ confirm = null } = {}) => {
    if (!game.user?.isGM) return [];
    const who = L.needsSizeUp(game.actors?.contents ?? []);
    for (const actor of who) { try { await actor.createEmbeddedDocuments("Item", [L.sizeUpItemData({ t })]); } catch (err) { warn(`could not give Size Up to ${actor.name}`, err); } }
    // 1.37.0: the button gives it back where it was taken off, and from then on it is given by itself there again.
    for (const actor of who) if (actor.flags?.[L.ID]?.sizeUpOff) { try { await actor.unsetFlag(L.ID, "sizeUpOff"); } catch (err) { warn("size up taken off", err); } }
    ui.notifications?.info?.(t("LOREKEEPER.Feature.Given", { count: who.length, names: who.map((a) => a.name).join(", ") || "-" }));
    const stale = L.staleSizeUps(game.actors?.contents ?? [], { t });
    if (stale.length) {
      const names = stale.map((s) => s.actor.name).join(", ");
      const yes = confirm ? await confirm(stale) : await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.SizeBonus.MakeTitle") }, rejectClose: false,
        content: `<p>${L.escape(t("LOREKEEPER.SizeBonus.MakeAsk", { count: stale.length, names }))}</p>` });
      if (yes) {
        const done = [];
        for (const { actor, updates } of stale) { try { await actor.updateEmbeddedDocuments("Item", updates); done.push(actor.name); } catch (err) { warn(`could not change Size Up on ${actor.name}`, err); } }
        ui.notifications?.info?.(t("LOREKEEPER.SizeBonus.Made", { count: done.length, names: done.join(", ") || "-" }));
      }
    }
    // 1.27.0: every Size Up already on a sheet, PC or NPC, gains its action use (asked first); and one waits in Items, to drag
    // onto any sheet, an NPC's too.
    const noAction = L.sizeUpsWithoutAction(game.actors?.contents ?? [], { t });
    if (noAction.length) {
      const names = noAction.map((s) => s.actor.name).join(", ");
      const yes = confirm ? await confirm(noAction) : await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.SizeAction.AddTitle") }, rejectClose: false,
        content: `<p>${L.escape(t("LOREKEEPER.SizeAction.AddAsk", { count: noAction.length, names }))}</p>` });
      if (yes) {
        const done = [];
        for (const { actor, updates } of noAction) { try { await actor.updateEmbeddedDocuments("Item", updates); done.push(actor.name); } catch (err) { warn(`could not add the action to ${actor.name}'s Size Up`, err); } }
        ui.notifications?.info?.(t("LOREKEEPER.SizeAction.Added", { count: done.length, names: done.join(", ") || "-" }));
      }
    }
    // 1.29.1: the owner's art on every Size Up still wearing the old yellow target. Only our own default picture is swapped, so no ask.
    // The use names and our own older description come up to date the same way (only our own wording is touched).
    for (const { actor, updates } of L.sizeUpsWithOldIcon(game.actors?.contents ?? [], { t })) { try { await actor.updateEmbeddedDocuments("Item", updates); } catch (err) { warn(`could not bring ${actor.name}'s Size Up up to date`, err); } }
    await L.sizeUpInItems().catch((err) => warn("size up in items", err));
    return who;
  };
  /**
   * Size Up by itself (1.37.0): the active GM gives it to every player character who lacks it, as a character is made, handed to a
   * player or the world opens. One taken off a sheet stays off (L.onSizeUpDeleted). The setting sizeUpAuto turns it off.
   */
  const giving = new Set();
  let autoWait = null;
  L.autoSizeUpNow = async () => {
    if (!activeGMHere() || L.setting("sizeUpAuto") === false) return [];
    const who = L.autoSizeUpWho(game.actors?.contents ?? []).filter((a) => !giving.has(a.id));
    const done = [];
    for (const actor of who) {
      giving.add(actor.id);
      try { await actor.createEmbeddedDocuments("Item", [L.sizeUpItemData({ t })]); done.push(actor.name); } catch (err) { warn(`could not give Size Up to ${actor.name}`, err); }
      finally { giving.delete(actor.id); }
    }
    if (done.length) ui.notifications?.info?.(t("LOREKEEPER.SizeAuto.Given", { count: done.length, names: done.join(", ") }));
    // Size Ups already on sheets wear the owner's art, names and description too: only our own default picture and wording are
    // touched, so no ask (as Give Size Up does it). The action use (1.27.0) still waits for the button, which asks.
    for (const { actor, updates } of L.sizeUpsWithOldIcon(game.actors?.contents ?? [], { t })) { try { await actor.updateEmbeddedDocuments("Item", updates); } catch (err) { warn(`could not bring ${actor.name}'s Size Up up to date`, err); } }
    return done;
  };
  L.autoSizeUpSoon = () => { clearTimeout(autoWait); autoWait = setTimeout(() => L.autoSizeUpNow().catch((err) => warn("size up by itself", err)), 400); };
  /** A Size Up taken off a character's sheet stays off: the active GM marks the sheet, so it is not given back by itself. */
  L.onSizeUpDeleted = async (item) => {
    const actor = item?.parent;
    if (!activeGMHere() || !L.isSizeUpItem(item) || actor?.documentName !== "Actor" || actor.type !== "character") return false;
    if ((actor.items?.contents ?? []).some((i) => i.id !== item.id && L.isSizeUpItem(i))) return false;
    try { await actor.setFlag(L.ID, "sizeUpOff", true); } catch (err) { warn("size up taken off", err); return false; }
    return true;
  };
  /** The Size Up feat in the Items sidebar (1.27.0), made once and brought up to date, to drag onto any sheet. */
  L.sizeUpInItems = async () => {
    if (!game.user?.isGM || typeof Item === "undefined") return null;
    const have = (game.items?.contents ?? []).find((i) => L.isSizeUpItem(i));
    if (have) { const u = { ...(L.sizeUpActionUpdate(have, { t }) ?? {}), ...(L.sizeUpFreshen(have, { t }) ?? {}) }; const { _id, ...rest } = u; if (Object.keys(rest).length) await have.update(rest); return have; }
    const made = await Item.create(L.sizeUpItemData({ t }));
    if (made) ui.notifications?.info?.(t("LOREKEEPER.SizeAction.InItems"));
    return made;
  };

  /**
   * A mystery lifts when one of it falls: the world actor's flag goes, its name
   * leaves the list, and the table is told once. The active GM alone acts.
   */
  L.onMysteryFall = async (actor, changed) => {
    if (!game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return false;
    if (!L.fellNow(changed) || L.setting("mysteryLift") === false || !actor) return false;
    const names = L.setting("mysteries") ?? [];
    const tokenName = actor.token?.name ?? "";
    if (!L.isMystery({ actor, tokenName }, names)) return false;
    const base = actor.isToken ? (game.actors?.get?.(actor.token?.actorId ?? actor.id) ?? null) : actor;
    if (base?.flags?.[L.ID]?.mystery) await base.update({ [`flags.${L.ID}.-=mystery`]: null });
    const left = L.liftMysteryNames(names, { actorName: actor.name, tokenName });
    if (left.length !== names.length) await game.settings.set(L.ID, "mysteries", left);
    // The party's name for it: a masked face keeps its alias.
    const name = L.getRecord().subjects?.[`Actor.${base?.id ?? actor.id}`]?.name || tokenName || base?.name || actor.name;
    try { await ChatMessage.create({ content: `<div class="lk-whisper"><p class="lk-opener">${L.escape(t("LOREKEEPER.Mystery.Lifted", { name }))}</p></div>`, speaker: L.speaker(), flags: { [L.ID]: { mysteryLifted: true } } }); } catch (err) { warn("mystery", err); }
    const fallen = actor.token?.id ?? actor.getActiveTokens?.()?.[0]?.id ?? null;
    if (fallen) L.sendMoment({ kind: "lifted", tokenId: fallen, sceneId: actor.token?.parent?.id ?? globalThis.canvas?.scene?.id ?? null, text: name });
    // The payoff: what folk say of it goes straight to the players who fought it (the table, when it fell outside a fight), and is kept.
    try {
      const tokenId = actor.token?.id ?? null;
      const actorId = base?.id ?? actor.id;
      const fight = (game.combats?.contents ?? [game.combat].filter(Boolean)).find((c) => (c.combatants?.contents ?? c.combatants ?? []).some((cb) => (tokenId && cb.tokenId === tokenId) || cb.actor?.id === actorId || cb.actorId === actorId));
      const owners = (a) => (game.users?.contents ?? []).filter((u) => !u.isGM && (a?.testUserPermission?.(u, "OWNER") ?? (a?.ownership?.[u.id] ?? 0) >= 3)).map((u) => u.id);
      const userIds = fight ? [...new Set((fight.combatants?.contents ?? fight.combatants ?? []).filter((cb) => cb.actor?.type === "character").flatMap((cb) => owners(cb.actor)))]
        : (game.users?.contents ?? []).filter((u) => !u.isGM && u.active).map((u) => u.id);
      const subject = actor.token ? L.subjectFromToken({ ...actor.token, actor, actorId }) : L.subjectFromActor(base ?? actor);
      const { harvested, sourceUuid } = await L.loreFor(subject);
      if (userIds.length && harvested.common?.length) await L.sendReveal({ subject, texts: { common: harvested.common }, skill: null, mode: "roller", userIds, sourceUuid, intro: t("LOREKEEPER.Mystery.Payoff", { name }), plain: true, withOpener: false });
    } catch (err) { warn("mystery payoff", err); }
    return true;
  };

  /** The GM's list of mysteries: names kept by kind, and actors flagged one by one. */
  L.mysteriesDialog = async () => {
    if (!game.user?.isGM) return null;
    const names = L.setting("mysteries") ?? [];
    const flagged = (game.actors?.contents ?? []).filter((a) => a.flags?.[L.ID]?.mystery);
    const rows = names.map((n) => `<li><label><input type="checkbox" name="keep" value="${L.escape(n)}" checked /> ${L.escape(n)}</label></li>`).join("");
    const actorRows = flagged.map((a) => `<li><label><input type="checkbox" name="keepActor" value="${L.escape(a.id)}" checked /> ${L.escape(a.name)} <span class="lk-muted">${L.escape(t("LOREKEEPER.Mystery.ByToken"))}</span></label></li>`).join("");
    const html = `<p>${L.escape(t("LOREKEEPER.Mystery.Hint"))}</p><ul class="lk-mystery-list">${rows + actorRows || `<li class="lk-muted">${L.escape(t("LOREKEEPER.Mystery.NoneListed"))}</li>`}</ul><p><input type="text" name="add" placeholder="${L.escape(t("LOREKEEPER.Mystery.AddHint"))}" style="width:100%" /></p>`;
    const picked = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Mystery.Title") }, content: html,
      ok: { label: t("LOREKEEPER.Mystery.Save"), callback: (ev, b) => ({ keep: [...b.form.querySelectorAll('input[name="keep"]:checked')].map((i) => i.value), keepActors: [...b.form.querySelectorAll('input[name="keepActor"]:checked')].map((i) => i.value), add: b.form.elements.add.value }) }, rejectClose: false });
    if (!picked) return null;
    const next = await L.applyMysteryPicks(picked);
    ui.notifications?.info?.(t("LOREKEEPER.Mystery.Saved", { count: next.length }));
    return next;
  };

  /** What the Mysteries list was left as: the ticked names, any added, and the HUD marks still ticked; an unticked mark is lifted. */
  L.applyMysteryPicks = async ({ keep = [], keepActors = [], add = "" } = {}) => {
    const names = L.setting("mysteries") ?? [];
    let next = names.filter((n) => keep.includes(n));
    for (const n of String(add ?? "").split(",").map((x) => x.trim()).filter(Boolean)) if (!next.some((x) => L.normName(x) === L.normName(n))) next = L.toggleMysteryName(next, n);
    await game.settings.set(L.ID, "mysteries", next);
    const stay = new Set(keepActors);
    for (const a of (game.actors?.contents ?? []).filter((x) => x.flags?.[L.ID]?.mystery && !stay.has(x.id))) { try { await a.update({ [`flags.${L.ID}.-=mystery`]: null }); } catch (err) { warn(`could not lift ${a.name}`, err); } }
    return next;
  };

  /** Tell the reader's client to ring the token; the GM's own client rings it too (a socket never echoes to its sender). */
  L.sendPulse = ({ tokenId, sceneId, band, userIds = [], clue = null, fromId = null }) => {
    const data = { type: "pulse", tokenId, sceneId, band, userIds, clue, fromId };
    try { game.socket?.emit?.(`module.${L.ID}`, data); } catch (err) { warn("pulse", err); }
    try { L.pulseToken(data); } catch (err) { warn("pulse", err); }
  };
  L.onPulseSocket = (data) => {
    if (data?.type === "pulse" && (data.userIds ?? []).includes(game.user?.id)) L.pulseToken(data);
    if (data?.type === "moment") playMomentFor(data);
    if (data?.type === "gmPick") L.onGmPick(data);
  };
  // The lead GM's taps on those cards, one at a time (their own chain: keeping aspects saves through L.serial itself).
  let pickChain = Promise.resolve();
  const pickSerial = (fn) => { const run = pickChain.then(fn, fn); pickChain = run.catch(() => {}); return run; };
  /** A GM's tap on an Is it true? or aspects card, sent to the lead GM to act on (0.175.0, audit). */
  L.sendGmPick = ({ what, messageId, pick }) => { try { game.socket?.emit?.(`module.${L.ID}`, { type: "gmPick", what, messageId, pick }); } catch (err) { warn("gm pick", err); } return false; };
  L.onGmPick = ({ what, messageId, pick } = {}) => {
    if (!L.isLeadGM()) return false;
    const message = game.messages?.get?.(messageId);
    if (!message) return false;
    const run = what === "truth" ? L.answerTruth(message, pick) : what === "aspects" && pick !== "edit" ? L.answerAspects(message, pick) : null;
    run?.catch?.((err) => warn("gm pick", err));
    return !!run;
  };
  /** A moment for the table (0.150.0): `userIds` names who sees it, none named is everyone, and the sender plays it too. */
  L.sendMoment = (moment) => {
    const data = { type: "moment", ...moment };
    try { game.socket?.emit?.(`module.${L.ID}`, data); } catch (err) { warn("moment", err); }
    playMomentFor(data);
  };
  const playMomentFor = (data) => {
    if (data.userIds && !data.userIds.includes(game.user?.id)) return;
    try { L.playMoment(data); } catch (err) { warn("moment", err); }
  };

  /** The tier's name rising from a token, `offset` below or above it (above the blood ring, clear of the drips); a roll that earned nothing has none. */
  const pulseWord = (cv, token, band, colour, offset = 0, word = null) => {
    if (band === "none") return;
    const at = { x: token.center.x, y: token.center.y + offset }, way = offset > 0 ? CONST.TEXT_ANCHOR_POINTS?.BOTTOM : CONST.TEXT_ANCHOR_POINTS?.TOP;
    try { cv.interface?.createScrollingText?.(at, word ?? t(`LOREKEEPER.Glimpse.Band.${band}`), { anchor: way, direction: way, distance: token.h * (offset ? 0.3 : 0.6), duration: 1800, fontSize: 26, fill: colour, stroke: 0x000000, strokeThickness: 4, jitter: 0 }); } catch (err) { warn("pulse text", err); }
  };
  /**
   * Runs one drawing on a token until it says it is done; a token gone mid-way ends it quietly. On the canvas's own ticker (0.175.0,
   * Inked rule 4), so it pauses and ends with the canvas; a frame loop of the page's own only where there is no ticker.
   */
  const pulseRun = (token, g, draw) => {
    const start = performance.now();
    const ticker = globalThis.canvas?.app?.ticker ?? null;
    const step = () => {
      if (g.destroyed || token.destroyed) { ticker?.remove?.(step); return; }
      if (draw(performance.now() - start)) { if (!ticker) requestAnimationFrame(step); return; }
      ticker?.remove?.(step);
      token.removeChild(g); g.destroy({ children: true });
    };
    if (ticker?.add) ticker.add(step); else requestAnimationFrame(step);
  };
  /** A plain ring: for calm motion and a reduced-motion screen. */
  const plainPulse = (token, g, colour, r) => pulseRun(token, g, (ms) => {
    const k = Math.min(1, ms / 1500);
    g.clear();
    g.lineStyle(4, colour, 1 - k);
    g.drawCircle(token.w / 2, token.h / 2, r + 6 + k * r * 0.6);
    g.lineStyle(2, colour, (1 - k) * 0.6);
    g.drawCircle(token.w / 2, token.h / 2, r + 2);
    return k < 1;
  });
  /** The carved ring, sized to the token: a stone band, its runes, and the fire. */
  const carvedPulse = (token, g, band, colour, r) => {
    const u = r / 46, cx = token.w / 2, cy = token.h / 2, count = L.RING_RUNES.length;
    const rune = (i, width, tint, alpha) => {
      if (alpha <= 0) return;
      const a = -Math.PI / 2 + (i / count) * 2 * Math.PI, cos = Math.cos(a + Math.PI / 2), sin = Math.sin(a + Math.PI / 2);
      const ox = cx + 71 * u * Math.cos(a), oy = cy + 71 * u * Math.sin(a), size = 8 * u;
      g.lineStyle(width * u, tint, alpha);
      for (const stroke of L.RING_RUNES[i]) for (let p = 0; p < stroke.length; p += 2) {
        const x = stroke[p] * size, y = stroke[p + 1] * size, px = ox + x * cos - y * sin, py = oy + x * sin + y * cos;
        if (p === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
    };
    pulseRun(token, g, (ms) => {
      const f = L.ringFrame(band, ms);
      g.clear();
      g.lineStyle(28 * u, 0x100e0c, 0.9 * f.alpha);
      g.drawCircle(cx, cy, 71 * u);
      g.lineStyle(1.2 * u, 0x8a7443, f.alpha);
      g.drawCircle(cx, cy, 57 * u);
      g.drawCircle(cx, cy, 85 * u);
      for (let i = 0; i < count; i++) {
        rune(i, 1.6, 0xf1e6cf, 0.34 * f.cut[i] * f.alpha);
        rune(i, 5, colour, 0.25 * f.lit[i] * f.alpha);
        rune(i, 2, colour, f.lit[i] * f.alpha);
        rune(i, 2, 0xfff6e0, f.flash[i] * f.alpha);
      }
      return !f.done;
    });
    globalThis.setTimeout?.(() => { if (!token.destroyed) pulseWord(globalThis.canvas, token, band, colour, r * 1.95); }, L.ringFireEnd(band));
  };

  /** Strahd's blood ring, sized to the token: iron, then blood that floods, drips straight down and spatters. */
  const bloodPulse = (token, g, band, colour, r) => {
    const u = r / 46, cx = token.w / 2, cy = token.h / 2;
    const spot = (deg, radius) => { const a = (deg - 90) * Math.PI / 180; return [cx + radius * u * Math.cos(a), cy + radius * u * Math.sin(a)]; };
    pulseRun(token, g, (ms) => {
      const f = L.bloodFrame(band, ms), wet = f.failed ? 0x4a2a26 : 0x9c0d18, dark = f.failed ? 0x2c1815 : 0x4f050c, shine = f.failed ? 0x6d4a44 : 0xff5a4a;
      g.clear();
      g.lineStyle(28 * u, 0x0d0b0e, 0.92 * f.iron);
      g.drawCircle(cx, cy, 71 * u);
      g.lineStyle(1.5 * u, 0x4b444f, f.iron);
      g.drawCircle(cx, cy, 57 * u);
      g.drawCircle(cx, cy, 85 * u);
      g.lineStyle(8 * u, 0x2a2329, f.iron);
      g.drawCircle(cx, cy, 71 * u);
      g.lineStyle(1.6 * u, 0x6d6470, f.iron);
      for (let i = 0; i < 12; i++) {
        const deg = i * 30 + 15, [ix, iy] = spot(deg, 60), [ox, oy] = spot(deg, 82), [ax, ay] = spot(deg - 3.5, 66), [bx, by] = spot(deg + 3.5, 66);
        g.moveTo(ix, iy); g.lineTo(ox, oy); g.moveTo(ax, ay); g.lineTo(bx, by);
      }
      g.lineStyle(0);
      // The spatter thrown off as the blood passes.
      g.beginFill(wet, f.blood);
      for (const p of f.spatter) { const [x, y] = spot(p.at, 71 + p.out); g.drawCircle(x, y, p.size * u); }
      if (f.drop !== null) { const [x, y] = spot(0, 71); g.drawCircle(x, y - (1 - f.drop) * 90 * u, 3.5 * u); }
      g.endFill();
      // The drips, running straight down whatever side of the ring they left.
      for (const d of f.drips) {
        const [x, y] = spot(d.at, 71);
        g.lineStyle({ width: (d.width + 1.2) * u, color: dark, alpha: f.blood, cap: "round" }); g.moveTo(x, y); g.lineTo(x, y + d.length * u);
        g.lineStyle({ width: d.width * u, color: wet, alpha: f.blood, cap: "round" }); g.moveTo(x, y); g.lineTo(x, y + d.length * u);
        g.lineStyle(0); g.beginFill(wet, f.blood); g.drawCircle(x, y + d.length * u, d.width * 0.95 * u); g.endFill();
      }
      // The flood itself, lumpy and wet, darkest at its rim.
      const lay = (grow, tint, alpha, inset = 0, scale = 1) => {
        g.beginFill(tint, alpha);
        for (let deg = 0; deg <= f.sweep; deg += 3) { const [x, y] = spot(deg, 71 - inset); g.drawCircle(x, y, (L.bloodWidth(deg) * scale + grow) * u); }
        const [hx, hy] = spot(f.sweep, 71 - inset); if (f.sweep > 0) g.drawCircle(hx, hy, (L.bloodWidth(f.sweep) * scale * 1.3 + grow) * u);
        g.endFill();
      };
      lay(1.6, dark, f.blood); lay(0, wet, f.blood); lay(0, shine, 0.35 * f.blood, 2.5, 0.22);
      if (f.burst && f.sweep < 8) { g.beginFill(wet, f.blood); const [x, y] = spot(0, 71); g.drawCircle(x, y, 5.5 * u); g.endFill(); }
      return !f.done;
    });
    globalThis.setTimeout?.(() => { if (!token.destroyed) pulseWord(globalThis.canvas, token, band, colour, -r * 2.05); }, L.bloodFireEnd(band));
  };

  const strahdNow = () => L.campaignNow?.() === "strahd";
  const calmNow = () => document.body?.classList?.contains("lk-calm") || globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const hotColour = () => (strahdNow() ? 0xff4a3d : 0xffd98a);
  /** A clue turned: a mark flies off the token and lights one more pip in a column beside the ring. */
  const cluePulse = (token, g, clue, r) => {
    const u = r / 46, cx = token.w / 2, cy = token.h / 2, x = cx + r * 2.3, { count, lit } = L.cluePips(clue.known, clue.total), hot = hotColour(), gold = strahdNow() ? 0xb3121d : 0xd4b25f, gap = 15 * u;
    const pip = (px, py, size) => g.drawPolygon([px, py - size, px + size, py, px, py + size, px - size, py]);
    pulseRun(token, g, (ms) => {
      const f = L.clueFrame(ms), top = cy - (count - 1) * gap / 2, target = top + (lit - 1) * gap;
      g.clear();
      for (let i = 0; i < count; i++) {
        const on = i < lit - 1, last = i === lit - 1, y = top + i * gap;
        g.lineStyle(1.5 * u, gold, f.alpha);
        g.beginFill(last ? hot : gold, (on ? 1 : last ? f.lit : 0) * f.alpha); pip(x, y, (last ? 6 + 2 * Math.sin(f.lit * Math.PI) : 6) * u); g.endFill();
      }
      if (f.fly < 1) { g.lineStyle(0); g.beginFill(hot, 1); pip(cx + (x - cx) * f.fly, cy + (target - cy) * f.fly, 4.5 * u); g.endFill(); }
      return !f.done;
    });
  };
  /** A mask splits and falls: wood and gold in most games, bone and blood in Strahd. */
  const maskPulse = (token, g, r, name) => {
    const cx = token.w / 2, cy = token.h / 2, tint = strahdNow() ? 0xd9d2c5 : 0x5a4630, seam = strahdNow() ? 0xb3121d : 0xd4b25f;
    const half = (side) => {
      const h = new PIXI.Graphics();
      h.beginFill(tint); h.moveTo(0, -r); h.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, side < 0); h.closePath(); h.endFill();
      h.beginFill(0x0d0b0e); h.drawEllipse(side * r * 0.42, -r * 0.18, r * 0.2, r * 0.1); h.endFill();
      h.lineStyle(2, seam); h.moveTo(0, -r); h.lineTo(0, r);
      h.position.set(cx, cy); g.addChild(h); return h;
    };
    const left = half(-1), right = half(1);
    pulseRun(token, g, (ms) => {
      const f = L.maskFrame(ms);
      left.position.set(cx - f.shift * r, cy + f.drop * r); left.rotation = -f.turn; left.alpha = f.alpha;
      right.position.set(cx + f.shift * r, cy + f.drop * r * 1.15); right.rotation = f.turn; right.alpha = f.alpha;
      return !f.done;
    });
    globalThis.setTimeout?.(() => { if (!token.destroyed) pulseWord(globalThis.canvas, token, "name", hotColour(), r * 1.3, name); }, 800);
  };
  /** A first meeting (0.157.0): a ring closes round the token and a mark lands on it, a rune in Raiders, a wax seal in Strahd; then the name. */
  const metPulse = (token, g, r, name, id) => {
    const strahd = strahdNow(), u = r / 46, cx = token.w / 2, cy = token.h / 2, ringR = r + 7 * u, sealR = r * 0.34;
    const colour = strahd ? 0xb3121d : 0xd4b25f;
    const seal = new PIXI.Graphics();
    seal.position.set(cx + r * 0.68, cy + r * 0.68);
    if (strahd) {
      // Wax is never quite round.
      const edge = [1, 0.93, 1.04, 0.96, 1.07, 0.9, 1.02, 0.97, 1.05, 0.94];
      seal.beginFill(0x8f0f18); seal.lineStyle(2 * u, 0x5e0a10);
      edge.forEach((k, i) => { const a = (i / edge.length) * 2 * Math.PI, x = Math.cos(a) * sealR * k, y = Math.sin(a) * sealR * k; if (i) seal.lineTo(x, y); else seal.moveTo(x, y); });
      seal.closePath(); seal.endFill();
      seal.lineStyle(1.5 * u, 0xd9534a, 0.8); seal.drawCircle(0, 0, sealR * 0.62);
    } else {
      seal.beginFill(0x1c1712); seal.lineStyle(2.5 * u, colour); seal.drawCircle(0, 0, sealR); seal.endFill();
    }
    seal.lineStyle(2.4 * u, strahd ? 0xf1d6cf : colour);
    const size = sealR * 0.52;
    for (const stroke of L.RING_RUNES[L.meetRune(id)]) for (let p = 0; p < stroke.length; p += 2) { const x = stroke[p] * size, y = stroke[p + 1] * size; if (p === 0) seal.moveTo(x, y); else seal.lineTo(x, y); }
    seal.alpha = 0; g.addChild(seal);
    let named = false;
    pulseRun(token, g, (ms) => {
      const f = L.meetFrame(ms);
      g.clear();
      g.lineStyle(4 * u, colour, f.alpha); g.moveTo(cx, cy - ringR); g.arc(cx, cy, ringR, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * Math.max(0.001, f.ring));
      seal.alpha = f.seal * f.alpha; seal.scale.set(f.scale); seal.rotation = (1 - f.seal) * -0.25;
      if (!named && ms >= f.nameAt) { named = true; pulseWord(globalThis.canvas, token, "name", hotColour(), r * 1.3, name); }
      return !f.done;
    });
  };
  /** A mystery lifts: the fallen token darkens and its true name burns in, a letter at a time. */
  const liftPulse = (token, g, r, name) => {
    const cx = token.w / 2, cy = token.h / 2;
    const text = new PIXI.Text(name, { fontFamily: "Signika", fontSize: 26, fontWeight: "600", fill: hotColour(), stroke: 0x000000, strokeThickness: 4 });
    const width = text.width; text.position.set(cx - width / 2, cy + r + 10); text.text = ""; g.addChild(text);
    pulseRun(token, g, (ms) => {
      const f = L.liftFrame(name, ms);
      g.clear(); g.beginFill(0x000000, f.shade * f.alpha); g.drawCircle(cx, cy, r); g.endFill();
      text.text = name.slice(0, f.shown); text.alpha = f.alpha;
      return !f.done;
    });
  };
  /** The title across a screen, gone by itself; with calm motion it simply shows and goes. */
  L.showBanner = (text) => {
    if (!globalThis.document?.body || !text) return false;
    const band = document.createElement("div");
    band.className = "lk-moment"; band.setAttribute("role", "status"); band.textContent = text;
    document.body.append(band);
    globalThis.setTimeout?.(() => band.remove(), 3000);
    return true;
  };
  /** One moment on this client: `kind` banner, met, mask or lifted. Any player can turn these off in their own settings. */
  L.playMoment = ({ kind, tokenId, sceneId, text } = {}) => {
    if (L.setting("moments") === false) return false;
    if (kind === "banner") return L.showBanner(text);
    const cv = globalThis.canvas;
    if (!cv?.ready || !cv.scene || cv.scene.id !== sceneId) return false;
    const token = cv.tokens?.get?.(tokenId);
    if (!token || !globalThis.PIXI || calmNow()) return false;
    // A token this screen cannot see keeps its secret, whatever the moment (0.175.0, audit: a mask's fall showed where hidden ones stood).
    if (!token.visible || (token.document?.hidden && !game.user?.isGM)) return false;
    const g = new PIXI.Graphics(), r = Math.max(token.w, token.h) / 2;
    token.addChild(g);
    if (kind === "met") metPulse(token, g, r, text, tokenId);
    else if (kind === "mask") maskPulse(token, g, r, text); else liftPulse(token, g, r, text);
    return true;
  };

  /**
   * The Size Up moment (1.50.0, the owner's three approved looks): loads the moments on first use and plays the one the GM
   * picked (sizeUpLook) over the creature, the reader's token taking the reader's part when it stands near. False when the
   * look is the old ring or nothing could play.
   */
  L.playSizeUpFx = async ({ token, reader = null, band = "none", look = "voice" } = {}) => {
    const fx = await import("../fx/engine.js");
    const moment = fx.sizeUpMoment({ look, voice: L.voiceNameNow?.() ?? "plain", raiders: L.campaignNow?.() === "raiders" && !!L.examplesOn?.(), vrWay: L.setting("vanRichtenWay") ?? "light", type: token?.actor?.system?.details?.type?.value ?? "", band });
    if (!moment) return false;
    const words = { none: null, common: t("LOREKEEPER.Glimpse.Band.common"), learned: t("LOREKEEPER.Glimpse.Band.learned"), secret: t("LOREKEEPER.Glimpse.Band.secret") };
    return fx.playSizeUp({ token, reader, moment, words, font: "IM Fell English SC" });
  };
  /** The ring and the tier's name over a token, on this client only. A roll that earned nothing is `band` "none": a grey moment, no name. */
  L.pulseToken = ({ tokenId, sceneId, band, clue = null, fromId = null } = {}) => {
    if (L.setting("readPulse") === false) return false;
    const cv = globalThis.canvas;
    if (!cv?.ready || !cv.scene || cv.scene.id !== sceneId) return false;
    const token = cv.tokens?.get?.(tokenId);
    if (!token || !globalThis.PIXI) return false;
    const colour = L.TIER_COLOURS[band] ?? 0xd4b25f;
    const r = Math.max(token.w, token.h) / 2;
    const ring = () => { const g = new PIXI.Graphics(); token.addChild(g); return g; };
    if (calmNow()) { plainPulse(token, ring(), colour, r); pulseWord(cv, token, band, colour); return true; }
    const clueLater = (ms) => { if (clue && L.setting("moments") !== false) globalThis.setTimeout?.(() => { if (token.destroyed) return; const pips = new PIXI.Graphics(); token.addChild(pips); cluePulse(token, pips, clue, r); }, ms); };
    const carved = () => { if (token.destroyed) return; if (strahdNow()) bloodPulse(token, ring(), band, colour, r); else carvedPulse(token, ring(), band, colour, r); };
    const look = L.setting("sizeUpLook") ?? "voice";
    if (look !== "ring") {
      // An unseen creature plays nothing here (a hidden token, or one this screen cannot see).
      if (token.visible === false) return false;
      const reader = fromId ? cv.tokens?.get?.(fromId) ?? null : null;
      L.playSizeUpFx({ token, reader, band, look }).then((played) => { if (!played) carved(); }, (err) => { warn("size up moment", err); carved(); });
      clueLater(2100);
      return true;
    }
    carved();
    clueLater(strahdNow() ? L.bloodFireEnd(band) : L.ringFireEnd(band));
    return true;
  };

  /** The look alone, with what the party already holds, when the roll earned no band. */
  L.sendLook = async ({ subject, intro, skill, userIds = [], lead = [], extra = [], bare = false, plain = false, withHeld = true, link = true, tiers = null, notes = [], privateTo = null, look = null, share = null }) => {
    const record = L.getRecord();
    const entry = record.subjects[subject.key] ?? null;
    // What the party already holds, as this reader may see it: a tier another player keeps privately stays theirs (0.47.1).
    const held = withHeld ? (L.heldBands(record, subject.key, { viewerId: userIds.length === 1 ? userIds[0] : null }).includes("common") ? (entry?.bands?.common?.text ?? []) : []) : [];
    const subjectName = L.cardName(subject, entry);
    const skillName = CONFIG.DND5E?.skills?.[skill]?.label ? game.i18n.localize(CONFIG.DND5E.skills[skill].label) : skill;
    const bands = held.length ? [{ band: "common", texts: held.map((x) => L.kindSaidAs(x, subject.saidAs)) }] : [];
    const page = link ? L.subjectPage(L.loreJournal(), subject.key) : null;
    // Factions learned privately (review, 0.54.0): the word that they are the reader's alone, and Share on the whisper.
    const mineOnly = privateTo && (notes.length || share) ? [...notes, `<p class="lk-private">${L.escape(t("LOREKEEPER.Share.Private"))}</p>`] : notes;
    // A size-up's head (0.97.0): the face, how deep the party's knowledge goes and how dangerous it is.
    let face = null;
    if (look) {
      const deepest = L.BANDS.filter((b) => tiers?.[b] && tiers[b] !== "locked").at(-1) ?? null;
      const count = deepest ? L.clueCount?.(entry, { viewerId: userIds.length === 1 ? userIds[0] : null })?.per?.find((x) => x.band === deepest) ?? null : null;
      face = { name: subjectName, img: L.faceArt?.(subject.key, { isGM: false }) ?? null, band: deepest, known: count?.known ?? 0, total: count?.total ?? 0, ...look };
    }
    const content = L.whisperHtml({ kind: subject.kind ?? entry?.kind ?? "People", words: L.bandWordsNow?.() ?? null, face, subjectName, bands, opener: null, pageUuid: page?.uuid ?? null, intro: `${intro} ${held.length || extra?.length || lead?.length || notes?.length || bare ? "" : t("LOREKEEPER.Glimpse.Nothing", { skill: skillName })}`.trim(), lead, extra, notes: mineOnly, plain, tiers, toldBy: lead?.toldBy ?? extra?.toldBy ?? null, t });
    const gmIds = (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
    // `share` is the stamp of a read kept privately after this goes out (0.127.0, review): Share is drawn until the save lands.
    const flags = { glimpse: true, ...(privateTo && (notes.length || share) ? { reveal: { key: subject.key, bands: [], privateTo, ...(share ? { reads: share } : {}) } } : {}) };
    try { await ChatMessage.create({ content, speaker: L.speaker(), whisper: [...new Set([...userIds, ...gmIds])], flags: { [L.ID]: flags } }); } catch (err) { warn("could not send the look", err); }
    // Nothing new of its lore, but another module's notes: a slip of those alone.
    if (notes.length && userIds.length && L.setting("popup")) L.showSlip({ page, name: subjectName, img: entry?.img ?? null, bands: [], tiers, users: userIds, notes });
  };

  /**
   * The combat tracker (0.97.0): under each foe the party has read in this fight, the short tags of
   * what it taught, as this viewer may see them.
   */
  L.trackerNotes = (app, html) => {
    const root = typeof html?.querySelector === "function" ? html : html?.[0] ?? app?.element ?? null;
    const combat = app?.viewed ?? game.combat ?? null;
    if (!root || !combat) return;
    const record = L.readRecord(), isGM = !!game.user?.isGM;
    // 1.54.1: each kept tag redrawn from the token's actor as it is now, at the band the notes still hold.
    const facts = L.factConfig(L.setting("sizeUpFacts") ?? {}), labels = fightLabels();
    for (const li of root.querySelectorAll?.("[data-combatant-id]") ?? []) {
      li.querySelector(".lk-tracker-notes")?.remove();
      const cb = combat.combatants?.get?.(li.dataset.combatantId);
      const tokenDoc = cb?.token ?? null;
      if (!tokenDoc || !L.isNpcActor?.(tokenDoc.actor)) continue;
      const key = L.subjectFromToken(tokenDoc)?.key;
      const kept = key ? L.fightNotesFor(record.subjects?.[key], combat.id, { isGM, viewerId: game.user?.id ?? null }) : [];
      const tags = kept.length ? L.liveFightTags(kept, tokenDoc.actor, { labels, t, facts, band: record.subjects[key].fightNotes?.band ?? null }) : [];
      if (!tags.length) continue;
      const box = globalThis.document.createElement("div");
      box.className = "lk-tracker-notes";
      box.title = t("LOREKEEPER.FightTag.Hint", { character: record.subjects[key].fightNotes.by ?? "" });
      // 0.167.0 : each chip wraps to show all of it; its first words (resists, ignores...) stay coloured.
      box.innerHTML = tags.map((x) => { const [head, rest] = L.fightTagParts(x, t); return `<span>${head ? `<i>${L.escape(head)}</i>` : ""}${L.escape(rest)}</span>`; }).join("");
      // 1.66.1 (the owner): the GM clears a face's notes from the tracker with a click; what the party learned stays in the Lore.
      if (isGM) {
        const x = globalThis.document.createElement("button");
        x.type = "button"; x.className = "lk-tracker-notes-clear"; x.dataset.tooltip = t("LOREKEEPER.FightTag.Clear");
        x.setAttribute("aria-label", t("LOREKEEPER.FightTag.Clear"));
        x.innerHTML = `<i class="fa-solid fa-xmark" inert></i>`;
        // 1.66.2 (the owner: "still cannot remove this"): acts on the press itself, so a tracker redrawn between press and
        // release (a turn, hit points, another screen) cannot swallow it; the notes leave at once, the save follows.
        let gone = false;
        const clear = (ev) => { ev.preventDefault(); ev.stopPropagation(); if (gone) return; gone = true; box.hidden = true; L.clearFightNotesNow?.(key); };
        x.addEventListener("pointerdown", (ev) => { if (ev.button === 0) clear(ev); });
        x.addEventListener("click", clear);
        box.prepend(x);
      }
      (li.querySelector(".token-name") ?? li.querySelector(".name")?.parentElement ?? li).append(box);
    }
    // A character who sized up in this fight (0.173.0): reads of the limit, lit while this round's bonus action went on it.
    for (const li of root.querySelectorAll?.("[data-combatant-id]") ?? []) {
      li.querySelector(".lk-tracker-sizeup")?.remove();
      if (L.setting("sizeUpBonus") === false) continue;
      const cb = combat.combatants?.get?.(li.dataset.combatantId);
      const actor = cb?.actor ?? null;
      if (!actor || actor.type !== "character") continue;
      const chip = L.trackerSizeUpChip({ record, combatId: combat.id, characterKey: `Actor.${actor.id}`, round: combat.round, cap: L.fightCap(), t });
      if (!chip) continue;
      const el = globalThis.document.createElement("span");
      el.className = `lk-tracker-sizeup${chip.now ? " lk-now" : ""}`;
      el.title = chip.title;
      el.innerHTML = `<i class="fa-solid fa-magnifying-glass"></i> ${L.escape(chip.text)}`;
      (li.querySelector(".token-name") ?? li.querySelector(".name")?.parentElement ?? li).append(el);
    }
  };
  L.clearFightNotesNow = async (key) => {
    if (!game.user?.isGM || !key) return false;
    const run = async () => { const before = L.getRecord(); const next = L.clearFightNotes(before, key); if (next === before) return false; await L.saveRecord(next); return true; };
    // 1.66.2: one small write; if an earlier record save is stuck in the queue it still goes after a moment, not never.
    let late = null;
    const wait = new Promise((resolve) => { late = setTimeout(() => resolve("late"), 2500); });
    const queued = L.serial(run);
    const first = await Promise.race([queued, wait]);
    clearTimeout(late);
    if (first !== "late") return first;
    warn("the record queue is busy; clearing the tracker notes now");
    try { return await run(); } catch (err) { warn("could not clear the tracker notes", err); L.refreshTracker?.(); return false; }
  };
  L.refreshTracker = () => { if (game.combat) ui.combat?.render?.(); };

  /** The Size up button on an NPC token's HUD. Players cannot open an NPC's HUD, so in practice this is the GM's shortcut (with GM rolls on). */
  L.hudSizeUp = (app, html) => {
    const tokenDoc = app?.object?.document ?? app?.document ?? null;
    if (!L.isNpcActor(tokenDoc?.actor)) return;
    const el = typeof html?.querySelector === "function" ? html : html?.[0];
    const col = el?.querySelector?.(".col.left") ?? el?.querySelector?.(".col.right");
    if (!col || col.querySelector(".lk-hud-sizeup")) return;
    const button = globalThis.document.createElement("button");
    button.type = "button";
    button.className = "control-icon lk-hud-sizeup";
    button.title = t("LOREKEEPER.Hud.SizeUp");
    button.innerHTML = '<i class="fa-solid fa-magnifying-glass"></i>';
    button.addEventListener("click", (ev) => { ev.preventDefault(); if (tokenDoc.object) tokenDoc.object.setTarget(true, { user: game.user, releaseOthers: true }); L.sizeUp().catch((err) => warn("size up", err)); });
    col.appendChild(button);
    // The mood for this scene (0.111.0, 28A): the GM's, which an Insight read hands first.
    if (!game.user?.isGM || col.querySelector(".lk-hud-mood")) return;
    const mood = globalThis.document.createElement("button");
    mood.type = "button";
    mood.className = `control-icon lk-hud-mood${moodOf(tokenDoc) || intentOf(tokenDoc) ? " active" : ""}`;
    mood.title = moodOf(tokenDoc) ? t("LOREKEEPER.Mood.HudIs", { mood: t(`LOREKEEPER.Mood.Name.${moodOf(tokenDoc)}`) }) : t("LOREKEEPER.Mood.Hud");
    mood.innerHTML = '<i class="fa-solid fa-face-meh"></i>';
    mood.addEventListener("click", (ev) => { ev.preventDefault(); L.pickMood(tokenDoc).catch((err) => warn("mood", err)); });
    col.appendChild(mood);
  };

  // ---- Aspects (0.115.0) ----
  /** The tables in the campaign's voice: the GM's own lines where written. */
  L.aspectTablesNow = () => L.aspectTables(L.openerSetNow?.() ?? "plain", L.setting("aspectTables") ?? {}, { t });
  /**
   * Where a face's aspects live: on its token when the token stands for no one in particular (not linked to its actor, as a guard
   * named on the night is, so every guard is someone of their own; found live: a first read made a face in the record and the
   * aspects moved), else on the face in the record.
   */
  const aspectHome = (key, tokenDoc) => (tokenDoc ? (tokenDoc.actorLink ? "record" : "token") : "record");
  const aspectState = ({ home, key, tokenDoc }) => (home === "record" ? L.getRecord().subjects?.[key]?.aspects : (tokenDoc?.flags ?? tokenDoc?._source?.flags)?.[L.ID]?.aspects) ?? {};
  L.saveAspectState = async ({ home, key, tokenDoc }, state) => {
    if (!game.user?.isGM) return;
    if (home === "record") await L.serial(async () => { const next = structuredClone(L.getRecord()); if (next.subjects?.[key]) { next.subjects[key].aspects = state; await L.saveRecord(next); } });
    // 1.2.0 (found live): setFlag merges, so details let go (a told look after Roll again) stayed; the state is put whole.
    else if (tokenDoc) { if (tokenDoc.getFlag?.(L.ID, "aspects")) await tokenDoc.unsetFlag(L.ID, "aspects"); await tokenDoc.setFlag(L.ID, "aspects", state); }
  };
  /** The faces the party has met in the same place, with the words that say what they do, for tying a role to one (32C). */
  const facesNear = (key, tokenDoc) => {
    const rec = L.getRecord();
    const here = L.plainPlace(placeOf(rec.subjects?.[key]) || L.placeName?.(tokenDoc?.parent?.name ?? "") || "");
    if (!here) return [];
    return Object.entries(rec.subjects ?? {}).filter(([k, e]) => k !== key && e?.kind === "People" && (e.met?.count ?? 0) > 0 && L.plainPlace(placeOf(e)) === here)
      .map(([k, e]) => { const s = L.pageSections?.(k) ?? {}; return { key: k, name: e.name, words: [e.name, s.Tells, s.Persona, e.quote].filter(Boolean).join(" ") }; });
  };
  /**
   * A face's aspects as a read gives them: its state, the five details with any role tied to a face of the town, and the three
   * lines they make. `home` says where they are kept.
   */
  /** Aspects with any role in braces tied to a face of the town, or left as the plain role (0.124.0: a persona's lore said "{the jarl}"). */
  L.tieAspectsNear = (raw, key, tokenDoc = null) => {
    const near = L.setting("aspectsTie") !== false ? facesNear(key, tokenDoc) : [];
    return Object.fromEntries(Object.entries(raw ?? {}).map(([k, v]) => [k, L.tieAspect(v, (role) => L.faceForRole(role, near)?.name ?? null)]));
  };
  /**
   * What other people were told this session (0.174.0): kept on the GM's client, where reads are answered, and gone at a
   * reload. `claim`: a read takes its lines for good; a window that only looks (a dossier, the Keep card) takes none.
   */
  let heard = L.newReadMemory();
  // 1.1.0 (the owner's pick): kept on this screen for the session, by world and session number, so a reload mid-session
  // still never says one line to two people. A new session starts clean; storage refused, it lives in memory as before.
  const memoryKey = () => `${L.ID}.readMemory.${game.world?.id ?? "world"}`;
  let memorySession = null, memorySave = null;
  const memoryNow = () => {
    const session = (() => { try { return L.sessionNumberNow?.() ?? null; } catch { return null; } })();
    if (memorySession === session) return heard;
    memorySession = session;
    try { const kept = JSON.parse(globalThis.localStorage?.getItem(memoryKey()) ?? "null"); heard = kept && kept.session === session ? L.readMemoryFromData(kept.memory) : L.newReadMemory(); } catch { heard = L.newReadMemory(); }
    return heard;
  };
  const keepMemory = () => {
    clearTimeout(memorySave);
    memorySave = setTimeout(() => { try { globalThis.localStorage?.setItem(memoryKey(), JSON.stringify({ session: memorySession, memory: L.readMemoryToData(heard) })); } catch { /* kept in memory only */ } }, 1500);
  };
  L.readMemoryNow = () => memoryNow();
  L.clearReadMemory = () => { heard = L.newReadMemory(); keepMemory(); };
  L.freshFor = (who, name = "", claim = false) => (slot, list, idx) => {
    memoryNow();
    if (heard.owner.size > 4000) heard = L.newReadMemory();
    const line = L.readFresh(heard, who, slot, list, idx, { name, claim });
    if (claim) keepMemory();
    return line;
  };
  L.aspectsFor = ({ tokenDoc = null, key, name = null, state = null, home: given = null, claim = false } = {}) => {
    const home = given ?? aspectHome(key, tokenDoc);
    const seed = home === "record" ? key : `Token.${tokenDoc?.id ?? key}`;
    const st = state ?? aspectState({ home, key, tokenDoc });
    // From the stat block (0.153.0); a token kept before then keeps the words it was given.
    const faceName = name ?? L.getRecord().subjects?.[key]?.name ?? "";
    const actor = tokenDoc?.actor ?? (String(key ?? "").startsWith("Actor.") ? game.actors?.get?.(key.slice(6)) : game.actors?.getName?.(faceName)) ?? null;
    const traits = st.saved && !st.stats ? [] : L.statTraits(actor, { name: tokenDoc?.name ?? faceName });
    const tone = L.openerSetNow?.() ?? "plain";
    // Told once, kept (0.191.0): what a read already told of someone is theirs; the check's Keep wins; a plain token with
    // nothing told of it yet takes what was told of the same name in this place, if it is the only one of that name here.
    const entryNow = home === "record" ? L.getRecord().subjects?.[key] ?? null : null;
    const samePlace = home === "token" && !st.told && tokenDoc ? ((tokenDoc.parent?.tokens?.contents ?? []).filter((d) => L.normName(d.name) === L.normName(tokenDoc.name)).length === 1 ? L.getRecord().plainTold?.[L.plainToldKey(tokenDoc.parent?.id, tokenDoc.name)] ?? null : null) : null;
    const told = { ...(samePlace ?? {}), ...(st.told ?? {}), ...(entryNow?.aspectsKept ?? {}) };
    const rolled = L.rollAspects(seed, L.aspectTablesFor(L.aspectTablesNow(), traits, { tone, own: L.setting("aspectTables") ?? {}, t }), { ...st, fresh: Object.keys(told).length ? null : L.freshFor(seed, tokenDoc?.name ?? faceName, claim) });
    const raw = Object.fromEntries(Object.entries(rolled).map(([k, v]) => [k, told[k] || v]));
    const near = L.setting("aspectsTie") !== false ? facesNear(key, tokenDoc) : [];
    const aspects = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, L.tieAspect(v, (role) => L.faceForRole(role, near)?.name ?? null)]));
    const shown = name ?? (home === "token" ? tokenDoc?.name : L.getRecord().subjects?.[key]?.name) ?? "";
    // 1.82.0: she, he or they as every read of them says it, so what the GM pins agrees.
    const masked = !!entryNow?.mask?.masked && !entryNow.mask.revealed;
    const who = actor && !given ? L.voicePerson?.(actor, { people: true, shown, persona: L.personaOf?.(tokenDoc) ?? null, disguised: masked || (!!tokenDoc && !!L.openerDisguised?.({ tokenName: tokenDoc.name, actorName: actor.name })) }) ?? null : null;
    // Kept as Tells and Heart, the read is the composed one without the moment (0.162.0): a page never says "it is late".
    const base = L.setting("momentReads") !== false ? L.composeRead({ name: shown, aspects, traits, seed, t, sections: L.sectionsSaidAs({}, who) }) : null;
    return { home, key, seed, tokenId: tokenDoc?.id ?? null, sceneId: tokenDoc?.parent?.id ?? null, state: st, raw, aspects, traits, read: base ?? L.aspectRead(aspects, { name: shown, seed, t }) };
  };
  /** Tells and Heart from aspects, as written to a page: how they look and their Tells together, then their Heart. */
  L.aspectSections = (use) => ({ Tells: [...use.read.common, ...use.read.learned].join(" "), Heart: use.read.secret.join(" ") });
  const aspectCard = ({ name, aspects, home, kept = false }) => {
    const list = L.ASPECT_KINDS.map((k) => `<li><b>${L.escape(t(`LOREKEEPER.Aspects.Kind.${k}`))}:</b> ${L.escape(aspects[k] ?? "")}</li>`).join("");
    const acts = kept ? `<p class="lk-muted">${L.escape(t(home === "record" ? "LOREKEEPER.Aspects.CardKept" : "LOREKEEPER.Aspects.CardKeptToken", { name }))}</p>` : `<div class="lk-truth-picks"><button type="button" data-lk-aspects="keep">${L.escape(t("LOREKEEPER.Aspects.Keep"))}</button><button type="button" data-lk-aspects="roll">${L.escape(t("LOREKEEPER.Aspects.Roll"))}</button>${home === "record" ? `<button type="button" data-lk-aspects="edit">${L.escape(t("LOREKEEPER.Aspects.Edit"))}</button>` : ""}</div>`;
    return `<div class="lk-truth lk-aspects-card"><p class="lk-truth-ask">${L.escape(t("LOREKEEPER.Aspects.CardHead", { name }))}</p><ul>${list}</ul>${acts}</div>`;
  };
  /** The GM's card after a read gave a face aspects (32B). */
  L.askAspects = async (use) => {
    const gms = (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
    try { await ChatMessage.create({ content: aspectCard(use), speaker: L.speaker(), whisper: gms, flags: { [L.ID]: { aspects: { key: use.key, tokenId: use.tokenId, sceneId: use.sceneId, name: use.name, home: use.home } } } }); } catch (err) { warn("aspects", err); }
  };
  const aspectToken = (q) => game.scenes?.get?.(q.sceneId)?.tokens?.get?.(q.tokenId) ?? null;
  /** Keep (Tells and Heart onto the page, or kept on the token), Roll again (every kind not kept), or open the dossier's panel. */
  L.answerAspects = async (message, act) => {
    const q = message?.flags?.[L.ID]?.aspects;
    if (!game.user?.isGM || !q) return;
    const tokenDoc = aspectToken(q);
    if (act === "edit") { L.openDossier?.({ key: q.key }); return; }
    // 0.175.0 (audit): the lead GM keeps or rolls, one press at a time, so two GM screens never write over each other.
    if (!L.isLeadGM()) return L.sendGmPick({ what: "aspects", messageId: message.id, pick: act });
    return pickSerial(async () => aspectsNow(game.messages?.get?.(message.id) ?? message, q, tokenDoc, act));
  };
  const aspectsNow = async (message, q, tokenDoc, act) => {
    if (message?.flags?.[L.ID]?.aspects?.kept) return;
    let use = L.aspectsFor({ tokenDoc, key: q.key, name: q.name, home: q.home });
    if (act === "roll") {
      // Roll again is the GM's word: what a read told of them is let go too (0.191.0).
      const { told: _was, ...rest } = use.state ?? {};
      const state = L.rerollAspects(rest);
      await L.saveAspectState({ home: use.home, key: q.key, tokenDoc }, state);
      use = L.aspectsFor({ tokenDoc, key: q.key, name: q.name, state, home: q.home });
      await message.update({ content: aspectCard({ ...use, name: q.name }) });
      return;
    }
    if (act === "keep") {
      if (use.home === "record") await L.syncDramatis(L.getRecord(), q.key, { sections: L.aspectSections(use) });
      await L.saveAspectState({ home: use.home, key: q.key, tokenDoc }, { ...use.state, saved: true, stats: true });
      await message.update({ content: aspectCard({ ...use, name: q.name, kept: true }), [`flags.${L.ID}.aspects.kept`]: true });
    }
  };
  L.decorateAspects = (message, html) => {
    if (!message?.flags?.[L.ID]?.aspects) return;
    html?.querySelectorAll?.("[data-lk-aspects]")?.forEach((b) => b.addEventListener("click", () => { b.disabled = true; L.answerAspects(message, b.dataset.lkAspects).catch((err) => warn("aspects", err)); }));
  };
  /** The tables window (32C): the campaign's voice, a box per kind, Tie to your world, Try it. */
  L.openAspectTables = async () => {
    if (!game.user?.isGM) return;
    const tone = L.openerSetNow?.() ?? "plain";
    const tables = L.aspectTablesNow();
    const box = (k) => `<label class="lk-asp-table"><b>${L.escape(t(`LOREKEEPER.Aspects.Kind.${k}`))}</b><textarea name="${k}" rows="6">${L.escape(tables[k].join("\n"))}</textarea></label>`;
    const content = `<p class="lk-muted">${L.escape(t("LOREKEEPER.Aspects.TablesHint"))}</p><div class="lk-asp-tables">${L.ASPECT_KINDS.map(box).join("")}</div>`
      + `<label class="lk-asp-tie"><input type="checkbox" name="tie"${L.setting("aspectsTie") !== false ? " checked" : ""}> ${L.escape(t("LOREKEEPER.Aspects.Tie"))}</label>`
      + `<div class="lk-asp-try"><button type="button" data-lk-asp-try><i class="fa-solid fa-dice"></i> ${L.escape(t("LOREKEEPER.Aspects.Try"))}</button><p class="lk-asp-sample"></p></div>`;
    const read = (form) => Object.fromEntries(L.ASPECT_KINDS.map((k) => [k, String(form.elements[k]?.value ?? "").split("\n").map((x) => x.trim()).filter(Boolean)]));
    let tries = 0;
    const got = await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.Aspects.TablesFor", { tone: t(`LOREKEEPER.OpenerVoice.${tone}`) }) }, content, classes: ["lk-asp-dialog"], position: { width: 720 }, rejectClose: false,
      render: (event, dialog) => {
        const root = dialog?.element ?? event?.target?.element;
        root?.querySelector?.("[data-lk-asp-try]")?.addEventListener("click", () => {
          const form = root.querySelector("form"); const sample = t("LOREKEEPER.Aspects.TrySample"); const seed = `try|${++tries}`;
          const a = L.rollAspects(seed, read(form));
          const tied = Object.fromEntries(Object.entries(a).map(([k, v]) => [k, L.tieAspect(v)]));
          const r = (L.setting("momentReads") !== false ? L.composeRead({ name: sample, aspects: tied, seed, t }) : null) ?? L.aspectRead(tied, { name: sample, seed, t });
          root.querySelector(".lk-asp-sample").textContent = [...r.common, ...r.learned, ...r.secret].join(" ");
        });
      },
      buttons: [{ action: "save", label: t("LOREKEEPER.Aspects.SaveTables"), default: true, callback: (ev, button) => ({ tables: read(button.form), tie: button.form.elements.tie.checked }) },
        { action: "reset", label: t("LOREKEEPER.Aspects.Reset"), callback: () => ({ reset: true }) }, { action: "cancel", label: t("LOREKEEPER.Mood.Cancel") }] });
    if (!got || typeof got !== "object") return;
    const all = structuredClone(L.setting("aspectTables") ?? {});
    if (got.reset) delete all[tone];
    else {
      const base = L.aspectTables(tone, {}, { t });
      // Only a kind the GM changed is kept as theirs, so the module's own lines still reach the rest.
      all[tone] = Object.fromEntries(L.ASPECT_KINDS.filter((k) => JSON.stringify(got.tables[k]) !== JSON.stringify(base[k]) && got.tables[k].length).map((k) => [k, got.tables[k]]));
      await game.settings.set(L.ID, "aspectsTie", !!got.tie);
    }
    await game.settings.set(L.ID, "aspectTables", all);
  };

  // ---- Tells and Heart for your campaign (0.116.0) ----
  /** This world's campaign voice: the GM's where written, else the campaign's own. */
  L.campaignVoiceNow = () => L.campaignVoiceFor(L.campaignNow?.() ?? null, L.setting("campaignVoice") ?? {}, { tone: L.openerSetNow?.() ?? "plain", t });
  const campaignTitle = () => { const p = L.packById?.(L.campaignNow?.()); return p ? (p.titleKey ? t(p.titleKey) : p.title) : ""; };
  const peopleNames = () => Object.values(L.getRecord().subjects ?? {}).filter((e) => (e?.kind ?? "People") === "People" && !e.extra).flatMap((e) => [e.name, e.mask?.realName]).filter(Boolean);
  /** The campaign voice window (33C): the setting, words used and never used, what stays secret. */
  L.openCampaignVoice = async () => {
    if (!game.user?.isGM) return;
    const v = L.campaignVoiceNow();
    const row = (name, label, value, rows = 2) => `<label class="lk-cv-row"><b>${L.escape(t(label))}</b><textarea name="${name}" rows="${rows}">${L.escape(value)}</textarea></label>`;
    const content = `<p class="lk-muted">${L.escape(t("LOREKEEPER.CampVoice.ButtonHintAi"))}</p>${row("setting", "LOREKEEPER.CampVoice.Setting", v.setting, 3)}${row("use", "LOREKEEPER.CampVoice.Use", v.use.join(", "))}${row("never", "LOREKEEPER.CampVoice.Never", v.never.join(", "))}${row("secrets", "LOREKEEPER.CampVoice.Secrets", v.secrets.join("\n"), 4)}`;
    const got = await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.CampVoice.Title", { campaign: campaignTitle() || t("LOREKEEPER.CampVoice.World") }) }, content, classes: ["lk-cv-dialog"], position: { width: 640 }, rejectClose: false,
      buttons: [{ action: "save", label: t("LOREKEEPER.CampVoice.Save"), default: true, callback: (ev, button) => Object.fromEntries(["setting", "use", "never", "secrets"].map((k) => [k, button.form.elements[k].value])) },
        { action: "reset", label: t("LOREKEEPER.CampVoice.Reset"), callback: () => ({ reset: true }) }, { action: "cancel", label: t("LOREKEEPER.Mood.Cancel") }] });
    if (!got || typeof got !== "object") return;
    const all = structuredClone(L.setting("campaignVoice") ?? {});
    const id = L.campaignNow?.() ?? "world";
    if (got.reset) delete all[id];
    else all[id] = { setting: got.setting.trim(), use: got.use.split(/[,\n]/).map((x) => x.trim()).filter(Boolean), never: got.never.split(/[,\n]/).map((x) => x.trim()).filter(Boolean), secrets: got.secrets.split("\n").map((x) => x.trim()).filter(Boolean) };
    await game.settings.set(L.ID, "campaignVoice", all);
  };
  /** Tells and Heart onto a face's page, the old pair kept for Step back; `seenId` marks one change taken. */
  L.saveTellsNow = async (key, { tells, heart, why = "" }, { seenId = null } = {}) => {
    if (!game.user?.isGM) return false;
    const old = L.pageSections?.(key) ?? {};
    let sections = null;
    await L.serial(async () => {
      const next = structuredClone(L.getRecord());
      if (!next.subjects?.[key]) return;
      const got = L.saveTellsState(next.subjects[key], { tells, heart, why }, { old, seenId });
      next.subjects[key] = got.entry; sections = got.sections;
      await L.saveRecord(next);
    });
    if (!sections) return false;
    await L.syncDramatis(L.getRecord(), key, { sections });
    L.refreshDossiers?.();
    return true;
  };
  L.stepBackTellsNow = async (key) => {
    if (!game.user?.isGM) return false;
    let sections = null;
    await L.serial(async () => {
      const next = structuredClone(L.getRecord());
      const got = L.stepBackState(next.subjects?.[key]);
      if (!got) return;
      next.subjects[key] = got.entry; sections = got.sections;
      await L.saveRecord(next);
    });
    if (!sections) return false;
    await L.syncDramatis(L.getRecord(), key, { sections });
    ui.notifications?.info?.(t("LOREKEEPER.TH.SteppedBack", { name: L.getRecord().subjects?.[key]?.name ?? "" }));
    L.refreshDossiers?.();
    return true;
  };
  /** What changed for a face since its Tells and Heart were written (33B): since then, or since the last session began. */
  L.tellsChangesNow = (key) => L.tellsChanges(L.getRecord().subjects?.[key], L.pageSections?.(key) ?? {}, { since: L.lastSessionSince?.() ?? null, t });
  /** Use it, Change words (the writer, the change in hand) or Keep the old one. */
  L.takeTellsChange = async (key, id, act) => {
    if (!game.user?.isGM) return;
    const ch = L.tellsChangesNow(key).find((x) => x.id === id);
    if (!ch) return;
    const now = L.pageSections?.(key) ?? {};
    if (act === "use") { await L.saveTellsNow(key, { tells: ch.tells, heart: now.Heart ?? "", why: ch.cause }, { seenId: id }); return; }
    if (act === "change") { await L.openTellsWriter(key, { change: ch.cause, start: { tells: ch.tells, heart: now.Heart ?? "" }, changeId: id }); return; }
    await L.serial(async () => { const next = structuredClone(L.getRecord()); const e = next.subjects?.[key]; if (!e) return; e.tellsSeen = [...new Set([...(e.tellsSeen ?? []), id])]; await L.saveRecord(next); });
    L.refreshDossiers?.();
  };
  /**
   * The writer (33A and 33C): drafts from the page in the campaign's voice, a draft at a time; Copy for Claude and the answer read
   * back; the checks under every change; Fix it for me; Save, or Save the clean lines.
   */
  L.openTellsWriter = async (key, { change = null, start = null, changeId = null } = {}) => {
    const e = L.getRecord().subjects?.[key];
    if (!game.user?.isGM || !e) return;
    const name = e.mask?.realName || e.name;
    // The page as players hear it (0.160.0): the book's first look laid on, and its newer Tells and Heart where the page still has old ones.
    let profile = null;
    try { profile = L.profileFor?.(await L.readyProfileBook?.(), L.allFaceNames?.(e, L.actorsOfFace?.(key)) ?? [name])?.profile ?? null; } catch { profile = null; }
    const sections = L.withGlance(L.pageSections?.(key) ?? {}, profile);
    const voice = L.campaignVoiceNow();
    const tone = L.openerSetNow?.() ?? "plain";
    let seed = 0;
    const glance = String(sections.Glance ?? "").trim();
    const draft = () => L.draftTellsHeart(sections, { name, tone, seed: `${key}|${seed}`, tables: L.aspectTablesNow(), t, voice, people: peopleNames(), glance });
    let d = draft();
    const first = { tells: String(start?.tells ?? sections.Tells ?? "").trim(), heart: String(start?.heart ?? sections.Heart ?? "").trim() };
    const pools = { tells: [...(first.tells ? [first.tells] : []), ...d.tells.filter((x) => x !== first.tells)], heart: [...(first.heart ? [first.heart] : []), ...d.heart.filter((x) => x !== first.heart)] };
    const at = { tells: 0, heart: 0 };
    const chip = (x) => `<span class="lk-th-chip">${L.escape(t(`LOREKEEPER.TH.From.${x.from}`))}: ${L.escape(x.text)}</span>`;
    const kept = d.keptOut.map((k) => (k === "only" ? t("LOREKEEPER.TH.KeptOnly") : k)).join(", ");
    const box = (which, rows) => `<div class="lk-th-box"><div class="lk-th-bar"><b>${L.escape(t(`LOREKEEPER.TH.${which === "tells" ? "Tells" : "Heart"}`))}</b><span class="lk-th-of lk-muted" data-of="${which}"></span>`
      + `<button type="button" data-th="prev" data-which="${which}" title="${L.escape(t("LOREKEEPER.TH.Prev"))}" aria-label="${L.escape(t("LOREKEEPER.TH.Prev"))}"><i class="fa-solid fa-chevron-left"></i></button>`
      + `<button type="button" data-th="next" data-which="${which}" title="${L.escape(t("LOREKEEPER.TH.Next"))}" aria-label="${L.escape(t("LOREKEEPER.TH.Next"))}"><i class="fa-solid fa-chevron-right"></i></button></div><textarea name="${which}" rows="${rows}"></textarea></div>`;
    const content = `<div class="lk-th"><p class="lk-th-head"><span class="lk-muted">${L.escape(t("LOREKEEPER.TH.VoiceIs", { tone: campaignTitle() || t(`LOREKEEPER.OpenerVoice.${tone}`) }))}</span><button type="button" data-th="voice"><i class="fa-solid fa-feather"></i> ${L.escape(t("LOREKEEPER.CampVoice.Button"))}</button></p>`
      + (change ? `<p class="lk-th-change">${L.escape(t("LOREKEEPER.TH.Changed", { cause: change }))}</p>` : "")
      + (d.read.length ? `<div class="lk-th-read"><span class="lk-muted">${L.escape(t("LOREKEEPER.TH.ReadFrom"))}</span>${d.read.map(chip).join("")}</div>` : `<p class="lk-muted">${L.escape(t("LOREKEEPER.TH.NothingAi"))}</p>`)
      + (kept ? `<p class="lk-th-kept">${L.escape(t("LOREKEEPER.TH.KeptOut", { what: kept }))}</p>` : "")
      + box("tells", 3) + box("heart", 2) + `<div class="lk-th-checks"></div>`
      + `<div class="lk-th-tools"><button type="button" data-th="again"><i class="fa-solid fa-dice"></i> ${L.escape(t("LOREKEEPER.TH.Again"))}</button><button type="button" data-th="copy"><i class="fa-solid fa-copy"></i> ${L.escape(t("LOREKEEPER.TH.CopyAi"))}</button><button type="button" data-th="fix"><i class="fa-solid fa-wand-magic-sparkles"></i> ${L.escape(t("LOREKEEPER.TH.Fix"))}</button></div>`
      + `<details class="lk-th-paste"><summary>${L.escape(t("LOREKEEPER.TH.PasteAi"))}</summary><textarea name="answer" rows="4" placeholder="${L.escape(t("LOREKEEPER.TH.PasteHint"))}"></textarea><button type="button" data-th="use">${L.escape(t("LOREKEEPER.TH.UseAnswer"))}</button></details><p class="lk-th-note lk-muted"></p></div>`;
    const values = (form) => ({ tells: String(form.elements.tells?.value ?? "").trim(), heart: String(form.elements.heart?.value ?? "").trim() });
    const got = await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.TH.Title", { name }) }, content, classes: ["lk-th-dialog"], position: { width: 640 }, rejectClose: false,
      render: (event, dialog) => {
        const root = dialog?.element ?? event?.target?.element;
        const form = root?.querySelector?.("form");
        if (!form) return;
        const note = (k) => { const p = root.querySelector(".lk-th-note"); if (p) p.textContent = k ? t(k) : ""; };
        const checks = () => {
          const out = L.checkTellsHeart(values(form), sections, { name, voice, glance });
          root.querySelector(".lk-th-checks").innerHTML = out.map((c) => `<span class="lk-th-check ${c.ok ? "ok" : "bad"}"><i class="fa-solid ${c.ok ? "fa-check" : "fa-triangle-exclamation"}"></i> ${L.escape(t(`LOREKEEPER.TH.Check.${c.id}`))}${c.hits.length ? `: ${L.escape(c.hits.join(", "))}` : ""}</span>`).join("");
        };
        const show = (which) => {
          const list = pools[which];
          form.elements[which].value = list[at[which]] ?? "";
          const of = root.querySelector(`[data-of="${which}"]`);
          if (of) of.textContent = !list.length ? "" : at[which] === 0 && first[which] ? t(start?.[which] && start[which] !== sections[which === "tells" ? "Tells" : "Heart"] ? "LOREKEEPER.TH.Offered" : "LOREKEEPER.TH.Yours") : t("LOREKEEPER.TH.Of", { n: at[which] + (first[which] ? 0 : 1), of: list.length - (first[which] ? 1 : 0) });
        };
        show("tells"); show("heart"); checks();
        form.elements.tells.addEventListener("input", checks); form.elements.heart.addEventListener("input", checks);
        root.querySelectorAll("[data-th]").forEach((b) => b.addEventListener("click", async () => {
          const act = b.dataset.th, which = b.dataset.which;
          if (act === "prev" || act === "next") { const n = pools[which].length; if (n) { at[which] = (at[which] + (act === "next" ? 1 : n - 1)) % n; show(which); checks(); } return; }
          if (act === "again") {
            seed += 1; d = draft();
            for (const w of ["tells", "heart"]) { pools[w] = [...(first[w] ? [first[w]] : []), ...d[w].filter((x) => x !== first[w])]; at[w] = first[w] && pools[w].length > 1 ? 1 : 0; show(w); }
            checks(); return;
          }
          if (act === "fix") { const f = L.fixTellsHeart(values(form), sections, { name, voice }); form.elements.tells.value = f.tells; form.elements.heart.value = f.heart; checks(); return; }
          if (act === "voice") { await L.openCampaignVoice(); return; }
          if (act === "copy") {
            const text = L.claudePrompt({ name, sections, voice: L.campaignVoiceNow(), campaign: campaignTitle(), change: change ?? "", glance, t });
            try { await navigator.clipboard.writeText(text); note("LOREKEEPER.TH.CopiedAi"); }
            catch {
              // Some browsers refuse the clipboard to a page; the older copy of a selected box still works in most, and else it is there to copy by hand.
              const box = form.elements.answer; box.value = text; box.closest("details").open = true; box.focus(); box.select();
              let done = false; try { done = !!globalThis.document.execCommand?.("copy"); } catch { done = false; }
              if (done) { box.value = ""; note("LOREKEEPER.TH.CopiedAi"); } else note("LOREKEEPER.TH.CopyFailed");
            }
            root.querySelector(".lk-th-paste").open = true;
            return;
          }
          if (act === "use") {
            const a = L.parseTellsAnswer(form.elements.answer.value);
            if (!a.tells && !a.heart) { note("LOREKEEPER.TH.NoAnswer"); return; }
            if (a.tells) form.elements.tells.value = a.tells;
            if (a.heart) form.elements.heart.value = a.heart;
            note(""); checks();
          }
        }));
      },
      buttons: [{ action: "save", label: t("LOREKEEPER.TH.Save"), default: true, callback: (ev, button) => values(button.form) },
        { action: "clean", label: t("LOREKEEPER.TH.SaveClean"), callback: (ev, button) => L.fixTellsHeart(values(button.form), sections, { name, voice }) },
        { action: "cancel", label: t("LOREKEEPER.Mood.Cancel") }] });
    if (!got || typeof got !== "object" || (!got.tells && !got.heart)) return;
    if (await L.saveTellsNow(key, { tells: got.tells, heart: got.heart, why: change ?? "" }, { seenId: changeId })) ui.notifications?.info?.(t("LOREKEEPER.TH.Saved", { name }));
  };

  /** The GM sets a token's mood and what they want from the party for the scene, or clears them (28A, 31A). */
  L.pickMood = async (tokenDoc) => {
    if (!game.user?.isGM || !tokenDoc) return;
    const select = (name, list, now, words) => `<label class="lk-mood-row"><span>${L.escape(t(words))}</span><select name="${name}"><option value="">${L.escape(t("LOREKEEPER.Mood.None"))}</option>${list.map((x) => `<option value="${x}"${x === now ? " selected" : ""}>${L.escape(t(`LOREKEEPER.${name === "mood" ? "Mood" : "Intent"}.Name.${x}`))}</option>`).join("")}</select></label>`;
    const marked = L.memoryMarks(tokenDoc).at(-1)?.kind ?? "";
    const remember = `<label class="lk-mood-row"><span>${L.escape(t("LOREKEEPER.Memory.Row"))}</span><select name="memory"><option value="">${L.escape(t("LOREKEEPER.Mood.None"))}</option>${L.MEMORIES.map((x) => `<option value="${x}"${x === marked ? " selected" : ""}>${L.escape(t(`LOREKEEPER.Memory.Kind.${x}`))}</option>`).join("")}</select></label><p class="lk-muted lk-mood-hint">${L.escape(t("LOREKEEPER.Memory.RowHint"))}</p>`;
    const content = `<p>${L.escape(t("LOREKEEPER.Mood.Ask"))}</p>${select("mood", L.MOODS, moodOf(tokenDoc), "LOREKEEPER.Mood.Row")}${select("intent", L.INTENTS, intentOf(tokenDoc), "LOREKEEPER.Intent.Row")}${remember}`;
    const got = await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.Mood.Scene", { name: tokenDoc.name }) }, content, classes: ["lk-mood-dialog"], rejectClose: false,
      buttons: [{ action: "save", label: t("LOREKEEPER.Mood.Save"), default: true, callback: (ev, button) => ({ mood: button.form.elements.mood.value, intent: button.form.elements.intent.value, memory: button.form.elements.memory?.value ?? "" }) }, { action: "cancel", label: t("LOREKEEPER.Mood.Cancel") }] });
    if (!got || typeof got !== "object") return;
    const update = {};
    update[L.MOODS.includes(got.mood) ? `flags.${L.ID}.mood` : `flags.${L.ID}.-=mood`] = L.MOODS.includes(got.mood) ? got.mood : null;
    update[L.INTENTS.includes(got.intent) ? `flags.${L.ID}.intent` : `flags.${L.ID}.-=intent`] = L.INTENTS.includes(got.intent) ? got.intent : null;
    await tokenDoc.update(update);
    // What the party did to them (0.163.0): a new mark only when it changed, so saving a mood never marks twice.
    if ((got.memory ?? "") !== marked) await L.markMemory(tokenDoc, got.memory || null);
  };

  /** Is it true? (28B): a card for the GM alone after an Insight read, to tap what is true of what the person just said. */
  L.askTruth = async ({ userId, name, band, seed, character, traits = [] }) => {
    const gms = (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
    const buttons = L.TRUTHS.map((x) => `<button type="button" data-lk-truth="${x}">${L.escape(t(`LOREKEEPER.Truth.Pick.${x}`))}</button>`).join("");
    const content = `<div class="lk-truth"><p class="lk-truth-ask">${L.escape(t("LOREKEEPER.Truth.AskWhen", { character, name }))}</p><div class="lk-truth-picks">${buttons}</div></div>`;
    try { await ChatMessage.create({ content, speaker: L.speaker(), whisper: gms, flags: { [L.ID]: { truth: { userId, name, band, seed, character, traits } } } }); } catch (err) { warn("truth", err); }
  };
  /** The GM's tap: the reader gets the tell (and from the second band what it means); the card says what was told. */
  L.answerTruth = async (message, pick) => {
    const q = message?.flags?.[L.ID]?.truth;
    if (!game.user?.isGM || !q || q.answered || !L.TRUTHS.includes(pick)) return;
    // 0.175.0 (audit): two GMs tapping at once told the reader twice. The lead GM tells it, once, marking the card answered before the
    // next tap is looked at; another GM's tap is sent to it.
    if (!L.isLeadGM()) return L.sendGmPick({ what: "truth", messageId: message.id, pick });
    return pickSerial(async () => { const now = game.messages?.get?.(message.id) ?? message; if (!now?.flags?.[L.ID]?.truth?.answered) await truthNow(now, q, pick); });
  };
  const truthNow = async (message, q, pick) => {
    // 0.127.0 (review): the Heart's cue can name another face; a masked one is said by the name the players know, as an Insight read says it.
    const record = L.getRecord();
    const lines = L.truthLines(pick, q.band, { name: q.name, seed: q.seed, heart: L.pageSections?.(q.seed)?.Heart ?? "", traits: q.traits ?? [], tone: L.openerSetNow?.() ?? "plain", t }).map((l) => L.maskLabel(record, l));
    const gms = (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
    const content = `<div class="lk-whisper"><p class="lk-glimpse">${L.escape(t("LOREKEEPER.Truth.Lead", { name: q.name }))}</p>${lines.map((l) => `<p class="lk-truth-line">${L.escape(l)}</p>`).join("")}</div>`;
    await ChatMessage.create({ content, speaker: L.speaker(), whisper: [...new Set([q.userId, ...gms])], flags: { [L.ID]: { glimpse: true } } });
    await message.update({ content: `<div class="lk-truth"><p class="lk-truth-ask">${L.escape(t("LOREKEEPER.Truth.Told", { character: q.character, name: q.name, pick: t(`LOREKEEPER.Truth.Pick.${pick}`) }))}</p></div>`, [`flags.${L.ID}.truth.answered`]: pick });
  };
  L.decorateTruth = (message, html) => {
    if (!message?.flags?.[L.ID]?.truth || message.flags[L.ID].truth.answered) return;
    html?.querySelectorAll?.("[data-lk-truth]")?.forEach((b) => b.addEventListener("click", () => { b.disabled = true; L.answerTruth(message, b.dataset.lkTruth).catch((err) => warn("truth", err)); }));
  };

  // ---- The GM's preview (1.2.0, the owner's pick A1) ----
  /**
   * What a read of this token would say at each band, before anyone rolls: a person as Insight reads them (their own lines,
   * else their details with the moment woven in), a creature as its lore stands. Nothing is claimed: a preview never uses a
   * line up, so the read that follows can still say it.
   */
  L.previewRead = async (tokenDoc) => {
    const actor = tokenDoc?.actor ?? null;
    if (!actor) return null;
    const record = L.getRecord();
    const asToken = L.subjectFromToken(tokenDoc);
    const entry = record.subjects?.[asToken.key] ?? null;
    const subject = L.personSubject(asToken, { actor, entry, talkers: L.setting("talkersRead") !== false });
    const empty = () => Object.fromEntries(L.BANDS.map((b) => [b, []]));
    const person = (subject.kind ?? "People") === "People" && !L.isBody(actor);
    if (!person) {
      const got = await L.loreFor(subject, { warn: false }).catch(() => null);
      const bands = empty();
      for (const b of L.BANDS) bands[b] = got?.harvested?.[b] ?? [];
      return { name: tokenDoc.name, kind: "creature", subjectKind: subject.kind ?? "Beasts", bands, use: null };
    }
    const persona = L.personaOf?.(tokenDoc);
    const personaRead = !!persona && !persona.face;
    const faceBook = personaRead ? null : L.profileFor?.(await L.readyProfileBook?.(), [...(subject.names ?? []), subject.name, entry?.name]);
    const sections = await saidAs({ tokenDoc, actor, subject, entry, persona, sections: L.withGlance(L.socialSectionsFor(tokenDoc, () => L.pageSections?.(subject.key) ?? {}), faceBook?.profile) });
    let read = L.socialRead(sections, { t });
    const ownLines = !!read;
    const aspectsOn = L.setting("aspectsOn") !== false;
    const use = !personaRead && aspectsOn ? L.aspectsFor({ tokenDoc, key: subject.key }) : null;
    if (!read && use) read = use.read;
    if (L.setting("momentReads") !== false && !L.ownReadLines(sections) && L.readablePerson(actor)) {
      const asp = personaRead ? L.personaAspectsNow?.(tokenDoc, { claim: false }) : use?.aspects ?? null;
      const name = personaRead ? (persona.first || tokenDoc.name) : use?.home === "token" ? tokenDoc.name : (entry?.name || subject.name);
      const seed = personaRead ? `Token.${tokenDoc.id}` : use?.seed ?? subject.key;
      const composed = L.composeRead({ name, sections, aspects: asp, traits: L.statTraits(actor, { name: tokenDoc.name }), moment: L.momentNow(tokenDoc, { sections, aspects: asp, entry: personaRead ? null : entry }), seed, t, fresh: L.freshFor(seed, name, false) });
      if (composed) read = composed;
    }
    const bands = empty();
    for (const b of L.BANDS) bands[b] = [...(read?.[b] ?? [])];
    const shown = personaRead || use?.home === "token" ? tokenDoc.name : (entry?.name || subject.name);
    return { name: shown, kind: "person", subjectKind: "People", bands, use: use && !ownLines && !L.ownReadLines(sections) ? { ...use, name: shown } : null, kept: !!use?.state?.saved };
  };
  /** The preview's body: the three bands side by side, then Pin and Roll again when the read comes from rolled details. */
  L.previewHtml = (p, { t: tr = t, bandName = (b) => tr(`LOREKEEPER.Band.${b}`) } = {}) => {
    if (!p) return `<p class="lk-muted">${L.escape(tr("LOREKEEPER.Preview.None"))}</p>`;
    const col = (b) => `<section class="lk-preview-band lk-preview-${b}"><h3>${L.escape(bandName(b))}</h3>${(p.bands[b] ?? []).length ? p.bands[b].map((l) => `<p>${L.escape(l)}</p>`).join("") : `<p class="lk-muted">${L.escape(tr("LOREKEEPER.Preview.Nothing"))}</p>`}</section>`;
    const note = tr(p.kind === "creature" ? "LOREKEEPER.Preview.CreatureNote" : "LOREKEEPER.Preview.PersonNote");
    const acts = p.use ? `<div class="lk-preview-acts">${p.kept ? `<span class="lk-muted">${L.escape(tr("LOREKEEPER.Preview.Pinned"))}</span>` : `<button type="button" data-action="previewPin"><i class="fa-solid fa-thumbtack"></i> ${L.escape(tr("LOREKEEPER.Preview.Pin"))}</button>`}<button type="button" data-action="previewRoll"><i class="fa-solid fa-dice"></i> ${L.escape(tr("LOREKEEPER.Preview.Roll"))}</button></div>` : "";
    return `<div class="lk-preview"><p class="lk-preview-head"><b>${L.escape(p.name)}</b> <span class="lk-muted">${L.escape(note)}</span></p><div class="lk-preview-bands">${L.BANDS.map(col).join("")}</div>${acts}</div>`;
  };
  let previewWin = null;
  const previewClass = () => class LorekeeperPreview extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-preview", tag: "div", classes: ["lorekeeper", "lorekeeper-preview"], window: { title: "LOREKEEPER.Preview.Title", icon: "fa-solid fa-eye", resizable: true }, position: { width: 760, height: "auto" } };
    tokenDoc = null; last = null;
    async _renderHTML() {
      this.last = await L.previewRead(this.tokenDoc).catch((err) => { warn("preview", err); return null; });
      const words = L.bandWordsNow?.();
      return L.previewHtml(this.last, { t, bandName: (b) => L.bandName?.(b, { kind: this.last?.subjectKind ?? "People", words, t }) ?? t(`LOREKEEPER.Band.${b}`) });
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      const go = (action, fn) => { for (const el of content.querySelectorAll(`[data-action="${action}"]`)) el.addEventListener("click", (ev) => { ev.preventDefault(); el.disabled = true; Promise.resolve(fn()).then(() => this.render()).catch((err) => warn("preview", err)); }); };
      const use = () => this.last?.use;
      go("previewRoll", async () => { const u = use(); if (!u) return; const { told: _was, ...rest } = u.state ?? {}; await L.saveAspectState({ home: u.home, key: u.key, tokenDoc: this.tokenDoc }, L.rerollAspects(rest)); });
      go("previewPin", async () => {
        const u = use(); if (!u) return;
        if (u.home === "record") await L.syncDramatis(L.getRecord(), u.key, { sections: L.aspectSections(u) });
        await L.saveAspectState({ home: u.home, key: u.key, tokenDoc: this.tokenDoc }, { ...u.state, saved: true, stats: true });
      });
    }
    async close(options) { previewWin = null; return super.close(options); }
  };
  // ---- Two who read alike (1.2.0, the owner's picks B1 and B3) ----
  /** The people on a scene read from their details (no lines of their own, no persona), as the next read would give them. */
  const alikePeople = (scene) => (scene?.tokens?.contents ?? []).filter((d) => !d.hidden && L.isNpcActor(d.actor) && !L.isBody(d.actor) && L.readablePerson(d.actor)).flatMap((d) => {
    const persona = L.personaOf?.(d);
    if (persona && !persona.face) return [];
    const subject = L.personSubject(L.subjectFromToken(d), { actor: d.actor, entry: L.getRecord().subjects?.[L.subjectFromToken(d).key] ?? null, talkers: L.setting("talkersRead") !== false });
    if ((subject.kind ?? "People") !== "People") return [];
    if (L.ownReadLines(L.socialSectionsFor(d, () => L.pageSections?.(subject.key) ?? {}))) return [];
    try {
      const use = L.aspectsFor({ tokenDoc: d, key: subject.key });
      return [{ id: d.id, name: d.name, aspects: use.raw, first: use.read?.common?.[0] ?? "", key: subject.key }];
    } catch (err) { warn("alike", err); return []; }
  });
  /** The pairs on this scene that would read alike, for the GM: none with details off. */
  L.sceneAlike = (scene = globalThis.canvas?.scene) => {
    if (!game.user?.isGM || !scene || L.setting("aspectsOn") === false) return [];
    return L.alikePairs(alikePeople(scene), { left: scene.getFlag?.(L.ID, "alikeLeft") ?? [] });
  };
  /** Roll one again: the second of the pair gets new details. As Roll again on the GM's card, it is the GM's word: what a read told of them goes too. */
  L.alikeRoll = async (scene, tokenId) => {
    const d = scene?.tokens?.get?.(tokenId);
    if (!game.user?.isGM || !d) return;
    const subject = L.subjectFromToken(d);
    const use = L.aspectsFor({ tokenDoc: d, key: subject.key });
    const { told: _was, ...rest } = use.state ?? {};
    await L.saveAspectState({ home: use.home, key: subject.key, tokenDoc: d }, L.rerollAspects(rest));
  };
  /** Leave it: the GM says these two may be alike, and they are not shown again on this scene. */
  L.alikeLeave = async (scene, a, b) => {
    if (!game.user?.isGM || !scene) return;
    const left = [...(scene.getFlag?.(L.ID, "alikeLeft") ?? []), `${a}|${b}`].slice(-200);
    await scene.setFlag(L.ID, "alikeLeft", left);
  };
  // The thread on the map (B3): a dashed line between the two, a small chip at its middle, drawn for the GM alone.
  // Since 1.40.1 (the owner: only when I am on a token, and only with the ties button on) a pair's thread shows only while
  // the Ties tool is on and the GM hovers or selects one of the two.
  let alikeLayer = null, alikeTimer = null, alikeDrawn = [], alikeHover = null;
  /** The pairs to draw (pure): only with the Ties tool on, and only those touching a pointed token (hovered or selected). */
  L.alikeShown = (pairs = [], { on = false, point = [] } = {}) => {
    const at = new Set((point ?? []).filter(Boolean));
    return on && at.size ? pairs.filter((p) => at.has(p.a) || at.has(p.b)) : [];
  };
  const clearAlike = () => { try { alikeLayer?.destroy?.({ children: true }); } catch { /* gone with the canvas */ } alikeLayer = null; alikeDrawn = []; };
  const cssColour = (name, fallback) => { try { const v = getComputedStyle(globalThis.document.documentElement).getPropertyValue(name).trim(); const m = /^#([0-9a-f]{6})$/i.exec(v); return m ? parseInt(m[1], 16) : fallback; } catch { return fallback; } };
  const dashTo = (g, x1, y1, x2, y2, dash = 14, gap = 9) => {
    const len = Math.hypot(x2 - x1, y2 - y1); if (!len) return;
    const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    for (let at = 0; at < len; at += dash + gap) { const e = Math.min(len, at + dash); g.moveTo(x1 + ux * at, y1 + uy * at); g.lineTo(x1 + ux * e, y1 + uy * e); }
  };
  const alikeThread = (pair, colour) => {
    const ta = globalThis.canvas.tokens?.get?.(pair.a), tb = globalThis.canvas.tokens?.get?.(pair.b);
    if (!ta || !tb) return null;
    const box = new PIXI.Container();
    const g = new PIXI.Graphics();
    const ca = ta.center, cb = tb.center;
    if (typeof g.setStrokeStyle === "function") { dashTo(g, ca.x, ca.y, cb.x, cb.y); g.stroke({ width: 3, color: colour, alpha: 0.85 }); }
    else { g.lineStyle(3, colour, 0.85); dashTo(g, ca.x, ca.y, cb.x, cb.y); }
    box.addChild(g);
    const label = new PIXI.Text(t("LOREKEEPER.Alike.Chip"), { fontFamily: "Signika, sans-serif", fontSize: 18, fill: colour, stroke: 0x111111, strokeThickness: 4 });
    label.anchor?.set?.(0.5);
    label.position.set((ca.x + cb.x) / 2, (ca.y + cb.y) / 2);
    box.addChild(label);
    return box;
  };
  L.drawAlike = () => {
    clearTimeout(alikeTimer);
    clearAlike();
    try {
      const cv = globalThis.canvas;
      if (!game.user?.isGM || !cv?.ready || !cv.interface || !cv.scene || !globalThis.PIXI) return;
      const point = [alikeHover, ...(cv.tokens?.controlled ?? []).map((tk) => tk.id)];
      // 1.82.1: nothing would be drawn, so the pairs are not worked out: every token move read each face on the scene (129 copies of the record).
      if (!L.mapTiesOn?.() || !point.some(Boolean)) return;
      const pairs = L.alikeShown(L.sceneAlike(cv.scene), { on: true, point });
      if (!pairs.length) return;
      const colour = cssColour("--lk-mis", 0xe0956a);
      const root = new PIXI.Container();
      root.name = "lk-alike";
      root.eventMode = "none";
      for (const pair of pairs) { const th = alikeThread(pair, colour); if (th) { root.addChild(th); alikeDrawn.push(pair); } }
      const controls = cv.interface.children.indexOf(cv.controls);
      if (controls >= 0) cv.interface.addChildAt(root, controls); else cv.interface.addChild(root);
      alikeLayer = root;
    } catch (err) { warn("alike threads", err); }
  };
  L.drawAlikeSoon = () => { clearTimeout(alikeTimer); alikeTimer = setTimeout(() => L.drawAlike(), 300); };
  Hooks.on("canvasReady", () => L.drawAlikeSoon());
  Hooks.on("canvasTearDown", () => clearAlike());
  const alikeHere = (doc) => !!doc && doc.parent?.id === globalThis.canvas?.scene?.id;
  for (const hook of ["createToken", "deleteToken"]) Hooks.on(hook, (doc) => { if (alikeHere(doc)) L.drawAlikeSoon(); });
  Hooks.on("updateToken", (doc, change) => { if (alikeHere(doc) && ["x", "y", "hidden", "name", "flags", "actorId"].some((k) => k in (change ?? {}))) L.drawAlikeSoon(); });
  Hooks.on("updateScene", (doc, change) => { if (doc?.id === globalThis.canvas?.scene?.id && change?.flags?.[L.ID]) L.drawAlikeSoon(); });
  // Pointing (1.40.1): a hovered or selected token shows its pair's thread, with the Ties tool on.
  Hooks.on("hoverToken", (tk, hovered) => {
    if (!game.user?.isGM) return;
    if (!hovered && alikeHover !== tk?.id) return;
    const id = hovered ? tk?.id ?? null : null;
    if (id === alikeHover) return;
    alikeHover = id;
    if (L.mapTiesOn?.() || alikeLayer) { clearTimeout(alikeTimer); alikeTimer = setTimeout(() => L.drawAlike(), 40); }
  });
  Hooks.on("controlToken", () => { if (game.user?.isGM && (L.mapTiesOn?.() || alikeLayer)) { clearTimeout(alikeTimer); alikeTimer = setTimeout(() => L.drawAlike(), 60); } });
  for (const hook of ["updateSetting", "createSetting"]) Hooks.on(hook, (setting) => { if (setting?.key === `${L.ID}.record`) L.drawAlikeSoon(); });

  /** The GM's eye on the token's HUD: what a read would say, before anyone rolls. */
  L.hudPreview = (app, html) => {
    const tokenDoc = app?.object?.document ?? app?.document ?? null;
    if (!game.user?.isGM || !L.isNpcActor(tokenDoc?.actor)) return;
    const el = typeof html?.querySelector === "function" ? html : html?.[0];
    const col = el?.querySelector?.(".col.left") ?? el?.querySelector?.(".col.right");
    if (!col || col.querySelector(".lk-hud-preview")) return;
    const button = globalThis.document.createElement("button");
    button.type = "button";
    button.className = "control-icon lk-hud-preview";
    button.title = t("LOREKEEPER.Preview.Hud");
    button.innerHTML = '<i class="fa-solid fa-eye"></i>';
    button.addEventListener("click", (ev) => { ev.preventDefault(); L.openPreview(tokenDoc); });
    col.appendChild(button);
  };
  L.openPreview = (tokenDoc) => {
    if (!game.user?.isGM || !tokenDoc) return null;
    previewWin ??= new (previewClass())();
    previewWin.tokenDoc = tokenDoc;
    previewWin.render({ force: true, window: { title: t("LOREKEEPER.Preview.TitleOf", { name: tokenDoc.name }) } });
    return previewWin;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/glimpse-world.js");
