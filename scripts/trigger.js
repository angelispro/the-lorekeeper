globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// A chat message read as a knowledge roll. dnd5e 5.2.5 stamps a skill roll's
// message with flags.dnd5e.roll = { type: "skill", skillId } (verified in the
// system source, #rollSkillTool); dnd5e 6 makes it a "check" message with
// system.skill instead (L.dnd5eMessage reads both). The message reaches every
// client, so the GM's client can read a player's roll without player-side code.
(() => {
  const L = globalThis.Lorekeeper;

  /**
   * @param {object} message  a ChatMessage (or its data)
   * @param {{gmRolls?: boolean, actorImg?: (actorId: string) => string|null}} [options]
   * @returns {object|null} a pending row for the card, or null when this is not a player's knowledge roll
   */
  L.readRoll = (message, { gmRolls = false, actorImg = () => null, skills = L.SKILLS } = {}) => {
    const roll = L.dnd5eMessage(message);
    if (roll.type !== "skill" || !skills.includes(roll.skill)) return null;
    const first = Array.isArray(message.rolls) ? message.rolls[0] : null;
    const total = Number(first?.total);
    if (!first || !Number.isFinite(total)) return null;
    const author = message.author ?? null;
    if (!author || (author.isGM && !gmRolls)) return null;
    const mode = Number(first.options?.advantageMode ?? 0);
    // The kept d20, so a natural 20 can be told from a high total.
    const d20 = (first.dice ?? []).find((d) => Number(d?.faces) === 20);
    const kept = d20?.results?.find((r) => r.active !== false && !r.discarded);
    const natural = Number.isFinite(Number(kept?.result)) ? Number(kept.result) : null;
    const speaker = message.speaker ?? {};
    const actorId = speaker.actor ?? null;
    return {
      id: message.id,
      userId: author.id,
      userName: author.name ?? "",
      actorName: speaker.alias || author.name || "",
      img: actorId ? actorImg(actorId) ?? null : null,
      skill: roll.skill,
      total,
      advantage: mode > 0 ? "adv" : mode < 0 ? "dis" : null,
      natural,
      sceneId: speaker.scene ?? null,
      tokenId: speaker.token ?? null,
      actorId,
      // 1.19.2 (D-LK2): the targets kept on the message as it was rolled; a roll from before that reads the roller's live ones.
      targetIds: Array.isArray(message.flags?.[L.ID]?.targets) ? message.flags[L.ID].targets.map(String) : [...(author.targets?.ids ?? [])],
      at: Number(message.timestamp) || Date.now()
    };
  };

  /**
   * 1.19.2 (D-LK2, found live): a row rebuilt from chat after a reload read the roller's targets as they stood at the reload,
   * so its target was wrong or gone. The roller's own client keeps them on a skill roll's message as it is made:
   * the update for message.updateSource, or null when there is nothing to keep (not a skill roll, or already kept).
   */
  L.rollTargetsStamp = (message, user) => {
    if (L.dnd5eMessage(message).type !== "skill") return null;
    if (Array.isArray(message?.flags?.[L.ID]?.targets)) return null;
    return { [`flags.${L.ID}.targets`]: [...(user?.targets?.ids ?? [])].map(String) };
  };

  /**
   * 1.15.0 (usability D-LK2): waiting rolls survive a reload. `found` holds { row, quiet } read from recent chat; the rows come back
   * that are newer than `since` (when the list was started, so rolls answered before it are never brought back) and the last
   * `backMs`, and not in `handled` (answered, told nothing, dismissed). Oldest first, at most `limit` of the newest.
   */
  L.ROWS_BACK_MS = 3 * 60 * 60 * 1000;
  L.ROWS_HANDLED_MAX = 300;
  L.rowsFromChat = (found = [], { handled = [], since = 0, now = Date.now(), backMs = L.ROWS_BACK_MS, limit = 12 } = {}) => {
    const done = new Set(handled), from = Math.max(Number(since) || 0, now - backMs);
    const seen = new Set();
    const kept = found.filter((f) => f?.row?.id && !done.has(f.row.id) && Number(f.row.at) >= from && !seen.has(f.row.id) && seen.add(f.row.id))
      .sort((a, b) => Number(a.row.at) - Number(b.row.at));
    return kept.slice(-limit);
  };
  /** The handled list with these ids added (or taken out with `undo`), newest last and capped. */
  L.rowsHandledWith = (state = {}, ids = [], { undo = false, now = Date.now(), max = L.ROWS_HANDLED_MAX } = {}) => {
    const since = Number(state?.since) || now;
    let list = Array.isArray(state?.ids) ? state.ids.map(String) : [];
    if (undo) list = list.filter((id) => !ids.includes(id));
    else for (const id of ids) if (id && !list.includes(String(id))) list.push(String(id));
    return { since, ids: list.slice(-max) };
  };

  /**
   * 1.16.0 (usability D-LK1): what a new roll does to the GM's card. `mode` is the rollOpens setting: "always" (open it on Lore,
   * as before), "closed" (open it on Lore only when it is closed; when open, stay on the tab the GM is on and count the roll),
   * "never" (only count it). Returns { open, toLore }.
   */
  L.ROLL_OPENS = Object.freeze(["always", "closed", "never"]);
  L.rollOpensCard = (mode, { rendered = false } = {}) => {
    const m = L.ROLL_OPENS.includes(mode) ? mode : "closed";
    if (m === "always") return { open: true, toLore: true };
    if (m === "never") return { open: false, toLore: false };
    return rendered ? { open: false, toLore: false } : { open: true, toLore: true };
  };

  /** The rows with this one added, unless a row with its id is already there. */
  L.addRow = (rows, row) => (!row || rows.some((r) => r.id === row.id) ? [...rows] : [...rows, row]);
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/trigger.js");
