globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Ink: each user's own text colours. The Lorekeeper's pages, card, whispers
// and web read these variables; Foundry's own text is touched only when the
// user sets it, for skins that leave a dialog unreadable.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

  const COLOUR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%]+\)|[a-z]{3,20})$/i;
  const NOT_A_COLOUR = /^(transparent|inherit|unset|initial|revert|currentcolor|none|auto)$/i;
  const colour = (v, fallback) => { const s = String(v ?? "").trim(); return COLOUR.test(s) && !NOT_A_COLOUR.test(s) ? s : fallback; };
  L.inkColour = colour;
  /** Something typed in a colour box that is no colour ("#ff00z"): refused, not saved as nothing (0.49.0). Empty is how a colour is cleared. */
  L.inkTypo = (value) => {
    const s = String(value ?? "").trim();
    if (!s) return false;
    // The browser knows every colour name; a word it does not ("blah") is a typo too (review).
    return globalThis.CSS?.supports ? !globalThis.CSS.supports("color", s) : !colour(s, "");
  };

  /**
   * The roles every Lorekeeper text colour plays (0.41.0), each with today's
   * colour on a dark surface (the window, a dark chat card, The Web, the
   * dossier) and on parchment (The Lore's pages, the slip, a light chat card).
   * `css` names the variables: the dark one, then the parchment one.
   */
  L.INK_ROLES = Object.freeze([
    { id: "text", dark: "#f1e6cf", parchment: "#2b2215", css: ["--lk-ink", "--lk-ink-light"] },
    { id: "quiet", dark: "#b8ad97", parchment: "#5a4630", css: ["--lk-dim", "--lk-dim-light"] },
    { id: "headings", dark: "#d4b25f", parchment: "#2f5a2a", chat: "#d4b25f", css: ["--lk-gold", "--lk-gold-light"] },
    // The bands in the Bestiary's inks, green, ochre and red, the same in both modules (0.193.0).
    { id: "folk", dark: "#8fb27c", parchment: "#3f5a2a", chat: "#8fb27c", css: ["--lk-folk", "--lk-folk-light"] },
    { id: "hunters", dark: "#d9a441", parchment: "#7a5a1a", chat: "#d9a441", css: ["--lk-hunters", "--lk-hunters-light"] },
    { id: "few", dark: "#d2584a", parchment: "#8a2a1a", chat: "#d2584a", css: ["--lk-few", "--lk-few-light"] },
    { id: "threads", dark: "#e07870", parchment: "#8f3b33", chat: "#e07870", css: ["--lk-rose", "--lk-rose-light"] }
  ].map((r) => Object.freeze(r)));
  L.INK_SURFACES = Object.freeze(["dark", "parchment"]);
  /** What each surface's background is, for the contrast mark. */
  L.INK_GROUND = Object.freeze({ dark: "#15110f", parchment: "#eadfc6" });
  /**
   * Chat (0.125.0): its text and quiet text are Foundry's own chat colours, and the roles with a
   * `chat` colour (headings, the bands, threads) get one colour each, fitted to whatever chat sits behind it. Journal
   * pages and windows no longer reach into chat. The chat roles, and Foundry's dark and light chat grounds as measured
   * on this screen (the defaults until a card has been drawn).
   */
  L.INK_CHAT_ROLES = Object.freeze(L.INK_ROLES.filter((r) => r.chat).map((r) => r.id));
  L.INK_CHAT_GROUND = Object.freeze({ dark: "#26221e", light: "#e8e1d4" });
  L.chatGround ??= { ...L.INK_CHAT_GROUND };
  /** Foundry's chat text on each, as measured too: only the colours panel's samples use it. */
  L.INK_CHAT_TEXT = Object.freeze({ dark: "#e7e1d6", light: "#1f1b16" });
  L.chatText ??= { ...L.INK_CHAT_TEXT };

  // The 0.40.0 Ink window filled every box with these and saved them all, so a value equal to one was never a choice.
  const OLD_DEFAULTS = Object.freeze({ ink: "#f1e6cf", dim: "#b8ad97", gold: "#d4b25f", rose: "#e07870", inkLight: "#2b2215" });
  /** Ink from before 0.41.0 (seven named colours) as roles, the old defaults left to follow the table; ink already in roles passes through. */
  /**
   * The bands' old preset colours (tan, blue, purple and their kin) and what each became (0.193.0): a world that picked a
   * preset saved its colours, so the new inks reach it only through this. A colour the GM chose by hand is not on the list
   * and stays as it was. Pure.
   */
  L.BAND_MOVED = Object.freeze({"folk": {"#c9b48a": "#8fb27c", "#8a6a1e": "#3f5a2a", "#ffe08a": "#b4e89c", "#5c420a": "#1f4a12", "#d6c08e": "#9fb08a", "#7a5a14": "#3a4a2a", "#cdb98d": "#93b886", "#6f5a20": "#35552a"}, "hunters": {"#8fb3c9": "#d9a441", "#3c5a78": "#7a5a1a", "#a6d8ff": "#ffcf5c", "#163a63": "#5a3a00", "#a9b8c9": "#c9a253", "#34465e": "#6a4a12", "#8fc3d6": "#d6aa52", "#2c5566": "#6e5216"}, "few": {"#c792d6": "#d2584a", "#7a3f8a": "#8a2a1a", "#ebb3ff": "#ff8a7a", "#4f1863": "#6e1208", "#c9a0d6": "#d0605a", "#5e2f6e": "#7a1a14", "#c4a2d8": "#d8624f", "#583a6e": "#7f2416"}});
  const bandsMoved = (ink) => {
    if (!ink?.roles) return ink;
    let roles = null;
    for (const [role, moved] of Object.entries(L.BAND_MOVED)) {
      const r = ink.roles[role]; if (!r) continue;
      for (const [k, v] of Object.entries(r)) {
        const to = typeof v === "string" ? moved[v.toLowerCase()] : null;
        if (to) { roles ??= structuredClone(ink.roles); roles[role][k] = to; }
      }
    }
    return roles ? { ...ink, roles } : ink;
  };
  L.inkMigrate = (ink = {}) => {
    if (ink?.roles) return bandsMoved(chatSplit(ink));
    const roles = {};
    const put = (role, surface, value) => { const c = colour(value, ""); if (c && !Object.values(OLD_DEFAULTS).includes(c.toLowerCase())) (roles[role] ??= {})[surface] = c; };
    put("text", "dark", ink?.ink); put("quiet", "dark", ink?.dim); put("headings", "dark", ink?.gold); put("threads", "dark", ink?.rose); put("text", "parchment", ink?.inkLight);
    return chatSplit({ roles, foundryText: colour(ink?.foundryText, ""), foundryDim: colour(ink?.foundryDim, "") });
  };
  // Ink saved before chat had its own colours (0.125.0): chat starts from the colour it showed, so an update changes
  // nothing a GM chose. `v: 2` marks ink that has chat colours of its own, even none. A card on light chat showed the
  // Journal pages colour, on dark chat the Windows one (0.127.0, review: light chat was seeded from Windows); before
  // Foundry has drawn its chat, the Windows one as in 0.125.0.
  const chatSplit = (ink) => {
    if (ink?.v === 2) return ink;
    const from = L.chatLogLight() ? "parchment" : "dark";
    const roles = structuredClone(ink.roles ?? {});
    for (const id of L.INK_CHAT_ROLES) { const d = colour(roles[id]?.[from], ""); if (d && !colour(roles[id]?.chat, "")) roles[id].chat = d; }
    return { ...ink, roles, v: 2 };
  };
  /**
   * Whether this screen's chat is light as a card read it before 0.125.0: a light theme on the chat log or above it. Foundry
   * 13 draws its chat log light whatever the interface theme, so only a skin makes it dark. Null while no chat is drawn.
   */
  L.chatLogLight = () => { const log = globalThis.document?.querySelector?.(".chat-log"); return log ? !!log.closest?.(".theme-light") : null; };

  /**
   * What each person sees, role by role and surface by surface: their own
   * colour, else the table's (the GM's), else the default. `source` says which.
   */
  L.inkResolve = ({ table = {}, mine = {} } = {}) => {
    const t = L.inkMigrate(table ?? {}), m = L.inkMigrate(mine ?? {});
    const roles = {}, source = {};
    for (const r of L.INK_ROLES) {
      roles[r.id] = {}; source[r.id] = {};
      for (const s of L.INK_SURFACES) {
        const own = colour(m.roles?.[r.id]?.[s], ""), tab = colour(t.roles?.[r.id]?.[s], "");
        roles[r.id][s] = own || tab || r[s];
        source[r.id][s] = own ? "mine" : tab ? "table" : "default";
      }
      if (r.chat) {
        const own = colour(m.roles?.[r.id]?.chat, ""), tab = colour(t.roles?.[r.id]?.chat, "");
        roles[r.id].chat = own || tab || r.chat;
        source[r.id].chat = own ? "mine" : tab ? "table" : "default";
      }
    }
    return { roles, source, foundryText: colour(m.foundryText, "") || colour(t.foundryText, ""), foundryDim: colour(m.foundryDim, "") || colour(t.foundryDim, "") };
  };

  /** The style sheet for resolved colours: every role on both surfaces as a variable, Foundry's own text only when set. `aim`: chat's contrast. */
  L.inkCss = (resolved = L.inkResolve(), aim = 4.5) => {
    const vars = L.INK_ROLES.flatMap((r) => L.INK_SURFACES.map((s, i) => `${r.css[i]}: ${colour(resolved?.roles?.[r.id]?.[s], r[s])}`));
    const lines = [`:root { ${vars.join("; ")}; }`, ...L.inkChatCss(resolved, L.chatGround, aim)];
    const text = colour(resolved?.foundryText, ""), dim = colour(resolved?.foundryDim, "");
    if (text || dim) {
      const fv = [text && `--color-text-primary: ${text}`, text && `--color-text-emphatic: ${text}`, dim && `--color-text-secondary: ${dim}`, dim && `--color-text-subtle: ${dim}`].filter(Boolean).join("; ");
      lines.push(`:root, body { ${fv}; }`);
      lines.push(`.application .window-content, .dialog .window-content, .application .window-content p, .application .window-content label, .application .form-group label, .application .form-group .hint { color: var(--color-text-primary); }`);
      if (dim) lines.push(`.application .form-group .hint, .application .window-content .hint, .application .notes { color: var(--color-text-secondary); }`);
    }
    return lines.join("\n");
  };

  // A preset's chat colours are its dark ones (0.125.0), fitted to the chat when drawn.
  const preset = (pairs) => ({ roles: Object.fromEntries(L.INK_ROLES.map((r, i) => [r.id, { dark: pairs[i][0], parchment: pairs[i][1], ...(r.chat ? { chat: pairs[i][0] } : {}) }])) });
  /** Presets: a starting point, every swatch changeable after. Order: text, quiet, headings, folk, hunters, few, threads. */
  L.INK_PRESETS = Object.freeze({
    lorekeeper: preset(L.INK_ROLES.map((r) => [r.dark, r.parchment])),
    highContrast: preset([["#ffffff", "#000000"], ["#e6dfd2", "#2b2215"], ["#ffd75e", "#1d4a1a"], ["#b4e89c", "#1f4a12"], ["#ffcf5c", "#5a3a00"], ["#ff8a7a", "#6e1208"], ["#ff8f85", "#6e1a15"]]),
    barovia: preset([["#ece4d8", "#1f1410"], ["#b9aa9a", "#4a3328"], ["#d9534f", "#6e0f0f"], ["#9fb08a", "#3a4a2a"], ["#c9a253", "#6a4a12"], ["#d0605a", "#7a1a14"], ["#e36a6a", "#8b1a1a"]]),
    raiders: preset([["#e8e2d4", "#241a10"], ["#b5ab98", "#4a3a26"], ["#54c6e0", "#1f5566"], ["#93b886", "#35552a"], ["#d6aa52", "#6e5216"], ["#d8624f", "#7f2416"], ["#e07870", "#7a1f1f"]])
  });

  // The basic CSS names, for a colour saved as a word where no canvas can name it (a test, a server).
  const NAMED = { black: "#000000", silver: "#c0c0c0", gray: "#808080", grey: "#808080", white: "#ffffff", maroon: "#800000", red: "#ff0000", purple: "#800080", fuchsia: "#ff00ff",
    green: "#008000", lime: "#00ff00", olive: "#808000", yellow: "#ffff00", navy: "#000080", blue: "#0000ff", teal: "#008080", aqua: "#00ffff", orange: "#ffa500" };
  const RGB = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/;
  const hexOf = (rgb) => `#${rgb.map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("")}`;
  /** Any colour Ink keeps, as #rrggbb (a colour box shows nothing else, and the contrast mark needs it); null when it cannot be told. */
  L.inkHex = (v) => {
    const s = String(v ?? "").trim().toLowerCase();
    let m = /^#([0-9a-f]{3})[0-9a-f]?$/.exec(s);
    if (m) return `#${m[1].split("").map((c) => c + c).join("")}`;
    m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(s);
    if (m) return `#${m[1]}`;
    m = RGB.exec(s);
    if (m) return hexOf(m.slice(1, 4));
    if (NAMED[s]) return NAMED[s];
    // Every other name or hsl: the browser says what it is. One it keeps in its own words (oklch, lab, color, a
    // color-mix) is painted on one pixel and read back (0.127.0, review: handed back to itself, it recursed thousands of times).
    try {
      const ctx = globalThis.document?.createElement?.("canvas")?.getContext?.("2d");
      if (ctx && s) {
        ctx.fillStyle = "#010203"; ctx.fillStyle = s; const got = String(ctx.fillStyle);
        if (got !== "#010203") {
          if (/^#[0-9a-f]{6}$/.test(got)) return got;
          if ((m = RGB.exec(got))) return hexOf(m.slice(1, 4));
          if (ctx.getImageData) { ctx.fillRect(0, 0, 1, 1); const px = [...ctx.getImageData(0, 0, 1, 1).data]; return px[3] ? hexOf(px.slice(0, 3)) : null; }
        }
      }
    } catch { /* no canvas here */ }
    return null;
  };
  const luminance = (hex) => {
    const h = L.inkHex(hex)?.slice(1) ?? "";
    if (!/^[0-9a-f]{6}$/i.test(h)) return null;
    const ch = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };
  /** The WCAG contrast ratio of two hex colours (1 to 21); null for anything else. */
  L.contrast = (a, b) => {
    const la = luminance(a), lb = luminance(b);
    if (la === null || lb === null) return null;
    return Math.round(((Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)) * 1000) / 1000;
  };
  /** A colour too close to its surface's background to read (under 3:1). Chat colours are fitted, so never. */
  L.hardToRead = (hex, surface) => { if (surface === "chat") return false; const c = L.contrast(hex, L.INK_GROUND[surface] ?? L.INK_GROUND.dark); return c !== null && c < 3; };

  /** A colour moved toward white or black, in small steps, until it reads on `ground` (4.5:1); as it was when it already does. */
  L.inkFit = (hex, ground, aim = 4.5) => {
    const c = L.inkHex(hex), g = L.inkHex(ground);
    if (!c || !g) return hex;
    const toward = luminance(g) > 0.18 ? [0, 0, 0] : [255, 255, 255];
    const rgb = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    let out = c;
    for (let w = 0; w <= 1.0001 && (L.contrast(out, g) ?? 21) < aim; w += 0.05) out = `#${rgb.map((v, i) => Math.round(v + (toward[i] - v) * w).toString(16).padStart(2, "0")).join("")}`;
    return out;
  };

  /**
   * Chat's own rules (0.125.0): inside a chat card the window and page variables are pointed at Foundry's chat text and
   * at the chat colours, fitted to the dark chat ground and to the light one. The nearest theme wins, so a light chat
   * sidebar in a dark Foundry reads as light. Parchment that a card paints for itself (a handout, a faction pill)
   * keeps the journal and window colours. `aim`: the contrast the accents are fitted to (7:1 for Stronger contrast).
   */
  L.inkChatCss = (resolved = L.inkResolve(), ground = L.chatGround, aim = 4.5) => {
    // Quiet text follows the aim too (0.127.0, review: at a fixed 72% Stronger contrast left it at 6:1 on light chat).
    const quiet = `color-mix(in srgb, currentColor ${aim >= 7 ? 85 : 72}%, #0000)`;
    const block = (g) => [
      "--lk-ink: currentColor", "--lk-ink-light: currentColor", `--lk-dim: ${quiet}`, `--lk-dim-light: ${quiet}`, `--lk-muted: ${quiet}`,
      ...L.INK_ROLES.filter((r) => r.chat).flatMap((r) => { const v = L.inkFit(colour(resolved?.roles?.[r.id]?.chat, r.chat), g, aim); return r.css.map((n) => `${n}: ${v}`); })
    ].join("; ");
    const dark = block(ground?.dark ?? L.INK_CHAT_GROUND.dark), light = block(ground?.light ?? L.INK_CHAT_GROUND.light);
    const own = L.INK_ROLES.flatMap((r) => L.INK_SURFACES.map((s, i) => `${r.css[i]}: ${colour(resolved?.roles?.[r.id]?.[s], r[s])}`)).join("; ");
    // The nearest theme wins, the card's own class included, as chatThemeOf reads it (0.127.0, review: a card's own theme
    // lost to its sidebar's). One rule for each run of alternating themes, up to four (body, interface, chat log, card):
    // the longest run that matches is the most specific, and it ends at the nearest theme.
    const runs = [1, 2, 3, 4].flatMap((k) => ["light", "dark"].map((end) => {
      const other = end === "light" ? "dark" : "light";
      const up = Array.from({ length: k - 1 }, (_, i) => `.theme-${(k - 1 - i) % 2 ? other : end} `).join("");
      return `${up}.theme-${end} .chat-message, ${up}.chat-message.theme-${end} { ${end === "light" ? light : dark}; }`;
    }));
    return [
      `.chat-message { ${dark}; }`,
      ...runs,
      `.chat-message :is(.lk-handout, .lk-fac-pill, .lk-tcard) { ${own}; }`,
      // The colours panel's two chat samples, on the measured grounds.
      `.lk-sample-chat-dark { background: ${ground?.dark ?? L.INK_CHAT_GROUND.dark}; color: ${L.chatText?.dark ?? L.INK_CHAT_TEXT.dark}; ${dark}; }`,
      `.lk-sample-chat-light { background: ${ground?.light ?? L.INK_CHAT_GROUND.light}; color: ${L.chatText?.light ?? L.INK_CHAT_TEXT.light}; ${light}; }`
    ];
  };

  /** Write (or rewrite) the colours into the page: the table's, then this person's own over them. */
  L.applyInk = (preview = null) => {
    const doc = globalThis.document; if (!doc) return;
    let style = doc.getElementById("lk-ink");
    if (!style) { style = doc.createElement("style"); style.id = "lk-ink"; doc.head.appendChild(style); }
    // Stronger contrast on this person's screen (0.103.0): the high-contrast colours under their own.
    const mine = L.setting("ink") ?? {};
    const resolved = preview ?? L.inkResolve({ table: L.setting("tableInk") ?? {}, mine: L.screenOf?.(L.setting("myScreen") ?? {}).contrast ? L.inkContrastOver(mine) : mine });
    // Stronger contrast fits chat's accents to 7:1, not 4.5:1 (0.127.0, review: fitted back to 4.5, it did nothing on light chat).
    style.textContent = L.inkCss(resolved, L.screenOf?.(L.setting("myScreen") ?? {}).contrast ? 7 : 4.5);
    for (const fn of L.inkListeners) { try { fn(resolved); } catch (err) { console.warn(`${L.ID} | colours`, err); } }
  };
  /** A person's own colours over the high-contrast preset: what they set themselves still wins. */
  L.inkContrastOver = (mine = {}) => {
    const own = L.inkMigrate(mine ?? {}), base = L.INK_PRESETS.highContrast.roles;
    return { ...own, roles: Object.fromEntries(L.INK_ROLES.map((r) => [r.id, { ...base[r.id], ...(own.roles?.[r.id] ?? {}) }])) };
  };
  /**
   * The chat ground a card really sits on (0.125.0): the first solid background behind it, kept under the theme its
   * nearest themed parent names, so a skin's chat gets accents fitted to its own colour. Redraws the colours only
   * when the ground moved.
   */
  L.chatThemeOf = (el) => {
    for (let n = el; n && n.classList; n = n.parentElement) {
      if (n.classList.contains("theme-light")) return "light";
      if (n.classList.contains("theme-dark")) return "dark";
    }
    return "dark";
  };
  L.measureChatGround = (el) => {
    const win = globalThis.window;
    if (!el || !win?.getComputedStyle) return false;
    let hex = null;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const bg = win.getComputedStyle(n).backgroundColor ?? "";
      const m = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?/.exec(bg);
      // A skin's color-mix or oklch ground comes back as color(srgb ...) or oklch(...): read by inkHex, its alpha after
      // the slash (0.127.0, review: skipped, the card's ground was taken from a parent's).
      const w = m ? null : /\/\s*([\d.]+%?)\s*\)$/.exec(bg);
      if (!m && (!bg || bg === "transparent" || !bg.includes("("))) continue;
      const al = m ? m[4] : w?.[1];
      const a = al === undefined ? 1 : al.endsWith("%") ? parseFloat(al) / 100 : parseFloat(al);
      if (a < 0.6) continue;
      hex = m ? L.inkHex(`rgb(${m[1]}, ${m[2]}, ${m[3]})`) : L.inkHex(bg);
      if (hex) break;
    }
    if (!hex) return false;
    const theme = L.chatThemeOf(el);
    const text = L.inkHex(win.getComputedStyle(el.querySelector?.(".message-content") ?? el).color ?? "");
    if (L.chatGround[theme] === hex && (!text || L.chatText[theme] === text)) return false;
    L.chatGround[theme] = hex;
    if (text) L.chatText[theme] = text;
    return true;
  };
  let groundTimer = null;
  globalThis.Hooks?.on?.("renderChatMessageHTML", (_message, html) => {
    const el = html instanceof globalThis.HTMLElement ? html : html?.[0];
    if (!el || groundTimer || !el.querySelector?.('[class^="lk-"], [class*=" lk-"]')) return;
    groundTimer = setTimeout(() => {
      groundTimer = null;
      try { if (L.measureChatGround(el.isConnected ? el : null)) L.applyInk(); } catch (err) { console.warn(`${L.ID} | chat ground`, err); }
    }, 250);
  });

  /** Who redraws when the colours change (The Web reads its palette from them). */
  L.inkListeners ??= new Set();

  const { ApplicationV2 } = foundry.applications.api;

  /** Whose colours a GM is setting in a panel ("table" or "mine"); a player only ever sets their own. */
  const inkOf = (who) => L.inkMigrate(L.setting(who === "table" ? "tableInk" : "ink") ?? {});
  const saveInk = async (who, ink) => {
    if (who === "table" && !game.user?.isGM) return;
    await game.settings.set(L.ID, who === "table" ? "tableInk" : "ink", ink);
  };
  /** A look started from (0.103.0, 4A; Getting started too, 0.104.0): its accent and size, and its colours for the whole table. */
  L.setLookPresetNow = async (id) => {
    const p = L.LOOK_PRESETS?.[id];
    if (!p || !game.user?.isGM) return false;
    await game.settings.set(L.ID, "look", L.lookEdit(L.setting("look") ?? {}, { preset: id }));
    await saveInk("table", L.inkWithPreset(inkOf("table"), p.ink));
    return true;
  };

  /**
   * Bind a settings panel (the card's Settings tab, or a player's colours
   * window): each option saves the moment it changes; a swatch previews as it
   * moves and saves when let go; the panel's own buttons do the rest.
   * `host` gives { who: "table"|"mine", setWho(w), setGroup(id), rerender }.
   */
  L.bindSettingsPanel = (root, host) => {
    if (!root || root.__lkBound) return;
    root.__lkBound = true;
    L.bindTablePanel?.(root, host);
    const draftFor = (input) => {
      const who = host.who();
      const role = input.dataset.inkRole, surface = input.dataset.inkSurface;
      return { who, ink: L.inkEdit(inkOf(who), role ? { role, surface, value: input.value } : { foundry: input.dataset.inkFoundry, value: input.value }) };
    };
    // The sources filter redraws the tree as the GM types, a moment after the last key.
    let filterTimer = null;
    // The search above the groups (0.61.0): matches as the GM types, a moment after the last key; Escape clears it.
    let searchTimer = null;
    root.addEventListener("input", (ev) => {
      if (ev.target?.matches?.("[data-lk-set-search]") && host.setSettingsQuery) {
        clearTimeout(searchTimer);
        const value = ev.target.value;
        searchTimer = setTimeout(() => { host.setSettingsQuery(value); host.rerender(); }, 200);
      }
    });
    // A heading folded or opened (0.178.0): kept for this person, no redraw. Toggle does not bubble, so it is caught on the way down.
    root.addEventListener("toggle", (ev) => {
      const fold = ev.target;
      if (fold?.matches?.("details[data-lk-fold]")) L.saveFold?.(fold.dataset.lkFold, !fold.open);
    }, true);
    root.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && ev.target?.matches?.("[data-lk-set-search]") && ev.target.value && host.setSettingsQuery) { ev.preventDefault(); ev.stopPropagation(); clearTimeout(searchTimer); host.setSettingsQuery(""); host.rerender(); }
    });
    // The Dramatis Personae editor's find box (0.67.0): the list follows as the GM types, a moment after the last key.
    let dpTimer = null;
    root.addEventListener("input", (ev) => {
      if (ev.target?.matches?.("[data-lk-dp-find]") && host.setDpQuery) {
        clearTimeout(dpTimer);
        const value = ev.target.value;
        // Drawn at once while the find box has the keys; held back like any save when another box has them (review).
        dpTimer = setTimeout(() => { host.setDpQuery(value); const a = globalThis.document?.activeElement; (a?.matches?.("[data-lk-dp-find]") ? host.rerender : (host.refresh ?? host.rerender))(); }, 200);
      }
    });
    root.addEventListener("input", (ev) => {
      if (ev.target?.matches?.("[data-lk-sources-filter]") && host.setSourcesQuery) {
        clearTimeout(filterTimer);
        const value = ev.target.value;
        filterTimer = setTimeout(() => { host.setSourcesQuery(value); host.rerender(); }, 250);
        return;
      }
    });
    root.addEventListener("input", (ev) => {
      const input = ev.target;
      // A setting's slider (0.167.0) shows its number while it moves; it saves when let go.
      if (input?.type === "range" && input.dataset?.setting) {
        const out = input.parentElement?.querySelector("output");
        if (out) out.textContent = Number(input.value) === 0 ? (out.dataset.zero ?? "0") : String(input.value);
        return;
      }
      if (!input?.dataset?.inkRole) return;
      const { who, ink } = draftFor(input);
      L.applyInk(L.inkResolve(who === "table" ? { table: ink, mine: inkOf("mine") } : { table: inkOf("table"), mine: ink }));
      const hard = input.parentElement?.querySelector(".lk-hard");
      if (hard) hard.hidden = !L.hardToRead(input.value, input.dataset.inkSurface);
    });
    root.addEventListener("change", async (ev) => {
      const input = ev.target;
      try {
        if (input?.dataset?.setting) {
          // A number box saves a number (0.84.0); an empty or wrong one is left as it was.
          if (input.type === "number" && !Number.isFinite(Number(input.value)) || (input.type === "number" && String(input.value).trim() === "")) return host.rerender?.();
          const value = input.type === "checkbox" ? !!input.checked : input.type === "number" ? Number(input.value) : input.type === "range" ? Number(input.value) : String(input.value ?? "");
          if (input.dataset.setting === "teller") await L.setTellerNow(value);
          else await game.settings.set(L.ID, input.dataset.setting, value);
          // Drawn again so a setting off its default shows its dot and Reset (0.59.0).
          return host.rerender?.();
        }
        // The Dramatis Personae editor (0.67.0): each box saved when it is left, through one world call;
        // the redraw after it waits while another box is being typed in.
        if (input?.dataset?.lkDp && host.dpSelected) {
          const key = host.dpSelected();
          if (!key) return;
          const value = input.type === "checkbox" ? !!input.checked : String(input.value ?? "");
          const saved = await L.dramatisSetNow(key, input.dataset.lkDp, value, { section: input.dataset.section });
          if (saved) host.setDpSaved?.(input.dataset.section || input.closest("label")?.querySelector("span")?.firstChild?.textContent?.trim() || input.dataset.lkDp);
          return (host.refresh ?? host.rerender)();
        }
        // The Factions editor (0.60.0): the chosen faction's name, colour, line and head; a feud's kind.
        if (input?.dataset?.lkFac && host.facSelected) {
          const id = host.facSelected(), field = input.dataset.lkFac, value = String(input.value ?? "");
          if (field === "name" || field === "colour") await L.setFactionLookNow(id, { [field]: value });
          else if (field === "about") await L.setFactionAboutNow(id, value);
          else if (field === "head") await L.setFactionHeadNow(id, value || null);
          return host.rerender();
        }
        if (input?.dataset?.lkFeud === "bond") { await L.setFeudNow(input.dataset.feud, { bond: input.value }); return host.rerender(); }
        // This world's own persona names (0.60.0): a box, the mode, a file.
        if (input?.dataset?.lkNames && host.namesKind) {
          const kind = input.dataset.kind ?? host.namesKind(), part = input.dataset.lkNames;
          await L.saveOwnNamesNow((now) => { now.kinds[kind] ??= { first: [], epithet: [] }; now.kinds[kind][part] = String(input.value ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean); });
          return host.rerender();
        }
        // 1.71.0: the token art folder typed by hand.
        if (input?.hasAttribute?.("data-lk-art-path")) { await L.setArtFolderNow?.(input.value); return host.rerender(); }
        if (input?.hasAttribute?.("data-lk-names-mode")) { await L.saveOwnNamesNow((now) => { now.mode = input.value === "only" ? "only" : "add"; }); return host.rerender(); }
        if (input?.hasAttribute?.("data-lk-names-file") && host.namesKind) {
          const f = input.files?.[0];
          if (!f) return null;
          const got = L.parseNameFile(await f.text(), host.namesKind());
          if (!Object.values(got).some((v) => (v?.first ?? []).length || (v?.epithet ?? []).length)) { ui.notifications?.warn?.(t("LOREKEEPER.Names.NothingRead")); return null; }
          const before = L.setting("personaNames");
          await L.saveOwnNamesNow((now) => { const merged = L.mergeOwnNames(now, got); now.kinds = merged.kinds; });
          // Said as a pasted list says it (live re-check: a file read in silence, over the names the GM had typed).
          ui.notifications?.info?.(L.namesReadNotice(before, got, { t }));
          return host.rerender();
        }
        // A lore source ticked or unticked (0.49.0): saved at once, a folder taking in what was ticked inside it.
        if (input?.dataset?.lkSourceType && host.sourcesTree) {
          const next = L.toggleSource(L.setting("sources") ?? [], { type: input.dataset.lkSourceType, id: input.dataset.lkSourceId }, !!input.checked, host.sourcesTree());
          await L.setSources(next);
          return host.rerender();
        }
        // The table's look and this person's screen (0.103.0): saved the moment they change.
        if (input?.dataset?.lkLook && game.user?.isGM) { await game.settings.set(L.ID, "look", L.lookEdit(L.setting("look") ?? {}, { part: input.dataset.lkLook, value: input.value })); return host.rerender(); }
        if (input?.dataset?.lkScreen) { await game.settings.set(L.ID, "myScreen", L.screenEdit(L.setting("myScreen") ?? {}, input.dataset.lkScreen, input.type === "checkbox" ? !!input.checked : input.value)); return host.rerender(); }
        if (input?.dataset?.inkRole || input?.dataset?.inkFoundry) {
          if (L.inkTypo(input.value)) { ui.notifications?.warn?.(t("LOREKEEPER.Colours.NotAColour", { value: String(input.value).trim() })); host.rerender(); return; }
          const { who, ink } = draftFor(input);
          await saveInk(who, ink);
          host.rerender();
        }
      } catch (err) { console.warn(`${L.ID} | setting`, err); }
    });
    root.addEventListener("keydown", (ev) => { if ((ev.key === "Enter" || ev.key === " ") && ev.target?.matches?.('[data-lk="settingHelp"]')) { ev.preventDefault(); ev.target.click(); } });
    root.addEventListener("click", async (ev) => {
      const btn = ev.target?.closest?.("[data-lk]");
      if (!btn || !root.contains(btn)) return;
      ev.preventDefault();
      const act = btn.dataset.lk, who = host.who();
      try {
        // 1.40.0: a row's ? opens its whole explanation under its short line, and shuts it again; nothing is saved.
        if (act === "settingHelp") { const full = btn.closest(".lk-set-words")?.querySelector(".lk-set-full"); if (full) { full.hidden = !full.hidden; btn.setAttribute("aria-expanded", String(!full.hidden)); } return null; }
        if (act === "settingsGroup") { host.setGroup(btn.dataset.group); host.setSettingsQuery?.(""); return host.rerender(); }
        if (act === "settingsTools") { host.setTools?.(); host.setSettingsQuery?.(""); return host.rerender(); }
        // 1.87.0: every line the voices can say, a press from the page's short list; what the search finds of the desk opens there too.
        if (act === "voiceDesk" || (act === "settingsGo" && btn.dataset.desk)) { host.openDesk?.(btn.dataset.desk ?? "read"); host.setSettingsQuery?.(""); return host.rerender(); }
        if (act === "settingsGo") { host.setGroup(btn.dataset.group); host.setSettingsQuery?.(""); host.setLit?.(btn.dataset.key ?? null); return host.rerender(); }
        if (act === "inkTarget") { host.setWho(btn.dataset.target); return host.rerender(); }
        if (act === "inkPlace") { host.setPlace?.(btn.dataset.place); return host.rerender(); }
        if (act === "inkPreset") { await saveInk(who, L.inkWithPreset(inkOf(who), btn.dataset.preset)); return host.rerender(); }
        if (act === "inkClear") { await saveInk(who, L.inkEdit(inkOf(who), { role: btn.dataset.role, surface: btn.dataset.surface, value: "" })); return host.rerender(); }
        if (act === "inkReset") { await saveInk(who, {}); return host.rerender(); }
        // A look started from (0.103.0, 4A): its accent and size, and its colours for the whole table.
        if (act === "lookPreset" && game.user?.isGM) { if (!(await L.setLookPresetNow(btn.dataset.preset))) return null; return host.rerender(); }
        if (act === "lookAccent" && game.user?.isGM) { await game.settings.set(L.ID, "look", L.lookEdit(L.setting("look") ?? {}, { part: "accent", value: btn.dataset.value })); return host.rerender(); }
        if (act === "lookPortraits" && game.user?.isGM) { await game.settings.set(L.ID, "look", L.lookEdit(L.setting("look") ?? {}, { part: "portraits", value: btn.dataset.value })); return host.rerender(); }
        if (act === "screenMode" || act === "screenSpacing") { await game.settings.set(L.ID, "myScreen", L.screenEdit(L.setting("myScreen") ?? {}, act === "screenMode" ? "mode" : "spacing", btn.dataset.value)); return host.rerender(); }
        if (act === "mysteries") return L.mysteriesDialog?.();
        if (act === "aspects") return L.openAspectTables?.();
        if (act === "voice") return L.openCampaignVoice?.();
        if (act === "aiProfiles") return L.openAiProfiles?.();
        if (act === "factsTable") return L.openFactsTable?.();
        if (act === "bandWords") return L.openBandWords?.();
        if (act === "heroLines") return L.openHeroLines?.();
        if (act === "sizeUpVoices") return L.openSizeUpVoices?.();
        if (act === "settingReset" && host.settingReset) {
          // Typed words are gone with a Reset (data audit): asked first.
          if (btn.dataset.kind === "text" && !(await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.SettingsTab.Reset") }, rejectClose: false, content: `<p>${L.escape(t("LOREKEEPER.SettingsTab.ResetAsk"))}</p>` }))) return null;
          await host.settingReset(btn.dataset.key);
          return host.rerender();
        }
        if (act === "settingsExport") return L.exportSettingsNow?.();
        // The Dramatis Personae editor (0.67.0): a character picked; its mask, reveal, factions, page and dossier.
        // 1.10.0: the editor has a window of its own; Settings keeps the door to it.
        if (act === "castOpen") return L.openCast?.();
        if (act === "dpPick" && host.setDpSelected) { host.setDpSelected(btn.dataset.key); return host.rerender(); }
        const dpKey = host.dpSelected?.();
        const dpEntry = dpKey ? L.getRecord().subjects?.[dpKey] : null;
        const dpSubject = dpEntry ? { key: dpKey, name: dpEntry.name ?? "", img: dpEntry.img ?? null, kind: dpEntry.kind ?? "People" } : null;
        if (act === "dpMask" && dpSubject) { await L.maskFaceAsked(dpSubject); return host.rerender(); }
        if (act === "dpReveal" && dpSubject) { await L.revealFaceAsked(dpSubject); return host.rerender(); }
        if (act === "dpUnmask" && dpSubject) { await L.unmaskFaceAsked(dpSubject); return host.rerender(); }
        if (act === "dpFacAdd" && dpKey) {
          const id = root.querySelector("[data-lk-dp-fac]")?.value, now = dpEntry?.factions ?? [];
          if (id && !now.includes(id)) await L.setFactionsNow(dpKey, [...now, id]);
          return host.rerender();
        }
        if (act === "dpFacRemove" && dpKey) {
          const id = btn.dataset.id;
          if (!(await L.factionLeaveOk(dpKey, id))) return null;
          await L.setFactionsNow(dpKey, (L.getRecord().subjects[dpKey]?.factions ?? []).filter((x) => x !== id));
          return host.rerender();
        }
        if (act === "dpPage" && dpKey) { const page = L.dramatisPage(dpKey) ?? (await L.serial(() => L.syncDramatis(L.getRecord(), dpKey))); if (page) L.openPage(page); return null; }
        if (act === "dpDossier" && dpKey) { L.openDossier?.({ key: dpKey }); return null; }
        // The Factions editor (0.60.0: "B and C"): a card picked, a faction made or removed, members and feuds.
        if (act === "facPick" && host.setFacSelected) { host.setFacSelected(btn.dataset.id); return host.rerender(); }
        if (act === "facAdd" && host.setFacSelected) {
          const name = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.FactionsEd.Add") }, rejectClose: false,
            content: `<p>${L.escape(t("LOREKEEPER.FactionsEd.AddAsk"))}</p><input type="text" name="facName" autofocus />`, ok: { label: t("LOREKEEPER.FactionsEd.Add"), callback: (ev, b) => b.form.elements.facName?.value ?? "" } });
          if (!String(name ?? "").trim()) return null;
          if ((L.getRecord().factions ?? []).some((f) => L.normName(f.name) === L.normName(name))) { ui.notifications?.warn?.(t("LOREKEEPER.FactionsEd.Taken", { name: String(name).trim() })); return null; }
          const id = await L.addFactionNow({ name: String(name).trim(), colour: "#d4b25f" });
          if (id) host.setFacSelected(id);
          return host.rerender();
        }
        const facId = host.facSelected?.();
        if (act === "facRemove" && facId) {
          const f = (L.getRecord().factions ?? []).find((x) => x.id === facId);
          const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: f?.name ?? "" }, rejectClose: false, content: `<p>${L.escape(t("LOREKEEPER.FactionsEd.RemoveAsk", { name: f?.name ?? "" }))}</p>` });
          if (yes) { await L.removeFactionNow(facId); host.setFacSelected(null); }
          return host.rerender();
        }
        if (act === "facMemberAdd" && facId) {
          const name = root.querySelector("[data-lk-fac-member]")?.value ?? "";
          const keys = L.subjectKeysByName(L.getRecord(), name);
          if (keys.length !== 1) { ui.notifications?.warn?.(t(keys.length ? "LOREKEEPER.FactionsEd.TwoFaces" : "LOREKEEPER.FactionsEd.NoFace", { name })); return null; }
          const now = L.getRecord().subjects[keys[0]]?.factions ?? [];
          if (!now.includes(facId)) await L.setFactionsNow(keys[0], [...now, facId]);
          return host.rerender();
        }
        if (act === "facMemberRemove" && facId) {
          const k = btn.dataset.key;
          // Clues, what players learned and the head go with the membership (data audit): asked first when there is any.
          if (!(await L.factionLeaveOk(k, facId))) return null;
          await L.setFactionsNow(k, (L.getRecord().subjects[k]?.factions ?? []).filter((x) => x !== facId));
          return host.rerender();
        }
        if (act === "facFeudAdd" && facId) {
          const other = root.querySelector("[data-lk-fac-feud-other]")?.value, bond = root.querySelector("[data-lk-fac-feud-kind]")?.value ?? "enemy";
          if (other && !(await L.addFeudNow({ a: facId, b: other, bond }))) ui.notifications?.warn?.(t("LOREKEEPER.Review.FeudRefused"));
          return host.rerender();
        }
        if (act === "facFeudRemove") {
          if (L.feudLoss(L.getRecord(), btn.dataset.feud) && !(await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.FactionsEd.RemoveFeud") }, rejectClose: false,
            content: `<p>${L.escape(t("LOREKEEPER.FactionsEd.RemoveFeudAsk"))}</p>` }))) return null;
          await L.removeFeudNow(btn.dataset.feud);
          return host.rerender();
        }
        // This world's own persona names (0.60.0): a kind's tab, five rolled to see, one list read in.
        if (act === "namesKind" && host.setNamesKind) { host.setNamesKind(btn.dataset.kind); return host.rerender(); }
        if (act === "namesRoll" && host.setNamesPreview) { host.setNamesPreview(await L.rollFiveNames(host.namesKind())); return host.rerender(); }
        // 1.71.0: the token art folder, from Foundry's browser; role folders made for the world's stock statblocks.
        if (act === "artBrowse") { if (await L.pickArtFolderNow?.()) return host.rerender(); return null; }
        if (act === "artFolders") { await L.makeRoleFoldersNow?.(); return host.rerender(); }
        if (act === "namesPaste") {
          const got = L.parsePersonaNames(root.querySelector("[data-lk-names-paste]")?.value ?? "");
          if (!Object.keys(got).length) { ui.notifications?.warn?.(t("LOREKEEPER.Names.NothingRead")); return null; }
          const before = L.setting("personaNames");
          await L.saveOwnNamesNow((now) => { const merged = L.mergeOwnNames(now, got); now.kinds = merged.kinds; });
          ui.notifications?.info?.(L.namesReadNotice(before, got, { t }));
          return host.rerender();
        }
        if (act === "settingsImport") { await L.importSettingsNow?.(); return host.rerender(); }
        if (act === "settingsUndo") { await L.undoSettingsLoadNow?.(); return host.rerender(); }
        // Campaign packs as a file or a journal (0.60.0: "A and C").
        if (act === "packSave") return L.savePackNow?.();
        if (act === "packInstall") { await L.installPackNow?.(); return host.rerender(); }
        if (act === "packRemove") { await L.removePackNow?.(); return host.rerender(); }
        if (act === "packJournal") return L.makePackJournalNow?.();
        if (act === "packExport") return L.exportPackJournalNow?.();
        if (act === "sourcesOpen" && host.toggleSourcesOpen) { host.toggleSourcesOpen(btn.dataset.id); return host.rerender(); }
        if (act === "sourcesDetect") {
          // Looked for by name again; what is found is added, nothing the GM ticked is taken away.
          const found = L.detectSources({ folders: game.folders?.contents ?? [], journals: game.journal?.contents ?? [] });
          const now = L.setting("sources") ?? [];
          const tree = host.sourcesTree?.() ?? null;
          const added = found.filter((f) => !now.some((s) => s.type === f.type && s.id === f.id) && !L.sourceCovered(now, f, tree));
          if (added.length) await L.setSources([...now, ...added]);
          ui.notifications?.info?.(added.length ? t("LOREKEEPER.Sources.Found", { count: added.length }) : t("LOREKEEPER.Sources.NoneFound"));
          return host.rerender();
        }
        if (L.voiceAction) return L.voiceAction(act, btn.dataset, host);
      } catch (err) { console.warn(`${L.ID} | settings`, err); }
    });
  };

  /** A player's window: their own colours, and their own screen's options. A GM gets the Settings tab instead. */
  class LorekeeperColours extends ApplicationV2 {
    static DEFAULT_OPTIONS = {
      id: "the-lorekeeper-colours", tag: "div", classes: ["lorekeeper", "lorekeeper-colours"],
      window: { title: "LOREKEEPER.Colours.Title", icon: "fa-solid fa-palette", resizable: true },
      position: { width: 620, height: 640 }
    };
    group = "colours";
    place = "parchment";
    async _renderHTML() {
      if (!L.settingsModel) return `<p class="lk-muted">${L.escape(t("LOREKEEPER.SettingsTab.NeedsRestart"))}</p>`;
      const model = L.settingsModel({ isGM: false, get: (k) => L.setting(k), t });
      // Your screen first (0.103.0); the bands in the world's words over a player's own colours.
      const body = this.group === "screen" ? (L.screenPanelHtml?.({ screen: L.setting("myScreen") ?? {}, t }) ?? "") + L.settingsHtml(model, "screen")
        : (L.lookBandsHtml?.({ words: L.bandWordsNow?.() ?? null, shown: L.inkResolve({ table: L.setting("tableInk") ?? {}, mine: L.setting("ink") ?? {} }), surface: L.lookNow?.().surface, t, player: true }) ?? "")
          + L.colourPanelHtml({ isGM: false, target: "mine", table: L.setting("tableInk") ?? {}, mine: L.setting("ink") ?? {}, place: this.place }, t);
      return `<div class="lk-settings lk-settings-player">${L.settingsNavHtml(model, this.group)}<div class="lk-set-main">${body}</div></div>`;
    }
    _replaceHTML(result, content) { content.innerHTML = result; }
    _onRender() {
      const root = this.element?.querySelector(".lk-settings");
      L.bindSettingsPanel(root, { who: () => "mine", setWho: () => {}, setPlace: (p) => { this.place = p; }, setGroup: (g) => { this.group = g === "screen" ? "screen" : "colours"; }, rerender: () => this.render(),
        // A player's own screen settings reset too (review: the button did nothing).
        settingReset: (key) => game.settings.set(L.ID, key, L.settingDefault(key)) });
    }
    async close(options) { L.applyInk(); return super.close(options); }
  }
  L.Colours = LorekeeperColours;
  let colours = null;

  /** Colours: a GM's Settings tab on its Colours group, a player's own window. */
  L.openInk = () => {
    if (!L.settingsModel) { ui.notifications?.warn?.(t("LOREKEEPER.SettingsTab.NeedsRestart")); return null; }
    if (game.user?.isGM && L.openCard) return L.openCard({ tab: "settings", group: "colours" });
    colours ??= new LorekeeperColours();
    colours.render({ force: true });
    return colours;
  };
  /** Every option: a GM's Settings tab, a player's colours and screen. */
  L.openSettings = () => (game.user?.isGM && L.openCard ? L.openCard({ tab: "settings" }) : L.openInk());

  /**
   * The one button Configure Settings shows (registerMenu needs a class).
   * Opening it opens the Settings tab or a player's window instead.
   */
  L.SettingsMenu = class LorekeeperSettingsMenu extends ApplicationV2 {
    render() { L.openSettings(); return this; }
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/ink.js");
