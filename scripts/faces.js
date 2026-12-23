globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Faces, the pure part: when a chat message or a combat means the party met
// someone, how meetings are kept on the record, the mask and reveal rules,
// and what the players' pages and the GM's ledger say. No `game` here.
(() => {
  const L = globalThis.Lorekeeper;

  const HOUR_MS = 60 * 60 * 1000;
  const KEEP = 20;

  /** An NPC: not a player character, and no player owns it. */
  // An Item Piles pile, container or vault is loot, not a person (0.47.1); a merchant is a shopkeeper and stays one.
  const isPile = (actor) => { const d = actor?.flags?.["item-piles"]?.data; return !!d?.enabled && d.type !== "merchant"; };
  L.isNpcActor = (actor) => !!actor && actor.type !== "character" && !actor.hasPlayerOwner && !isPile(actor);

  /**
   * The face a GM's message speaks for, or null when it is not a GM speaking
   * as an NPC to the players.
   * @param {object} message  a ChatMessage (or its data)
   * @param {{resolveSpeaker: (speaker) => {token, actor}|null, activePlayers: number, isGM: (userId) => boolean, speechOn?: boolean}} deps
   */
  L.readSpeech = (message, { resolveSpeaker, activePlayers = 0, isGM = () => false, speechOn = true } = {}) => {
    if (!speechOn || !message?.author?.isGM || activePlayers <= 0) return null;
    // Speech is plain talk: no dnd5e card of any kind, no roll, and never one of the module's own cards.
    if (L.isSystemCard(message) || message.flags?.[L.ID] || (Array.isArray(message.rolls) && message.rolls.length)) return null;
    const whisper = Array.isArray(message.whisper) ? message.whisper : [];
    if (whisper.length && whisper.every((id) => isGM(id))) return null;
    const speaker = message.speaker ?? {};
    if (!speaker.token && !speaker.actor) return null;
    let resolved = null;
    try {
      resolved = resolveSpeaker(speaker);
    } catch {
      return null;
    }
    const actor = resolved?.actor ?? null;
    if (!L.isNpcActor(actor)) return null;
    return (resolved.token ? L.subjectFromToken({ ...resolved.token, actor }) : null) ?? L.subjectFromActor(actor);
  };

  /** The NPCs in a combat that has a player character in it, each once, and the PCs' names. */
  L.combatFaces = (combat) => {
    const combatants = [...(combat?.combatants?.contents ?? combat?.combatants ?? [])];
    const party = combatants.map((c) => c.actor).filter((a) => a?.type === "character").map((a) => a.name);
    if (!party.length) return { faces: [], party: [] };
    const faces = [];
    const seen = new Set();
    for (const c of combatants) {
      if (!L.isNpcActor(c.actor)) continue;
      const s = (c.token ? L.subjectFromToken({ ...c.token, actor: c.actor, actorId: c.token.actorId ?? c.actor.id }) : null) ?? L.subjectFromActor(c.actor);
      if (s && !seen.has(s.key)) { seen.add(s.key); faces.push(s); }
    }
    return { faces, party };
  };

  /**
   * One meeting per face per scene per hour; never for an extra. The hour runs both ways (0.48.0): Read the
   * chat log replays old lines, and one spoken in the hour before a meeting already kept is that meeting.
   */
  L.shouldRecord = (entry, sceneId, nowIso) => {
    if (!entry) return true;
    if (entry.extra) return false;
    const now = Date.parse(nowIso);
    return !(entry.met?.meetings ?? []).some((m) => m.sceneId === sceneId && Math.abs(now - Date.parse(m.at)) < HOUR_MS);
  };

  const entryFor = (record, subject) => {
    if (!record.subjects[subject.key]) {
      // Built the way record.js builds one, through a reveal of no bands.
      record.subjects[subject.key] = L.reveal({ version: record.version, subjects: {} }, { subject, texts: {}, at: null }).subjects[subject.key];
    }
    return record.subjects[subject.key];
  };

  /** The meeting kept: first set once, last moved, count up, the latest twenty held. */
  /**
   * A meeting forgotten (0.65.0): out of the kept meetings, the count one
   * less, first and last as the rest have them, and its own What befell line with it. With none left, the face is not met.
   */
  /** Every meeting of a face forgotten (0.80.0, Ties and the party's step 2): not met any more; a count with no meeting kept cleared. */
  L.forgetAllMeetings = (record, key) => {
    let r = record;
    for (let guard = 0; guard < 500 && (r?.subjects?.[key]?.met?.count ?? 0) > 0; guard++) {
      const n = r.subjects[key].met.meetings?.length ?? 0;
      if (!n) { r = structuredClone(r); r.subjects[key].met = { ...L.emptyMet(), ...(r.subjects[key].met.notes ? { notes: r.subjects[key].met.notes } : {}) }; break; }
      r = L.forgetMeeting(r, key, n - 1);
    }
    return r;
  };
  L.forgetMeeting = (record, key, index) => {
    const m = record?.subjects?.[key]?.met?.meetings?.[index];
    if (!m) return record;
    const next = structuredClone(record);
    const f = next.subjects[key];
    const meetings = f.met.meetings.filter((_, i) => i !== index);
    const count = Math.max(0, (f.met.count ?? meetings.length + 1) - 1);
    const same = (x) => !!x && x.at === m.at && (x.scene ?? "") === (m.scene ?? "");
    // A session from the GM's notes forgotten may be read again (0.73.0).
    const notes = (f.met.notes ?? []).filter((k) => k !== m.notes);
    if (!count) f.met = { ...L.emptyMet(), ...(notes.length ? { notes } : {}) };
    else f.met = { ...f.met, count, meetings, last: meetings.at(-1) ?? null, first: same(f.met.first) ? (meetings[0] ?? null) : f.met.first, ...(f.met.notes ? { notes } : {}) };
    const line = (f.befell ?? []).findIndex((b) => L.isMeetingLine(b) && b.at === m.at);
    if (line >= 0) f.befell.splice(line, 1);
    // Its mark of play too, when it was the only play near it (review: a stray Met made a session).
    return m.how === "story" ? next : (L.dropLonePlayStamp?.(next, m.at) ?? next);
  };

  L.recordMeeting = (record, subject, meeting) => {
    const next = structuredClone(record);
    const e = entryFor(next, subject);
    e.met ??= L.emptyMet();
    const m = structuredClone(meeting);
    e.met.first ??= m;
    e.met.last = m;
    e.met.count += 1;
    e.met.meetings = [...e.met.meetings, m].slice(-KEEP);
    // Play kept in the record's own marks, so sessions keep their numbers when meetings roll off (0.49.0).
    if (m.how !== "story") next.playStamps = L.addPlayStamp?.(next.playStamps, m.at) ?? next.playStamps;
    return next;
  };

  const localDate = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? String(iso ?? "") : d.toLocaleDateString();
  };
  /** "Erling", "Erling and Astrid", "Erling, Astrid and Bjorn". */
  L.partyWords = (names, and = "and") => {
    const list = (names ?? []).filter(Boolean);
    if (list.length <= 1) return list[0] ?? "";
    return `${list.slice(0, -1).join(", ")} ${and} ${list.at(-1)}`;
  };


  /** A party token in a fight ("Party", a sheet for the group or the ship) stands for the party; it is not one of them. */
  const NOT_A_MEMBER = /^\s*(?:the\s+)?(?:whole\s+)?(?:party|group|crew)\s*$/i;

  /**
   * The party as the record knows it (0.50.0): everyone it has met anyone with, and every character the table has
   * assigned to a player (faces-world.js), so a member not yet met with anyone is never left out of "the whole party".
   */
  L.partyRoster = (record, { extra = L.assignedCharacterNames?.() ?? [] } = {}) => {
    const names = new Set();
    const add = (n) => { if (n && !NOT_A_MEMBER.test(n)) names.add(n); };
    for (const e of Object.values(record?.subjects ?? {})) {
      const met = e?.met ?? {};
      for (const m of [...(met.meetings ?? []), met.first, met.last]) for (const n of m?.party ?? []) add(n);
    }
    for (const n of extra ?? []) add(n);
    return [...names];
  };

  const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  /** Every name of the party listed in a line ("A, C and B", in any order) said as "the whole party" (0.50.0). */
  L.wholePartyText = (text, roster, t = (k) => k) => {
    const out = String(text ?? "");
    if ((roster ?? []).length < 3) return out;
    const alt = [...roster].sort((a, b) => b.length - a.length).map(escRe).join("|");
    const list = new RegExp(`(?:${alt})(?:, (?:${alt}))*,? and (?:${alt})`, "g");
    return out.replace(list, (found) => (L.isWholeParty(found.split(/,\s*|\s+and\s+/).map((s) => s.trim()), roster) ? t("LOREKEEPER.Page.WholeParty") : found));
  };

  /**
   * What players read in place of the GM's own words, longest first: each place the record names with a map code the
   * GM put on it, and (given the translator, 0.51.0) each story-so-far line that names a chapter of the book.
   */
  L.placesOf = (record, t = null) => {
    const scenes = new Set();
    const stories = new Set();
    for (const e of Object.values(record?.subjects ?? {})) {
      const met = e?.met ?? {};
      for (const m of [...(met.meetings ?? []), met.first, met.last]) {
        if (!m?.scene) continue;
        if (m.how === "story") stories.add(String(m.scene)); else scenes.add(String(m.scene));
      }
    }
    // Both wordings, with a party and without (review: a story meeting has no party, so it is worded storyAlone).
    const told = t ? [...stories].flatMap((s) => ["LOREKEEPER.Met.story", "LOREKEEPER.Met.storyAlone"].map((k) => [t(k, { scene: s }), t("LOREKEEPER.Met.storyBefore")])).filter(([a, b], i, all) => a && a !== b && all.findIndex(([x]) => x === a) === i) : [];
    const places = typeof L.placeName === "function" ? [...scenes].map((s) => [s, L.placeName(s)]).filter(([s, p]) => p && p !== s) : [];
    return [...told, ...places.sort((a, b) => b[0].length - a[0].length)];
  };

  /**
   * The aliases the Lorekeeper wrote for masked strangers with the GM's map code in them ("the stranger at R2+R3 Siege
   * at Rockpike", before 0.50.0), said as players read the place (0.51.0). An alias the GM typed is never touched; two
   * that come out the same are numbered apart.
   */
  L.tidyAliases = (record, t = (k) => k) => {
    if (typeof L.placeName !== "function") return { record, changed: [] };
    const worn = new Set(Object.values(record?.subjects ?? {}).filter((e) => e?.mask?.masked).map((e) => L.normName(e.mask.alias || e.name)));
    const moves = [];
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      const mask = e?.mask;
      // A revealed face's old alias too (review): masking it again brings the alias back.
      if (!mask?.masked && !mask?.revealed) continue;
      const alias = String(mask.alias ?? "");
      const meetings = [...(e.met?.meetings ?? []), e.met?.first, e.met?.last].filter(Boolean);
      // A place with the GM's map code, or a chapter of the book the story so far was marked under (review: "the stranger at Chapter 4").
      const wrong = new Map();
      for (const m of meetings) {
        const scene = String(m.scene ?? "");
        if (!scene || wrong.has(scene)) continue;
        if (m.how === "story") wrong.set(scene, t("LOREKEEPER.Alias.Default"));
        else { const place = L.placeName(scene); if (place && place !== scene) wrong.set(scene, t("LOREKEEPER.Alias.At", { scene: place })); }
      }
      for (const [scene, base] of wrong) {
        const old = t("LOREKEEPER.Alias.At", { scene });
        const rest = alias === old ? "" : alias.startsWith(old) && /^ \(\d+\)$/.test(alias.slice(old.length)) ? alias.slice(old.length) : null;
        if (rest === null) continue;
        let next = `${base}${rest}`;
        if (mask.masked) {
          worn.delete(L.normName(alias));
          if (worn.has(L.normName(next))) for (let n = 2; n < 100; n += 1) { const c = `${base} (${n})`; if (!worn.has(L.normName(c))) { next = c; break; } }
          worn.add(L.normName(next));
        }
        moves.push([key, next, !!mask.masked]);
        break;
      }
    }
    if (!moves.length) return { record, changed: [] };
    const out = structuredClone(record);
    for (const [key, alias, masked] of moves) { out.subjects[key].mask.alias = alias; if (masked) out.subjects[key].name = alias; }
    return { record: out, changed: moves.map(([k]) => k) };
  };

  /**
   * Foundry's own starting scene (0.102.0, found in a blank world): every new world opens on one named "Foundry Virtual
   * Tabletop", which is no place; a meeting there was named "the stranger at Foundry Virtual Tabletop". Takes a scene or a meeting.
   */
  L.isStockScene = (s) => !!s && ((s.sceneId ?? s.id) === "NUEDEFAULTSCENE0" || String(s.scene ?? s.name ?? "").trim() === "Foundry Virtual Tabletop");
  /** A scene's name as the record keeps it: none for Foundry's starting scene. */
  L.sceneLabel = (scene) => (scene && !L.isStockScene(scene) ? String(scene.name ?? "") : "");

  /**
   * The place a stranger is named for (review, 0.51.0): the meeting being kept, or the first the face had, never a
   * story-so-far meeting, which is a chapter of the book. Null when there is none: the alias is then "a stranger".
   */
  L.aliasScene = (entry, meeting = null) => {
    const place = (m) => m && m.how !== "story" && m.scene && !L.isStockScene(m);
    if (place(meeting)) return meeting.scene;
    const all = [entry?.met?.first, ...(entry?.met?.meetings ?? [])].filter(Boolean);
    return all.find(place)?.scene ?? null;
  };

  /** A face as the book knows it: a masked face by its real name, never the alias the GM gave it (review, 0.51.0). */
  L.unmaskedEntry = (entry) => (entry?.mask?.masked ? { ...entry, name: entry.mask.realName || "" } : entry);


  /**
   * A line a meeting wrote: marked since 0.50.0; before that, worded as one (the module speaks English only, so its
   * own meeting lines are known by how they open).
   */
  L.isMeetingLine = (b) => !!b?.meeting || /^(?:Spoke with them at|Crossed blades with them at|Met at|Met during) /.test(String(b?.text ?? ""));

  /** Every one of the party was there (0.50.0); a party of two reads fine by name. */
  L.isWholeParty = (names, roster) => {
    const here = new Set((names ?? []).filter(Boolean));
    return (roster ?? []).length >= 3 && roster.every((n) => here.has(n));
  };

  /** The party at a meeting as a players' page says it: "the whole party" when no one was missing. */
  L.partyFor = (names, roster, t) => (L.isWholeParty(names, roster) ? t("LOREKEEPER.Page.WholeParty") : L.partyWords(names));

  /**
   * A What befell line as the players read it (0.50.0): its date once, in front (the line was written with it too),
   * the whole party rather than every name, and the place without the GM's map code.
   */
  L.befellText = (text, { label = "", meeting = null, roster = [], places = null, t = (k) => k } = {}) => {
    // Read from the line itself, so a line whose meeting rolled off the twenty kept reads the same (review, 0.50.0).
    let out = L.wholePartyText(text, roster, t);
    const scene = String(meeting?.scene ?? "");
    const own = scene && typeof L.placeName === "function" && L.placeName(scene) !== scene ? [[scene, L.placeName(scene)]] : [];
    for (const [from, to] of places ?? own) if (out.includes(from)) out = out.split(from).join(to);
    if (label) out = out.replace(new RegExp(`,\\s*${escRe(label)}(?=[;.,]|$)`, "g"), "");
    // 1.36.1 (a night's rehearsal: "Erling Luta were there"): a meeting line kept before then, with one hero, reads "was there".
    out = out.replace(/; ([^;,]+?) were there\./g, (found, who) => (!/\sand\s/.test(who) && (roster ?? []).some((n) => L.normName(n) === L.normName(who)) ? `; ${who} was there.` : found));
    return out;
  };


  /** The What befell line for a meeting, in the Skald's voice. */
  L.meetingLine = (meeting, t) => {
    const data = { scene: meeting.scene ?? "", date: meeting.gameDate || localDate(meeting.at), party: L.partyWords(meeting.party) };
    // 1.36.1: one hero "was there" (a night's rehearsal read "Erling Luta were there"); fought's "stood in the line" fits one or many.
    const how = meeting.how || "marked";
    const one = (meeting.party ?? []).filter(Boolean).length === 1 && (how === "marked" || how === "spoke");
    const key = one ? (how === "spoke" ? "LOREKEEPER.Met.spokeOne" : "LOREKEEPER.Met.markedOne") : `LOREKEEPER.Met.${how}${data.party ? "" : "Alone"}`;
    return t(key, data);
  };
})();

// The mask and reveal rules, and the faces list. Appended to the same IIFE
// pattern: a second IIFE on the same namespace, loaded in the same script.
(() => {
  const L = globalThis.Lorekeeper;

  const HOVER = 30;
  const ALWAYS = 50;
  /** A token hides its name from players in every display mode but Hover and Always. */
  L.maskedByToken = (displayName) => Number(displayName) !== HOVER && Number(displayName) !== ALWAYS;

  /**
   * Whether a face met now is masked by itself (0.167.0, ,
   * a stranger only when "its a named NPC whom is not to be shown yet"). The GM's own Mask (the actor's flag) always holds.
   * Otherwise only with the setting on, a nameplate hiding the name, and a named NPC: never a player character, a beast,
   * a plain stat block ("Raider", "Wolf") or a persona's generic token. `named` is the world's judgement of the actor.
   */
  L.masksAsStranger = ({ flagged = false, on = true, displayName = ALWAYS, named = false } = {}) =>
    flagged === true || (on !== false && L.maskedByToken(displayName) && named === true);

  /**
   * A named NPC for the stranger rule: an NPC (never a player character or one a player owns) whose name is someone's, not a kind
   * of creature or a job ("Strahd von Zarovich", "Boða", not "Wolf", "Raider 3", "Vampire Spawn"). Judged by the name, so an
   * undead or a dragon with a name of its own counts. `name` stands in when the actor has none (a face met in the notes).
   */
  L.namedNpcForMask = (actor, name = "") => {
    if (!actor || (typeof L.isNpcActor === "function" && !L.isNpcActor(actor))) return false;
    const n = String(actor.name || name || "").replace(/\s*\(.*\)$/, "").trim();
    return !!n && !/\d/.test(n) && typeof L.genericName === "function" && !L.genericName(n);
  };

  const entryFor = (record, subject) => {
    if (!record.subjects[subject.key]) {
      record.subjects[subject.key] = L.reveal({ version: record.version, subjects: {} }, { subject, texts: {}, at: null }).subjects[subject.key];
    }
    return record.subjects[subject.key];
  };

  /**
   * Mask a face: the players' pages read the alias and, unless the GM shows
   * the face, the silhouette. The truth stays aside for the reveal. A face
   * already masked only changes its alias and whether the face shows.
   */
  L.applyMask = (record, subject, { alias, showFace = false, realImg = null } = {}) => {
    const next = structuredClone(record);
    const e = entryFor(next, subject);
    if (!e.mask?.masked) {
      e.mask = { masked: true, alias: alias ?? e.mask?.alias ?? "", showFace: !!showFace, revealed: false,
        realName: e.mask?.realName ?? e.name ?? subject.name ?? "", realImg: realImg ?? e.mask?.realImg ?? e.img ?? subject.img ?? null };
    } else {
      if (alias !== undefined && alias !== null) e.mask.alias = alias;
      e.mask.showFace = !!showFace;
    }
    e.name = e.mask.alias;
    e.img = e.mask.showFace ? e.mask.realImg : L.SILHOUETTE;
    return next;
  };

  /**
   * Reveal a masked face from what the record holds (the actor may be gone):
   * the real name and portrait come back, and the Skald's line goes into
   * What befell. Nothing to reveal returns the record untouched.
   */
  /** The table's reveal line, with its capital (0.67.0, found live: "a stranger was Skuld all along."). */
  L.revealLine = (t, alias, name) => { const s = String(t("LOREKEEPER.Reveal.Line", { alias, name }) ?? ""); return s.charAt(0).toUpperCase() + s.slice(1); };
  L.applyReveal = (record, subject, stamp = {}, t = (k) => k) => {
    const e = record?.subjects?.[subject?.key];
    if (!e?.mask?.masked || e.mask.revealed) return { record, line: null };
    const next = structuredClone(L.reviseAliasLines(record, subject.key, { alias: e.mask.alias, name: e.mask.realName }));
    const m = next.subjects[subject.key];
    const line = L.revealLine(t, m.mask.alias, m.mask.realName);
    m.name = m.mask.realName;
    m.img = m.mask.realImg;
    m.mask.masked = false;
    m.mask.revealed = true;
    m.befell.push({ text: line, at: stamp.at ?? null, gameDate: stamp.gameDate ?? null, by: stamp.by ?? null });
    return { record: next, line };
  };

  /**
   * The mask taken off quietly (0.67.0): the real name and portrait
   * back, no line told, the face as if never masked. Nothing to take off: the record untouched.
   */
  L.applyUnmask = (record, key) => {
    const e = record?.subjects?.[key];
    if (!e?.mask?.masked) return record;
    const next = structuredClone(record);
    const f = next.subjects[key];
    f.name = f.mask.realName || f.name;
    f.img = f.mask.realImg ?? f.img ?? null;
    f.mask = null;
    return next;
  };

  /**
   * What a token of a face should be called (0.98.0: "mask leak"): Foundry's combat tracker and the token's chat
   * cards say the token's name to everyone, whatever its nameplate setting, so a masked face's tokens wear the alias. Only a
   * token showing the real name is renamed (a cover name of the GM's own stands), and the name it had is kept, to be given
   * back on the reveal or the unmask. `worn`: what this token was given before, { trueName, alias }, or null.
   * @returns {{name: string, worn: {trueName: string, alias: string}|null}|null} the change, or null for none
   */
  L.maskTokenName = (entry, name, worn = null) => {
    const same = (a, b) => !!a && !!b && L.normName(a) === L.normName(b);
    const masked = !!entry?.mask?.masked && !entry.mask.revealed;
    const alias = String(entry?.mask?.alias ?? "").trim();
    if (masked && alias) {
      if (worn && same(name, worn.alias)) return worn.alias === alias ? null : { name: alias, worn: { trueName: worn.trueName, alias } };
      if (!same(name, alias) && same(name, entry.mask.realName)) return { name: alias, worn: { trueName: name, alias } };
      return null;
    }
    if (!worn) return null;
    // Unmasked or revealed: the real name back on a token still wearing what it was given; one the GM renamed is only let go.
    return same(name, worn.alias) ? { name: worn.trueName, worn: null } : { name, worn: null };
  };

  // ---- Faces with no art (0.100.0): the token's art, else initials on a colour ----
  /** A picture that says nothing of the face: none, Foundry's mystery man, or the system's stock actor icons. */
  L.isDefaultArt = (src) => { const s = String(src ?? "").trim(); return !s || /(^|\/)icons\/svg\/mystery-man\.svg$/i.test(s) || /systems\/dnd5e\/icons\/svg\//i.test(s); };
  /** Two letters for a face: its first two words' first letters ("Old Marta" OM), a leading "the" or "a" left out. */
  L.initialsOf = (name) => {
    const words = String(name ?? "").replace(/[^\p{L}\p{N}\s'-]/gu, " ").split(/\s+/).filter(Boolean).filter((w, i, all) => !(i === 0 && all.length > 1 && /^(the|a|an)$/i.test(w)));
    return words.slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("") || "?";
  };
  /** One of six colours, always the same for a name. */
  L.monoTone = (name) => { let h = 0; for (const c of String(name ?? "")) h = (h * 31 + c.codePointAt(0)) >>> 0; return h % 6; };
  /**
   * A small device for a calling, drawn under the initial in the arch (0.181.0). One line each on a 24 by 24
   * ground. A masked face wears the mask and nothing else; a player never sees the hood, which may be someone's secret.
   */
  L.DEVICES = Object.freeze({
    helm: "M5 19v-7a7 7 0 0 1 14 0v7h-4.5v-6h-1v6h-3v-6h-1v6zM12 5V2.5",
    hood: "M12 2.5C7 5 4.5 10 4.5 20h15C19.5 10 17 5 12 2.5zM12 9c-2.2 1-3.2 3.5-3.2 7h6.4c0-3.5-1-6-3.2-7z",
    crown: "M4 18h16l1.5-10-5 4L12 5l-4.5 7-5-4zM4 21h16",
    mask: "M2.5 8c3.5-2 6.5-2 9.5 0 3-2 6-2 9.5 0-1 6.5-4 9-6.5 9-1.5 0-2-1.5-3-1.5S10.5 17 9 17c-2.5 0-5.5-2.5-6.5-9zM6.5 10.5c1.2-.8 2.5-.8 3.5 0M14 10.5c1-.8 2.3-.8 3.5 0",
    sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2",
    leaf: "M5 19C5 10 10 5 19 5c0 9-5 14-14 14zM5 19l8-8",
    coin: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z",
    hammer: "M5 4h10l4 3v2H5zM10.5 9v12h3V9",
    anchor: "M12 7v13M12 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM5 13c0 4 3 7 7 7s7-3 7-7M8 10h8",
    bow: "M6 3c8 3 8 15 0 18M6 3v18M3 12h17M17 9l3 3-3 3",
    lyre: "M7 4c-2 6-1 11 5 14 6-3 7-8 5-14M7 4h10M10 5v11M14 5v11M9 20h6",
    book: "M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z"
  });
  const DEVICE_OF = { captain: "helm", knight: "helm", gladiator: "helm", berserker: "helm", mercenary: "helm", enforcer: "helm", guard: "helm", warrior: "helm",
    cult: "hood", assassin: "hood", thief: "hood", sneak: "hood", noble: "crown", acolyte: "sun", priest: "sun", healer: "sun", druid: "leaf",
    merchant: "coin", innkeep: "coin", smith: "hammer", sailor: "anchor", pirate: "anchor", hunter: "bow", bard: "lyre", scholar: "book", arcane: "book" };
  const SECRET_DEVICES = new Set(["hood"]);
  /** The device a face wears, or "": by its calling (`L.composeRole`), the mask when masked, nothing secret for a player. Pure. */
  L.deviceOf = ({ role = null, masked = false, isGM = false } = {}) => {
    if (masked) return "mask";
    const d = DEVICE_OF[role] ?? "";
    return d && (isGM || !SECRET_DEVICES.has(d)) ? d : "";
  };
  L.monogramHtml = (name, cls = "", device = "") => `<span class="lk-mono lk-mono-${L.monoTone(name)}${cls ? ` ${cls}` : ""}${L.DEVICES[device] ? " lk-mono-dev" : ""}" aria-hidden="true">${L.escape(L.initialsOf(name))}${L.DEVICES[device] ? `<svg class="lk-device" viewBox="0 0 24 24"><path d="${L.DEVICES[device]}"/></svg>` : ""}</span>`;

  L.applyExtra = (record, key, extra) => {
    const next = structuredClone(record);
    if (next.subjects[key]) next.subjects[key].extra = !!extra;
    return next;
  };

  L.setGmNote = (record, key, note) => {
    const next = structuredClone(record);
    if (next.subjects[key]) next.subjects[key].gmNote = String(note ?? "");
    return next;
  };

  /** A subject reaches the players' pages only once it holds a band, a meeting or a What befell line, and never as an extra. */
  // A line from the GM's notes shows no one to the players (0.74.0): only a meeting, lore or the GM's own line does.
  L.isPlayerVisible = (entry) => !!entry && !entry.extra && (L.BANDS.some((b) => entry.bands?.[b] && !entry.bands[b].privateTo) || (entry.met?.count ?? 0) > 0 || (entry.befell ?? []).some((b) => !b?.session));

  /**
   * The party met an actor the book had prepared under a name: the prepared
   * entry (no meetings yet) moves onto the actor's key, so its sections and
   * note follow the face. Returns the old key, or null when nothing moved.
   */
  L.adoptByName = (record, subject) => {
    if (!subject?.key) return { record, from: null };
    const wanted = (subject.names?.length ? subject.names : [subject.name]).map(L.normName);
    const realName = (e) => e.mask?.realName || e.name;
    const from = Object.keys(record?.subjects ?? {}).find((k) => k !== subject.key && k.startsWith("Name.") && (record.subjects[k].met?.count ?? 0) === 0 && wanted.includes(L.normName(realName(record.subjects[k]))));
    if (!from) return { record, from: null };
    const next = structuredClone(record);
    const e = next.subjects[from];
    delete next.subjects[from];
    const target = next.subjects[subject.key];
    if (target) {
      // The actor already has an entry: the name entry folds into it, filling only what the actor's lacks.
      if (!target.chapter && !target.chapterSet && e.chapter) target.chapter = e.chapter;
      if (!target.quote && e.quote) target.quote = e.quote;
      if (!target.gmNote && e.gmNote) target.gmNote = e.gmNote;
      if (!target.sourceUuid && e.sourceUuid) target.sourceUuid = e.sourceUuid;
      if (e.cast) L.markCast(target);
      // What the party learned under the name follows the face: a band the actor lacks, every What befell line, a mask the actor has none of.
      for (const band of L.BANDS) if (!target.bands?.[band] && e.bands?.[band]) (target.bands ??= {})[band] = e.bands[band];
      target.befell = [...(target.befell ?? []), ...(e.befell ?? [])];
      if (!target.mask && e.mask) { target.mask = e.mask; if (e.mask.masked) { target.name = e.name; target.img = e.img; } }
      L.foldKept(target, e);
      return { record: next, from, folded: true };
    }
    const masked = !!e.mask?.masked;
    // A cast member the book prepared stays a person when its stat block is a creature's (0.51.0).
    const moved = { ...e, kind: L.faceKind(subject.kind ?? e.kind, e), name: masked ? e.name : (subject.name || e.name), img: masked ? e.img : (subject.img ?? e.img) };
    if (e.mask) moved.mask = { ...e.mask, realName: subject.name || e.mask.realName, realImg: subject.img ?? e.mask.realImg };
    next.subjects[subject.key] = moved;
    return { record: next, from };
  };

  /** The alias a masked face wears by default: the stranger at the scene the party met it, numbered when another masked face already wears it. */
  L.defaultAlias = (record, { scene = null, t = (k) => k } = {}) => {
    // The place as players read it: the alias is the name they see (review, 0.50.0: "the stranger at R2+R3 Siege at Rockpike").
    const place = typeof L.placeName === "function" ? L.placeName(String(scene ?? "").trim()) : String(scene ?? "").trim();
    const base = place ? t("LOREKEEPER.Alias.At", { scene: place }) : t("LOREKEEPER.Alias.Default");
    const worn = new Set(Object.values(record?.subjects ?? {}).filter((e) => e?.mask?.masked).map((e) => L.normName(e.mask.alias || e.name)));
    if (!worn.has(L.normName(base))) return base;
    for (let n = 2; n < 100; n += 1) { const candidate = `${base} (${n})`; if (!worn.has(L.normName(candidate))) return candidate; }
    return base;
  };

  // ---- Aliases (0.101.0) ----
  /** Every alias in use or used before, so a new one never repeats an old one. */
  const aliasesWorn = (record) => new Set(Object.values(record?.subjects ?? {}).filter((e) => e?.mask?.alias).map((e) => L.normName(e.mask.alias)));
  /** The next "Stranger A", "Stranger B" ... "Stranger Z", then "Stranger AA". */
  L.letterAlias = (record, { t = (k) => k } = {}) => {
    const worn = aliasesWorn(record);
    const letters = (n) => { let s = ""; n += 1; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
    for (let i = 0; i < 702; i += 1) { const a = t("LOREKEEPER.Alias.Letter", { letter: letters(i) }); if (!worn.has(L.normName(a))) return a; }
    return t("LOREKEEPER.Alias.Default");
  };
  /** "a medium humanoid" as a name: "the medium humanoid". */
  L.lookAlias = (look) => { const s = String(look ?? "").trim().replace(/^(a|an)\s+/i, ""); return s ? `the ${s}` : ""; };
  /** What Mask offers: where they were met, what they look like, a letter; each once, the taken ones numbered. */
  L.aliasSuggestions = (record, { scene = null, look = "", t = (k) => k } = {}) => {
    const worn = aliasesWorn(record);
    const free = (a) => { if (!a || !worn.has(L.normName(a))) return a; for (let n = 2; n < 100; n += 1) if (!worn.has(L.normName(`${a} (${n})`))) return `${a} (${n})`; return a; };
    return [...new Set([L.defaultAlias(record, { scene, t }), free(L.lookAlias(look)), L.letterAlias(record, { t })].filter(Boolean))];
  };
  /**
   * The old lines fixed at a reveal (0.101.0): the alias in What befell becomes "alias (Real name)", on
   * the face's own lines always, and on other faces' lines (a tie told while it was masked) only when no other face wears or
   * wore the same alias. Pure; the record as it was when nothing changes.
   */
  L.reviseAliasLines = (record, key, { alias = "", name = "" } = {}) => {
    const a = String(alias ?? "").trim(), n = String(name ?? "").trim();
    if (!a || !n || L.normName(a) === L.normName(n)) return record;
    const shared = Object.entries(record?.subjects ?? {}).some(([k, e]) => k !== key && L.normName(e?.mask?.alias ?? "") === L.normName(a));
    const esc = a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${esc})(?![\\p{L}\\p{N}])(?!\\s*\\()`, "giu");
    let changed = false;
    const next = structuredClone(record);
    for (const [k, e] of Object.entries(next.subjects ?? {})) {
      if (k !== key && shared) continue;
      for (const line of e.befell ?? []) {
        const text = String(line?.text ?? "");
        const fixed = text.replace(re, (m, lead, found) => `${lead}${found} (${n})`);
        if (fixed !== text) { line.text = fixed; changed = true; }
      }
    }
    return changed ? next : record;
  };

  /**
   * The long aliases the Lorekeeper wrote before 0.101.0 ("the stranger at Foundry Virtual Tabletop (5)", "a stranger (2)")
   * on faces still masked, each with the letter it would take (0.102.0): the first met takes the first letter. An alias that
   * does not read like one of those is the GM's own and is never offered. `only`: those keys alone, so the letters run on.
   */
  L.oldAliases = (record, { t = (k) => k, only = null } = {}) => {
    const MARK = "\u0001";
    const [pre, post = ""] = String(t("LOREKEEPER.Alias.At", { scene: MARK })).split(MARK);
    const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const num = "(?: \\(\\d+\\))?";
    const at = new RegExp(`^${esc(pre)}.+${esc(post)}${num}$`, "iu");
    const plain = new RegExp(`^${esc(t("LOREKEEPER.Alias.Default"))}${num}$`, "iu");
    const first = (e) => String(e.met?.first?.at ?? e.met?.meetings?.[0]?.at ?? "");
    const found = Object.entries(record?.subjects ?? {}).filter(([, e]) => e?.mask?.masked && !e.mask.revealed && (at.test(String(e.mask.alias ?? "")) || plain.test(String(e.mask.alias ?? ""))))
      .filter(([key]) => !only || only.includes(key))
      .sort(([ka, a], [kb, b]) => first(a).localeCompare(first(b)) || ka.localeCompare(kb));
    let work = record;
    return found.map(([key, e]) => {
      const next = L.letterAlias(work, { t });
      work = { ...work, subjects: { ...work.subjects, [`\u0000${key}`]: { mask: { alias: next } } } };
      return { key, alias: e.mask.alias, next, real: String(e.mask.realName ?? "") };
    });
  };
  /**
   * The picked old aliases switched to their letters: the name players see, and the alias in every What befell line (on other
   * faces' lines only when no other face wears or wore it; "a stranger" alone, a phrase of plain speech, only on its own lines).
   */
  L.applyAliasSwaps = (record, swaps = [], { t = (k) => k } = {}) => {
    if (!swaps.length) return record;
    const next = structuredClone(record);
    const plain = L.normName(t("LOREKEEPER.Alias.Default"));
    for (const { key, alias, next: to } of swaps) {
      const e = next.subjects?.[key];
      if (!e?.mask?.masked || e.mask.alias !== alias) continue;
      const shared = L.normName(alias) === plain || Object.entries(next.subjects).some(([k, o]) => k !== key && L.normName(o?.mask?.alias ?? "") === L.normName(alias));
      const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?![\\p{L}\\p{N}])(?!\\s*\\()`, "giu");
      for (const [k, o] of Object.entries(next.subjects)) {
        if (k !== key && shared) continue;
        for (const line of o.befell ?? []) if (typeof line?.text === "string") line.text = line.text.replace(re, (m, lead) => `${lead}${to}`);
      }
      e.mask.alias = to;
      e.name = to;
    }
    return next;
  };

  /** Groups of faces that share one real name: the ones Merge offers first. */
  L.duplicateFaces = (record) => {
    const byName = new Map();
    for (const [key, e] of Object.entries(record?.subjects ?? {})) { if (e.extra) continue; const n = L.normName(e.mask?.realName || e.name); if (!n) continue; (byName.get(n) ?? byName.set(n, []).get(n)).push(key); }
    return [...byName.values()].filter((g) => g.length > 1).map((g) => g.sort());
  };

  /**
   * What reads, Size Ups and factions kept on a folded face join the kept one (0.127.0, review: Merge, Fold, the import and a name
   * entry adopted onto an actor dropped them). Each read band is the newer read, to both sets of readers while both were private,
   * and the open one when only one was; the last mood is the newer, an open one before a private one; the bands to read, the
   * Seen lines and the factions join; no tales told of them only when neither face found any. Changes `to` in place.
   */
  L.foldKept = (to, from) => {
    if (!to || !from) return to;
    if (from.reads) {
      const a = to.reads ?? {}, b = from.reads, reads = {};
      const newer = (x, y) => (!x ? y : !y ? x : String(y.at ?? "") > String(x.at ?? "") ? y : x);
      for (const k of L.BANDS) {
        const x = a[k], y = b[k];
        if (!x && !y) continue;
        const px = x ? L.privateIds(x.privateTo, x.by) : null, py = y ? L.privateIds(y.privateTo, y.by) : null;
        // A read the party holds openly stays as it was beside a private one, as keepRead keeps it (0.127.0, review).
        const raw = !x || !y ? (x ?? y) : !px === !py ? newer(x, y) : px ? y : x;
        const pick = structuredClone(raw);
        delete pick.privateTo;
        const ids = x && y && px && py ? [...new Set([...px, ...py])] : raw === x ? px : py;
        reads[k] = ids ? { ...pick, privateTo: ids } : pick;
      }
      const open = (m) => !!m && !m.privateTo;
      const last = open(a.last) !== open(b.last) && a.last && b.last ? (open(a.last) ? a.last : b.last) : newer(a.last, b.last);
      if (last) reads.last = { ...structuredClone(last), ...(last.privateTo ? { privateTo: L.privateIds(last.privateTo, last.by) } : {}) };
      if (a.available || b.available) reads.available = L.BANDS.filter((k) => [...(a.available ?? []), ...(b.available ?? [])].includes(k));
      to.reads = reads;
    }
    if (!(to.noLore === true && from.noLore === true)) delete to.noLore;
    if (from.seen?.lines?.length) to.seen = { lines: [...new Set([...(to.seen?.lines ?? []), ...from.seen.lines])].slice(-(L.SEEN_CAP ?? 12)), at: [to.seen?.at, from.seen.at].filter(Boolean).sort().at(-1) ?? null };
    // A private read's sightings stay their reader's on the kept face (0.175.0).
    if (from.seen?.mine) { to.seen ??= { lines: [], at: from.seen.at ?? null }; to.seen.mine = { ...(to.seen.mine ?? {}) }; for (const [id, list] of Object.entries(from.seen.mine)) to.seen.mine[id] = [...new Set([...(to.seen.mine[id] ?? []), ...list])].slice(-(L.SEEN_CAP ?? 12)); }
    for (const f of ["factions", "factionsKnown"]) if (from[f]?.length) to[f] = [...new Set([...(to[f] ?? []), ...from[f]])];
    for (const [u, list] of Object.entries(from.factionsKnownBy ?? {})) (to.factionsKnownBy ??= {})[u] = [...new Set([...(to.factionsKnownBy[u] ?? []), ...(list ?? [])])];
    for (const [id, stamp] of Object.entries(from.factionsLearnedAt ?? {})) (to.factionsLearnedAt ??= {})[id] ??= stamp;
    for (const [id, list] of Object.entries(from.factionClues ?? {})) if (!to.factionClues?.[id]?.length) (to.factionClues ??= {})[id] = list;
    return to;
  };

  /** Fold one face into another: the source's bands fill the target's gaps, every meeting and What befell line joins, the mask, quote, chapter and note fill gaps, stamps merge, ties and questions follow; the source goes. */
  L.mergeFaces = (record, fromKey, toKey) => {
    if (!record?.subjects?.[fromKey] || !record.subjects[toKey] || fromKey === toKey) return record;
    const next = structuredClone(record);
    const from = next.subjects[fromKey];
    const to = next.subjects[toKey];
    for (const band of L.BANDS) if (!to.bands?.[band] && from.bands?.[band]) (to.bands ??= {})[band] = from.bands[band];
    const seen = new Set((to.befell ?? []).map((b) => `${b.at}|${b.text}`));
    for (const b of from.befell ?? []) if (!seen.has(`${b.at}|${b.text}`)) (to.befell ??= []).push(b);
    const meetings = [...(to.met?.meetings ?? []), ...(from.met?.meetings ?? [])].sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const stampOf = (m) => (m ? { how: m.how ?? "marked", sceneId: m.sceneId ?? null, scene: m.scene ?? "", at: m.at ?? null, gameDate: m.gameDate ?? null, party: m.party ?? [] } : null);
    to.met = { count: (to.met?.count ?? 0) + (from.met?.count ?? 0), first: meetings.length ? stampOf(meetings[0]) : (to.met?.first ?? from.met?.first ?? null), last: meetings.length ? stampOf(meetings.at(-1)) : (to.met?.last ?? from.met?.last ?? null), meetings };
    if (!to.mask && from.mask) { to.mask = from.mask; if (from.mask.masked) { to.name = from.name; to.img = from.img; } }
    const quotes = [...new Set([...L.quotesOf(to), ...L.quotesOf(from)])];
    if (quotes.length) { to.quote = quotes[0]; to.quotes = quotes.slice(1); }
    if (!to.chapter && from.chapter && !to.chapterSet) to.chapter = from.chapter;
    if (!to.gmNote && from.gmNote) to.gmNote = from.gmNote;
    if (!to.sourceUuid && from.sourceUuid) to.sourceUuid = from.sourceUuid;
    if (from.cast) L.markCast(to);
    if (!to.backstory && from.backstory) to.backstory = from.backstory;
    if (to.standing === undefined && from.standing !== undefined) to.standing = from.standing;
    for (const stamp of ["sizedUp", "read", "asked"]) if (from[stamp]) to[stamp] = { ...(from[stamp] ?? {}), ...(to[stamp] ?? {}) };
    to.aliases = [...new Set([...(to.aliases ?? []), ...(from.aliases ?? []), from.mask?.realName || from.name].filter(Boolean))];
    L.foldKept(to, from);
    delete next.subjects[fromKey];
    const re = (k) => (k === fromKey ? toKey : k);
    const ties = new Map();
    for (const x of next.ties ?? []) {
      const a = re(x.a), b = re(x.b);
      if (a === b) continue;
      const y = a < b ? { ...x, a, b } : { ...x, a: b, b: a };
      const id = `${y.a}|${y.b}|${y.kind ?? "bond"}|${L.normName(y.label ?? "")}`;
      const have = ties.get(id);
      ties.set(id, have ? { ...have, revealed: !!(have.revealed || y.revealed) } : y);
    }
    next.ties = [...ties.values()];
    for (const q of next.questions ?? []) q.faces = [...new Set((q.faces ?? []).map(re))];
    // How the folded face felt about each character, where the kept one has no feeling of its own; the party's notes follow (0.68.0).
    for (const [c, row] of Object.entries(from.feelings ?? {})) if (!to.feelings?.[c]) (to.feelings ??= {})[c] = row;
    for (const n of next.partyNotes ?? []) if (n.about?.kind === "face" && n.about.key === fromKey) n.about.key = toKey;
    return next;
  };

  /** A face under a new name: the shown name, or for a masked face the real one; the old name stays as an alias. */
  L.renameFace = (record, key, name) => {
    const clean = String(name ?? "").trim();
    const e = record?.subjects?.[key];
    if (!e || !clean) return record;
    const next = structuredClone(record);
    const f = next.subjects[key];
    const old = f.mask?.masked ? (f.mask.realName || f.name) : f.name;
    if (old === clean) return record;
    if (f.mask?.masked) f.mask.realName = clean; else f.name = clean;
    // Only the letters' case changed (0.67.0 review: such a rename was dropped): no old spelling kept as another name.
    if (L.normName(old) !== L.normName(clean)) f.aliases = [...new Set([...(f.aliases ?? []), old].filter(Boolean))];
    return next;
  };

  /** Faces whose first or last meeting lost its kind (folded before 0.30.0): take it from the matching meeting, else a plain meeting. */
  L.repairMeetings = (record) => {
    let changed = false;
    const next = structuredClone(record ?? {});
    for (const e of Object.values(next.subjects ?? {})) {
      for (const end of ["first", "last"]) {
        const stamp = e.met?.[end];
        if (!stamp || stamp.how) continue;
        const match = (e.met.meetings ?? []).find((x) => x.at === stamp.at && (x.scene ?? "") === (stamp.scene ?? ""));
        stamp.how = match?.how ?? "marked";
        changed = true;
      }
    }
    return { record: changed ? next : record, changed };
  };

  /** Every face the party has met and the GM has not dismissed, newest meeting first, each carrying its key. */
  L.facesOf = (record) => Object.entries(record?.subjects ?? {})
    .filter(([, e]) => (e.met?.count ?? 0) > 0 && !e.extra)
    .map(([key, e]) => ({ key, ...e }))
    .sort((a, b) => String(b.met.last?.at ?? "").localeCompare(String(a.met.last?.at ?? "")));
})();

// What the players read about faces, and the GM's ledger line.
(() => {
  const L = globalThis.Lorekeeper;
  const esc = (s) => L.escape(s);
  const localDate = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? String(iso ?? "") : d.toLocaleDateString();
  };
  // As the table reads dates (0.49.0): the session it fell in, or the campaign calendar's, or the real one.
  const when = (m, ctx) => (L.dateWords ? L.dateWords(m, ctx ?? L.currentDates?.() ?? null) : m?.gameDate || localDate(m?.at));
  const COUNT = ["none", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
  const countWord = (n) => COUNT[n] ?? String(n);
  L.countWord = countWord;

  /** Chapters in reading order: numbers by value, letters by letter, unplaced last. */
  L.chapterSort = (a, b) => {
    const A = String(a ?? ""), B = String(b ?? "");
    if (!A || !B) return A ? -1 : B ? 1 : 0;
    const na = /\d+/.exec(A), nb = /\d+/.exec(B);
    const wa = A.replace(/\d+.*$/, "").trim().toLowerCase(), wb = B.replace(/\d+.*$/, "").trim().toLowerCase();
    if (na && nb && wa === wb) return Number(na[0]) - Number(nb[0]);
    return A.localeCompare(B, undefined, { numeric: true, sensitivity: "base" });
  };

  /** "First met at {scene}, {date}, when {party} spoke with them." or null before any meeting. */
  L.firstMetLine = (entry, t, dates = null, { roster = null } = {}) => {
    const m = entry?.met?.first;
    if (!m) return null;
    // The story so far names a chapter of the book, which is the GM's (0.51.0).
    if (m.how === "story") return t("LOREKEEPER.FirstMet.storyBefore");
    // The whole party rather than every name, and the place without the GM's map code (0.50.0).
    const party = roster ? L.partyFor(m.party, roster, t) : L.partyWords(m.party);
    const scene = typeof L.placeName === "function" ? L.placeName(m.scene ?? "") : (m.scene ?? "");
    // Worded through the language file even with no dates handed in (review, 0.49.0: Dramatis pages saved the raw key).
    return t(`LOREKEEPER.FirstMet.${m.how || "marked"}${party ? "" : "Alone"}`, { scene, date: when(m, dates ?? L.currentDates?.(t)), party });
  };

  /** The Faces page: a gallery of everyone met, newest meeting first, as the record names them. */
  L.renderFacesPage = (record, t, pageUuidFor, { contentsUuid = null } = {}) => {
    // A plain stat block the party learned nothing of is not in The Lore (0.50.0).
    const faces = L.facesOf(record).filter((f) => typeof L.inTheLore !== "function" || L.inTheLore(record, f.key));
    const parts = [`<div class="lk-page lk-faces">${typeof L.loreCrumb === "function" ? L.loreCrumb(contentsUuid, t) : ""}`];
    if (!faces.length) parts.push(`<p class="lk-muted">${esc(t("LOREKEEPER.Faces.Empty"))}</p>`);
    else {
      parts.push('<ul class="lk-gallery">');
      for (const f of faces) {
        const uuid = pageUuidFor(f.key);
        const name = uuid ? `@UUID[${uuid}]{${String(f.name).replace(/[{}]/g, "")}}` : esc(f.name);
        parts.push(`<li><img src="${esc(f.img || L.SILHOUETTE)}" alt="" /><span class="lk-name">${name}</span><span class="lk-scene">${esc(f.met.first?.how === "story" ? t("LOREKEEPER.Web.Before") : typeof L.placeName === "function" ? L.placeName(f.met.first?.scene ?? "") : (f.met.first?.scene ?? ""))}</span></li>`);
      }
      parts.push("</ul>");
    }
    parts.push("</div>");
    return parts.join("");
  };

  /** The one line the module owns on a Dramatis Personae page. */
  L.ledgerLine = (entry, t, given = null) => {
    // Worded through the language file even with no dates handed in (review, 0.49.0: Dramatis pages saved the raw key).
    const dates = given ?? L.currentDates?.(t) ?? null;
    const mask = entry?.mask;
    const real = mask?.realName || entry?.name || "";
    const bits = [];
    if (mask?.masked) bits.push(`${real} (${mask.alias}, ${t("LOREKEEPER.Ledger.Masked")})`);
    else if (mask?.revealed) bits.push(`${real} (${mask.alias}, ${t("LOREKEEPER.Ledger.Revealed")})`);
    else bits.push(real);
    const met = entry?.met ?? L.emptyMet();
    bits.push(met.count === 0 ? t("LOREKEEPER.Ledger.NotMet") : met.count === 1 ? t("LOREKEEPER.Ledger.MetOnce") : t("LOREKEEPER.Ledger.Met", { count: countWord(met.count) }));
    if (met.first) bits.push(t("LOREKEEPER.Ledger.First", { scene: met.first.scene ?? "", date: when(met.first, dates) }));
    if (met.last && met.count > 1) bits.push(t("LOREKEEPER.Ledger.Last", { scene: met.last.scene ?? "", date: when(met.last, dates) }));
    const party = [...new Set(met.meetings.flatMap((m) => m.party ?? []))];
    if (party.length) bits.push(t("LOREKEEPER.Ledger.With", { party: L.partyWords(party) }));
    if (entry?.chapter) bits.push(t("LOREKEEPER.Ledger.Chapter", { chapter: entry.chapter }));
    if (met.count > 0 && typeof L.standingWord === "function") bits.push(t("LOREKEEPER.Ledger.Standing", { standing: t(`LOREKEEPER.StandingLow.${L.standingWord(L.standingOf(entry))}`), date: entry?.standingAt ? when({ at: entry.standingAt }, dates) : "" }).replace(/[,\s]+$/, ""));
    if (entry?.gmNote) bits.push(t("LOREKEEPER.Ledger.Note", { note: entry.gmNote }));
    return L.renderLedger(bits.map(esc).join(" · "));
  };
  /**
   * 1.61.0, the narrow dossier's one short line (the owner's look A): how often, the last place (or the only one), and for
   * the GM how they stand. Plain text, no dates; the full ledger is a press away. Players never get the standing here.
   */
  L.ledgerShort = (entry, t, { gm = false } = {}) => {
    const met = entry?.met ?? L.emptyMet();
    const sized = Object.keys(entry?.sizedUp ?? {}).length > 0;
    const bits = [met.count === 0 ? t(sized && !gm ? "LOREKEEPER.Ledger.SizedUp" : "LOREKEEPER.Ledger.NotMet") : met.count === 1 ? t("LOREKEEPER.Ledger.MetOnce") : t("LOREKEEPER.Ledger.Met", { count: countWord(met.count) })];
    const at = met.count > 1 ? met.last : met.first;
    if (at?.scene && at.how !== "story") {
      const scene = !gm && typeof L.placeName === "function" ? L.placeName(at.scene) : at.scene;
      if (scene) bits.push(t(met.count > 1 ? "LOREKEEPER.Ledger.LastAt" : "LOREKEEPER.Ledger.At", { scene }));
    }
    if (gm && met.count > 0 && typeof L.standingWord === "function") bits.push(t(`LOREKEEPER.StandingLow.${L.standingWord(L.standingOf(entry))}`));
    const line = bits.filter(Boolean).join(" · ");
    return line ? line.charAt(0).toUpperCase() + line.slice(1) : "";
  };
  /**
   * The meetings alone (0.61.0): how many, first, last, with whom, as plain text for the Faces panel's
   * line under the name; the name, chapter, standing and note have their own places there.
   */
  L.meetingsLine = (entry, t, given = null) => {
    const dates = given ?? L.currentDates?.(t) ?? null;
    const met = entry?.met ?? L.emptyMet();
    const bits = [met.count === 0 ? t("LOREKEEPER.Ledger.NotMet") : met.count === 1 ? t("LOREKEEPER.Ledger.MetOnce") : t("LOREKEEPER.Ledger.Met", { count: countWord(met.count) })];
    if (met.first) bits.push(t("LOREKEEPER.Ledger.First", { scene: met.first.scene ?? "", date: when(met.first, dates) }));
    if (met.last && met.count > 1) bits.push(t("LOREKEEPER.Ledger.Last", { scene: met.last.scene ?? "", date: when(met.last, dates) }));
    const party = [...new Set((met.meetings ?? []).flatMap((m) => m.party ?? []))];
    if (party.length) bits.push(t("LOREKEEPER.Ledger.With", { party: L.partyWords(party) }));
    return bits.join(" · ");
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/faces.js");
