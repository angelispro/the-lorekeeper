globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The Dossier: one face on a click. Pure: what a viewer may see of a face,
// the threads around it, the little web drawn from them, and where the
// window sits beside a sheet. The world side (dossier.js) hands in the
// record, the page's sections and the viewer.
(() => {
  const L = globalThis.Lorekeeper;

  const esc = (s) => L.escape(s);
  const runIn = (name, text) => `<p><strong><em>${esc(name)}.</em></strong> ${esc(text)}</p>`;
  const IN_PLAY = ["Win", "Loss", "Treatment"];

  /** A player's ledger: how often and where they met, nothing the GM keeps. A creature sized up but never met says so (0.48.0). */
  const playerLedger = (entry, t, dates = null) => {
    const met = entry?.met ?? L.emptyMet();
    const sizedUp = Object.keys(entry?.sizedUp ?? {}).length > 0;
    const bits = [met.count === 0 ? t(sizedUp ? "LOREKEEPER.Ledger.SizedUp" : "LOREKEEPER.Ledger.NotMet") : met.count === 1 ? t("LOREKEEPER.Ledger.MetOnce") : t("LOREKEEPER.Ledger.Met", { count: L.countWord(met.count) })];
    // Never the book's chapter nor the GM's map code (0.51.0).
    if (met.first?.how === "story") bits.push(t("LOREKEEPER.Ledger.FirstBefore"));
    else if (met.first?.scene) {
      const date = met.first.at || met.first.gameDate ? L.dateWords(met.first, dates) : "";
      const scene = typeof L.placeName === "function" ? L.placeName(met.first.scene) : met.first.scene;
      bits.push(t("LOREKEEPER.Ledger.First", { scene, date }).replace(/[,\s]+$/, "").trim());
    }
    return L.renderLedger(bits.map(esc).join(" · "));
  };

  /**
   * What this viewer sees of one face, or null when there is nothing to show:
   * no entry, or a player and a face the party has not met nor learned of.
   * The GM gets the real name and art, the full ledger, one tab per written
   * section (In Play as one tab) and every thread; a player gets the alias
   * and silhouette while masked, the held bands as tabs, and only threads
   * the GM revealed to faces they can see, labels masked.
   */
  /** Whether the plate's seals are pressed (0.193.0): never seen by this reader, or they now hold more bands. Pure. */
  L.sealsPress = (seenBefore, heldNow) => heldNow > 0 && (seenBefore === undefined || seenBefore === null || Number(heldNow) > Number(seenBefore));
  L.dossierModel = (record, key, { isGM = false, sections = {}, t = (k) => k, myNote = "", viewerId = null, userName = (id) => id ?? "", dateMode = null, characters = [], mine = [], myName = "" } = {}) => {
    const entry = record?.subjects?.[key];
    if (!entry) return null;
    if (!isGM && !(L.mayView ? L.mayView(entry, viewerId) : L.isPlayerVisible(entry))) return null;
    const masked = !!entry.mask?.masked;
    const name = isGM ? (entry.mask?.realName || entry.name) : entry.name;
    const img = isGM ? (entry.mask?.realImg || entry.img || null) : (entry.img || null);
    const quote = isGM || !masked ? String(entry.quote ?? "") : "";
    const tabs = [];
    if (isGM) {
      for (const part of L.PROFILE_PARTS) {
        for (const s of part.sections) {
          if (IN_PLAY.includes(s)) continue;
          const text = String(sections?.[s] ?? "").trim();
          if (text) tabs.push({ id: s, label: s, html: `<p>${esc(text)}</p>` });
        }
      }
      const play = IN_PLAY.filter((s) => String(sections?.[s] ?? "").trim());
      if (play.length) tabs.push({ id: "In Play", label: t("LOREKEEPER.Dossier.InPlay"), html: play.map((s) => runIn(s, sections[s].trim())).join("") });
    } else {
      for (const band of L.BANDS) {
        // A tier another player holds privately is theirs to share, not this viewer's to read (0.46.0).
        if (entry.bands?.[band]?.privateTo && !entry.bands[band].privateTo.includes(viewerId)) continue;
        const lines = entry.bands?.[band]?.text;
        // Named as the whisper and the slip name them (0.48.0): Folk, Hunters, Few.
        // A band known in part (0.88.0, clues): what is known, then how many clues are still to learn.
        const left = entry.bands?.[band]?.partial && entry.clueTotals ? Math.max(0, (Number(entry.clueTotals[band]) || 0) - (L.clueCount?.(entry, { viewerId })?.per.find((x) => x.band === band)?.known ?? 0)) : 0;
        const rest = left ? `<p class="lk-clue-left">${Array.from({ length: Math.min(left, 6) }, () => `<span class="lk-clue-card" aria-hidden="true">?</span>`).join("")} <span class="lk-muted">${esc(t("LOREKEEPER.Clue.Left", { n: left }))}</span></p>` : "";
        if (Array.isArray(lines) && lines.length) tabs.push({ id: band, label: L.bandName ? L.bandName(band, { kind: entry.kind, words: L.bandWordsNow?.() ?? null, t }) : t(`LOREKEEPER.Tier.${band}`), html: lines.map((l) => `<p>${esc(l)}</p>`).join("") + rest });
      }
    }
    // What the party saw of it when sized up (0.78.0, the GM: "the npc when sized up does not add that information to the
    // dossier"): the Seen lines The Lore keeps, as their own tab, for the GM too.
    // Their own private sightings too (0.175.0).
    const seen = typeof L.seenLinesFor === "function" ? L.seenLinesFor(entry, { isGM, viewerId }) : (entry.seen?.lines ?? []).filter((l) => String(l ?? "").trim());
    if (seen.length) tabs.push({ id: "seen", label: t("LOREKEEPER.Page.Seen"), html: seen.map((l) => `<p>${esc(l)}</p>`).join("") });
    const empty = tabs.length === 0;
    // The party's side (0.68.0): the party's notes, the theories and my note as tabs beside the lore; the GM's
    // feelings log too. Never on a plain stat block (no one to stand with or theorise about).
    const plain = L.plainFace(record, key);
    const dates = L.dateCtx(record, { t, mode: dateMode });
    const when = (n) => (n?.at || n?.gameDate ? L.dateWords(n, dates) : "");
    const partyNotes = !plain && typeof L.notesModel === "function" ? L.notesModel(record, { isGM, viewerId, about: { kind: "face", key }, userName, when }) : [];
    const feelings = !plain && typeof L.feelingRows === "function" ? L.feelingRows(entry, characters, { isGM, mine, t }) : [];
    const theories = !plain && typeof L.theoriesOf === "function" ? L.theoriesOf(entry, { userName, t }) : [];
    // The party's strings that touch this face (0.107.0: "19 should be all"): with its theories for a player, a tab
    // of their own for the GM to judge, and listed under the ties for both.
    const seenFaces = new Map(L.webModel(record, { isGM, viewerId }).nodes.filter((n) => !n.kind && n.key !== key).map((n) => [n.key, n.name]));
    const guesses = !plain && typeof L.faceGuesses === "function" ? L.faceGuesses(record, key, { seen: seenFaces, userName }) : [];
    // Beside the lore, never among its tiers (the lore's tabs keep their own tests and meaning).
    const sideTabs = [];
    // A face with no talk of it anywhere says so (0.126.0), instead of "Nothing learned yet" waiting on lore that is not there.
    const noTalk = entry.noLore === true && empty;
    if (empty && !isGM) sideTabs.push({ id: "lk-lore", label: t("LOREKEEPER.Dossier.LoreTab"), html: `<p class="lk-muted">${esc(noTalk ? t("LOREKEEPER.ReadHalf.NoTalk", { name }) : t("LOREKEEPER.Dossier.EmptyPlayer"))}</p>` });
    if (!plain) {
      sideTabs.push({ id: "lk-notes", label: t("LOREKEEPER.PartyNotes.Tab", { n: partyNotes.length }), html: L.partyNotesTabHtml(partyNotes, { t }) });
      if (!isGM) sideTabs.push({ id: "lk-theories", label: t("LOREKEEPER.Theory.Tab", { n: theories.length + guesses.filter((g) => !g.no).length }), html: L.theoriesTabHtml(theories, { t }) + L.faceGuessesHtml(guesses, { t, heading: true }) });
      if (isGM && guesses.length) sideTabs.push({ id: "lk-guesses", label: t("LOREKEEPER.Dossier.GuessesTab", { n: guesses.filter((g) => !g.no).length }), html: L.faceGuessesHtml(guesses, { t, judge: true }) });
      if (isGM && feelings.length) sideTabs.push({ id: "lk-feelings", label: t("LOREKEEPER.Feelings.Tab"), html: L.feelingsTabHtml(feelings, { t }) });
    }
    // Whose note it is (0.78.0): the viewer's character, by name.
    const whose = myName ? `<p class="lk-muted lk-dossier-whose">${esc(t("LOREKEEPER.Dossier.MyNoteWhose", { name: myName }))}</p>` : "";
    sideTabs.push({ id: "lk-mine", label: t("LOREKEEPER.Dossier.MyNote"), html: `${whose}<label class="lk-dossier-notelabel"><input type="text" class="lk-dossier-mynote" value="${esc(myNote ?? "")}" placeholder="${esc(t("LOREKEEPER.Dossier.MyNoteHintOwn"))}" /></label>` });
    if (tabs.length) tabs[0].active = true;
    const web = L.webModel(record, { isGM, viewerId });
    const byKey = new Map(web.nodes.map((n) => [n.key, n]));
    const all = web.threads.filter((th) => th.kind !== "chapter" && (th.a === key || th.b === key)).map((th) => {
      const other = byKey.get(th.a === key ? th.b : th.a);
      // Its kind, which way it runs from this face, whether the players know it and its id (0.63.0): drawn in
      // the kind's colour with its arrow, and a click opens it on the Web.
      return other ? { key: other.key, name: other.name, img: other.img, label: th.label ?? "", revealed: th.kind !== "bond" || !th.dashed, dashed: !!th.dashed, bond: th.bond ?? "",
        kind: th.kind, known: th.kind !== "bond" || !!th.known, way: !th.from ? "both" : th.from === key ? "out" : "in", id: th.kind === "bond" ? (th.id ?? null) : null } : null;
    }).filter(Boolean);
    // One spot a face (0.92.0, the player's-eye pass: Maren's web drew Pip twice, met together and kin): a tie outranks met together.
    const tied = new Set(all.filter((th) => th.kind === "bond").map((th) => th.key));
    const threads = all.filter((th) => th.kind === "bond" || !tied.has(th.key));
    // A player is told, without a word of it, which tiers the party does not hold yet (0.46.0).
    const known = L.heldBands(record, key, { viewerId });
    // Only lore that is there to find (0.126.0): a face a read found no talk of is promised none, until a band of it is held (0.127.0, review).
    const missing = isGM || (entry.noLore === true && !known.length) ? [] : L.BANDS.filter((b) => !known.includes(b));
    const more = missing.length ? t("LOREKEEPER.Dossier.MoreToLearn", { name, bands: missing.map((b) => t(`LOREKEEPER.Tier.${b}`)).join(", ") }) : null;
    // What is still to read in them, once anyone has (0.126.0): the Insight bands their face has and this viewer has not read.
    const left = isGM ? null : L.readsLeft?.(entry, { viewerId });
    const moreRead = left?.length ? t("LOREKEEPER.ReadHalf.More", { name, bands: left.map((b) => t(`LOREKEEPER.ReadBand.${b}`)).join(", ") }) : null;
    // The read half of the Lore (0.126.0): what Insight read in a person beside what is said of them.
    const readable = (entry.kind ?? "People") === "People" && !L.plainFace(record, key);
    const readHalf = readable && typeof L.readHalfHtml === "function" && (isGM ? !!entry.reads : true)
      ? L.readHalfHtml({ entry, name, viewerId, isGM, t, when }) : "";
    // What the party knows of it, clue by clue (0.88.0): "What we know: 4 of 9 (Folk 3 of 3, Hunters 1 of 4, Few 0 of 2)".
    const cc = typeof L.clueCount === "function" ? L.clueCount(entry, { viewerId: isGM ? null : viewerId }) : null;
    const clues = cc && cc.total ? t("LOREKEEPER.Clue.Known", { known: cc.known, total: cc.total, bands: cc.per.filter((x) => x.total).map((x) => t("LOREKEEPER.Clue.Band", { band: t(`LOREKEEPER.Tier.${x.band}`), known: x.known, total: x.total })).join(", ") }) : null;
    // Pips a band (0.94.0): for a player a row each for Folk, Hunters and Few, a pip a clue, filled when
    // known, and what is left beside it; a click opens the band's tab. They say what the count and the "more to learn" line
    // said, so those go for a player; the GM keeps both, and Clue told.
    const tabIds = new Set(tabs.map((x) => x.id));
    // A world that learns band by band, or a face with no clues counted yet, keeps the line.
    const bandRows = isGM || !(cc && cc.total) ? [] : L.BANDS.map((b) => {
      const c = cc.per.find((x) => x.band === b);
      if (!c?.total) return null;
      return { band: b, label: L.bandName ? L.bandName(b, { kind: entry.kind, words: L.bandWordsNow?.() ?? null, t }) : t(`LOREKEEPER.Tier.${b}`), meaning: L.bandMeaning ? L.bandMeaning(b, { words: L.bandWordsNow?.() ?? null, t }) : "", tab: tabIds.has(b) ? b : null, pips: Array.from({ length: Math.min(c.total, 12) }, (_, i) => i < c.known),
        note: c.known >= c.total ? t("LOREKEEPER.Clue.AllKnown") : t("LOREKEEPER.Clue.MoreN", { n: c.total - c.known }) };
    }).filter(Boolean);
    // The factions this face wears and who else wears each (0.52.0): a player sees only
    // the factions shown, and only members on their own web; the GM sees all, and shows or hides each from here.
    // A face the player only learned of, never met, is on no faction of theirs (review, 0.52.0).
    const onWeb = new Set(web.nodes.map((n) => n.key));
    // Six members by name, then how many more (found live in Strahd: the Keepers' eleven ran down the whole column).
    const factions = (typeof L.factionMatesOf === "function" && (isGM || onWeb.has(key)) ? L.factionMatesOf(record, key, { isGM, visibleKeys: onWeb, viewerId }) : [])
      .map((f) => ({ ...f, matesShown: f.mates.slice(0, 6), moreText: f.mates.length > 6 ? t("LOREKEEPER.Dossier.AndMore", { n: f.mates.length - 6 }) : "",
        // A feud under its faction (0.54.0): "at feud with [Whar]"; sworn from the lord's side, "[Snow Cloaks] sworn to them".
        feudLines: (f.feuds ?? []).map((x) => (x.bond === "sworn" && !x.mine ? { ...x, lead: "", tail: `${t("LOREKEEPER.Feud.sworn")} ${t("LOREKEEPER.FactionPage.Them")}` } : { ...x, lead: t(`LOREKEEPER.Feud.${x.bond}`), tail: "" })) }));
    // The plate's seals (0.193.0): the bands this viewer holds, pressed as the page opens when they are new to the reader.
    const holds = L.heldBands ? L.heldBands(record, key, { viewerId: isGM ? null : viewerId }) : L.BANDS.filter((b) => entry.bands?.[b]?.text?.length);
    const seals = L.BANDS.map((b) => ({ band: b, on: holds.includes(b), label: L.bandName ? L.bandName(b, { kind: entry.kind, words: L.bandWordsNow?.() ?? null, t }) : t(`LOREKEEPER.Tier.${b}`) }));
    return { cluesKnown: cc?.known ?? null, seals, sealsHeld: holds.length, key, name, img, masked, quote, more: bandRows.length ? null : more, moreRead, readHalf, saidHead: t(isGM ? "LOREKEEPER.ReadHalf.SaidGM" : "LOREKEEPER.ReadHalf.Said", { name }), clues: bandRows.length ? null : clues, bandRows, factions, chapter: isGM ? (entry.chapter ?? "") : "", ledgerShort: L.ledgerShort?.(entry, t, { gm: isGM }) ?? "", ledger: isGM ? L.ledgerLine(entry, t, L.dateCtx(record, { t, mode: dateMode })) : playerLedger(entry, t, L.dateCtx(record, { t, mode: dateMode })), tabs, threads, gm: isGM, empty,
      feelings, partyNotes, sideTabs,
      note: isGM ? String(entry.gmNote ?? "") : "", canSay: isGM && L.quotesOf(entry).length > 0,
      standing: L.standingModel(entry, { t, dates: L.dateCtx(record, { t, mode: dateMode }) }), myNote: String(myNote ?? ""),
      theories, guesses,
      // Who they would listen to (1.7.0, 8A): from the ties this viewer knows, strongest first.
      sway: !plain && typeof L.swayOver === "function" ? L.swayOver(record, key, { isGM, viewerId }).map((x) => ({ ...x, strengthLabel: t(["", "LOREKEEPER.Sway.Little", "LOREKEEPER.Sway.Fair", "LOREKEEPER.Sway.Strong"][x.strength] ?? ""), pips: "\u25cf".repeat(x.strength) + "\u25cb".repeat(3 - x.strength) })) : [],
      // A plain creature (a wolf, not Fenrir) is no one to stand with or theorise about, and is off the web (0.48.0), by the web's own
      // test so the two agree; the GM keeps every control.
      // Any plain stat block, person or creature (review, 0.50.0: a "Raider" filed as People showed players standing and the Web).
      plainCreature: !isGM && L.plainFace(record, key),
      // What the players know of it, each row correctable, for the GM (0.65.0).
      told: isGM ? L.toldModel(record, key, { t, userName, dates: L.dateCtx(record, { t, mode: dateMode }) }) : null };
  };

  /** Each profile section in the GM's plain words, and what it holds (0.97.0): a literal map, so every key is in the language file. */
  const PROFILE_WORDS = {
    Resonance: ["LOREKEEPER.ProfileCheck.Resonance", "LOREKEEPER.ProfileCheck.ResonanceHint"],
    Emotions: ["LOREKEEPER.ProfileCheck.Emotions", "LOREKEEPER.ProfileCheck.EmotionsHint"],
    Motivations: ["LOREKEEPER.ProfileCheck.Motivations", "LOREKEEPER.ProfileCheck.MotivationsHint"],
    Inspirations: ["LOREKEEPER.ProfileCheck.Inspirations", "LOREKEEPER.ProfileCheck.InspirationsHint"],
    Persona: ["LOREKEEPER.ProfileCheck.Persona", "LOREKEEPER.ProfileCheck.PersonaHint"],
    Morale: ["LOREKEEPER.ProfileCheck.Morale", "LOREKEEPER.ProfileCheck.MoraleHint"],
    Relationships: ["LOREKEEPER.ProfileCheck.Relationships", "LOREKEEPER.ProfileCheck.RelationshipsHint"],
    Tells: ["LOREKEEPER.ProfileCheck.Tells", "LOREKEEPER.ProfileCheck.TellsHint"],
    Heart: ["LOREKEEPER.ProfileCheck.Heart", "LOREKEEPER.ProfileCheck.HeartHint"],
    Win: ["LOREKEEPER.ProfileCheck.Win", "LOREKEEPER.ProfileCheck.WinHint"],
    Loss: ["LOREKEEPER.ProfileCheck.Loss", "LOREKEEPER.ProfileCheck.LossHint"],
    Treatment: ["LOREKEEPER.ProfileCheck.Treatment", "LOREKEEPER.ProfileCheck.TreatmentHint"]
  };
  /**
   * What a profile holds and lacks (0.97.0): every section a row, written or not, the one being written
   * open with its draft. `writing`: the section open; `draft`: its words to start from.
   */
  L.profileCheck = (sections = {}, { t = (k) => k, writing = null, draft = "", ties = 0, all = false } = {}) => {
    const rows = L.PROFILE_PARTS.flatMap((p) => p.sections).map((s) => {
      const done = !!String(sections?.[s] ?? "").trim() && !L.isCreditLine?.(sections[s]);
      const [label, hint] = PROFILE_WORDS[s] ?? [s, ""];
      // Relationships is the GM's note; the Web's ties are what players can learn (0.99.0): the row says how
      // many ties the face has, and offers to read the note for new ones.
      const web = s === "Relationships" ? { count: ties, text: t(ties === 1 ? "LOREKEEPER.ProfileCheck.TiesOne" : "LOREKEEPER.ProfileCheck.Ties", { n: ties }), note: t("LOREKEEPER.ProfileCheck.TiesNote") } : null;
      return { section: s, label: t(label), hint: hint ? t(hint) : "", done, writing: s === writing, draft: s === writing ? String(draft || sections?.[s] || "") : "", web };
    });
    const written = rows.filter((r) => r.done).length;
    // A part-written profile lists what is missing, the rest one press away (0.145.0); a row being written always shows.
    const full = written === rows.length, trim = !full && !all;
    for (const r of rows) r.hidden = trim && r.done && !r.writing;
    return { rows, written, total: rows.length, full, writing: rows.some((r) => r.writing), canTrim: !full && written > 0, all: !!all,
      summary: t(written === rows.length ? "LOREKEEPER.ProfileCheck.Full" : "LOREKEEPER.ProfileCheck.Count", { n: written, total: rows.length }) };
  };
  /** A face's relationships drafted from its ties (0.97.0): each other face with the tie's words, else its kind. */
  L.relationshipsDraft = (record, key, { t = (k) => k } = {}) => {
    const nameOf = (k) => { const e = record?.subjects?.[k]; return e ? (e.mask?.realName || e.name) : ""; };
    return (record?.ties ?? []).filter((x) => x.a === key || x.b === key).map((x) => {
      const other = nameOf(x.a === key ? x.b : x.a);
      const say = String(x.label ?? "").trim() || (x.bond ? t(`LOREKEEPER.Bond.${x.bond}`) : "");
      return other ? (say ? `${other} (${say})` : other) : "";
    }).filter(Boolean).join("; ");
  };

  /**
   * A face's standing toward the party (0.97.0): its word, the GM's why, and its last change ("Warm to
   * wary") with when, for the GM and the players alike.
   */
  L.standingModel = (entry, { t = (k) => k, dates = null } = {}) => {
    const value = L.standingOf(entry), word = L.standingWord(value);
    const last = entry?.standingLog?.at?.(-1) ?? null;
    const when = last?.at && typeof L.dateWords === "function" ? L.dateWords({ at: last.at }, dates) : "";
    const change = last ? t("LOREKEEPER.Standing.Change", { from: t(`LOREKEEPER.Standing.${L.standingWord(last.from)}`), to: t(`LOREKEEPER.StandingLow.${L.standingWord(last.to)}`) }) : "";
    return { value, word, label: t(`LOREKEEPER.Standing.${word}`), why: String(entry?.standingWhy ?? ""), change: change && when ? `${change} \u00b7 ${when}` : change };
  };

  // ---- 0.133.0 (a face in a hurry): the GM's card at the top of the dossier, every line short enough to read mid-scene ----
  const JOINS = /^(?:and|but|while|though|because|who|which|whenever|when|as|so|yet|or|if|until)$/i;
  /** At most `most` words: the whole when it fits, else the longest run of whole clauses that does, else its first words and an ellipsis. */
  L.hurryShort = (text, most = 12) => {
    const s = String(text ?? "").replace(/\s+/g, " ").trim();
    const words = s.split(" ").filter(Boolean);
    if (words.length <= most) return s;
    // A clause cut keeps at least half: "To the Baendur, Cenric Edgare is the heir of ..." is never just "To the Baendur" (0.132.1).
    for (let i = most - 1; i >= Math.max(2, Math.ceil(most / 2) - 1); i -= 1) {
      if (/[,;:]$/.test(words[i]) || JOINS.test(words[i + 1] ?? "")) return words.slice(0, i + 1).join(" ").replace(/[,;:]+$/, "");
    }
    return `${words.slice(0, most).join(" ").replace(/[,;:.]+$/, "")}\u2026`;
  };
  const sentencesOf = (text) => (typeof L.clueSentences === "function" ? L.clueSentences(text) : String(text ?? "").split(/(?<=[.!?])\s+/)).map((s) => String(s).trim()).filter(Boolean);
  // The book's GM text a profile carries (a stat parenthetical, "In truth ...") is no way they speak.
  const bookText = (s) => /^\(/.test(s) || /\bin truth\b/i.test(s);
  /**
   * A face in a hurry, for the GM (0.133.0): how they speak (the Persona's
   * sentence about their voice or manner, else its first), what they want now (Motivations), the one thing they won't say (the
   * Persona's "Only ..." sentence, the secret socialRead and draftLore treat as theirs; else their Heart), how they stand with
   * each hero (the feelings rows) and the party, and one line to Say. Each line about twelve words at most. Null with no face.
   * @returns {{key, name, img, speak, manner: boolean, want, secret, say, standing: {word, label}, heroes: Array<{id, name, short, word, label, value}>, empty: boolean}|null}
   */
  L.hurryModel = (record, key, { sections = {}, t = (k) => k, characters = [] } = {}) => {
    const entry = record?.subjects?.[key];
    if (!entry) return null;
    const persona = sentencesOf(sections?.Persona).filter((s) => !bookText(s));
    const voice = persona.find((s) => /\b(?:speaks?|speech|voice|talks?|says|tone|words|accent|whispers?|growls?|laughs?|mutters?|drawls?)\b/i.test(s) && !/^only\b/i.test(s));
    // No sentence about their voice: how they come across, from their Emotions, before who they are to the world (0.132.1, found
    // on Raiders: 27 of 34 profiles have none, and "To the clans, Fyrkat is ..." was shown as how she speaks).
    const manner = voice ? "" : sentencesOf(sections?.Emotions).find((s) => !bookText(s)) ?? "";
    const speak = L.hurryShort(voice ?? (manner || persona.find((s) => !/^only\b/i.test(s))) ?? "");
    const want = L.hurryShort(sentencesOf(sections?.Motivations).find((s) => !bookText(s)) ?? "");
    const only = persona.find((s) => /^only\b/i.test(s));
    const heart = sentencesOf(sections?.Heart).find((s) => !bookText(s));
    const secret = L.hurryShort(only ?? heart ?? "");
    // The shortest of their lines, so it is sayable at a glance.
    const quotes = L.quotesOf(entry).sort((a, b) => a.length - b.length);
    const say = quotes.length ? L.hurryShort(quotes[0], 16) : "";
    const heroes = (typeof L.feelingRows === "function" ? L.feelingRows(entry, characters, { isGM: true, t }) : []).map((r) => ({ id: r.id, name: r.name, short: r.short, word: r.word, label: r.label, value: r.value }));
    const value = L.standingOf(entry), word = L.standingWord(value);
    return { key, name: entry.mask?.realName || entry.name, img: entry.mask?.realImg || entry.img || null, speak, manner: !voice && !!speak, want, secret, say,
      standing: { word, label: t(`LOREKEEPER.Standing.${word}`) }, heroes, empty: !speak && !want && !secret && !say };
  };

  /** Which of a page's clues are new since this viewer last saw it; nothing the first time, so an old face never flashes. */
  L.cluesRose = (seen, known) => Number.isFinite(seen) && Number.isFinite(known) && known > seen;
  /** Hunches whose ruling changed since the last look: id to verdict, ruled ones only, so the stamp falls once. */
  L.hunchesRuled = (seen, now) => Object.entries(now ?? {}).filter(([id, v]) => seen && id in seen && seen[id] !== v && v).map(([id]) => id);
  /** Every hero feels the same (0.145.0): the one chip to show in place of a row of the same word. */
  L.hurrySame = (heroes = [], text = "") => (heroes.length > 1 && text && new Set(heroes.map((h) => h.label)).size === 1 ? { word: heroes[0].word, text } : null);

  /** The party's notes on a face, newest first, and the box to add one (0.68.0). HTML, every word escaped. */
  L.partyNotesTabHtml = (notes = [], { t = (k) => k } = {}) => `<div class="lk-pnotes">${notes.length ? notes.map((n) => `<div class="lk-pnote"><p>${esc(n.text)}</p><span class="lk-muted"><b>${esc(n.by)}</b>${n.when ? ` · ${esc(n.when)}` : ""}${n.canRemove ? ` <button type="button" class="lk-link-button lk-pnote-away" data-action="removePartyNote" data-id="${esc(n.id)}" title="${esc(t("LOREKEEPER.PartyNotes.Remove"))}" aria-label="${esc(t("LOREKEEPER.PartyNotes.Remove"))}"><i class="fa-solid fa-xmark"></i></button>` : ""}</span></div>`).join("") : `<p class="lk-muted">${esc(t("LOREKEEPER.PartyNotes.None"))}</p>`}`
    + `<div class="lk-pnote-add"><input type="text" class="lk-dossier-partynote" maxlength="500" placeholder="${esc(t("LOREKEEPER.PartyNotes.Hint"))}" /><button type="button" data-action="partyNote"><i class="fa-solid fa-feather"></i> ${esc(t("LOREKEEPER.PartyNotes.Add"))}</button></div></div>`;
  /** The players' theories on a face as cards, and the card to write one. */
  L.theoriesTabHtml = (theories = [], { t = (k) => k } = {}) => `<div class="lk-tcards">${theories.map((x) => `<div class="lk-tcard${x.judged ? (x.verdict ? " true" : " false") : ""}"><span class="lk-tcard-pin"></span><p>${esc(x.text)}</p><small>${esc(x.by)}${x.judged ? ` · ${esc(x.verdictLabel)}` : ` · ${esc(t("LOREKEEPER.Theory.Open"))}`}</small></div>`).join("")}`
    + `<div class="lk-tcard lk-tcard-new"><input type="text" class="lk-dossier-theory" maxlength="500" placeholder="${esc(t("LOREKEEPER.Theory.Hint"))}" /><button type="button" data-action="theory"><i class="fa-solid fa-thumbtack"></i> ${esc(t("LOREKEEPER.Theory.PinIt"))}</button></div></div>`;
  /**
   * The party's strings about a face (19): each with the other face, its words and whose guess; the GM's Make it a tie and Not so
   * (`judge`), or A guess again for one said no to. `heading`: under the theories, with its own title.
   */
  L.faceGuessesHtml = (guesses = [], { t = (k) => k, judge = false, heading = false } = {}) => {
    if (!guesses.length) return "";
    const btn = (action, icon, key, id) => `<button type="button" data-action="${action}" data-id="${esc(id)}"><i class="fa-solid ${icon}"></i> ${esc(t(key))}</button>`;
    const row = (g) => `<div class="lk-guess${g.no ? " no" : ""}"><span><b class="lk-guess-q">?</b> ${esc(t("LOREKEEPER.Dossier.GuessWith", { name: g.name }))}</span>${g.words ? `<i>\u201c${esc(g.words)}\u201d</i>` : ""}`
      + `<small>${esc([g.by, g.no ? t("LOREKEEPER.Board.ThreadGMNo") : ""].filter(Boolean).join(" \u00b7 "))}</small>`
      + (judge ? `<span class="lk-guess-acts">${g.no ? btn("guessAgain", "fa-rotate-left", "LOREKEEPER.Board.ThreadAgain", g.id) : btn("guessTie", "fa-check", "LOREKEEPER.Board.ThreadTie", g.id) + btn("guessNo", "fa-xmark", "LOREKEEPER.Board.ThreadNo", g.id)}</span>` : "") + `</div>`;
    return `${heading ? `<h5 class="lk-guesses-h">${esc(t("LOREKEEPER.Dossier.GuessesHeading"))}</h5>` : ""}<div class="lk-guesses">${guesses.map(row).join("")}</div>`;
  };
  /** The GM's log of how this face came to feel as it does about each character, each note shown or kept from the players. */
  L.feelingsTabHtml = (rows = [], { t = (k) => k } = {}) => rows.map((r) => `<div class="lk-flog"><h5>${esc(r.name)} <span class="lk-standing lk-standing-${r.word}">${esc(r.label)}</span></h5>${r.lines.length ? r.lines.map((l) => `<div class="lk-flog-line${l.hidden ? " hidden-note" : ""}"><span>${esc(t(`LOREKEEPER.Standing.${l.from}`))} → ${esc(t(`LOREKEEPER.Standing.${l.to}`))}${l.note ? `: ${esc(l.note)}` : ""}</span>`
    + `<button type="button" class="lk-link-button" data-action="feelHide" data-char="${esc(r.id)}" data-id="${esc(l.id)}" title="${esc(t(l.hidden ? "LOREKEEPER.Feelings.Show" : "LOREKEEPER.Feelings.Hide"))}" aria-label="${esc(t(l.hidden ? "LOREKEEPER.Feelings.Show" : "LOREKEEPER.Feelings.Hide"))}"><i class="fa-solid ${l.hidden ? "fa-eye-slash" : "fa-eye"}"></i></button>`
    + `<button type="button" class="lk-link-button lk-told-away" data-action="feelRemove" data-char="${esc(r.id)}" data-id="${esc(l.id)}" title="${esc(t("LOREKEEPER.Feelings.TakeBack"))}" aria-label="${esc(t("LOREKEEPER.Feelings.TakeBack"))}"><i class="fa-solid fa-xmark"></i></button></div>`).join("") : `<p class="lk-muted">${esc(t("LOREKEEPER.Feelings.NoLog"))}</p>`}</div>`).join("");

  /**
   * The token the dossier key opens: the hovered one, else the first target,
   * when it is an NPC that is not the viewer's own (0.48.0). A selected token
   * counts only for /dossier: for the key it is the one being moved, and the
   * key gives way to Foundry's.
   */
  L.pickDossierToken = ({ hover = null, targets = [], selected = [], isNpc = () => false, ownedByMe = () => false } = {}) =>
    [hover, ...(targets ?? []), ...(selected ?? [])].find((tk) => !!tk && isNpc(tk) && !ownedByMe(tk)) ?? null;

  /**
   * What a line is for right now (1.20.0): a parting when asked; threatened in a fight, badly hurt, just threatened or wronged by the
   * party, or hostile to it; pressed when a hero just pressed them with a social roll; a greeting the first time they speak tonight;
   * else any time ("").
   */
  L.lineMoment = ({ fight = false, hurt = null, memory = null, feeling = 0, pressed = false, firstTonight = false, parting = false } = {}) => {
    if (parting) return "parting";
    if (fight || ["bloodied", "failing"].includes(hurt) || ["threatened", "wronged", "caught"].includes(memory) || Number(feeling) <= -2) return "threatened";
    if (pressed) return "pressed";
    if (firstTonight) return "greeting";
    return "";
  };
  /**
   * One of the face's lines, or null when it has none. With `use` (1.20.0), a line for that moment first, then an any-time line,
   * then any; with `said`, never one already said tonight while another is left.
   */
  L.sayLine = (entry, random = Math.random, { use = null, said = null } = {}) => {
    const lines = L.quotesOf(entry);
    if (!lines.length) return null;
    const pick = (xs) => xs[Math.min(xs.length - 1, Math.floor(random() * xs.length))];
    const useOf = (q) => L.lineUseOf?.(entry, q) ?? "";
    if (use === null || use === undefined) { const fresh = said ? lines.filter((q) => !said.has(q)) : lines; return pick(fresh.length ? fresh : lines); }
    // The moment's own lines, then any-time ones (a greeting too, after the first words); a threat or a parting never out of its
    // moment (found live: a calm third line said "Back off"). When those run out tonight they say one again, rather than the wrong kind.
    const fits = [lines.filter((q) => useOf(q) === use), lines.filter((q) => useOf(q) === ""), ...(use === "" || use === "pressed" ? [lines.filter((q) => useOf(q) === "greeting")] : [])];
    for (const pool of fits) { const fresh = said ? pool.filter((q) => !said.has(q)) : pool; if (fresh.length) return pick(fresh); }
    const again = fits.find((p) => p.length);
    return pick(again ?? lines);
  };
  /**
   * Lines that remember (1.20.0): for each hero here this face feels strongly about, a line about what lies between them, from what
   * the GM marked they did, else how the face feels. Suggestions for the GM to say, never said by themselves. `heroes` are {id, name}.
   */
  L.rememberLines = (entry, heroes = [], { memory = null, t = (k) => k, seed = "" } = {}) => {
    if (!entry) return [];
    const seedOf = (s) => { let n = 0; for (const ch of String(s)) n = (n * 31 + ch.codePointAt(0)) % 100003; return n; };
    const out = [];
    for (const h of heroes ?? []) {
      if (!entry.feelings?.[h.id]) continue;
      const level = L.feelingOf(entry, h.id);
      if (!level) continue;
      const kind = memory && ["paid", "helped", "spared"].includes(memory) && level > 0 ? memory : memory && ["threatened", "wronged", "caught"].includes(memory) && level < 0 ? memory : level > 0 ? "warm" : "cold";
      const all = String(t(`LOREKEEPER.Lines.Remember.${kind}`, { hero: String(h.name ?? "").split(/\s+/)[0] })).split("|").map((x) => x.trim()).filter((x) => x && !x.startsWith("LOREKEEPER."));
      if (all.length) out.push({ text: all[seedOf(`${seed}|${h.id}|${kind}`) % all.length], hero: h.id, kind });
    }
    return out.slice(0, 3);
  };

  const STYLE = Object.freeze({ sky: "#15110f", ink: "#f1e6cf", dim: "rgba(241, 230, 207, 0.55)", gold: "#d4b25f", blue: "#8fb3c9", disc: "#3a302a" });

  /**
   * The little web: the face in the middle, each thread's face on a ring
   * around it with its name, gold for a bond, dashed while unrevealed.
   * Returns the spots drawn, for a click to land on.
   */
  L.drawMiniWeb = (ctx, model, { W, H, hover = null, palette = null } = {}) => {
    const width = W ?? ctx.canvas?.width ?? 300, height = H ?? ctx.canvas?.height ?? 150;
    // The Web's own colours (0.63.0): a tie in its kind's, met together in tan, as the Web draws them.
    const P = palette ?? L.webPalette?.() ?? null;
    const sky = P?.sky ?? STYLE.sky, met = P?.met?.color ?? "rgba(214, 190, 140, 0.75)", plain = P?.bond?.color ?? STYLE.gold;
    const colourOf = (s) => (s.kind === "bond" ? (P?.bonds?.[s.bond] ?? plain) : met);
    // Its names and discs in the palette too (0.103.0, found live: a light look's sky with the dark look's pale names on it).
    const ink = P?.ink ?? STYLE.ink, dim = P?.dim ?? STYLE.dim, disc = P?.disc ?? STYLE.disc, gold = P?.ring ?? STYLE.gold;
    ctx.setTransform?.(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = sky; ctx.fillRect?.(0, 0, width, height);
    const cx = width / 2, cy = height / 2;
    const threads = (model?.threads ?? []).slice(0, 12);
    const r = Math.max(30, Math.min(width / 2 - 70, height / 2 - 22));
    const spots = threads.map((th, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, threads.length);
      return { key: th.key, name: th.name, x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, cx, cy, dashed: th.dashed, kind: th.kind ?? "bond", bond: th.bond ?? "", label: th.label ?? "", way: th.way ?? "both", id: th.id ?? null };
    });
    // An arrowhead at a face's edge, pointing at it.
    const arrow = (fx, fy, tx, ty, inset, colour) => {
      const d = Math.hypot(tx - fx, ty - fy) || 1, ux = (tx - fx) / d, uy = (ty - fy) / d;
      const px = tx - ux * inset, py = ty - uy * inset, size = 7;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - ux * size - uy * size * 0.55, py - uy * size + ux * size * 0.55); ctx.lineTo(px - ux * size + uy * size * 0.55, py - uy * size - ux * size * 0.55); ctx.closePath();
      ctx.fillStyle = colour; ctx.fill();
    };
    for (const s of spots) {
      const lit = !!hover && s.id === hover, colour = colourOf(s);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(s.x, s.y);
      ctx.setLineDash?.(s.dashed ? [4, 3] : []);
      ctx.strokeStyle = colour; ctx.lineWidth = lit ? 3 : s.kind === "bond" ? 1.8 : 1.2; ctx.stroke();
      ctx.setLineDash?.([]);
      if (s.kind === "bond" && s.way === "out") arrow(cx, cy, s.x, s.y, 8, colour);
      if (s.kind === "bond" && s.way === "in") arrow(s.x, s.y, cx, cy, 11, colour);
    }
    ctx.setLineDash?.([]);
    for (const s of spots) {
      ctx.beginPath(); ctx.arc(s.x, s.y, 6, 0, Math.PI * 2); ctx.fillStyle = disc; ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = s.dashed ? dim : ink; ctx.stroke();
      ctx.fillStyle = ink; ctx.textAlign = "center"; ctx.font = "11px sans-serif";
      ctx.fillText(s.name, s.x, s.y + (s.y < cy ? -11 : 19));
    }
    ctx.beginPath(); ctx.arc(cx, cy, 9, 0, Math.PI * 2); ctx.fillStyle = gold; ctx.fill();
    ctx.fillStyle = ink; ctx.textAlign = "center"; ctx.font = "bold 12px sans-serif";
    ctx.fillText(model?.name ?? "", cx, cy + 24);
    return spots;
  };

  /**
   * What a tie pointed at on the dossier's web says, in the line beneath it (0.63.0; found live: drawn on the small web, a long
   * sentence covered the other threads and the face's own name): its words, else its kind, else nothing.
   */
  L.miniWebSaid = (spot, { t = (k) => k } = {}) => (!spot || spot.kind !== "bond" ? "" : spot.label ? spot.label : spot.bond ? t(`LOREKEEPER.Bond.${spot.bond}`) : "");

  /**
   * The tie whose thread passes under a point of the dossier's web (0.63.0), or null: a tie only (met together opens nothing), the
   * nearest within `pad` pixels, never on a face's disc (a click there opens that face).
   */
  L.miniWebThreadAt = (spots, x, y, { pad = 6 } = {}) => {
    let best = null, bestD = Infinity;
    for (const s of spots ?? []) {
      if (s.kind !== "bond" || !s.id) continue;
      if (Math.hypot(x - s.x, y - s.y) <= 14 || Math.hypot(x - s.cx, y - s.cy) <= 12) continue;
      const dx = s.x - s.cx, dy = s.y - s.cy, len2 = dx * dx + dy * dy || 1;
      const k = Math.max(0, Math.min(1, ((x - s.cx) * dx + (y - s.cy) * dy) / len2));
      const d = Math.hypot(x - (s.cx + k * dx), y - (s.cy + k * dy));
      if (d <= pad && d < bestD) { best = s; bestD = d; }
    }
    return best;
  };

  /** Where a dossier of the given width sits beside a sheet: to its right, else its left, else clamped to the screen. */
  L.dockBeside = (sheet, { width, viewport, gap = 8 } = {}) => {
    const left = Number(sheet?.left ?? 0), top = Number(sheet?.top ?? 0), sheetWidth = Number(sheet?.width ?? 0);
    const vw = Number(viewport?.width ?? Infinity);
    let x = left + sheetWidth + gap;
    if (x + width > vw) x = left - gap - width;
    if (x < 0) x = Math.max(0, vw - width - 10);
    return { left: Math.round(x), top: Math.round(top) };
  };

  /** Beside a sheet: the wide card where it fits on either side, else the narrow card, and only then over the sheet. */
  L.dockFit = (sheet, { viewport, gap = 8, wide = 600, narrow = 380 } = {}) => {
    const left = Number(sheet?.left ?? 0), top = Number(sheet?.top ?? 0), sheetWidth = Number(sheet?.width ?? 0);
    const vw = Number(viewport?.width ?? Infinity);
    for (const width of [wide, narrow]) {
      const right = left + sheetWidth + gap;
      if (right + width <= vw) return { left: Math.round(right), top: Math.round(top), width, compact: width < wide };
      const before = left - gap - width;
      if (before >= 0) return { left: Math.round(before), top: Math.round(top), width, compact: width < wide };
    }
    return { left: Math.round(Math.max(0, vw - narrow - 10)), top: Math.round(top), width: narrow, compact: true };
  };

  /** The face an actor sheet is about, when a dossier should dock to it: an NPC with an entry this viewer may see, and the client wants it. */
  L.dossierKeyForSheet = (app, { isGM = false, record, on = true } = {}) => {
    if (!on) return null;
    const actor = app?.document ?? app?.actor ?? null;
    if (!actor?.id || !L.isNpcActor(actor)) return null;
    const key = L.faceKeyOf(actor);
    const entry = record?.subjects?.[key];
    if (!entry) return null;
    if (!isGM && !L.isPlayerVisible(entry)) return null;
    return key;
  };
  /**
   * A player's double click on a token (0.71.0, the GM: "it would not show a sheet because they are not an owner but a
   * dossier"): the face's key when the option is on, the viewer is a player who does not own the actor, the token hides
   * nothing (not secret, not a persona of no face of its own) and the dossier has something for them; otherwise null, and
   * Foundry does what it always did.
   */
  L.dossierKeyForDoubleClick = ({ on = false, isGM = false, isOwner = false, secret = false, persona = null, key = null, record, viewerId = null } = {}) => {
    if (!on || isGM || isOwner || secret || !key) return null;
    if (persona && !persona.face) return null;
    const entry = record?.subjects?.[key];
    if (!entry || !(L.mayView ? L.mayView(entry, viewerId) : L.isPlayerVisible(entry))) return null;
    return key;
  };
  /**
   * What the players know of a face, for the GM's dossier (0.65.0): each tier with who holds
   * it and who learned it, each meeting, each What befell line the GM wrote (by its place; a meeting's and a verdict's go with them),
   * each theory with its verdict.
   */
  L.toldModel = (record, key, { t = (k) => k, userName = (id) => id ?? "", dates = null } = {}) => {
    const e = record?.subjects?.[key];
    if (!e) return null;
    const when = (stamp) => (stamp && typeof L.dateWords === "function" ? L.dateWords(stamp, dates) : "");
    const tiers = L.BANDS.filter((b) => e.bands?.[b]).map((b) => {
      const x = e.bands[b];
      return { band: b, label: t(`LOREKEEPER.Tier.${b}`), lines: [...(x.text ?? [])], textJoined: (x.text ?? []).join("\n\n"),
        who: x.privateTo?.length ? t("LOREKEEPER.Told.HeldBy", { names: x.privateTo.map(userName).join(", ") }) : t("LOREKEEPER.Told.HeldParty"),
        learned: x.actor ? t("LOREKEEPER.Told.LearnedBy", { actor: x.actor, when: when(x) }) : when(x) };
    });
    const meetings = (e.met?.meetings ?? []).map((m, index) => ({ index, where: (typeof L.placeName === "function" ? L.placeName(m.scene ?? "") : "") || m.scene || "", when: when(m), party: typeof L.partyWords === "function" ? L.partyWords(m.party ?? []) : "" }));
    const befell = (e.befell ?? []).map((b, index) => ({ index, text: b.text, when: when(b), skip: (typeof L.isMeetingLine === "function" ? L.isMeetingLine(b) : !!b.meeting) || !!b.theory })).filter((b) => !b.skip).map(({ skip, ...b }) => b);
    const theories = (e.theories ?? []).map((x) => ({ id: x.id, text: x.text, by: userName(x.by), verdict: x.verdict === true ? "true" : x.verdict === false ? "false" : "none" }));
    // What Insight read in them, each band to take back (0.127.0, review: a kept read had no row here), the last mood when no band
    // is left; and when the players are told no tales are told of them.
    const r = e.reads ?? {};
    const readRow = (slot, x, label) => {
      const ids = x.privateTo ? L.privateIds(x.privateTo, x.by) : null;
      return { slot, label, lines: [...(x.text ?? x.lines ?? [])], who: ids?.length ? t("LOREKEEPER.Told.HeldBy", { names: ids.map(userName).join(", ") }) : t("LOREKEEPER.Told.HeldParty"),
        learned: x.byName ? t("LOREKEEPER.Told.ReadBy", { actor: x.byName, when: when(x) }) : when(x) };
    };
    const reads = L.BANDS.filter((b) => r[b]?.text?.length).map((b) => readRow(b, r[b], t(`LOREKEEPER.ReadBand.${b}`)));
    if (!reads.length && r.last?.lines?.length) reads.push(readRow("last", r.last, t("LOREKEEPER.Told.Mood")));
    const noTales = e.noLore === true ? t("LOREKEEPER.Told.NoTales", { name: e.mask?.realName || e.name }) : null;
    return { tiers, meetings, befell, theories, reads, noTales, empty: !tiers.length && !meetings.length && !befell.length && !theories.length && !reads.length && !noTales };
  };

  /** Which parts under the face start open (0.128.0): their words and the table's buttons; the rest folded. */
  L.DOSSIER_FOLDS = { hurry: true, words: true, standing: false, feelings: false, hunches: false, table: true, board: false };
  /** This user's folds, the defaults under what they last left open or shut. */
  L.dossierFolds = (saved) => ({ ...L.DOSSIER_FOLDS, ...Object.fromEntries(Object.entries(saved && typeof saved === "object" ? saved : {}).filter(([k, v]) => k in L.DOSSIER_FOLDS && typeof v === "boolean")) });
  /**
   * What each folded part says in one line while shut (0.128.0): how they stand (and the DCs, for the GM), the heroes' feelings,
   * the table's buttons, the board's place. A part with nothing to show says nothing, and the table's fold is not drawn.
   */
  L.dossierGlance = (model, { fame = null, board = null, isGM = false, t = (k) => k } = {}) => {
    const standing = model?.standing?.label ? [model.standing.label, fame ? (fame.ruling ? t("LOREKEEPER.Fame.Ruling") : fame.dcs) : ""].filter(Boolean).join(" \u00b7 ") : "";
    const rows = model?.feelings ?? [];
    const words = [...new Set(rows.map((r) => r.label))];
    const feelings = !rows.length ? "" : rows.length === 1 ? t("LOREKEEPER.Part.FeelingsOne", { name: rows[0].short || rows[0].name, word: rows[0].label })
      : words.length === 1 ? t("LOREKEEPER.Part.FeelingsAll", { n: rows.length, word: words[0] }) : t("LOREKEEPER.Part.FeelingsMixed", { n: rows.length, words: words.join(", ") });
    const table = model?.persona ? t("LOREKEEPER.Part.TablePersona") : isGM ? t("LOREKEEPER.Part.TableGM") : "";
    const place = board ? (board.place || t("LOREKEEPER.Part.BoardNone")) : "";
    return { standing, feelings, table, board: place };
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/dossier-model.js");
