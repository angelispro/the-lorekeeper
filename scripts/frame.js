globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The window frame ("Paper under the plate", the owner's pick of 2026-11-17, spec ~/Game/docs/window-look.md): a dark
// title plate with a trim line, a tab strip in the cover colour, and everything under it on paper, the same in Angel's
// Emporium and Bestiary. The table colour (one choice a GM makes once) sets the cover, plate, trim and rubric. A window
// wears the frame when its id is in L.FRAMED; the stylesheet's last block ("Window frame") draws it.
(() => {
  const L = globalThis.Lorekeeper;
  const esc = (x) => L.escape(String(x ?? ""));
  const HEX = /^#[0-9a-f]{6}$/i;

  /** The four table colours of the spec. Sea and Blood are the colours the windows already wore (Strahd's is Blood). */
  L.TABLE_COLOURS = Object.freeze({
    sea: Object.freeze({ cover: "#121b2c", plate: "#1c2a45", trim: "#d3ae5e", rubric: "#8f2f24" }),
    blood: Object.freeze({ cover: "#1c0e15", plate: "#4a0f13", trim: "#d8d2c8", rubric: "#8f1a1f" }),
    forest: Object.freeze({ cover: "#101a14", plate: "#1d3326", trim: "#c9b56a", rubric: "#7a3b1a" }),
    slate: Object.freeze({ cover: "#17191d", plate: "#2a2e36", trim: "#c3c9d3", rubric: "#434d5e" })
  });
  /** The four parts a table colour sets. */
  L.TABLE_PARTS = Object.freeze(["cover", "plate", "trim", "rubric"]);
  /** The modules that share the look, whose choice this one follows while its own is unset. Their setting has the same name. */
  L.TABLE_SIBLINGS = Object.freeze(["grand-bazaar", "the-bestiary"]);
  /** The fixed paper colours the own colours are checked against. */
  const PAPER = "#efe5cf", ON_PLATE = "#f3ecd8";

  const known = (id) => id === "own" || !!L.TABLE_COLOURS[id];
  /** A GM's own four colours, each a #rrggbb, else Sea's. */
  L.tableOwnOf = (own = {}) => Object.fromEntries(L.TABLE_PARTS.map((p) => [p, HEX.test(String(own?.[p] ?? "")) ? String(own[p]).toLowerCase() : L.TABLE_COLOURS.sea[p]]));

  /**
   * The table colour in force (window-look.md, "The table colour"): this module's own choice; unset, a sibling module's;
   * else what the campaign suggests (it never forces one); else Sea. `source` says which, for the panel to tell the GM.
   */
  L.tableColourOf = ({ choice = "", own = {}, sibling = null, suggested = null } = {}) => {
    const pick = known(choice) ? { id: choice, own, source: "set" }
      : known(sibling?.choice) ? { id: sibling.choice, own: sibling.own ?? {}, source: "sibling", from: sibling.module }
        : L.TABLE_COLOURS[suggested] ? { id: suggested, own: {}, source: "campaign" } : { id: "sea", own: {}, source: "default" };
    return { ...pick, colours: pick.id === "own" ? L.tableOwnOf(pick.own) : { ...L.TABLE_COLOURS[pick.id] } };
  };

  /** Pairs on the plate and the paper that would be hard to read (the spec's 4.5 to 1; the trim line and a tab's 3 to 1). */
  L.tableHard = (c = {}) => {
    const ratio = (a, b) => (L.contrast ? L.contrast(a, b) : 21);
    return [ratio(ON_PLATE, c.plate) < 4.5 && "plate", ratio(ON_PLATE, c.cover) < 4.5 && "cover", ratio(c.trim, c.plate) < 3 && "trim", ratio(c.rubric, PAPER) < 4.5 && "rubric"].filter(Boolean);
  };

  /** The ink tick, drawn in the rubric: a picture can not read a variable, so each table colour writes its own. */
  L.tableTick = (rubric) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='M6 12.5l4 4l8-9.5' fill='none' stroke='${HEX.test(rubric) ? rubric : L.TABLE_COLOURS.sea.rubric}' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round'/></svg>`)}")`;

  /** The page's variables for a table colour: what the frame reads, on the root. */
  L.tableCss = (colours = L.TABLE_COLOURS.sea) => `:root { ${L.TABLE_PARTS.map((p) => `--lk-table-${p}: ${HEX.test(colours[p]) ? colours[p] : L.TABLE_COLOURS.sea[p]}`).join("; ")}; --lk-table-tick: ${L.tableTick(colours.rubric)}; }`;

  // ---- In Foundry ----
  const setting = (module, key) => { try { return globalThis.game?.settings?.settings?.has?.(`${module}.${key}`) ? globalThis.game.settings.get(module, key) : undefined; } catch { return undefined; } };
  /** A sibling module's choice, the first one installed and on that has made one. */
  const siblingNow = () => {
    for (const module of L.TABLE_SIBLINGS) {
      if (!globalThis.game?.modules?.get?.(module)?.active) continue;
      const choice = setting(module, "tableColour");
      if (known(choice)) return { module, choice, own: setting(module, "tableColourOwn") ?? {} };
    }
    return null;
  };
  /** What the campaign suggests: its pack's own word, else Blood for Curse of Strahd (the colour its windows wore). */
  const suggestedNow = () => {
    const id = L.campaignNow?.() ?? null;
    const pack = (L.packs?.() ?? []).find((p) => p.id === id);
    return L.TABLE_COLOURS[pack?.tableColour] ? pack.tableColour : id === "strahd" ? "blood" : null;
  };
  /** The table colour in force here, now. */
  L.tableNow = () => L.tableColourOf({ choice: L.setting?.("tableColour") ?? "", own: L.setting?.("tableColourOwn") ?? {}, sibling: siblingNow(), suggested: suggestedNow() });

  /** Put the table colour on the page: the variables, and a body class naming it (lk-table-set when the GM chose it). */
  L.applyTable = () => {
    const doc = globalThis.document; if (!doc?.body) return null;
    const now = L.tableNow();
    let style = doc.getElementById("lk-table");
    if (!style) { style = doc.createElement("style"); style.id = "lk-table"; doc.head.appendChild(style); }
    style.textContent = L.tableCss(now.colours);
    for (const c of [...doc.body.classList]) if (/^lk-table-/.test(c)) doc.body.classList.remove(c);
    doc.body.classList.add(`lk-table-${now.id}`);
    if (now.source === "set" || now.source === "sibling") doc.body.classList.add("lk-table-set");
    return now;
  };

  // ---- The windows that wear the frame ----
  const t = (k, data) => (globalThis.game?.i18n ? (data ? game.i18n.format(k, data) : game.i18n.localize(k)) : k);
  const CARD_WORDS = { lore: "LOREKEEPER.Tab.Lore", faces: "LOREKEEPER.Tab.Faces", scene: "LOREKEEPER.Tab.Scene", map: "LOREKEEPER.Tab.Map", session: "LOREKEEPER.SessionTab.Tab", settings: "LOREKEEPER.Tab.Settings" };
  /**
   * Each framed window by its id, and the short word at the plate's right: the card's open tab (Look and feel by its own
   * name), Settings for a player's window, Getting started for the first-run window. The plate itself says Lorekeeper.
   */
  L.FRAMED = Object.freeze({
    // 1.25.0: a room's own page says the room's name.
    "the-lorekeeper-card": (app) => (app?.state?.tab === "room" ? `LOREKEEPER.Room.${app?.state?.room ?? "table"}` : app?.state?.tab === "settings" && app?.state?.settingsGroup === "colours" ? "LOREKEEPER.Frame.Look" : app?.state?.tab === "settings" && app?.state?.settingsGroup === "voices" && app?.state?.settingsDesk && !app?.state?.settingsTools ? "LOREKEEPER.SettingsTab.voices" : app?.state?.tab === "settings" && L.PREP_PAGES?.includes(app?.state?.settingsGroup) ? `LOREKEEPER.SettingsTab.${app.state.settingsGroup}` : CARD_WORDS[app?.state?.tab] ?? "LOREKEEPER.Tab.Lore"),
    "the-lorekeeper-colours": () => "LOREKEEPER.Tab.Settings",
    "the-lorekeeper-getting-started": () => "LOREKEEPER.GettingStarted.Title",
    // 1.17.0: the two windows of the night's start and end, from the usability looks.
    "the-lorekeeper-begin": () => "LOREKEEPER.Frame.Begin",
    "the-lorekeeper-saga-end": () => "LOREKEEPER.Frame.End",
    // 1.19.2 (found live): The session, wrapped was dark ink on Foundry's dark window; it wears the paper like the rest of the night.
    "the-lorekeeper-wrap-up": () => "LOREKEEPER.Frame.Wrap",
    // 1.29.0 (the owner's themes pick B, every window): Sessions and What happened wear the paper and the theme too.
    "the-lorekeeper-sessions": () => "LOREKEEPER.Sessions.Title",
    "the-lorekeeper-timeline": () => "LOREKEEPER.Happened.Title",
    // 1.31.0: the Dramatis Personae and Play them wear the paper and the campaign's theme like the rest.
    "the-lorekeeper-cast": () => "LOREKEEPER.CastBook.Title",
    "the-lorekeeper-play": () => "LOREKEEPER.PlayCard.Title",
    // 1.32.0 (the owner's "1,2,3"): every other window of Lorekeeper wears it too. First the windows of the table:
    "the-lorekeeper-night": () => "LOREKEEPER.Night.Glance",
    "the-lorekeeper-web": () => (globalThis.game?.user?.isGM ? "LOREKEEPER.Web.Title" : "LOREKEEPER.Frame.Home"),
    "the-lorekeeper-board": () => "LOREKEEPER.Board.QuestionsTitle",
    "the-lorekeeper-gallery": () => "LOREKEEPER.Rail.Gallery",
    "the-lorekeeper-whoknows": () => "LOREKEEPER.WhoKnows.Title",
    "the-lorekeeper-party-ties": () => "LOREKEEPER.TieDesk.Title",
    "the-lorekeeper-slip": () => "LOREKEEPER.Slip.Title",
    "the-lorekeeper-check": () => "LOREKEEPER.LoreCheck.Title",
    "the-lorekeeper-map-ties": () => "LOREKEEPER.MapTies.Title",
    "the-lorekeeper-preview": () => "LOREKEEPER.Preview.Title",
    // then the windows of setup and tidying, opened now and then:
    "the-lorekeeper-ties": () => "LOREKEEPER.Review.Title",
    "the-lorekeeper-gaps": () => "LOREKEEPER.Gaps.Title",
    "the-lorekeeper-catch-up": () => "LOREKEEPER.CatchUp.Title",
    "the-lorekeeper-spoilers": () => "LOREKEEPER.Spoiler.Title",
    "the-lorekeeper-health": () => "LOREKEEPER.Health.Title",
    "the-lorekeeper-rehearsal": () => "LOREKEEPER.Rehearse.Title",
    "the-lorekeeper-backups": () => "LOREKEEPER.Backups.Title",
    "the-lorekeeper-whats-new": () => "LOREKEEPER.WhatsNew.Title",
    "the-lorekeeper-homes": () => "LOREKEEPER.Home.Title",
    "the-lorekeeper-try": () => "LOREKEEPER.Try.Title",
    "the-lorekeeper-facts": () => "LOREKEEPER.Facts.Title",
    "the-lorekeeper-band-words": () => "LOREKEEPER.BandWords.Title",
    "the-lorekeeper-hero-lines": () => "LOREKEEPER.HeroLines.Title",
    "the-lorekeeper-board-look": () => "LOREKEEPER.Board.Look",
    "the-lorekeeper-voice-writer": () => "LOREKEEPER.VoiceWriter.Title",
    "the-lorekeeper-prose-install": () => "LOREKEEPER.ProseInstall.Title",
    // 1.38.0: the tables the players roll.
    "the-lorekeeper-tables": () => "LOREKEEPER.Frame.Tables",
    // 1.47.0: the voice library and the writer of a voice of your own.
    "the-lorekeeper-sizeup-voices": () => "LOREKEEPER.SizeLib.Title",
    "the-lorekeeper-sizeup-writer": () => "LOREKEEPER.SizeLib.WriterTitle",
    "the-lorekeeper-voice-lines": () => "LOREKEEPER.VoiceLines.Title"
  });
  /** The rows each window of the table settles in as it opens (1.32.0). */
  L.SETTLE_ROWS = Object.freeze({ "the-lorekeeper-night": ".lk-night-face", "the-lorekeeper-board": ".lk-board-q", "the-lorekeeper-gallery": ".lk-gallery-face",
    "the-lorekeeper-whoknows": "tbody tr", "the-lorekeeper-party-ties": ".lk-pt-row, li", "the-lorekeeper-gaps": "li", "the-lorekeeper-check": "li", "the-lorekeeper-tables": ".lk-tables-row" });
  /** Windows whose id carries a face (1.32.0): framed by the start of the id. The dossier and a faction's page keep their own book pages. */
  L.FRAMED_PREFIX = Object.freeze({ "the-lorekeeper-lore-writer-": () => "LOREKEEPER.Frame.WriteLore" });
  const framedWord = (id) => L.FRAMED[id] ?? Object.entries(L.FRAMED_PREFIX).find(([p]) => String(id ?? "").startsWith(p))?.[1] ?? null;
  /** Whether a window wears the frame. */
  L.isFramed = (el) => !!framedWord(el?.id);

  /** Dress one framed window after it draws: the class, the module's name on the plate, the window's word beside it. */
  L.frameWindow = (app, el) => {
    if (!el?.classList || !L.isFramed(el)) return false;
    el.classList.add("lk-frame");
    const header = el.querySelector(":scope > .window-header"), title = header?.querySelector(".window-title");
    if (!title) return true;
    title.textContent = t("LOREKEEPER.Title");
    let word = header.querySelector(":scope > .lk-frame-word");
    if (!word) { word = globalThis.document.createElement("span"); word.className = "lk-frame-word"; title.after(word); }
    word.textContent = t(framedWord(el.id)(app));
    return true;
  };

  // ---- The table colour in Settings (the GM's Look and feel) and Getting started ----
  const PART_WORDS = { cover: ["LOREKEEPER.Table.Part.cover", "LOREKEEPER.Table.PartHint.cover"], plate: ["LOREKEEPER.Table.Part.plate", "LOREKEEPER.Table.PartHint.plate"],
    trim: ["LOREKEEPER.Table.Part.trim", "LOREKEEPER.Table.PartHint.trim"], rubric: ["LOREKEEPER.Table.Part.rubric", "LOREKEEPER.Table.PartHint.rubric"] };
  const NAMES = { sea: "LOREKEEPER.Table.sea", blood: "LOREKEEPER.Table.blood", forest: "LOREKEEPER.Table.forest", slate: "LOREKEEPER.Table.slate", own: "LOREKEEPER.Table.own" };
  /** A small plate in a table colour: its cover, its plate with the trim line, a rubric word on paper. */
  const swatch = (c) => `<span class="lk-table-swatch" aria-hidden="true" style="--sw-cover:${c.cover};--sw-plate:${c.plate};--sw-trim:${c.trim};--sw-rubric:${c.rubric}"><i></i><b></b></span>`;
  /** The four colours and Your own as tiles to pick from, named as Getting started reads its choices when `name` is given. */
  // Getting started offers the four alone: Your own needs its colours, which only Settings has room for.
  L.tableTilesHtml = ({ id = "sea", own = {}, name = "", t: tr = (k) => k } = {}) => `<div class="lk-table-tiles" role="${name ? "radiogroup" : "group"}">${[...Object.keys(L.TABLE_COLOURS), ...(name ? [] : ["own"])].map((x) => {
    const c = x === "own" ? L.tableOwnOf(own) : L.TABLE_COLOURS[x], on = id === x;
    return name ? `<label class="lk-table-tile${on ? " on" : ""}"><input type="radio" name="${esc(name)}" value="${x}"${on ? " checked" : ""} />${swatch(c)}<span>${esc(tr(NAMES[x]))}</span></label>`
      : `<button type="button" class="lk-table-tile${on ? " on" : ""}" data-lk="tableColour" data-value="${x}" aria-pressed="${on}">${swatch(c)}<span>${esc(tr(NAMES[x]))}</span></button>`;
  }).join("")}</div>`;

  /** The GM's table colour: why the one in force is in force, the tiles, and Your own's four colours when it is picked. */
  L.tableColourHtml = ({ now = L.tableColourOf(), t: tr = (k) => k, siblingTitle = "" } = {}) => {
    const why = now.source === "sibling" ? tr("LOREKEEPER.Table.FromSibling", { module: siblingTitle || now.from || "" })
      : now.source === "campaign" ? tr("LOREKEEPER.Table.FromCampaign") : now.source === "default" ? tr("LOREKEEPER.Table.Unset") : "";
    const hard = now.id === "own" ? L.tableHard(now.colours) : [];
    const own = now.id !== "own" ? "" : `<div class="lk-table-own">${L.TABLE_PARTS.map((p) => `<label class="lk-set-row"><span class="lk-set-words"><b>${esc(tr(PART_WORDS[p][0]))}</b><small>${esc(tr(PART_WORDS[p][1]))}</small></span>`
      + `<input type="color" data-lk-table-own="${p}" value="${esc(now.colours[p])}" />${hard.includes(p) ? `<span class="lk-hard">${esc(tr("LOREKEEPER.Colours.Hard"))}</span>` : ""}</label>`).join("")}</div>`;
    return `<section class="lk-table"><h4>${esc(tr("LOREKEEPER.Table.Title"))}</h4><p class="lk-muted">${esc(tr("LOREKEEPER.Table.Lead"))}${why ? ` ${esc(why)}` : ""}</p>`
      + L.tableTilesHtml({ id: now.id, own: now.own, t: tr }) + own
      + (now.source === "set" ? `<button type="button" class="lk-link-button" data-lk="tableColour" data-value="">${esc(tr("LOREKEEPER.Table.Clear"))}</button>` : "") + `</section>`;
  };

  /** The panel's table colour controls: a tile saves the choice, a colour of Your own saves on change. Bound once per panel. */
  L.bindTablePanel = (root, host = {}) => {
    if (!root?.addEventListener || root.__lkTable) return;
    root.__lkTable = true;
    root.addEventListener("click", (ev) => {
      const btn = ev.target?.closest?.('[data-lk="tableColour"]');
      if (!btn || !globalThis.game?.user?.isGM) return;
      ev.preventDefault(); ev.stopPropagation();
      const value = btn.dataset.value ?? "";
      // Your own starts from the colour in force, so nothing jumps.
      const first = value === "own" && !Object.keys(L.setting?.("tableColourOwn") ?? {}).length ? game.settings.set(L.ID, "tableColourOwn", L.tableNow().colours) : null;
      Promise.resolve(first).then(() => game.settings.set(L.ID, "tableColour", value)).then(() => host.rerender?.()).catch((err) => console.warn(`${L.ID} | table colour`, err));
    }, true);
    root.addEventListener("change", (ev) => {
      const part = ev.target?.dataset?.lkTableOwn;
      if (!part || !globalThis.game?.user?.isGM) return;
      const own = { ...L.tableOwnOf(L.setting?.("tableColourOwn") ?? {}), [part]: ev.target.value };
      Promise.resolve(game.settings.set(L.ID, "tableColourOwn", own)).then(() => host.rerender?.()).catch((err) => console.warn(`${L.ID} | table colour`, err));
    });
  };

  if (typeof Hooks !== "undefined") {
    Hooks.once("ready", () => { try { L.applyTable(); } catch (err) { console.warn(`${L.ID} | table colour`, err); } });
    // A sibling module changing its choice reaches this one too, and so does a new campaign (its suggestion).
    // A world setting saved for the first time is created, not updated: both reach here.
    const reread = (s) => { try { if (/^(grand-bazaar|the-bestiary)\.tableColour|^the-lorekeeper\.campaign$/.test(s?.key ?? "")) L.applyTable(); } catch { /* not ours */ } };
    Hooks.on("createSetting", reread);
    Hooks.on("updateSetting", reread);
    Hooks.on("renderApplicationV2", (app, el, context, options) => {
      try { L.frameWindow(app, el); } catch (err) { console.warn(`${L.ID} | frame`, err); }
      // 1.32.0: the windows of the table settle in as they open, like What happened and the cast (Less motion: still).
      try { const rows = L.SETTLE_ROWS[app?.id]; if (rows && options?.isFirstRender) L.settleRows?.(el, rows); } catch (err) { console.warn(`${L.ID} | settle`, err); }
    });
  }
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/frame.js");
