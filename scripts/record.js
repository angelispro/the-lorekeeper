globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The record of what the party knows: per subject, which bands it holds (the
// text as it was sent, who earned it, when), and what befell. The record is
// the truth; The Lore journal is rendered from it (render.js, journal.js).
// Every change returns a new record; the one given is never mutated.
(() => {
  const L = globalThis.Lorekeeper;

  const VERSION = 3;
  L.RECORD_VERSION = VERSION;
  /** The portrait a masked face shows until it is revealed. */
  L.SILHOUETTE = "modules/the-lorekeeper/assets/silhouette.svg";
  const clone = (o) => structuredClone(o);
  const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

  L.emptyRecord = () => ({ version: VERSION, subjects: {} });
  /** A face's meetings before it has any. */
  L.emptyMet = () => ({ first: null, last: null, count: 0, meetings: [] });

  /** The face fields version 2 added to every entry, where missing. */
  const withFaceFields = (entry) => ({ met: L.emptyMet(), mask: null, extra: false, gmNote: "", ...entry });

  /**
   * The setting's value as a record; anything not shaped like one is an
   * empty record. Version 1 (the Lorekeeper before Faces) gains the face
   * fields on every entry and nothing else changes.
   */
  L.migrateRecord = (raw) => {
    if (!isObject(raw) || !isObject(raw.subjects)) return L.emptyRecord();
    if (raw.version === VERSION) return clone(raw);
    if (raw.version !== 1 && raw.version !== 2) return L.emptyRecord();
    // 1 to 2 adds the face fields; 2 to 3 adds nothing (chapterSet and quote are optional).
    const subjects = Object.fromEntries(Object.entries(clone(raw.subjects)).map(([k, e]) => [k, raw.version === 1 ? withFaceFields(e) : e]));
    return { ...clone(raw), version: VERSION, subjects };
  };

  // ---- 1.67.0, the GM vault: what players' browsers receive ----
  // In Foundry every world setting reaches every player's browser. The GM's screen keeps the whole record in the kit vault
  // (scripts/kit-vault.js); the world setting holds this player-safe copy, marked `safe`.
  /** A face the players know of: met, sized up, seen, or with lore or a read told. A face nobody knows stays the GM's. */
  L.knownToPlayers = (e) => !!e && ((Number(e.met?.count) || 0) > 0 || Object.values(e.bands ?? {}).some(Boolean)
    || Object.keys(e.reads ?? {}).length > 0 || !!e.sizedUp || !!e.seen || (e.mask?.masked && e.mask?.revealed) || false);
  const tieId = (x) => `${[String(x?.a), String(x?.b)].sort().join("|")}|${x?.kind ?? ""}`;
  /**
   * The record as players may hold it: no faces nobody knows, no GM notes, no real names or faces behind an unrevealed mask,
   * no planted secrets, no GM-only tellings, and no words on a tie, feud or faction the GM has not shown. Pure.
   */
  L.safeRecord = (full) => {
    const r = clone(isObject(full) ? full : L.emptyRecord());
    const subjects = {};
    for (const [k, e] of Object.entries(r.subjects ?? {})) {
      if (!L.knownToPlayers(e)) continue;
      if (e.gmNote) e.gmNote = "";
      delete e.subjectTells;
      if (e.mask && !e.mask.revealed) { delete e.mask.realName; delete e.mask.realImg; }
      subjects[k] = e;
    }
    r.subjects = subjects;
    if (Array.isArray(r.ties)) r.ties = r.ties.map((x) => (x?.revealed ? x : { ...x, label: "" }));
    if (Array.isArray(r.feuds)) r.feuds = r.feuds.map((x) => (x?.shown === false ? { ...x, label: "" } : x));
    if (Array.isArray(r.factions)) r.factions = r.factions.filter((x) => x?.shown !== false);
    if (isObject(r.homes)) r.homes = Object.fromEntries(Object.entries(r.homes).filter(([id]) => subjects[`Actor.${id}`]));
    delete r.secrets;
    if (Array.isArray(r.told)) r.told = r.told.filter((x) => !x?.gm);
    delete r.tiesDismissed; delete r.factionsDismissed;
    r.safe = true;
    return r;
  };
  /**
   * A record edited from the safe copy (a save made before the vault was read, or while it could not be), put back together
   * with the whole record: what the safe copy leaves out comes back from `full`; everything players can see is as edited. Pure.
   */
  L.mergeSafe = (full, edited) => {
    const f = isObject(full) ? full : L.emptyRecord();
    const out = clone(isObject(edited) ? edited : L.emptyRecord());
    delete out.safe;
    out.subjects = isObject(out.subjects) ? out.subjects : {};
    const edited0 = new Set(Object.keys(out.subjects));
    for (const [k, e] of Object.entries(f.subjects ?? {})) {
      const now = out.subjects[k];
      if (!now) { if (!L.knownToPlayers(e)) out.subjects[k] = clone(e); continue; }
      if (!now.gmNote && e.gmNote) now.gmNote = e.gmNote;
      if (isObject(now.mask) && isObject(e.mask)) for (const x of ["realName", "realImg"]) if (now.mask[x] === undefined && e.mask[x] !== undefined) now.mask[x] = e.mask[x];
    }
    if (Array.isArray(f.ties)) {
      const was = new Map(f.ties.map((x) => [tieId(x), x]));
      out.ties = (out.ties ?? []).map((x) => (!x?.label && was.get(tieId(x))?.label ? { ...x, label: was.get(tieId(x)).label } : x));
    }
    if (Array.isArray(f.feuds)) {
      const was = new Map(f.feuds.map((x) => [x?.id, x]));
      out.feuds = (out.feuds ?? []).map((x) => (!x?.label && was.get(x?.id)?.label ? { ...x, label: was.get(x.id).label } : x));
    }
    if (Array.isArray(f.factions)) {
      const have = new Set((out.factions ?? []).map((x) => x?.id));
      out.factions = [...(out.factions ?? []), ...f.factions.filter((x) => x?.shown === false && !have.has(x?.id)).map(clone)];
    }
    if (isObject(f.homes)) {
      out.homes = isObject(out.homes) ? out.homes : {};
      for (const [id, v] of Object.entries(f.homes)) if (!(id in out.homes) && !edited0.has(`Actor.${id}`)) out.homes[id] = clone(v);
    }
    if (Array.isArray(f.secrets) && !Array.isArray(out.secrets)) out.secrets = clone(f.secrets);
    if (Array.isArray(f.told)) {
      const have = new Set((out.told ?? []).map((x) => x?.id));
      const gm = f.told.filter((x) => x?.gm && !have.has(x?.id));
      if (gm.length) out.told = [...(out.told ?? []), ...clone(gm)].sort((a, b) => String(a?.at ?? "").localeCompare(String(b?.at ?? "")));
    }
    for (const k of ["tiesDismissed", "factionsDismissed"]) if (f[k] !== undefined && out[k] === undefined) out[k] = clone(f[k]);
    return out;
  };

  /** The GM chose this face's chapter by hand; the readers never move it again. */
  L.setChapter = (record, key, chapter) => {
    const next = clone(record);
    const entry = next.subjects?.[key];
    if (!entry) return next;
    entry.chapter = String(chapter ?? "");
    entry.chapterSet = true;
    return next;
  };

  /** One line in the face's own voice, for the players once they have met it. */
  L.setQuote = (record, key, quote) => {
    const next = clone(record);
    const entry = next.subjects?.[key];
    if (!entry) return next;
    entry.quote = String(quote ?? "").trim();
    return next;
  };

  /** A face's standing toward the party: hostile (-2), wary, neutral, warm, devoted (2). */
  const STANDING = ["hostile", "wary", "neutral", "warm", "devoted"];
  L.standingOf = (entry) => { const n = Number(entry?.standing); return Number.isFinite(n) ? Math.max(-2, Math.min(2, Math.round(n))) : 0; };
  L.standingWord = (n) => STANDING[L.standingOf({ standing: n }) + 2];
  L.setStanding = (record, key, n, { at = new Date().toISOString() } = {}) => {
    const next = clone(record);
    const entry = next.subjects?.[key];
    if (!entry) return next;
    const value = L.standingOf({ standing: n });
    const from = L.standingOf(entry);
    // Each change kept (0.97.0), so the dossier can say how it moved; the why is written after, onto it.
    if (value !== from) { entry.standingAt = at; entry.standingLog = [...(entry.standingLog ?? []), { from, to: value, at }].slice(-12); delete entry.standingWhy; }
    entry.standing = value;
    return next;
  };
  /** Why a face stands as it does toward the party, in the GM's words (0.97.0): kept on the face and on its latest change. */
  L.setStandingWhy = (record, key, note) => {
    const entry = record?.subjects?.[key];
    if (!entry) return record;
    const words = String(note ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (words === String(entry.standingWhy ?? "")) return record;
    const next = clone(record);
    const e = next.subjects[key];
    if (words) e.standingWhy = words; else delete e.standingWhy;
    const last = e.standingLog?.at(-1);
    if (last) { if (words) last.note = words; else delete last.note; }
    return next;
  };

  /** A face's kind set by the GM (0.67.0): People or Beasts, kept against the login's re-filing. */
  L.setKind = (record, key, kind) => {
    if (!["People", "Beasts"].includes(kind) || !record?.subjects?.[key]) return record;
    const next = clone(record);
    next.subjects[key].kind = kind;
    next.subjects[key].kindSet = true;
    return next;
  };
  /** A face's other names (0.67.0): trimmed, each once, never one of its own names. */
  L.setAliases = (record, key, list) => {
    const e = record?.subjects?.[key];
    if (!e) return record;
    const own = new Set([e.name, e.mask?.realName].filter(Boolean).map((n) => L.normName(n)));
    const seen = new Set(), out = [];
    for (const raw of list ?? []) { const n = String(raw ?? "").trim(), k = L.normName(n); if (n && !own.has(k) && !seen.has(k)) { seen.add(k); out.push(n); } }
    const next = clone(record);
    next.subjects[key].aliases = out;
    return next;
  };

  /** Every line in the face's voice: the quote first, then the rest. */
  L.quotesOf = (entry) => [entry?.quote, ...(Array.isArray(entry?.quotes) ? entry.quotes : [])].map((q) => String(q ?? "").trim()).filter(Boolean);
  /** The first becomes the quote, the rest the quotes; blanks and repeats dropped. */
  L.setQuotes = (record, key, list) => {
    const next = clone(record);
    const entry = next.subjects?.[key];
    if (!entry) return next;
    const clean = [...new Set((list ?? []).map((q) => String(q ?? "").trim()).filter(Boolean))];
    entry.quote = clean[0] ?? "";
    entry.quotes = clean.slice(1);
    return next;
  };

  const KINDS = ["People", "Beasts", "Places", "Lore"];
  const newEntry = (subject) => ({
    name: subject?.name ?? "", img: subject?.img ?? null, kind: KINDS.includes(subject?.kind) ? subject.kind : "Lore",
    sourceUuid: null, bands: { common: null, learned: null, secret: null }, befell: [],
    met: L.emptyMet(), mask: null, extra: false, gmNote: ""
  });
  const entryFor = (record, subject) => record.subjects[subject.key] ?? (record.subjects[subject.key] = newEntry(subject));

  /** The tiers held: all of them for the GM; for one player, the party's and their own private ones. */
  L.heldBands = (record, key, { viewerId = null } = {}) => {
    const bands = record?.subjects?.[key]?.bands ?? {};
    return L.BANDS.filter((b) => bands[b] && (!viewerId || !bands[b].privateTo || bands[b].privateTo.includes(viewerId)));
  };

  /**
   * The bands given, filled where the party does not hold them yet. A held
   * band keeps its text exactly: it may carry the GM's inline edit, and what
   * the players were told must never change under them. Only `replace` changes held words: the tiers whose words the GM changed
   * in Tell's box before sending (0.65.0 review: a spoiler cut there stayed on the Lore page).
   */
  L.reveal = (record, { subject, texts = {}, by = {}, at, gameDate = null, sourceUuid = null, privateTo = null, replace = [], partial = null, totals = null, how = "lore" } = {}) => {
    const next = clone(record);
    const entry = entryFor(next, subject);
    if (sourceUuid && !entry.sourceUuid) entry.sourceUuid = sourceUuid;
    // Clues (0.88.0): how many each band has, for the players' count; set by every clue read.
    if (totals) entry.clueTotals = { ...totals };
    // Lore found for them after all: no longer a face no tales are told of (0.127.0, review).
    if (L.BANDS.some((b) => Array.isArray(texts[b]) && texts[b].length)) delete entry.noLore;
    // What this reveal newly told, band by band (0.191.0): the table's log keeps it.
    const added = {};
    for (const band of L.BANDS) {
      const text = texts[band];
      if (!Array.isArray(text)) continue;
      const held = entry.bands[band];
      // Knowledge that stays with whoever rolled (0.46.0): a private tier lists its learners; told to the party, it is everyone's.
      if (held) {
        if (held.privateTo) {
          if (privateTo) held.privateTo = [...new Set([...held.privateTo, privateTo])];
          else delete held.privateTo;
        }
        // A fact said aloud (0.191.0) joins a band the party already holds whole, once.
        if (how === "canon" && !held.partial) { const had = new Set((held.text ?? []).map((x) => L.normName(x))); added[band] = text.filter((x) => !had.has(L.normName(x))); held.text = [...(held.text ?? []), ...added[band]]; if (added[band].length && at) held.lastAt = at; continue; }
        if (replace.includes(band) && text.length) { const had = new Set((held.text ?? []).map((x) => L.normName(x))); added[band] = text.filter((x) => !had.has(L.normName(x))); held.text = [...text]; }
        else if (held.partial) {
          // A band known in part takes the clues it lacks, once each (0.88.0); whole when the read says so, or when sent whole.
          const split = (l) => (typeof L.clueSentences === "function" ? L.clueSentences(l) : [l]);
          const known = new Set((held.text ?? []).flatMap(split).map((s) => L.normName(s)));
          const before = (held.text ?? []).length;
          held.text = [...(held.text ?? []), ...text.flatMap(split).filter((s) => !known.has(L.normName(s)) && known.add(L.normName(s)))];
          if (partial?.[band]) held.partial = true; else delete held.partial;
          // When it last grew (0.96.0): a player's People marks the face new since the last session.
          if (held.text.length > before && at) held.lastAt = at;
          added[band] = held.text.slice(before);
        }
        continue;
      }
      added[band] = [...text];
      entry.bands[band] = { text: [...text], by: by.userId ?? null, actor: by.actorName ?? "", at, gameDate, ...(privateTo ? { privateTo: [privateTo] } : {}), ...(partial?.[band] ? { partial: true } : {}) };
    }
    // 0.191.0 (the table's lore kept): a reveal that told something is in the session's log, as it was told.
    if (at) {
      const kind = how === "told" ? "told" : how === "ask" ? "ask" : how === "canon" ? "canon" : how === "read" ? "read" : "lore";
      const items = L.BANDS.filter((b) => added[b]?.length).map((b) => ({ at, gameDate, key: subject.key, name: entry.name || subject.name || "", kind, band: b, lines: added[b], by: by.userId ?? null, byName: by.actorName ?? "", privateTo }));
      if (items.length && typeof L.addTold === "function") { const withTold = L.addTold(next, items); next.told = withTold.told; }
    }
    // 0.132.0 (secrets for tonight): a planted secret this reveal tells ticks itself in the same save; `how` says how it reached them.
    if (typeof L.secretsFoundIn !== "function") return next;
    const held = Object.fromEntries(L.BANDS.map((b) => [b, entry.bands[b]?.text ?? []]));
    return L.secretsFoundIn(next, { key: subject.key, texts, by: by.userId ?? null, byName: by.actorName ?? "", at: at ?? new Date().toISOString(), how, held });
  };

  /**
   * Who a whisper makes knowledge private to, with "Knowledge stays with whoever rolled" on (0.47.1): exactly one player,
   * the one it goes to. Never the GM; several players, or the whole table, learn it as the party.
   */
  L.privateRecipient = ({ mode, on, userIds = [], gmIds = [] }) => (on && mode === "roller" && userIds.length === 1 && !gmIds.includes(userIds[0]) ? userIds[0] : null);

  /** The record as the party knows it: every private tier left out (for The Lore, which every player reads). */
  L.publicRecord = (record) => {
    const next = clone(record);
    for (const e of Object.values(next.subjects ?? {})) for (const b of L.BANDS) if (e?.bands?.[b]?.privateTo) e.bands[b] = null;
    return next;
  };

  /** The tiers of a face one player holds privately. */
  L.privateBandsOf = (record, key, userId) => L.BANDS.filter((b) => record?.subjects?.[key]?.bands?.[b]?.privateTo?.includes(userId));

  /** What a player read privately in a face with Insight (0.127.0, review): its bands and the last mood they hold privately. */
  L.privateReadsOf = (record, key, userId) => [...L.BANDS, "last"].filter((b) => { const x = record?.subjects?.[key]?.reads?.[b]; return !!x?.privateTo && L.privateHas(x.privateTo, userId, x.by); });

  /** A learner shares with the party: the tiers they hold privately become everyone's. */
  L.shareRecord = (record, key, userId) => {
    const bands = L.privateBandsOf(record, key, userId);
    // What they learned of the face's factions privately is shared with it (review, 0.54.0).
    const factions = !!L.hasPrivateFactions?.(record, key, userId);
    // What they read in them privately too (0.127.0, review: Share left the kept read theirs alone).
    const reads = L.privateReadsOf(record, key, userId);
    // And what they saw of it for themselves (0.175.0).
    const seen = !!record?.subjects?.[key]?.seen?.mine?.[userId]?.length && typeof L.shareSeen === "function";
    if (!bands.length && !factions && !reads.length && !seen) return record;
    const next = seen ? L.shareSeen(clone(record), key, userId) : clone(record);
    for (const b of bands) delete next.subjects[key].bands[b].privateTo;
    for (const b of reads) delete next.subjects[key].reads[b].privateTo;
    if (factions) L.shareFactionsInto(next, key, userId, L.stampDate?.() ?? undefined);
    return next;
  };

  L.addBefellEntry = (record, subject, line) => {
    const next = clone(record);
    // A line a meeting wrote carries its mark (0.50.0), so it is never taken for the GM's own once its meeting rolls off;
    // a theory's verdict carries its theory (0.65.0), so a changed verdict replaces its own line.
    const e = entryFor(next, subject);
    e.befell.push({ text: String(line?.text ?? ""), at: line?.at ?? null, gameDate: line?.gameDate ?? null, by: line?.by ?? null, ...(line?.meeting ? { meeting: true } : {}), ...(line?.theory ? { theory: line.theory } : {}) });
    e.befell = L.foldBefell(e.befell);
    return next;
  };
  /**
   * What befell a face, kept to a size (0.175.0, audit: it grew without end, and the whole record goes to every screen on each save):
   * past BEFELL_CAP lines, the oldest are folded into one dated line that counts them, down to BEFELL_KEEP. A line from the GM's notes or
   * a theory's verdict is never folded (notes are matched by their lines, verdicts replaced by theirs); Prune What befell still folds
   * further by hand.
   */
  L.BEFELL_CAP = 80;
  L.BEFELL_KEEP = 60;
  L.foldBefell = (lines = [], { cap = L.BEFELL_CAP, keep = L.BEFELL_KEEP, t = (k, d) => (globalThis.game?.i18n?.format?.(k, d) ?? k) } = {}) => {
    if ((lines?.length ?? 0) <= cap) return lines;
    const time = (b) => { const n = Date.parse(String(b?.at ?? "")); return Number.isFinite(n) ? n : 0; };
    const sorted = [...lines].sort((a, b) => time(a) - time(b));
    const foldable = sorted.filter((b) => !b.session && !b.theory);
    const old = foldable.slice(0, Math.max(0, lines.length - keep + 1));
    if (old.length < 2) return lines;
    const gone = new Set(old);
    const count = old.reduce((n, b) => n + (b.pruned ? Number(b.count) || 1 : 1), 0);
    const date = (b) => b?.gameDate || (b?.at ? new Date(b.at).toLocaleDateString() : "");
    const first = old.find((b) => !b.pruned) ?? old[0], last = old.at(-1);
    const summary = { text: t("LOREKEEPER.Befell.Folded", { count, from: old[0].pruned && old[0].from ? old[0].from : date(first), to: date(last) }), at: last.at ?? null, gameDate: last.gameDate ?? null, by: null, pruned: true, count, from: old[0].pruned && old[0].from ? old[0].from : date(first) };
    return [summary, ...sorted.filter((b) => !gone.has(b))];
  };

  // ---- Secrets for tonight (0.132.0): what the GM plans to plant, each ticking itself when the players learn it. ----
  /** How a secret reached the players: an Insight read, lore (a roll), Ask around, a handout, told by the GM, or ticked by hand. */
  L.SECRET_HOW = Object.freeze(["read", "lore", "ask", "handout", "told", "marked"]);
  const SECRET_HOW_WORDS = { read: "LOREKEEPER.Secrets.HowRead", lore: "LOREKEEPER.Secrets.HowLore", ask: "LOREKEEPER.Secrets.HowAsk", handout: "LOREKEEPER.Secrets.HowHandout", told: "LOREKEEPER.Secrets.HowTold", marked: "LOREKEEPER.Secrets.HowMarked" };
  const secretsOf = (record) => (Array.isArray(record?.secrets) ? record.secrets : []);
  const newSecretId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  /** A line as the players would read it, for matching: masked names as L.maskLabel shows them, spaces folded, case ignored. */
  const secretWords = (record, line) => L.normName(typeof L.maskLabel === "function" ? L.maskLabel(record, String(line ?? "")) : String(line ?? ""));
  const sentencesOf = (line) => (typeof L.clueSentences === "function" ? L.clueSentences(line) : [line]);
  const foundOf = (found, at) => ({ by: found?.by ?? null, byName: String(found?.byName ?? ""), at: found?.at ?? at, how: L.SECRET_HOW.includes(found?.how) ? found.how : "marked" });

  /**
   * A secret planted (0.132.0): `text` (the GM's words; the line when left empty), `key` a face's key or null for the GM's own,
   * `band` common/learned/secret or null, `line` the exact lore line it came from or null. The new secret is the list's last.
   */
  L.addSecret = (record, { text = "", key = null, band = null, line = null, at = new Date().toISOString() } = {}) => {
    const words = String(text ?? "").replace(/\s+/g, " ").trim() || String(line ?? "").replace(/\s+/g, " ").trim();
    if (!words) return record;
    const next = clone(record);
    const k = key && next.subjects?.[key] ? key : null;
    next.secrets = [...secretsOf(next), { id: newSecretId(), text: words, key: k, band: k && L.BANDS.includes(band) ? band : null, line: k && String(line ?? "").trim() ? String(line).trim() : null, at, found: null }];
    return next;
  };
  /** A secret taken off the list. */
  L.removeSecret = (record, id) => {
    if (!secretsOf(record).some((s) => s.id === id)) return record;
    const next = clone(record);
    next.secrets = secretsOf(next).filter((s) => s.id !== id);
    return next;
  };
  /** The GM ticks a secret by hand (`found`: { by, byName, at, how }, how "marked" unless said) or unticks it (null). */
  L.markSecret = (record, id, found = null) => {
    if (!secretsOf(record).some((s) => s.id === id)) return record;
    const next = clone(record);
    const s = next.secrets.find((x) => x.id === id);
    s.found = found ? foundOf({ how: "marked", ...found }, new Date().toISOString()) : null;
    return next;
  };
  /**
   * The secrets a moment of learning finds (0.132.0): `texts` band -> the lines that reached the players now, about face `key`.
   * A secret with a line is found when that line is among them (trimmed, case-insensitive, masked names as the players read them),
   * or, told a clue at a time, when its last sentence lands (`held`: band -> every line the party holds now). A secret with a face
   * and a band and no line is found when that band of that face is told at all; with a face and neither, by anything told of it.
   * `lineOnly`: only secrets with a line (an Insight read, whose bands are not lore). Never another face's; a GM's own with no face
   * is ticked by hand alone. The record as given when nothing is found.
   */
  L.secretsFoundIn = (record, { key = null, texts = {}, by = null, byName = "", at = new Date().toISOString(), how = "lore", held = null, lineOnly = false } = {}) => {
    const open = secretsOf(record).filter((s) => !s.found && s.key && s.key === key && (!lineOnly || s.line));
    if (!open.length) return record;
    const told = L.BANDS.filter((b) => (Array.isArray(texts?.[b]) ? texts[b] : []).some((l) => String(l ?? "").trim()));
    if (!told.length) return record;
    const lines = told.flatMap((b) => texts[b]);
    const whole = new Set(lines.map((l) => secretWords(record, l)));
    const now = new Set(lines.flatMap(sentencesOf).map((l) => secretWords(record, l)));
    const had = new Set(L.BANDS.flatMap((b) => held?.[b] ?? []).flatMap(sentencesOf).map((l) => secretWords(record, l)));
    const hit = (s) => {
      if (s.line) {
        if (whole.has(secretWords(record, s.line))) return true;
        const parts = sentencesOf(s.line).map((l) => secretWords(record, l)).filter(Boolean);
        return parts.length > 0 && parts.some((p) => now.has(p)) && parts.every((p) => now.has(p) || had.has(p));
      }
      return s.band ? told.includes(s.band) : true;
    };
    const ids = new Set(open.filter(hit).map((s) => s.id));
    if (!ids.size) return record;
    const next = clone(record);
    for (const s of next.secrets) if (ids.has(s.id)) s.found = foundOf({ by, byName, at, how }, at);
    return next;
  };
  /**
   * The secrets a handout tells (0.132.0): any face's secret whose line is written in the handout's text (as the players read it).
   * A secret with no line is never found this way: a handout is not a band.
   */
  L.secretsInHandout = (record, { text = "", by = null, byName = "", at = new Date().toISOString() } = {}) => {
    const words = secretWords(record, text);
    if (!words) return record;
    const ids = new Set(secretsOf(record).filter((s) => !s.found && s.key && s.line && words.includes(secretWords(record, s.line))).map((s) => s.id));
    if (!ids.size) return record;
    const next = clone(record);
    for (const s of next.secrets) if (ids.has(s.id)) s.found = foundOf({ by, byName, at, how: "handout" }, at);
    return next;
  };
  /**
   * The secrets for the GM's list (0.132.0): still to plant first, in the order planted, then found, newest first. Each row with its
   * face's real name (the GM's view), its band's word, and who found it, how and when (`when(stamp)` words a date; the session it
   * fell in as `session`). `counts`: found, total and open.
   */
  L.secretsModel = (record, { t = (k) => k, when = () => "" } = {}) => {
    const clock = L.sessionClock(record);
    const timeOf = (at) => { const n = Date.parse(at ?? ""); return Number.isFinite(n) ? n : 0; };
    const rows = secretsOf(record).map((s) => {
      const e = s.key ? record.subjects?.[s.key] : null;
      const found = s.found ? { ...s.found, howWord: t(SECRET_HOW_WORDS[s.found.how] ?? SECRET_HOW_WORDS.marked), when: when(s.found), session: clock(s.found.at) } : null;
      return { id: s.id, text: s.text, key: s.key ?? null, face: e ? (e.mask?.realName || e.name) : "", band: s.band ?? null, bandWord: s.band ? t(`LOREKEEPER.Tier.${s.band}`) : "",
        line: s.line ?? null, own: !s.key, gone: !!s.key && !e, at: s.at ?? null, found,
        foundLine: found ? t("LOREKEEPER.Secrets.FoundBy", { who: found.byName || t("LOREKEEPER.Secrets.Someone"), how: found.howWord }) : "" };
    });
    const open = rows.filter((r) => !r.found);
    const done = rows.filter((r) => r.found).sort((a, b) => timeOf(b.found.at) - timeOf(a.found.at));
    return { rows: [...open, ...done], open, found: done, counts: { found: done.length, total: rows.length, open: open.length }, empty: !rows.length };
  };
  /**
   * A face's Hunters and Few lines to plant from (0.132.0, "+ From a face's lore"): its lore (`lore`: band -> lines, as L.loreFor
   * harvests them, when the world gave it) and what the record holds, each once, Hunters first. `held`: the party holds it;
   * `planted`: a secret already has it.
   */
  L.secretLines = (record, key, { lore = null } = {}) => {
    const e = record?.subjects?.[key];
    if (!e) return [];
    const planted = new Set(secretsOf(record).filter((s) => s.key === key && s.line).map((s) => L.normName(s.line)));
    const seen = new Set();
    const out = [];
    for (const band of ["learned", "secret"]) {
      const heldText = e.bands?.[band]?.text ?? [];
      const heldSet = new Set(heldText.map((l) => L.normName(l)));
      for (const raw of [...(lore?.[band] ?? []), ...heldText]) {
        const line = String(raw ?? "").trim();
        const k = L.normName(line);
        if (!line || seen.has(k)) continue;
        seen.add(k);
        out.push({ band, line, held: heldSet.has(k), planted: planted.has(k) });
      }
    }
    return out;
  };
  /**
   * End the session for the secrets (0.132.0): the ones still to plant stay; found ones stay through the session they were found in
   * and leave at the next end. `since`: when the session now ending began (ms or a date); else the session clock's current one.
   */
  L.secretsSessionEnd = (record, { since = null } = {}) => {
    const list = secretsOf(record);
    let old;
    if (since !== null && since !== undefined) {
      const from = typeof since === "number" ? since : Date.parse(since);
      if (!Number.isFinite(from)) return record;
      old = (s) => { const n = Date.parse(s.found.at ?? ""); return !Number.isFinite(n) || n < from; };
    } else {
      const clock = L.sessionClock(record);
      if (!clock.moments.length) return record;
      const current = clock(new Date(clock.moments.at(-1)).toISOString());
      old = (s) => (clock(s.found.at) ?? 0) < current;
    }
    const keep = list.filter((s) => !s.found || !old(s));
    if (keep.length === list.length) return record;
    const next = clone(record);
    next.secrets = keep;
    return next;
  };

  // ---- What the players know, put right (0.65.0) ----
  /**
   * A band taken back also comes off the combat tracker (1.54.1, the owner: the pills stayed behind). The fight's notes
   * drop to the band below the one taken; below Common nothing is left and the notes go. Notes kept before 1.54.1 have
   * no band and go whole. Changes `entry` in place (a clone).
   */
  const trimFightNotes = (entry, band) => {
    const f = entry?.fightNotes;
    if (!f) return;
    const at = L.BANDS.indexOf(band);
    if (at < 0) return;
    const held = L.BANDS.indexOf(f.band);
    if (held >= 0 && held < at) return;
    if (at === 0 || held < 0) { delete entry.fightNotes; return; }
    f.band = L.BANDS[at - 1];
  };
  L.dropFightNotesAt = (entry, band) => trimFightNotes(entry, band);
  /** The GM's x on the combat tracker (1.66.1): this face's notes off the tracker for this fight, its lore untouched. */
  L.clearFightNotes = (record, key) => {
    if (!record?.subjects?.[key]?.fightNotes) return record;
    const next = clone(record);
    delete next.subjects[key].fightNotes;
    return next;
  };
  L.trimFightNotes = (record, key, band) => {
    if (!record?.subjects?.[key]?.fightNotes) return record;
    const next = clone(record);
    trimFightNotes(next.subjects[key], band);
    return next;
  };
  /** A tier taken back from the players: gone for every holder, and its facts off the combat tracker (1.54.1). */
  L.takeBackTier = (record, key, band) => {
    if (!record?.subjects?.[key]?.bands?.[band]) return record;
    const next = clone(record);
    delete next.subjects[key].bands[band];
    trimFightNotes(next.subjects[key], band);
    return next;
  };
  /**
   * A kept Insight read taken back (0.127.0, review: a read from the wrong profile or a GM's test roll stayed for good): one band,
   * or the last read's mood; the mood goes with the last band, and with nothing read left the face is as if never read. `noLore`
   * takes back the players' word that no tales are told of them.
   */
  L.takeBackRead = (record, key, slot) => {
    const e = record?.subjects?.[key];
    if (slot === "noLore" ? e?.noLore === undefined : !(L.BANDS.includes(slot) || slot === "last") || !e?.reads?.[slot]) return record;
    const next = clone(record);
    const f = next.subjects[key];
    if (slot === "noLore") { delete f.noLore; return next; }
    delete f.reads[slot];
    if (slot !== "last") trimFightNotes(f, slot);
    if (!L.BANDS.some((b) => f.reads[b])) delete f.reads.last;
    if (!f.reads.last && !L.BANDS.some((b) => f.reads[b])) delete f.reads;
    return next;
  };
  /** A tier's words changed; who learned it and when kept; nothing empty saved. */
  L.editTierText = (record, key, band, lines) => {
    const clean = (lines ?? []).map((l) => String(l ?? "").trim()).filter(Boolean);
    if (!clean.length || !record?.subjects?.[key]?.bands?.[band]) return record;
    const next = clone(record);
    next.subjects[key].bands[band].text = clean;
    return next;
  };
  /** A What befell line's words changed, by its place; its date kept. */
  L.editBefellLine = (record, key, index, text) => {
    const clean = String(text ?? "").trim();
    if (!clean || !record?.subjects?.[key]?.befell?.[index]) return record;
    const next = clone(record);
    next.subjects[key].befell[index].text = clean;
    return next;
  };
  /** A What befell line removed, by its place. */
  L.removeBefellLine = (record, key, index) => {
    if (!record?.subjects?.[key]?.befell?.[index]) return record;
    const next = clone(record);
    next.subjects[key].befell.splice(index, 1);
    return next;
  };

  /**
   * A face's kind by the book (0.51.0: "your pick"): a creature the profile book writes for, or a chapter
   * lists in its cast, is a person whatever its stat block says (Strahd is undead, Morgantha a fiend).
   */
  // A kind the GM set by hand stays (0.67.0 review: Read the chapters lifted a cast member set to Beasts back to People).
  L.faceKind = (kind, entry, { inBook = false } = {}) => (kind === "Beasts" && !entry?.kindSet && (inBook || !!entry?.cast) ? "People" : kind);

  /** A face made one of a chapter's cast: a person at once, whatever its stat block (0.51.0). */
  L.markCast = (e) => { if (!e) return e; e.cast = true; e.kind = L.faceKind(e.kind ?? "People", e); return e; };

  /**
   * Faces filed again from their actors (0.50.0: Raiders' people had been filed as Beasts). `kindFor(key, entry)` is
   * the actor's kind now, or null when the actor is gone. Only People and Beasts keyed by an actor move.
   */
  L.repairKinds = (record, kindFor) => {
    const changed = [];
    const moves = new Map();
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      const was = e?.kind ?? "People";
      // A persona is a person the Lorekeeper made of a stat block, whatever the block is.
      // A kind the GM set by hand (0.67.0, the Dramatis Personae editor) stays as set.
      if (!String(key).startsWith("Actor.") || !["People", "Beasts"].includes(was) || e?.fromPersona || e?.kindSet) continue;
      const kind = kindFor(key, e);
      // Only ever lifted to People (review, 0.51.0): a book that failed to load this once would otherwise drop the faces
      // it made People back among the Beasts until a later login.
      if (kind === "People" && was === "Beasts") { changed.push(key); moves.set(key, kind); }
    }
    if (!changed.length) return { record, changed };
    const next = clone(record);
    for (const [key, kind] of moves) next.subjects[key].kind = kind;
    return { record: next, changed };
  };

  /** Every known subject grouped by kind, each kind sorted by name, entries carrying their key. */
  L.subjectsByKind = (record) => {
    const out = Object.fromEntries(KINDS.map((k) => [k, []]));
    for (const [key, entry] of Object.entries(record?.subjects ?? {})) (out[entry.kind] ?? out.Lore).push({ key, ...entry });
    for (const k of KINDS) out[k].sort((a, b) => a.name.localeCompare(b.name));
    return out;
  };

  /**
   * When something happened: the real time, and the game date when Simple
   * Calendar can say it. Foundry's own calendar is not read: a world that
   * does not track time sits at year 0 and formats as "0000-06-16 00:00:01"
   * (seen live), which no player should read on a page.
   */
  L.stampDate = (now = new Date()) => {
    let gameDate = null;
    try {
      const sc = globalThis.SimpleCalendar?.api?.currentDateTimeDisplay?.();
      if (sc?.date) gameDate = String(sc.date);
    } catch {
      gameDate = null;
    }
    // Else dnd5e's own calendar on Foundry 13's clock, when the GM has turned it on (0.47.1): "5 Ches 1491".
    if (!gameDate) {
      try {
        const cal = globalThis.game?.time?.calendar;
        if (cal && globalThis.game?.settings?.get?.("dnd5e", "calendarConfig")?.enabled) {
          const c = cal.timeToComponents(globalThis.game.time.worldTime);
          const month = cal.months?.values?.[c.month]?.name;
          if (month) gameDate = `${c.dayOfMonth + 1} ${globalThis.game.i18n.localize(month)} ${c.year + (cal.years?.yearZero ?? 0)}`;
        }
      } catch {
        gameDate = null;
      }
    }
    return { at: now.toISOString(), gameDate };
  };

  // ---- how a date reads (0.49.0) ----
  /** 1st, 2nd, 3rd, 4th; 11th to 13th. */
  L.ordinal = (n) => {
    const v = Math.abs(Math.trunc(Number(n) || 0));
    const tens = v % 100;
    return `${v}${tens >= 11 && tens <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" })[v % 10] ?? "th"}`;
  };
  /** A moment as this screen writes a date: what the lines carried before 0.49.0. */
  L.localDate = (iso) => { const d = new Date(iso ?? ""); return Number.isNaN(d.getTime()) ? String(iso ?? "") : d.toLocaleDateString(); };
  /** Eight hours with nothing kept ends a session: a night of play that runs past midnight is still one. */
  const SESSION_GAP_MS = 8 * 60 * 60 * 1000;
  const HOUR_MS = 60 * 60 * 1000;
  /**
   * The moments of play (review, 0.49.0): the record's own marks, kept as meetings happen so a meeting
   * rolling off a face's last twenty or a prune never renumbers, and every meeting it still holds. Only
   * meetings are play: the GM's notes, Tells and prunes between sessions make none, and a story-so-far
   * meeting is no play at all. A world that keeps no meetings has no sessions, and keeps real dates.
   */
  const playMoments = (record) => {
    const out = new Set();
    const add = (at) => { const ms = Date.parse(at ?? ""); if (Number.isFinite(ms)) out.add(ms); };
    for (const at of record?.playStamps ?? []) add(at);
    for (const e of Object.values(record?.subjects ?? {})) for (const m of [e?.met?.first, e?.met?.last, ...(e?.met?.meetings ?? [])]) if (m && m.how !== "story") add(m.at);
    return [...out].sort((a, b) => a - b);
  };
  /** Which session a moment fell in, numbered from the first play the record kept; null for a moment before it. */
  L.sessionClock = (record, { gapMs = SESSION_GAP_MS } = {}) => {
    const sorted = playMoments(record);
    const starts = sorted.filter((ms, i) => i === 0 || ms - sorted[i - 1] >= gapMs);
    const clock = (at) => {
      const ms = Date.parse(at ?? "");
      if (!Number.isFinite(ms) || !starts.length || ms < starts[0]) return null;
      let n = 0;
      for (const s of starts) { if (s <= ms) n += 1; else break; }
      return n;
    };
    clock.moments = sorted;
    return clock;
  };
  /** A mark of play added to the record's own list, one an hour at most, in time order. */
  L.addPlayStamp = (stamps, at) => {
    const ms = Date.parse(at ?? "");
    const list = [...(stamps ?? [])];
    if (!Number.isFinite(ms) || list.some((s) => Math.abs(Date.parse(s) - ms) < HOUR_MS)) return list;
    return [...list, String(at)].sort((a, b) => Date.parse(a) - Date.parse(b));
  };
  /**
   * A forgotten meeting's mark of play taken back when nothing else was played near it (0.65.0 review: a stray Met between sessions,
   * forgotten, still counted a session, and every later session read one too high). Other play within a session's gap keeps it.
   */
  L.dropLonePlayStamp = (record, at) => {
    const ms = Date.parse(at ?? "");
    const stamps = record?.playStamps ?? [];
    if (!Number.isFinite(ms) || !stamps.length) return record;
    const near = (s) => Math.abs(Date.parse(s) - ms) < HOUR_MS;
    const rest = playMoments({ ...record, playStamps: stamps.filter((s) => !near(s)) });
    if (rest.some((o) => Math.abs(o - ms) < SESSION_GAP_MS)) return record;
    const next = clone(record);
    next.playStamps = stamps.filter((s) => !near(s));
    return next;
  };
  /** A record from before the marks were kept, given them from the meetings it holds. */
  L.seedPlayStamps = (record) => {
    const next = clone(record ?? {});
    let stamps = next.playStamps ?? [];
    for (const e of Object.values(next.subjects ?? {})) for (const m of [e?.met?.first, e?.met?.last, ...(e?.met?.meetings ?? [])]) if (m && m.how !== "story") stamps = L.addPlayStamp(stamps, m.at);
    next.playStamps = stamps;
    return next;
  };
  /** "sessions" (the default) or "real": how a date reads when the world keeps no campaign calendar. */
  L.dateMode = () => { try { return (typeof L.setting === "function" && L.setting("dates")) || "sessions"; } catch { return "sessions"; } };
  /** What a render needs to word its dates: the record's sessions, the mode, the words. */
  /** The GM's shift to the session count (0.136.0): sessions played before Lorekeeper kept count, or a count put right. */
  L.sessionShift = () => { try { return Math.round(Number(typeof L.setting === "function" ? L.setting("sessionNumberShift") : 0)) || 0; } catch { return 0; } };
  /** The record's session clock with the GM's shift added to every number it gives (0.136.0), so dates agree with the session number. */
  const shifted = (clock, shift) => {
    if (!shift) return clock;
    const out = (at) => { const n = clock(at); return n === null || n === undefined ? n : n + shift; };
    out.moments = clock.moments;
    return out;
  };
  /**
   * The session now, or the next one when none is being played (0.136.0, found on Raiders: the clock pill said Session 1 while
   * Write the prep said session 6): the most of the sagas written and the sessions the record has seen end, plus one, plus the
   * GM's shift. A session is over when its last play is `gapMs` old. One number for the pill, the Session tab, the prep, the saga.
   */
  // 1.19.2 (found live: the pill said "Session 8 not started" after Session 8's saga, and the next saga was "Session 8" again):
  // `sagaAt`, when the last saga was written. A session the record still sees going on (its last play under `gapMs` old) is over
  // once a saga was written after it began.
  L.sessionNumberFrom = (record, opts = {}) => {
    const { sagaCount = 0, shift = 0 } = opts;
    return Math.max(Number(sagaCount) || 0, sessionsDone(record, opts)) + 1 + (Math.round(Number(shift)) || 0);
  };
  /**
   * 1.51.0 (found in a rehearsal: the pill said Session 10 while lore learned that night read "the 9th session"): the sessions the
   * sagas count past the ones the record's play shows, as when a session was played without its marks or never closed. Dates add
   * it, so a date and the session number always agree.
   */
  L.sessionDrift = (record, opts = {}) => Math.max(0, (Number(opts.sagaCount) || 0) - sessionsDone(record, opts));
  const sessionsDone = (record, { sagaAt = 0, now = Date.now(), gapMs = SESSION_GAP_MS } = {}) => {
    const clock = L.sessionClock(record, { gapMs });
    const moments = (clock.moments ?? []).filter((ms) => ms <= now);
    const last = moments.at(-1);
    let done = 0;
    if (last !== undefined) {
      const iso = (ms) => new Date(ms).toISOString();
      const n = clock(iso(last)) ?? 0;
      const began = moments.find((ms) => clock(iso(ms)) === n);
      const written = Number(sagaAt) > 0 && began !== undefined && Number(sagaAt) >= began;
      done = now - last < gapMs && !written ? n - 1 : n;
    }
    return done;
  };
  /**
   * The session this is, as the card after an update guesses it (0.138.0, found upgrading a 0.81 world: the count said Session 1
   * while its notes reached Session 9): the highest "Session N" the notes or the sagas name, plus one once that session is a day
   * old, never below the count itself. `notes`: that highest N, or null when nothing is named.
   */
  L.sessionNumberGuess = (record, { count = 1, sagaNames = [], now = Date.now(), dayMs = 86400000 } = {}) => {
    const numberOf = (label) => { const m = /\bsession\s+(\d{1,4})\b/i.exec(String(label ?? "")); return m ? Number(m[1]) : null; };
    let notes = null, next = 0;
    for (const s of record?.sessions ?? []) {
      const n = numberOf(s?.label);
      if (n === null) continue;
      notes = Math.max(notes ?? 0, n);
      const at = Date.parse(s.at ?? "");
      next = Math.max(next, Number.isFinite(at) && now - at < dayMs ? n : n + 1);
    }
    // A saga is written as its session ends: the next one is a number on.
    for (const name of sagaNames ?? []) { const n = numberOf(name); if (n !== null) next = Math.max(next, n + 1); }
    return { guess: Math.max(Math.round(Number(count)) || 1, next), notes };
  };
  const driftNow = (record) => { try { return typeof L.sessionDriftNow === "function" ? L.sessionDriftNow(record) : 0; } catch { return 0; } };
  L.dateCtx = (record, { t = (k) => k, mode = null } = {}) => ({ clock: shifted(L.sessionClock(record), L.sessionShift() + driftNow(record)), mode: mode || L.dateMode(), t });
  /** The dates of the record as it stands, for a line drawn without one to hand; read again at most once a second. */
  let datesMemo = null;
  L.currentDates = (t) => {
    const now = Date.now();
    if (!datesMemo || now - datesMemo.at > 1000) datesMemo = { at: now, ctx: L.dateCtx(L.getRecord?.() ?? null) };
    // The same count every time (review): its day words are built once, not per line.
    if (t) datesMemo.ctx.t = t;
    return datesMemo.ctx;
  };
  /**
   * A date as the table reads it: the campaign calendar's when the world keeps one, else the session it
   * happened in ("the 3rd session"), or the real-world date when the GM chose that (0.49.0; Raiders
   * printed 6/1/2025 on its pages).
   */
  L.dateWords = (stamp, ctx = null) => {
    if (stamp?.gameDate) return String(stamp.gameDate);
    const real = L.localDate(stamp?.at);
    if (!ctx || ctx.mode === "real") return real;
    const n = ctx.clock(stamp?.at);
    return n ? ctx.t("LOREKEEPER.When.Session", { nth: L.ordinal(n) }) : real;
  };
  /** Whether a date reads as a session (for wording around it: "in the 3rd session"). */
  L.dateIsSession = (stamp, ctx = null) => !stamp?.gameDate && !!ctx && ctx.mode !== "real" && !!ctx.clock?.(stamp?.at);

  const DAY_MS = 24 * 60 * 60 * 1000;
  const reEscape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  /**
   * Every way a day of play may have been written into a line, mapped to its session: this screen's way, the
   * American and the British, and the days either side for a writer whose midnight fell elsewhere (review,
   * 0.49.0). Built once per count.
   */
  const dayWords = (ctx) => {
    if (ctx.days) return ctx.days;
    const map = new Map();
    const ways = [(ms) => new Date(ms).toLocaleDateString(), (ms) => new Date(ms).toLocaleDateString("en-US"), (ms) => new Date(ms).toLocaleDateString("en-GB")];
    for (const shift of [0, -DAY_MS, DAY_MS]) {
      for (const ms of ctx.clock?.moments ?? []) {
        const n = ctx.clock(new Date(ms).toISOString());
        for (const way of ways) { let s = ""; try { s = way(ms + shift); } catch { s = ""; } if (s && !map.has(s)) map.set(s, n); }
      }
    }
    const alts = [...map.keys()].sort((a, b) => b.length - a.length).map(reEscape);
    ctx.days = { map, re: alts.length ? new RegExp(`(?<!\\d)(?<!\\d[/.\\-])(${alts.join("|")})(?!\\d)(?![/.\\-]\\d)`, "g") : null };
    return ctx.days;
  };
  /**
   * A line written with real dates inside ("... at Fanged Sea, 6/1/2025, ..."; a prune's "1/1/2026 to
   * 3/2/2026"), each date read as the session it fell in. A whole date only, never part of a longer one.
   */
  L.dateText = (text, stamp, ctx = null) => {
    const s = String(text ?? "");
    if (!ctx || ctx.mode === "real" || stamp?.gameDate) return s;
    const { map, re } = dayWords(ctx);
    return re ? s.replace(re, (m) => ctx.t("LOREKEEPER.When.Session", { nth: L.ordinal(map.get(m)) })) : s;
  };

  /** A portrait that will not load, in the Lorekeeper's own views, shows the silhouette instead of a broken image; once, so a missing silhouette cannot loop (0.49.0). */
  const PORTRAIT_SCOPES = ".lorekeeper, #the-lorekeeper-card, .lk-page, .lk-dramatis, .lk-cork, .lk-whisper, .lk-slip, .lk-gallery";
  L.portraitFallback = (img) => {
    if (!img || img.dataset?.lkFallback || !img.closest?.(PORTRAIT_SCOPES)) return false;
    img.dataset.lkFallback = "1";
    img.src = L.SILHOUETTE;
    return true;
  };

  L.getRecord = () => {
    try {
      // 1.67.0: a GM's screen that has read the GM vault holds the whole record (vault-world.js); others read the setting.
      const whole = L.vaultRecord?.();
      if (whole) return L.migrateRecord(whole);
      return L.migrateRecord(game.settings.get(L.ID, "record"));
    } catch {
      return L.emptyRecord();
    }
  };

  /**
   * 1.83.1: the record to READ, one copy shared by every reader until the record changes. L.getRecord copies the whole casebook
   * each time it is asked (about 2 ms for a long campaign), which the parts drawn every turn asked for again and again. Never
   * change what this gives back, and never save it: whoever changes the record takes L.getRecord's own copy.
   */
  let readFrom = null, readCopy = null;
  L.readRecord = () => {
    let raw = null;
    try { raw = L.vaultRecord?.() ?? game.settings.get(L.ID, "record"); } catch { raw = null; }
    // Every save puts a new object in the vault's place and in the setting's, so the same object is the same record.
    if (raw && raw === readFrom && readCopy) return readCopy;
    readCopy = L.getRecord(); readFrom = raw;
    return readCopy;
  };

  L.saveRecord = (record) => (typeof L.vaultSave === "function" ? L.vaultSave(record) : game.settings.set(L.ID, "record", record));

  // ---- Backups of the record (0.61.0, after the review): the last five, each a file, each named by its tool. ----
  /** The slot the next backup takes: an unused one, else the oldest's. */
  L.backupSlot = (index = [], size = 5) => {
    const used = new Set(index.map((e) => e.slot));
    for (let s = 0; s < size; s++) if (!used.has(s)) return s;
    return [...index].sort((a, b) => String(a.at).localeCompare(String(b.at)))[0].slot;
  };
  /** The index with a new backup at its head, the slot it took no longer listed for an older one. */
  L.backupIndexAdd = (index = [], entry, size = 5) => [entry, ...index.filter((e) => e.slot !== entry.slot)].slice(0, size);
  /** The backups to pick from, newest first: the ring, and one kept the old way (a single world setting) if any. */
  L.backupEntries = (index = [], legacy = null) => {
    const old = legacy?.record?.subjects ? [{ legacy: true, at: legacy.at ?? "", tool: legacy.tool ?? null, faces: Object.keys(legacy.record.subjects).length }] : [];
    return [...(index ?? []), ...old].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  };
  /** One backup as the picker says it. */
  L.backupLabel = (e, t = (k) => k) => {
    const date = e?.at ? new Date(e.at).toLocaleString() : "", faces = e?.faces ?? 0;
    // The one an earlier version kept (pruning's), named for what it is (final review: "Before an earlier version's backup").
    return e?.tool ? t("LOREKEEPER.Restore.Entry", { tool: t(e.tool), date, faces }) : t("LOREKEEPER.Restore.EntryOlder", { date, faces });
  };
  /** The actor links a tool moved: each changed actor's link as it was (an actor the tool made is left alone). */
  L.linksChanged = (before = {}, after = {}) => Object.fromEntries(Object.keys(before).filter((id) => id in after && (before[id] ?? null) !== (after[id] ?? null)).map((id) => [id, before[id] ?? null]));
  /**
   * What a tool did to the Dramatis pages, by page id (final review: by face, a page a merge gave the kept face looked removed,
   * and a restore made a copy while the page stayed the kept face's). `gone`: pages it removed, with their words, to be made
   * again; `changed`: pages it gave another face, and with `edits` (a merge or fold) pages it rewrote, each as it was.
   */
  L.pagesChanged = (before = {}, after = {}, { edits = false } = {}) => {
    const gone = [], changed = [];
    for (const [id, p] of Object.entries(before)) {
      const now = after[id];
      if (!now) { gone.push({ key: p.key, name: p.name, content: p.content, sort: p.sort, flags: p.flags }); continue; }
      if (now.key !== p.key || (edits && (now.name !== p.name || now.content !== p.content))) changed.push({ id, key: p.key, name: p.name, content: p.content });
    }
    return { gone, changed };
  };

  // ---- 0.191.0, the table's lore kept ----
  /**
   * Everything told at the table, in order (pick 3): a lore band or clue, an Insight read, Ask around, something the GM told
   * the party, a fact said aloud (canon), a misread (the GM's only). Each `{ id, at, gameDate, session, key, name, kind, band,
   * lines, by, byName, privateTo, gm, aspects }`. Kept on the record, the oldest let go past `L.TOLD_CAP`.
   */
  // 1.4.0: "table", an entry of a table the players roll that the GM said happened (`table`: the table's id, `name` its name).
  L.TOLD_KINDS = Object.freeze(["lore", "read", "ask", "told", "canon", "misread", "rumour", "table"]);
  L.TOLD_CAP = 4000;
  const toldSession = () => { try { return typeof L.sessionNumberNow === "function" ? L.sessionNumberNow() : null; } catch { return null; } };
  const toldId = (at, key, n) => `${String(at ?? "").replace(/\D/g, "").slice(0, 14)}-${String(key ?? "").slice(-6)}-${n}`;
  /** The record with `items` added to what was told (pure). Lines that are empty are left out; an item with none is no item. */
  L.addTold = (record, items = []) => {
    const add = (Array.isArray(items) ? items : [items]).map((x) => ({ ...x, lines: (x?.lines ?? []).map((l) => String(l ?? "").trim()).filter(Boolean) })).filter((x) => x.lines.length && L.TOLD_KINDS.includes(x.kind));
    if (!add.length) return record;
    const next = clone(record);
    const list = [...(next.told ?? [])];
    for (const x of add) {
      list.push({ id: x.id ?? toldId(x.at, x.key, list.length), at: x.at ?? new Date().toISOString(), ...(x.gameDate ? { gameDate: x.gameDate } : {}), session: x.session ?? toldSession(),
        key: x.key ?? null, name: x.name ?? "", kind: x.kind, ...(x.band ? { band: x.band } : {}), lines: x.lines, by: x.by ?? null, byName: x.byName ?? "",
        ...(x.privateTo ? { privateTo: L.privateIds?.(x.privateTo) ?? [].concat(x.privateTo) } : {}), ...(x.gm ? { gm: true } : {}), ...(x.aspects ? { aspects: x.aspects } : {}), ...(x.tokenId ? { tokenId: x.tokenId } : {}), ...(x.place ? { place: String(x.place) } : {}), ...(x.table ? { table: String(x.table) } : {}) });
    }
    next.told = list.slice(-L.TOLD_CAP);
    return next;
  };
  /**
   * People we read (1.2.0, the owner's pick C2): the plain people the party read, who have no page of their own, by place, with
   * what each hero found (their latest read of that person). Only what this viewer may see. Pure.
   */
  L.peopleReadModel = (record, { viewerId = null, isGM = false, t = (k) => k } = {}) => {
    const plain = (key) => String(key ?? "").startsWith("Token.") || (typeof L.plainFace === "function" && L.plainFace(record, key));
    const elsewhere = t("LOREKEEPER.PeopleRead.Elsewhere");
    const places = new Map();
    let count = 0;
    for (const x of record?.told ?? []) {
      if (x?.kind !== "read" || !x.key || !plain(x.key) || !L.toldVisible(x, { isGM, viewerId })) continue;
      const label = String(x.place ?? "").trim() || elsewhere;
      const place = places.get(label) ?? places.set(label, { label, first: x.at, people: new Map() }).get(label);
      let who = place.people.get(x.key);
      if (!who) { who = { key: x.key, name: x.name, look: "", heroes: new Map(), first: x.at }; place.people.set(x.key, who); count += 1; }
      if (x.aspects?.look) who.look = x.aspects.look;
      who.heroes.set(x.byName || x.by || "", { hero: x.byName || "", band: x.band ?? null, lines: x.lines ?? [], at: x.at });
    }
    const groups = [...places.values()].sort((a, b) => (a.label === elsewhere) - (b.label === elsewhere) || String(a.first).localeCompare(String(b.first)))
      .map((g) => ({ label: g.label, people: [...g.people.values()].sort((a, b) => String(a.first).localeCompare(String(b.first))).map((p) => ({ key: p.key, name: p.name, look: p.look, heroes: [...p.heroes.values()] })) }));
    return { groups, count };
  };
  /** People we read drawn: a place, then each person with a line per hero. Every word escaped. */
  L.peopleReadHtml = (model, { t = (k) => k, bandName = (b) => t(`LOREKEEPER.Tier.${b}`) } = {}) => {
    const e = (s) => L.escape(String(s ?? ""));
    if (!model?.count) return `<p class="lk-muted lk-case-empty">${e(t("LOREKEEPER.PeopleRead.Empty"))}</p>`;
    const hero = (h) => `<p class="lk-read-hero"><b>${e(h.hero || t("LOREKEEPER.PeopleRead.Someone"))}</b>${h.band ? ` <span class="lk-muted">(${e(bandName(h.band))})</span>` : ""}: ${h.lines.map(e).join(" ")}</p>`;
    const person = (p) => `<article class="lk-case-face lk-read-person"><h4>${e(p.name)}</h4>${p.look ? `<p class="lk-muted">${e(p.look)}</p>` : ""}${p.heroes.map(hero).join("")}</article>`;
    return `<div class="lk-case lk-people-read">${model.groups.map((g) => `<section class="lk-case-group"><h3>${e(g.label)}</h3>${g.people.map(person).join("")}</section>`).join("")}</div>`;
  };
  /** What a viewer may see of what was told: the GM all of it; a player none of the GM's, and a private item only their own. */
  L.toldVisible = (item, { isGM = false, viewerId = null } = {}) => !!item && (isGM || (!item.gm && (!item.privateTo?.length || item.privateTo.includes(viewerId))));
  const atMs = (x) => (typeof x === "number" ? x : Date.parse(x ?? "")) || 0;
  /** What was told between two moments (ms or ISO), oldest first, as the viewer may see it. */
  L.toldBetween = (record, { since = 0, until = Infinity, isGM = false, viewerId = null, session = null } = {}) =>
    (record?.told ?? []).filter((x) => (session !== null ? x.session === session : atMs(x.at) > atMs(since) && atMs(x.at) <= (until === Infinity ? Infinity : atMs(until))) && L.toldVisible(x, { isGM, viewerId }));

  /**
   * The session log (pick 3), in three shapes the Session tab can show: `rows` in order, `people` (a face, the bands lit, its
   * lines), `heroes` (who learned what). A mask is told by its alias; a misread only to the GM.
   */
  L.sessionLogModel = (record, { since = 0, until = Infinity, session = null, isGM = false, viewerId = null, nameOf = null } = {}) => {
    const items = L.toldBetween(record, { since, until, session, isGM, viewerId });
    const shownName = (x) => (nameOf ? nameOf(x.key, x.name) : null) ?? (typeof L.maskLabel === "function" ? L.maskLabel(record, x.name) : x.name) ?? x.name;
    const rows = items.map((x) => ({ id: x.id, at: x.at, session: x.session, key: x.key, name: shownName(x), kind: x.kind, band: x.band ?? null, lines: x.lines, by: x.byName || "", gm: !!x.gm }));
    const people = new Map(), heroes = new Map();
    for (const r of rows) {
      const p = people.get(r.key ?? r.name) ?? { key: r.key, name: r.name, bands: new Set(), lines: [], kinds: new Set(), by: new Set() };
      if (r.band) p.bands.add(r.band); p.kinds.add(r.kind); if (r.by) p.by.add(r.by);
      for (const l of r.lines) if (!p.lines.includes(l)) p.lines.push(l);
      people.set(r.key ?? r.name, p);
      const hero = r.kind === "canon" || r.kind === "told" ? "" : r.by;
      const h = heroes.get(hero) ?? { name: hero, items: [] };
      h.items.push(r); heroes.set(hero, h);
    }
    const out = (p) => ({ ...p, bands: L.BANDS.filter((b) => p.bands.has(b)), kinds: [...p.kinds], by: [...p.by] });
    return { rows, people: [...people.values()].map(out), heroes: [...heroes.values()], empty: !rows.length, count: { people: people.size, lines: rows.reduce((n, r) => n + r.lines.length, 0) } };
  };

  /**
   * Told tonight, as the Session tab shows it (0.191.0): a person a row with the bands lit, what they were
   * told, the misreads apart (the GM's alone), who told or found it. `session`: tonight's number.
   */
  L.toldTonightModel = (record, { session = null, since = 0, nameOf = null, t = (k) => k } = {}) => {
    const m = L.sessionLogModel(record, { session, since: session === null ? since : 0, isGM: true, nameOf });
    const people = new Map();
    for (const r of m.rows) {
      const k = r.key ?? r.name, p = people.get(k) ?? { key: r.key, name: r.name, initial: String(r.name ?? "?").trim().charAt(0).toUpperCase() || "?", bands: new Set(), lines: [], misreads: [], canon: false, by: [] };
      if (r.kind === "table") p.table = true;
      if (r.kind === "misread") { for (const l of r.lines) p.misreads.push(t("LOREKEEPER.ToldTonight.Misread", { who: r.by || t("LOREKEEPER.ToldTonight.Someone"), said: l })); }
      else { if (r.band) for (const b of (r.kind === "read" ? L.BANDS.slice(0, L.BANDS.indexOf(r.band) + 1) : [r.band])) p.bands.add(b); if (r.kind === "canon") p.canon = true; for (const l of r.lines) if (!p.lines.includes(l)) p.lines.push(l); if (r.by && !p.by.includes(r.by)) p.by.push(r.by); }
      people.set(k, p);
    }
    const rows = [...people.values()].map((p) => ({ ...p, seals: L.BANDS.map((b) => ({ band: b, letter: t(`LOREKEEPER.ToldTonight.Seal.${b}`), on: p.bands.has(b) })), hasSeals: p.bands.size > 0, byLine: p.by.join(", ") }));
    return { rows, empty: !rows.length, head: t("LOREKEEPER.ToldTonight.Head", { people: rows.length, lines: rows.reduce((n, r) => n + r.lines.length, 0) }) };
  };
  /**
   * What the party learned (pick 1), for the saga, the letter and the Last time card: one item a face, its lines in the order
   * told, never the GM's own, a private read, a misread or a face the players do not know. `max` lines a face.
   */
  L.learnedIn = (record, { since = 0, until = Infinity, session = null, max = 2, seen = null } = {}) => {
    const shown = (key) => { const e = record?.subjects?.[key]; return !key || !e ? true : seen ? seen(e, key) : (L.isPlayerVisible ? L.isPlayerVisible(e) : (e.met?.count ?? 0) > 0); };
    const mask = (s) => (typeof L.maskLabel === "function" ? L.maskLabel(record, String(s ?? "")) : String(s ?? ""));
    const by = new Map();
    for (const x of L.toldBetween(record, { since, until, session, isGM: false, viewerId: "\u0000" })) {
      // What happened on a table is not something learned (1.4.0): the saga and What happened tell it.
      if (x.kind === "misread" || x.kind === "table" || !shown(x.key)) continue;
      const k = x.key ?? x.name, got = by.get(k) ?? { key: x.key, name: mask(x.name), lines: [], said: [], heroes: [], kinds: [], bands: [] };
      // A sentence at a time (a read's band is a paragraph): the newest `max` of them say it.
      for (const l of x.lines) for (const part of (typeof L.clueSentences === "function" ? L.clueSentences(l) : [l])) { const one = mask(part); if (!got.lines.includes(one)) got.lines.push(one); if (x.kind === "canon" && !got.said.includes(one)) got.said.push(one); }
      if (x.byName && !got.heroes.includes(x.byName) && x.kind !== "canon" && x.kind !== "told") got.heroes.push(x.byName);
      if (!got.kinds.includes(x.kind)) got.kinds.push(x.kind);
      if (x.band && !got.bands.includes(x.band)) got.bands.push(x.band);
      by.set(k, got);
    }
    return [...by.values()].map((g) => ({ ...g, lines: g.lines.slice(-max), said: g.said.filter((l) => g.lines.slice(-max).includes(l)), more: Math.max(0, g.lines.length - max) }));
  };
  /**
   * 1.33.0: what happened on the tables the players roll, oldest first, as the players may see it: { id, at, table, text, by }.
   * `faced`: the ids that also landed on a face's What befell (so Previously can tell those under the face instead).
   */
  L.tableTalesIn = (record, { since = 0, until = Infinity, session = null } = {}) => {
    const mask = (s) => (typeof L.maskLabel === "function" ? L.maskLabel(record, String(s ?? "")) : String(s ?? ""));
    return L.toldBetween(record, { since, until, session, isGM: false, viewerId: "\u0000" }).filter((x) => x.kind === "table" && (x.lines ?? []).length)
      .map((x) => ({ id: x.id ?? null, at: x.at ?? null, table: String(x.name ?? ""), text: mask(x.lines.join(" ")), by: String(x.byName ?? "") }));
  };
  /** One tale as a line: "Erling rolled on Rumours: ..." (or "On Rumours: ..." with no one named). */
  L.tableTaleLine = (x, t = (k) => k) => t(x.by ? "LOREKEEPER.Tracked.Tale" : "LOREKEEPER.Tracked.TaleNoOne", { who: x.by, table: x.table, text: String(x.text ?? "").trim() });
  /**
   * 1.59.0: the last night's table rolls for the GM's weekly recap, as the players know them: every tale within `hours` of
   * the newest one, oldest first, each told once. `text` is ready to paste: an ON THE TABLES heading and a bullet a roll
   * (Read my notes leaves that section out of the story, so a rumour is never read as a deed).
   */
  L.tablesForRecap = (record, { t = (k) => k, hours = 18 } = {}) => {
    const ms = (at) => (typeof at === "number" ? at : Date.parse(at ?? ""));
    const all = L.tableTalesIn(record).filter((x) => Number.isFinite(ms(x.at)));
    if (!all.length) return { at: null, lines: [], text: "" };
    const last = Math.max(...all.map((x) => ms(x.at)));
    const seen = new Set();
    const lines = all.filter((x) => ms(x.at) > last - hours * 3600e3).sort((a, b) => ms(a.at) - ms(b.at)).map((x) => L.tableTaleLine(x, t).replace(/\s+/g, " ").trim())
      .filter((l) => { const k = l.toLowerCase(); if (!l || seen.has(k)) return false; seen.add(k); return true; });
    return { at: new Date(last).toISOString(), lines, text: ["ON THE TABLES", ...lines.map((l) => `- ${l}`)].join("\n") };
  };
  /** The told ids that wrote a What befell line on some face. */
  L.tableIdsOnFaces = (record) => new Set(Object.values(record?.subjects ?? {}).flatMap((e) => (e.befell ?? []).map((b) => b.table).filter(Boolean)));

  /**
   * The Last time card told as a story (0.191.0): who the company met, then what each hero learned of whom,
   * then what was said aloud, as one short paragraph. Empty when there is nothing to tell.
   */
  L.lastTimeStory = ({ learned = [], met = [] } = {}, { t = (k) => k, and = (l) => l.join(", ") } = {}) => {
    const end = (s) => String(s ?? "").trim().replace(/[.!?]*$/, ".");
    const out = [];
    if (met.length) {
      const places = [...new Set(met.map((m) => m.place).filter(Boolean))];
      out.push(end(t(places.length === 1 ? "LOREKEEPER.LastTime.MetAt" : "LOREKEEPER.LastTime.Met", { names: and(met.map((m) => m.name)), place: places[0] ?? "" })));
    }
    for (const x of learned) {
      // What a hero found is told as theirs; what was said aloud at the table, as said (0.191.0, found live).
      const said = new Set(x.said ?? []), found = x.lines.filter((l) => !said.has(l)).map(end).join(" "), aloud = x.lines.filter((l) => said.has(l)).map(end).join(" ");
      if (found) out.push(x.heroes.length ? t("LOREKEEPER.LastTime.Learned", { heroes: and(x.heroes), name: x.name, line: found }) : t("LOREKEEPER.LastTime.Said", { name: x.name, line: found }));
      if (aloud) out.push(t("LOREKEEPER.LastTime.Said", { name: x.name, line: aloud }));
    }
    return out.join(" ");
  };
  /** One plain line a face for a page or a letter: "Trandil: still keeps his first spellbook." */
  L.learnedLine = (item) => `${item.name}: ${item.lines.map((l) => String(l).trim().replace(/[.!?]*$/, ".")).join(" ")}`;

  /**
   * Told once, kept (pick 2): every read of a band is kept with when it was told, never written over. `reads.history` holds the
   * readings a later read replaced, newest last, `L.READ_HISTORY` of them.
   */
  L.READ_HISTORY = 40;
  L.readHistoryOf = (entry, { isGM = false, viewerId = null } = {}) => {
    const reads = entry?.reads ?? {};
    const may = (x) => isGM || !x.privateTo || L.privateHas?.(x.privateTo, viewerId, x.by);
    const now = L.BANDS.filter((b) => reads[b]?.text?.length).map((b) => ({ band: b, ...reads[b], current: true }));
    return [...(reads.history ?? []), ...now].filter(may).sort((a, b) => atMs(a.at) - atMs(b.at));
  };

  /**
   * The contradiction check (pick 5), for the GM: `twice` (a face told two different looks, smells or habits), `misread` (a
   * reader still believes a misread), `drift` (a lore line told that the page no longer says; `pageLines(key)` gives the page's
   * lines now, or null to skip), `canon` (facts said aloud, to look over). An issue the GM settled stays settled.
   */
  L.CHECK_KINDS = Object.freeze(["twice", "misread", "drift", "canon"]);
  const sentenceKey = (s) => L.normName(String(s ?? "")).replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, " ").trim();
  L.loreCheck = (record, { pageLines = null, nameOf = (k, n) => n } = {}) => {
    const settled = new Set(record?.checkSettled ?? []);
    const issues = [];
    const add = (x) => { if (!settled.has(x.id)) issues.push(x); };
    const byKey = new Map();
    for (const x of record?.told ?? []) if (x.key) (byKey.get(x.key) ?? byKey.set(x.key, []).get(x.key)).push(x);
    for (const [key, items] of byKey) {
      const e = record?.subjects?.[key], name = nameOf(key, e?.name ?? items[0]?.name ?? "");
      // Told two ways: the same kind of detail with different words, in reads that told it.
      for (const kind of ["look", "smell", "habit"]) {
        const seen = new Map();
        for (const x of items) { const v = x.aspects?.[kind]; if (v && !seen.has(sentenceKey(v))) seen.set(sentenceKey(v), { value: v, at: x.at, session: x.session, byName: x.byName }); }
        if (seen.size > 1) { const [a, b] = [...seen.values()].slice(-2); add({ id: `twice|${key}|${kind}|${sentenceKey(a.value)}|${sentenceKey(b.value)}`, kind: "twice", key, name, detail: kind, a, b, kept: e?.aspectsKept?.[kind] ?? null }); }
      }
      // A page that no longer says what the party was told.
      const now = pageLines ? pageLines(key) : null;
      if (Array.isArray(now)) {
        const have = new Set(now.flatMap((l) => (typeof L.clueSentences === "function" ? L.clueSentences(l) : [l])).map(sentenceKey));
        for (const x of items.filter((i) => i.kind === "lore" || i.kind === "ask")) for (const l of x.lines) {
          const parts = (typeof L.clueSentences === "function" ? L.clueSentences(l) : [l]);
          const gone = parts.filter((p) => sentenceKey(p).length > 12 && !have.has(sentenceKey(p)));
          if (gone.length === parts.length && gone.length) add({ id: `drift|${key}|${sentenceKey(l).slice(0, 80)}`, kind: "drift", key, name, line: l, at: x.at, session: x.session, band: x.band ?? null });
        }
      }
    }
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      for (const [who, m] of Object.entries(e?.misreads ?? {})) if (m && ["mood", "intent", "toward"].includes(m.kind)) add({ id: `misread|${key}|${who}|${m.kind}|${m.value}`, kind: "misread", key, name: nameOf(key, e.name), character: who, misread: m });
    }
    for (const x of record?.told ?? []) if (x.kind === "canon") add({ id: `canon|${x.id}`, kind: "canon", key: x.key, name: nameOf(x.key, x.name), line: x.lines.join(" "), at: x.at, session: x.session });
    const order = Object.fromEntries(L.CHECK_KINDS.map((k, i) => [k, i]));
    return issues.sort((a, b) => order[a.kind] - order[b.kind] || String(a.name).localeCompare(String(b.name)));
  };
  /**
   * The check window, one issue at a time side by side (0.191.0). `at` the issue shown; `charName(key)`;
   * `pageNow(issue)` the page's words for a drift. Buttons carry data-action and the issue's id.
   */
  L.loreCheckHtml = (issues = [], { at = 0, reading = false, charName = (k) => k, pageNow = () => "", t = (k) => k } = {}) => {
    const e = (x) => (typeof L.escape === "function" ? L.escape(String(x ?? "")) : String(x ?? ""));
    if (reading) return `<div class="lk-check"><p class="lk-muted">${e(t("LOREKEEPER.LoreCheck.Reading"))}</p></div>`;
    if (!issues.length) return `<div class="lk-check"><p class="lk-check-none">${e(t("LOREKEEPER.LoreCheck.None"))}</p></div>`;
    const i = Math.max(0, Math.min(at, issues.length - 1)), x = issues[i];
    const when = (s, who) => [s ? t("LOREKEEPER.LoreCheck.Session", { n: s }) : "", who ? t("LOREKEEPER.LoreCheck.To", { who }) : ""].filter(Boolean).join(" · ");
    const box = (head, body) => `<div class="lk-check-side"><div class="lk-check-when">${e(head)}</div><div class="lk-check-said">${e(body)}</div></div>`;
    const btn = (action, label, extra = "", main = false) => `<button type="button" class="lk-check-btn${main ? " lk-check-main" : ""}" data-action="${action}" data-id="${e(x.id)}"${extra}>${e(label)}</button>`;
    const word = (m) => (m.kind === "mood" ? t(`LOREKEEPER.Mood.Word.${m.value}`) : m.kind === "intent" ? t(`LOREKEEPER.Intent.Name.${m.value}`) : t(`LOREKEEPER.LoreCheck.Toward.${m.value}`));
    let what = "", sides = "", acts = "";
    if (x.kind === "twice") {
      what = t(`LOREKEEPER.LoreCheck.Detail.${x.detail}`);
      sides = box(when(x.a.session, x.a.byName), x.a.value) + box(when(x.b.session, x.b.byName), x.b.value);
      acts = btn("checkKeepA", t("LOREKEEPER.LoreCheck.KeepLeft"), "", true) + btn("checkKeepB", t("LOREKEEPER.LoreCheck.KeepRight")) + btn("checkSettle", t("LOREKEEPER.LoreCheck.Both"));
    } else if (x.kind === "misread") {
      const who = charName(x.character) || t("LOREKEEPER.ToldTonight.Someone");
      what = t("LOREKEEPER.LoreCheck.MisreadWhat", { who });
      sides = box(t("LOREKEEPER.LoreCheck.Believes", { who }), word(x.misread)) + box(t("LOREKEEPER.LoreCheck.IsSo"), t("LOREKEEPER.LoreCheck.NotSo"));
      acts = btn("checkTruth", t("LOREKEEPER.LoreCheck.TellTruth", { who }), "", true) + btn("checkSettle", t("LOREKEEPER.LoreCheck.Leave"));
    } else if (x.kind === "drift") {
      what = t("LOREKEEPER.LoreCheck.DriftWhat");
      sides = box(t("LOREKEEPER.LoreCheck.Heard", { when: when(x.session, "") || t("LOREKEEPER.LoreCheck.Before") }), x.line) + box(t("LOREKEEPER.LoreCheck.PageNow"), pageNow(x) || t("LOREKEEPER.LoreCheck.PageEmpty"));
      acts = btn("checkOpen", t("LOREKEEPER.LoreCheck.OpenPage"), ` data-key="${e(x.key)}"`, true) + btn("checkSettle", t("LOREKEEPER.LoreCheck.PageRight"));
    } else {
      what = t("LOREKEEPER.LoreCheck.CanonWhat");
      sides = box(t("LOREKEEPER.LoreCheck.SaidAt", { when: when(x.session, "") || t("LOREKEEPER.LoreCheck.Before") }), x.line);
      acts = btn("checkSettle", t("LOREKEEPER.LoreCheck.Fine"), "", true) + btn("checkOpen", t("LOREKEEPER.LoreCheck.OpenPage"), ` data-key="${e(x.key)}"`);
    }
    const nav = `<button type="button" class="lk-check-btn" data-action="checkPrev"${i === 0 ? " disabled" : ""}>${e(t("LOREKEEPER.LoreCheck.Prev"))}</button><button type="button" class="lk-check-btn" data-action="checkNext"${i >= issues.length - 1 ? " disabled" : ""}>${e(t("LOREKEEPER.LoreCheck.Next"))}</button>`;
    return `<div class="lk-check"><div class="lk-check-top"><span class="lk-check-kind lk-check-${e(x.kind)}">${e(t(`LOREKEEPER.LoreCheck.Kind.${x.kind}`))}</span><span class="lk-check-count">${e(t("LOREKEEPER.LoreCheck.Of", { n: i + 1, of: issues.length }))}</span></div>`
      + `<p class="lk-check-who"><b>${e(x.name)}</b> <span class="lk-muted">· ${e(what)}</span></p><div class="lk-check-pair${x.kind === "canon" ? " one" : ""}">${sides}</div>`
      + `<div class="lk-check-acts">${acts}${nav}</div>${x.kind === "twice" ? `<p class="lk-muted lk-check-note">${e(t("LOREKEEPER.LoreCheck.KeepNote", { name: x.name }))}</p>` : ""}</div>`;
  };
  /** The record with an issue settled (it no longer shows); `keep` for a twice issue fixes that detail as the face's for good. */
  L.settleCheck = (record, issue, { keep = null } = {}) => {
    const next = clone(record);
    next.checkSettled = [...new Set([...(next.checkSettled ?? []), issue.id])].slice(-2000);
    if (issue.kind === "twice" && keep && next.subjects?.[issue.key]) next.subjects[issue.key].aspectsKept = { ...(next.subjects[issue.key].aspectsKept ?? {}), [issue.detail]: keep };
    if (issue.kind === "misread" && keep === "clear" && next.subjects?.[issue.key]?.misreads) {
      delete next.subjects[issue.key].misreads[issue.character];
      if (!Object.keys(next.subjects[issue.key].misreads).length) delete next.subjects[issue.key].misreads;
    }
    return next;
  };

  /**
   * Plain tokens keep what was told (pick 7): a token with no face of its own, read once, keeps its details by its scene and
   * its name, so the same name in the same place next session is told the same; only while that name is one token there.
   */
  L.plainToldKey = (sceneId, name) => (sceneId && String(name ?? "").trim() ? `${sceneId}|${L.normName(name)}` : null);
  L.stampPlainTold = (record, key, aspects) => {
    if (!key || !aspects) return record;
    const next = clone(record);
    next.plainTold = { ...(next.plainTold ?? {}), [key]: aspects };
    const keys = Object.keys(next.plainTold);
    if (keys.length > 1500) for (const k of keys.slice(0, keys.length - 1500)) delete next.plainTold[k];
    return next;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/record.js");
