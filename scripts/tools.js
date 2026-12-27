globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The table tools, pure: the record's export and import (remap onto this
// world's actors, merge), the self-check, the session recap, timeline pages
// and the players' gallery. tools-world.js does the world side.
(() => {
  const L = globalThis.Lorekeeper;
  const clone = (o) => structuredClone(o);
  const esc = (s) => L.escape(s);
  const timeOf = (at) => { const n = Date.parse(at ?? ""); return Number.isFinite(n) ? n : 0; };

  // ---- export and import ----
  L.exportRecord = (record, { version = "", at = new Date().toISOString() } = {}) => ({ module: L.ID, version, exportedAt: at, record: clone(record) });

  /** An export file read back, or null when it is not one of ours. */
  L.readExport = (text) => {
    let data;
    try { data = JSON.parse(String(text ?? "")); } catch { return null; }
    if (!data || data.module !== L.ID || !data.record || typeof data.record !== "object" || !data.record.subjects || typeof data.record.subjects !== "object" || Array.isArray(data.record.subjects)) return null;
    return { version: String(data.version ?? ""), exportedAt: data.exportedAt ?? null, record: data.record };
  };

  const realName = (e) => e?.mask?.realName || e?.name || "";
  /**
   * An imported record onto this world: every Actor key moves to the actor
   * of that name here, or becomes a name key; ties follow; the stamps of
   * fights, asks and size-ups from the other world are dropped.
   */
  L.remapRecord = (record, actors) => {
    const npcs = (actors ?? []).filter((a) => a?.id && (L.isNpcActor ? L.isNpcActor(a) : a.type !== "character"));
    const byName = new Map(npcs.map((a) => [L.normName(a.name), a]));
    const map = new Map();
    const next = { ...clone(record), subjects: {} };
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      let to = key;
      if (key.startsWith("Actor.")) {
        const hit = byName.get(L.normName(realName(e))) ?? byName.get(L.normName(e.name));
        to = hit ? `Actor.${hit.id}` : `Name.${L.slug(realName(e))}`;
      }
      map.set(key, to);
      const moved = clone(e);
      delete moved.read; delete moved.asked; delete moved.sizedUp;
      if (next.subjects[to]) continue;
      next.subjects[to] = moved;
    }
    const tie = (x) => { const a = map.get(x.a), b = map.get(x.b); if (!a || !b || a === b) return null; return a < b ? { ...x, a, b } : { ...x, a: b, b: a }; };
    next.ties = (record?.ties ?? []).map(tie).filter(Boolean);
    next.tiesDismissed = (record?.tiesDismissed ?? []).map((x) => (typeof x === "string" ? x : tie(x))).filter(Boolean);
    return next;
  };

  const tieId = (x) => `${x.a}|${x.b}|${x.kind ?? "bond"}|${L.normName(x.label ?? "")}`;
  /** This world's record with the import folded in: nothing of ours overwritten, gaps filled, lines and ties unioned. */
  L.mergeRecords = (mine, theirs) => {
    const out = clone(mine ?? L.emptyRecord());
    out.subjects ??= {};
    out.ties ??= [];
    // A face known here under one key and arriving under another (an actor gone, a name entry made) is the same face.
    const byReal = new Map(Object.entries(out.subjects).map(([k, e]) => [L.normName(realName(e)), k]));
    const keyFor = (key, e) => (out.subjects[key] ? key : (byReal.get(L.normName(realName(e))) ?? key));
    const moved = new Map();
    for (const [key, e] of Object.entries(theirs?.subjects ?? {})) {
      const into = keyFor(key, e);
      if (into !== key) moved.set(key, into);
      const cur = out.subjects[into];
      if (!cur) { out.subjects[into] = clone(e); byReal.set(L.normName(realName(e)), into); continue; }
      if (!cur.chapter && !cur.chapterSet && e.chapter) cur.chapter = e.chapter;
      if (!cur.quote && e.quote) cur.quote = e.quote;
      const quotes = [...new Set([...L.quotesOf(cur), ...L.quotesOf(e)])];
      if (quotes.length) { cur.quote = quotes[0]; cur.quotes = quotes.slice(1); }
      if (!cur.gmNote && e.gmNote) cur.gmNote = e.gmNote;
      if (!cur.sourceUuid && e.sourceUuid) cur.sourceUuid = e.sourceUuid;
      if (e.cast) L.markCast(cur);
      for (const band of L.BANDS) if (!cur.bands?.[band] && e.bands?.[band]) (cur.bands ??= {})[band] = clone(e.bands[band]);
      const seen = new Set((cur.befell ?? []).map((b) => `${b.at}|${b.text}`));
      for (const b of e.befell ?? []) if (!seen.has(`${b.at}|${b.text}`)) { (cur.befell ??= []).push(clone(b)); seen.add(`${b.at}|${b.text}`); }
      if ((cur.met?.count ?? 0) === 0 && (e.met?.count ?? 0) > 0) cur.met = clone(e.met);
      if (!cur.mask && e.mask) cur.mask = clone(e.mask);
      // What was read in them, seen of them and their factions join too (0.127.0, review).
      L.foldKept(cur, clone(e));
    }
    const have = new Set(out.ties.map(tieId));
    for (const raw of theirs?.ties ?? []) {
      const a = moved.get(raw.a) ?? raw.a, b = moved.get(raw.b) ?? raw.b;
      if (a === b) continue;
      const x = a < b ? { ...raw, a, b } : { ...raw, a: b, b: a };
      if (!have.has(tieId(x))) { out.ties.push(clone(x)); have.add(tieId(x)); }
    }
    return out;
  };

  // ---- the self-check ----
  /** The creatures on a scene the Lorekeeper has nothing on: no lore, and, for a person, no written profile either (out of a fight a person is read from the profile). */
  /** The people on a scene, one per face, NPCs only: the Scene tab's count before its rows are read. */
  L.countSceneFaces = (tokens = []) => new Set((tokens ?? []).filter((tk) => tk?.actor && L.isNpcActor(tk.actor)).map((tk) => L.faceKeyOf(tk.actor, tk.actorId ?? tk.actor.id))).size;

  /** Actors whose token is named for someone else in the record (Donavich's token reading "Ismark Kolyanovich"). */
  L.tokenNameMixups = (record, actors = [], { isCreature = () => false } = {}) => {
    const faceByName = new Map();
    for (const [key, e] of Object.entries(record?.subjects ?? {})) { if (e.extra) continue; for (const n of [e.mask?.realName || e.name, ...(e.aliases ?? [])]) { const k = L.normName(n); if (k && !faceByName.has(k)) faceByName.set(k, key); } }
    const out = [];
    for (const a of actors) {
      const tok = L.normName(a.tokenName ?? ""), own = L.normName(a.name ?? "");
      if (!tok || tok === own || own.startsWith(tok) || isCreature(a.tokenName)) continue;
      const other = faceByName.get(tok);
      if (other && other !== L.faceKeyOf(a)) out.push({ name: a.name, tokenName: a.tokenName });
    }
    return out;
  };

  L.unknownOnScene = (found = []) => found.filter((f) => !f.lore && !(f.kind === "People" && f.profile)).map((f) => f.name).sort((a, b) => a.localeCompare(b));

  /**
   * What the page loaded, against this build's own list (L.BUILD, 0.48.0). A file is missing when no
   * script on the page is it (a server on an older version's file list), broken when it is there but
   * never ran to its last line. The file running the check is surely loaded: when even it is not found,
   * the addresses could not be read, and nothing is judged from them.
   */
  L.installFacts = ({ build = null, reported = "", loaded = [], ran = () => true, self = null } = {}) => {
    const marker = `/modules/${L.ID}/`;
    const tails = (loaded ?? []).map((src) => { const s = String(src ?? ""); const at = s.indexOf(marker); return at < 0 ? null : s.slice(at + marker.length).split(/[?#]/)[0]; }).filter(Boolean);
    // 1.67.2: a zip from the kit build ships every script joined into scripts/bundle.js (one request, not seventy), so
    // when that file is on the page every file in the build is; each still marks itself in LK_RAN as it runs.
    const packed = tails.some((t) => t === "scripts/bundle.js" || t.endsWith("/scripts/bundle.js"));
    const onPage = (file) => packed || tails.some((tail) => tail === file || tail.endsWith(`/${file}`));
    const files = [...(build?.scripts ?? [])];
    const unreadable = !!self && !onPage(self);
    return {
      built: String(build?.version ?? ""), reported: String(reported ?? ""), files: files.length, unreadable,
      missing: unreadable ? [] : files.filter((f) => !onPage(f)),
      broken: unreadable ? [] : files.filter((f) => onPage(f) && !ran(f))
    };
  };
  /** "stale" (a restart owed), "broken" (an upload cut short) or null. Only Foundry's label being old is no trouble. */
  L.installTrouble = (install) => (!install || install.unreadable ? null : install.missing?.length ? "stale" : install.broken?.length ? "broken" : null);

  L.selfCheck = (facts = {}, { t = (k) => k } = {}) => {
    const lines = [];
    const warnings = [];
    const install = facts.install ?? null;
    if (install) {
      // The build's own list, never the server's (0.48.0): a server on an old file list counted itself complete.
      const trouble = L.installTrouble(install);
      if (install.unreadable) lines.push(t("LOREKEEPER.Check.Version", { version: install.built }), t("LOREKEEPER.Check.InstallUnread"));
      else if (trouble === "stale") { lines.push(t("LOREKEEPER.Check.Version", { version: install.built })); warnings.push(t("LOREKEEPER.Check.InstallStaleHost", { reported: install.reported, built: install.built, count: install.missing.length, names: install.missing.join(", ") })); }
      else if (trouble === "broken") { lines.push(t("LOREKEEPER.Check.Version", { version: install.built })); warnings.push(t("LOREKEEPER.Check.InstallBroken", { count: install.broken.length, names: install.broken.join(", ") })); }
      else {
        lines.push(t("LOREKEEPER.Check.InstallFine", { version: install.built, count: install.files }));
        if (install.reported && install.reported !== install.built) lines.push(t("LOREKEEPER.Check.InstallLag", { built: install.built, reported: install.reported }));
      }
    } else {
      lines.push(t("LOREKEEPER.Check.Version", { version: facts.version ?? "?" }));
      lines.push(t("LOREKEEPER.Check.Scripts", { loaded: facts.scripts ?? 0, expected: facts.scriptsExpected ?? 0 }));
      if ((facts.scripts ?? 0) < (facts.scriptsExpected ?? 0)) warnings.push(t("LOREKEEPER.Check.ScriptsMissing", { loaded: facts.scripts ?? 0, expected: facts.scriptsExpected ?? 0 }));
    }
    // No sources: the warning below says so, with no empty list (0.90.0).
    if ((facts.sources ?? []).length) lines.push(t("LOREKEEPER.Check.Sources", { count: facts.sources.length, names: facts.sources.join(", ") }));
    // Looked for again at every Gamemaster login while none are found (0.48.0), and ticked in the Settings tab's Lore sources (0.49.0).
    if (!(facts.sources ?? []).length) warnings.push(t("LOREKEEPER.Check.NoSourcesPick"));
    lines.push(t("LOREKEEPER.Check.Faces", { faces: facts.faces ?? 0, complete: facts.profilesComplete ?? 0, profiles: facts.profiles ?? 0 }));
    if (facts.voice) {
      lines.push(t("LOREKEEPER.Check.Book", { voice: facts.voice, size: facts.bookSize ?? 0 }));
      if (!facts.bookLoaded) warnings.push(t("LOREKEEPER.Check.BookMissing", { voice: facts.voice }));
    } else lines.push(t("LOREKEEPER.Check.BookOff"));
    // 0.127.0 (review): the companion module installed but off, or too old for its people's lore, is something to fix, never a green line beside "All is well".
    // Not installed at all is the GM's choice, so it stays the plain line it was.
    if (facts.examples) {
      const { title, on, version, installed } = facts.examples;
      if (!on && installed === false) lines.push(t("LOREKEEPER.Check.ExamplesOff", { title }));
      else if (!on) warnings.push(t("LOREKEEPER.Check.ExamplesOffWarn", { title }));
      else {
        lines.push(t("LOREKEEPER.Check.ExamplesOn", { title }));
        if (version && L.compareVersions(version, L.EXAMPLES_LORE ?? "1.4.0") < 0) warnings.push(t("LOREKEEPER.Check.ExamplesOld", { title, version, needed: L.EXAMPLES_LORE ?? "1.4.0" }));
      }
    }
    // 0.127.0 (review): the companion module on while the sources name no one campaign, so none of it is read; the world's own name may say which.
    if (facts.examplesUnused) warnings.push(facts.examplesUnused.guess ? t("LOREKEEPER.Check.ExamplesUnusedGuess", { title: facts.examplesUnused.guess }) : t("LOREKEEPER.Check.ExamplesUnused"));
    lines.push(t(facts.midi ? "LOREKEEPER.Check.Midi" : "LOREKEEPER.Check.NoMidi"));
    // midi-qol is optional (0.90.0, sharing the module): its absence is a line, never a thing to fix.
    lines.push(t("LOREKEEPER.Check.GMs", { count: facts.gms ?? 0 }));
    if ((facts.gms ?? 0) >= 2) warnings.push(t("LOREKEEPER.Check.TwoGMs", { count: facts.gms }));
    lines.push(t("LOREKEEPER.Check.Record", { version: facts.record ?? "?" }));
    if (Number.isFinite(facts.recordBytes)) lines.push(t("LOREKEEPER.Check.Size", { kb: Math.round(facts.recordBytes / 1024) }));
    if (typeof facts.currentChapter === "string") {
      // 1.15.0 (C5): a chapter follows the scene unless pinned, so none set is no longer a warning.
      if (facts.currentChapter) lines.push(t(facts.chapterPinned === false ? "LOREKEEPER.ChapterFollow.CheckScene" : "LOREKEEPER.Check.Chapter", { chapter: facts.currentChapter }));
      else if ((facts.faces ?? 0) > 0) lines.push(t("LOREKEEPER.ChapterFollow.CheckNone"));
    }
    // Long aliases from before 0.101.0 on faces still masked (0.102.0): Is it working? offers to switch them to letters.
    if (facts.oldAliases) warnings.push(t("LOREKEEPER.Check.OldAliases", { n: facts.oldAliases }));
    for (const m of facts.tokenMixups ?? []) warnings.push(t("LOREKEEPER.Check.TokenMixup", { name: m.name, token: m.tokenName }));
    if (Array.isArray(facts.unknownHere)) {
      if (facts.unknownHere.length) warnings.push(t("LOREKEEPER.Check.UnknownHere", { list: facts.unknownHere.join(", ") }));
      else lines.push(t("LOREKEEPER.Check.AllKnownHere"));
    }
    lines.push(t(facts.playersWeb ? "LOREKEEPER.Check.WebOn" : "LOREKEEPER.Check.WebOff"));
    return { lines, warnings, well: warnings.length === 0, oldAliases: facts.oldAliases ?? 0 };
  };

  // ---- the session recap ----
  /** What befell since a moment, by face, newest first, in the players' terms. */
  L.recapModel = (record, { since = null, t = (k) => k, dateMode = null } = {}) => {
    const floor = since ? timeOf(since) : 0;
    const dates = L.dateCtx(record, { t, mode: dateMode });
    // Read as The Lore reads it (0.50.0): the whole party rather than every name, no map code. The date stays: a recap line has no date in front.
    const roster = L.partyRoster(record);
    const places = L.placesOf(record, t);
    const faces = [];
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      // Who has a page in The Lore has a place in the recap, which can be posted into it (review, 0.50.0).
      if (e.extra || !(typeof L.inTheLore === "function" ? L.inTheLore(record, key) : L.isPlayerVisible(e))) continue;
      const befellAt = new Set((e.befell ?? []).map((b) => b.at).filter(Boolean));
      const meetingAt = (at) => (e.met?.meetings ?? []).find((m) => m.at === at) ?? null;
      const read = (text, stamp, meeting) => L.befellText(L.dateText(text, stamp, dates), { meeting, roster, places, t });
      const items = [];
      for (const m of e.met?.meetings ?? []) if (!befellAt.has(m.at) && timeOf(m.at) >= floor) items.push({ at: m.at, text: read(L.meetingLine(m, t), m, m), meeting: true });
      // A line from the GM's notes only once the players know everyone it names, none masked, as The Lore and the Timeline have it (0.127.0, review).
      for (const b of e.befell ?? []) if (timeOf(b.at) >= floor && (!b.session || (typeof L.notesLineShown === "function" && L.notesLineShown(record, b.faces ?? [key])))) items.push({ at: b.at, text: read(String(b.text ?? ""), b, meetingAt(b.at)), meeting: !!meetingAt(b.at) });
      // A standing that moved since the moment is news too.
      if (e.standingAt && timeOf(e.standingAt) >= floor && (e.met?.count ?? 0) > 0) items.push({ at: e.standingAt, text: t("LOREKEEPER.Recap.Standing", { name: e.name, standing: t(`LOREKEEPER.StandingLow.${L.standingWord(L.standingOf(e))}`) }) });
      if (!items.length) continue;
      items.sort((a, b) => timeOf(a.at) - timeOf(b.at));
      faces.push({ key, name: e.name, img: e.img || L.SILHOUETTE, items, latest: items.at(-1).at });
    }
    faces.sort((a, b) => timeOf(b.latest) - timeOf(a.latest) || a.name.localeCompare(b.name));
    // 1.36.1 (a night's rehearsal: a dream line twice, a line naming two faces under both, one face's line three times): each line
    // once. Within a face, the same words once (meetings the same day at the same place read alike). Across faces, a line that is
    // not a meeting's (a dream, a table's tale, a GM's line naming several) only under the first face it is told of; a meeting's
    // line stays under each face, since it tells that face was there.
    const norm = (x) => L.normName(String(x ?? "").replace(/[.!?]+$/, ""));
    const told = new Set();
    for (const f of faces) {
      const mine = new Set();
      f.lines = f.items.filter((i) => {
        const k = norm(i.text);
        if (!k || mine.has(k) || (!i.meeting && told.has(k))) return false;
        mine.add(k);
        if (!i.meeting) told.add(k);
        return true;
      }).map((i) => i.text);
      delete f.items;
    }
    const kept = faces.filter((f) => f.lines.length);
    // 1.33.0: what happened on the tables, all but what is told above under a face it named. 1.36.1: and each once.
    const onFaces = L.tableIdsOnFaces?.(record) ?? new Set();
    const shown = new Set(kept.flatMap((f) => f.lines.map(norm)));
    const tables = (L.tableTalesIn?.(record, { since: floor }) ?? []).filter((x) => !onFaces.has(x.id)).map((x) => L.tableTaleLine(x, t))
      .filter((l) => { const k = norm(l); if (!k || shown.has(k)) return false; shown.add(k); return true; });
    return { faces: kept, tables, count: kept.reduce((n, f) => n + f.lines.length, 0) + tables.length, since };
  };
  L.recapHtml = (model, { t = (k) => k, title = "", cliff = null } = {}) => {
    const parts = [`<div class="lk-recap"><h2>${esc(title || t("LOREKEEPER.Recap.Title"))}</h2>`];
    // 1.8.0 (S6): where things stood at the last session's end opens Previously.
    if (cliff?.text && L.cliffHtml) parts.push(L.cliffHtml(cliff, { t }));
    if (!model?.faces?.length && !model?.tables?.length) parts.push(`<p>${esc(t("LOREKEEPER.Recap.Empty"))}</p>`);
    for (const f of model?.faces ?? []) parts.push(`<h3>${esc(f.name)}</h3><ul>${f.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`);
    if (model?.tables?.length) parts.push(`<h3>${esc(t("LOREKEEPER.Recap.Tables"))}</h3><ul>${model.tables.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`);
    parts.push("</div>");
    return parts.join("");
  };

  // ---- timeline pages ----
  L.timelinePage = (rows, { page = 0, size = 100 } = {}) => {
    const n = rows?.length ?? 0;
    const pages = Math.max(1, Math.ceil(n / Math.max(1, size)));
    const p = Math.min(Math.max(0, Number(page) || 0), pages - 1);
    const from = p * size;
    return { rows: (rows ?? []).slice(from, from + size), page: p, pages, hasOlder: p < pages - 1, hasNewer: p > 0, from: n ? from + 1 : 0, to: Math.min(n, from + size), total: n };
  };
  L.timelineHtml = (rows, { t = (k) => k, title = "", chapter = "", dates = null } = {}) => {
    const ctx = dates ?? L.currentDates?.(t) ?? null;
    const parts = [`<div class="lk-timeline-page"><h2>${esc(title || t("LOREKEEPER.Timeline.Title"))}</h2>`];
    if (chapter) parts.push(`<p><em>${esc(chapter)}</em></p>`);
    parts.push("<ul>");
    for (const r of rows ?? []) parts.push(`<li><strong>${esc(L.dateWords(r, ctx))}</strong> ${esc(r.name)}: ${esc(L.dateText(r.text, r, ctx))}</li>`);
    parts.push("</ul></div>");
    return parts.join("");
  };

  // ---- pruning ----
  /** Every face's What befell beyond the kept count folded into one dated summary line, oldest first. */
  L.pruneBefell = (record, { keep = 30, t = (k) => k } = {}) => {
    const next = clone(record);
    const folded = [];
    for (const [key, e] of Object.entries(next?.subjects ?? {})) {
      const lines = [...(e.befell ?? [])].sort((a, b) => timeOf(a.at) - timeOf(b.at));
      if (lines.length <= keep) continue;
      const old = lines.slice(0, lines.length - keep);
      const first = old[0], last = old.at(-1);
      const date = (b) => b.gameDate || (b.at ? new Date(b.at).toLocaleDateString() : "");
      const summary = { text: t("LOREKEEPER.Prune.Summary", { count: old.length, from: date(first), to: date(last) }), at: last.at ?? null, gameDate: last.gameDate ?? null, by: null, pruned: true };
      e.befell = [summary, ...lines.slice(old.length)];
      folded.push({ key, name: e.mask?.realName || e.name, count: old.length });
    }
    return { record: next, folded };
  };
  L.recordSize = (record) => { try { return new TextEncoder().encode(JSON.stringify(record ?? {})).length; } catch { return JSON.stringify(record ?? {}).length; } };

  // ---- the session end ----
  L.SESSION_END_STEPS = Object.freeze(["recap", "timeline", "export", "check"]);

  // ---- the compendium ----
  L.packId = (worldName) => `lorekeeper-${L.slug(worldName) || "world"}`;
  /** Which journals go into the pack, and which earlier copy (by name) each replaces. */
  L.compendiumPlan = ({ lore = null, dramatis = null, existing = [] } = {}) => {
    const copy = [];
    for (const source of [lore, dramatis]) {
      if (!source?.id) continue;
      const prior = (existing ?? []).find((e) => e.name === source.name);
      copy.push({ source, replaces: prior?._id ?? prior?.id ?? null });
    }
    return { copy };
  };

  // ---- the gallery ----
  /** The faces a viewer may see, newest meeting first, unmet last by name. */
  L.galleryModel = (record, { isGM = false, t = (k) => k, viewerId = null } = {}) => {
    const faces = [];
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      if (e.extra) continue;
      if (!isGM && !(L.mayView ? L.mayView(e, viewerId) : L.isPlayerVisible(e))) continue;
      const img = (isGM ? (e.mask?.realImg || e.img) : e.img) || L.SILHOUETTE;
      const name = isGM ? (e.mask?.realName || e.name) : e.name;
      const last = e.met?.last?.at ?? e.met?.first?.at ?? e.befell?.at(-1)?.at ?? null;
      faces.push({ key, name, img, masked: !!e.mask?.masked, met: e.met?.count ?? 0, last, firstAt: e.met?.first?.at ?? null, line: (e.met?.count ?? 0) ? t(e.met.count === 1 ? "LOREKEEPER.Web.MetOnce" : "LOREKEEPER.Web.MetTimes", { count: e.met.count }) : t("LOREKEEPER.Gallery.HeardGroup") });
    }
    faces.sort((a, b) => (timeOf(b.last) - timeOf(a.last)) || a.name.localeCompare(b.name));
    return { faces, count: faces.length };
  };
  /** Whether a moment came after a mark; with no mark nothing is new, so a first look lights nothing up (0.155.0). */
  L.storyIsNew = (at, since) => { const when = Date.parse(at ?? ""); return !!since && Number.isFinite(when) && when > since; };
  /**
   * The gallery in order (0.155.0): faces new since the last session first, then the places
   * the Web's own list has them in, so a player's gallery says no more than their Web does; anyone it does not list last.
   */
  L.galleryGroups = (faces, places = [], { since = null, t = (k) => k } = {}) => {
    const byKey = new Map((faces ?? []).map((f) => [f.key, f])), used = new Set(), groups = [];
    const take = (list) => list.filter((f) => f && !used.has(f.key) && used.add(f.key));
    const fresh = since ? take((faces ?? []).filter((f) => L.storyIsNew(f.firstAt, since))) : [];
    if (fresh.length) groups.push({ label: t("LOREKEEPER.Web.New"), isNew: true, faces: fresh.map((f) => ({ ...f, fresh: true })) });
    for (const g of places) { const list = take((g.people ?? []).map((p) => byKey.get(p.key))); if (list.length) groups.push({ label: g.label, faces: list }); }
    const rest = take(faces ?? []);
    if (rest.length) groups.push({ label: t("LOREKEEPER.Gallery.HeardGroup"), faces: rest });
    return groups;
  };

  // ---- What's new (0.58.0): what changed since the version last run in this world, from
  // data/whats-new.json, newest first. Each change says where it is ("show") and which run of Run them all checks it. ----
  /** Two versions compared part by part as numbers: 0.58.0 is after 0.9.0. Nothing ("") is before everything. */
  L.compareVersions = (a, b) => {
    const pa = String(a ?? "").split(".").map((x) => Number.parseInt(x, 10) || 0), pb = String(b ?? "").split(".").map((x) => Number.parseInt(x, 10) || 0);
    if (!String(a ?? "").trim() || !String(b ?? "").trim()) return (String(a ?? "").trim() ? 1 : 0) - (String(b ?? "").trim() ? 1 : 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] ?? 0) - (pb[i] ?? 0); if (d) return d; }
    return 0;
  };
  /** Where a change's "Show me" can take the GM. */
  L.WHATS_NEW_SHOWS = Object.freeze(["factions", "ties", "rehearsal", "web", "settings", "faces", "scene", "lore", "timeline", "start", "aliases", "session", "tables", "sizeUpVoices", "voiceLines", "factionChart", "startHere"]);
  /** The versions after `since` (the book's floor when never run) up to `current`, newest first, each change with a lasting id. */
  L.whatsNewSince = (book, { since = "", current = "" } = {}) => {
    const from = String(since ?? "").trim() || book?.floor || "";
    return (book?.versions ?? []).filter((v) => L.compareVersions(v.version, from) > 0 && L.compareVersions(v.version, current) <= 0)
      .sort((a, b) => L.compareVersions(b.version, a.version))
      // Each change's own id from the book (review: an index moved every tick when a change was added).
      .map((v) => ({ version: v.version, items: (v.items ?? []).map((x, i) => ({ id: `${v.version}#${x.id ?? i}`, text: String(x.text ?? ""), show: x.show ?? null, group: x.group ?? null, setting: x.setting ?? null, run: x.run ?? null })) }));
  };
  /** How many of these changes a run of Run them all checks. */
  L.whatsNewRehearsed = (versions) => (versions ?? []).flatMap((v) => v.items ?? []).filter((x) => x.run).length;
  // ---- Getting started (0.59.0): for a world new to the Lorekeeper. ----
  /** A world new to the Lorekeeper: nothing kept, no mark of play, no persona on any token, What's new never shown. */
  L.isFreshWorld = ({ record = null, personaTokens = 0, seen = "" } = {}) =>
    !Object.keys(record?.subjects ?? {}).length && !(record?.playStamps ?? []).length && !personaTokens && !String(seen ?? "").trim();
  /**
   * A new world's likely lore (item 6): its biggest folders and loose journals of text pages, never the Lorekeeper's own,
   * largest first, at most eight. `folders` and `journals` carry their text-page counts (`pages`), `own` for the module's.
   */
  L.sourceCandidates = ({ folders = [], journals = [] } = {}) => {
    const MIN = 3;
    const big = (folders ?? []).filter((f) => !f.own && (f.pages ?? 0) >= MIN);
    const ids = new Set(big.map((f) => f.id));
    // A folder inside one offered goes before the list is cut (review: a book's arcs crowded out every other folder).
    const fs = big.filter((f) => !(f.ancestors ?? []).some((a) => ids.has(a))).map((f) => ({ type: "folder", id: f.id, name: f.name, pages: f.pages }));
    const js = (journals ?? []).filter((j) => !j.own && !j.folder && (j.pages ?? 0) >= MIN).map((j) => ({ type: "journal", id: j.id, name: j.name, pages: j.pages }));
    return [...fs, ...js].sort((a, b) => b.pages - a.pages || String(a.name).localeCompare(String(b.name))).slice(0, 8);
  };
  /** A page of the guide (0.60.0): its words, its example (a page as written, or a text in a box), what follows. */
  L.guidePageHtml = (page) => {
    const ex = page?.example;
    const shown = !ex ? "" : ex.html ? `<div class="lk-guide-example">${ex.html}</div>` : `<pre class="lk-guide-example">${L.escape(ex.text ?? "")}</pre>`;
    return `${page?.html ?? ""}${shown}${page?.after ?? ""}`;
  };
  /** Getting started's steps : four questions, then done. */
  L.GETTING_STARTED_STEPS = Object.freeze(["campaign", "sources", "voice", "look", "personas", "done"]);
  /**
   * One step of Getting started: its choices, each marked as chosen from the world's settings (the campaign the folders
   * name; the folders already ticked, else the largest offered; the voice; personas on or off).
   */
  L.gettingStartedModel = ({ step = "campaign", packs = [], detected = null, sources = [], candidates = [], voices = [], settings = {}, examples = true, style = false } = {}) => {
    const at = Math.max(0, L.GETTING_STARTED_STEPS.indexOf(step));
    const model = { step: L.GETTING_STARTED_STEPS[at], index: at + 1, total: L.GETTING_STARTED_STEPS.length - 1, multi: false, choices: [] };
    if (model.step === "campaign") {
      const set = settings.campaign ?? "auto";
      const chosen = set === "none" || packs.some((p) => p.id === set) ? set : (detected ?? "none");
      model.style = !!style;
      // A book whose profiles are the examples module's says so while that module is off (0.90.0).
      model.choices = [...packs.map((p) => ({ value: p.id, label: p.title, found: p.id === detected, on: chosen === p.id, needsExamples: !examples && L.isExamplesFile?.(p.profiles) })), { value: "none", label: null, own: true, on: chosen === "none" }];
    } else if (model.step === "sources") {
      const ticked = new Set((sources ?? []).map((s) => `${s.type}:${s.id}`));
      model.multi = true;
      model.choices = (candidates ?? []).map((c, i) => ({ value: `${c.type}:${c.id}`, label: c.name, pages: c.pages, on: ticked.size ? ticked.has(`${c.type}:${c.id}`) : i === 0 }));
    } else if (model.step === "voice") {
      model.choices = (voices ?? []).map((v) => ({ value: v.id, label: v.label, on: (settings.monsterVoice ?? "auto") === v.id }));
    } else if (model.step === "look") {
      // The table colour (window frame), the one in force chosen; without frame.js, the four looks as tiles (0.104.0).
      if (L.TABLE_COLOURS) {
        const id = L.TABLE_COLOURS[settings.tableColour] || settings.tableColour === "own" ? settings.tableColour : settings.tableSuggested ?? "sea";
        model.table = true; model.own = settings.tableColourOwn ?? {};
        model.choices = Object.keys(L.TABLE_COLOURS).map((x) => ({ value: x, on: id === x }));
      } else {
        const preset = L.lookOf ? L.lookOf(settings.look ?? {}).preset : "saga";
        model.choices = Object.keys(L.LOOK_PRESETS ?? { saga: 1 }).map((id) => ({ value: id, on: preset === id }));
      }
    } else if (model.step === "personas") {
      model.choices = [{ value: "on", on: settings.personas !== false }, { value: "off", on: settings.personas === false }];
    }
    return model;
  };
  // What each voice sounds like (0.102.0, found in a blank world: the names alone told a new GM nothing). A voice of the GM's own has none.
  const VOICE_HINT = { auto: "LOREKEEPER.GettingStarted.VoiceHint.auto", sage: "LOREKEEPER.GettingStarted.VoiceHint.sage", skald: "LOREKEEPER.GettingStarted.VoiceHint.skald",
    vanrichten: "LOREKEEPER.GettingStarted.VoiceHint.vanrichten", off: "LOREKEEPER.GettingStarted.VoiceHint.off" };
  // 1.74.2: without the companion module the first step asks for a style, not a published campaign.
  const STYLE_HINT = { raiders: "LOREKEEPER.Style.Hint.raiders", strahd: "LOREKEEPER.Style.Hint.strahd", vecna: "LOREKEEPER.Style.Hint.vecna" };
  /** Getting started drawn: where it is, the question and what players see, the choices, Back, Skip setup, Next (Run them all and Finish at the end). */
  L.gettingStartedHtml = (model, { t = (k) => k, style = !!model.style } = {}) => {
    const e = L.escape;
    const chips = L.GETTING_STARTED_STEPS.slice(0, -1).map((s, i) => `<span class="lk-gs-chip${i + 1 === model.index ? " on" : i + 1 < model.index ? " done" : ""}">${e(t(s === "campaign" && style ? "LOREKEEPER.Style.Step" : `LOREKEEPER.GettingStarted.StepName.${s}`))}</span>`).join("");
    const kind = model.multi ? "checkbox" : "radio";
    const note = (c) => (model.step === "campaign" ? (c.own ? t(model.style ? "LOREKEEPER.Style.OwnHint" : "LOREKEEPER.GettingStarted.OwnHint") : [model.style && STYLE_HINT[c.value] ? t(STYLE_HINT[c.value]) : "", c.found ? t("LOREKEEPER.GettingStarted.Found") : "", c.needsExamples ? t("LOREKEEPER.GettingStarted.NeedsExamples") : ""].filter(Boolean).join("; "))
      : model.step === "sources" ? t("LOREKEEPER.GettingStarted.Pages", { n: c.pages })
        : model.step === "personas" ? t(c.value === "on" ? "LOREKEEPER.GettingStarted.OnHint" : "LOREKEEPER.GettingStarted.OffHint")
          : model.step === "voice" && VOICE_HINT[c.value] ? t(VOICE_HINT[c.value]) : "");
    const label = (c) => (model.step === "campaign" && c.own ? t(model.style ? "LOREKEEPER.Style.Own" : "LOREKEEPER.GettingStarted.Own") : model.step === "personas" ? t(c.value === "on" ? "LOREKEEPER.GettingStarted.On" : "LOREKEEPER.GettingStarted.Off") : c.label);
    const choices = model.choices.map((c) => `<label class="lk-gs-choice${c.on ? " on" : ""}"><input type="${kind}" name="lk-gs" value="${e(c.value)}"${c.on ? " checked" : ""} /> <span><b>${e(label(c))}</b>${note(c) ? `<small>${e(note(c))}</small>` : ""}</span></label>`).join("");
    const done = model.step === "done";
    const body = done
      ? `<h3 class="lk-gs-q">${e(t("LOREKEEPER.GettingStarted.Done"))}</h3><p class="lk-muted">${e(t("LOREKEEPER.GettingStarted.DoneHint"))}</p>`
        // Where it lives (0.102.0, found in a blank world: All set never said where the card is).
        + `<p class="lk-gs-where"><i class="fa-solid fa-book-open-reader"></i> ${e(t("LOREKEEPER.GettingStarted.DoneWhere"))}</p>`
        // 0.134.0, the GM: the starting information says how to use each window.
        + `<p class="lk-gs-where"><i class="fa-solid fa-book-bookmark"></i> ${e(t("LOREKEEPER.GettingStarted.DoneGuideAll"))}</p>`
      : `<h3 class="lk-gs-q">${e(t(model.style ? "LOREKEEPER.Style.Q" : `LOREKEEPER.GettingStarted.Q.${model.step}`))}</h3><p class="lk-muted">${e(t(model.table ? "LOREKEEPER.GettingStarted.H.table" : model.style ? "LOREKEEPER.Style.H" : `LOREKEEPER.GettingStarted.H.${model.step}`))}</p>`
        + (model.step === "look" && model.table ? L.tableTilesHtml({ id: model.choices.find((c) => c.on)?.value ?? "sea", own: model.own, name: "lk-gs", t })
          : model.step === "look" && L.lookStartTilesHtml ? L.lookStartTilesHtml({ preset: model.choices.find((c) => c.on)?.value ?? "saga", t })
          : model.step === "sources" && !model.choices.length ? `<p class="lk-muted">${e(t("LOREKEEPER.GettingStarted.NoSources"))}</p>` : `<div class="lk-gs-choices">${choices}</div>`);
    const btn = (act, key, cls = "") => `<button type="button" data-lk-gs="${act}"${cls ? ` class="${cls}"` : ""}>${e(t(`LOREKEEPER.GettingStarted.${key}`))}</button>`;
    const nav = `${model.index > 1 ? btn("back", "Back") : ""}${done ? "" : btn("skip", "Skip")}<span class="lk-gs-gap"></span>${done ? btn("guide", "Guide") + btn("rehearse", "Rehearse") + btn("finish", "Finish", "lk-gs-go") : btn("next", "Next", "lk-gs-go")}`;
    return `<div class="lk-gs"><div class="lk-gs-steps">${chips}${done ? "" : `<span class="lk-muted lk-gs-of">${e(t("LOREKEEPER.GettingStarted.Step", { n: model.index, total: model.total }))}</span>`}</div>${body}<div class="lk-gs-nav">${nav}</div></div>`;
  };
  /** At a GM's login : open once per update, starting after the version this world last ran; never for a downgrade. */
  L.whatsNewPlan = ({ seen = "", current = "", floor = "" } = {}) => ({ open: L.compareVersions(current, seen) > 0, from: String(seen ?? "").trim() || floor });
  /** The runs of Run them all whose every step came back ok (the clear-up apart): their changes are ticked for the GM. */
  L.whatsNewRunsPassed = (results) => (L.REHEARSAL_RUNS ?? []).map((r) => r.id)
    .filter((id) => { const steps = Object.values(results?.[id] ?? {}); return steps.length > 0 && steps.every((v) => v?.status === "ok"); });
  /** The window's model: each version with how many of its changes are ticked, the chosen version's changes, the totals, where it starts. */
  L.whatsNewView = (versions, { ticks = [], selected = null, since = "", book = null, current = "" } = {}) => {
    const ticked = new Set(ticks ?? []);
    const list = versions ?? [];
    const sel = list.some((v) => v.version === selected) ? selected : list[0]?.version ?? null;
    const all = list.flatMap((v) => v.items ?? []);
    const from = String(since ?? "").trim() || book?.floor || "";
    // Where it starts is always offered, after a downgrade too (review).
    const choices = [...new Set([book?.floor, ...(book?.versions ?? []).map((v) => v.version), from].filter(Boolean))]
      .filter((v) => v === from || !current || L.compareVersions(v, current) < 0).sort((a, b) => L.compareVersions(a, b));
    return {
      versions: list.map((v) => ({ version: v.version, done: (v.items ?? []).filter((x) => ticked.has(x.id)).length, total: (v.items ?? []).length, on: v.version === sel })),
      selected: sel,
      items: (list.find((v) => v.version === sel)?.items ?? []).map((x) => ({ ...x, ticked: ticked.has(x.id) })),
      tried: all.filter((x) => ticked.has(x.id)).length, total: all.length, rehearsed: L.whatsNewRehearsed(list),
      since: from, sinceChoices: choices.map((v) => ({ version: v, selected: v === from }))
    };
  };
  /** The window drawn: Run them all first, the versions beside the chosen one's changes (a tick, Show me), then Since, how many tried, Done. */
  L.whatsNewHtml = (view, { t = (k) => k } = {}) => {
    const e = L.escape;
    const runs = view.rehearsed ? `<div class="lk-wn-runs"><span>${e(view.rehearsed === 1 ? t("LOREKEEPER.WhatsNew.RehearsedOne") : t("LOREKEEPER.WhatsNew.Rehearsed", { n: view.rehearsed }))}</span><button type="button" data-lk-wn="rehearse"><i class="fa-solid fa-list-check"></i> ${e(t("LOREKEEPER.WhatsNew.RunThem"))}</button></div>` : "";
    const side = view.versions.map((v) => `<button type="button" class="lk-wn-ver${v.on ? " on" : ""}" data-lk-wn="version" data-version="${e(v.version)}">${e(v.version)} <em>${e(t("LOREKEEPER.WhatsNew.Of", { n: v.done, total: v.total }))}</em></button>`).join("");
    const items = view.items.map((x) => `<div class="lk-wn-item${x.ticked ? " done" : ""}"><label><input type="checkbox" data-lk-wn="tick" data-id="${e(x.id)}"${x.ticked ? " checked" : ""} aria-label="${e(t("LOREKEEPER.WhatsNew.Tick"))}" /> <span>${e(x.text)}</span></label>${x.show ? `<button type="button" data-lk-wn="show" data-show="${e(x.show)}"${x.group ? ` data-group="${e(x.group)}"` : ""}${x.setting ? ` data-setting="${e(x.setting)}"` : ""}>${e(t("LOREKEEPER.WhatsNew.ShowMe"))}</button>` : ""}</div>`).join("");
    const body = view.versions.length
      ? `<div class="lk-wn-body"><nav class="lk-wn-side">${side}</nav><section class="lk-wn-main"><h3>${e(view.selected ?? "")}</h3>${items}</section></div>`
      : `<p class="lk-muted lk-wn-none">${e(t("LOREKEEPER.WhatsNew.Nothing", { version: view.since }))}</p>`;
    const since = `<label>${e(t("LOREKEEPER.WhatsNew.SincePick"))} <select data-lk-wn="since" aria-label="${e(t("LOREKEEPER.WhatsNew.SincePick"))}">${view.sinceChoices.map((c) => `<option value="${e(c.version)}"${c.selected ? " selected" : ""}>${e(c.version)}</option>`).join("")}</select></label>`;
    return `<div class="lk-wn">${view.versions.length ? runs : ""}${body}<footer class="lk-wn-foot">${since}<span class="lk-muted">${e(t("LOREKEEPER.WhatsNew.Tried", { n: view.tried, total: view.total }))}</span><button type="button" data-lk-wn="done">${e(t("LOREKEEPER.WhatsNew.Done"))}</button></footer></div>`;
  };
  /** A box's text back into paragraphs: split on blank lines, each trimmed, none empty (0.65.0, the words before a Tell). */
  L.paragraphsOf = (text) => String(text ?? "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

  // ---- Help on every window and guided tours (0.135.0) ----
  /**
   * Each Lorekeeper window by its title key: its page in the GM's guide ("page"), its page in the players' guide ("players",
   * only where one fits; any other window sends a player to "For players: start here"), and its tour for the GM and a player.
   * The card and the Web change with the tab or view they show (L.helpFor).
   */
  L.HELP_WINDOWS = Object.freeze({
    "LOREKEEPER.Title": { page: "The card", tour: "card" },
    "LOREKEEPER.Tables.Title": { page: "At the table" },
    "LOREKEEPER.Night.Glance": { page: "Scene at a glance", tour: "night" },
    "LOREKEEPER.Dossier.Title": { page: "Dossier", players: "For players: a dossier", tour: "dossier", playersTour: "playersDossier" },
    "LOREKEEPER.Gallery.Title": { page: "Faces" },
    "LOREKEEPER.CastBook.Title": { page: "The cast" },
    "LOREKEEPER.PlayCard.Title": { page: "The cast" },
    "LOREKEEPER.WhoKnows.Title": { page: "Who knows" },
    "LOREKEEPER.Slip.Title": { page: "What you learned", players: "For players: start here" },
    "LOREKEEPER.WriteLore.Write": { page: "Write lore" },
    "LOREKEEPER.Web.Title": { page: "The Web", players: "For players: your Lorekeeper window", tour: "web", playersTour: "playersHome" },
    "LOREKEEPER.Board.QuestionsTitle": { page: "Questions board", players: "For players: hunches and theories" },
    "LOREKEEPER.Board.Look": { page: "Board look" },
    "LOREKEEPER.Happened.Title": { page: "What happened", players: "For players: your Lorekeeper window" },
    "LOREKEEPER.Sessions.Title": { page: "Sessions" },
    "LOREKEEPER.Saga.Window": { page: "End the session", tour: "session" },
    "LOREKEEPER.Begin.Title": { page: "Begin tonight", tour: "session" },
    "LOREKEEPER.WrapUp.Title": { page: "The session, wrapped" },
    "LOREKEEPER.GettingStarted.Title": { page: "Getting started" },
    "LOREKEEPER.Gaps.Title": { page: "Fill in the gaps" },
    "LOREKEEPER.CatchUp.Title": { page: "Catch up" },
    "LOREKEEPER.TieDesk.Title": { page: "Ties" },
    // 1.28.0: the faction's page and the ties card on the map.
    "LOREKEEPER.FactionHome.Title": { page: "Factions" },
    "LOREKEEPER.MapTies.Title": { page: "The Web" },
    "LOREKEEPER.Review.Title": { page: "Ties and factions to look at" },
    "LOREKEEPER.Home.Title": { page: "Where the heroes are from" },
    "LOREKEEPER.Facts.Title": { page: "What each band reveals" },
    "LOREKEEPER.BandWords.Title": { page: "What the bands are called" },
    "LOREKEEPER.HeroLines.Title": { page: "Hero lines" },
    "LOREKEEPER.HeroLines.ImportTitle": { page: "Hero lines" },
    "LOREKEEPER.Spoiler.Title": { page: "Spoiler check", tour: "spoilers" },
    "LOREKEEPER.LoreCheck.Title": { page: "End the session" },
    "LOREKEEPER.Preview.Title": { page: "What each band reveals" },
    "LOREKEEPER.VoiceWriter.Title": { page: "Your voice" },
    "LOREKEEPER.ProseInstall.Title": { page: "Install a voice from prose" },
    "LOREKEEPER.SizeLib.Title": { page: "Size Up voices" },
    "LOREKEEPER.SizeLib.WriterTitle": { page: "Size Up voices" },
    "LOREKEEPER.VoiceLines.Title": { page: "Size Up lines" },
    "LOREKEEPER.Colours.Title": { page: "Your colours and screen" },
    "LOREKEEPER.Health.Title": { page: "Is it working?" },
    "LOREKEEPER.Rehearse.Title": { page: "Rehearsal" },
    "LOREKEEPER.Backups.Title": { page: "Backups and moving" },
    "LOREKEEPER.WhatsNew.Title": { page: "What's new in Lorekeeper" },
    "LOREKEEPER.Try.Title": { page: "Try Size Up" }
  });
  /** The players' page any window without one of its own sends a player to. */
  L.HELP_PLAYERS_START = "For players: start here";
  /**
   * What the ? on a window offers: { page, journal ("guide" or "playersGuide"), tour (an id in L.TOURS, or null) }. `title` is
   * the window's title key; `tab` the card's tab; `mode` the Web's view. Null for a window this does not know.
   */
  L.helpFor = ({ title = "", isGM = false, tab = null, mode = null } = {}) => {
    const w = L.HELP_WINDOWS[title];
    if (!w) return null;
    let page = isGM ? w.page : w.players ?? L.HELP_PLAYERS_START;
    let tour = (isGM ? w.tour : w.playersTour) ?? null;
    if (isGM && title === "LOREKEEPER.Title") {
      if (tab === "settings") page = "Settings";
      else if (tab === "map") page = "Lore on the map";
      else if (tab === "session") tour = "session";
    }
    if (title === "LOREKEEPER.Web.Title") {
      if (!isGM && mode === "board") page = "For players: the Pinboard";
      if (isGM && mode === "factions") tour = "clocks";
    }
    if (tour && L.TOURS[tour] && !!L.TOURS[tour].gm !== !!isGM) tour = null;
    return { page, journal: isGM ? "guide" : "playersGuide", tour };
  };
  /**
   * The windows a tour step can open, and how it finds them: by the window's id, or (a dossier, one window per face) by its class.
   * tools-world.js opens each (L.openCard on a tab, L.openWeb on a view, and so on).
   */
  L.TOUR_WINDOWS = Object.freeze({
    card: { id: "the-lorekeeper-card" }, night: { id: "the-lorekeeper-night" }, web: { id: "the-lorekeeper-web" },
    saga: { id: "the-lorekeeper-saga-end" }, spoilers: { id: "the-lorekeeper-spoilers" }, dossier: { cls: "lorekeeper-dossier" }
  });
  /**
   * The tours, for Foundry's own tour system (foundry.nue.Tour, registered as the-lorekeeper.<id>). A step names its window
   * (`win`, with the card's `tab` or the Web's `mode`), opened first when it is not showing; its `selector` is looked for inside
   * that window. `optional`: a step whose element is not there (nothing of that kind yet) is passed over; any other step not
   * found ends the tour with a notice. `wait`: how long to look, in ms (the spoiler check reads every face first). `gm`: the
   * GM's tour, hidden from players; a players' tour is shown to players only.
   */
  L.TOURS = Object.freeze({
    card: { gm: true, title: "LOREKEEPER.Tours.Card.Name", description: "LOREKEEPER.Tours.Card.HintRooms", steps: [
      { id: "rooms", win: "card", selector: ".lk-rooms", title: "LOREKEEPER.Tours.Card.Rooms.Title", content: "LOREKEEPER.Tours.Card.Rooms.Text" },
      { id: "lore", win: "card", tab: "lore", selector: '[data-action="tabLore"]', title: "LOREKEEPER.Tours.Card.Lore.Title", content: "LOREKEEPER.Tours.Card.Lore.Text" },
      { id: "faces", win: "card", tab: "faces", selector: '[data-action="tabFaces"]', title: "LOREKEEPER.Tours.Card.Faces.Title", content: "LOREKEEPER.Tours.Card.Faces.Text" },
      { id: "scene", win: "card", tab: "scene", selector: '[data-action="tabScene"]', title: "LOREKEEPER.Tours.Card.Scene.Title", content: "LOREKEEPER.Tours.Card.Scene.Text" },
      { id: "session", win: "card", tab: "session", selector: '[data-action="tabSession"]', title: "LOREKEEPER.Tours.Card.Session.Title", content: "LOREKEEPER.Tours.Card.Session.Text" },
      { id: "settings", win: "card", tab: "settings", selector: '[data-action="tabSettings"]', title: "LOREKEEPER.Tours.Card.Settings.Title", content: "LOREKEEPER.Tours.Card.Settings.Text" },
      { id: "home", win: "card", selector: ".lk-room-home", title: "LOREKEEPER.Tours.Card.Home.Title", content: "LOREKEEPER.Tours.Card.Home.Text" }] },
    night: { gm: true, title: "LOREKEEPER.Tours.Night.Name", description: "LOREKEEPER.Tours.Night.Hint", steps: [
      { id: "bar", win: "night", selector: ".lk-night-bar", title: "LOREKEEPER.Tours.Night.Bar.Title", content: "LOREKEEPER.Tours.Night.Bar.Text" },
      { id: "chapter", win: "night", selector: ".lk-night-chapter", title: "LOREKEEPER.Tours.Night.Chapter.Title", content: "LOREKEEPER.Tours.Night.Chapter.Text" },
      { id: "refresh", win: "night", selector: '[data-action="refresh"]', title: "LOREKEEPER.Tours.Night.Refresh.Title", content: "LOREKEEPER.Tours.Night.Refresh.Text" },
      { id: "rumours", win: "night", selector: '[data-action="rumours"]', title: "LOREKEEPER.Tours.Night.Rumours.Title", content: "LOREKEEPER.Tours.Night.Rumours.Text" },
      { id: "faces", win: "night", selector: ".lk-night-faces", title: "LOREKEEPER.Tours.Night.Faces.Title", content: "LOREKEEPER.Tours.Night.Faces.Text" },
      { id: "actions", win: "night", selector: ".lk-night-actions", optional: true, title: "LOREKEEPER.Tours.Night.Actions.Title", content: "LOREKEEPER.Tours.Night.Actions.Text" },
      { id: "recent", win: "night", selector: ".lk-night-recent", title: "LOREKEEPER.Tours.Night.Recent.Title", content: "LOREKEEPER.Tours.Night.Recent.Text" }] },
    dossier: { gm: true, title: "LOREKEEPER.Tours.Dossier.Name", description: "LOREKEEPER.Tours.Dossier.Hint", steps: [
      { id: "head", win: "dossier", selector: ".lk-dossier-head", title: "LOREKEEPER.Tours.Dossier.Head.Title", content: "LOREKEEPER.Tours.Dossier.Head.Text" },
      { id: "hurry", win: "dossier", selector: '[data-fold="hurry"]', optional: true, title: "LOREKEEPER.Tours.Dossier.Hurry.Title", content: "LOREKEEPER.Tours.Dossier.Hurry.Text" },
      { id: "standing", win: "dossier", selector: '[data-fold="standing"]', optional: true, title: "LOREKEEPER.Tours.Dossier.Standing.Title", content: "LOREKEEPER.Tours.Dossier.Standing.Text" },
      { id: "hunches", win: "dossier", selector: '[data-fold="hunches"]', optional: true, title: "LOREKEEPER.Tours.Dossier.Hunches.Title", content: "LOREKEEPER.Tours.Dossier.Hunches.Text" },
      { id: "table", win: "dossier", selector: '[data-action="met"]', optional: true, title: "LOREKEEPER.Tours.Dossier.Table.Title", content: "LOREKEEPER.Tours.Dossier.Table.Text" },
      { id: "tabs", win: "dossier", selector: ".lk-dossier-tabs", optional: true, title: "LOREKEEPER.Tours.Dossier.Tabs.Title", content: "LOREKEEPER.Tours.Dossier.Tabs.Text" },
      { id: "lore", win: "dossier", selector: '[data-action="writeLore"]', optional: true, title: "LOREKEEPER.Tours.Dossier.Lore.Title", content: "LOREKEEPER.Tours.Dossier.Lore.Text" },
      { id: "foot", win: "dossier", selector: ".lk-dossier-buttons", title: "LOREKEEPER.Tours.Dossier.Foot.Title", content: "LOREKEEPER.Tours.Dossier.Foot.Text" }] },
    web: { gm: true, title: "LOREKEEPER.Tours.Web.Name", description: "LOREKEEPER.Tours.Web.Hint", steps: [
      { id: "views", win: "web", mode: "web", selector: '[data-action="webView"][data-view="web"]', title: "LOREKEEPER.Tours.Web.Views.Title", content: "LOREKEEPER.Tours.Web.Views.Text" },
      { id: "people", win: "web", mode: "web", selector: '[data-action="people"]', optional: true, title: "LOREKEEPER.Tours.Web.People.Title", content: "LOREKEEPER.Tours.Web.People.Text" },
      { id: "players", win: "web", mode: "web", selector: '[data-action="asPlayers"]', title: "LOREKEEPER.Tours.Web.Players.Title", content: "LOREKEEPER.Tours.Web.Players.Text" },
      { id: "look", win: "web", mode: "web", selector: '[data-action="viewDrawer"]', title: "LOREKEEPER.Tours.Web.Look.Title", content: "LOREKEEPER.Tours.Web.Look.Text" },
      { id: "stage", win: "web", mode: "web", selector: ".lk-web-stage", title: "LOREKEEPER.Tours.Web.Stage.Title", content: "LOREKEEPER.Tours.Web.Stage.Text" },
      { id: "board", win: "web", mode: "board", selector: ".lk-cork-bar", title: "LOREKEEPER.Tours.Web.Board.Title", content: "LOREKEEPER.Tours.Web.Board.Text" },
      { id: "suspect", win: "web", mode: "board", selector: ".lk-cork-suspect", title: "LOREKEEPER.Tours.Web.Suspect.Title", content: "LOREKEEPER.Tours.Web.Suspect.Text" },
      { id: "replay", win: "web", mode: "board", selector: ".lk-cork-replay", title: "LOREKEEPER.Tours.Web.Replay.Title", content: "LOREKEEPER.Tours.Web.Replay.Text" },
      { id: "factions", win: "web", mode: "factions", selector: ".lk-fboard", title: "LOREKEEPER.Tours.Web.Factions.Title", content: "LOREKEEPER.Tours.Web.Factions.Text" }] },
    // Faction clocks: only the clock elements on main at 0.134.0, by their data attributes (another hand is redrawing the clocks).
    clocks: { gm: true, title: "LOREKEEPER.Tours.Clocks.Name", description: "LOREKEEPER.Tours.Clocks.Hint", steps: [
      { id: "board", win: "web", mode: "factions", selector: ".lk-fboard", title: "LOREKEEPER.Tours.Clocks.Board.Title", content: "LOREKEEPER.Tours.Clocks.Board.Text" },
      { id: "add", win: "web", mode: "factions", selector: '[data-lk-clock="add"], [data-lk-clock="addAnother"]', optional: true, title: "LOREKEEPER.Tours.Clocks.Add.Title", content: "LOREKEEPER.Tours.Clocks.Add.Text" },
      { id: "slice", win: "web", mode: "factions", selector: "[data-lk-clock-slice]", optional: true, title: "LOREKEEPER.Tours.Clocks.Slice.Title", content: "LOREKEEPER.Tours.Clocks.Slice.Text" },
      { id: "goal", win: "web", mode: "factions", selector: '[data-lk-clock="edit"]', optional: true, title: "LOREKEEPER.Tours.Clocks.Goal.Title", content: "LOREKEEPER.Tours.Clocks.Goal.Text" },
      { id: "show", win: "web", mode: "factions", selector: '[data-lk-clock="show"]', optional: true, title: "LOREKEEPER.Tours.Clocks.Show.Title", content: "LOREKEEPER.Tours.Clocks.Show.Text" }] },
    spoilers: { gm: true, title: "LOREKEEPER.Tours.Spoilers.Name", description: "LOREKEEPER.Tours.Spoilers.Hint", steps: [
      { id: "head", win: "spoilers", selector: ".lk-spoil-head", title: "LOREKEEPER.Tours.Spoilers.Head.Title", content: "LOREKEEPER.Tours.Spoilers.Head.Text" },
      { id: "again", win: "spoilers", selector: '[data-action="spoilerAgain"]', title: "LOREKEEPER.Tours.Spoilers.Again.Title", content: "LOREKEEPER.Tours.Spoilers.Again.Text" },
      { id: "faces", win: "spoilers", selector: ".lk-spoil-chips", wait: 60000, title: "LOREKEEPER.Tours.Spoilers.Faces.Title", content: "LOREKEEPER.Tours.Spoilers.Faces.Text" },
      { id: "lines", win: "spoilers", selector: ".lk-spoil-lines", wait: 60000, title: "LOREKEEPER.Tours.Spoilers.Lines.Title", content: "LOREKEEPER.Tours.Spoilers.Lines.Text" },
      { id: "keep", win: "spoilers", selector: '[data-action="spoilerKeep"]', optional: true, title: "LOREKEEPER.Tours.Spoilers.Keep.Title", content: "LOREKEEPER.Tours.Spoilers.Keep.Text" },
      { id: "fine", win: "spoilers", selector: '[data-action="spoilerOk"]', optional: true, title: "LOREKEEPER.Tours.Spoilers.Fine.Title", content: "LOREKEEPER.Tours.Spoilers.Fine.Text" }] },
    session: { gm: true, title: "LOREKEEPER.Tours.Session.Name", description: "LOREKEEPER.Tours.Session.Hint", steps: [
      { id: "tab", win: "card", tab: "session", selector: '[data-action="tabSession"]', title: "LOREKEEPER.Tours.Session.Tab.Title", content: "LOREKEEPER.Tours.Session.Tab.Text" },
      { id: "previously", win: "card", tab: "session", selector: '[data-action="sessionPrevious"]', optional: true, title: "LOREKEEPER.Tours.Session.Previously.Title", content: "LOREKEEPER.Tours.Session.Previously.Text" },
      { id: "notes", win: "card", tab: "session", selector: '[data-action="readNotes"]', optional: true, title: "LOREKEEPER.Tours.Session.Notes.Title", content: "LOREKEEPER.Tours.Session.Notes.Text" },
      { id: "all", win: "card", tab: "session", selector: ".lk-session-all", optional: true, title: "LOREKEEPER.Tours.Session.All.Title", content: "LOREKEEPER.Tours.Session.All.Text" },
      { id: "end", win: "card", tab: "session", selector: '[data-action="sagaEnd"]', title: "LOREKEEPER.Tours.Session.End.Title", content: "LOREKEEPER.Tours.Session.End.Text" },
      { id: "title", win: "saga", selector: ".lk-saga-title", title: "LOREKEEPER.Tours.Session.SagaTitle.Title", content: "LOREKEEPER.Tours.Session.SagaTitle.Text" },
      { id: "steps", win: "saga", selector: ".lk-end-steps", title: "LOREKEEPER.Tours.Session.Steps.Title", content: "LOREKEEPER.Tours.Session.Steps.Text" },
      { id: "tell", win: "saga", selector: ".lk-saga-section", optional: true, title: "LOREKEEPER.Tours.Session.Tell.Title", content: "LOREKEEPER.Tours.Session.Tell.Text" },
      { id: "write", win: "saga", selector: '[data-action="write"]', title: "LOREKEEPER.Tours.Session.Write.Title", content: "LOREKEEPER.Tours.Session.Write.Text" }] },
    playersHome: { gm: false, title: "LOREKEEPER.Tours.Home.Name", description: "LOREKEEPER.Tours.Home.Hint", steps: [
      { id: "try", win: "web", mode: "people", selector: ".lk-home-try", title: "LOREKEEPER.Tours.Home.Try.Title", content: "LOREKEEPER.Tours.Home.Try.Text" },
      { id: "people", win: "web", selector: '[data-action="webView"][data-view="people"]', title: "LOREKEEPER.Tours.Home.People.Title", content: "LOREKEEPER.Tours.Home.People.Text" },
      { id: "web", win: "web", selector: '[data-action="webView"][data-view="web"]', optional: true, title: "LOREKEEPER.Tours.Home.Web.Title", content: "LOREKEEPER.Tours.Home.Web.Text" },
      { id: "factions", win: "web", selector: '[data-action="webView"][data-view="factions"]', title: "LOREKEEPER.Tours.Home.Factions.Title", content: "LOREKEEPER.Tours.Home.Factions.Text" },
      { id: "notes", win: "web", selector: '[data-action="webView"][data-view="notes"]', title: "LOREKEEPER.Tours.Home.Notes.Title", content: "LOREKEEPER.Tours.Home.Notes.Text" },
      { id: "answers", win: "web", selector: '[data-action="webView"][data-view="answers"]', title: "LOREKEEPER.Tours.Home.Answers.Title", content: "LOREKEEPER.Tours.Home.Answers.Text" },
      { id: "board", win: "web", selector: '[data-action="webView"][data-view="board"]', title: "LOREKEEPER.Tours.Home.Board.Title", content: "LOREKEEPER.Tours.Home.Board.Text" },
      { id: "casefile", win: "web", selector: '[data-action="webView"][data-view="casefile"]', title: "LOREKEEPER.Tours.Home.CaseFile.Title", content: "LOREKEEPER.Tours.Home.CaseFile.Text" }] },
    playersDossier: { gm: false, title: "LOREKEEPER.Tours.PlayerDossier.Name", description: "LOREKEEPER.Tours.PlayerDossier.Hint", steps: [
      { id: "head", win: "dossier", selector: ".lk-dossier-head", title: "LOREKEEPER.Tours.PlayerDossier.Head.Title", content: "LOREKEEPER.Tours.PlayerDossier.Head.Text" },
      { id: "standing", win: "dossier", selector: '[data-fold="standing"]', optional: true, title: "LOREKEEPER.Tours.PlayerDossier.Standing.Title", content: "LOREKEEPER.Tours.PlayerDossier.Standing.Text" },
      { id: "hunches", win: "dossier", selector: '[data-fold="hunches"]', optional: true, title: "LOREKEEPER.Tours.PlayerDossier.Hunches.Title", content: "LOREKEEPER.Tours.PlayerDossier.Hunches.Text" },
      { id: "bands", win: "dossier", selector: ".lk-dossier-bands", optional: true, title: "LOREKEEPER.Tours.PlayerDossier.Bands.Title", content: "LOREKEEPER.Tours.PlayerDossier.Bands.Text" },
      { id: "tabs", win: "dossier", selector: ".lk-dossier-tabs", optional: true, title: "LOREKEEPER.Tours.PlayerDossier.Tabs.Title", content: "LOREKEEPER.Tours.PlayerDossier.Tabs.Text" },
      { id: "web", win: "dossier", selector: ".lk-dossier-webbox", optional: true, title: "LOREKEEPER.Tours.PlayerDossier.Web.Title", content: "LOREKEEPER.Tours.PlayerDossier.Web.Text" }] }
  });
  // ---- After an update (0.138.0) ----
  /**
   * Whether this login keeps the notes as a backup before anything changes them: a version this world has not run before
   * (`seen`, the version What's new last opened for, empty before 0.58.0), not already backed up for (`done`), with faces to keep.
   */
  L.updateBackupDue = ({ current = "", seen = "", done = "", faces = 0 } = {}) => !!current && seen !== current && done !== current && faces > 0;
  /** The steps the card after an update offers, in order. */
  L.UPDATE_STEPS = Object.freeze(["guide", "session", "tour"]);
  /** 1.51.0: the older after-update cards to take out of chat when a new one is posted, so the GM keeps one card, not a stack. */
  // A recheck: one of the same version, posted again, goes too; the new card replaces every older one.
  L.staleUpdateCards = (messages = []) => messages.filter((m) => !!m?.flags?.[L.ID]?.updateCard);
  /**
   * The card after an update, for the GM alone: the guide (added, or brought up to date), which session this is (the guess filled
   * in), the card's tour, and the backup taken before the update with Put them back. `done`: the steps already pressed, greyed.
   */
  L.updateCardHtml = ({ version = "", guess = 1, notes = null, guide = false, backup = null, done = [], t = (k) => k, esc = L.escape } = {}) => {
    const fmt = (k, d) => Object.entries(d ?? {}).reduce((s, [a, v]) => s.replaceAll(`{${a}}`, String(v)), t(k));
    const pressed = new Set(done ?? []);
    const off = (step) => (pressed.has(step) ? " disabled" : "");
    const btn = (step, label) => `<button type="button" data-lk-update="${step}"${off(step)}>${esc(pressed.has(step) ? t("LOREKEEPER.Update.Done") : label)}</button>`;
    const row = (body, button) => `<div class="lk-update-row"><span>${body}</span>${button}</div>`;
    const hint = (text) => `<small>${esc(text)}</small>`;
    const rows = [
      row(`${esc(t("LOREKEEPER.Update.Guide"))}${hint(t("LOREKEEPER.Update.GuideHint"))}`, btn("guide", t(guide ? "LOREKEEPER.Update.GuideRenew" : "LOREKEEPER.Update.GuideAdd"))),
      row(`${esc(t("LOREKEEPER.SessionNumber.Label"))} <input type="number" min="1" step="1" value="${esc(guess)}" data-lk-update-number />${hint(notes ? fmt("LOREKEEPER.Update.SessionNotes", { n: notes }) : t("LOREKEEPER.Update.SessionHint"))}`, btn("session", t("LOREKEEPER.Update.SessionSet"))),
      row(`${esc(t("LOREKEEPER.Update.Tour"))}${hint(t("LOREKEEPER.Update.TourHint"))}`, btn("tour", t("LOREKEEPER.Update.TourGo")))
    ];
    const foot = backup?.at
      ? `<p class="lk-update-foot">${esc(fmt("LOREKEEPER.Update.Saved", { faces: backup.faces ?? 0 }))} <a data-lk-update="restore">${esc(t("LOREKEEPER.Update.PutBack"))}</a></p>`
      : `<p class="lk-update-foot">${esc(t("LOREKEEPER.Update.NotSaved"))}</p>`;
    return `<div class="lk-whisper lk-update-card"><p class="lk-update-title">${esc(fmt("LOREKEEPER.Update.Title", { version }))}</p>${rows.join("")}${foot}</div>`;
  };
  /** How long a tour step looks for its element, in ms, when the step does not say: one that must be there, and an optional one. */
  L.TOUR_WAIT = { must: 4000, optional: 700 };
  /**
   * Where a tour goes when step `to` (reached from step `from`) was not found: past an optional step, one more in the direction of
   * travel (the tour's end, steps.length, when none is left ahead); a step that must be there gives null, and the tour ends.
   */
  L.tourSkip = (steps, from, to) => {
    if (!steps?.[to]?.optional) return null;
    const next = to + (to >= from ? 1 : -1);
    if (next >= steps.length) return steps.length;
    return next < 0 ? null : next;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/tools.js");
