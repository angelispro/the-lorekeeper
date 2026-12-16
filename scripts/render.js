globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The record as the players read it: a page per subject, an index page, and
// the Skald's openers. Pure: `t` is the translator the caller hands in.
// Nothing a player has not earned exists in this HTML, since Foundry never
// permission-checks a read.
(() => {
  const L = globalThis.Lorekeeper;

  const esc = (s) => L.escape(s);
  /** Foundry's anchor for a band's heading, the slug of its text. */
  L.bandAnchor = (band) => L.slug(L.BAND_HEADINGS[band]);

  const paras = (texts) => (texts ?? []).map((text) => `<p>${esc(text)}</p>`).join("");

  /**
   * @param {object} entry  a record entry
   * @param {(key: string, data?: object) => string} t
   * @returns {string} HTML
   */
  /**
   * 1.53.0 (finding your way): the line over every page of The Lore that says where it sits and leads back to the
   * contents: "The Lore of the World > People". Empty without the contents page's uuid (a harness, a GM's preview).
   */
  L.loreCrumb = (contentsUuid, t, kind = null, { fresh = false } = {}) => {
    if (!contentsUuid) return "";
    const home = `@UUID[${contentsUuid}]{${String(t("LOREKEEPER.Index.Title")).replace(/[{}]/g, "")}}`;
    return `<p class="lk-crumb"><i class="fa-solid fa-book-open"></i> ${home}${kind ? ` <span class="lk-crumb-sep">\u203A</span> ${esc(kind)}` : ""}${fresh ? ` ${L.loreNewTag(t)}` : ""}</p>`;
  };

  /** 1.65.0: the small New tag on a name the party learned of, or learned more of, in the last session that brought lore. */
  L.loreNewTag = (t) => `<span class="lk-new" data-tooltip="${esc(t("LOREKEEPER.Index.NewHint"))}">${esc(t("LOREKEEPER.Index.New"))}</span>`;
  const NEW_GAP_MS = 8 * 60 * 60 * 1000;
  /**
   * 1.65.0: the keys whose lore is new: learned (a tier, or first met) in the most recent session any lore was learned in.
   * Sessions are the record's own count (`clock`, as dates read them); a moment the count cannot place is judged against the
   * newest learning instead, within the same eight hours that part sessions. An empty Lore has nothing new.
   */
  L.loreNewKeys = (record, clock = null, keys = null) => {
    const latest = new Map();
    for (const [key, e] of Object.entries(record?.subjects ?? {})) {
      if (keys && !keys.has(key)) continue;
      const stamps = [...L.BANDS.flatMap((b) => [e?.bands?.[b]?.at, e?.bands?.[b]?.lastAt]), e?.met?.first?.how === "story" ? null : e?.met?.first?.at];
      let best = null;
      for (const at of stamps) { const ms = Date.parse(at ?? ""); if (Number.isFinite(ms) && (best === null || ms > best.ms)) best = { ms, at }; }
      if (best) latest.set(key, best);
    }
    if (!latest.size) return new Set();
    const session = (at) => { try { return typeof clock === "function" ? clock(at) ?? null : null; } catch { return null; } };
    const newest = Math.max(...[...latest.values()].map((x) => x.ms));
    const top = Math.max(0, ...[...latest.values()].map((x) => session(x.at) ?? 0));
    const out = new Set();
    for (const [key, x] of latest) {
      const n = session(x.at);
      if (top && n !== null ? n === top : newest - x.ms < NEW_GAP_MS) out.add(key);
    }
    return out;
  };
  /** 1.65.0: the letter a name is filed under on the contents ("Ásgeir" under A); anything not a letter under #. */
  L.loreLetter = (name) => {
    const c = String(name ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().charAt(0).toUpperCase();
    return /[A-Z]/.test(c) ? c : (c === "\u00C6" ? "A" : c === "\u00D8" ? "O" : c === "\u00DE" ? "T" : "#");
  };
  /** 1.65.0: a kind's list breaks under letter headings past this many names. */
  L.LORE_LETTERS_AT = 20;

  L.renderSubjectPage = (entry, t, { record = null, key = null, dateMode = null, dates: given = null, roster: party = null, places: known = null, contentsUuid = null, pageUuidFor = null, fresh = false } = {}) => {
    // Dates as the table reads them (0.49.0): the session, or the campaign calendar's, or the real one. A rewrite of
    // The Lore hands in one count from the whole record (review: the party's copy counted differently, page by page).
    const dates = given ?? (record ? L.dateCtx(record, { t, mode: dateMode }) : L.currentDates?.(t) ?? null);
    const opener = (stamp) => (L.dateIsSession?.(stamp, dates) ? "LOREKEEPER.Page.OpenerIn" : "LOREKEEPER.Page.Opener");
    const when = (stamp) => L.dateWords(stamp, dates);
    const roster = party ?? (record && typeof L.partyRoster === "function" ? L.partyRoster(record) : []);
    const places = known ?? (record && typeof L.placesOf === "function" ? L.placesOf(record, t) : null);
    const held = L.BANDS.filter((b) => entry?.bands?.[b]);
    const first = held.map((b) => entry.bands[b]).sort((a, b) => String(a.at).localeCompare(String(b.at)))[0] ?? null;
    const parts = ['<div class="lk-page">'];
    // 1.53.0: where the page sits, and the way back to the contents.
    const kindWord = entry?.kind ? t(`LOREKEEPER.Kind.${entry.kind}`) : null;
    const crumb = L.loreCrumb(contentsUuid, t, kindWord && !String(kindWord).startsWith("LOREKEEPER.") ? kindWord : null, { fresh: !!fresh });
    if (crumb) parts.push(crumb);
    // Who first learned its lore opens the page; a face met and nothing learned opens on its first-met line (0.50.0).
    if (first) parts.push(`<p class="lk-opener">${esc(t(opener(first), { actor: first.actor, date: when(first) }))}</p>`);
    // The quote is in the face's own voice, so only a party that has met it has heard it.
    const masked = !!entry?.mask?.masked && !entry?.mask?.revealed;
    if (String(entry?.quote ?? "").trim() && (entry?.met?.count ?? 0) > 0 && !masked) parts.push(`<p class="lk-quote">\u201C${esc(String(entry.quote).trim())}\u201D</p>`);
    // The first-met line comes from faces.js, which loads before this script in Foundry; a harness that loads render alone has none.
    const firstMet = typeof L.firstMetLine === "function" ? L.firstMetLine(entry, t, dates, { roster }) : null;
    if (firstMet) parts.push(`<p class="lk-first-met">${esc(firstMet)}</p>`);
    // How the face stands toward the party, once met: a thing felt at the table, so never before. Only once the GM
    // has set one (0.50.0): every page said "Stands neutral toward the party".
    const standingSet = !!entry?.standingAt || (typeof L.standingOf === "function" && L.standingOf(entry) !== 0);
    if ((entry?.met?.count ?? 0) > 0 && standingSet && typeof L.standingWord === "function") parts.push(`<p class="lk-standing-line">${esc(t("LOREKEEPER.Page.Standing", { standing: t(`LOREKEEPER.StandingLow.${L.standingWord(L.standingOf(entry))}`) }))}</p>`);
    // The threads the GM revealed to faces the party may see, under their shown names.
    if (record && key) {
      const ties = (record.ties ?? []).filter((x) => x.revealed && (x.a === key || x.b === key)).map((x) => { const otherKey = x.a === key ? x.b : x.a; const other = record.subjects?.[otherKey]; return other && !other.extra && L.isPlayerVisible(other) ? { name: other.name, uuid: pageUuidFor?.(otherKey) ?? null, label: typeof L.maskLabel === "function" ? L.maskLabel(record, x.label ?? "") : String(x.label ?? "") } : null; }).filter(Boolean);
      if (ties.length) parts.push(`<p class="lk-ties-line"><strong>${esc(t("LOREKEEPER.Page.Ties"))}</strong> ${ties.map((x) => `${x.uuid ? `@UUID[${x.uuid}]{${String(x.name).replace(/[{}]/g, "")}}` : esc(x.name)}${x.label ? ` (${esc(x.label)})` : ""}`).join("; ")}</p>`);
    }
    // What the party has seen of it for themselves: how it moves and fights, what hurts it, what makes it dangerous.
    const seen = entry?.seen?.lines ?? [];
    if (seen.length) parts.push(`<h3 id="${L.slug(t("LOREKEEPER.Page.Seen"))}">${esc(t("LOREKEEPER.Page.Seen"))}</h3><ul class="lk-seen">${seen.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`);
    // Each tier named as the players know it everywhere else (0.65.0, the audit: "The Learned" here, Hunters on the dossier); the
    // anchor the popup scrolls to kept.
    // A beast's own band words where the world gives beasts their own (0.101.0).
    const words = typeof L.bandWordsNow === "function" ? L.bandWordsNow() : null;
    for (const band of held) parts.push(`<h3 id="${L.bandAnchor(band)}">${esc(L.bandName ? L.bandName(band, { kind: entry?.kind, words, t, heading: true }) : t(`LOREKEEPER.Glimpse.Band.${band}`))}</h3>${paras(entry.bands[band].text)}`);
    // Sections from other modules (the Grand Bazaar's What can be made from it), after the bands; their html is their own.
    const sections = [];
    if (typeof Hooks !== "undefined") Hooks.callAll("lorekeeper.subjectSections", { key, entry, sections });
    for (const s of sections) if (s?.title && s?.html) parts.push(`<h3 id="${L.slug(String(s.title))}">${esc(String(s.title))}</h3>${s.html}`);
    // A line from the GM's notes only once the players know everyone it names, none of them masked (0.74.0).
    const befell = [...(entry?.befell ?? [])].filter((b) => !b.session || (!!record && typeof L.notesLineShown === "function" && L.notesLineShown(record, b.faces ?? [key]))).sort((a, b) => String(a.at).localeCompare(String(b.at)));
    if (befell.length) {
      parts.push(`<h3 id="${L.slug(t("LOREKEEPER.Page.Befell"))}">${esc(t("LOREKEEPER.Page.Befell"))}</h3>`);
      const meetings = entry?.met?.meetings ?? [];
      for (const line of befell) {
        const label = when(line);
        const dated = L.dateText(line.text, line, dates);
        // The line as players read it comes from faces.js, which loads before this script in Foundry.
        const text = typeof L.befellText === "function" ? L.befellText(dated, { label, meeting: meetings.find((m) => m.at === line.at) ?? null, roster, places, t }) : dated;
        parts.push(`<p class="lk-befell"><time>${esc(label)}</time> ${esc(text)}</p>`);
      }
    }
    parts.push("</div>");
    return parts.join("");
  };

  const COUNT = ["none", "one", "two", "three"];

  /**
   * @param {object} record
   * @param {(key: string, data?: object) => string} t
   * @param {(key: string) => string|null} pageUuidFor  the subject's page in The Lore, when it exists
   */
  L.renderIndexPage = (record, t, pageUuidFor, factionUuidFor = null, { selfUuid = null, facesUuid = null, betweenUuid = null } = {}) => {
    const groups = L.subjectsByKind(record);
    const parts = ['<div class="lk-page lk-index">'];
    const listedOf = (entries) => entries.filter((e) => (typeof L.inTheLore === "function" ? L.inTheLore(record, e.key) : typeof L.isPlayerVisible === "function" ? L.isPlayerVisible(e) : !e.extra));
    const factions = typeof L.loreFactions === "function" ? L.loreFactions(record) : [];
    // 1.53.0 (finding your way): the contents say how the book is read and jump to each part. Only with the page's own
    // uuid (the sync hands it in), so a harness or an older caller reads the page as before.
    if (selfUuid) {
      const link = (uuid, text) => `@UUID[${uuid}]{${String(text).replace(/[{}]/g, "")}}`;
      const jumps = [];
      for (const [kind, entries] of Object.entries(groups)) {
        const n = listedOf(entries).length;
        if (n) jumps.push(`${link(`${selfUuid}#${L.slug(t(`LOREKEEPER.Kind.${kind}`))}`, t(`LOREKEEPER.Kind.${kind}`))} <span class="lk-held">${n}</span>`);
      }
      if (factions.length) jumps.push(`${link(`${selfUuid}#${L.slug(t("LOREKEEPER.Index.Factions"))}`, t("LOREKEEPER.Index.Factions"))} <span class="lk-held">${factions.length}</span>`);
      const also = [facesUuid ? link(facesUuid, t("LOREKEEPER.Faces.Title")) : null, betweenUuid ? link(betweenUuid, t("LOREKEEPER.Between.Title")) : null].filter(Boolean);
      parts.push(`<div class="lk-start"><p class="lk-start-lead">${esc(t("LOREKEEPER.Index.Lead"))}</p>`
        + `${jumps.length ? `<p class="lk-start-jumps">${jumps.join(" <span class=\"lk-crumb-sep\">\u00B7</span> ")}</p>` : ""}`
        + `${also.length ? `<p class="lk-start-also"><strong>${esc(t("LOREKEEPER.Index.Also"))}</strong> ${also.join(" <span class=\"lk-crumb-sep\">\u00B7</span> ")}</p>` : ""}</div>`);
    }
    // 1.65.0: names learned of in the last session that brought lore wear a New tag (the same for every reader, so it is written in).
    const fresh = L.loreNewKeys(record, typeof L.sessionClock === "function" ? L.sessionClock(record) : null, new Set(Object.values(groups).flatMap((es) => listedOf(es).map((e) => e.key))));
    const item = (e) => {
      const uuid = pageUuidFor(e.key);
      const name = uuid ? `@UUID[${uuid}]{${e.name}}` : esc(e.name);
      const img = e.img ? `<img src="${esc(e.img)}" alt="" /> ` : "";
      const held = L.BANDS.filter((b) => e.bands?.[b]).length;
      // Counted once something is learned (0.50.0): "none of three" stood beside every name.
      return `<li>${img}${name}${held ? ` <span class="lk-held">${esc(t("LOREKEEPER.Index.Held", { n: COUNT[held] }))}</span>` : ""}${fresh.has(e.key) ? ` ${L.loreNewTag(t)}` : ""}</li>`;
    };
    for (const [kind, entries] of Object.entries(groups)) {
      const listed = listedOf(entries);
      if (!listed.length) continue;
      const kindWord = t(`LOREKEEPER.Kind.${kind}`);
      parts.push(`<h3${selfUuid ? ` id="${L.slug(kindWord)}"` : ""}>${esc(kindWord)}</h3>`);
      // 1.65.0 (finding your way, pick B): a long kind breaks under letter headings, with a strip of its letters that jumps
      // to each. The heading's id is what Foundry jumps to; its hidden words keep the anchor apart from another kind's "A".
      if (listed.length > L.LORE_LETTERS_AT) {
        const byLetter = new Map();
        for (const e of listed) { const l = L.loreLetter(e.name); if (!byLetter.has(l)) byLetter.set(l, []); byLetter.get(l).push(e); }
        const letters = [...byLetter.keys()].sort((a, b) => (a === "#") - (b === "#") || a.localeCompare(b));
        const anchor = (l) => L.slug(`${l === "#" ? "other" : l} ${kindWord}`);
        if (selfUuid) parts.push(`<p class="lk-letters">${letters.map((l) => `@UUID[${selfUuid}#${anchor(l)}]{${l}}`).join(" ")}</p>`);
        for (const l of letters) {
          parts.push(`<h4 class="lk-letter" id="${anchor(l)}">${esc(l)}<span class="lk-letter-of" hidden> ${esc(kindWord)}</span></h4><ul class="lk-index-list">`);
          for (const e of byLetter.get(l)) parts.push(item(e));
          parts.push("</ul>");
        }
        continue;
      }
      parts.push('<ul class="lk-index-list">');
      for (const e of listed) parts.push(item(e));
      parts.push("</ul>");
    }
    // The factions the party knows (0.54.0), each its own page.
    if (factions.length) {
      parts.push(`<h3${selfUuid ? ` id="${L.slug(t("LOREKEEPER.Index.Factions"))}"` : ""}>${esc(t("LOREKEEPER.Index.Factions"))}</h3><ul class="lk-index-list">`);
      for (const f of factions) { const uuid = factionUuidFor?.(f.id); parts.push(`<li>${uuid ? `@UUID[${uuid}]{${label(f.name)}}` : esc(f.name)}</li>`); }
      parts.push("</ul>");
    }
    parts.push("</div>");
    return parts.join("");
  };

  // As Foundry stores it ("--fac:#...", no space), so a page written again reads the same (review, 0.54.0).
  const HOOD = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 4c-8 0-13 7-13 15v15h26V19C33 11 28 4 20 4z" fill="#0c0a08"/><path d="M13 22c0-6 3-10 7-10s7 4 7 10v3H13z" fill="#1d1915"/></svg>';

  // ---- 0.132.0 (faction clocks): a round pie beside each faction, its goal beside it; the GM fills slices ----
  /** A pie's slices as SVG paths in a 40 by 40 box, the first at twelve o'clock, round clockwise. Pure. */
  L.clockSlicePaths = (size, { r = 18, c = 20 } = {}) => {
    const n = Math.max(2, Math.round(Number(size)) || 0);
    const pt = (i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return `${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`; };
    return Array.from({ length: n }, (_, i) => `M ${c} ${c} L ${pt(i)} A ${r} ${r} 0 0 1 ${pt(i + 1)} Z`);
  };
  /** 0.135.0 (look A): the lines between a pie's slices, centre to rim, drawn over the fill. Pure. */
  L.clockSliceLines = (size, { r = 18, c = 20 } = {}) => {
    const n = Math.max(2, Math.round(Number(size)) || 0);
    return Array.from({ length: n }, (_, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return `M ${c} ${c} L ${(c + r * Math.cos(a)).toFixed(2)} ${(c + r * Math.sin(a)).toFixed(2)}`; });
  };
  /**
   * 0.135.0: a clock's pie as SVG: the face, its slices (filled ones in the faction's colour), the lines between them. With
   * `fid` (the GM's board) each slice is a button that fills up to it; without, a picture only.
   */
  // 2026-11-27 (while you were away): a slice moved while the party was away (`away` on the slice) is striped in the faction's
  // colour on the paper; each pie with one names its own pattern.
  let hatchN = 0;
  L.clockPieHtml = (view, { fid = "", t = (k) => k } = {}) => {
    const cid = view.clockId ? ` data-clock="${esc(view.clockId)}"` : "";
    const hatch = (view.slices ?? []).some((x) => x?.on && x?.away) ? `lk-hatch-${(hatchN = (hatchN + 1) % 1000000)}` : "";
    const slices = L.clockSlicePaths(view.size).map((d, i) => {
      const on = !!view.slices?.[i]?.on;
      const away = on && hatch && view.slices[i].away ? ` away" style="fill:url(#${hatch})` : "";
      if (!fid) return `<path class="lk-clock-slice${on ? " on" : ""}${away}" d="${d}"></path>`;
      const words = esc(t("LOREKEEPER.FactionClock.Slice", { n: i + 1, size: view.size }));
      return `<path class="lk-clock-slice${on ? " on" : ""}${away}" d="${d}" data-lk-clock-slice="${i}" data-id="${esc(fid)}"${cid} tabindex="0" role="button" aria-label="${words}"><title>${words}</title></path>`;
    }).join("");
    const defs = hatch ? `<defs><pattern id="${hatch}" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect class="lk-hatch-paper" width="3" height="3"></rect><rect class="lk-hatch-ink" width="1.4" height="3"></rect></pattern></defs>` : "";
    const lines = `<g class="lk-clock-lines" aria-hidden="true">${L.clockSliceLines(view.size).map((d) => `<path d="${d}"></path>`).join("")}</g>`;
    return `<svg class="lk-clock-pie" viewBox="0 0 40 40" width="40" height="40" role="${fid ? "group" : "img"}" aria-label="${esc(`${view.line ?? view.goal}: ${view.label}`)}">${defs}<circle class="lk-clock-face" cx="20" cy="20" r="18"></circle>${slices}${lines}</svg>`;
  };
  /**
   * One faction's clock (0.132.0): the pie, filled slices in the faction's colour (gold when it has none), its goal and count.
   * `view` is L.clockView's, so a player only ever gets what it gives them, read-only. The GM's slices fill on a click, the goal
   * opens the clock's dialog, with Show players / Hide and Take the clock away; a faction with no clock gets "+ Clock" (GM only).
   * 0.135.0 (the "A, a better pie"): slice lines, a glow when it fills, "Filled: <goal>" then; the GM sees small marks
   * for who is told, whether it moves by itself and the next clock. Each button names its clock (data-clock).
   */
  L.factionClockHtml = (view, { isGM = false, id = "", t = (k) => k, playersSee = true } = {}) => {
    if (!view) return isGM && id ? `<button type="button" class="lk-fb-btn lk-fb-clock-add" data-lk-clock="add" data-id="${esc(id)}" title="${esc(t("LOREKEEPER.FactionClock.Add"))}"><i class="fa-solid fa-plus"></i> ${esc(t("LOREKEEPER.FactionClock.Title"))}</button>` : "";
    const fid = view.id ?? id;
    const cid = view.clockId ? ` data-clock="${esc(view.clockId)}"` : "";
    const colour = /^#[0-9a-f]{6}$/i.test(view.colour ?? "") ? view.colour : null;
    const pie = L.clockPieHtml(view, { fid: isGM ? fid : "", t });
    // 0.136.0: a step back and a step on beside the pie, for the GM (twelve slices are small to hit).
    const step = (n, icon, key) => `<button type="button" class="lk-fb-clock-step"${cid} data-lk-clock="step" data-step="${n}" data-id="${esc(fid)}" title="${esc(t(key))}" aria-label="${esc(t(key))}"><i class="fa-solid ${icon}"></i></button>`;
    const steps = isGM ? `<span class="lk-fb-clock-steps">${step(-1, "fa-minus", "LOREKEEPER.FactionClock.StepBack")}${step(1, "fa-plus", "LOREKEEPER.FactionClock.StepOn")}</span>` : "";
    const line = view.line ?? view.goal;
    const goal = isGM ? `<button type="button" class="lk-fb-clock-goal"${cid} data-lk-clock="edit" data-id="${esc(fid)}" title="${esc(t("LOREKEEPER.FactionClock.Edit"))}">${esc(line)}</button>` : `<b class="lk-fb-clock-goal">${esc(line)}</b>`;
    const mark = (icon, title) => `<i class="fa-solid ${icon}" title="${esc(title)}" aria-label="${esc(title)}"></i>`;
    const marks = isGM ? [view.tell === "table" ? mark("fa-bullhorn", t("LOREKEEPER.FactionClock.TellTable")) : "", view.auto ? mark("fa-rotate", t("LOREKEEPER.FactionClock.AutoOn")) : "",
      view.moves === "steady" || view.moves === "chance" ? mark("fa-hourglass-half", L.clockMovesWords(view, t)) : "",
      view.then?.goal ? mark("fa-forward", t("LOREKEEPER.FactionClock.ThenSaid", { goal: view.then.goal, size: view.then.size })) : ""].join("") : "";
    const showTitle = view.shown ? "" : !playersSee ? t("LOREKEEPER.FactionClock.SettingOff") : "";
    const acts = isGM ? `<span class="lk-fb-clock-acts"><button type="button" class="lk-fb-btn${view.shown ? " on" : ""}"${cid} data-lk-clock="show" data-id="${esc(fid)}" data-shown="${view.shown ? "1" : ""}"${showTitle ? ` title="${esc(showTitle)}"` : ""}>${esc(t(view.shown ? "LOREKEEPER.FactionClock.Hide" : "LOREKEEPER.FactionClock.Show"))}</button>`
      + `<button type="button" class="lk-fb-btn"${cid} data-lk-clock="remove" data-id="${esc(fid)}">${esc(t("LOREKEEPER.FactionClock.Remove"))}</button></span>` : "";
    return `<div class="lk-fb-clock${isGM && !view.shown ? " secret" : ""}${view.done ? " done" : ""}" data-id="${esc(fid)}"${cid}${colour ? ` style="--fac:${colour}"` : ""}>${pie}${steps}`
      + `<span class="lk-fb-clock-words">${goal}<small class="lk-fb-clock-count">${esc(view.label)}</small>${marks ? `<span class="lk-fb-clock-marks">${marks}</span>` : ""}</span>${acts}</div>`;
  };
  /**
   * 0.135.0 (several clocks): a faction's clocks on the board, each L.factionClockHtml, on a line of their own under its name;
   * the GM's "+ Clock" after them for another. None: the GM's "+ Clock" alone, a player nothing. Takes L.factionClockViews'
   * list for the faction (a single view or null still drawn as before).
   */
  L.factionClocksHtml = (views, { isGM = false, id = "", t = (k) => k, playersSee = true } = {}) => {
    const list = (Array.isArray(views) ? views : views ? [views] : []).filter(Boolean);
    if (!list.length) return L.factionClockHtml(null, { isGM, id, t, playersSee });
    const more = isGM && id ? `<button type="button" class="lk-fb-btn lk-fb-clock-add" data-lk-clock="addAnother" data-id="${esc(id)}" title="${esc(t("LOREKEEPER.FactionClock.AddAnother"))}"><i class="fa-solid fa-plus"></i> ${esc(t("LOREKEEPER.FactionClock.Title"))}</button>` : "";
    return `<div class="lk-fb-clocks">${list.map((v) => L.factionClockHtml(v, { isGM, id, t, playersSee })).join("")}${more}</div>`;
  };
  /**
   * The clock's dialog (0.132.0): what the faction works toward and how many slices. 0.135.0: sizes 4 to 12, who is told when
   * it fills, whether it moves by itself at each End the session, and a next clock (goal and slices) that starts when it fills.
   * Pure, escaped.
   */
  /** 2026-11-27: how a clock moves with time away, in words: "Steady: one step a full week", "By chance: a d6 a week, moves on 4 or more". */
  L.clockMovesWords = (c, t = (k) => k) => {
    const how = L.clockMoves?.(c) ?? "never";
    const pace = L.clockPace?.(c);
    if (how === "steady") return t({ 7: "LOREKEEPER.WhileAway.SteadyWeek", 14: "LOREKEEPER.WhileAway.SteadyTwoWeeks", 28: "LOREKEEPER.WhileAway.SteadyFourWeeks" }[pace] ?? "LOREKEEPER.WhileAway.SteadyWeek");
    if (how === "chance") return t("LOREKEEPER.WhileAway.ChanceWords", { need: t(pace === 6 ? "LOREKEEPER.WhileAway.NeedSix" : "LOREKEEPER.WhileAway.NeedUp", { n: pace }) });
    return "";
  };
  L.clockFormHtml = (clock, { t = (k) => k } = {}) => {
    const sizes = L.FACTION_CLOCK_SIZES ?? [4, 6, 8, 10, 12];
    const pick = (x) => (sizes.includes(Number(x)) ? Number(x) : 6);
    const options = (on) => sizes.map((n) => `<option value="${n}"${n === on ? " selected" : ""}>${n}</option>`).join("");
    const tell = clock?.tell === "table" ? "table" : "gm";
    // 2026-11-27 (while you were away): one choice for how it moves by itself, in place of the old tick; the pace, the most a
    // time away may move it, and what the world hears show for the two that move with time away.
    const moves = L.clockMoves?.(clock) ?? (clock?.auto ? "session" : "never");
    const sel = (name, list, on) => `<select name="${name}">${list.map(([v, k]) => `<option value="${v}"${String(v) === String(on) ? " selected" : ""}>${esc(t(k))}</option>`).join("")}</select>`;
    const movesHtml = `<label>${esc(t("LOREKEEPER.WhileAway.Moves"))}${sel("moves", [["never", "LOREKEEPER.WhileAway.MovesNever"], ["session", "LOREKEEPER.WhileAway.MovesSession"], ["steady", "LOREKEEPER.WhileAway.MovesSteady"], ["chance", "LOREKEEPER.WhileAway.MovesChance"]], moves)}</label>`
      + `<label class="lk-clock-away lk-clock-steady">${esc(t("LOREKEEPER.WhileAway.Pace"))}${sel("paceSteady", [[7, "LOREKEEPER.WhileAway.SteadyWeek"], [14, "LOREKEEPER.WhileAway.SteadyTwoWeeks"], [28, "LOREKEEPER.WhileAway.SteadyFourWeeks"]], moves === "steady" ? L.clockPace(clock) : 7)}</label>`
      + `<label class="lk-clock-away lk-clock-chance">${esc(t("LOREKEEPER.WhileAway.Odds"))}${sel("paceChance", [[3, "LOREKEEPER.WhileAway.Often"], [4, "LOREKEEPER.WhileAway.Sometimes"], [6, "LOREKEEPER.WhileAway.Rarely"]], moves === "chance" ? L.clockPace(clock) : 4)}</label>`
      + `<label class="lk-clock-away">${esc(t("LOREKEEPER.WhileAway.Most"))}${sel("awayMax", [[1, "LOREKEEPER.WhileAway.MostOne"], [2, "LOREKEEPER.WhileAway.MostTwo"], [3, "LOREKEEPER.WhileAway.MostThree"], [4, "LOREKEEPER.WhileAway.MostFour"]], L.clockAwayMax?.(clock) ?? 2)}</label>`
      + `<label class="lk-clock-away">${esc(t("LOREKEEPER.WhileAway.Heard"))}<input type="text" name="heard" maxlength="200" value="${esc(clock?.heard ?? "")}" placeholder="${esc(t("LOREKEEPER.WhileAway.HeardHint"))}" /></label>`
      + `<p class="hint lk-clock-away">${esc(t("LOREKEEPER.WhileAway.MovesHint"))}</p>`;
    return `<div class="lk-clock-form"><label>${esc(t("LOREKEEPER.FactionClock.Goal"))}<input type="text" name="goal" maxlength="120" value="${esc(clock?.goal ?? "")}" placeholder="${esc(t("LOREKEEPER.FactionClock.GoalHint"))}" autofocus /></label>`
      + `<label>${esc(t("LOREKEEPER.FactionClock.Size"))}<select name="size">${options(pick(clock?.size))}</select></label>`
      + `<label>${esc(t("LOREKEEPER.FactionClock.Tell"))}<select name="tell"><option value="gm"${tell === "gm" ? " selected" : ""}>${esc(t("LOREKEEPER.FactionClock.TellGM"))}</option><option value="table"${tell === "table" ? " selected" : ""}>${esc(t("LOREKEEPER.FactionClock.TellTable"))}</option></select></label>`
      + `<p class="hint">${esc(t("LOREKEEPER.FactionClock.TellHint"))}</p>`
      + movesHtml
      + `<fieldset class="lk-clock-then"><legend>${esc(t("LOREKEEPER.FactionClock.Then"))}</legend>`
      + `<label>${esc(t("LOREKEEPER.FactionClock.ThenGoal"))}<input type="text" name="thenGoal" maxlength="120" value="${esc(clock?.then?.goal ?? "")}" placeholder="${esc(t("LOREKEEPER.FactionClock.ThenHint"))}" /></label>`
      + `<label>${esc(t("LOREKEEPER.FactionClock.ThenSize"))}<select name="thenSize">${options(pick(clock?.then?.size))}</select></label></fieldset></div>`;
  };
  /**
   * 0.135.0: the chat line when a clock fills (L.clockFillsBetween's). For the table: the faction and the goal as players may read
   * it, nothing of what comes next. For the GM: the goal as written, and the next clock that started, if any. Escaped.
   */
  L.clockFillHtml = (fill, { t = (k) => k, forTable = false, nextOnly = false } = {}) => {
    if (!fill) return "";
    // The table was told already: the GM's note names the next clock alone (0.136.0, it said the fill twice).
    if (nextOnly) return fill.next ? `<div class="lk-whisper lk-clock-filled"><p>${esc(t("LOREKEEPER.FactionClock.NextStarts", { goal: fill.next }))}</p></div>` : "";
    const goal = forTable ? fill.shownGoal ?? fill.goal : fill.goal;
    return `<div class="lk-whisper lk-clock-filled"><p class="lk-opener">${esc(t("LOREKEEPER.FactionClock.FilledTell", { name: fill.name, goal }))}</p>`
      + (!forTable && fill.next ? `<p>${esc(t("LOREKEEPER.FactionClock.NextStarts", { goal: fill.next }))}</p>` : "")
      + (!forTable && fill.told !== "table" ? `<p class="lk-muted">${esc(t("LOREKEEPER.FactionClock.OnlyYou"))}</p>` : "") + "</div>";
  };

  // ---- 0.132.0 (lore on the map): the card a pin shows on hover, and the GM's picker ----
  /** A pin's hover card: its name and what the party knows (L.mapPinsModel's lines), when it was learned; the GM's grey pin says the party does not know it; the GM's own pin can be taken away. Escaped. */
  L.mapPinCardHtml = (pin, { isGM = false, t = (k) => k } = {}) => {
    if (!pin) return "";
    const lines = (pin.lines ?? []).filter((l) => String(l ?? "").trim());
    return `<div class="lk-token-fac lk-map-pin${pin.known ? "" : " unknown"}"><b>${esc(pin.name)}</b>`
      + (pin.known ? "" : `<span class="lk-muted">${esc(t("LOREKEEPER.MapPin.Unknown"))}</span>`)
      + (lines.length ? `<ul class="lk-map-pin-lines">${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : pin.known ? `<span class="lk-muted">${esc(t("LOREKEEPER.MapPin.Nothing"))}</span>` : "")
      + (pin.learnedWhen ? `<span class="lk-muted">${esc(t("LOREKEEPER.MapPin.Learned", { when: pin.learnedWhen }))}</span>` : "")
      // 0.135.0 (faction clocks): the shown clocks of their factions, a small pie and the goal (L.mapPinsModel's, a player's as allowed).
      + ((pin.clocks ?? []).length ? `<ul class="lk-map-pin-clocks">${pin.clocks.map((c) => `<li class="lk-fb-clock${c.done ? " done" : ""}"${/^#[0-9a-f]{6}$/i.test(c.colour ?? "") ? ` style="--fac:${c.colour}"` : ""}>${L.clockPieHtml(c, { t })}<span class="lk-fb-clock-words"><small>${esc(c.faction ?? c.name ?? "")}</small><b class="lk-fb-clock-goal">${esc(c.line ?? c.goal)}</b><small class="lk-fb-clock-count">${esc(c.label)}</small></span></li>`).join("")}</ul>` : "")
      + (isGM && pin.from === "pin" ? `<div class="lk-tf-row"><button type="button" class="lk-tf-open" data-lk-pin-remove data-key="${esc(pin.key)}">${esc(t("LOREKEEPER.MapPin.Remove"))}</button></div>` : "")
      + "</div>";
  };
  /** The GM's picker of what to pin (L.mapPinChoices), by kind, places first. Escaped. */
  L.mapPinPickHtml = (choices, { t = (k) => k } = {}) => {
    const kinds = [...new Set((choices ?? []).map((c) => c.kind))];
    const group = (kind) => `<optgroup label="${esc(t(`LOREKEEPER.Kind.${kind}`))}">${choices.filter((c) => c.kind === kind).map((c) => `<option value="${esc(c.key)}">${esc(c.name)}${c.pinned ? ` (${esc(t("LOREKEEPER.MapPin.Pinned"))})` : ""}</option>`).join("")}</optgroup>`;
    return `<div class="lk-clock-form"><label>${esc(t("LOREKEEPER.MapPin.Pick"))}<select name="key">${kinds.map(group).join("")}</select></label><p class="hint">${esc(t("LOREKEEPER.MapPin.PickHint"))}</p></div>`;
  };
  /**
   * The faction board drawn (0.56.0): each faction its colour and line, the head on
   * top, the ranks below, a hood and its clues for each one still hooded, a face and name for each unmasked, the fallen
   * struck through; the GM's buttons on each (reveal the faction, next clue, unmask, the head, the clues). HTML, escaped.
   */
  // 0.132.0 (faction clocks): `clocks` (L.factionClockViews, by faction id) draws each clock beside its faction; none passed, none drawn.
  // 0.135.0: a list of clocks for each faction (L.factionClocksHtml), on a line under its name.
  L.factionBoardHtml = (board, { isGM = false, t = (k) => k, focus = null, lit = null, clocks = null, playersSee = true } = {}) => {
    if (!board?.length) return `<div class="lk-fboard"><p class="lk-muted lk-fb-empty">${esc(t(isGM ? "LOREKEEPER.Factions.EmptyGM" : "LOREKEEPER.Factions.Empty"))}</p></div>`;
    const btn = (action, label, data, { on = false, disabled = false, title = "", cls = "" } = {}) => `<button type="button" class="lk-fb-btn${cls ? ` ${cls}` : ""}${on ? " on" : ""}" data-action="${action}"${Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("")}${disabled ? " disabled" : ""}${title ? ` title="${esc(title)}"` : ""}>${esc(label)}</button>`;
    const card = (f, c) => {
      const face = c.hooded && !isGM ? `${HOOD}<span class="lk-fb-q">?</span>` : c.img ? `<img src="${esc(c.img)}" alt="" />` : `<span class="lk-fb-init">${esc(String(c.name ?? "").split(/\s+/).map((w) => w[0] ?? "").slice(0, 2).join(""))}</span>`;
      const port = c.key && (!c.hooded || isGM) ? `<button type="button" class="lk-fb-port" data-action="openFace" data-key="${esc(c.key)}">${face}</button>` : `<span class="lk-fb-port">${face}</span>`;
      const name = c.hooded && !isGM ? `<span class="lk-fb-name unk">${esc(c.isHead ? t("LOREKEEPER.Factions.TheHead", { name: L.factionPhrase?.(f.name) ?? f.name }) : t("LOREKEEPER.Factions.Hooded"))}</span>` : `<span class="lk-fb-name">${esc(c.name)}</span>`;
      const clues = (c.clues ?? []).map((x) => (isGM ? `<li class="${x.shown ? "" : "locked"}">${esc(x.text)}</li>` : x ? `<li>${esc(x)}</li>` : `<li class="locked">${esc(t("LOREKEEPER.Factions.ClueToFind"))}</li>`)).join("");
      const acts = isGM ? `<div class="lk-fb-acts">${(c.clues ?? []).some((x) => !x.shown) && c.hooded && !c.masked ? btn("revealClue", t("LOREKEEPER.Factions.NextClue"), { id: f.id, key: c.key }) : ""}${c.masked && c.hooded ? `<span class="lk-muted">${esc(t("LOREKEEPER.Factions.MaskedNote"))}</span>` : c.byAll ? "" : btn("unmaskMember", c.hooded ? t("LOREKEEPER.Factions.Unmask") : t("LOREKEEPER.Factions.Hood"), { id: f.id, key: c.key }, { on: !c.hooded })}${btn("setHead", c.isHead ? t("LOREKEEPER.Factions.NotHead") : t("LOREKEEPER.Factions.MakeHead"), { id: f.id, key: c.key }, { on: c.isHead })}${btn("editClues", t("LOREKEEPER.Factions.EditClues"), { id: f.id, key: c.key })}</div>` : "";
      return `<div class="lk-fb-card${c.hooded ? " hooded" : ""}${c.fallen ? " fallen" : ""}${c.isHead ? " head" : ""}${lit && c.key === lit ? " lit" : ""}">${port}${name}${clues ? `<ul class="lk-fb-clues">${clues}</ul>` : ""}${acts}</div>`;
    };
    // One faction at a time (0.57.0): a row of the factions' pills, All and one each; a focus gone shows all.
    const focused = focus && board.some((f) => f.id === focus) ? focus : null;
    const parts = ['<div class="lk-fboard">', `<div class="lk-fb-chips"><button type="button" class="lk-fb-chip${focused ? "" : " on"}" data-action="focusFaction" data-id="">${esc(t("LOREKEEPER.Factions.All"))}</button>${board.map((f) => `<button type="button" class="lk-fb-chip${focused === f.id ? " on" : ""}${isGM && !f.known ? " dim" : ""}" data-action="focusFaction" data-id="${esc(f.id)}">${pill(f)}</button>`).join("")}</div>`];
    for (const f of board.filter((x) => !focused || x.id === focused)) {
      parts.push(`<section class="lk-fb-faction${isGM && !f.known ? " lk-fb-secret" : ""}"><header class="lk-fb-head">${pill(f)}${clocks ? L.factionClocksHtml(clocks[f.id] ?? null, { isGM, id: f.id, t, playersSee }) : ""}<span class="lk-fb-prog">${esc(t("LOREKEEPER.Factions.Unmasked", { n: f.unmasked, total: f.total }))}</span>`
        // Its story (0.106.0): its card and what the party learned of it, when.
        + btn("factionStory", t("LOREKEEPER.Factions.Story"), { id: f.id }, { title: t("LOREKEEPER.Factions.StoryHint"), cls: "lk-fb-story" }));
      // The hood and the red eye side by side (0.58.0), never one standing in for the other.
      // 1.28.0: the faction's own page, where it is defined.
      if (isGM) parts.push(btn("openFactionPage", t("LOREKEEPER.FactionHome.Open"), { id: f.id }, { cls: "lk-fb-page" }));
      if (isGM) parts.push(`${f.known ? "" : `<span class="lk-muted">${esc(t("LOREKEEPER.Factions.HiddenNote"))}</span>`}${btn("factionKnown", f.known ? t("LOREKEEPER.Factions.Hide") : t("LOREKEEPER.Factions.Reveal"), { id: f.id }, { on: f.known, title: !f.known ? t("LOREKEEPER.Factions.RevealHint") : f.kept ? t("LOREKEEPER.Factions.HideHintKept", { n: f.kept }) : t("LOREKEEPER.Factions.HideHint") })}`
        + btn("factionEveryone", f.shown ? t("LOREKEEPER.Factions.HoodAgain") : t("LOREKEEPER.Factions.ShowEveryone"), { id: f.id }, { on: f.shown, cls: "lk-everyone", title: f.shown ? t("LOREKEEPER.Factions.HoodAgainHint") : t("LOREKEEPER.Factions.EveryoneHint", { n: f.named ?? 0, total: f.total }) }));
      parts.push("</header>");
      if (f.about) parts.push(`<p class="lk-fb-about">${esc(f.about)}</p>`);
      parts.push('<div class="lk-fb-tree">');
      if (f.head) parts.push(`<div class="lk-fb-row">${card(f, f.head)}</div><div class="lk-fb-link"></div>`);
      parts.push(`<div class="lk-fb-row">${f.members.map((c) => card(f, c)).join("")}</div></div></section>`);
    }
    parts.push("</div>");
    return parts.join("");
  };

  /**
   * A faction's story drawn (0.106.0): its card as it stood by the session replayed (members and feuds
   * learned later faded), beside what the party learned of it, session by session, and the sessions to slide through.
   */
  L.factionStoryHtml = (story, { t = (k) => k, sessions = [], upTo = null } = {}) => {
    if (!story) return "";
    const chip = (c) => {
      const inner = c.hooded && !c.name ? `<span class="lk-fs-q">?</span>` : c.img ? `<img src="${esc(c.img)}" alt="" />` : `<span>${esc(String(c.name ?? "").split(/\s+/).map((w) => w[0] ?? "").slice(0, 2).join(""))}</span>`;
      // The GM sees a member still hooded to the players by name, dashed (found live: a "?" told the GM nothing).
      return `<span class="lk-fs-chip${c.later ? " later" : ""}${c.isHead ? " head" : ""}${c.hooded ? " hooded" : ""}" title="${esc(c.name ?? t("LOREKEEPER.Factions.Hooded"))}">${inner}</span>`;
    };
    const members = [story.head, ...story.members].filter(Boolean);
    const feud = (x) => `<li class="${x.later ? "later" : ""}"><i class="fa-solid fa-khanda" style="color:${esc(x.colour)}"></i> ${esc(x.name)}</li>`;
    const group = (g) => `<li class="lk-story-group${upTo !== null && g.index === upTo ? " on" : ""}${upTo !== null && g.index > upTo ? " later" : ""}"><b>${esc(g.label)}</b><ul>${g.rows.map((r) => `<li class="lk-story-${esc(r.kind)}">${esc(r.text)}</li>`).join("")}</ul></li>`;
    const last = Math.max(sessions.length - 1, 0);
    const at = upTo === null ? last : upTo;
    return `<div class="lk-fstory" data-id="${esc(story.id)}"><div class="lk-story-in">`
      + `<div class="lk-fs-card" style="--fac:${esc(story.colour)}"><header><i class="lk-fs-banner"></i><b>${esc(story.name)}</b></header>`
      + `${story.about ? `<p class="lk-fs-about">${esc(story.about)}</p>` : ""}`
      + `<span class="lk-fs-h">${esc(t("LOREKEEPER.Factions.StoryMembers", { n: members.filter((c) => !c.hooded && !c.later).length, total: story.total }))}</span><div class="lk-fs-chips">${members.map(chip).join("") || `<span class="lk-muted">${esc(t("LOREKEEPER.Factions.StoryNoMembers"))}</span>`}</div>`
      + `${story.feuds.length ? `<span class="lk-fs-h">${esc(t("LOREKEEPER.Factions.StoryFeuds"))}</span><ul class="lk-fs-feuds">${story.feuds.map(feud).join("")}</ul>` : ""}</div>`
      + `<div class="lk-story-list"><h4>${esc(t("LOREKEEPER.Factions.StoryTitle"))}</h4>${story.groups.length ? `<ol>${story.groups.map(group).join("")}</ol>` : `<p class="lk-muted">${esc(t("LOREKEEPER.Board.StoryNone"))}</p>`}</div>`
      + `<div class="lk-fs-replay">${sessions.length > 1 ? `<span>${esc(t("LOREKEEPER.Cork.Replay"))}</span><input type="range" min="0" max="${last}" value="${at}" data-lk-fs-replay aria-label="${esc(t("LOREKEEPER.Cork.Replay"))}" /><b>${esc(upTo === null ? t("LOREKEEPER.Cork.Now") : sessions[upTo]?.label ?? "")}</b>` : ""}`
      + `<button type="button" data-action="factionStory" data-id=""><i class="fa-solid fa-xmark"></i> ${esc(t("LOREKEEPER.Board.StoryClose"))}</button></div></div></div>`;
  };

  /** A token's factions, for its hover card (0.57.0): each pill, how far unmasked, this one's state, a link. */
  L.tokenFactionCardHtml = (card, { t = (k) => k, isGM = false, canOpen = true } = {}) => {
    if (!card) return "";
    const rows = card.factions.map((f) => `<div class="lk-tf-row">${pill(f)}${f.total !== null ? `<span class="lk-muted">${esc(t("LOREKEEPER.Factions.Unmasked", { n: f.unmasked, total: f.total }))}</span>` : ""}<span class="lk-muted">${esc(t(f.thisUnmasked ? "LOREKEEPER.Factions.ThisUnmasked" : "LOREKEEPER.Factions.ThisHooded", { name: card.name }))}</span>${isGM && !f.known ? `<span class="lk-muted">${esc(t("LOREKEEPER.Factions.HiddenNote"))}</span>` : ""}${(isGM || f.known) && canOpen ? `<button type="button" class="lk-tf-open" data-faction="${esc(f.id)}" data-key="${esc(card.key)}">${esc(t("LOREKEEPER.Factions.OpenFaction"))}</button>` : ""}</div>`).join("");
    // The GM's count of suggestions and the way to them, and a picker to put them in the right faction (0.58.0).
    const sug = isGM && card.suggestions?.length ? `<div class="lk-tf-row"><span class="lk-muted">${esc(t(card.suggestions.length === 1 ? "LOREKEEPER.Factions.SuggestedOne" : "LOREKEEPER.Factions.Suggested", { n: card.suggestions.length }))}</span><button type="button" class="lk-tf-review" data-key="${esc(card.key)}">${esc(t("LOREKEEPER.Factions.ReviewThem"))}</button></div>` : "";
    const put = isGM && card.put?.length ? `<div class="lk-tf-row"><select class="lk-tf-put" data-key="${esc(card.key)}" aria-label="${esc(t("LOREKEEPER.Factions.PutIn"))}"><option value="">${esc(t("LOREKEEPER.Factions.PutIn"))}</option>${card.put.map((p) => `<option value="${esc(p.id)}">${esc(p.everyone ? t("LOREKEEPER.Factions.PutEveryone", { name: p.name }) : p.suggested ? t("LOREKEEPER.Factions.PutSuggested", { name: p.name }) : p.name)}</option>`).join("")}</select></div>` : "";
    return `<div class="lk-token-fac"><b>${esc(card.name)}</b>${rows}${sug}${put}</div>`;
  };

  const pill = (f) => { const c = /^#[0-9a-f]{6}$/i.test(f?.colour ?? "") ? f.colour : "#d4b25f"; return `<span class="lk-fac-pill ink-${L.factionInk?.(c) ?? "dark"}" style="--fac:${c}">${esc(f?.name ?? "")}</span>`; };
  // A link's label as the Faces page writes it: no braces to end it early.
  const label = (name) => String(name ?? "").replace(/[{}]/g, "");
  /**
   * A faction's page in The Lore (0.54.0): a band of its colour, who the party knows to be of it
   * (met, each linked to their page, and when it was learned), and its feuds the party knows. Party knowledge only:
   * nothing shown here that a player has not learned or the GM shown.
   */
  L.renderFactionPage = (record, f, t, pageUuidFor, dates = null, { contentsUuid = null } = {}) => {
    const colour = /^#[0-9a-f]{6}$/i.test(f?.colour ?? "") ? f.colour : "#d4b25f";
    // A stamp { at, gameDate } (a bare moment from before the review read as one).
    const when = (stamp) => { const s = typeof stamp === "string" ? { at: stamp } : stamp; return s?.at || s?.gameDate ? `, ${esc(t("LOREKEEPER.FactionPage.Learned", { when: L.dateWords(s, dates) }))}` : ""; };
    // What anyone knows of it, from the book or in the GM's words (0.55.0), under its colour.
    const parts = [`<div class="lk-page lk-faction-page">${L.loreCrumb(contentsUuid, t, t("LOREKEEPER.Index.Factions"))}<div class="lk-fac-ribbon" style="--fac:${colour}"></div>${f?.about ? `<p class="lk-fac-about">${esc(f.about)}</p>` : ""}`];
    // A faction the GM revealed lists exactly whom the party's board unmasks, one never met too (0.58.0, the item 4:
    // the board and the page agreed on no count); a faction known only by a learned membership, those met.
    const board = (f.known || f.shown) && typeof L.factionBoard === "function" ? L.factionBoard(record, { isGM: false }).find((x) => x.id === f.id) : null;
    const unmaskedKeys = board ? new Set([board.head, ...board.members].filter((c) => c && !c.hooded && c.key).map((c) => c.key)) : null;
    const members = Object.entries(record?.subjects ?? {}).filter(([k, e]) => !e?.extra && (e?.factions ?? []).includes(f.id) && (unmaskedKeys ? unmaskedKeys.has(k)
      : L.factionSeenOn(record, f, k, null) && (typeof L.inTheLore === "function" ? L.inTheLore(record, k) : (e?.met?.count ?? 0) > 0)));
    if (members.length) {
      parts.push(`<h3>${esc(t("LOREKEEPER.FactionPage.Members"))}</h3><ul class="lk-index-list">`);
      for (const [k, e] of members) { const uuid = pageUuidFor?.(k); parts.push(`<li>${uuid ? `@UUID[${uuid}]{${label(e.name)}}` : esc(e.name)}${when(e.factionsLearnedAt?.[f.id])}</li>`); }
      parts.push("</ul>");
    } else parts.push(`<p class="lk-muted">${esc(t("LOREKEEPER.FactionPage.NoMembers"))}</p>`);
    // Those still hooded (0.56.0): how many, and each one's shown clues, never a name.
    // Only for a faction the GM revealed (review: a membership learned by a roll is no roster).
    const hooded = board ? [board.head, ...board.members].filter((c) => c?.hooded) : [];
    if (hooded.length) {
      parts.push(`<h3>${esc(t("LOREKEEPER.FactionPage.Hooded", { n: hooded.length }))}</h3>`);
      const told = hooded.map((c) => c.clues.filter(Boolean)).filter((l) => l.length);
      if (told.length) parts.push(`<ul class="lk-index-list">${told.map((l) => `<li>${esc(l.join("; "))}</li>`).join("")}</ul>`);
    }
    const ids = new Set((record?.factions ?? []).map((x) => x.id));
    const feuds = (record?.feuds ?? []).filter((x) => x.shown && (x.a === f.id || x.b === f.id) && ids.has(x.a) && ids.has(x.b));
    if (feuds.length) {
      parts.push(`<h3>${esc(t("LOREKEEPER.FactionPage.Feuds"))}</h3>`);
      for (const x of feuds) {
        const mine = x.a === f.id;
        const o = record.factions.find((y) => y.id === (mine ? x.b : x.a));
        const kind = t(`LOREKEEPER.Feud.${x.bond}`);
        // As the dossier reads it (review): only sworn turns round, "[The Snow Cloaks] sworn to them".
        const line = x.bond === "sworn" && !mine ? `${pill(o)} ${esc(kind)} ${esc(t("LOREKEEPER.FactionPage.Them"))}` : `${esc(kind.charAt(0).toUpperCase() + kind.slice(1))} ${pill(o)}`;
        parts.push(`<p>${line}${when(x.learnedAt)}</p>`);
      }
    }
    parts.push("</div>");
    return parts.join("");
  };

  /**
   * A seeded pick, so the same reveal reads the same on re-send. `used` (0.140.0): lines already heard this session are passed
   * over while the pool has any left, so a long night does not hear the same line twice.
   */
  L.opener = (skill, band, key, pool, { used = null } = {}) => {
    if (!pool?.length) return "";
    const seed = `${key}|${band}`;
    let sum = 0;
    for (const ch of seed) sum = (sum + ch.codePointAt(0)) % 100003;
    // The tier's own lines lead a pool (openerPool's `lead`): one not yet heard of those first, then of the rest (found live:
    // five secret reads in a row drew the five older lines).
    const lead = Math.min(pool.length, Math.max(0, Number(pool.lead) || 0));
    for (const part of lead ? [pool.slice(0, lead), pool.slice(lead)] : [pool]) {
      for (let i = 0; i < part.length; i += 1) { const line = part[(sum + i) % part.length]; if (!used?.has(line)) return line; }
    }
    return pool[sum % pool.length];
  };
  // ---- Hero lines (0.140.0, the 4): opening lines from a hero's own past, written by the GM ----
  /** How often a hero's own line opens their whisper, by the setting's word. */
  L.HERO_SHARES = Object.freeze({ never: 0, some: 1 / 3, half: 1 / 2, always: 1 });
  // A line keeps to a skill and a tier by its start (0.141.0): "his folk: ...",
  // "arcana few: ..." or "hunters: ..." (any knowledge roll). Short tags and the skills' own names are both read, so a file
  // written by hand imports; a line with no tier opens every tier, as 0.140.0 wrote them.
  const HERO_SKILL = { arc: "arc", arcana: "arc", his: "his", history: "his", nat: "nat", nature: "nat", rel: "rel", religion: "rel", people: "people", insight: "people", any: null };
  const HERO_TIER = { folk: "common", common: "common", hunters: "learned", learned: "learned", few: "secret", secret: "secret" };
  const HERO_TAG = /^\s*(?:(arc|arcana|his|history|nat|nature|rel|religion|people|insight|any)\b\s*)?(?:(folk|common|hunters|learned|few|secret)\b\s*)?:\s*(.+)$/i;
  const TIER_WORD = { common: "folk", learned: "hunters", secret: "few" };
  const SKILL_WORD = { arc: "arcana", his: "history", nat: "nature", rel: "religion", people: "insight" };
  /** The table's skills, Any first, and its tiers. */
  L.HERO_SKILLS = Object.freeze(["any", "his", "arc", "nat", "rel", "people"]);
  L.HERO_TIERS = Object.freeze(["common", "learned", "secret"]);
  /** A hero's lines as the GM wrote them, one a line: `skill` null for any knowledge roll, `tier` null for every tier. */
  L.heroLinesOf = (text) => String(text ?? "").split(/\r?\n/).map((raw) => {
    const m = HERO_TAG.exec(raw), tagged = !!(m && (m[1] || m[2]));
    const line = String(tagged ? m[3] : raw).replace(/\s+/g, " ").trim();
    return line ? { skill: tagged && m[1] ? HERO_SKILL[m[1].toLowerCase()] : null, tier: tagged && m[2] ? HERO_TIER[m[2].toLowerCase()] : null, line } : null;
  }).filter(Boolean);
  /** One line as it is kept ("his folk: ..."), or with the skills' own names for a file ("history folk: ..."). */
  L.heroLineText = ({ skill = null, tier = null, line = "" } = {}, { words = false } = {}) => {
    const tag = [skill ? (words ? SKILL_WORD[skill] ?? skill : skill) : (words && tier ? "any" : null), TIER_WORD[tier] ?? null].filter(Boolean).join(" ");
    return tag ? `${tag}: ${line}` : line;
  };
  /** A hero's lines as the table shows them: skill ("any" for none) to tier to lines; a line with no tier sits in all three. */
  L.heroCells = (text) => {
    const cells = Object.fromEntries(L.HERO_SKILLS.map((s) => [s, Object.fromEntries(L.HERO_TIERS.map((b) => [b, []]))]));
    for (const l of L.heroLinesOf(text)) {
      const row = cells[l.skill ?? "any"];
      for (const b of l.tier ? [l.tier] : L.HERO_TIERS) if (!row[b].includes(l.line)) row[b].push(l.line);
    }
    return cells;
  };
  /** The table's lines back as the kept text, skill by skill and tier by tier. */
  L.heroCellsText = (cells) => L.HERO_SKILLS.flatMap((s) => L.HERO_TIERS.flatMap((b) => (cells?.[s]?.[b] ?? [])
    .map((line) => L.heroLineText({ skill: s === "any" ? null : s, tier: b, line })))).join("\n");
  /** The text with one box of the table written: that skill and tier's lines become the box's, one a row. */
  L.heroCellPut = (text, skill, tier, value) => {
    const cells = L.heroCells(text);
    cells[skill][tier] = [...new Set(String(value ?? "").split(/\r?\n/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean))];
    return L.heroCellsText(cells);
  };
  /** How many lines each skill has across the party, for the skill buttons. */
  L.heroSkillCounts = (texts) => {
    const n = Object.fromEntries(L.HERO_SKILLS.map((s) => [s, 0]));
    for (const text of texts ?? []) { const c = L.heroCells(text); for (const s of L.HERO_SKILLS) for (const b of L.HERO_TIERS) n[s] += c[s][b].length; }
    return n;
  };
  /**
   * The party's lines as a file to keep or hand to another GM: `head` lines as # notes, then each hero under "## Name", their
   * lines with the skills' own names ("history folk: ..."), so it reads and edits by hand.
   */
  L.heroLinesFile = (heroes, { head = [] } = {}) => [...head.map((h) => `# ${h}`), ...(heroes ?? []).flatMap((h) => {
    const cells = L.heroCells(h.text);
    const lines = L.HERO_SKILLS.flatMap((s) => L.HERO_TIERS.flatMap((b) => cells[s][b].map((line) => L.heroLineText({ skill: s === "any" ? null : s, tier: b, line }, { words: true }))));
    return ["", `## ${h.name}`, ...lines];
  })].join("\n") + "\n";
  /**
   * The heroes in a file: "## Name" starts a hero and the lines after are theirs (a "#" line is a note); or the drafts' JSON
   * ({ campaign: [{ name, lines }] } or [{ name, lines }]). Each line kept as Lorekeeper keeps it; heroes with none left out.
   */
  L.heroLinesFromFile = (text) => {
    const src = String(text ?? "").replace(/^\uFEFF/, "");
    const keep = (name, lines) => ({ name: String(name ?? "").trim(), lines: L.heroLinesOf((lines ?? []).join("\n")).map((l) => L.heroLineText(l)) });
    let found = [];
    if (/^\s*[[{]/.test(src)) {
      try {
        const data = JSON.parse(src);
        found = (Array.isArray(data) ? data : Object.values(data ?? {}).flat()).filter((h) => h && typeof h === "object").map((h) => keep(h.name, Array.isArray(h.lines) ? h.lines.map(String) : []));
      } catch { found = []; }
    } else {
      let cur = null;
      for (const raw of src.split(/\r?\n/)) {
        const h = /^\s*##\s*(.+?)\s*#*\s*$/.exec(raw);
        if (h) { cur = { name: h[1], lines: [] }; found.push(cur); continue; }
        if (/^\s*#/.test(raw) || !cur) continue;
        cur.lines.push(raw);
      }
      found = found.map((h) => keep(h.name, h.lines));
    }
    return found.filter((h) => h.name && h.lines.length);
  };
  /** What an import would do to this party: each hero found by name (whole, else first) with their lines; names not in it. */
  L.heroImportPlan = (found, heroes) => {
    const used = new Set(), hits = [];
    for (const h of heroes ?? []) {
      const d = L.heroDraftFor({ file: (found ?? []).filter((x) => !used.has(x)) }, h.name);
      if (d) { used.add(d); hits.push({ id: h.id, name: h.name, lines: d.lines }); }
    }
    return { hits, missing: (found ?? []).filter((x) => !used.has(x)).map((x) => x.name) };
  };
  /** A hero's text with lines added, none twice (as the table sees them). */
  L.heroLinesAdd = (text, lines) => {
    const cells = L.heroCells(text), more = L.heroCells((lines ?? []).join("\n"));
    for (const s of L.HERO_SKILLS) for (const b of L.HERO_TIERS) for (const l of more[s][b]) if (!cells[s][b].includes(l)) cells[s][b].push(l);
    return L.heroCellsText(cells);
  };
  /** A hero's drafted lines (data/hero-lines.json): by the whole name, else by the first name ("Rosalind" for "Rosalind Soft-Step"). */
  L.heroDraftFor = (drafts, name, campaign = null) => {
    const norm = (n) => String(n ?? "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
    const want = norm(name), first = want.split(" ")[0];
    if (!want) return null;
    const lists = campaign && drafts?.[campaign] ? [drafts[campaign], ...Object.entries(drafts).filter(([k]) => k !== campaign).map(([, v]) => v)] : Object.values(drafts ?? {});
    for (const pass of [(d) => norm(d.name) === want, (d) => norm(d.name).split(" ")[0] === first]) {
      for (const list of lists) { const hit = (Array.isArray(list) ? list : []).find(pass); if (hit) return hit; }
    }
    return null;
  };
  /**
   * The hero's own line for this whisper, or null: on a share of reads (seeded by the face and tier, so a re-send agrees), only
   * for a roll of the hero's own (never the GM's tell or a reveal), and only a line for this tier (or for every tier). A line
   * kept to the roll's skill first, then one for any knowledge roll (never on Insight), never one heard already this session.
   */
  L.heroOpener = ({ lines = [], skill = "any", key = "", band = "", share = L.HERO_SHARES.some, used = null } = {}) => {
    if (!lines?.length || !(share > 0) || skill === "tell" || skill === "reveal") return null;
    const tierOk = (l) => !l.tier || !band || l.tier === band;
    const own = lines.filter((l) => l.skill && l.skill === skill && tierOk(l)).map((l) => l.line);
    const any = skill === "people" ? [] : lines.filter((l) => !l.skill && tierOk(l)).map((l) => l.line);
    if (!own.length && !any.length) return null;
    let sum = 0;
    for (const ch of `${key}|${band}|hero`) sum = (sum * 31 + ch.codePointAt(0)) % 100003;
    if (share < 1 && sum % 100 >= Math.round(share * 100)) return null;
    for (const fit of [own, any]) {
      for (let i = 0; i < fit.length; i += 1) { const line = fit[(sum + i) % fit.length]; if (!used?.has(line)) return line; }
    }
    return null;
  };
  /**
   * The lines of a voice for one tier (0.140.0): `LOREKEEPER.Voices.<set>.<voice>.<band>`,
   * "a|b|c", what the folk say, what hunters know or what few know; for tell and reveal, `LOREKEEPER.Voices.<set>.<voice>`.
   */
  L.voiceLines = (set, voice, band, localize) => {
    const read = (key) => { const line = localize(key); return line === key ? [] : line.split("|").map((x) => x.trim()).filter(Boolean); };
    return band ? read(`LOREKEEPER.Voices.${set}.${voice}.${band}`) : read(`LOREKEEPER.Voices.${set}.${voice}`);
  };

  /**
   * The skill's openers from the language file; any skill's when it has none. The norse set is the first one, numbered;
   * the gothic and plain sets (0.111.0) keep a skill's lines in one entry, "a|b|c".
   */
  L.openerPool = (skill, localize, { set = "norse", band = null } = {}) => {
    // 0.140.0: the tier's own lines first, then the skill's; the GM telling the party speaks in the world's voice, never as
    // "the Gamemaster tells you" (the 2); a reveal gains lines of its own.
    if (skill === "tell") { const own = L.voiceLines(set, "tell", null, localize); if (own.length) return own; }
    const extra = skill === "reveal" ? L.voiceLines(set, "reveal", null, localize) : band ? L.voiceLines(set, skill, band, localize) : [];
    const base = openerBase(skill, localize, set);
    // A skill with no lines of its own for this tier borrows any's for it, so every tier still has more than the five.
    const tier = extra.length || skill === "reveal" || !band ? extra : L.voiceLines(set, "any", band, localize);
    const pool = [...new Set([...tier, ...base])];
    if (tier.length) pool.lead = new Set(tier).size;
    return pool;
  };
  const openerBase = (skill, localize, set) => {
    // A skill or voice of the norse set's own in one entry, "a|b|c" (0.112.0: the people voice), before the numbered ones.
    const piped = (voice) => { const key = `LOREKEEPER.Openers.${set}.${voice}`; const line = localize(key); return line === key ? [] : line.split("|").map((x) => x.trim()).filter(Boolean); };
    if (set === "norse" && piped(skill).length) return piped(skill);
    if (set !== "norse") {
      const lines = (voice) => { const key = `LOREKEEPER.Openers.${set}.${voice}`; const line = localize(key); return line === key ? [] : line.split("|").map((x) => x.trim()).filter(Boolean); };
      const own = lines(skill);
      return own.length ? own : lines("any");
    }
    const read = (voice) => {
      const out = [];
      for (let n = 1; n <= 9; n += 1) {
        const key = `LOREKEEPER.Opener.${voice}.${n}`;
        const line = localize(key);
        if (line === key) break;
        out.push(line);
      }
      return out;
    };
    const own = read(skill);
    return own.length ? own : read("any");
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/render.js");
