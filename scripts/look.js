globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The look (0.103.0): the table's look, set by the GM
// (a preset, an accent, a text size, how portraits sit), and each person's own screen over it (light or dark, text size,
// spacing, contrast, motion, band shapes). The colours by role (ink.js) stay as they were; a look's preset also picks theirs.
(() => {
  const L = globalThis.Lorekeeper;

  /** The four looks: Saga hall follows Foundry's light or dark; Vellum is light; Lantern and Barovia are dark. */
  L.LOOK_PRESETS = Object.freeze({
    saga: Object.freeze({ accent: "#d9a74a", ink: "lorekeeper", surface: "auto", scale: 100 }),
    vellum: Object.freeze({ accent: "#8a4b1f", ink: "lorekeeper", surface: "light", scale: 100 }),
    lantern: Object.freeze({ accent: "#ffc857", ink: "highContrast", surface: "dark", scale: 115 }),
    barovia: Object.freeze({ accent: "#c0394b", ink: "barovia", surface: "dark", scale: 100 })
  });
  L.LOOK_PORTRAITS = Object.freeze(["round", "framed", "token"]);
  L.SCREEN_MODES = Object.freeze(["table", "light", "dark"]);
  const HEX = /^#[0-9a-f]{6}$/i;
  const scaleOf = (v, fallback) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? Math.max(80, Math.min(140, n)) : fallback; };

  /** The table's look as saved, every part checked: an unknown preset is Saga hall, an accent only a #rrggbb. */
  L.lookOf = (saved = {}) => {
    const preset = L.LOOK_PRESETS[saved?.preset] ? saved.preset : "saga";
    return { preset, accent: HEX.test(String(saved?.accent ?? "")) ? String(saved.accent).toLowerCase() : "",
      scale: scaleOf(saved?.scale, L.LOOK_PRESETS[preset].scale), portraits: L.LOOK_PORTRAITS.includes(saved?.portraits) ? saved.portraits : "round" };
  };
  /** A person's own screen as saved, every part checked. */
  L.screenOf = (saved = {}) => ({ mode: L.SCREEN_MODES.includes(saved?.mode) ? saved.mode : "table", scale: scaleOf(saved?.scale, 100),
    spacing: saved?.spacing === "compact" ? "compact" : "roomy", contrast: !!saved?.contrast, calm: !!saved?.calm, shapes: !!saved?.shapes });

  /**
   * What a look and a screen come to: the variables (the accent, the text size as a factor) and the classes put on the
   * page's body. `surface` is "light", "dark" or "auto" (Foundry's own choice).
   */
  L.lookPlan = (look = {}, screen = {}) => {
    const l = L.lookOf(look), s = L.screenOf(screen), p = L.LOOK_PRESETS[l.preset];
    const surface = s.mode === "table" ? p.surface : s.mode;
    const scale = Math.round(l.scale * s.scale / 100) / 100;
    return { surface, accent: l.accent || p.accent, scale,
      vars: { "--lk-accent": l.accent || p.accent, "--lk-scale": String(scale) },
      classes: [`lk-look-${l.preset}`, `lk-surface-${surface}`, `lk-portraits-${l.portraits}`, s.spacing === "compact" && "lk-compact", s.contrast && "lk-contrast", s.calm && "lk-calm", s.shapes && "lk-shapes"].filter(Boolean) };
  };
  /** The body classes a look puts on, to take off again. */
  L.LOOK_CLASS = /^lk-(look|surface|portraits)-[a-z]+$|^lk-(compact|contrast|calm|shapes)$/;

  /** The style sheet for a plan: its variables on the page's root. */
  L.lookCss = (plan) => `:root { ${Object.entries(plan?.vars ?? {}).map(([k, v]) => `${k}: ${v}`).join("; ")}; }`;

  /**
   * A Lorekeeper window in the plan's light or dark (Foundry's own themed classes), or left to Foundry's choice on "auto".
   * Only classes this put on are ever taken off.
   */
  L.surfaceWindow = (el, surface) => {
    if (!el?.classList) return;
    if (el.dataset.lkSurface) { el.classList.remove("themed", "theme-light", "theme-dark"); if (el.dataset.lkWas) el.classList.add(...el.dataset.lkWas.split(" ").filter(Boolean)); delete el.dataset.lkSurface; delete el.dataset.lkWas; }
    if (surface !== "light" && surface !== "dark") return;
    el.dataset.lkWas = ["themed", "theme-light", "theme-dark"].filter((c) => el.classList.contains(c)).join(" ");
    el.classList.remove("theme-light", "theme-dark");
    el.classList.add("themed", `theme-${surface}`);
    el.dataset.lkSurface = surface;
  };

  // ---- The panels: Look and feel (the table's, 4A) and Your screen (each person's, 4C) ----
  const esc = (x) => L.escape(x);
  /** Which colour role draws each band. */
  L.BAND_ROLE = Object.freeze({ common: "folk", learned: "hunters", secret: "few" });
  const MEANING = { common: "LOREKEEPER.BandMeaning.common", learned: "LOREKEEPER.BandMeaning.learned", secret: "LOREKEEPER.BandMeaning.secret" };
  /** What a band is in this world: the GM's own words for it, else the saga's. */
  L.bandMeaning = (band, { words = null, t = (k) => k } = {}) => String(words?.meaning?.[band] ?? "").trim() || t(MEANING[band]);
  const PRESET_WORDS = { saga: "LOREKEEPER.Look.Preset.saga", vellum: "LOREKEEPER.Look.Preset.vellum", lantern: "LOREKEEPER.Look.Preset.lantern", barovia: "LOREKEEPER.Look.Preset.barovia" };
  const PRESET_GROUND = { saga: "#15110f", vellum: "#f3ead8", lantern: "#0a0a0a", barovia: "#160d12" };
  // A tile's little dossier (0.104.0, Getting started): its panel and ink beside the ground and accent above.
  const PRESET_PANEL = { saga: "#211a14", vellum: "#e8dcc2", lantern: "#1b1712", barovia: "#21141a" };
  const PRESET_INK = { saga: "#efe6d8", vellum: "#2b2118", lantern: "#fff4dd", barovia: "#ecdfe4" };
  const PRESET_HINT = { saga: "LOREKEEPER.Look.PresetHintOf.saga", vellum: "LOREKEEPER.Look.PresetHintOf.vellum", lantern: "LOREKEEPER.Look.PresetHintOf.lantern", barovia: "LOREKEEPER.Look.PresetHintOf.barovia" };
  /**
   * The four looks as tiles to pick from in Getting started (0.104.0): each a little dossier drawn in
   * its own colours, its name and what it suits. A radio each, named as Getting started reads its choices.
   */
  L.lookStartTilesHtml = ({ preset = "saga", name = "lk-gs", t = (k) => k } = {}) => `<div class="lk-gs-looks">${Object.keys(L.LOOK_PRESETS).map((id) => {
    const p = L.LOOK_PRESETS[id], on = preset === id;
    return `<label class="lk-gs-look${on ? " on" : ""}"><input type="radio" name="${esc(name)}" value="${id}"${on ? " checked" : ""} />`
      + `<span class="lk-gs-mini" style="background:${PRESET_GROUND[id]};color:${PRESET_INK[id]};border-color:${p.accent}">`
      + `<span class="lk-gs-mini-head"><i style="border-color:${p.accent}"></i><b style="color:${p.accent}">${esc(t("LOREKEEPER.Look.PreviewName"))}</b></span>`
      + `<span class="lk-gs-mini-line" style="background:${PRESET_PANEL[id]}">${esc(t("LOREKEEPER.Look.PreviewLine"))}</span></span>`
      + `<b>${esc(t(PRESET_WORDS[id]))}</b><small>${esc(t(PRESET_HINT[id]))}</small></label>`; }).join("")}</div>`;
  const PORTRAIT_WORDS = { round: "LOREKEEPER.Look.PortraitStyle.round", framed: "LOREKEEPER.Look.PortraitStyle.framed", token: "LOREKEEPER.Look.PortraitStyle.token" };
  const pill = (act, value, on, label, attr = "value") => `<button type="button" class="lk-pill${on ? " on" : ""}" data-lk="${act}" data-${attr}="${esc(value)}" aria-pressed="${on}">${esc(label)}</button>`;

  /**
   * The bands in the world's own words (the GM, 0.103.0: "the band colors should also encompass the unique changes to the
   * particular wording"): each band's name, what it means here, beasts' name when they have their own, and its colour on the
   * surface the look shows, a swatch the colours by role save as any other.
   */
  L.lookBandsHtml = ({ words = null, shown = null, surface = "dark", t = (k) => k } = {}) => {
    const side = surface === "light" ? "parchment" : "dark";
    const rows = L.BANDS.map((b) => {
      const role = L.BAND_ROLE[b], value = shown?.roles?.[role]?.[side] ?? "#888888";
      const beast = words?.beasts?.[b] ? `<small class="lk-look-beast">${esc(t("LOREKEEPER.Look.BeastsCall", { name: words.beasts[b] }))}</small>` : "";
      return `<div class="lk-look-band lk-band-${b}"><span class="lk-look-band-dot lk-held lk-held-${b} on" aria-hidden="true"></span><span class="lk-set-words"><b class="lk-tier-${b}">${esc(L.bandName(b, { words, t }))}</b><small>${esc(L.bandMeaning(b, { words, t }))}</small>${beast}</span>`
        + `<input type="color" data-ink-role="${role}" data-ink-surface="${side}" value="${esc(L.inkHex?.(value) ?? value)}" aria-label="${esc(t("LOREKEEPER.Look.BandColour", { name: L.bandName(b, { words, t }) }))}" /></div>`;
    }).join("");
    return `<section class="lk-look-bands"><h4>${esc(t("LOREKEEPER.Look.Bands"))}</h4><p class="lk-muted">${esc(t("LOREKEEPER.Look.BandsLead"))}</p>${rows}<button type="button" data-lk="bandWords"><i class="fa-solid fa-signature"></i> ${esc(t("LOREKEEPER.Look.EditWords"))}</button></section>`;
  };

  /** A small face drawn in the look as it stands, for the panel's preview. */
  const previewHtml = ({ words = null, t }) => `<div class="lk-look-preview"><span class="lk-muted lk-look-label">${esc(t("LOREKEEPER.Look.Preview"))}</span>`
    + `<div class="lk-look-sample"><div class="lk-look-sample-head"><span class="lk-look-sample-face lk-face-art" aria-hidden="true">MH</span><b>Maren Holloway</b></div>`
    + L.BANDS.slice(0, 2).map((b) => `<span class="lk-look-sample-band lk-tier-${b}">${esc(L.bandName(b, { words, t, heading: true }))}</span><p>${esc(t(b === "common" ? "LOREKEEPER.Look.SampleFolk" : "LOREKEEPER.Look.SampleHunters"))}</p>`).join("")
    + `</div></div>`;

  /** Look and feel, the GM's (4A): start from a look, then the accent, the text size, the portraits, the bands; every colour below. */
  L.lookPanelHtml = ({ look = {}, words = null, shown = null, colours = "", t = (k) => k } = {}) => {
    const l = L.lookOf(look), plan = L.lookPlan(look, {});
    const tiles = Object.keys(L.LOOK_PRESETS).map((id) => { const p = L.LOOK_PRESETS[id]; return `<button type="button" class="lk-look-tile${l.preset === id ? " on" : ""}" data-lk="lookPreset" data-preset="${id}" aria-pressed="${l.preset === id}">`
      + `<span class="lk-look-swatch" style="background: linear-gradient(90deg, ${PRESET_GROUND[id]} 62%, ${p.accent} 62%)"></span>${esc(t(PRESET_WORDS[id]))}</button>`; }).join("");
    const accents = [...new Set(Object.values(L.LOOK_PRESETS).map((p) => p.accent))];
    const accent = `<div class="lk-look-row"><span>${esc(t("LOREKEEPER.Look.Accent"))}</span><span class="lk-look-accents">${accents.map((a) => `<button type="button" class="lk-look-accent${plan.accent === a ? " on" : ""}" data-lk="lookAccent" data-value="${a}" style="background:${a}" aria-label="${esc(a)}" aria-pressed="${plan.accent === a}"></button>`).join("")}`
      + `<input type="color" data-lk-look="accent" value="${esc(plan.accent)}" aria-label="${esc(t("LOREKEEPER.Look.AccentOwn"))}" /></span></div>`;
    const size = `<label class="lk-look-row"><span>${esc(t("LOREKEEPER.Look.Size"))}</span><input type="range" min="80" max="140" step="5" data-lk-look="scale" value="${l.scale}" /><output>${l.scale}%</output></label>`;
    const portraits = `<div class="lk-look-row"><span>${esc(t("LOREKEEPER.Look.Portraits"))}</span><span class="lk-pills">${L.LOOK_PORTRAITS.map((p) => pill("lookPortraits", p, l.portraits === p, t(PORTRAIT_WORDS[p]))).join("")}</span></div>`;
    return `<div class="lk-look"><p class="lk-muted">${esc(t("LOREKEEPER.Look.Lead"))}</p><div class="lk-look-split"><div class="lk-look-controls">`
      + `<h4>${esc(t("LOREKEEPER.Look.StartFrom"))}</h4><div class="lk-look-tiles">${tiles}</div><h4>${esc(t("LOREKEEPER.Look.ThenChange"))}</h4>${accent}${size}${portraits}`
      + L.lookBandsHtml({ words, shown, surface: plan.surface, t }) + `</div>${previewHtml({ words, t })}</div>`
      + `<details class="lk-look-every"><summary>${esc(t("LOREKEEPER.Look.Every"))}</summary>${colours}</details></div>`;
  };

  /** Your screen (4C): this person's own light or dark, text size, spacing, contrast, motion and band shapes. Only theirs. */
  L.screenPanelHtml = ({ screen = {}, t = (k) => k } = {}) => {
    const s = L.screenOf(screen);
    const MODE = { table: "LOREKEEPER.Screen.ModeOf.table", light: "LOREKEEPER.Screen.ModeOf.light", dark: "LOREKEEPER.Screen.ModeOf.dark" };
    const box = (key, words, hint) => `<label class="lk-set-row lk-screen-check"><span class="lk-set-words"><b>${esc(t(words))}</b><small>${esc(t(hint))}</small></span><span class="lk-set-on" aria-hidden="true">${esc(t(s[key] ? "LOREKEEPER.SettingsCopy.On" : "LOREKEEPER.SettingsCopy.Off"))}</span><input type="checkbox" role="switch" class="lk-set-switch" data-lk-screen="${key}"${s[key] ? " checked" : ""} /></label>`;
    return `<section class="lk-screen"><h4>${esc(t("LOREKEEPER.Screen.Title"))}</h4><p class="lk-muted">${esc(t("LOREKEEPER.Screen.Lead"))}</p>`
      + `<div class="lk-look-row"><span>${esc(t("LOREKEEPER.Screen.Mode"))}</span><span class="lk-pills">${L.SCREEN_MODES.map((m) => pill("screenMode", m, s.mode === m, t(MODE[m]))).join("")}</span></div>`
      + `<label class="lk-look-row"><span>${esc(t("LOREKEEPER.Screen.Size"))}</span><input type="range" min="80" max="140" step="5" data-lk-screen="scale" value="${s.scale}" /><output>${s.scale}%</output></label>`
      + `<div class="lk-look-row"><span>${esc(t("LOREKEEPER.Screen.Spacing"))}</span><span class="lk-pills">${pill("screenSpacing", "compact", s.spacing === "compact", t("LOREKEEPER.Screen.Compact"))}${pill("screenSpacing", "roomy", s.spacing === "roomy", t("LOREKEEPER.Screen.Roomy"))}</span></div>`
      + box("contrast", "LOREKEEPER.Screen.Contrast", "LOREKEEPER.Screen.ContrastHint") + box("calm", "LOREKEEPER.Screen.Calm", "LOREKEEPER.Screen.CalmHint") + box("shapes", "LOREKEEPER.Screen.Shapes", "LOREKEEPER.Screen.ShapesHint")
      + `</section>`;
  };

  /** One change to the table's look: a preset starts afresh (its accent and size, the portraits kept); anything else is one part. */
  L.lookEdit = (look = {}, { preset = null, part = null, value = null } = {}) => {
    const l = L.lookOf(look);
    if (preset && L.LOOK_PRESETS[preset]) return { preset, accent: "", scale: L.LOOK_PRESETS[preset].scale, portraits: l.portraits };
    if (part === "accent") return { ...l, accent: HEX.test(String(value ?? "")) && String(value).toLowerCase() !== L.LOOK_PRESETS[l.preset].accent ? String(value).toLowerCase() : "" };
    if (part === "scale") return { ...l, scale: scaleOf(value, l.scale) };
    if (part === "portraits") return { ...l, portraits: L.LOOK_PORTRAITS.includes(value) ? value : l.portraits };
    return l;
  };
  /** One change to a person's screen. */
  L.screenEdit = (screen = {}, part, value) => {
    const s = L.screenOf(screen);
    if (part === "mode") return { ...s, mode: L.SCREEN_MODES.includes(value) ? value : s.mode };
    if (part === "scale") return { ...s, scale: scaleOf(value, s.scale) };
    if (part === "spacing") return { ...s, spacing: value === "compact" ? "compact" : "roomy" };
    if (["contrast", "calm", "shapes"].includes(part)) return { ...s, [part]: !!value };
    return s;
  };

  /**
   * The surface one window takes (0.176.0, Chapter Plates): a face's page is read on paper, so where the look leaves the
   * choice to Foundry ("auto") the dossier takes the light surface. A look or a screen that asks for dark keeps it dark.
   */
  // A window in the frame (frame.js) is paper whatever the look or Foundry asks: its plate and tabs stay dark on their own.
  // 1.28.0: the faction's page is always paper, a page of the book.
  L.surfaceFor = (el, surface) => (L.isFramed?.(el) || el?.classList?.contains("lorekeeper-faction") ? "light" : surface === "auto" && el?.classList?.contains("lorekeeper-dossier") ? "light" : surface);

  /**
   * A face's tabs keep to one row (0.176.0). 1.61.0, the owner's ask: the row scrolls left and right (a mouse wheel scrolls it
   * too) instead of folding tabs under More, so every tab is a swipe away; the open tab is scrolled into view, and a soft
   * edge shows where more tabs wait. Run on every render.
   */
  L.tabsMore = (root) => {
    const nav = root?.querySelector?.(".lk-dossier-tabs");
    if (!nav) return;
    // A More list left by an older draw gives its tabs back.
    const old = nav.querySelector(":scope > .lk-tabs-more");
    if (old) { nav.append(...old.querySelectorAll(".lk-dossier-tab")); old.remove(); }
    const tabs = [...nav.querySelectorAll(":scope > .lk-dossier-tab")];
    tabs.forEach((b, i) => { b.dataset.lkAt ??= String(i); });
    tabs.sort((a, b) => Number(a.dataset.lkAt) - Number(b.dataset.lkAt)); nav.append(...tabs);
    nav.classList.add("lk-tabs-fit", "lk-tabs-scroll");
    const edges = () => {
      const room = nav.scrollWidth - nav.clientWidth;
      nav.classList.toggle("lk-more-left", room > 1 && nav.scrollLeft > 2);
      nav.classList.toggle("lk-more-right", room > 1 && room - nav.scrollLeft > 2);
    };
    if (!nav.lkScroll) {
      nav.lkScroll = true;
      // A mouse wheel turned over the row moves it sideways, until it reaches that end.
      nav.addEventListener("wheel", (ev) => {
        if (Math.abs(ev.deltaX) >= Math.abs(ev.deltaY)) return;
        const room = nav.scrollWidth - nav.clientWidth;
        if (room <= 1 || (ev.deltaY < 0 && nav.scrollLeft <= 0) || (ev.deltaY > 0 && nav.scrollLeft >= room - 1)) return;
        ev.preventDefault(); nav.scrollLeft += ev.deltaY;
      }, { passive: false });
      nav.addEventListener("scroll", edges, { passive: true });
      if (globalThis.ResizeObserver) new globalThis.ResizeObserver(edges).observe(nav);
    }
    const on = nav.querySelector(":scope > .lk-dossier-tab.active");
    if (on && nav.scrollWidth > nav.clientWidth + 1) {
      const a = on.getBoundingClientRect(), n = nav.getBoundingClientRect();
      if (a.left < n.left) nav.scrollLeft -= n.left - a.left + 16;
      else if (a.right > n.right) nav.scrollLeft += a.right - n.right + 16;
    }
    edges();
  };

  /** The plan this person sees now: the table's look and their own screen. */
  L.lookNow = () => L.lookPlan(L.setting?.("look") ?? {}, L.setting?.("myScreen") ?? {});

  /** Put the look on the page: the variables, the body's classes, every open Lorekeeper window's light or dark. */
  L.applyLook = (plan = null) => {
    const doc = globalThis.document; if (!doc?.body) return;
    const p = plan ?? L.lookNow();
    let style = doc.getElementById("lk-look");
    if (!style) { style = doc.createElement("style"); style.id = "lk-look"; doc.head.appendChild(style); }
    style.textContent = L.lookCss(p);
    for (const c of [...doc.body.classList]) if (L.LOOK_CLASS.test(c)) doc.body.classList.remove(c);
    doc.body.classList.add(...p.classes);
    for (const el of doc.querySelectorAll(".application.lorekeeper")) L.surfaceWindow(el, L.surfaceFor(el, p.surface));
    // The webs read their palette from the page (found live: a dossier's small web kept the dark one on a light screen).
    for (const fn of L.inkListeners ?? []) { try { fn(); } catch (err) { console.warn(`${L.ID} | look`, err); } }
  };

  if (typeof Hooks !== "undefined") {
    Hooks.once("ready", () => { try { L.applyLook(); } catch (err) { console.warn(`${L.ID} | look`, err); } });
    // Each Lorekeeper window takes the look's light or dark as it opens.
    Hooks.on("renderApplicationV2", (app, el) => { try { if (el?.classList?.contains("lorekeeper")) { L.surfaceWindow(el, L.surfaceFor(el, L.lookNow().surface)); L.tabsMore(el); globalThis.document?.fonts?.ready?.then?.(() => L.tabsMore(el)); } } catch (err) { console.warn(`${L.ID} | look`, err); } });
  }
})();

// Motion in the windows (0.155.0): the sets A and B of the Motion and Windows page. Nothing here ever hides
// words: every animation starts from a from-only frame, so Calm motion, or a screen that asks for less, simply shows the window.
(() => {
  const L = globalThis.Lorekeeper;
  const SETTLED = 8;

  /** Whether this screen wants no motion. */
  L.motionCalm = () => !!globalThis.document?.body?.classList?.contains("lk-calm") || !!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

  /** How long each of the first rows waits, so a long list is never slow: the first few land in turn, the rest are simply there. */
  L.settleDelay = (i, { limit = SETTLED, step = 42 } = {}) => (i < limit ? i * step : null);

  /** The first rows of a list settle in, one after another. */
  L.settleRows = (root, selector) => {
    if (!root?.querySelectorAll || L.motionCalm()) return 0;
    const rows = [...root.querySelectorAll(selector)].slice(0, SETTLED);
    rows.forEach((row, i) => { row.style.setProperty("--lk-i", String(i)); row.classList.add("lk-settle"); });
    return rows.length;
  };

  /** The rail's marker glides from the last tab to this one; a card that has just opened has it in place. */
  L.glideRail = (app, el) => {
    const rail = el?.querySelector?.(".lk-rail");
    if (!rail) return;
    const active = rail.querySelector(".lk-tab.active");
    const mark = globalThis.document.createElement("span");
    mark.className = "lk-rail-mark"; mark.setAttribute("aria-hidden", "true");
    rail.classList.add("lk-rail-glide"); rail.prepend(mark);
    if (!active) { mark.hidden = true; app.lkRailAt = null; return; }
    const top = active.offsetTop, from = app.lkRailAt;
    mark.style.height = `${active.offsetHeight}px`;
    mark.style.transform = `translateY(${from ?? top}px)`;
    app.lkRailAt = top;
    if (from == null || from === top || L.motionCalm()) { mark.style.transform = `translateY(${top}px)`; return; }
    void mark.offsetHeight;
    mark.classList.add("lk-rail-moving");
    mark.style.transform = `translateY(${top}px)`;
  };

  /** A number that changed rolls to its new value. `seen` is what was on screen last time, kept by the caller. */
  L.tickCounts = (seen, root, selector, keyOf) => {
    for (const el of root?.querySelectorAll?.(selector) ?? []) {
      const key = keyOf(el), now = el.textContent.trim(), was = seen.get(key);
      seen.set(key, now);
      if (was === undefined || was === now || L.motionCalm()) continue;
      const old = globalThis.document.createElement("span"), next = globalThis.document.createElement("span");
      old.className = "lk-tick-old"; old.textContent = was; old.setAttribute("aria-hidden", "true");
      next.className = "lk-tick-new"; next.textContent = now;
      el.replaceChildren(old, next); el.classList.add("lk-tick");
    }
  };

  /** The main card, after each draw: the rail, the page easing in on a change of tab, and its counts. */
  L.cardMotion = (app, el) => {
    const tab = app.state?.tab ?? "", first = app.lkTab === undefined, changed = !first && app.lkTab !== tab;
    app.lkTab = tab;
    L.glideRail(app, el);
    app.lkCounts ??= new Map();
    L.tickCounts(app.lkCounts, el, ".lk-rail .lk-tab-count", (c) => c.closest("[data-tab]")?.dataset.tab ?? "");
    if (!changed && !first) return;
    const body = el.querySelector(".lk-body");
    if (!body) return;
    if (changed && !L.motionCalm()) body.classList.add("lk-pane-in");
    L.settleRows(body, ".lk-face, .lk-session-past > li, .lk-secret");
  };

  /** A faction clock's new slices land, once: what each clock showed is kept for this sitting. */
  const clocks = new Map();
  L.landClocks = (root) => {
    for (const pie of root?.querySelectorAll?.(".lk-clock-pie") ?? []) {
      const slices = [...pie.querySelectorAll(".lk-clock-slice")];
      const key = pie.getAttribute("aria-label")?.replace(/\d+/g, "") ?? "";
      const on = slices.filter((s) => s.classList.contains("on")).length, was = clocks.get(key);
      clocks.set(key, on);
      if (was === undefined || on <= was || L.motionCalm()) continue;
      slices.filter((s) => s.classList.contains("on")).slice(was).forEach((s) => s.classList.add("lk-slice-land"));
    }
  };

  /** When this person last opened a window of the story, in this world, and the mark moved on to now. 0 the first time. */
  L.storySeenTake = (kind, now = Date.now()) => {
    const all = { ...(L.setting?.("storySeen") ?? {}) }, key = `${game.world?.id ?? "world"}.${kind}`, was = Number(all[key]) || 0;
    all[key] = now;
    Promise.resolve(game.settings.set(L.ID, "storySeen", all)).catch((err) => console.warn(`${L.ID} | story seen`, err));
    return was;
  };

  /** A line of text inks in, word by word, once. */
  L.inkWords = (el, { wait = 0, step = 40 } = {}) => {
    if (!el || L.motionCalm()) return 0;
    const words = el.textContent.split(/(\s+)/), frag = globalThis.document.createDocumentFragment();
    let i = 0;
    for (const part of words) {
      if (!part.trim()) { frag.append(part); continue; }
      const span = globalThis.document.createElement("span");
      span.className = "lk-ink-word"; span.style.animationDelay = `${wait + i++ * step}ms`; span.textContent = part; frag.append(span);
    }
    el.replaceChildren(frag);
    return i;
  };
})();

// The night's scroll (1.23.0, the owner's pick "Scroll" of the Table Motion Picks): Begin tonight unrolls from a wooden roller and
// its rows ink in; a saga just written bleeds in word by word with a wax seal at its foot. Inked motion (~/Game/docs/inked-motion.md):
// only transform, opacity, clip-path and a short blur move, each plays once, and Less motion or a screen that asks for less shows
// the end at once. Nothing here writes to the world.
(() => {
  const L = globalThis.Lorekeeper;
  const doc = () => globalThis.document;

  /** The scroll's times, in ms. Inked's unroll, ink-in, stagger and seal; a long saga still ends by `sagaEnd`. */
  L.SCROLL = Object.freeze({
    unroll: 600, rollerFade: 300, rowsAt: 400, rowsEnd: 1800, ink: 550, stagger: 250,
    wordStep: 70, wordsMax: 80, lineStep: 250, lineWords: 10, blockAt: 600, seal: 450, sealLead: 150, sagaEnd: 4000
  });
  /** Whether the windows may move here: not with Less motion, nor on a screen that asks for less. Chat also asks the moments setting. */
  L.scrollMotion = ({ chat = false } = {}) => !L.motionCalm?.() && (!chat || L.setting?.("moments") !== false);

  /**
   * When each of Begin tonight's `n` rows starts to ink in: one after another by the Inked stagger, closer together when there
   * are many (a sibling module's rows too), so the whole opening is over by `rowsEnd`. Pure.
   */
  L.scrollRowDelays = (n, { at = L.SCROLL.rowsAt, stagger = L.SCROLL.stagger, end = L.SCROLL.rowsEnd, ink = L.SCROLL.ink } = {}) => {
    const count = Math.max(0, Math.floor(Number(n) || 0));
    const step = count > 1 ? Math.min(stagger, Math.max(0, end - at - ink) / (count - 1)) : 0;
    return Array.from({ length: count }, (_, i) => Math.round(at + i * step));
  };

  /**
   * A saga's bleed-in: when each word starts, when the seal lands and when it is all over. Up to `wordsMax` words come word by
   * word (closer together as they grow, never past the end); a longer saga comes line by line, `lines[i]` being the line word i
   * sits on (ten words a line when none are given); a very long one comes as one block. Always over by `sagaEnd`. Pure.
   */
  L.bleedPlan = (words, { lines = null } = {}) => {
    const S = L.SCROLL, n = Math.max(0, Math.floor(Number(words) || 0));
    // The words must be dry `seal - sealLead` before the end, so the seal has its time.
    const last = S.sagaEnd - (S.seal - S.sealLead) - S.ink;
    let mode = "words", delays = [];
    if (n > S.blockAt) { mode = "block"; delays = Array.from({ length: n }, () => 0); }
    else if (n > S.wordsMax) {
      mode = "lines";
      const lineOf = Array.from({ length: n }, (_, i) => (Number.isFinite(lines?.[i]) ? Math.max(0, Math.floor(lines[i])) : Math.floor(i / S.lineWords)));
      // Lines as they are numbered on the page may skip (a blank line): count the ones that hold words, in order.
      const order = [...new Set(lineOf)].sort((a, b) => a - b), count = order.length;
      const step = count > 1 ? Math.min(S.lineStep, last / (count - 1)) : 0;
      delays = lineOf.map((l) => Math.round(order.indexOf(l) * step));
    } else {
      const step = n > 1 ? Math.min(S.wordStep, last / (n - 1)) : 0;
      delays = Array.from({ length: n }, (_, i) => Math.round(i * step));
    }
    const dry = (delays.length ? Math.max(...delays) : 0) + (n ? S.ink : 0);
    const seal = Math.max(0, dry - S.sealLead);
    return { mode, delays, seal, end: seal + S.seal };
  };

  /** The number on a saga's seal: the session it was written as, else the number in its name ("Session 14"), else none. Pure. */
  L.sagaSealNumber = ({ number = null, name = "" } = {}) => {
    const n = Math.round(Number(number));
    if (Number.isFinite(n) && n > 0) return n;
    const m = /(?:^|\D)(\d{1,4})(?:\D|$)/.exec(String(name ?? ""));
    return m ? Number(m[1]) : null;
  };
  /** The seal of a saga page, or of the card that told of it. */
  L.sagaSealOf = (doc0) => L.sagaSealNumber({ number: doc0?.flags?.[L.ID]?.number, name: doc0?.name ?? "" });
  /** The seal's HTML: the session's number in wax, or a quill when it has none. `t` words its hover. Pure. */
  L.waxSealHtml = (n, { t = (k) => k } = {}) => {
    const seal = L.sagaSealNumber({ number: n });
    return seal ? `<span class="lk-wax-seal" title="${L.escape(t("LOREKEEPER.Saga.SessionN", { n: seal }))}">${seal}</span>`
      : `<span class="lk-wax-seal" aria-hidden="true"><i class="fa-solid fa-feather-pointed"></i></span>`;
  };
  /**
   * Whether a chat card is new enough to move: it arrived on this screen under four seconds ago (`made`, kept when it was
   * created here), else by its own time when this screen did not see it made. Pure.
   */
  L.cardIsNew = (message, now = Date.now(), made = null) => {
    const at = Number(made) || Number(message?.timestamp) || 0;
    return at > 0 && Math.abs(now - at) < 4000;
  };

  // ---- on the page ----
  /** The moments running now, each with a way to end it at once; a click or a key anywhere ends them all. */
  const running = new Set();
  const endAll = () => { for (const end of [...running]) { try { end(); } catch (err) { console.warn(`${L.ID} | scroll`, err); } } };
  const listen = (on) => {
    const d = doc(); if (!d?.addEventListener) return;
    for (const type of ["pointerdown", "keydown"]) d[on ? "addEventListener" : "removeEventListener"](type, endAll, true);
  };
  /** Keep a moment until `ms` has passed or someone clicks; `end` runs once either way. */
  const keep = (ms, end) => {
    let timer = null;
    const once = () => { if (!running.delete(once)) return; globalThis.clearTimeout?.(timer); if (!running.size) listen(false); end(); };
    if (!running.size) listen(true);
    running.add(once);
    timer = globalThis.setTimeout?.(once, Math.max(0, ms));
    return once;
  };
  /** Take a moment's delay off an element, leaving no empty style behind. */
  const settle = (el, ...classes) => {
    el.classList.remove(...classes); el.style.removeProperty("--lk-d");
    if (!el.getAttribute?.("style")) el.removeAttribute?.("style");
  };
  /** How many moments are running (the tests and the live check read it). */
  L.scrollRunning = () => running.size;
  /** End every running moment at once, as a click does. */
  L.scrollFinish = () => endAll();

  /**
   * Begin tonight unrolls: the window opens downward from a wooden roller that travels with the opening edge and then fades,
   * and its rows ink in one after another. Call it from the window's first draw only. Returns whether it plays.
   */
  L.scrollOpen = (el, { rows = ".lk-begin-group, .lk-begin-row" } = {}) => {
    if (!el?.classList || !L.scrollMotion()) return false;
    const S = L.SCROLL;
    // 1.29.0: the dry paper unrolling (the owner's scroll take A).
    L.sound?.("scroll");
    // Hidden until Foundry has placed the window (it does so after this draw); the wait ends by itself if nothing follows.
    el.classList.add("lk-scroll-wait");
    // A group's name comes with its first row.
    const list = [...(el.querySelectorAll?.(rows) ?? [])];
    const turns = list.filter((r) => !r.classList.contains("lk-begin-group"));
    const delays = L.scrollRowDelays(turns.length);
    let turn = 0;
    for (const r of list) {
      const d = delays[Math.min(turn, delays.length - 1)] ?? S.rowsAt;
      if (!r.classList.contains("lk-begin-group")) turn += 1;
      r.style.setProperty("--lk-d", `${d}ms`);
      r.classList.add("lk-scroll-row");
    }
    let roller = null;
    const end = keep(S.rowsEnd + 80, () => {
      roller?.remove();
      el.classList.remove("lk-scroll-wait", "lk-scroll-open");
      el.classList.add("lk-scroll-done");
      for (const r of list) settle(r, "lk-scroll-row");
    });
    globalThis.setTimeout?.(() => {
      try {
        if (!el.isConnected || !running.has(end)) return;
        const box = el.getBoundingClientRect();
        roller = doc().createElement("div");
        roller.className = "lk-scroll-roller"; roller.setAttribute("aria-hidden", "true");
        Object.assign(roller.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
        roller.append(doc().createElement("i"));
        (el.parentElement ?? doc().body).append(roller);
        el.classList.remove("lk-scroll-wait");
        el.classList.add("lk-scroll-open");
      } catch (err) { console.warn(`${L.ID} | scroll`, err); end(); }
    }, 30);
    return true;
  };

  /** Each word of `el` in a span of its own; an element inside it (a link) counts as one word. Returns them in order. */
  const wrapWords = (el) => {
    const d = doc(), units = [];
    for (const node of [...el.childNodes]) {
      if (node.nodeType === 1) { units.push(node); continue; }
      if (node.nodeType !== 3) continue;
      const frag = d.createDocumentFragment();
      for (const part of node.textContent.split(/(\s+)/)) {
        if (!part.trim()) { frag.append(part); continue; }
        const span = d.createElement("span");
        span.dataset.lkWord = "1"; span.textContent = part; frag.append(span); units.push(span);
      }
      node.replaceWith(frag);
    }
    return units;
  };
  /** The words as they were. */
  const unwrapWords = (el, units) => {
    for (const u of units) {
      if (u.dataset?.lkWord) u.replaceWith(u.textContent);
      else settle(u, "lk-bleed-w");
    }
    el.normalize?.();
  };
  /** The line each word sits on, by where it was laid out; null when the page has not laid it out yet. */
  const linesOf = (units) => {
    if (!units.length || !units[0].isConnected || !units[0].getClientRects?.().length) return null;
    const tops = units.map((u) => Math.round(u.getBoundingClientRect().top));
    const order = [...new Set(tops)].sort((a, b) => a - b);
    return tops.map((top) => order.indexOf(top));
  };

  /**
   * A saga bleeds in under its seal: the words of `root`'s story dry in one after another and the wax seal lands at the foot.
   * `state` belongs to whoever shows the saga and is kept across its redraws: the first call starts the clock, a redraw goes on
   * from where it was, and once over (or with motion off) nothing moves again. A click or a key anywhere ends it at once.
   */
  L.bleedIn = (root, state = {}, { chat = false, now = Date.now(), words = ".lk-wrap-story, .lk-saga-card > p" } = {}) => {
    if (!root?.querySelector || state.done) return false;
    if (!L.scrollMotion({ chat })) { state.done = true; return false; }
    const story = root.querySelector(words), seal = root.querySelector(".lk-wax-seal");
    if (!story && !seal) { state.done = true; return false; }
    state.at ??= now;
    const gone = Math.max(0, now - state.at);
    const units = story ? wrapWords(story) : [];
    const plan = L.bleedPlan(units.length, { lines: units.length > L.SCROLL.wordsMax ? linesOf(units) : null });
    if (gone >= plan.end) { if (story) unwrapWords(story, units); state.done = true; return false; }
    units.forEach((u, i) => { u.style.setProperty("--lk-d", `${plan.delays[i] - gone}ms`); u.classList.add("lk-bleed-w"); });
    if (seal) { seal.style.setProperty("--lk-d", `${plan.seal - gone}ms`); seal.classList.add("lk-seal-lands"); }
    // 1.29.0: the pen while the words come, the stamp as the seal lands; a redraw that goes on stays quiet (the sound once).
    if (gone < 250) { if (units.length) L.sound?.("pen", { dur: Math.min(1.8, Math.max(0.4, (plan.seal ?? plan.end) / 1000)) }); if (seal) L.sound?.("stamp", { delay: Math.max(0, (plan.seal ?? 0) / 1000) }); }
    keep(plan.end - gone + 80, () => {
      state.done = true;
      if (story) unwrapWords(story, units);
      if (seal) settle(seal, "lk-seal-lands");
    });
    return true;
  };

  // ---- which sagas are new ----
  /** The sagas written on this screen since it loaded, and where each has bled in already. */
  const written = new Set(), bled = new Set();
  /** End the session wrote this page just now. */
  L.sagaWrittenNow = (page) => { if (page?.uuid) written.add(page.uuid); };
  /** A place ("end", "wrap") takes its one bleed-in of a saga written here: a fresh state the first time, a finished one after. */
  L.sagaBleedTake = (place, page) => {
    const key = `${place}|${page?.uuid ?? ""}`;
    if (!page?.uuid || !written.has(page.uuid) || bled.has(key)) return { done: true };
    bled.add(key);
    return {};
  };

  /** The saga's card in chat: when it is new on this screen its words bleed in and its seal lands, once. */
  const cards = new Map(), made = new Map();
  L.sagaCardMade = (message, now = Date.now()) => { if (message?.flags?.[L.ID]?.saga && message.id) made.set(message.id, now); };
  L.sagaCardBleed = (message, html, { now = Date.now() } = {}) => {
    if (!message?.flags?.[L.ID]?.saga) return false;
    const card = html?.querySelector?.(".lk-saga-card");
    if (!card) return false;
    // One clock a card: Foundry may draw a new message twice (the log and the notice over the map), and both keep time.
    let state = cards.get(message.id);
    if (!state) { state = L.cardIsNew(message, now, made.get(message.id)) ? {} : { done: true }; cards.set(message.id, state); }
    return L.bleedIn(card, state, { chat: true, now });
  };
  /** Play the bleed-in again on the newest saga card in this screen's chat log (the demo). */
  L.sagaCardReplay = () => {
    const all = doc()?.querySelectorAll?.(".chat-message .lk-saga-card") ?? [];
    const card = all[all.length - 1];
    return card ? L.bleedIn(card, {}, { chat: true }) : false;
  };

  /**
   * Play a moment of the night again, for the GM, changing nothing in the world:
   * `game.modules.get("the-lorekeeper").api.motion.demo("begin")` opens Begin tonight afresh (it unrolls; nothing runs until its
   * button is pressed), and `demo("saga")` opens The session, wrapped on the newest saga with its words bleeding in under the seal
   * (a few stand-in lines when no saga is written yet; `{ text, n }` gives your own words and number, a long text to see it come
   * line by line), and plays the newest saga card in this screen's chat again. With motion off each simply shows its end.
   */
  L.motionDemo = (name, opts = {}) => {
    if (!globalThis.game?.user?.isGM) return null;
    const moving = L.scrollMotion();
    if (name === "begin") return L.demoBeginTonight?.() ? { moment: "begin", moving } : null;
    if (name === "saga") return L.demoSagaBleed?.(opts) ? { moment: "saga", moving, card: L.sagaCardReplay() } : null;
    return null;
  };

  if (typeof Hooks !== "undefined") {
    Hooks.on("createChatMessage", (message) => { try { L.sagaCardMade(message); } catch (err) { console.warn(`${L.ID} | saga card`, err); } });
    Hooks.on("renderChatMessageHTML", (message, html) => { try { L.sagaCardBleed(message, html); } catch (err) { console.warn(`${L.ID} | saga card`, err); } });
  }
})();

// ---- 1.28.0: the bound book (the owner's picks cover A, pages A) ----
// Lorekeeper as a book of its own campaign, like the Bestiary's: a painted board that swings open on its spine once a sitting
// onto a contents page, and pages with the campaign's furniture (Raiders runes and wood, Strahd's red margin, Vecna's violet
// rules, a plain book for any other world). The board is a picture (assets/book/<book>-board.webp); its name is live text.
(() => {
  const L = globalThis.Lorekeeper;
  /** The four books: each campaign's, and one for any other world. */
  // 1.29.0 (the owner's themes plan): the four campaign themes all three modules share, by these ids. Lorekeeper decides the
  // theme: the GM's own pick (world setting `theme`), else the campaign pack (Raiders, Strahd, Vecna), else a pack's tone
  // (norse or gothic), else the Scholar's. api.theme() tells the Bestiary and the Emporium.
  L.BOOK_IDS = Object.freeze(["norse", "gothic", "lich", "scholar"]);
  L.THEME_IDS = L.BOOK_IDS;
  L.BOOKS = Object.freeze({
    norse: Object.freeze({ title: "LOREKEEPER.Book.Title.norse", rule: "ᛚᛟᚱᛖ · ᛟᚠ · ᚦᛖ · ᚷᚱᛖᛃ · ᛊᛖᚨ", mark: "᛫" }),
    gothic: Object.freeze({ title: "LOREKEEPER.Book.Title.gothic", rule: "✠", mark: "·" }),
    lich: Object.freeze({ title: "LOREKEEPER.Book.Title.lich", rule: "✦ ◦ ✦", mark: "·" }),
    scholar: Object.freeze({ title: "LOREKEEPER.Book.Title.scholar", rule: "❧", mark: "·" })
  });
  const CAMPAIGN_THEME = Object.freeze({ raiders: "norse", strahd: "gothic", vecna: "lich" });
  /** The theme (pure): the GM's own pick, else the campaign's, else the pack's tone, else the Scholar's. */
  L.themeOf = ({ pick = "auto", campaign = null, tone = null } = {}) => (L.THEME_IDS.includes(pick) ? pick
    : CAMPAIGN_THEME[campaign] ?? (L.THEME_IDS.includes(tone) ? tone : "scholar"));
  /** Which book a campaign keeps (pure), as before 1.29.0 but by theme: Raiders norse, Strahd gothic, Vecna lich, else scholar. */
  L.bookOf = (campaign) => L.themeOf({ campaign, tone: L.THEME_IDS.includes(campaign) ? campaign : null });
  L.themeNow = () => {
    const campaign = L.campaignNow?.() ?? null;
    let tone = null; try { tone = L.packById?.(campaign)?.tone ?? null; } catch { tone = null; }
    return L.themeOf({ pick: L.setting?.("theme") ?? "auto", campaign, tone });
  };
  L.bookNow = () => L.themeNow();
  /** The book's name: the GM's own, else the campaign's. */
  L.bookTitleOf = (book, own = "", t = (k) => k) => String(own ?? "").trim() || t(L.BOOKS[L.bookOf(book)].title);
  L.bookTitleNow = (t) => L.bookTitleOf(L.bookNow(), L.setting?.("bookTitle") ?? "", t);
  /**
   * The contents page (pure): the three rooms as chapters (the gear left out), each door a line with its count; the open room's
   * lines carry their hint. `rooms` is L.roomsModel's for each room id; the open one is `open`.
   */
  L.bookContents = (roomsById = {}, open = "table") => ["before", "table", "after"].filter((id) => roomsById[id]).map((id, i) => {
    const m = roomsById[id];
    return { id, n: i + 1, label: m.roomLabel, sub: m.rooms.find((r) => r.id === id)?.sub ?? "", on: id === open,
      lines: m.doors.map((d) => ({ action: d.action, tab: d.tab, label: d.label, hint: id === open ? d.hint : "", count: d.countLabel, wait: d.tab === "lore" && !!d.count, isTab: d.isTab })),
      also: id === open ? m.also.map((d) => ({ action: d.action, label: d.label, hint: d.hint })) : [] };
  });
  /** The opening words of the newest saga for the title page (pure): tags gone, whole words, at most `most` letters. */
  L.bookSince = (html, most = 260) => {
    // The first paragraph that reads as prose (a full stop and eight words or more): a saga may open on a list of places.
    const paras = [...String(html ?? "").matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => m[1]);
    const prose = paras.find((p) => { const w = p.replace(/<[^>]+>/g, " ").trim(); return /[.!?]/.test(w) && w.split(/\s+/).length >= 8; });
    const text = String(prose ?? html ?? "").replace(/<(h[1-6]|figure|table)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
    if (text.length <= most) return text;
    const cut = text.slice(0, most);
    const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    return stop > most * 0.5 ? cut.slice(0, stop + 1) : `${cut.slice(0, cut.lastIndexOf(" "))}…`;
  };
  /** Whether the board should swing on this opening (pure): once a sitting, not when calm, not when the GM turned it off. */
  L.bookSwingNow = ({ seen = false, calm = false, on = true } = {}) => !!on && !seen && !calm;
  /**
   * The board: laid over the contents page, it swings open on its spine (1.15 s, the Bestiary's curve) and goes. A click or a key
   * ends it at once. `host` is the element the page sits in (it must be position: relative).
   */
  L.bookBoard = (host, { title = "", book = "other", onDone = null, keep = false } = {}) => {
    if (!host || host.querySelector(".lk-bboard")) return null;
    const board = document.createElement("div");
    board.className = `lk-bboard lk-bboard-${L.bookOf(book)}`;
    board.setAttribute("aria-hidden", "true");
    board.innerHTML = `<span class="lk-bboard-title">${L.escape(title)}</span>`;
    host.append(board);
    host.classList.add("lk-boarding");
    let done = false, anim = null;
    const end = () => { if (done) return; done = true; try { anim?.cancel?.(); } catch { /* gone */ } board.remove(); host.classList.remove("lk-boarding"); globalThis.removeEventListener?.("keydown", end, true); onDone?.(); };
    board.addEventListener("click", end);
    globalThis.addEventListener?.("keydown", end, true);
    // Two halves (found live: a back face does not draw in every browser): the leather turns to edge-on, then its inside, an
    // endpaper, settles over the left leaf. 1.15 s in all with a beat held shut first, the Bestiary's timing.
    const first = () => {
      anim = board.animate?.([{ transform: "perspective(1800px) rotateY(0deg)" }, { transform: "perspective(1800px) rotateY(-90deg)" }], { duration: 460, delay: 100, easing: "cubic-bezier(0.55, 0, 1, 0.45)", fill: "forwards" });
      if (!anim) return setTimeout(end, 0);
      anim.onfinish = () => {
        if (done) return;
        board.classList.add("lk-bboard-back");
        anim = board.animate([{ transform: "perspective(1800px) rotateY(-90deg)" }, { transform: "perspective(1800px) rotateY(-178deg)" }], { duration: 690, easing: "cubic-bezier(0, 0.55, 0.45, 1)", fill: "forwards" });
        anim.onfinish = () => setTimeout(end, 80);
      };
    };
    L.sound?.("cover");
    first();
    // A stuck animation never leaves the board over the contents; `keep` (a check or a demo) holds it until clicked.
    if (!keep) setTimeout(end, 2600);
    return board;
  };
})();

// ---- 1.29.0: the book's sounds (the owner's picks: the Bestiary's soft six, scroll A dry paper, tick A pencil mark) ----
// Copied from the Bestiary's book-world.js (never shared at runtime): made in the browser, no audio files, one low-pass at this
// player's loudness (client setting `sound`, 0 to 100, under Foundry's interface volume). Nothing plays before the browser
// lets audio start (the first click); the same sound twice within a moment plays once. Never speech.
(() => {
  const L = globalThis.Lorekeeper;
  let ctx = null;
  const lastPlayed = new Map();
  const ear = () => {
    try {
      if (!ctx) { const A = globalThis.AudioContext ?? globalThis.webkitAudioContext; if (!A) return null; ctx = new A(); }
      if (ctx.state === "suspended") { ctx.resume?.(); if (ctx.state === "suspended") return null; }
      return ctx;
    } catch { return null; }
  };
  /** This player's loudness (pure): their own share times Foundry's interface volume, each 0 to 1. */
  L.soundLoudness = (mine = 40, ui = 1) => Math.max(0, Math.min(1, (Number(mine) || 0) / 100)) * (Number.isFinite(Number(ui)) ? Math.max(0, Math.min(1, Number(ui))) : 1);
  const loudness = () => { let ui = 1; try { ui = Number(game.settings.get("core", "globalInterfaceVolume")); } catch { ui = 1; } return L.soundLoudness(L.setting?.("sound") ?? 40, ui); };
  let noiseBuf = null, grainBuf = null;
  const buffers = (a) => {
    if (noiseBuf?.sampleRate === a.sampleRate) return;
    const n = a.sampleRate * 2; noiseBuf = a.createBuffer(1, n, a.sampleRate); grainBuf = a.createBuffer(1, n, a.sampleRate);
    const d = noiseBuf.getChannelData(0), g = grainBuf.getChannelData(0); let on = 0;
    for (let i = 0; i < n; i++) { d[i] = Math.random() * 2 - 1; if (Math.random() < 0.004) on = Math.random() < 0.6 ? 1 : 0.2; g[i] = (Math.random() * 2 - 1) * on; on *= 0.9993; }
  };
  const out = (a, cut = 1900) => { const g = a.createGain(), lp = a.createBiquadFilter(); g.gain.value = 0.42 * loudness(); lp.type = "lowpass"; lp.frequency.value = cut; g.connect(lp).connect(a.destination); return g; };
  const noise = (a, t, dur, dest, { type = "bandpass", f = 1200, to = 0, q = 0.7, attack = 0.005, gain = 0.3, flutter = 0, grain = false } = {}) => {
    buffers(a);
    const src = a.createBufferSource(); src.buffer = grain ? grainBuf : noiseBuf; src.loop = true;
    const flt = a.createBiquadFilter(); flt.type = type; flt.Q.value = q; flt.frequency.setValueAtTime(f, t); if (to) flt.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = a.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt).connect(g);
    if (flutter) {
      const lfo = a.createOscillator(), depth = a.createGain(), ripple = a.createGain();
      lfo.type = "triangle"; lfo.frequency.setValueAtTime(flutter, t); lfo.frequency.linearRampToValueAtTime(flutter * 0.55, t + dur); depth.gain.value = 0.45; ripple.gain.value = 0.6;
      lfo.connect(depth).connect(ripple.gain); g.connect(ripple).connect(dest); lfo.start(t); lfo.stop(t + dur + 0.05);
    } else g.connect(dest);
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
  };
  const tone = (a, t, f0, f1, dur, gain, dest) => {
    const o = a.createOscillator(), g = a.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.02);
  };
  const SOUNDS = {
    // The board swings over the spine (air), then lands on the left: Lorekeeper's board turns in 1.15 s, the thump at 1.15.
    cover: (a, t) => { const d = out(a); noise(a, t + 0.2, 0.8, d, { f: 900, to: 260, attack: 0.25, gain: 0.22 }); tone(a, t + 1.15, 120, 62, 0.3, 0.55, d); noise(a, t + 1.15, 0.22, d, { type: "lowpass", f: 320, gain: 0.3 }); },
    shut: (a, t) => { const d = out(a); noise(a, t, 0.55, d, { f: 380, to: 900, q: 0.6, attack: 0.3, gain: 0.2 }); tone(a, t + 0.66, 130, 58, 0.34, 0.7, d); noise(a, t + 0.66, 0.25, d, { type: "lowpass", f: 280, gain: 0.38 }); },
    page: (a, t) => { const d = out(a); noise(a, t, 0.42, d, { f: 1500, to: 3600, q: 0.55, attack: 0.08, gain: 0.22, flutter: 34 }); noise(a, t + 0.4, 0.12, d, { type: "lowpass", f: 380, gain: 0.12 }); },
    pen: (a, t, { dur = 1.4 } = {}) => { const d = out(a); let x = t; while (x < t + dur) { const len = 0.05 + Math.random() * 0.09; noise(a, x, len, d, { grain: true, f: 3600 + Math.random() * 1800, q: 2.2, attack: 0.01, gain: 0.22 }); x += len + 0.02 + Math.random() * 0.06; } },
    blot: (a, t) => { const d = out(a); noise(a, t, 0.2, d, { type: "lowpass", f: 520, gain: 0.3, attack: 0.012 }); tone(a, t, 150, 90, 0.1, 0.12, d); },
    stamp: (a, t) => { const d = out(a); tone(a, t, 150, 85, 0.14, 0.7, d); noise(a, t, 0.07, d, { f: 800, q: 0.9, gain: 0.3 }); },
    // Scroll, the owner's take A: dry paper unrolling for a second with a little crackle, settling with a soft flap.
    scroll: (a, t) => { const d = out(a); noise(a, t, 1.05, d, { f: 2400, to: 1100, q: 0.5, attack: 0.12, gain: 0.2, flutter: 22 }); let x = t + 0.05; while (x < t + 0.95) { noise(a, x, 0.03, d, { grain: true, f: 3000 + Math.random() * 1500, q: 1.6, attack: 0.004, gain: 0.12 }); x += 0.05 + Math.random() * 0.09; } noise(a, t + 1.0, 0.14, d, { type: "lowpass", f: 420, gain: 0.16 }); },
    // Tick, take A: a pencil mark, very soft.
    tick: (a, t) => { const d = out(a, 5200); noise(a, t, 0.035, d, { grain: true, f: 4200, q: 2.5, attack: 0.002, gain: 0.35 }); noise(a, t + 0.035, 0.02, d, { f: 2600, q: 2, attack: 0.002, gain: 0.08 }); }
  };
  L.SOUND_NAMES = Object.freeze(Object.keys(SOUNDS));
  /** One of the book's sounds after `delay` seconds; false when silent, not yet allowed, or played a moment ago. */
  L.sound = (name, { delay = 0, dur } = {}) => {
    try {
      const play = SOUNDS[name]; if (!play || !(loudness() > 0)) return false;
      const now = Date.now(); if (now - (lastPlayed.get(name) ?? 0) < 150) return false; lastPlayed.set(name, now);
      const a = ear(); if (!a) return false;
      play(a, a.currentTime + Math.max(0, Number(delay) || 0), { dur });
      return true;
    } catch (err) { console.warn(`${L.ID} | sound`, err); return false; }
  };
  // The browser lets audio start on the first click or key: the context is made then, and nothing before.
  for (const ev of ["pointerdown", "keydown"]) globalThis.addEventListener?.(ev, () => { try { ear(); } catch { /* no audio */ } }, { once: true, capture: true });
})();

// ---- 1.29.0: a face drawn in by the pen (the owner's pick A, the Bestiary's moment) and the seal's ring (pick A) ----
// The first time this viewer opens a face met since they began keeping the book, its portrait is uncovered stroke by stroke as
// an ink sketch with the nib at the working edge, then its colours come up (about 1.6 s). Calm motion, Moments off or a
// screen that asks for less: the portrait simply stands there. Only opacity, transform and clip-path move.
(() => {
  const L = globalThis.Lorekeeper;
  /**
   * Whether to draw this face (pure). `store` is { since, keys } kept in this browser; `metAt` the face's first meeting.
   * The very first opening only starts the book (nothing already met is drawn); after it, a face met since is drawn once.
   */
  L.faceDrawTake = (store, key, metAt) => {
    const at = Date.parse(metAt ?? "");
    if (!store || !Number.isFinite(Number(store.since))) return { draw: false, store: { since: Date.now(), keys: key ? [key] : [] } };
    const keys = Array.isArray(store.keys) ? store.keys : [];
    if (!key || keys.includes(key)) return { draw: false, store };
    const draw = Number.isFinite(at) && at >= Number(store.since);
    return { draw, store: { since: Number(store.since), keys: [...keys, key].slice(-600) } };
  };
  /** The pen's strokes (pure): `n` slanted bands across the picture, each a clip-path from nothing to whole, in turn over `span` ms. */
  L.faceStrokes = (n = 6, span = 1050) => Array.from({ length: n }, (_, i) => {
    const x0 = (i / n) * 120 - 10, x1 = ((i + 1) / n) * 120 - 10;
    return { at: Math.round((i / n) * span), dur: Math.round(span / n), start: `polygon(${x0}% 0%, ${x0}% 0%, ${x0 - 20}% 100%, ${x0 - 20}% 100%)`, full: `polygon(${x0}% 0%, ${x1}% 0%, ${x1 - 20}% 100%, ${x0 - 20}% 100%)`, from: [x0, i % 2 ? 100 : 0], to: [x1 - 10, i % 2 ? 0 : 100] };
  });
  const FILTER = '<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true" id="lk-sketch-defs"><filter id="lk-sketch" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="0" result="g"/><feGaussianBlur in="g" stdDeviation=".9" result="b"/><feConvolveMatrix in="b" order="3" kernelMatrix="-1 -1 -1 -1 8 -1 -1 -1 -1" divisor="1" bias="0" preserveAlpha="true" result="e"/><feComponentTransfer in="e" result="l"><feFuncR type="linear" slope="-7" intercept="1.02"/><feFuncG type="linear" slope="-7" intercept="1.02"/><feFuncB type="linear" slope="-7" intercept="1.02"/></feComponentTransfer><feComponentTransfer in="g" result="t"><feFuncR type="linear" slope=".42" intercept=".6"/><feFuncG type="linear" slope=".42" intercept=".6"/><feFuncB type="linear" slope=".42" intercept=".6"/></feComponentTransfer><feBlend in="l" in2="t" mode="multiply"/></filter></svg>';
  /** Draw a portrait in with the pen; `img` must be loaded and shown. True when the moment started. */
  L.drawFace = (img) => {
    try {
      if (!img?.isConnected || !img.naturalWidth || !img.parentElement || !img.animate) return false;
      if (!globalThis.document.getElementById("lk-sketch-defs")) globalThis.document.body.insertAdjacentHTML("beforeend", FILTER);
      const host = img.parentElement, cs = getComputedStyle(img);
      if (getComputedStyle(host).position === "static") host.style.position = "relative";
      const box = globalThis.document.createElement("div");
      box.className = "lk-sk"; box.setAttribute("aria-hidden", "true");
      Object.assign(box.style, { left: `${img.offsetLeft}px`, top: `${img.offsetTop}px`, width: `${img.offsetWidth}px`, height: `${img.offsetHeight}px`, borderRadius: cs.borderRadius });
      const span = 1050, strokes = L.faceStrokes(6, span), moves = [];
      for (const s of strokes) {
        const el = globalThis.document.createElement("div"); el.className = "lk-sk-stroke"; el.style.backgroundImage = `url(${JSON.stringify(img.currentSrc || img.src)})`;
        box.append(el);
        moves.push(el.animate([{ clipPath: s.start }, { clipPath: s.full }], { delay: s.at, duration: s.dur, easing: "linear", fill: "both" }));
      }
      const nib = globalThis.document.createElement("i"); nib.className = "lk-sk-nib"; box.append(nib);
      const frames = strokes.flatMap((s, i) => [{ left: `${s.from[0]}%`, top: `${s.from[1]}%`, offset: i / strokes.length }, { left: `${s.to[0]}%`, top: `${s.to[1]}%`, offset: Math.min(1, (i + 0.98) / strokes.length) }]);
      moves.push(nib.animate(frames, { duration: span, easing: "linear", fill: "both" }));
      moves.push(nib.animate([{ opacity: 0 }, { opacity: 1, offset: 0.04 }, { opacity: 1, offset: 0.96 }, { opacity: 0 }], { duration: span, fill: "both" }));
      host.append(box);
      const fade = { delay: span + 60, duration: 520, easing: "ease-out", fill: "both" };
      // The picture waits blank while the pen works, then its colours come up as the sketch goes (found live: it rose too soon).
      moves.push(img.animate([{ opacity: 0 }, { opacity: 0, offset: (span + 60) / (span + 580) }, { opacity: 1 }], { duration: span + 580, easing: "ease-out", fill: "both" }));
      moves.push(box.animate([{ opacity: 1 }, { opacity: 0 }], fade));
      L.sound?.("pen", { dur: span / 1000 });
      const done = () => { box.remove(); for (const m of moves) { try { m.cancel(); } catch { /* gone */ } } img.style.opacity = ""; };
      setTimeout(done, span + 700);
      box.addEventListener("click", done);
      return true;
    } catch (err) { console.warn(`${L.ID} | the pen`, err); return false; }
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/look.js");
