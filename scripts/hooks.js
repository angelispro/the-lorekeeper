globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Hooks into the other modules, and backstory faces. Pure:
// the Second Throw's second roll of a read, the faces a text names (for other
// modules, 0.98.1), and faces a player brings from a backstory.
// hooks-world.js listens and writes.
(() => {
  const L = globalThis.Lorekeeper;
  const clone = (o) => structuredClone(o);

  // ---- the Second Throw ----
  /** A size-up answered: remembered by roller and skill, with what it earned. */
  L.rememberSizeUp = (memory, { actorId, skill, flag, earned = null, at = Date.now() } = {}) => {
    if (!memory || !actorId || !skill) return;
    memory.set(`${actorId}|${skill}`, { flag: clone(flag), earned, at, used: false });
  };
  /**
   * The Second Throw's word that a roller's failed check is thrown again: its "spent" notice, which every other client hears just
   * before the new roll. Its rolls carry no mark of their own, so this is the one sign a roll is a second throw (0.127.0, review).
   */
  /**
   * The Second Throw signals a spend to the other clients only (a socket never echoes to its sender), so a second throw rolled
   * on the GM's own client was never heard here (0.130.0, the review's open end): its signal wrapped, noted here too. Once.
   */
  L.hearOwnSecondThrow = (st) => {
    if (typeof st?.signalSpend !== "function" || st.signalSpend.lkHeard) return false;
    const signal = st.signalSpend;
    const heard = function (offer, claim) {
      const out = signal.apply(this, arguments);
      try { L.noteSecondThrow(L.secondThrowSpent, st.spendNotice?.(offer, claim)); } catch (err) { console.warn(`${L.ID} | second throw`, err); }
      return out;
    };
    heard.lkHeard = true;
    st.signalSpend = heard;
    return true;
  };
  L.noteSecondThrow = (spent, notice, { now = Date.now() } = {}) => {
    if (!spent || notice?.kind !== "check" || !notice.rollerActorId) return;
    spent.set(notice.rollerActorId, now);
  };
  /**
   * The roll the Second Throw said it throws again, of the same skill by the same roller within the window, after a read that
   * earned nothing: the second throw, flagged again, once. Any other roll, even of the same skill, is a roll of its own (0.127.0).
   */
  L.rerollFlagFor = (memory, message, { now = Date.now(), windowMs = 120000, spent = null, spentMs = 30000 } = {}) => {
    if (!memory || message?.flags?.[L.ID]?.sizeUp) return null;
    const read = L.dnd5eMessage(message);
    const roll = read.rollType ? read : null;
    const actorId = message?.speaker?.actor;
    // The word is the roller's next roll's, whatever it is, so it never lingers onto a later one.
    const said = roll && actorId ? spent?.get(actorId) : undefined;
    if (said !== undefined) spent.delete(actorId);
    const m = roll?.type === "skill" && roll.skill && actorId ? memory.get(`${actorId}|${roll.skill}`) : null;
    // The Second Throw throws the roller's latest failed check, so any later roll of that skill ends the read's chance (0.127.0, review).
    if (said === undefined || now - said > spentMs) { if (m) m.used = true; return null; }
    if (!m || m.used || m.earned !== null || now - m.at > windowMs) return null;
    m.used = true;
    return { ...m.flag, reroll: true };
  };

  // ---- the edge without midi-qol ----
  /** The edge effects on an attacker that name one of the targets. */
  L.edgeHolds = (actor, targetUuids = []) => (actor?.effects?.contents ?? actor?.effects ?? []).filter((e) => L.edgeSpent(e, targetUuids));
  /** On a dnd5e attack: advantage from an edge held against a target, only when midi-qol is not there to read the flag; the effects to spend come back. */
  L.applyNativeEdge = (config, { actor, targetUuids = [], midiActive = false, advMode = 1 } = {}) => {
    if (midiActive) return [];
    const held = L.edgeHolds(actor, targetUuids);
    if (!held.length) return [];
    config.advantage = true;
    for (const r of config.rolls ?? []) { r.options ??= {}; r.options.advantageMode = advMode; }
    return held;
  };

  // ---- for other modules ----
  const stripHtml = (html) => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  /** The faces a text names (by name, alias, or a long-enough first name standing alone), in the order it names them. Extras are left out. */
  L.facesInText = (record, html) => {
    const text = stripHtml(html);
    const hits = [];
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      if (e.extra) continue;
      let best = -1;
      // The face's names, its aliases, and the first word of each name when it stands alone ("Ismark" for Ismark Kolyanovich).
      const names = [...new Set([...L.faceNames(e), ...(Array.isArray(e.aliases) ? e.aliases : []), ...L.faceNames(e).map((n) => n.split(/\s+/)[0]).filter((w) => w.length >= 4)])];
      for (const name of names) {
        if (!L.nameInText([name], text)) continue;
        const at = text.toLowerCase().indexOf(String(name).toLowerCase());
        if (at >= 0 && (best < 0 || at < best)) best = at;
      }
      if (best >= 0) hits.push({ key, at: best });
    }
    return hits.sort((a, b) => a.at - b.at).map((h) => h.key);
  };
  /** The lowest band the party does not hold on a face, or null when it holds all three. */
  L.nextBand = (entry) => L.BANDS.find((b) => !entry?.bands?.[b]) ?? null;

  // ---- backstory faces ----
  /** A face a player brought from a backstory is theirs to see until the party meets it. */
  L.mayView = (entry, viewerId = null) => L.isPlayerVisible(entry) || (!!viewerId && !entry?.extra && (entry?.backstory?.userId === viewerId || L.BANDS.some((b) => entry?.bands?.[b]?.privateTo?.includes(viewerId))));

  /** A player's profiles as name-keyed faces tied to their character and user; ones the record already has are left alone. */
  L.backstoryFaces = (record, profiles, { userId, characterId, characterName = "", at = new Date().toISOString(), t = (k, d) => `${k}|${JSON.stringify(d ?? {})}` } = {}) => {
    let next = clone(record ?? L.emptyRecord());
    const added = [];
    const sections = {};
    for (const p of profiles ?? []) {
      const subject = L.subjectFromName(p.name);
      if (!subject || next.subjects[subject.key]) continue;
      next = L.reveal(next, { subject, texts: {}, at: null });
      const e = next.subjects[subject.key];
      e.cast = true;
      e.chapter = t("LOREKEEPER.Backstory.Chapter", { character: characterName });
      e.backstory = { userId, characterId };
      const quotes = [p.quote, ...(p.quotes ?? [])].filter(Boolean);
      if (quotes.length) { e.quote = quotes[0]; e.quotes = quotes.slice(1); }
      added.push(subject.key);
      sections[subject.key] = p.sections ?? {};
    }
    return { record: next, added, sections };
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/hooks.js");
