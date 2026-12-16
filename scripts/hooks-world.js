globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Hooks into the other modules and backstory faces, world side.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const warn = (what, err) => console.warn(`${L.ID} | ${what}`, err);
  const activeGM = () => !!game.user?.isGM && !(game.users?.activeGM && !game.users.activeGM.isSelf);
  const gmIds = () => (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);

  L.sizeUpMemory = new Map();
  /** Rollers the Second Throw said are throwing a failed check again, by actor id, with when (0.127.0, review). */
  L.secondThrowSpent = new Map();

  /** The next band of a face, sent to the named users with an intro, and a What befell line; nothing when the party holds all three or the sources have nothing. */
  const revealNext = async ({ key, userIds, intro, befell, by = {} }) => {
    const entry = L.getRecord().subjects[key];
    const subject = L.subjectOfKey?.(key);
    if (!entry || !subject) return false;
    const band = L.nextBand(entry);
    if (!band) return false;
    const lore = await L.loreFor(subject);
    const lines = lore.harvested?.[band] ?? [];
    if (!lines.length) return false;
    await L.sendReveal({ row: by, subject, texts: { [band]: [...lines] }, skill: L.naturalSkill(subject, lore.parsed) ?? "his", mode: "roller", userIds, sourceUuid: lore.sourceUuid, intro });
    if (befell) await L.addBefell(subject, befell);
    return true;
  };

  // ---- for other modules (0.98.1) ----
  // Campaign modules (the Raiders Suite's dreams and studies) decide when a player learns something; the Lorekeeper
  // only names the faces and sends the lore. Both are on game.modules.get("the-lorekeeper").api.
  /** The faces the record knows that a text names, first named first: [{ key, name }]. */
  L.facesNamedIn = (text) => L.facesInText(L.getRecord(), text).map((key) => ({ key, name: L.getRecord().subjects[key]?.name ?? "" }));
  /** The next band on a face (by key, or by a name or alias as Ask around reads it) to the named players; false when there is none, or off the active GM's client. */
  L.revealNextAbout = async ({ key = null, name = null, userIds = [], intro = "", befell = "", by = {} } = {}) => {
    if (!activeGM()) return false;
    const k = key ?? (name ? L.resolveAsk(L.getRecord(), name) : null);
    if (!k || !userIds.length) return false;
    return revealNext({ key: k, userIds, intro, befell, by });
  };

  // ---- backstory faces ----
  /** The GM writes a player's backstory faces: name-keyed, tied to the player, with their pages. */
  L.importBackstory = ({ profiles, userId, characterId, characterName }) => L.serial(async () => {
    const r = L.backstoryFaces(L.getRecord(), profiles, { userId, characterId, characterName, t });
    if (!r.added.length) return r;
    await L.saveRecord(r.record);
    for (const key of r.added) { try { await L.syncDramatis(L.getRecord(), key, { sections: r.sections[key] }); } catch (err) { warn(`backstory page ${key}`, err); } }
    await L.sortDramatis(L.getRecord());
    L.refreshCard?.();
    return r;
  });
  /** A player's backstory travels to the GM's client, which alone writes. */
  L.sendBackstory = async ({ text, characterId }) => {
    const profiles = L.parseProfilesText(text);
    if (!profiles.length) return ui.notifications?.warn?.(t("LOREKEEPER.Backstory.None"));
    // 0.127.0 (review): no GM to write them, so not "sent".
    if (L.noGMHere()) return null;
    try { game.socket.emit(`module.${L.ID}`, { type: "backstory", profiles, characterId, userId: game.user?.id ?? null }); } catch (err) { warn("could not send the backstory", err); }
    ui.notifications?.info?.(t("LOREKEEPER.Backstory.Sent", { count: profiles.length }));
    return profiles;
  };
  L.onBackstorySocket = (data, senderId = null) => {
    if (data?.type !== "backstory" || !activeGM()) return;
    // From the one who sent it (player audit): a player names no one else.
    if (senderId && data.userId && senderId !== data.userId) return;
    const user = game.users?.get?.(senderId ?? data.userId);
    const character = game.actors?.get?.(data.characterId);
    if (!user || !character || !character.testUserPermission?.(user, "OWNER")) return;
    L.importBackstory({ profiles: data.profiles ?? [], userId: user.id, characterId: character.id, characterName: character.name })
      .then((r) => { try { ChatMessage.create({ content: `<div class="lk-whisper"><p class="lk-opener">${L.escape(t("LOREKEEPER.Backstory.Arrived", { player: user.name, character: character.name, count: r.added.length }))}</p></div>`, speaker: L.speaker(), whisper: [...new Set([user.id, ...gmIds()])], flags: { [L.ID]: { backstory: true } } }); } catch (err) { warn("backstory card", err); } })
      .catch((err) => warn("backstory", err));
  };
  /** The dialog: text in the profile shape, and which character they belong to. */
  L.backstoryDialog = async () => {
    const isGM = !!game.user?.isGM;
    const characters = (game.actors?.contents ?? []).filter((a) => a.type === "character" && (isGM ? a.hasPlayerOwner : a.isOwner));
    if (!characters.length) return ui.notifications?.warn?.(t("LOREKEEPER.Glimpse.NoCharacter"));
    // Said before a word is written, with no GM to send it to (0.127.0, review).
    if (L.noGMHere()) return null;
    const picked = await foundry.applications.api.DialogV2.prompt({
      window: { title: t("LOREKEEPER.Backstory.Title") },
      content: `<p>${L.escape(t("LOREKEEPER.Backstory.Hint"))}</p><p><select name="character" style="width:100%">${characters.map((a) => `<option value="${a.id}">${L.escape(a.name)}</option>`).join("")}</select></p><textarea name="text" rows="14" style="width:100%" placeholder="${L.escape(t("LOREKEEPER.Backstory.Placeholder"))}"></textarea>`,
      ok: { label: t("LOREKEEPER.Backstory.Send"), callback: (event, button) => ({ characterId: button.form.elements.character.value, text: button.form.elements.text.value }) },
      rejectClose: false
    });
    if (!picked?.text?.trim()) return null;
    if (!isGM) return L.sendBackstory(picked);
    const character = game.actors.get(picked.characterId);
    const owner = (game.users?.contents ?? []).find((u) => !u.isGM && character?.testUserPermission?.(u, "OWNER"));
    const profiles = L.parseProfilesText(picked.text);
    if (!profiles.length) return ui.notifications?.warn?.(t("LOREKEEPER.Backstory.None"));
    const r = await L.importBackstory({ profiles, userId: owner?.id ?? null, characterId: character?.id ?? null, characterName: character?.name ?? "" });
    ui.notifications?.info?.(t("LOREKEEPER.Backstory.Arrived", { player: owner?.name ?? "", character: character?.name ?? "", count: r.added.length }));
    return r;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/hooks-world.js");
