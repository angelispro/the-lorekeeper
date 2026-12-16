globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The cast of a campaign, read from its books before the party meets anyone:
// a Reloaded Profile page is one member with seven sections; a chapter's
// "Important NPCs" list (Raiders) is one member per entry with its line as
// the Persona. Pure: the world side (cast-world in faces-world.js) hands in
// source pages and actors.
(() => {
  const L = globalThis.Lorekeeper;

  const CHAPTERED = /^(Chapter|Arc|Act|Part|Book|Episode|Session)\b/i;
  /** A name that reads as a chapter (the Web gives such a chapter its area, 0.62.0). */
  L.CHAPTERED = CHAPTERED;
  // And these, for the rule that clears a chapter from the record (0.63.0): Ch. 4, Prologue, "02 - Death House".
  const ALSO_CHAPTERED = /^(Ch|Chap)\b\.?|^(Prologue|Epilogue|Interlude)\b|^\d{1,2}\s*[.:)\-\u2013]\s/i;
  /** A chapter's name by its own words, whatever it holds: the Web's area and the record's tidy share it. */
  L.readsAsChapter = (name) => { const s = String(name ?? "").trim(); return !!s && (CHAPTERED.test(s) || ALSO_CHAPTERED.test(s)); };

  /**
   * The chapters the Faces tab asks the GM about (0.64.0): a name that does not read as a chapter, held by one
   * or two faces, none of them put there by hand, not the current chapter, not one the GM kept, never a player's backstory (review:
   * "Ingrid's past" was asked, and To Elsewhere broke up that player's group). With each, its faces and their names; an extra is no
   * face of a chapter and keeps its own, as the tidy has it (review: 2 faces and 12 extras cleared 14).
   */
  L.chaptersToAsk = (record, { current = "", kept = [] } = {}) => {
    const by = new Map();
    for (const [k, e] of Object.entries(record?.subjects ?? {})) if (e?.chapter) (by.get(e.chapter) ?? by.set(e.chapter, []).get(e.chapter)).push([k, e]);
    const keptSet = new Set(kept ?? []);
    return [...by].filter(([c, list]) => {
      const faces = list.filter(([, e]) => !e.extra);
      return faces.length >= 1 && faces.length <= 2 && !L.readsAsChapter(c) && c !== current && !keptSet.has(c) && !list.some(([, e]) => e.chapterSet || e.backstory);
    }).map(([chapter, list]) => {
      const faces = list.filter(([, e]) => !e.extra);
      return { chapter, keys: faces.map(([k]) => k), names: faces.map(([, e]) => e.mask?.realName || e.name).sort(), count: faces.length };
    }).sort((a, b) => a.chapter.localeCompare(b.chapter));
  };
  /** A chapter's faces to Elsewhere (0.64.0): its chapter cleared from each, never from one the GM put there by hand, never an extra's. */
  L.chapterToElsewhere = (record, chapter) => {
    const keys = Object.entries(record?.subjects ?? {}).filter(([, e]) => e?.chapter && e.chapter === chapter && !e.chapterSet && !e.extra).map(([k]) => k);
    if (!keys.length) return { record, keys };
    const next = structuredClone(record);
    for (const k of keys) next.subjects[k].chapter = "";
    return { record: next, keys };
  };
  /** Undo of the move: the chapter back on those faces still in Elsewhere and not put somewhere by hand since. */
  L.chapterBack = (record, chapter, keys = []) => {
    const back = (keys ?? []).filter((k) => { const e = record?.subjects?.[k]; return e && !e.chapter && !e.chapterSet; });
    if (!back.length) return record;
    const next = structuredClone(record);
    for (const k of back) next.subjects[k].chapter = chapter;
    return next;
  };

  /**
   * A book page's name that does not read as a chapter and holds fewer than three faces is no chapter (0.63.0; the Web's
   * rule since 0.62.0, now kept in the record): a page at the top of a lore folder gave its journal's name, so a book's title
   * or "Order of Major Events" stood as a chapter in the Faces tab. Only a name a book page gives (`book`); never one the GM
   * set, never `keep` (the current chapter), never a chapter play gave. An extra is no face of a chapter and keeps its own.
   */
  L.tidyChapters = (record, { book = [], keep = [] } = {}) => {
    const fromBook = new Set(book.filter(Boolean)), kept = new Set(keep.filter(Boolean));
    const counts = new Map();
    for (const e of Object.values(record?.subjects ?? {})) if (e?.chapter && !e.extra) counts.set(e.chapter, (counts.get(e.chapter) ?? 0) + 1);
    const junk = (c) => !!c && fromBook.has(c) && !kept.has(c) && !L.readsAsChapter(c) && (counts.get(c) ?? 0) < 3;
    const cleared = Object.entries(record?.subjects ?? {}).filter(([, e]) => e && !e.extra && !e.chapterSet && junk(e.chapter)).map(([key, e]) => ({ key, chapter: e.chapter }));
    if (!cleared.length) return { record, cleared };
    const next = structuredClone(record);
    for (const { key } of cleared) next.subjects[key].chapter = "";
    return { record: next, cleared };
  };
  const NPC_LIST = /^(Important|Key|Notable|Major|Main)?\s*NPCs?\b|^Dramatis Personae$|^Cast$/i;
  const label = (html) => L.stripTags(html);

  /** Where a page sits in the book: a chaptered folder, else its journal (an arc), for a page straight under the source root. */
  L.chapterOf = (page, { roots = [] } = {}) => {
    const folder = page?.folderName ?? null;
    if (folder && CHAPTERED.test(folder)) return folder;
    if (folder && !roots.includes(folder) && page?.journalName && CHAPTERED.test(page.journalName)) return page.journalName;
    if (folder && !roots.includes(folder)) return folder;
    return page?.journalName ?? "";
  };

  /** A Raiders-style list: the <li> items under a heading that names NPCs, until the next heading. */
  const npcListItems = (html) => {
    const out = [];
    const parts = String(html ?? "").split(/(?=<h[1-6][^>]*>)/i);
    for (const part of parts) {
      const h = /^<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i.exec(part);
      if (!h || !NPC_LIST.test(label(h[1]).trim())) continue;
      for (const li of part.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)) {
        const bold = /^\s*(?:<p[^>]*>)?\s*<(?:b|strong)>([\s\S]*?)<\/(?:b|strong)>/i.exec(li[1]);
        if (!bold) continue;
        const name = label(bold[1]).replace(/[.:,]+$/, "").trim();
        const rest = label(li[1].slice(bold[0].length));
        if (name) out.push({ name, persona: rest });
      }
    }
    return out;
  };

  /**
   * @param {Array<{uuid, name, journalName, folderName, html}>} pages
   * @param {{roots?: string[]}} options  the source roots, for chapterOf
   * @returns {Array<{name, chapter, chapters: string[], sourceUuid, sections: object}>} one per distinct name, first chapter first
   */
  L.castFromPages = (pages, options = {}) => {
    const byName = new Map();
    const chaptered = (page) => !!page?.folderName && CHAPTERED.test(page.folderName);
    const actorNames = options.actorNames ?? new Set();
    const filled = (sections) => Object.values(sections ?? {}).filter((v) => String(v ?? "").trim()).length;
    const add = (name, chapter, sourceUuid, sections, isChaptered) => {
      const k = L.normName(name);
      const have = byName.get(k);
      if (have) {
        if (!have.chapters.includes(chapter)) have.chapters.push(chapter);
        // The chaptered copy of a page says where a member belongs; a copy under the source root does not.
        if (isChaptered && !have.isChaptered) Object.assign(have, { chapter, isChaptered: true, chapters: [chapter, ...have.chapters.filter((c) => c !== chapter)] });
        // A Profile's seven sections beat a list's one line, whichever came first; between two one-liners the fuller one wins.
        const richer = filled(sections) > filled(have.sections) || (filled(sections) === filled(have.sections) && String(sections.Persona ?? "").length > String(have.sections.Persona ?? "").length);
        if (richer) Object.assign(have, { sections, sourceUuid });
        return;
      }
      byName.set(k, { name, chapter, chapters: [chapter], sourceUuid, sections, isChaptered });
    };
    for (const page of pages ?? []) {
      const chapter = L.chapterOf(page, options);
      const blocks = L.blocks(page.html ?? "");
      const profile = L.profileFromBlocks(blocks);
      if (profile) { add(L.displayName(page.name), chapter, page.uuid, profile, chaptered(page)); continue; }
      const items = npcListItems(page.html);
      for (const item of items) add(item.name, chapter, page.uuid, { Persona: item.persona }, chaptered(page));
      // A page named for an NPC actor is that person's page: its first paragraph is what anyone knows.
      // Under a chapter folder it belongs to that chapter; anywhere else it is filed under no chapter.
      if (!items.length && !L.isBestiaryJournal(page.journalName) && actorNames.has(L.normName(L.displayName(page.name)))) {
        const common = L.harvest(page.html ?? "").common[0] ?? "";
        add(L.displayName(page.name), chaptered(page) ? chapter : "", page.uuid, { Persona: common }, chaptered(page));
      }
    }
    return [...byName.values()].map(({ isChaptered, ...m }) => m);
  };

  const FORM_WORD = /\bform\b|\bspawn\b|\bimproved\b|\bversion\b|\b\d+(?:st|nd|rd|th)\b/i;
  /**
   * Each member tied to an exact-named NPC actor when the world has one, else keyed by name. `prefer(actor)` scores actors
   * sharing that name (0.119.0, found rehearsing the faces paste: Siddhe's unplaced copy was taken over the one already met).
   */
  L.resolveCast = (cast, actors, { prefer = null, wide = false } = {}) => {
    const npcs = (actors ?? []).filter((a) => L.isNpcActor(a));
    const best = (list) => (!prefer || list.length < 2 ? list[0] : list.map((a, i) => ({ a, i, s: Number(prefer(a)) || 0 })).sort((x, y) => (y.s - x.s) || (x.i - y.i))[0].a);
    // Names compared with their accents folded (1.19.0: the book's "Karr Ulfsson" is the actor "Kárr Ulfsson", never a second face).
    return (cast ?? []).map((m) => {
      const n = L.foldName(m.name);
      // An exact name, else the one actor whose name opens with it ("Yrsa" and "Yrsa the Wisest", "Hel" and "Hel, Lady of the Dead").
      const bare = n.replace(/^(dr|mr|mrs|ms)\.?\s+/, "");
      let hit = best(npcs.filter((a) => L.foldName(a.name) === n)) ?? best(npcs.filter((a) => L.foldName(a.name) === bare));
      if (!hit && bare.length >= 3) {
        const opens = npcs.filter((a) => { const an = L.foldName(a.name); return an.startsWith(`${bare} `) || an.startsWith(`${bare},`); });
        if (opens.length === 1) hit = opens[0];
      }
      if (!hit && bare.length >= 4 && /\s/.test(bare)) {
        // Or the one actor whose whole name the list name opens with ("Baroness Anna Krezkova" and "Baroness Anna Krezkov"); one-word names (Erika, Erik) never.
        const opened = npcs.filter((a) => { const an = L.foldName(a.name); return an.length >= 4 && /\s/.test(an) && bare.startsWith(an) && bare.length - an.length <= 2; });
        if (opened.length === 1) hit = opened[0];
      }
      if (!hit && wide) {
        // A paste of profiles looks further (0.121.0, found on the Strahd rehearsal): an alias ("Vasilka" for the book's "Vasilka, the
        // Flesh Golem"), then a token's name, then a form of the person ("Sasha Ivliskova- Vampire Spawn").
        const alias = new Set((m.aliases ?? []).map((x) => L.foldName(x)).filter((x) => x.length >= 3));
        hit = best(npcs.filter((a) => alias.has(L.foldName(a.name))))
          ?? best(npcs.filter((a) => [n, ...alias].includes(L.foldName(a.prototypeToken?.name ?? ""))))
          ?? best(npcs.filter((a) => { const an = L.foldName(a.name); const rest = an.startsWith(bare) ? an.slice(bare.length) : ""; return bare.length >= 3 && /^\s*[-,(–]/.test(rest) && FORM_WORD.test(rest); }));
      }
      const subject = hit ? L.subjectFromActor(hit) : L.subjectFromName(m.name);
      return { ...m, name: hit ? hit.name : m.name, aliases: [...new Set([...(m.aliases ?? []), m.name])], subject };
    });
  };

  /** Record entries for the cast, without meetings; an existing entry is left as it is. */
  L.prepareRecord = (record, resolved) => {
    let next = record;
    let added = 0;
    const adopted = [];
    for (const m of resolved ?? []) {
      if (!m.subject?.key) continue;
      // A member first prepared under a name, now tied to an actor, moves onto the actor.
      const moved = L.adoptByName(next, { ...m.subject, names: [...new Set([...(m.subject.names ?? []), ...(m.aliases ?? [])])] });
      if (moved.from) { next = moved.record; adopted.push([moved.from, m.subject.key]); }
      if (next.subjects[m.subject.key]) {
        // Already known or met: only its place in the book is written, nothing a player sees.
        if (next === record) next = structuredClone(record);
        const e = next.subjects[m.subject.key];
        L.markCast(e);
        // A chapter the GM set by hand, even Elsewhere, is never moved by a reader.
        if (!e.chapter && m.chapter && !e.chapterSet) e.chapter = m.chapter;
        if (!e.sourceUuid && m.sourceUuid) e.sourceUuid = m.sourceUuid;
        continue;
      }
      next = L.reveal(next, { subject: m.subject, texts: {}, at: null, sourceUuid: m.sourceUuid ?? null });
      next.subjects[m.subject.key].chapter = m.chapter ?? "";
      L.markCast(next.subjects[m.subject.key]);
      added += 1;
    }
    return { record: next, added, adopted };
  };
})();

// The chat log read back as meetings: what the party already met before the
// module was installed. Pure; the world side hands in messages and combats.
(() => {
  const L = globalThis.Lorekeeper;
  const HOUR = 60 * 60 * 1000;
  const iso = (ts) => new Date(Number(ts) || 0).toISOString();

  /**
   * @param {object[]} messages  ChatMessages (or data), any order
   * @param {object[]} combats   Combats that survive in the tracker
   * @param {{actorById: (id) => object|null, sceneName: (id) => string, isGM: (userId) => boolean}} deps
   * @returns {Array<{subject, meeting}>} oldest first, the hour rule already applied
   */
  L.planBackfill = (messages, combats, { actorById, sceneName = () => "", isGM = () => false }) => {
    const sorted = [...(messages ?? [])].sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
    // PCs present: every character whose own message falls within an hour of the moment.
    const pcLines = sorted.map((m) => ({ ts: Number(m.timestamp) || 0, actor: m.speaker?.actor ? actorById(m.speaker.actor) : null })).filter((x) => x.actor?.type === "character");
    const partyAt = (ts) => [...new Set(pcLines.filter((x) => Math.abs(x.ts - ts) <= HOUR).map((x) => x.actor.name))];
    const out = [];
    for (const m of sorted) {
      const subject = L.readSpeech(m, { resolveSpeaker: (sp) => ({ token: null, actor: sp.actor ? actorById(sp.actor) : null }), activePlayers: 1, isGM });
      if (!subject) continue;
      const ts = Number(m.timestamp) || 0;
      out.push({ subject, meeting: { how: "spoke", sceneId: m.speaker?.scene ?? null, scene: sceneName(m.speaker?.scene), at: iso(ts), gameDate: null, party: partyAt(ts) } });
    }
    for (const c of combats ?? []) {
      // Only a fight that began counts, and only one that knows when it was made.
      if (!(c?.started || Number(c?.round) > 0)) continue;
      const ts = Number(c._stats?.createdTime) || 0;
      if (!ts) continue;
      const { faces, party } = L.combatFaces(c);
      for (const face of faces) out.push({ subject: face, meeting: { how: "fought", sceneId: c.scene?.id ?? null, scene: L.sceneLabel(c.scene), at: iso(ts), gameDate: null, party } });
    }
    // The hour rule, so the plan's counts are what will be recorded.
    const kept = [];
    for (const item of out.sort((a, b) => a.meeting.at.localeCompare(b.meeting.at))) {
      const ts = Date.parse(item.meeting.at);
      const dup = kept.some((k) => k.subject.key === item.subject.key && k.meeting.sceneId === item.meeting.sceneId && ts - Date.parse(k.meeting.at) < HOUR);
      if (!dup) kept.push(item);
    }
    return kept;
  };

  /** The plan onto the record: the hour rule applies, nothing is masked, a What befell line per meeting. */
  /**
   * What the chat log would add, a face at a time (Catch up's preview, 0.95.0): only the meetings the record does not hold yet,
   * as the hour rule would keep them, with the places they were in. Newest first by their last meeting.
   */
  /**
   * The GM's chat lines the reader passed over, and why (1.19.0, the GM: Catch up said nothing of them): spoken as a name with no
   * token or actor (each name counted, and matched to the one face of that name when the record has it), spoken as a player
   * character, or spoken as an actor no longer in the world. Only plain talk counts: never a roll, a card or a GM-only whisper.
   * `plan` holds a meeting for each line spoken as a matched name, for Catch up to record when ticked.
   */
  // A title alone is no one's name (found live: "Mother" matched Mother Guhnbarg).
  const TITLE_ONLY = /^(?:jarl|king|queen|lord|lady|sir|dame|father|mother|sister|brother|baron|baroness|count|countess|captain|chief|elder|the|old|young|saint|doctor|dr|master|mistress|prince|princess|guard|priest|priestess)$/i;
  L.chatSkips = (messages, record, { actorById = () => null, sceneName = () => "", isGM = () => false, notSpeech = () => false } = {}) => {
    const sorted = [...(messages ?? [])].sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
    const pcLines = sorted.map((m) => ({ ts: Number(m.timestamp) || 0, actor: m.speaker?.actor ? actorById(m.speaker.actor) : null })).filter((x) => x.actor?.type === "character");
    const partyAt = (ts) => [...new Set(pcLines.filter((x) => Math.abs(x.ts - ts) <= HOUR).map((x) => x.actor.name))];
    const people = Object.entries(record?.subjects ?? {}).filter(([, e]) => !e?.extra).map(([key, e]) => ({ key, e, names: [e.name, e.mask?.realName, ...(e.aliases ?? [])].filter(Boolean).map((n) => L.foldName(n)) }));
    const faceFor = (alias) => {
      const want = L.foldName(alias);
      if (want.length < 3 || TITLE_ONLY.test(want)) return null;
      const exact = people.filter((p) => p.names.includes(want));
      if (exact.length === 1) return exact[0];
      if (exact.length) return null;
      const opens = people.filter((p) => p.names.some((n) => n.startsWith(`${want} `) || n.startsWith(`${want},`)));
      return opens.length === 1 ? opens[0] : null;
    };
    const alias = new Map();
    let asCharacter = 0, gone = 0;
    const plan = [];
    for (const m of sorted) {
      if (!m?.author?.isGM || L.isSystemCard(m) || m.flags?.[L.ID] || (Array.isArray(m.rolls) && m.rolls.length)) continue;
      const whisper = Array.isArray(m.whisper) ? m.whisper : [];
      if (whisper.length && whisper.every((id) => isGM(id))) continue;
      const sp = m.speaker ?? {};
      if (!sp.token && !sp.actor) {
        const name = String(sp.alias ?? "").replace(/\s+/g, " ").trim();
        // Never a GM's own name, another module's notice (found live: "The Bestiary", "Lorekeeper") or a card: speech is plain words.
        if (!name || isGM(m.author?.id) && name === (m.author?.name ?? "") || notSpeech(name) || /<(?:div|section|table|header|footer|img|button|h[1-6])\b/i.test(String(m.content ?? ""))) continue;
        const row = alias.get(name) ?? alias.set(name, { alias: name, n: 0, face: faceFor(name) }).get(name);
        row.n += 1;
        if (row.face) {
          const ts = Number(m.timestamp) || 0;
          const e = row.face.e;
          plan.push({ alias: name, subject: { key: row.face.key, kind: e.kind ?? "People", name: e.name, names: [e.name], img: e.img ?? null, uuid: e.uuid ?? null },
            meeting: { how: "spoke", sceneId: sp.scene ?? null, scene: sceneName(sp.scene), at: new Date(ts).toISOString(), gameDate: null, party: partyAt(ts) } });
        }
        continue;
      }
      if (sp.actor && !sp.token) {
        const actor = actorById(sp.actor);
        if (!actor) gone += 1;
        else if (actor.type === "character") asCharacter += 1;
      }
    }
    // A matched name counts only the meetings not yet recorded (an hour apart, as play counts them); one with none left is not shown.
    const fresh = (name) => (L.chatPreview(record, plan.filter((p) => p.alias === name))[0]?.count ?? 0);
    const aliases = [...alias.values()].map((r) => ({ alias: r.alias, n: r.face ? fresh(r.alias) : r.n, key: r.face?.key ?? null, name: r.face ? (r.face.e.mask?.realName || r.face.e.name) : null }))
      .filter((r) => r.n > 0).sort((a, b) => (b.n - a.n) || a.alias.localeCompare(b.alias));
    return { aliases, asCharacter, gone, plan };
  };

  L.chatPreview = (record, plan = []) => {
    const by = new Map();
    let next = record;
    for (const { subject, meeting } of plan ?? []) {
      const e = next?.subjects?.[subject.key];
      if (e && !L.shouldRecord(e, meeting.sceneId, meeting.at)) continue;
      next = L.recordMeeting(next, subject, meeting);
      const row = by.get(subject.key) ?? by.set(subject.key, { key: subject.key, name: subject.name, count: 0, places: [], last: "" }).get(subject.key);
      row.count += 1;
      if (meeting.scene && !row.places.includes(meeting.scene)) row.places.push(meeting.scene);
      if (meeting.at > row.last) row.last = meeting.at;
    }
    return [...by.values()].sort((a, b) => b.last.localeCompare(a.last) || a.name.localeCompare(b.name));
  };
  L.applyBackfill = (record, plan, t) => {
    let next = record;
    let meetings = 0;
    const faces = new Set();
    const adoptions = [];
    for (const { subject, meeting } of plan ?? []) {
      const adopted = L.adoptByName(next, subject);
      next = adopted.record;
      if (adopted.from) adoptions.push([adopted.from, subject.key]);
      if (!L.shouldRecord(next.subjects[subject.key], meeting.sceneId, meeting.at)) continue;
      next = L.recordMeeting(next, subject, meeting);
      next = L.addBefellEntry(next, subject, { text: L.meetingLine(meeting, t), at: meeting.at, gameDate: null, by: null, meeting: true });
      meetings += 1;
      faces.add(subject.key);
    }
    return { record: next, meetings, faces: faces.size, adopted: adoptions };
  };
})();

// The GM's overview of the cast, chapter by chapter.
(() => {
  const L = globalThis.Lorekeeper;
  /** @returns {string} HTML: an <h2> per chapter, members linked, met ones marked */
  L.renderCastIndex = (record, t, pageUuidFor) => {
    const chapters = new Map();
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      const ch = e.chapter ?? "";
      (chapters.get(ch) ?? chapters.set(ch, []).get(ch)).push({ key, ...e });
    }
    const parts = ['<div class="lk-page lk-cast">'];
    for (const ch of [...chapters.keys()].sort(L.chapterSort)) {
      const members = chapters.get(ch).sort((a, b) => a.name.localeCompare(b.name));
      parts.push(`<h2>${L.escape(ch || t("LOREKEEPER.Dramatis.Unplaced"))}</h2><ul>`);
      for (const m of members) {
        const uuid = pageUuidFor(m.key);
        const name = m.mask?.realName || m.name;
        const label = uuid ? `@UUID[${uuid}]{${String(name).replace(/[{}]/g, "")}}` : L.escape(name);
        const n = m.met?.count ?? 0;
        const state = n === 0 ? t("LOREKEEPER.Faces.Prepared") : n === 1 ? t("LOREKEEPER.Ledger.MetOnce") : t("LOREKEEPER.Ledger.Met", { count: L.countWord(n) });
        parts.push(`<li>${label} <span class="lk-muted">${L.escape(state)}</span></li>`);
      }
      parts.push("</ul>");
    }
    parts.push("</div>");
    return parts.join("");
  };
})();

// The named actors: the people a world keeps as actors of their own, told
// apart from creatures by their names, so Read the chapters can list them
// even when no page or cast list names them.
(() => {
  const L = globalThis.Lorekeeper;

  const GENERIC = /\b(raider|raiders|raid|leader|wizard|cleric|druid|archer|squad|wall|guard|guards|seerguard|v[öo]lv|skald|noble|priest|mage|knight|scout|spy|thug|veteran|commoner|gladiator|berserker|assassin|archmage|acolyte|cult|cultist|fanatic|devotee|zombie|skeleton|crew|member|captain|soldier|warrior|bandit|pirate|sailor|merchant|apprentice|elder|yoten|tallfolk|swarm|school|improved|old|witch|crewman|servant|thrall|hunter|shaman|chief|chieftain|drow|duergar|goblin|orc|kobold|giant|elf|dwarf|human|halfling|gnome|dragon|wyrmling|golem|mephit|elemental|ghost|ghoul|ghast|wight|wraith|lich|troll|ogre|spirit|shadow|specter|spectre|squire|hireling|guardian|sentry|idol|statue|hound|wolf|bear|boar|elk|goat|horse|rat|cat|owl|eagle|hawk|raven|serpent|snake|spider|shark|whale|fish|puffin|legend|seeker|were\w+|survivor|npc|character|hag|blight|strix|corpse|villager|peasant|patron|townsperson|naturalist|assailant|brawler|performer|student|professor|monk|sage|thief|medic|initiate|champion|reaver|rider|warden|wanderer|explorer|consort|inquisitor|trooper|shipmate|nightmare|angel|archon|demon|devil|fiend|rakshasa|abishai|demodand|guardinal|rilmani|hoplite|pledgemage|mongrelfolk|simulacrum|spelljammer|anarchist|sorcerer|inventor|tinkerer|stalker|harbinger|portrait|coven|overlord|wretch|titan|hellion|incarnate|apparition|presence|portent|spawn|vampire|trap|wagon|mound|slaad|prop|door|chest|altar|lever|statue|carriage|cart|boat|ship|barricade|vistani|vistana|refugee|refugees|villagers|townsfolk|crowd|mob|tusser|tussers|valkry|valkries|valkyrie|draugr|tomten)\b/i;
  const TITLE = /^(king|queen|jarl|lord|lady|sir|dame|mother|father|brother|sister|elder|captain|chief|prince|princess|baron|baroness|count|countess|duke|duchess|high|saint|st\.|dr\.|doctor)\b/i;
  const EPITHET = /,|\bthe\b|\bof\b/i;
  const PROP_TYPE = /^(custom|vehicle|construct)/i;
  // Shared with personas (0.44.2), which judge a name's head word by the same lists.
  L.GENERIC_WORD = GENERIC;
  L.TITLE_WORD = TITLE;
  /** Folders that hold the campaign's people by name, where a statblock with no creature type is still a person. */
  const NPC_FOLDER = /npc|people|persona|cast|villain|characters/i;
  /** Folders that hold creatures and imported statblocks rather than the campaign's people. */
  L.CREATURE_FOLDER = /creature|monster|srd|compendium|2014|2024|familiar|wild shape|trap|jb2a|armorsmith|usdm|dmdave|lfotdf|in the shadows|allies & antagonists|summon|spirit/i;

  /**
   * @param {object} actor
   * @param {{genericNames: Set<string>}} options  lowercased names of the world's creature actors
   */
  L.isNamedActor = (actor, { genericNames = new Set() } = {}) => {
    if (!L.isNpcActor(actor)) return false;
    const n = String(actor.name ?? "").replace(/\s*\(.*\)$/, "").trim();
    if (!n || genericNames.has(n.toLowerCase())) return false;
    const type = String(actor.system?.details?.type?.value ?? "").toLowerCase();
    const folder = String(actor.folder?.name ?? "");
    // Props and vehicles are never people, whatever they are called; a name with a digit is a map piece.
    if (PROP_TYPE.test(type) || /\d/.test(n)) return false;
    if (TITLE.test(n) || EPITHET.test(n)) return !/^(swarm|school|rug|cloud|pile|wall) of/i.test(n);
    if (GENERIC.test(n)) return false;
    // A single capitalised word carrying a Norse letter is a name (Boða), whatever the statblock calls it.
    if (/^[A-ZÀ-Þ][^\s]*[ðþæøåÐÞÆØÅ][^\s]*$/.test(n) && !/\s/.test(n)) return true;
    // A statblock with no creature type set is a person only when it is filed with the people (an NPC folder).
    if (!type) return NPC_FOLDER.test(folder) && /^[A-ZÀ-Þ]/.test(n);
    return /^(humanoid|celestial|fiend)/.test(type) && /^[A-ZÀ-Þ]/.test(n);
  };

  // The first real paragraph: an artwork credit at the top of a biography is not who they are.
  const firstParagraph = (html) => { const h = L.harvest(html ?? ""); return [...(h.common ?? []), ...(h.learned ?? []), ...(h.secret ?? [])].find((p) => !L.isCreditLine?.(p)) ?? ""; };

  /**
   * A person's name among imported statblocks: two words at least, no generic
   * or species word anywhere in it (a title does not excuse one: Elder Shoosuva
   * is a fiend), and the named-actor rules besides.
   */
  L.personLike = (actor) => {
    const n = String(actor?.name ?? "").replace(/\s*\(.*\)$/, "").trim();
    // Only a creature or monster folder may hold people; a module's import folder never does.
    if (!/creature|monster/i.test(String(actor?.folder?.name ?? ""))) return false;
    if (n.split(/\s+/).length < 2 || GENERIC.test(n)) return false;
    return L.isNamedActor(actor, { genericNames: new Set() });
  };

  /**
   * Members from the world's named actors outside the creature folders: the
   * chapter is the first chaptered page that mentions the name, the Persona
   * is the biography's first paragraph.
   */
  /** Which faces owe a Dramatis Personae: the cast (chaptered or name-keyed), every met person and every face the book writes for; never an extra, never a place or a page. */
  L.wantsProfile = (key, entry, { inBook = false, record = null } = {}) => {
    if (!entry || entry.extra) return false;
    if (!["People", "Beasts"].includes(entry.kind ?? "People")) return false;
    // A face the book of profiles writes one for owes it, met Beast or Person, chaptered or not (0.43.0: Morgantha).
    if (inBook) return true;
    // A plain stat block ("Raider", a person since 0.50.0) is no one to write a profile of.
    if (typeof L.plainFace === "function" && L.plainFace(record ?? { subjects: { [key]: entry } }, key)) return false;
    if (entry.cast || String(entry.chapter ?? "") || String(key).startsWith("Name.")) return true;
    return entry.kind === "People" && (entry.met?.count ?? 0) > 0;
  };

  /** The distinct chapters the record's faces sit in, in chapter order; Elsewhere is not a chapter. */
  L.chaptersOf = (record) => [...new Set(Object.values(record?.subjects ?? {}).map((e) => String(e.chapter ?? "")).filter(Boolean))].sort(L.chapterSort);

  /**
   * The named actors a source page points at in bold: an NPC actor whose
   * exact name sits inside <b> or <strong> on any source page that is not a
   * harvest book. Chaptered by the first such page in chapter order.
   */
  L.castFromBoldNames = (pages, actors, options = {}) => {
    const bold = (html) => [...String(html ?? "").matchAll(/<(?:b|strong)\b[^>]*>([\s\S]*?)<\/(?:b|strong)>/gi)].map((m) => L.normName(L.stripTags(m[1])));
    const usable = (pages ?? []).filter((p) => !L.isBestiaryJournal(p.journalName)).map((p) => ({ p, names: new Set(bold(p.html)), chapter: L.chapterOf(p, options) }))
      .sort((a, b) => L.chapterSort(a.chapter, b.chapter));
    // The named-actor gate, with one allowance: a world that files its people among imported statblocks
    // (a 1,700-actor Creatures folder) still gets a bolded person back, so long as the name is a person's:
    // two words at least, no generic word, no species name.
    const folderName = (a) => a.folder?.name ?? "";
    const generic = new Set((actors ?? []).filter((a) => L.CREATURE_FOLDER.test(folderName(a)) && !L.personLike(a)).map((a) => String(a.name).toLowerCase()));
    const byName = new Map();
    for (const actor of actors ?? []) {
      if (!L.isNpcActor(actor)) continue;
      if (L.CREATURE_FOLDER.test(folderName(actor)) ? !L.personLike(actor) : !L.isNamedActor(actor, { genericNames: generic })) continue;
      const k = L.normName(actor.name);
      if (!k || byName.has(k)) continue;
      const hit = usable.find((x) => x.names.has(k));
      if (!hit) continue;
      byName.set(k, { name: actor.name, chapter: hit.chapter, chapters: [hit.chapter], sourceUuid: hit.p.uuid ?? null, sections: {}, subject: L.subjectFromActor(actor) });
    }
    return [...byName.values()];
  };

  /**
   * The book's own cast (0.43.0): every character in a book of profiles whose NPC actor is in the
   * world, under the book's chapter, the actor matched by the book's name or any alias (a world spells
   * Mordenkainen "Mordekainen"). The book's name rides along as an alias, so Fill finds the profile.
   *
   * @param {object} book  name to { chapter?, aliases?, sections, quote }
   * @param {Array} actors
   */
  /** Faces whose chapter the world spells otherwise ("Queen’s" for "Queen's") take the world's spelling (0.45.0). */
  L.respellChapters = (record, chapters = []) => {
    const next = structuredClone(record);
    for (const e of Object.values(next.subjects ?? {})) {
      if (!e?.chapter) continue;
      const w = chapters.find((c) => c !== e.chapter && L.normName(c) === L.normName(e.chapter));
      if (w) e.chapter = w;
    }
    return next;
  };

  L.castFromBook = (book, actors = [], { known = new Set(), chapters = [] } = {}) => {
    // The world's own spelling of a chapter the book spells with other apostrophes (0.45.0).
    const spelt = (c) => chapters.find((w) => L.normName(w) === L.normName(c)) ?? c;
    const npcs = (actors ?? []).filter((a) => L.isNpcActor(a));
    const out = [];
    const used = new Set();
    const bare = (a) => L.normName(String(a.name).replace(/\s*\(.*\)$/, ""));
    // 1.14.0: "Mera, Seer of Fallegur" is Mera.
    const lead = (a) => L.normName(String(a.name).split(",")[0]);
    for (const [name, p] of Object.entries(book ?? {})) {
      const wanted = new Set([name, ...(p?.aliases ?? [])].map((n) => L.normName(n)));
      // A kind of creature is never a person of the book (0.45.0): an alias "Wraith" or a profile "Imp" does not
      // claim the statblock of that name. A one-word person ("Inda", "Crunch") still finds their actor.
      const matches = npcs.filter((a) => (wanted.has(L.normName(a.name)) || wanted.has(bare(a)) || wanted.has(lead(a))) && !L.isSpeciesName?.(a.name));
      // A person the other readers (or the record) already hold, under any of these actors, is never added again.
      if (matches.some((a) => known.has(L.faceKeyOf(a)) || known.has(`Actor.${a.id}`))) continue;
      // An exact name before a variant ("Strahd von Zarovich" before "Strahd von Zarovich (Mist Form)").
      const actor = matches.find((a) => !used.has(a.id) && wanted.has(L.normName(a.name))) ?? matches.find((a) => !used.has(a.id));
      if (!actor) continue;
      used.add(actor.id);
      const chapter = p?.chapter ? spelt(String(p.chapter)) : "";
      out.push({ name: actor.name, chapter, chapters: chapter ? [chapter] : [], sourceUuid: null, sections: {}, subject: L.subjectFromActor(actor),
        aliases: [...new Set([name, ...(p?.aliases ?? [])].filter((n) => L.normName(n) !== L.normName(actor.name)))] });
    }
    return out;
  };

  /**
   * The names an actor goes by for the book (1.14.0): its name, its token's name, the name without "(...)" and the name before
   * a comma ("Mera, Seer of Fallegur"), each once.
   */
  L.actorBookNames = (name, tokenName = "") => {
    const out = [];
    for (const n of [name, tokenName]) {
      const s = String(n ?? "").trim();
      if (!s) continue;
      out.push(s, s.replace(/\s*\(.*\)$/, "").trim(), s.split(",")[0].trim());
    }
    return [...new Set(out.filter(Boolean))];
  };

  /**
   * An NPC sheet the GM opened with no entry behind it (1.14.0, the GM: "mera and jorei have none"): the cast member the
   * book makes of it, as Read the chapters would, or null when the book does not write this person or the name is a kind of
   * creature. Carries the book's sections and quote for the Dramatis page.
   */
  L.sheetCastMember = (book, { subject, tokenName = "", chapters = [] } = {}) => {
    if (!subject?.key || !book) return null;
    const names = L.actorBookNames(subject.name, tokenName);
    if (!names.length || L.isSpeciesName?.(subject.name)) return null;
    const hit = L.profileFor(book, names);
    if (!hit?.profile) return null;
    const p = hit.profile;
    const chapter = p.chapter ? (chapters.find((w) => L.normName(w) === L.normName(p.chapter)) ?? String(p.chapter)) : "";
    return { name: subject.name, chapter, chapters: chapter ? [chapter] : [], sourceUuid: null, sections: { ...(p.sections ?? {}) }, quote: String(p.quote ?? ""),
      subject: { ...subject, names: [...new Set([...(subject.names ?? []), ...names])] },
      aliases: [...new Set([hit.name, ...(p.aliases ?? [])].filter((n) => L.normName(n) !== L.normName(subject.name)))] };
  };

  L.castFromActors = (actors, pages, options = {}) => {
    const folderName = (a) => a.folder?.name ?? "";
    const generic = new Set((actors ?? []).filter((a) => L.CREATURE_FOLDER.test(folderName(a)) && !L.personLike(a)).map((a) => String(a.name).toLowerCase()));
    // A page is chaptered when it sits in a chapter folder, or is an arc journal under a source root; never a bestiary, never a loose journal.
    const roots = options.roots ?? [];
    const CHAPTER_NAME = /^(Chapter|Arc|Act|Part|Book|Episode|Session)\b/i;
    const chaptered = (p) => !L.isBestiaryJournal(p.journalName) && ((p.folderName && CHAPTER_NAME.test(p.folderName)) || (p.folderName && roots.includes(p.folderName) && CHAPTER_NAME.test(p.journalName ?? "")));
    const chapteredPages = (pages ?? []).filter(chaptered);
    // One member per person: a world often holds the same NPC twice; the copy with a biography speaks for them.
    const bioLength = (a) => String(a.system?.details?.biography?.value ?? "").length;
    const byName = new Map();
    for (const actor of actors ?? []) {
      // A world that files its people among imported statblocks still gives up a person's name, but only one a chaptered page mentions.
      const filed = L.CREATURE_FOLDER.test(folderName(actor));
      if (filed ? !L.personLike(actor) : !L.isNamedActor(actor, { genericNames: generic })) continue;
      const k = L.normName(actor.name);
      if (!byName.has(k) || bioLength(actor) > bioLength(byName.get(k))) byName.set(k, actor);
    }
    const out = [];
    for (const actor of byName.values()) {
      const name = String(actor.name).replace(/\s*\(.*\)$/, "").trim();
      const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
      const hit = chapteredPages.map((p) => ({ p, chapter: L.chapterOf(p, options) })).sort((a, b) => L.chapterSort(a.chapter, b.chapter)).find((x) => re.test(L.stripTags(x.p.html ?? "")));
      if (!hit && L.CREATURE_FOLDER.test(folderName(actor))) continue;
      out.push({ name: actor.name, chapter: hit?.chapter ?? "", chapters: hit ? [hit.chapter] : [], sourceUuid: hit?.p.uuid ?? null,
        sections: { Persona: firstParagraph(actor.system?.details?.biography?.value) }, subject: L.subjectFromActor(actor) });
    }
    return out;
  };
})();

// Where the story stands: a table that adds the Lorekeeper late tells it
// which chapters are played, and everyone from them is marked met.
(() => {
  const L = globalThis.Lorekeeper;
  const CHAPTER = /^(act|chapter|part|book)\s+[0-9ivxlc]+\b/i;

  /** "CG-COS-Actors / Act 1 / NPCs" is Act 1; a folder with no chapter or act names none. */
  L.folderChapter = (path) => {
    for (const seg of String(path ?? "").split("/").map((s) => s.trim())) { const m = CHAPTER.exec(seg); if (m) return m[0].replace(/\s+/g, " "); }
    return "";
  };

  /**
   * Everyone the story could have brought the party to: the record's faces
   * (their own chapter, else their actor's folder) and the named actors in
   * chaptered folders that the record lacks. A name repeated in one folder
   * is a crowd, not a face.
   * @param {object} record
   * @param {Array<{actor: {id, name}, path: string}>} actors  NPC actors with their folder paths
   */
  L.storyCandidates = (record, actors = [], { isCreature = () => false } = {}) => {
    const out = []; const byKey = new Map(); const names = new Map();
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      if (!(key.startsWith("Actor.") || key.startsWith("Name.")) || e.extra) continue;
      const real = e.mask?.realName || e.name;
      names.set(L.normName(real), key);
      byKey.set(key, { key, name: real, chapters: e.chapter ? [e.chapter] : [], met: (e.met?.count ?? 0) > 0, monster: false, creature: false, subject: { key, name: e.name, kind: e.kind, img: e.img ?? null } });
    }
    const perFolder = new Map();
    for (const { actor, path } of actors) { const k = `${path}|${L.normName(actor.name)}`; perFolder.set(k, (perFolder.get(k) ?? 0) + 1); }
    const tie = (c, ch) => { if (ch && !c.chapters.includes(ch)) c.chapters.push(ch); };
    for (const { actor, path, mentioned = "" } of actors) {
      const chapter = L.folderChapter(path);
      const key = L.faceKeyOf(actor);
      const have = byKey.get(key);
      if (have) { tie(have, chapter); if (/monster/i.test(path)) have.monster = true; continue; }
      if (!chapter || perFolder.get(`${path}|${L.normName(actor.name)}`) > 1) continue;
      const known = names.get(L.normName(actor.name));
      if (known) { tie(byKey.get(known), chapter); continue; }
      names.set(L.normName(actor.name), key);
      const c = { key, name: actor.name, chapters: [], met: false, monster: /monster/i.test(path), creature: !!isCreature(actor.name), subject: L.subjectFromActor(actor) };
      tie(c, chapter); tie(c, mentioned);
      byKey.set(key, c);
    }
    for (const c of byKey.values()) { c.chapter = c.chapters[0] ?? ""; out.push(c); }
    return out.sort((a, b) => L.chapterSort(a.chapter, b.chapter) || a.name.localeCompare(b.name));
  };

  // ---- likely the same face ----
  const SPLIT = /^(.+?)(?:\s+-\s+|,\s+|\s+\()(.+?)\)?$/;
  const FORM = /\bform\b|\bspawn\b|\bimproved\b|\bversion\b|^\d+(st|nd|rd|th)\b/i;
  /** "Rahadin, Kinslayer" is Rahadin; "Athils Vestemb (Improved)" is Athils Vestemb; a plain name is its own base. */
  const EPITHET = /^(.+?)\s+the\s+(.+)$/i;
  L.baseName = (name) => { const raw = String(name ?? "").trim(); const m = SPLIT.exec(raw) ?? EPITHET.exec(raw); return { base: (m ? m[1] : raw).trim(), suffix: m ? m[2].trim() : "" }; };

  /**
   * Faces that look like one person: the same name, or one name before forms and
   * titles. Sure when every name is the same, one of them is the plain base name,
   * or every other suffix is a form ("1st Form", "Vampire Spawn", "Improved").
   * The kept face comes first: met, then plain-named, then the most meetings.
   */
  L.likelySameFaces = (record, { tokenNameOf = () => "" } = {}) => {
    const groups = new Map();
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      if (e.extra || !(key.startsWith("Actor.") || key.startsWith("Name.")) || !["People", "Beasts", undefined].includes(e.kind)) continue;
      const real = e.mask?.realName || e.name;
      const { base, suffix } = L.baseName(real);
      const n = L.normName(base); if (!n) continue;
      (groups.get(n) ?? groups.set(n, { base, members: [] }).get(n)).members.push({ key, real, suffix, met: e.met?.count ?? 0 });
    }
    const out = [];
    for (const { base, members } of groups.values()) {
      if (members.length < 2) continue;
      const same = new Set(members.map((m) => L.normName(m.real))).size === 1;
      const plain = members.some((m) => !m.suffix);
      const forms = members.filter((m) => m.suffix).every((m) => FORM.test(m.suffix));
      members.sort((a, b) => (Number(b.met > 0) - Number(a.met > 0)) || (Number(!b.suffix) - Number(!a.suffix)) || (b.met - a.met) || a.key.localeCompare(b.key));
      // Every member's token carries the person's name ("Strahd" on all three of Strahd's forms): the table already calls them one.
      const tokenNames = members.map((m) => L.normName(tokenNameOf(m.key) ?? ""));
      const oneToken = tokenNames.every((n) => n && n === L.normName(base));
      out.push({ base, keys: members.map((m) => m.key), names: members.map((m) => m.real), sure: same || plain || forms || oneToken });
    }
    return out.sort((a, b) => a.base.localeCompare(b.base));
  };

  /** The face the record keeps under any of these names (its shown or real name, or an alias), never an Extra; null when none. */
  L.faceByNames = (record, names = []) => {
    const want = new Set((names ?? []).map((x) => L.normName(x)).filter(Boolean));
    if (!want.size) return null;
    const hit = Object.entries(record?.subjects ?? {}).find(([, e]) => !e?.extra && ["People", "Beasts", undefined].includes(e?.kind)
      && [e.mask?.realName, e.name, ...(e.aliases ?? [])].some((x) => x && want.has(L.normName(x))));
    return hit?.[0] ?? null;
  };

  /**
   * The duplicates a paste of profiles folds by itself (0.119.0): the sure groups holding a pasted face, the pasted face kept
   * (it is the one the paste chose), never a group with a face still masked (the GM folds those by hand, in Fold duplicates).
   */
  L.importFoldGroups = (record, groups = [], keys = []) => {
    const pasted = new Set(keys);
    const masked = (k) => { const e = record?.subjects?.[k]; return !!e?.mask?.masked && !e?.mask?.revealed; };
    return (groups ?? []).filter((g) => g.sure && g.keys.some((k) => pasted.has(k)) && !g.keys.some(masked))
      .map((g) => { const keep = g.keys.find((k) => pasted.has(k)); return { ...g, keys: [keep, ...g.keys.filter((k) => k !== keep)] }; });
  };

  /**
   * Actors that are a face already known under its name: an NPC actor with the
   * same real name (or one of the face's aliases) as an existing person, never a
   * kind of creature, never an extra, never one already linked or with its own face.
   * @returns {Array<[string, string]>} [actorId, faceKey]
   */
  L.sameNameLinks = (record, actors = [], { isCreature = () => false } = {}) => {
    const byName = new Map();
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      if (!key.startsWith("Actor.") || e.extra || (e.kind && !["People", "Beasts"].includes(e.kind))) continue;
      if (isCreature(e.mask?.realName || e.name)) continue;
      for (const n of [e.mask?.realName || e.name, ...(e.aliases ?? [])]) { const k = L.normName(n); if (k && !byName.has(k)) byName.set(k, key); }
    }
    const out = [];
    for (const a of actors) {
      if (a.flags?.[L.ID ?? "the-lorekeeper"]?.faceOf || record?.subjects?.[`Actor.${a.id}`] || isCreature(a.name)) continue;
      // Or one of the person's forms (0.119.0): "Izek Strazni, 2nd Form" is Izek Strazni.
      const { base, suffix } = L.baseName(a.name);
      const key = byName.get(L.normName(a.name)) ?? (suffix && FORM.test(suffix) ? byName.get(L.normName(base)) : undefined);
      if (key && key !== `Actor.${a.id}`) out.push([a.id, key]);
    }
    return out;
  };

  /** A kind of creature (Guard, Scout): a name both monster books know. Each book also holds its own campaign's named people, which the other lacks. */
  L.sharedCreature = (a, b, name) => !!(a && b && L.monsterEntry(a, name) && L.monsterEntry(b, name));

  /** The chapters to ask about, in book order, each with how many faces and how many are met. */
  L.storyGroups = (candidates) => {
    const by = new Map();
    for (const c of candidates ?? []) for (const ch of c.chapters ?? (c.chapter ? [c.chapter] : [])) { const g = by.get(ch) ?? by.set(ch, { chapter: ch, count: 0, met: 0 }).get(ch); g.count += 1; if (c.met) g.met += 1; }
    return [...by.values()].sort((a, b) => L.chapterSort(a.chapter, b.chapter));
  };

  /** The played chapter a face is met under: the first ticked one, in the order the GM ticked them; null when none is. */
  L.storyChapterIn = (candidate, played = []) => played.find((ch) => (candidate?.chapters ?? []).includes(ch)) ?? null;

  /** One quiet meeting under its chapter for each face not yet met; no What befell line. */
  L.markStoryMet = (record, picks = [], { at = new Date().toISOString() } = {}) => {
    let next = record; const marked = [];
    for (const { subject, chapter } of picks) {
      if ((next.subjects?.[subject.key]?.met?.count ?? 0) > 0) continue;
      next = L.recordMeeting(next, subject, { how: "story", sceneId: null, scene: chapter ?? "", at, gameDate: null, party: [] });
      marked.push(subject.key);
    }
    return { record: next === record ? structuredClone(record) : next, marked };
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/cast.js");
