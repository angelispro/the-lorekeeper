globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The Web: a window with its own 2D canvas, the Silver Screen star map's
// engine on the faces. Everything drawn comes from `webModel`, which has
// already decided what this viewer may see.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  // How long a cut on the Web can be undone (0.67.0).
  const UNDO_MS = 10000;

  /** When the last session written began (ms), for what is new since; null before the first saga is written. */
  L.lastSessionSince = () => Number(L.setting?.("sagaMarks")?.lastSince) || null;
  /** A colour at an alpha: a hex colour made rgba; anything else as it is. */
  const alpha = (c, a) => {
    let h = String(c ?? "").trim().replace(/^#/, "");
    if (h.length === 3) h = h.split("").map((x) => x + x).join("");
    if (!/^[0-9a-f]{6}$/i.test(h)) return c;
    return `rgba(${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)}, ${a})`;
  };
  /**
   * The web's palette from the colours by role (0.41.0): text, quiet text,
   * headings (the rings), threads (bonds) and the Learned tier (questions), as
   * the page's variables hold them for this person, read again when they change.
   * The met and chapter lines are lines, not words, and keep their own tan.
   */
  L.webPalette = () => {
    // Read from the body (0.103.0): a light look puts its ground there, and the web is drawn in the parchment colours on it.
    const doc = globalThis.document, at = doc?.body ?? doc?.documentElement;
    const cs = at ? globalThis.getComputedStyle?.(at) : null;
    const v = (name, fallback) => String(cs?.getPropertyValue(name) ?? "").trim() || fallback;
    const light = !!doc?.body?.classList?.contains?.("lk-surface-light");
    const ink = light ? v("--lk-ink-light", "#2b2215") : v("--lk-ink", "#f1e6cf"), gold = light ? v("--lk-gold-light", "#2f5a2a") : v("--lk-gold", "#d4b25f"),
      rose = light ? v("--lk-rose-light", "#8f3b33") : v("--lk-rose", "#e07870"), hunters = light ? v("--lk-hunters-light", "#7a5a1a") : v("--lk-hunters", "#d9a441");
    // A colour for each kind of bond (0.52.0), each its own variable so the colours by role can change it.
    const bonds = { kin: v("--lk-bond-kin", "#d4b25f"), beloved: v("--lk-bond-beloved", "#e07870"), sworn: v("--lk-bond-sworn", "#8fb3c9"),
      ally: v("--lk-bond-ally", "#7fae6e"), rival: v("--lk-bond-rival", "#d8883c"), enemy: v("--lk-bond-enemy", "#d23c2f") };
    return { question: { color: alpha(hunters, 0.7), width: 1, dash: [2, 4] }, met: { color: "rgba(214, 190, 140, 0.75)", width: 1.2 }, bond: { color: alpha(rose, 0.9), width: 1.8 },
      // A face with no picture (0.193.0, Chapter Plates): its initial engraved on a hatched ground, as in the lists, not a pastel disc.
      mono: light ? { ground: "#e8dcc2", ink: "#6a5a40", hatch: "rgba(106, 90, 64, 0.2)" } : doc?.body?.classList?.contains?.("lk-strahd") ? { ground: "#14090e", ink: "#d8d2c8", hatch: "rgba(216, 210, 200, 0.14)" } : { ground: "#0e1524", ink: "#d3ae5e", hatch: "rgba(211, 174, 94, 0.16)" },
      chapter: { color: "rgba(214, 190, 140, 0.22)", width: 0.8 }, ink, dim: alpha(ink, 0.55), disc: light ? "#e4d5b5" : "#2b2622", ring: gold, faint: alpha(ink, 0.35), sky: v("--lk-ground", "#15110f"), questionRing: hunters,
      // A chapter as a soft area (0.62.0), and the GM's + beside a face and the thread it draws.
      area: alpha(ink, 0.035), areaEdge: alpha(ink, 0.16), handle: gold,
      // The GM's × on the thread pointed at (0.67.0): one click cuts it.
      cut: rose,
      // What is new since the last session (0.97.0).
      fresh: v("--lk-fresh", "#ee9b3a"),
      // The party's guesses (0.106.0): the Pinboard's red yarn, with light ink on its ?.
      guess: v("--lk-guess", "#c4362b"), guessInk: "#fff4ea",
      // Heard, not sure (1.7.0, 3B): a rumour, dashed in the Hunters' ochre with a ? at its middle; a chain of ties picked (1A) in gold.
      heard: { color: alpha(hunters, 0.85), width: 1.5 }, path: gold,
      bonds: Object.fromEntries(Object.entries(bonds).map(([k, c]) => [k, alpha(c, 0.92)])) };
  };
  let STYLE = L.webPalette();
  // Colours changed (the Settings tab, a preset, the table's colours): every open web redraws in them.
  (L.inkListeners ??= new Set()).add(() => { STYLE = L.webPalette(); L.refreshWeb?.(); L.refreshMap?.(); });
  // A face on the whole web drawn as a portrait (0.103.0) is `face` across, not a dot.
  const RADIUS = { full: 16, faint: 3, dot: 3.5, face: 11 };
  // The six colours of a face's initials (0.100.0), as the stylesheet's .lk-mono-0 to 5.

  const toScreen = (view, p) => ({ x: p.x * view.z + view.px, y: p.y * view.z + view.py });
  const toWorld = (view, sx, sy) => ({ x: (sx - view.px) / view.z, y: (sy - view.py) / view.z });
  const ZOOM = Object.freeze({ min: 0.4, max: 3 });
  const clampZ = (z) => Math.min(ZOOM.max, Math.max(ZOOM.min, z));
  /** Zoom to z about a screen point, which stays under the pointer. */
  const zoomAt = (view, z, x, y) => { const nz = clampZ(z); return { ...view, z: nz, px: x - (x - view.px) * (nz / view.z), py: y - (y - view.py) * (nz / view.z) }; };

  /** The view that brings every face into a width x height box, `pad` from its edges, within the zoom limits. */
  L.webFitView = (state, width, height, { pad = 40 } = {}) => {
    const pts = [...(state?.nodes?.values?.() ?? [])];
    if (!pts.length) return { z: 1, px: 0, py: 0 };
    // By chapter's columns in view too, their names over the top (0.104.0, found live: Fit cut the names off).
    for (const c of state?.guide?.columns ?? []) pts.push({ x: c.x, y: c.y }, { x: c.x + c.w, y: c.y + c.h });
    for (const l of state?.guide?.labels ?? []) if (l.text) pts.push({ x: l.x, y: l.y - 12 });
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const z = clampZ(Math.min((width - pad * 2) / Math.max(1, maxX - minX), (height - pad * 2) / Math.max(1, maxY - minY)));
    return { z, px: width / 2 - ((minX + maxX) / 2) * z, py: height / 2 - ((minY + maxY) / 2) * z };
  };

  /**
   * A wheel event's effect on the view. A mouse wheel (whole notches, or
   * lines) zooms a step about the pointer; a trackpad's two-finger scroll
   * pans; a pinch, which browsers send as a wheel with ctrl held, zooms by
   * as much as the fingers moved. A sideways swipe never zooms.
   */
  L.webWheel = (view, { deltaX = 0, deltaY = 0, deltaMode = 0, ctrlKey = false, x = 0, y = 0 } = {}) => {
    if (ctrlKey) return zoomAt(view, view.z * Math.exp(-deltaY * 0.01), x, y);
    const notch = deltaMode !== 0 || (deltaX === 0 && Number.isInteger(deltaY) && Math.abs(deltaY) >= 50);
    if (notch && deltaY) return zoomAt(view, view.z * Math.exp(-Math.sign(deltaY) * 0.12), x, y);
    return { ...view, px: view.px - deltaX, py: view.py - deltaY };
  };

  /** Two fingers that were at [a0, b0] and are at [a1, b1]: zoom by how far they spread, about their middle, and pan with it. */
  L.webPinch = (view, [a0, b0], [a1, b1]) => {
    const d0 = Math.max(1, Math.hypot(b0.x - a0.x, b0.y - a0.y)), d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
    const m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 }, m1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
    const zoomed = zoomAt(view, view.z * (d1 / d0), m0.x, m0.y);
    return { ...zoomed, px: zoomed.px + (m1.x - m0.x), py: zoomed.py + (m1.y - m0.y) };
  };

  /** A name cut to a width, with an ellipsis. */
  L.webTrim = (text, maxWidth, measure) => {
    const s = String(text ?? "");
    if (measure(s) <= maxWidth) return s;
    let cut = s;
    while (cut.length > 1 && measure(`${cut.replace(/[\s,;:.-]+$/, "")}\u2026`) > maxWidth) cut = cut.slice(0, -1);
    return `${cut.replace(/[\s,;:.-]+$/, "")}\u2026`;
  };

  /**
   * Which names to draw: the most wanted first (the focus, the hovered face,
   * the best connected), each at its place or, if taken, its other place; a
   * name with nowhere free is left out until zooming in gives it room.
   * @param {Array<{key, text, x, y, priority, alt?: {x, y}}>} labels  x is the name's middle, y its baseline
   * @param {{measure, height?, taken?: Array<{x0, x1, y0, y1}>}} opts  `taken`: boxes already drawn on (the chapters' labels), never free
   */
  L.webLabelPlan = (labels, { measure, height = 13, taken = [] } = {}) => {
    const kept = taken.map((box) => ({ box }));
    const box = (l, at) => { const w = measure(l.text); return { x0: at.x - w / 2 - 2, x1: at.x + w / 2 + 2, y0: at.y - height, y1: at.y + 3 }; };
    const free = (b) => kept.every((k) => b.x1 < k.box.x0 || b.x0 > k.box.x1 || b.y1 < k.box.y0 || b.y0 > k.box.y1);
    for (const l of [...labels].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))) {
      for (const at of [{ x: l.x, y: l.y }, ...(l.alt ? [l.alt] : []), ...(l.alts ?? [])]) {
        const b = box(l, at);
        if (free(b)) { kept.push({ ...l, x: at.x, y: at.y, box: b }); break; }
      }
    }
    return kept.slice(taken.length).map(({ box: _b, ...l }) => l);
  };

  /** The faces drawn full and faint about a focus: one face's ring says itself (0.93.0, look B), else the focus's neighbourhood. */
  const hoodOf = (view, model) => (view?.focus ? (view.ring ? { full: view.ring.full, faint: view.ring.faint } : L.webLayout.neighbourhood(model, view.focus, 2)) : null);

  /** An arrowhead at `to`, `back` pixels short of it, pointing away from `from`. */
  const arrowHead = (ctx, from, to, back, size, color) => {
    const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    const tx = to.x - ux * back, ty = to.y - uy * back;
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(tx, ty);
    ctx.lineTo(tx - ux * size * 1.6 - uy * size * 0.8, ty - uy * size * 1.6 + ux * size * 0.8);
    ctx.lineTo(tx - ux * size * 1.6 + uy * size * 0.8, ty - uy * size * 1.6 - ux * size * 0.8);
    ctx.closePath(); ctx.fill?.();
  };

  /**
   * Draw one frame. With a focus, the neighbourhood in full (portrait discs
   * and names) and the rest of its chapter as faint dots; with none, the
   * constellations: every face a dot, every chapter a label.
   * @returns {{full: string[], faint: string[]}} what was drawn in full and faint
   */
  L.webDraw = (ctx, state, view, model, images) => {
    // Drawn in CSS pixels on a canvas that holds the screen's density of them (WebCanvas.fit), so it is sharp on a Retina screen.
    const dpr = view.dpr || 1;
    const W = ctx.canvas?.width ? ctx.canvas.width / dpr : state.width, H = ctx.canvas?.height ? ctx.canvas.height / dpr : state.height;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = STYLE.sky; ctx.fillRect?.(0, 0, W, H);
    ctx.clearRect?.(0, 0, 0, 0);
    const byKey = new Map(model.nodes.map((n) => [n.key, n]));
    const hood = hoodOf(view, model);
    const full = hood ? [...hood.full].filter((k) => state.nodes.has(k)) : [];
    const faint = hood ? [...hood.faint].filter((k) => state.nodes.has(k)) : [];
    const fullSet = new Set(full);
    // New since the last session (0.97.0): what is new glows, everything else fades back.
    const fresh = view.fresh ?? null;
    // A glance (0.155.0): point at a face and its ties stay lit while the rest fall back, without picking it.
    const glance = view.glance > 0 && view.glanceSet && !hood && !fresh ? view.glance : 0;
    const pathOn = view.path?.keys?.size ? view.path : null;
    const dimOf = (key) => (fresh && !fresh.faces.has(key) ? 0.28 : 1) * (glance && !view.glanceSet.has(key) ? 1 - 0.72 * glance : 1) * (pathOn && !pathOn.keys.has(key) ? 0.22 : 1);
    const dotScale = Math.min(1.5, Math.max(0.7, view.z));
    // How this person draws the web (0.103.0, the View drawer): portraits or dots, which names and words, the colours.
    const look = view.look ?? L.webLookOf({});
    const wholeR = look.faces === "dots" ? RADIUS.dot : RADIUS.face;
    // A face's drawn radius, so an arrow stops at its edge.
    const radiusOf = (key) => (hood && fullSet.has(key) ? RADIUS.full : hood ? RADIUS.faint : wholeR) * dotScale;
    // A face's ring: its standing, its faction's colour, or none, as the view says; a masked face or a question dashed as before.
    const ringOf = (n) => (n.kind === "question" ? STYLE.questionRing : n.masked ? STYLE.dim : look.rings === "faction" ? (n.factionColour || STYLE.faint)
      : look.rings === "none" ? STYLE.faint : (L.standingColour?.(n.standing) ?? STYLE.ring));
    // A face's disc: its portrait, else its initials; only the initials when the view asks for them.
    const drawFace = (n, p, r, { width = 1.5 } = {}) => {
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = STYLE.disc; ctx.fill();
      const img = look.faces === "initials" ? null : images.get(n.img);
      if (img && img.complete && img.naturalWidth) {
        ctx.save(); ctx.beginPath(); ctx.arc(p.x, p.y, r - 1, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
        ctx.drawImage(img, p.x - r, p.y - r, r * 2, r * 2); ctx.restore();
      } else if ((look.faces === "initials" || !n.img) && !n.kind && L.initialsOf) {
        const m = STYLE.mono;
        ctx.save(); ctx.beginPath(); ctx.arc(p.x, p.y, r - 1, 0, Math.PI * 2); ctx.closePath(); ctx.fillStyle = m.ground; ctx.fill(); ctx.clip();
        ctx.strokeStyle = m.hatch; ctx.lineWidth = 1; ctx.beginPath();
        for (let d = -2 * r; d <= 2 * r; d += 5) { ctx.moveTo(p.x + d - r, p.y + r); ctx.lineTo(p.x + d + r, p.y - r); }
        ctx.stroke(); ctx.restore();
        const word = L.initialsOf(n.name);
        ctx.fillStyle = m.ink; ctx.textAlign = "center"; ctx.font = `${Math.round(r * (word.length > 1 ? 0.78 : 0.95))}px "IM Fell English SC", "Modesto Condensed", serif`; ctx.fillText(word, p.x, p.y + r * 0.32);
      }
      ctx.lineWidth = width; ctx.strokeStyle = ringOf(n);
      ctx.setLineDash(n.masked || n.kind === "question" ? [3, 3] : []);
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    };
    // The chapters as soft areas under everything while nothing is focused (0.62.0): a chapter is a place on the web, not a thread.
    // None under an arranged web (0.103.0): its rings or factions are its places.
    const areas = hood || state.guide || look.arrange !== "free" ? [] : L.webChapterAreas(state, model);
    for (const a of areas) {
      const c = toScreen(view, a);
      ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(c.x, c.y, a.r * view.z, 0, Math.PI * 2);
      ctx.fillStyle = STYLE.area; ctx.fill();
      ctx.setLineDash([2, 6]); ctx.lineWidth = 1; ctx.strokeStyle = STYLE.areaEdge; ctx.stroke(); ctx.setLineDash([]);
    }
    // The rings round the party (0.103.0): friends, the wary and the neutral, the hostile.
    // Each faction's name over its cluster (0.103.0, By faction).
    // By chapter (0.104.0, 5A): a soft column under each chapter's faces.
    if (!hood && state.guide?.columns) {
      ctx.globalAlpha = 1;
      for (const c of state.guide.columns) { const p = toScreen(view, c); ctx.beginPath(); ctx.roundRect?.(p.x, p.y, c.w * view.z, c.h * view.z, 10) ?? ctx.rect(p.x, p.y, c.w * view.z, c.h * view.z); ctx.fillStyle = STYLE.area; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = STYLE.areaEdge; ctx.stroke(); }
    }
    if (!hood && state.guide?.labels) {
      ctx.globalAlpha = 1; ctx.textAlign = "center"; ctx.font = `bold ${Math.round(12 * Math.min(1.3, Math.max(0.85, view.z)))}px sans-serif`; ctx.fillStyle = STYLE.ring;
      // A column's name cut to its width (0.104.0).
      const fit = (text, w) => { if (!w || ctx.measureText(text).width <= w) return text; let s = text; while (s.length > 1 && ctx.measureText(`${s}\u2026`).width > w) s = s.slice(0, -1); return `${s.trimEnd()}\u2026`; };
      for (const l of state.guide.labels) if (l.text) { const p = toScreen(view, l); ctx.fillText(fit(l.text, l.w ? l.w * view.z : 0), p.x, p.y); }
    }
    if (!hood && state.guide?.radii) {
      const g = toScreen(view, state.guide);
      const words = ["LOREKEEPER.Web.RingFriends", "LOREKEEPER.Web.RingNeutral", "LOREKEEPER.Web.RingHostile"];
      ctx.globalAlpha = 1; ctx.setLineDash([3, 6]); ctx.lineWidth = 1;
      state.guide.radii.forEach((r, i) => { ctx.beginPath(); ctx.arc(g.x, g.y, r * view.z, 0, Math.PI * 2); ctx.strokeStyle = STYLE.areaEdge; ctx.stroke(); });
      ctx.setLineDash([]); ctx.font = `${Math.round(11 * Math.min(1.3, Math.max(0.85, view.z)))}px sans-serif`; ctx.textAlign = "center"; ctx.fillStyle = STYLE.faint;
      state.guide.radii.forEach((r, i) => ctx.fillText(t(words[i]), g.x, g.y - r * view.z + 14));
      ctx.beginPath(); ctx.arc(g.x, g.y, 7 * Math.min(1.5, Math.max(0.7, view.z)), 0, Math.PI * 2); ctx.fillStyle = STYLE.ring; ctx.fill();
    }
    // threads
    const feuds = [], said = [], knots = [], heardSeals = [];
    const bonds = model.threads.filter((th) => th.kind === "bond").length;
    let threadNo = -1;
    for (const th of model.threads) {
      threadNo += 1;
      const a = state.nodes.get(th.a), b = state.nodes.get(th.b);
      if (!a || !b) continue;
      const on = !hood || (fullSet.has(th.a) && fullSet.has(th.b));
      // 1.7.0 (the clean-up): with a face picked, a thread between two faces outside its circle is not drawn at all; it read as scribble.
      if (hood && !on && !fullSet.has(th.a) && !fullSet.has(th.b)) continue;
      // A bond in its kind's colour; a faction's thread in the faction's own (0.52.0).
      // A feud between banners (0.54.0): thick, in its kind's colour.
      const style = th.kind === "feud" ? { color: STYLE.bonds[th.bond] ?? STYLE.ring, width: 3.4 }
        : th.kind === "bond" && look.ties === "one" ? { ...STYLE.bond, color: STYLE.ring }
        : th.kind === "bond" && STYLE.bonds[th.bond] ? { ...STYLE.bond, color: STYLE.bonds[th.bond] }
          : th.kind === "faction" ? { color: alpha(th.colour || STYLE.ring, 0.8), width: 1.3 } : STYLE[th.kind] ?? STYLE.met;
      // The tie under the pointer, or the one the ledger or its card holds, drawn heavier (0.62.0).
      const lit = !!th.id && th.kind === "bond" && (th.id === view.hoverTie || th.id === view.litTie);
      const isNew = !!fresh && !!th.id && fresh.ties.has(th.id);
      // The threads draw themselves as the Web opens (0.155.0), each from its first face.
      // A tie newly known spreads in as wet ink, thick then settling, and its knot lands at the middle (ink moments, pick B).
      const inkAt = th.kind === "bond" && th.id ? view.ink?.get?.(th.id) : undefined;
      const inked = inkAt === undefined ? null : L.tieInkFrame((view.inkNow ?? inkAt) - inkAt);
      const wetInk = inked && !inked.done ? inked : null;
      const drawn = wetInk ? wetInk.drawn : view.reveal == null ? 1 : L.threadReveal(view.reveal, threadNo, model.threads.length);
      if (drawn <= 0) continue;
      const pa = toScreen(view, a), bEnd = toScreen(view, b);
      const pb = drawn < 1 ? { x: pa.x + (bEnd.x - pa.x) * drawn, y: pa.y + (bEnd.y - pa.y) * drawn } : bEnd;
      const glancing = glance && (th.a === view.glanceKey || th.b === view.glanceKey);
      if (isNew) {
        ctx.globalAlpha = on ? 0.32 : 0.1; ctx.strokeStyle = STYLE.fresh; ctx.lineWidth = style.width * Math.min(1.6, view.z) * 5; ctx.lineCap = "round"; ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke(); ctx.lineCap = "butt";
      }
      const onPath = !!pathOn && pathOn.ties.has(th.id);
      ctx.globalAlpha = (on ? 1 : 0.18) * (fresh && !isNew ? 0.22 : 1) * (glance && !glancing ? 1 - 0.84 * glance : 1) * (pathOn && !onPath ? 0.15 : 1);
      ctx.strokeStyle = onPath ? STYLE.path : isNew ? STYLE.fresh : style.color;
      ctx.lineWidth = style.width * Math.min(1.6, view.z) * (lit ? 2 : 1) * (isNew ? 1.4 : 1) * (glancing ? 1 + 0.7 * glance : 1) * (wetInk ? wetInk.width : 1) * (onPath ? 2.4 : 1);
      ctx.setLineDash(th.kind === "heard" ? [5, 4] : th.dashed && !onPath ? [6, 5] : []);
      if (wetInk && wetInk.wet > 0) {
        const keepA = ctx.globalAlpha, keepW = ctx.lineWidth;
        ctx.globalAlpha = keepA * wetInk.wet; ctx.lineWidth = keepW * 2.6; ctx.lineCap = "round"; ctx.strokeStyle = style.color;
        ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
        ctx.globalAlpha = keepA; ctx.lineWidth = keepW; ctx.lineCap = "butt"; ctx.strokeStyle = isNew ? STYLE.fresh : style.color;
      }
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
      if (wetInk?.seal && on) knots.push({ x: (pa.x + bEnd.x) / 2, y: (pa.y + bEnd.y) / 2, seal: wetInk.seal, word: th.bond ? t(`LOREKEEPER.Bond.${th.bond}`) : t("LOREKEEPER.InkMoment.Tied") });
      if (th.kind === "feud") feuds.push({ th, pa, pb, on, color: style.color });
      if (th.kind === "heard") {
        heardSeals.push({ x: (pa.x + bEnd.x) / 2, y: (pa.y + bEnd.y) / 2, on, id: th.id });
        const pointedH = (hood && on) || lit || th.a === view.hover || th.b === view.hover || look.words === "all";
        if (pointedH && drawn >= 1 && look.words !== "never") said.push({ th, words: th.label, pa, pb, on, lit, color: style.color });
      }
      if (th.kind === "bond") {
        ctx.setLineDash([]);
        // One way, of any kind (0.62.0): an arrow at the face it runs to.
        if (th.from) { const [p0, p1, to] = th.from === th.a ? [pa, pb, th.b] : [pb, pa, th.a]; arrowHead(ctx, p0, p1, radiusOf(to) + 3, 6 * Math.min(1.4, Math.max(0.8, view.z)), style.color); }
        // Its words on it: near the focus, by the face or tie under the pointer, or every tie's while there are few.
        // The view's choice (0.103.0): near the focus as before, every tie's, only the tie or face picked, or none.
        const picked = lit || th.a === view.focus || th.b === view.focus;
        const near = look.words === "never" ? false : look.words === "all" ? true : look.words === "picked" ? picked : hood ? on : (bonds <= 24 || lit || th.a === view.hover || th.b === view.hover);
        // A tie with no words says its kind (0.97.0): "rival", "kin".
        // Only where a reader is looking: near the focus, or by the face or tie under the pointer, so a busy web stays clear.
        const pointed = (hood && on) || lit || th.a === view.hover || th.b === view.hover;
        const words = String(th.label ?? "").trim() || (th.bond && pointed ? t(`LOREKEEPER.Bond.${th.bond}`) : "");
        if ((near || onPath) && drawn >= 1 && words && (!fresh || isNew)) said.push({ th, words, pa, pb, on, lit: lit || onPath, color: onPath ? STYLE.path : isNew ? STYLE.fresh : style.color });
      }
    }
    ctx.setLineDash([]);
    // Each feud's word at its middle, and the arrow of sworn toward its lord, over the threads.
    for (const { th, pa, pb, on, color } of feuds) {
      ctx.globalAlpha = on ? 1 : 0.18;
      const dx = pb.x - pa.x, dy = pb.y - pa.y, len = Math.hypot(dx, dy) || 1;
      if (th.bond === "sworn") {
        const ux = dx / len, uy = dy / len, s = 7 * Math.min(1.5, Math.max(0.8, view.z));
        const tx = pb.x - ux * s * 2.2, ty = pb.y - uy * s * 2.2;
        ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(tx + ux * s, ty + uy * s); ctx.lineTo(tx - uy * s * 0.7, ty + ux * s * 0.7); ctx.lineTo(tx + uy * s * 0.7, ty - ux * s * 0.7); ctx.closePath(); ctx.fill?.();
      }
      const px = Math.round(10 * Math.min(1.3, Math.max(0.85, view.z)));
      ctx.font = `${px}px sans-serif`; ctx.textAlign = "center";
      ctx.lineWidth = 3; ctx.strokeStyle = STYLE.sky; ctx.lineJoin = "round";
      const word = t(`LOREKEEPER.Feud.Word.${th.bond}`);
      ctx.strokeText?.(word, (pa.x + pb.x) / 2, (pa.y + pb.y) / 2 - 5); ctx.fillStyle = color; ctx.fillText?.(word, (pa.x + pb.x) / 2, (pa.y + pb.y) / 2 - 5);
    }
    ctx.globalAlpha = 1;
    // A rumour's ? seal at its middle (1.7.0, 3B), over its thread.
    for (const h of heardSeals) {
      const r = 7 * Math.min(1.4, Math.max(0.85, view.z));
      ctx.globalAlpha = (h.on ? 1 : 0.25) * (pathOn ? 0.3 : 1);
      ctx.beginPath(); ctx.arc(h.x, h.y, r, 0, Math.PI * 2); ctx.fillStyle = STYLE.sky; ctx.fill?.(); ctx.lineWidth = 1.4; ctx.strokeStyle = STYLE.heard.color; ctx.stroke?.();
      ctx.fillStyle = STYLE.heard.color; ctx.font = `bold ${Math.round(r * 1.4)}px sans-serif`; ctx.textAlign = "center"; ctx.fillText("?", h.x, h.y + r * 0.5);
    }
    ctx.globalAlpha = 1;
    // Each tie's words in a small pill beside its middle (0.93.0: on the line they slipped under portraits
    // and other lines), never one on another nor on a face (0.62.0); drawn once the faces are, their places kept so the names
    // make room round them. Its middle first, else either side of the line.
    const wordTaken = [];
    view.tieLabels = [];
    const drawWords = (discs) => {
      if (!said.length) return;
      const wpx = Math.round(10.5 * Math.min(1.3, Math.max(0.85, view.z)));
      ctx.font = `italic ${wpx}px sans-serif`; ctx.textAlign = "center";
      const wm = (str) => ctx.measureText?.(str)?.width ?? String(str).length * wpx * 0.55;
      const padX = 6, h = wpx + 6;
      const plan = L.webLabelPlan(said.map((x) => {
        const mx = (x.pa.x + x.pb.x) / 2, my = (x.pa.y + x.pb.y) / 2, len = Math.hypot(x.pb.x - x.pa.x, x.pb.y - x.pa.y) || 1;
        const nx = -(x.pb.y - x.pa.y) / len, ny = (x.pb.x - x.pa.x) / len, off = h * 0.9;
        return { key: x.th.id, text: L.webTrim(x.words, x.lit ? 420 : 170, wm), x: mx, y: my + wpx / 2 - 1, alt: { x: mx + nx * off, y: my + ny * off + wpx / 2 - 1 }, alts: [{ x: mx - nx * off, y: my - ny * off + wpx / 2 - 1 }],
          priority: (x.lit ? 100 : 0) + (x.on ? 10 : 0), color: x.color, alpha: x.on ? 1 : 0.35 };
      }), { measure: (str) => wm(str) + padX * 2, height: h, taken: discs });
      for (const l of plan) {
        const w = wm(l.text) + padX * 2, box = { x0: l.x - w / 2, x1: l.x + w / 2, y0: l.y - wpx - 3, y1: l.y + 4 };
        ctx.globalAlpha = l.alpha;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(box.x0, box.y0, w, box.y1 - box.y0, (box.y1 - box.y0) / 2); else ctx.rect?.(box.x0, box.y0, w, box.y1 - box.y0);
        ctx.fillStyle = STYLE.sky; ctx.fill?.(); ctx.lineWidth = 1; ctx.strokeStyle = l.color; ctx.stroke?.();
        ctx.fillStyle = STYLE.ink; ctx.fillText(l.text, l.x, l.y);
        wordTaken.push(box); view.tieLabels.push({ id: l.key, ...box });
      }
      ctx.globalAlpha = 1;
    };
    // The faces' discs, for the words to keep off.
    const discBox = (key, r) => { const n = state.nodes.get(key); if (!n) return null; const p = toScreen(view, n); return { x0: p.x - r - 2, x1: p.x + r + 2, y0: p.y - r - 2, y1: p.y + r + 2 }; };
    // The GM's + beside the face under the pointer, and the thread it is drawing (0.62.0), over everything else.
    // Our guesses (0.106.0): red dashes between the two faces, a ? at the middle; the one pointed at says
    // its words and whose guess it is. Faint beside a focus they do not touch.
    view.guessSpots = [];
    // Each new tie's knot seal (ink moments, pick B): a small round seal in the web's gold, its kind's word on it, over everything.
    const drawKnots = () => {
      for (const k of knots) {
        const r = 13 * Math.min(1.3, Math.max(0.85, view.z));
        ctx.save?.(); ctx.translate?.(k.x, k.y); ctx.rotate?.(k.seal.rot); ctx.scale?.(k.seal.scale, k.seal.scale);
        ctx.globalAlpha = k.seal.alpha; ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fillStyle = STYLE.ring; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = alpha("#000000", 0.22); ctx.beginPath(); ctx.arc(0, 0, r - 2, 0, Math.PI * 2); ctx.stroke();
        const word = String(k.word ?? "").slice(0, 9), px = Math.max(7, Math.round(r * (word.length > 5 ? 0.5 : 0.62)));
        ctx.font = `bold ${px}px serif`; ctx.textAlign = "center"; ctx.fillStyle = STYLE.sky;
        ctx.fillText(word.charAt(0).toUpperCase() + word.slice(1), 0, px * 0.36);
        ctx.restore?.();
      }
      ctx.globalAlpha = 1;
    };
    const drawGuesses = () => {
      for (const g of view.guesses ?? []) {
        const a = state.nodes.get(g.a), b = state.nodes.get(g.b);
        if (!a || !b) continue;
        const pa = toScreen(view, a), pb = toScreen(view, b);
        const on = !hood || fullSet.has(g.a) || fullSet.has(g.b);
        const lit = g.id === view.hoverGuess;
        ctx.globalAlpha = on ? (lit ? 1 : 0.75) : 0.15;
        ctx.strokeStyle = STYLE.guess; ctx.lineWidth = (lit ? 2.6 : 1.8) * Math.min(1.5, view.z); ctx.setLineDash([6, 6]);
        ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke(); ctx.setLineDash([]);
        if (!on) continue;
        // Two fifths along, clear of a tie's words, which sit at the middle.
        const m = { x: pa.x + (pb.x - pa.x) * 0.4, y: pa.y + (pb.y - pa.y) * 0.4 }, r = 9 * Math.min(1.3, Math.max(0.85, view.z));
        ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(m.x, m.y, r, 0, Math.PI * 2); ctx.fillStyle = STYLE.guess; ctx.fill();
        ctx.fillStyle = STYLE.guessInk; ctx.font = `bold ${Math.round(r * 1.3)}px sans-serif`; ctx.textAlign = "center"; ctx.fillText("?", m.x, m.y + r * 0.45);
        view.guessSpots.push({ id: g.id, x: m.x, y: m.y, r });
      }
      const g = (view.guesses ?? []).find((x) => x.id === view.hoverGuess), spot = view.guessSpots.find((x) => x.id === view.hoverGuess);
      if (!g || !spot) return;
      const lines = [`${g.aName} \u2194 ${g.bName}`, g.label ? `\u201c${g.label}\u201d` : "", g.by].filter(Boolean);
      ctx.font = "12px sans-serif";
      const w = Math.max(...lines.map((l) => ctx.measureText?.(l)?.width ?? l.length * 6)) + 16, h = lines.length * 16 + 10;
      const x = Math.min(spot.x + 14, W - w - 6), y = Math.max(6, spot.y - h / 2);
      ctx.globalAlpha = 0.96; ctx.fillStyle = STYLE.sky; ctx.strokeStyle = STYLE.guess; ctx.lineWidth = 1;
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, 6); else ctx.rect?.(x, y, w, h); ctx.fill(); ctx.stroke();
      ctx.globalAlpha = 1; ctx.textAlign = "left";
      lines.forEach((l, i) => { ctx.fillStyle = i === 0 ? STYLE.ink : i === lines.length - 1 && g.by ? STYLE.dim : STYLE.ink; ctx.font = i === 0 ? "bold 12px sans-serif" : i === 1 && g.label ? "italic 12px sans-serif" : "11px sans-serif"; ctx.fillText(l, x + 8, y + 18 + i * 16); });
    };
    const overlay = () => {
      // The × on the thread pointed at (0.67.0): a dark disc ringed in rose, the cross in rose.
      const cutTh = view.cutTie ? model.threads.find((th) => th.id === view.cutTie) : null;
      const c = cutTh ? L.webCutSpot(state, view, cutTh) : null;
      if (c) {
        ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2); ctx.fillStyle = STYLE.sky; ctx.fill();
        ctx.lineWidth = 1.6; ctx.strokeStyle = STYLE.cut; ctx.stroke();
        const k = c.r * 0.45;
        ctx.beginPath(); ctx.moveTo(c.x - k, c.y - k); ctx.lineTo(c.x + k, c.y + k); ctx.moveTo(c.x + k, c.y - k); ctx.lineTo(c.x - k, c.y + k); ctx.lineWidth = 2; ctx.stroke();
      }
      if (view.linkFrom && state.nodes.get(view.linkFrom)) {
        const from = toScreen(view, state.nodes.get(view.linkFrom));
        ctx.globalAlpha = 1; ctx.strokeStyle = STYLE.handle; ctx.lineWidth = 1.6; ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.arc(from.x, from.y, radiusOf(view.linkFrom) + 6, 0, Math.PI * 2); ctx.stroke();
        if (view.linkTo) { ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(view.linkTo.x, view.linkTo.y); ctx.stroke(); }
        ctx.setLineDash([]);
      }
      const h = view.handleKey ? L.webHandleSpot(state, view, model, view.handleKey) : null;
      if (h) {
        ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2); ctx.fillStyle = STYLE.handle; ctx.fill();
        ctx.lineWidth = 2; ctx.strokeStyle = STYLE.sky; ctx.stroke();
        ctx.font = `bold ${Math.round(h.r * 1.6)}px sans-serif`; ctx.textAlign = "center"; ctx.fillStyle = STYLE.sky; ctx.fillText("+", h.x, h.y + h.r * 0.55);
      }
    };
    // nodes
    // A faction is a small banner in its colour (0.52.0), its edge dashed while hidden from players.
    const drawBanner = (n, p, size, a = 1) => {
      const w = size * 1.5, h = size * 1.9, notch = size * 0.55;
      ctx.globalAlpha = a;
      ctx.beginPath(); ctx.moveTo(p.x - w / 2, p.y - h / 2); ctx.lineTo(p.x + w / 2, p.y - h / 2); ctx.lineTo(p.x + w / 2, p.y + h / 2); ctx.lineTo(p.x, p.y + h / 2 - notch); ctx.lineTo(p.x - w / 2, p.y + h / 2); ctx.closePath();
      ctx.fillStyle = n.colour || STYLE.ring; ctx.fill();
      ctx.lineWidth = 1.2; ctx.strokeStyle = STYLE.sky; ctx.setLineDash(n.hidden ? [3, 2] : []); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    };
    const drawDot = (key, r, alpha) => {
      const p = toScreen(view, state.nodes.get(key));
      const n = byKey.get(key);
      if (n?.kind === "faction") return drawBanner(n, p, 5 * Math.min(1.5, Math.max(0.7, view.z)), alpha);
      // A group of strangers (0.93.0, look A): a dashed ring with how many, opened by a click.
      if (n?.kind === "strangers") {
        const rr = (9 + Math.min(10, n.count ?? 2)) * Math.min(1.4, Math.max(0.8, view.z));
        ctx.globalAlpha = alpha; ctx.beginPath(); ctx.arc(p.x, p.y, rr, 0, Math.PI * 2); ctx.fillStyle = STYLE.sky; ctx.fill?.();
        ctx.setLineDash([4, 3]); ctx.lineWidth = 1.4; ctx.strokeStyle = STYLE.dim; ctx.stroke(); ctx.setLineDash([]);
        ctx.font = `bold ${Math.round(rr * 0.9)}px sans-serif`; ctx.textAlign = "center"; ctx.fillStyle = STYLE.ink; ctx.fillText(String(n.count ?? ""), p.x, p.y + rr * 0.32);
        ctx.globalAlpha = 1;
        return;
      }
      // A face on the whole web as a portrait or its initials (0.103.0, 3A), its ring its standing; dots only when asked for.
      if (n && !n.kind && look.faces !== "dots" && !hood) {
        if (view.linkFrom && key !== view.linkFrom) { ctx.globalAlpha = 0.85; ctx.lineWidth = 1.5; ctx.strokeStyle = STYLE.handle; ctx.beginPath(); ctx.arc(p.x, p.y, (RADIUS.face + 5) * dotScale, 0, Math.PI * 2); ctx.stroke(); }
        ctx.globalAlpha = alpha * dimOf(key);
        if (fresh && fresh.faces.has(key)) { ctx.fillStyle = STYLE.fresh; ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.arc(p.x, p.y, (RADIUS.face + 6) * dotScale, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = alpha * dimOf(key); }
        drawFace(n, p, RADIUS.face * dotScale, { width: key === view.hover ? 2.5 : 1.5 });
        ctx.globalAlpha = 1;
        return;
      }
      // While a tie waits for its other face (0.99.0), every face is a target with a ring.
      if (view.linkFrom && key !== view.linkFrom && n && !n.kind) { ctx.globalAlpha = 0.85; ctx.lineWidth = 1.5; ctx.strokeStyle = STYLE.handle; ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.6 * Math.min(1.5, Math.max(0.7, view.z)), 0, Math.PI * 2); ctx.stroke(); }
      ctx.globalAlpha = alpha * dimOf(key);
      if (fresh && fresh.faces.has(key)) { ctx.fillStyle = STYLE.fresh; ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.4 * Math.min(1.5, Math.max(0.7, view.z)), 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = alpha; }
      ctx.fillStyle = fresh && fresh.faces.has(key) ? STYLE.fresh : STYLE.ring;
      ctx.beginPath(); ctx.arc(p.x, p.y, r * Math.min(1.5, Math.max(0.7, view.z)), 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
    };
    // Names last, over every disc and thread, each with a dark edge so it reads over a line; trimmed, and never one on another (webLabelPlan).
    // Where each name was drawn is kept on the view, so a click on a name lands on the name wherever it went (webHit).
    view.labels = [];
    const names = (list, size, taken = []) => {
      const px = Math.round(size * Math.min(1.4, Math.max(0.85, view.z)));
      ctx.font = `${px}px sans-serif`;
      ctx.textAlign = "center";
      const measure = (s) => ctx.measureText?.(s)?.width ?? String(s).length * size * 0.55;
      const maxW = 150 * Math.min(1.4, Math.max(0.85, view.z));
      const plan = L.webLabelPlan(list.map((l) => ({ ...l, text: L.webTrim(l.text, maxW, measure) })), { measure, height: size + 2, taken });
      ctx.lineWidth = 3; ctx.strokeStyle = STYLE.sky; ctx.lineJoin = "round";
      for (const l of plan) {
        ctx.font = `${l.bold ? "bold " : ""}${px}px sans-serif`;
        ctx.globalAlpha = l.alpha ?? 1; ctx.strokeText?.(l.text, l.x, l.y); ctx.fillStyle = STYLE.ink; ctx.fillText(l.text, l.x, l.y);
        const w = measure(l.text);
        view.labels.push({ key: l.key, x0: l.x - w / 2 - 2, x1: l.x + w / 2 + 2, y0: l.y - px - 2, y1: l.y + 4 });
      }
      ctx.globalAlpha = 1;
    };
    if (!hood) {
      for (const n of model.nodes) if (state.nodes.has(n.key)) drawDot(n.key, RADIUS.dot, look.faces === "dots" ? 0.9 : 1);
      drawWords(model.nodes.map((n) => discBox(n.key, (n.kind ? RADIUS.dot : wholeR) * dotScale)).filter(Boolean));
      // Each chapter's name at the top of its area (0.62.0), never left out; the faces' names then make room for them.
      const chPx = Math.round(13 * Math.min(1.4, Math.max(0.9, view.z)));
      ctx.globalAlpha = 1; ctx.fillStyle = STYLE.dim; ctx.textAlign = "center"; ctx.font = `${chPx}px sans-serif`;
      const chMeasure = (s) => ctx.measureText?.(s)?.width ?? String(s).length * 13 * 0.55;
      const chapters = areas.map((a) => { const c = toScreen(view, a); return { key: a.chapter, text: a.chapter, x: c.x, y: c.y - a.r * view.z + chPx + 6, alt: { x: c.x, y: c.y - 22 * view.z }, priority: a.count }; });
      const placed = L.webLabelPlan(chapters, { measure: chMeasure, height: chPx + 2, taken: wordTaken });
      // 1.7.0: a chapter's name that would sit on another is left to the index, never drawn over it.
      const shown = placed;
      const taken = [...wordTaken, ...shown.map((l) => { const w = chMeasure(l.text); return { x0: l.x - w / 2 - 2, x1: l.x + w / 2 + 2, y0: l.y - chPx - 2, y1: l.y + 3 }; })];
      for (const l of shown) ctx.fillText(l.text, l.x, l.y);
      // Every face named (0.62.0: no longer only at 60 faces or fewer, which left a real campaign's web nameless): as many as fit,
      // the face under the pointer and the best tied first; zooming in names the rest.
      // Names as the view says (0.103.0): as many as fit, only the face under the pointer, or none.
      const named = look.names === "never" ? [] : look.names === "hover" ? model.nodes.filter((n) => n.key === view.hover) : model.nodes;
      names(named.filter((n) => state.nodes.has(n.key)).map((n) => {
        const p = toScreen(view, state.nodes.get(n.key));
        // A group of strangers is named below its ring, not its dot.
        const off = n.kind === "strangers" ? (9 + Math.min(10, n.count ?? 2)) * Math.min(1.4, Math.max(0.8, view.z)) : (n.kind ? RADIUS.dot : wholeR) * dotScale;
        return { key: n.key, text: n.name, x: p.x, y: p.y + off + 13, alt: { x: p.x, y: p.y - off - 5 },
          priority: (n.key === view.hover ? 100 : 0) + (fresh?.faces.has(n.key) ? 50 : 0) + (state.nodes.get(n.key)?.deg ?? 0), alpha: dimOf(n.key) < 1 ? 0.45 : 1 };
      }), 11, taken);
      drawGuesses();
      drawKnots();
      overlay();
      return { full: [], faint: [] };
    }
    for (const key of faint) drawDot(key, RADIUS.faint, 0.6);
    const labels = [];
    // One face's ring names its outer faces too, quietly (0.93.0, look B): whose others they are, without a hover; so does a
    // tie waiting for its other face (0.99.0), each face then a target to read.
    if (view.ring || view.linkFrom) for (const key of faint) {
      const n = byKey.get(key); const p = toScreen(view, state.nodes.get(key));
      if (n && key !== view.hover) labels.push({ key, text: n.name, x: p.x, y: p.y + RADIUS.faint * dotScale + 13, alt: { x: p.x, y: p.y - RADIUS.faint * dotScale - 5 }, priority: 1, alpha: 0.55 });
    }
    // A faded face names itself while the pointer is over it, so the rest of the web can be read without leaving the focus.
    if (view.hover && faint.includes(view.hover)) {
      const n = byKey.get(view.hover); const p = toScreen(view, state.nodes.get(view.hover));
      if (n) labels.push({ key: n.key, text: n.name, x: p.x, y: p.y + RADIUS.faint * dotScale + 13, priority: 500, alpha: 0.9 });
    }
    for (const key of full) {
      const n = byKey.get(key); const p = toScreen(view, state.nodes.get(key));
      const r = RADIUS.full * Math.min(1.5, Math.max(0.7, view.z));
      const isFocus = key === view.focus;
      if (n.kind === "faction") {
        drawBanner(n, p, r * 0.8);
        labels.push({ key, text: n.name, x: p.x, y: p.y + r + 14, alt: { x: p.x, y: p.y - r - 5 }, bold: isFocus, priority: (isFocus ? 1000 : 0) + (key === view.hover ? 100 : 0) });
        continue;
      }
      ctx.globalAlpha = dimOf(key);
      if (fresh?.faces.has(key)) { ctx.beginPath(); ctx.arc(p.x, p.y, r + 6, 0, Math.PI * 2); ctx.fillStyle = STYLE.fresh; ctx.globalAlpha = 0.3; ctx.fill(); ctx.globalAlpha = 1; }
      drawFace(n, p, r, { width: isFocus ? 3 : 1.5 });
      ctx.globalAlpha = 1;
      labels.push({ key, text: n.name, x: p.x, y: p.y + r + 14, alt: { x: p.x, y: p.y - r - 5 }, bold: isFocus, priority: (isFocus ? 1000 : 0) + (key === view.hover ? 100 : 0) + (state.nodes.get(key)?.deg ?? 0) });
    }
    drawWords([...full, ...faint].map((k) => discBox(k, (fullSet.has(k) ? RADIUS.full : RADIUS.faint) * Math.min(1.5, Math.max(0.7, view.z)))).filter(Boolean));
    names(look.names === "never" ? labels.filter((l) => l.key === view.focus) : look.names === "hover" ? labels.filter((l) => l.key === view.focus || l.key === view.hover) : labels, 12, wordTaken);
    drawGuesses();
    drawKnots();
    overlay();
    return { full, faint };
  };

  /** Each named chapter as a soft area round its faces (0.62.0), in the web's own units: its middle and a radius. */
  L.webChapterAreas = (state, model) => L.webLayout.constellations(model).filter((c) => c.chapter).map((c) => {
    const pts = c.keys.map((k) => state?.nodes?.get(k)).filter(Boolean);
    if (!pts.length) return null;
    const x = pts.reduce((s, p) => s + p.x, 0) / pts.length, y = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    return { chapter: c.chapter, x, y, r: Math.max(...pts.map((p) => Math.hypot(p.x - x, p.y - y))) + 30, count: pts.length };
  }).filter(Boolean);

  /** Where the GM's + sits beside a face, on screen (0.62.0): up and to the right of its disc or dot, a finger's width on touch. */
  L.webHandleSpot = (state, view, model, key, { touch = false } = {}) => {
    const p = state?.nodes?.get(key);
    if (!p) return null;
    const s = toScreen(view, p);
    const hood = hoodOf(view, model);
    const r = ((hood && hood.full.has(key)) ? RADIUS.full : RADIUS.dot + 4) * Math.min(1.5, Math.max(0.7, view.z));
    const off = r * 0.75 + 7;
    return { x: s.x + off, y: s.y - off, r: touch ? 12 : 8 };
  };

  /**
   * Where a tie's card goes (0.62.0; found live: under the thread's middle it sat on both faces): right of the pair where it
   * fits, else left of it, else below or above it; always inside the Web's box. Screen pixels; `r` a face's radius.
   */
  L.webCardSpot = ({ pa, pb, r = 22, rx = r, cw = 300, ch = 280, w = 800, h = 600 }) => {
    // `rx`: how far a face reaches sideways, its name included (found live: the card clipped a name).
    const minX = Math.min(pa.x, pb.x) - rx, maxX = Math.max(pa.x, pb.x) + rx, minY = Math.min(pa.y, pb.y) - r, maxY = Math.max(pa.y, pb.y) + r;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const midY = clamp((pa.y + pb.y) / 2 - ch / 2, 8, Math.max(8, h - ch - 8));
    if (maxX + 16 + cw <= w - 8) return { left: maxX + 16, top: midY, beside: true };
    if (minX - 16 - cw >= 8) return { left: minX - 16 - cw, top: midY, beside: true };
    const left = clamp((pa.x + pb.x) / 2 - cw / 2, 8, Math.max(8, w - cw - 8));
    return { left, top: maxY + 16 + ch <= h - 8 ? maxY + 16 : Math.max(8, minY - 16 - ch), beside: false };
  };
  /**
   * How far to slide the view so a tie's card fits beside its pair (found live: with the ledger open, a focused pair in the
   * middle left no room on either side and the card sat on them). 0 when the Web is too narrow for the pair and the card both.
   */
  L.webCardRoom = ({ pa, pb, r = 22, rx = r, cw = 300, w = 800 }) => {
    const minX = Math.min(pa.x, pb.x) - rx, maxX = Math.max(pa.x, pb.x) + rx;
    if ((maxX - minX) + 16 + cw + 16 > w) return 0;
    return Math.min(0, (w - 8 - cw - 16) - maxX);
  };

  /**
   * The tie under a screen point (0.62.0): the nearest bond thread within `pad` pixels; a met-together thread is never one,
   * unless `met` (0.67.0: the GM's × sits on either kind, and cutting a met-together thread hides it).
   */
  L.webThreadAt = (state, view, model, sx, sy, { pad = 8, met = false } = {}) => {
    // Its words first, where they were drawn (found live: a thin thread on a web still settling is hard to hit).
    const said = (view?.tieLabels ?? []).find((l) => sx >= l.x0 && sx <= l.x1 && sy >= l.y0 && sy <= l.y1);
    if (said) { const th = (model?.threads ?? []).find((x) => x.kind === "bond" && x.id === said.id); if (th) return th; }
    let best = null, bd = pad;
    for (const th of model?.threads ?? []) {
      if (th.kind !== "bond" && !(met && th.kind === "met" && th.id)) continue;
      const a = state?.nodes?.get(th.a), b = state?.nodes?.get(th.b);
      if (!a || !b) continue;
      const pa = toScreen(view, a), pb = toScreen(view, b);
      const dx = pb.x - pa.x, dy = pb.y - pa.y, l2 = dx * dx + dy * dy || 1;
      const u = Math.max(0, Math.min(1, ((sx - pa.x) * dx + (sy - pa.y) * dy) / l2));
      const d = Math.hypot(sx - (pa.x + u * dx), sy - (pa.y + u * dy));
      if (d <= bd) { bd = d; best = th; }
    }
    return best;
  };

  /**
   * Where the GM's × sits on a thread (0.67.0): just below its middle, on screen, and how big; below, as a
   * tie's words are drawn just above the middle and a click on them opens the tie (review: the × lay on the words).
   */
  L.webCutSpot = (state, view, th) => {
    const a = th ? state?.nodes?.get(th.a) : null, b = th ? state?.nodes?.get(th.b) : null;
    if (!a || !b) return null;
    const pa = toScreen(view, a), pb = toScreen(view, b), r = 9;
    return { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 + r + 4, r };
  };
  /** The tie whose words are under a screen point, as last drawn; null for none. */
  L.webLabelAt = (view, sx, sy) => (view?.tieLabels ?? []).find((l) => sx >= l.x0 && sx <= l.x1 && sy >= l.y0 && sy <= l.y1)?.id ?? null;

  /** What sits under a screen point: a node's disc, a full node's name beneath it, or nothing. */
  L.webHit = (state, view, model, sx, sy, { pad = 2 } = {}) => {
    const hood = hoodOf(view, model);
    const scale = Math.min(1.5, Math.max(0.7, view.z));
    let best = null, bestD = Infinity;
    for (const n of model.nodes) {
      const p = state.nodes.get(n.key); if (!p) continue;
      const full = !hood || hood.full.has(n.key);
      if (hood && !full && !hood.faint.has(n.key)) continue;
      const s = toScreen(view, p);
      // A group of strangers is hit over its whole ring (0.93.0: a click near its edge missed the dot-sized target).
      const r = (hood && full ? RADIUS.full : n.kind === "strangers" ? 9 + Math.min(10, n.count ?? 2) : 8) * scale;
      const d = Math.hypot(s.x - sx, s.y - sy);
      if (d <= r + pad && d < bestD) { best = { key: n.key, part: "disc" }; bestD = d; continue; }
      if (hood && full && Array.isArray(view.labels)) {
        // The name where it was drawn (below, above, trimmed), as webDraw placed it.
        const box = view.labels.find((l) => l.key === n.key);
        if (box && sx >= box.x0 && sx <= box.x1 && sy >= box.y0 && sy <= box.y1 && d < bestD) { best = { key: n.key, part: "name" }; bestD = d; }
      } else if (hood && full) {
        const half = Math.max(24, String(n.name ?? "").length * 3.6 * scale);
        if (Math.abs(sx - s.x) <= half && sy > s.y + r + 2 && sy <= s.y + r + 20 * scale && d < bestD) { best = { key: n.key, part: "name" }; bestD = d; }
      }
    }
    return best;
  };
  /** The node under a screen point, by disc or by name. */
  L.webPick = (state, view, model, sx, sy, opts) => L.webHit(state, view, model, sx, sy, opts)?.key ?? null;

  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

  /**
   * The web on a canvas: model, layout, view, images, the loop and the
   * pointer. Any host mounts one on a canvas element; the window and the
   * sidebar tab both do. Callbacks: onFocus(key|null), onOpen(node, shift).
   */
  // Ink moments : the ties this client has drawn as known, kept per world in its storySeen, and
  // the ones inking now (id -> when they began), shared by every Web drawn on this screen so a re-render goes on, never again.
  const inking = new Map();
  let inkSeen;
  const inkKey = () => `${game.world?.id ?? "world"}.tiesInked`;
  /** The ties new to this client since it last drew the Web: seen from now on, and inking unless the screen asks for calm. */
  L.webInkTake = (model, { now = globalThis.performance?.now?.() ?? Date.now() } = {}) => {
    if (inkSeen === undefined) { const was = L.setting?.("storySeen")?.[inkKey()]; inkSeen = Array.isArray(was) ? was : null; }
    const first = inkSeen === null, { fresh, seen } = L.inkSeenTake(inkSeen, L.tieInkIds(model));
    inkSeen = seen;
    if (first || fresh.length) {
      const all = { ...(L.setting?.("storySeen") ?? {}), [inkKey()]: seen };
      Promise.resolve(game.settings?.set?.(L.ID, "storySeen", all)).catch((err) => console.warn(`${L.ID} | ink seen`, err));
    }
    if (!L.motionCalm?.() && L.setting?.("moments") !== false) for (const id of fresh) inking.set(id, now);
    return fresh;
  };
  /** True while a tie still inks; those done are let go. */
  L.webInkLive = (now) => { for (const [id, at] of inking) if (now - at >= L.TIE_INK.end) inking.delete(id); return inking.size > 0; };
  /** For tests: forget what this screen has seen. */
  L.webInkReset = () => { inking.clear(); inkSeen = undefined; };

  class WebCanvas {
    model = { nodes: [], threads: [] };
    state = null;
    view = { z: 1, px: 0, py: 0, focus: null, hover: null, dpr: 1 };
    images = new Map();
    broken = new Set();
    held = false;
    settled = false;
    #raf = null;
    #revealAt = 0;
    #drag = null;
    #pointers = new Map();
    #pinch = null;
    #ctx = null;
    #observer = null;
    #stopped = false;
    #quiet = 0;
    // Until someone pans, zooms or focuses, the view keeps every face in sight as the web settles and the window changes size.
    #autoFit = true;
    // A focus stays in the middle while the web settles, until someone moves the view.
    #follow = false;
    #warned = false;
    /** Whether the view keeps every face in sight; a host that remounts the web carries it over (the Map tab). */
    get autoFit() { return this.#autoFit; }
    set autoFit(on) { this.#autoFit = !!on; }

    #link = null;
    #linkPending = null;
    #cutPress = null;
    // The force layout of the whole web, and one face's ring while it is open (0.93.0, look B): `state` is whichever is drawn.
    #force = null;
    #ringLayout = null;
    constructor(canvas, { onFocus = null, onOpen = null, minWidth = 1, minHeight = 1, factions = null, edit = false, onLink = null, onTie = null, onLinkPending = null, onFrame = null, onCut = null, tidy = null, ring = null, onUnfold = null, fresh = null, asPlayers = null, look = null, guesses = null, ink = false, asOf = null, onPath = null, onHeardFrame = null } = {}) {
      this.fresh = fresh; this.asPlayers = asPlayers; this.guesses = guesses;
      // 1.7.0: the session replayed (5B), and how two faces are connected (1A).
      this.asOf = asOf; this.onPath = onPath; this.onHeardFrame = onHeardFrame;
      // The Web window's ties ink in when newly known (ink moments); the card's Map never takes them.
      this.ink = !!ink;
      // How this person draws the web (0.103.0, the View drawer); every web without one draws as it always did, with portraits.
      this.look = look;
      // A player's web tidied (0.93.0, look A: { met, unfold } or null), a focus read as one face's ring (look B), and a group of
      // strangers opened when it is picked.
      this.tidy = tidy; this.ring = ring; this.onUnfold = onUnfold;
      this.canvas = canvas; this.onFocus = onFocus; this.onOpen = onOpen; this.minWidth = minWidth; this.minHeight = minHeight;
      // The GM's ways in (0.62.0): the + beside a face draws a tie (onLink), a click on a thread opens it (onTie).
      this.edit = !!edit; this.onLink = onLink; this.onTie = onTie; this.onLinkPending = onLinkPending; this.onCut = onCut;
      // After each frame drawn: a tie's card keeps beside its pair while the web settles (found live: placed once, it ended on a face).
      this.onFrame = onFrame;
      // Whether this host shows factions (0.52.0): the Web window asks its person's switch; the card's Map tab never does (review).
      this.factions = factions;
    }

    /** Size the canvas to its box, build the model, bind the pointer, start the loop. */
    mount() {
      this.#stopped = false;
      this.#ctx = this.canvas.getContext("2d");
      this.fit();
      if (!this.state) this.rebuild({ keep: false });
      this.#bindPointer(this.canvas);
      this.#observer?.disconnect?.();
      if (globalThis.ResizeObserver) { this.#observer = new ResizeObserver(() => this.fit()); this.#observer.observe(this.canvas.parentElement); }
      if (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) { for (let i = 0; i < 400 && !L.webLayout.done(this.state, L.webLayout.step(this.state)); i += 1); this.settled = true; if (this.#autoFit) this.fitAll({ keepAuto: true }); }
      this.#wake();
    }

    /** The box's size in CSS pixels. */
    get width() { return this.state?.width ?? 0; }
    get height() { return this.state?.height ?? 0; }

    /**
     * Match the canvas to its box: its bitmap at the screen's pixel density
     * (devicePixelRatio), sharp on a Retina screen, while everything is laid
     * out and hit in CSS pixels. A new size moves the web to the new middle.
     */
    fit() {
      const canvas = this.canvas; if (!canvas?.parentElement) return false;
      // The box's inner size, in layout pixels: no border, and no transform (a scaled window) to throw the hit-testing off.
      const box = canvas.parentElement;
      // A minimised window or a hidden tab measures nothing: keep the layout as it was rather than crush it into a point.
      if (!(box.clientWidth > 0) || !(box.clientHeight > 0)) return false;
      const w = Math.max(this.minWidth, Math.floor(box.clientWidth)), h = Math.max(this.minHeight, Math.floor(box.clientHeight));
      const dpr = Math.max(1, Math.min(3, globalThis.devicePixelRatio || 1));
      const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
      const sized = this.state && this.state.width === w && this.state.height === h;
      if (canvas.width === bw && canvas.height === bh && this.view.dpr === dpr && (sized || !this.state)) return false;
      canvas.width = bw; canvas.height = bh; this.view.dpr = dpr;
      if (this.#ringLayout && this.view.focus && !sized) {
        if (this.#force) L.webLayout.resize(this.#force, w, h);
        this.#setRing(this.view.focus, { width: w, height: h });
      } else if (this.state && !sized) {
        L.webLayout.resize(this.state, w, h);
        // An arranged web is laid out again for the new box, its rings with it (found live: the rings stayed where they were).
        if (this.state.guide || (this.view.look?.arrange ?? "free") !== "free") this.#arrange(w, h);
        if (this.#autoFit) this.fitAll({ keepAuto: true });
        else if (this.view.focus) this.#centreOn(this.view.focus);
        this.settled = false;
      }
      this.#wake();
      return true;
    }

    /** The model from the record, positions kept for faces that remain. */
    rebuild({ keep = true } = {}) {
      const record = L.getRecord();
      // Factions as banners only when this person switched them on (0.52.0): hidden, or able to be hidden.
      // The GM's web as the players see it, when its host asks (0.99.0, the "what do your players see").
      const asPlayers = !!this.asPlayers?.();
      this.model = L.webModel(record, { isGM: !!game.user?.isGM && !asPlayers, viewerId: asPlayers ? null : game.user?.id ?? null, factions: !!this.factions?.() });
      const tidy = this.tidy?.() ?? null;
      if (tidy) {
        this.model = L.tidyWeb(this.model, tidy);
        for (const n of this.model.nodes) if (n.kind === "strangers") n.name = t(n.place ? "LOREKEEPER.Web.Strangers" : "LOREKEEPER.Web.StrangersHere", { count: n.count, place: n.place });
      }
      // What the view shows (0.103.0): people, beasts, masked faces, faces never met.
      this.view.look = L.webLookOf(this.look?.() ?? {});
      this.model = L.webFilter(this.model, this.view.look);
      // Replaying a session (1.7.0, 5B): the Web as it stood after it, that night's faces and ties glowing.
      const night = this.asOf?.() ?? null;
      let nightFresh = null;
      if (night) { const was = L.webAsOf(this.model, record, night, { clock: L.dateCtx(record, { t }).clock }); this.model = was.model; nightFresh = was.fresh; }
      const box = this.canvas?.parentElement;
      const width = this.state?.width || Math.floor(box?.clientWidth) || 900, height = this.state?.height || Math.floor(box?.clientHeight) || 560;
      const old = keep ? (this.#force ?? this.state) : null;
      this.#force = L.webLayout.init(this.model, { width, height, seed: this.model.nodes.length * 7919 + 13 });
      this.state = this.#force;
      const kept = L.webLayout.keepPlaces(old, this.state);
      this.state.spread = this.view.look.faces === "dots" ? 1 : 1.45;
      this.#arrange(width, height);
      // Kept places start warm, not hot (0.63.0): a new tie or face settles in without the whole web shaking out again,
      // and a change that moves no face or thread (a tie's words, a note) keeps the web's own heat, so nothing stirs.
      if (old) { this.state.alpha = old.alpha ?? this.state.alpha; if (!L.webLayout.sameShape(old, this.state)) L.webLayout.reheat(this.state, 0.3); }
      // A banner new to this layout starts among its members where they now stand (review: it flew in from elsewhere).
      if (old) L.webLayout.placeBanners(this.model, this.state, new Set(this.model.nodes.filter((n) => n.kind === "faction" && !kept.has(n.key)).map((n) => n.key)));
      // What is new since the last session, when its host asks for it (0.97.0).
      this.view.fresh = this.fresh?.(this.model, record) ?? null;
      if (nightFresh && (nightFresh.faces.size || nightFresh.ties.size)) this.view.fresh = nightFresh;
      if (this.view.path) { const keys = new Set(this.model.nodes.map((n) => n.key)); if ([...this.view.path.keys].some((k) => !keys.has(k))) this.view.path = null; }
      // The party's open guesses (0.106.0, 16B), drawn over the threads when this host shows them.
      this.view.guesses = this.guesses?.(this.model, record) ?? null;
      if (this.ink) { try { L.webInkTake(this.model); } catch (err) { console.warn(`${L.ID} | ink thread`, err); } this.view.ink = inking; }
      if (this.#drag?.key && !this.state.nodes.has(this.#drag.key)) this.#drag = null;
      if (this.view.focus && !this.model.nodes.some((n) => n.key === this.view.focus)) { this.#ringLayout = null; this.view.ring = null; this.view.focus = null; this.onFocus?.(null); }
      // An open ring is drawn again from the new record, in place.
      else if (this.#ringLayout && this.view.focus) this.#setRing(this.view.focus);
      // A face with no art takes its token's, else its initials are drawn (0.100.0).
      for (const n of this.model.nodes) if (!n.kind && (L.isDefaultArt?.(n.img) || (n.img === L.SILHOUETTE && !n.masked))) n.img = L.faceArt?.(n.key, { isGM: !!game.user?.isGM && !asPlayers, record }) ?? null;
      for (const n of this.model.nodes) if (n.img && !this.images.has(n.img)) { const img = new Image(); img.onload = () => this.#wake(); img.onerror = () => { this.broken.add(n.img); this.rebuild({ keep: true }); }; img.src = n.img; this.images.set(n.img, img); }
      // 1.7.0 (the clean-up): a picture that will not load is no picture, so its face shows its initial, not a blank gold disc.
      for (const n of this.model.nodes) if (n.img && this.broken.has(n.img)) n.img = null;
      // A portrait still loading that another canvas started (the Map tab remounts on every card render) wakes this one.
      for (const img of this.images.values()) if (img && !img.complete) img.onload = () => this.#wake();
      this.settled = false;
      this.#wake();
    }

    /** Arranged in rings round the party, or by faction (0.103.0, 3B as an option): each face where the view puts it, held there. */
    #arrange(width, height) {
      if (!this.#force) return;
      // The GM's every faction by name; a player's those their faces wear (0.104.0), as the model names them.
      const names = game.user?.isGM && !this.asPlayers?.() ? Object.fromEntries((L.getRecord().factions ?? []).map((f) => [f.id, f.name])) : Object.fromEntries(this.model.nodes.filter((n) => n.faction).map((n) => [n.faction, n.factionName]));
      const arranged = L.webArrange(this.model, this.view.look?.arrange ?? "free", { width, height, names, blank: t("LOREKEEPER.Web.Before") });
      this.#force.guide = arranged?.guide ?? null;
      if (arranged) for (const [k, p] of arranged.at) { const n = this.#force.nodes.get(k); if (n) Object.assign(n, { x: p.x, y: p.y, vx: 0, vy: 0, pinned: true }); }
    }

    /** Anything changed: draw again, and keep drawing while the web moves. */
    #wake() {
      this.#quiet = 0;
      if (this.#raf === null && !this.#stopped) this.#loop();
    }

    /** The frame loop. It stops once the web has settled and nothing has changed for a few frames; #wake starts it again. */
    #loop() {
      const tick = () => {
        if (this.#stopped || !this.canvas?.isConnected) { this.#raf = null; return; }
        // The box can take its size after the first paint (a sidebar tab, a docked window), and a resize observer does not always fire: measure while drawing.
        this.fit();
        let moving = false;
        if (!this.held && !this.settled && this.state) {
          // A small web takes several steps a frame (0.63.0): it comes to rest in a second or two, a large one in a few.
          const k = this.state.nodes.size <= 150 ? 3 : this.state.nodes.size <= 400 ? 2 : 1;
          moving = true;
          for (let i = 0; i < k && !this.settled; i += 1) {
            const e = L.webLayout.step(this.state);
            if (L.webLayout.done(this.state, e)) this.settled = true;
          }
          // While it settles, every face stays in view (or the focus in the middle) until someone moves the view.
          if (this.#autoFit) Object.assign(this.view, L.webFitView(this.state, this.state.width, this.state.height, { pad: 40 }));
          else if (this.#follow && this.view.focus) this.#centreOn(this.view.focus);
        }
        if (this.view.reveal != null) {
          const p = (performance.now() - this.#revealAt) / 1100;
          this.view.reveal = p >= 1 ? null : p;
          moving = true;
        }
        if (this.#stepGlance()) moving = true;
        if (this.view.ink?.size) { this.view.inkNow = performance.now(); if (L.webInkLive(this.view.inkNow)) moving = true; }
        // A frame that fails to draw is told once and skipped; the loop lives on, so the next change still draws.
        try { if (this.#ctx && this.state) L.webDraw(this.#ctx, this.state, this.view, this.model, this.images); }
        catch (err) { if (!this.#warned) { this.#warned = true; console.warn(`${L.ID} | the web could not draw`, err); } }
        try { this.onHeardFrame?.(); } catch { /* a rumour's card only */ }
        try { this.onFrame?.(); } catch (err) { if (!this.#warned) { this.#warned = true; console.warn(`${L.ID} | the web's card`, err); } }
        if (moving || this.#drag || this.#pinch || this.#quiet++ < 3) this.#raf = requestAnimationFrame(tick);
        else this.#raf = null;
      };
      this.#raf = requestAnimationFrame(tick);
    }

    /** The threads draw themselves (0.155.0); a screen that asks for calm has them all at once. */
    reveal() {
      if (L.motionCalm?.() || !this.model.threads.length) return;
      this.#revealAt = performance.now(); this.view.reveal = 0; this.#wake();
    }
    /** The glance eases toward the face under the pointer, and back. True while it moves. */
    #stepGlance() {
      const view = this.view, key = !view.focus && view.hover && this.#isFace(view.hover) ? view.hover : null;
      if (key && key !== view.glanceKey) {
        view.glanceKey = key;
        view.glanceSet = new Set([key, ...this.model.threads.flatMap((th) => (th.a === key ? [th.b] : th.b === key ? [th.a] : []))]);
      }
      const goal = key ? 1 : 0, was = view.glance ?? 0, step = L.motionCalm?.() ? 1 : 0.16;
      if (was === goal) return false;
      view.glance = goal > was ? Math.min(goal, was + step) : Math.max(goal, was - step);
      return true;
    }

    /** Slide the view by screen pixels (a tie's card making room beside its pair, 0.62.0); the view no longer follows the focus. */
    panBy(dx, dy = 0) { if (!dx && !dy) return; this.#autoFit = false; this.#follow = false; this.view.px += dx; this.view.py += dy; this.#wake(); }
    /** Draw again (the host changed what is lit). */
    redraw() { this.#wake(); }
    /** A face, not a faction's banner or a question. */
    #isFace(key) { const n = this.model.nodes.find((x) => x.key === key); return !!n && !n.kind; }
    /** The tie being drawn stops. */
    cancelLink() { const was = !!(this.#link || this.#linkPending); this.#link = null; this.#linkPending = null; Object.assign(this.view, { linkFrom: null, linkTo: null }); if (was) this.onLinkPending?.(null); this.#wake(); return was; }
    get linking() { return !!(this.#link || this.#linkPending); }
    /** A tie started from a face without its + (0.63.0: the dossier's + Tie): the next face clicked is its other end, as after a click on the +. */
    startLink(key) {
      if (!this.edit || !this.state?.nodes.has(key) || !this.#isFace(key)) return false;
      this.#link = null; this.#linkPending = key; this.view.handleKey = null;
      Object.assign(this.view, { linkFrom: key, linkTo: null });
      this.onLinkPending?.(key);
      this.#wake();
      return true;
    }
    /** The GM moving the view or a face just now (a tie's card then never slides the view, review: they fought). */
    get dragging() { return !!(this.#drag?.moved || this.#pinch); }

    stop() { this.#stopped = true; if (this.#raf !== null) cancelAnimationFrame(this.#raf); this.#raf = null; this.#observer?.disconnect?.(); this.#observer = null; }

    /** Every face in view; the view then follows the window until someone moves it. */
    fitAll({ keepAuto = false } = {}) {
      if (!this.state) return;
      Object.assign(this.view, L.webFitView(this.state, this.state.width, this.state.height, { pad: 40 }));
      if (!keepAuto) { this.#autoFit = true; this.#follow = false; }
      this.#wake();
    }

    /** Zoom about the middle (the zoom buttons). */
    zoomBy(factor) {
      this.#autoFit = false; this.#follow = false;
      const x = this.width / 2, y = this.height / 2;
      const z = Math.min(3, Math.max(0.4, this.view.z * factor));
      Object.assign(this.view, { px: x - (x - this.view.px) * (z / this.view.z), py: y - (y - this.view.py) * (z / this.view.z), z });
      this.#wake();
    }

    get isEmpty() { return !this.model.nodes.length; }

    #centreOn(key) {
      const p = this.state?.nodes.get(key);
      if (p) { this.view.px = this.width / 2 - p.x * this.view.z; this.view.py = this.height / 2 - p.y * this.view.z; }
    }

    /** One face's ring drawn (0.93.0, look B): its places fixed, the view plain, nothing to settle. */
    #setRing(key, { width = null, height = null } = {}) {
      const w = width ?? this.#force?.width ?? this.state?.width ?? 800, h = height ?? this.#force?.height ?? this.state?.height ?? 600;
      this.#ringLayout = L.webRing(this.model, key, { width: w, height: h });
      this.state = this.#ringLayout;
      this.view.ring = { full: this.#ringLayout.full, faint: this.#ringLayout.faint };
      Object.assign(this.view, { z: 1, px: 0, py: 0 });
      this.#autoFit = false; this.#follow = false; this.settled = true;
    }

    focus(key) {
      // A group of strangers is opened, not focused (0.93.0, look A).
      if (String(key ?? "").startsWith(L.STRANGERS)) { this.onUnfold?.(key); return true; }
      // A face this viewer's web does not hold (lore of someone never met) is never focused: the web would draw nothing.
      if (!this.model.nodes.some((n) => n.key === key)) { ui.notifications?.info?.(t("LOREKEEPER.Web.NotOnWeb")); return false; }
      if (this.ring?.() && !this.model.nodes.find((n) => n.key === key)?.kind) {
        this.view.focus = key;
        this.#setRing(key);
        this.onFocus?.(key);
        this.#wake();
        return true;
      }
      this.#autoFit = false;
      this.#follow = true;
      this.view.focus = key;
      // Its + at once (review: a touch screen has no hover, so a tap that picks a face shows it).
      if (this.edit && this.#isFace(key)) this.view.handleKey = key;
      if (this.state?.nodes.get(key)) { this.view.z = Math.max(this.view.z, 1.3); this.#centreOn(key); }
      this.settled = false;
      this.onFocus?.(key);
      this.#wake();
      return true;
    }
    unfocus() {
      // Back to the whole web from a ring: the force layout again, where it was.
      if (this.#ringLayout) { this.#ringLayout = null; this.view.ring = null; this.state = this.#force ?? this.state; this.settled = false; }
      this.view.focus = null; this.onFocus?.(null); this.#wake();
    }
    hold(on) { this.held = on; if (!on) this.settled = false; this.#wake(); }
    /** A chain of ties lit (1.7.0, 1A): the whole web shown, the chain's faces and threads full, the rest faded. */
    setPath(path) {
      if (!path) { this.clearPath(); return; }
      if (this.view.focus) this.unfocus();
      this.view.path = { keys: new Set(path.keys), ties: new Set(path.threads.map((th) => th.id)) };
      this.#wake();
    }
    clearPath() { if (this.view.path) { this.view.path = null; this.#wake(); } }
    focusName() { return this.model.nodes.find((n) => n.key === this.view.focus)?.name ?? ""; }

    #bindPointer(canvas) {
      if (canvas.__lkBound) return;
      canvas.__lkBound = true;
      // Screen pixels to the canvas's own: a scaled window (an ApplicationV2 position.scale) draws smaller than it is laid out.
      const pos = (ev) => {
        const r = canvas.getBoundingClientRect();
        const sx = r.width ? (canvas.clientWidth || r.width) / r.width : 1, sy = r.height ? (canvas.clientHeight || r.height) / r.height : 1;
        return { x: (ev.clientX - r.left) * sx, y: (ev.clientY - r.top) * sy };
      };
      // A pinch measured from the two fingers down now; begun again whenever a finger joins or leaves, so a third never jumps the view.
      const startPinch = () => { const [a, b] = [...this.#pointers.values()]; this.#pinch = a && b ? { a0: a, b0: b, view0: { ...this.view } } : null; };
      // A finger is wider than a mouse: a bigger target and more give before a tap becomes a drag.
      const touch = (ev) => ev.pointerType === "touch" || ev.pointerType === "pen";
      const unpin = () => { const n = this.#drag?.key ? this.state?.nodes.get(this.#drag.key) : null; if (n) n.pinned = false; };
      canvas.addEventListener("pointerdown", (ev) => {
        const at = pos(ev);
        this.#pointers.set(ev.pointerId, at);
        // A pointer already gone (a lifted pen, a cancelled touch) cannot be captured; the gesture goes on without it.
        try { canvas.setPointerCapture?.(ev.pointerId); } catch { /* not capturable */ }
        if (this.#pointers.size >= 2) {
          // Two fingers: a pinch, never a tap or a drag.
          unpin(); this.#drag = null; this.#autoFit = false; this.#follow = false;
          startPinch();
          this.#wake();
          return;
        }
        // The × on the thread pointed at (0.67.0): pressed, it cuts that thread when let go on it.
        // The left button only, and never on a tie's words, which open the tie (review).
        if (this.onCut && this.view.cutTie && ev.button === 0 && !L.webLabelAt(this.view, at.x, at.y)) {
          const c = L.webCutSpot(this.state, this.view, this.model.threads.find((th) => th.id === this.view.cutTie));
          if (c && Math.hypot(at.x - c.x, at.y - c.y) <= c.r + 3) { this.#cutPress = { id: this.view.cutTie, x0: at.x, y0: at.y }; return; }
        }
        // The + beside a face (0.62.0, the GM's): pressed, it starts a tie.
        if (this.edit && this.view.handleKey) {
          const h = L.webHandleSpot(this.state, this.view, this.model, this.view.handleKey, { touch: touch(ev) });
          if (h && Math.hypot(at.x - h.x, at.y - h.y) <= h.r + 3) {
            this.#link = { from: this.view.handleKey, x0: at.x, y0: at.y, moved: false, slop: touch(ev) ? 10 : 4 };
            Object.assign(this.view, { linkFrom: this.view.handleKey, linkTo: at });
            this.#wake();
            return;
          }
        }
        const key = L.webPick(this.state, this.view, this.model, at.x, at.y, { pad: touch(ev) ? 10 : 2 });
        this.#drag = { key, x0: at.x, y0: at.y, px0: this.view.px, py0: this.view.py, moved: false, slop: touch(ev) ? 10 : 4 };
        if (key && this.state.nodes.get(key)) this.state.nodes.get(key).pinned = true;
        this.#wake();
      });
      canvas.addEventListener("pointermove", (ev) => {
        const at = pos(ev);
        if (this.#pointers.has(ev.pointerId)) this.#pointers.set(ev.pointerId, at);
        if (this.#pinch) {
          const [a, b] = [...this.#pointers.values()];
          if (a && b) { Object.assign(this.view, L.webPinch(this.#pinch.view0, [this.#pinch.a0, this.#pinch.b0], [a, b])); this.#wake(); }
          return;
        }
        // A tie being drawn: its thread follows the pointer.
        if (this.#link) { if (Math.hypot(at.x - this.#link.x0, at.y - this.#link.y0) > this.#link.slop) this.#link.moved = true; this.view.linkTo = at; this.#wake(); return; }
        if (!this.#drag) {
          const hover = L.webPick(this.state, this.view, this.model, at.x, at.y);
          const h = this.edit && this.view.handleKey ? L.webHandleSpot(this.state, this.view, this.model, this.view.handleKey) : null;
          const onHandle = !!h && Math.hypot(at.x - h.x, at.y - h.y) <= h.r + 3;
          // The + beside the face under the pointer, kept while the pointer goes to it; with none there, beside the focus (a touch screen has no hover).
          const handleKey = !this.edit || this.#linkPending ? null : onHandle ? this.view.handleKey : hover && this.#isFace(hover) ? hover : this.view.focus && this.#isFace(this.view.focus) ? this.view.focus : null;
          // A guess's ? under the pointer says its words and whose it is (0.106.0, 16B); it wins over the tie beneath it.
          const hoverGuess = hover || onHandle ? null : ((this.view.guessSpots ?? []).find((g) => Math.hypot(at.x - g.x, at.y - g.y) <= g.r + 3)?.id ?? null);
          // A tie under the pointer says its words for everyone (0.97.0); only the GM's opens on a click.
          const hoverTie = hover || onHandle || hoverGuess ? null : (L.webThreadAt(this.state, this.view, this.model, at.x, at.y)?.id ?? null);
          // The × on the thread pointed at, a tie or a met-together thread (0.67.0); found a little wider, so it stays while the pointer is on it.
          const cutTie = !this.onCut || hover || onHandle || hoverGuess || this.#linkPending ? null : (L.webThreadAt(this.state, this.view, this.model, at.x, at.y, { pad: 12, met: true })?.id ?? null);
          if (this.#linkPending) this.view.linkTo = at;
          if (hover !== this.view.hover || handleKey !== this.view.handleKey || hoverTie !== this.view.hoverTie || cutTie !== this.view.cutTie || hoverGuess !== this.view.hoverGuess || this.#linkPending) { Object.assign(this.view, { hover, handleKey, hoverTie, cutTie, hoverGuess }); this.#wake(); }
          canvas.style.cursor = hover || onHandle || (hoverTie && this.onTie) || cutTie || hoverGuess ? "pointer" : this.#linkPending ? "crosshair" : "grab";
          return;
        }
        const d = this.#drag;
        if (Math.hypot(at.x - d.x0, at.y - d.y0) > d.slop) d.moved = true;
        if (!d.moved) return;
        this.#autoFit = false; this.#follow = false;
        if (d.key) { const n = this.state.nodes.get(d.key); if (n) { const w = toWorld(this.view, at.x, at.y); Object.assign(n, { x: w.x, y: w.y, vx: 0, vy: 0 }); } L.webLayout.reheat(this.state, 0.3); this.settled = false; }
        else { this.view.px = d.px0 + (at.x - d.x0); this.view.py = d.py0 + (at.y - d.y0); }
        this.#wake();
      });
      const up = (ev) => {
        this.#pointers.delete(ev.pointerId);
        if (this.#pinch) { if (this.#pointers.size >= 2) startPinch(); else this.#pinch = null; return; }
        // A tie drawn from the + (0.62.0): let go on a face to tie them; a click on the + waits for a click on the face.
        if (this.#link) {
          const l = this.#link; this.#link = null; this.#drag = null;
          const at = pos(ev);
          const target = L.webPick(this.state, this.view, this.model, at.x, at.y, { pad: touch(ev) ? 10 : 2 });
          if (target && target !== l.from && this.#isFace(target)) { this.cancelLink(); this.onLink?.(l.from, target); return; }
          if (!l.moved) { this.#linkPending = l.from; this.view.handleKey = null; this.onLinkPending?.(l.from); this.#wake(); return; }
          this.cancelLink();
          return;
        }
        // The × let go where it was pressed: that thread cut.
        if (this.#cutPress) {
          const p = this.#cutPress; this.#cutPress = null;
          const at = pos(ev), th = this.model.threads.find((x) => x.id === p.id);
          if (th && Math.hypot(at.x - p.x0, at.y - p.y0) <= 8) { this.view.cutTie = null; this.#wake(); this.onCut?.(th); }
          return;
        }
        const d = this.#drag; this.#drag = null;
        if (!d) return;
        if (d.key && this.state.nodes.get(d.key)) this.state.nodes.get(d.key).pinned = false;
        if (d.moved) return;
        // A tie waiting for its other face: this click names it, or stops it.
        if (this.#linkPending) {
          const from = this.#linkPending;
          this.cancelLink();
          if (d.key && d.key !== from && this.#isFace(d.key)) this.onLink?.(from, d.key);
          return;
        }
        if (d.key) {
          const node = this.model.nodes.find((n) => n.key === d.key);
          const at = pos(ev);
          const hit = L.webHit(this.state, this.view, this.model, at.x, at.y, { pad: touch(ev) ? 10 : 2 });
          // 1.7.0 (1A): Shift on a second face asks how the two are connected.
          if (ev.shiftKey && this.view.focus && d.key !== this.view.focus && this.#isFace(d.key) && this.onPath) this.onPath(this.view.focus, d.key);
          else if (hit?.part === "name" && this.view.focus) this.onOpen?.(node, ev.shiftKey);
          else { this.clearPath?.(); this.focus(d.key); }
        } else {
          // A click on a tie opens it (0.62.0); on nothing, steps back to the whole web.
          const at = pos(ev);
          const th = this.onTie ? L.webThreadAt(this.state, this.view, this.model, at.x, at.y, { pad: touch(ev) ? 12 : 8 }) : null;
          if (th) this.onTie(th.id); else this.unfocus();
        }
      };
      canvas.addEventListener("pointerup", up);
      canvas.addEventListener("pointercancel", (ev) => { this.cancelLink(); this.#cutPress = null; this.#pointers.delete(ev.pointerId); if (this.#pointers.size >= 2) startPinch(); else this.#pinch = null; unpin(); this.#drag = null; });
      canvas.addEventListener("pointerleave", () => { if ((this.view.hover || this.view.hoverTie || this.view.cutTie) && !this.#drag && !this.#link) { Object.assign(this.view, { hover: null, hoverTie: null, cutTie: null }); this.#wake(); } });
      canvas.addEventListener("wheel", (ev) => {
        ev.preventDefault();
        this.#autoFit = false; this.#follow = false;
        const at = pos(ev);
        Object.assign(this.view, L.webWheel(this.view, { deltaX: ev.deltaX, deltaY: ev.deltaY, deltaMode: ev.deltaMode, ctrlKey: ev.ctrlKey, x: at.x, y: at.y }));
        this.#wake();
      }, { passive: false });
    }
  }
  L.WebCanvas = WebCanvas;

  class LorekeeperWeb extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-lorekeeper-web", tag: "div", classes: ["lorekeeper", "lorekeeper-web"],
      window: { title: "LOREKEEPER.Web.Title", icon: "fa-solid fa-circle-nodes", resizable: true },
      position: { width: 900, height: 640 },
      actions: { webView: LorekeeperWeb.#onWebView,
        // The player's row (0.130.0).
        tryRoom: () => L.readTheRoom(), tryResearch: () => L.researchDialog(), tryAsk: () => L.askAroundDialog(), tryHere: () => L.sizeUp({ kind: "place" }), tryItem: () => L.sizeUpItemDialog(), tryBackstory: () => L.backstoryDialog?.(), tryTable: () => L.rollTrackedDialog?.(), openHappened: () => L.openTimeline?.(), partyReady: () => L.openPartyTies?.({ step: 3 }), unfocus: LorekeeperWeb.#onUnfocus, hold: LorekeeperWeb.#onHold, zoomIn: LorekeeperWeb.#onZoomIn, zoomOut: LorekeeperWeb.#onZoomOut,
        fitAll: LorekeeperWeb.#onFitAll, webKey: LorekeeperWeb.#onWebKey, factionStory: LorekeeperWeb.#onFactionStory, openFactionPage: (event, target) => L.openFactionPage?.(target?.dataset?.id || null), guesses: LorekeeperWeb.#onGuesses, viewDrawer: LorekeeperWeb.#onViewDrawer, people: LorekeeperWeb.#onPeople, factions: LorekeeperWeb.#onFactions, whoOpen: LorekeeperWeb.#onWhoOpen, whoFace: LorekeeperWeb.#onWhoFace, replayToggle: LorekeeperWeb.#onReplayToggle, replayAt: LorekeeperWeb.#onReplayAt, pathClear: LorekeeperWeb.#onPathClear, tryToggle: LorekeeperWeb.#onTryToggle, heardConfirm: LorekeeperWeb.#onHeardConfirm, heardDeny: LorekeeperWeb.#onHeardDeny, heardClose: LorekeeperWeb.#onHeardClose, heardOpen: LorekeeperWeb.#onHeardOpen, metTogether: LorekeeperWeb.#onMetTogether, showNew: LorekeeperWeb.#onShowNew, asPlayers: LorekeeperWeb.#onAsPlayers,
        factionKnown: LorekeeperWeb.#onFactionKnown, factionEveryone: LorekeeperWeb.#onFactionEveryone, revealClue: LorekeeperWeb.#onRevealClue, unmaskMember: LorekeeperWeb.#onUnmaskMember,
        setHead: LorekeeperWeb.#onSetHead, editClues: LorekeeperWeb.#onEditClues, openFace: LorekeeperWeb.#onOpenFace, focusFaction: LorekeeperWeb.#onFocusFaction,
        factionWarmer: LorekeeperWeb.#onFactionWarmer, factionColder: LorekeeperWeb.#onFactionColder, addFactionNote: LorekeeperWeb.#onAddFactionNote, removeNote: LorekeeperWeb.#onRemoveNote }
    };
    static PARTS = { body: { template: "modules/the-lorekeeper/templates/web.hbs" } };
    /** A player's window is their home, The Lorekeeper (0.94.0); the GM's stays The Web. */
    get title() { return t(game.user?.isGM ? "LOREKEEPER.Web.Title" : "LOREKEEPER.Hub.Title"); }

    #canvas = null;
    get model() { return this.#canvas?.model ?? { nodes: [], threads: [] }; }
    get view() { return this.#canvas?.view ?? { focus: null }; }
    get held() { return !!this.#canvas?.held; }

    // ---- A player's Web (0.93.0) ----
    /** Met together on this player's web: off unless they turned it on (look A); kept in this browser. */
    showMet = (() => { try { return globalThis.localStorage?.getItem(`${L.ID}.webMet`) === "1"; } catch { return false; } })();
    /** The groups of strangers opened, this window. */
    unfold = new Set();
    /** The faces looked at, oldest first, for the trail back (look B). */
    trail = [];
    #opened = false;
    #revealed = false;
    /** The web this viewer reads, as the list and the canvas draw it: a player's tidied. */
    #viewModel() {
      const isGM = !!game.user?.isGM && !this.asPlayers;
      const model = L.webModel(L.getRecord(), { isGM, viewerId: this.asPlayers ? null : game.user?.id ?? null });
      if (isGM) return model;
      const tidy = L.tidyWeb(model, { met: this.showMet, unfold: this.unfold });
      for (const n of tidy.nodes) if (n.kind === "strangers") n.name = t(n.place ? "LOREKEEPER.Web.Strangers" : "LOREKEEPER.Web.StrangersHere", { count: n.count, place: n.place });
      return tidy;
    }

    async _prepareContext() {
      const model = this.#viewModel();
      // The key names the kinds of bond this viewer's web shows (0.52.0).
      const kinds = L.BOND_KINDS.filter((k) => model.threads.some((th) => th.kind === "bond" && th.bond === k)).map((k) => ({ kind: k, label: t(`LOREKEEPER.Bond.${k}`) }));
      return { keyOpen: !!this.keyOpen, isGM: !!game.user?.isGM, board: this.mode === "board", webView: this.mode === "web", factionsView: this.mode === "factions", empty: !model.nodes.length, held: this.held, focusName: this.#canvas?.focusName?.() ?? "", query: this.query ?? "", results: (this.results ?? []).map((n) => ({ key: n.key, name: n.name })), people: L.webPeople(model, t),
        bondKinds: kinds, factionsOn: !!L.setting("webFactions"), metOn: this.showMet, metShown: !!game.user?.isGM || this.showMet,
        newOn: this.showNew, canNew: !!L.lastSessionSince(), asPlayersOn: this.asPlayers,
        guessesOn: this.showGuesses, guessCount: L.webGuesses?.(L.getRecord(), model)?.length ?? 0,
        // A player's home (0.94.0): People and Our notes beside the Web and Factions; the Web only while it is open to them.
        isPlayer: !game.user?.isGM, tablesOut: !game.user?.isGM && (L.setting("trackedTablesList") ?? []).length > 0, peopleView: this.mode === "people", notesView: this.mode === "notes", webOpen: !!game.user?.isGM || !!L.setting("playersWeb"),
        answersView: this.mode === "answers", caseView: this.mode === "casefile", answersNew: game.user?.isGM ? 0 : this.#answers().filter((r) => r.fresh).length };
    }

    /** The model from the record, positions kept for faces that remain. */
    rebuild({ keep = true } = {}) {
      this.#syncAnswers();
      if (this.mode === "factions") return this.#renderFactions();
      if (this.mode === "people" || this.mode === "notes" || this.mode === "answers" || this.mode === "casefile") return this.#renderHome();
      this.#canvas?.rebuild({ keep }); this.#renderPeople(); this.#renderPanels();
    }

    // ---- A player's home (0.94.0) ----
    homeQuery = "";
    caseRead = false;
    /** The People or Our notes tab drawn into its host, as the record now stands; typing in the search is never wiped. */
    #renderHome() {
      const host = this.element?.querySelector(".lk-home-host");
      if (!host) return;
      const rec = L.getRecord(), viewerId = game.user?.id ?? null, isGM = !!game.user?.isGM;
      if (this.mode === "people") {
        // New since the last session began (0.96.0, C2), as the last saga written says.
        const since = L.lastSessionSince();
        const list = L.homePeopleHtml(L.homePeople(rec, { viewerId, t, query: this.homeQuery, since }), { t, query: this.homeQuery });
        const search = host.querySelector(".lk-home-search");
        if (search && globalThis.document?.activeElement === search) {
          // Only the list is drawn again while the player types.
          // Only the list is drawn again while the player types: the box stays where it is, so it keeps the keys.
          const box = globalThis.document.createElement("div"); box.innerHTML = list;
          const wrap = host.querySelector(".lk-home-people");
          for (const c of [...(wrap?.children ?? [])]) if (c !== search) c.remove();
          wrap?.append(...[...box.firstElementChild.children].filter((c) => !c.matches(".lk-home-search")));
        } else host.innerHTML = (L.nextTimeHtmlNow?.() ?? "") + list; // 1.8.0 (S8): Next time pinned above the people
        L.dressPortraits?.(host);
        return;
      }
      if (this.mode === "answers") { host.innerHTML = L.answersHtml(this.#answers(this.answersSeenAt ?? null), { t }); return; }
      // The case file (0.132.0).
      if (this.mode === "casefile") {
        // People we read (1.2.0, C2): a tab of the case file, the plain people the heroes read, by place.
        const readModel = L.peopleReadModel(rec, { viewerId, isGM, t });
        const tabs = `<div class="lk-case-tabs"><button type="button" class="${this.caseRead ? "" : "active"}" data-lk-case-tab="all"><i class="fa-solid fa-folder-open"></i> ${L.escape(t("LOREKEEPER.PeopleRead.All"))}</button><button type="button" class="${this.caseRead ? "active" : ""}" data-lk-case-tab="read"><i class="fa-solid fa-user-pen"></i> ${L.escape(t("LOREKEEPER.PeopleRead.Tab"))}${readModel.count ? ` <span class="lk-tab-count">${readModel.count}</span>` : ""}</button></div>`;
        host.innerHTML = tabs + (this.caseRead ? L.peopleReadHtml(readModel, { t, bandName: (b) => L.bandName?.(b, { kind: "People", words: L.bandWordsNow?.() ?? null, t }) ?? t(`LOREKEEPER.Tier.${b}`) })
          : L.caseFileHtml(L.caseFileModel(rec, { viewerId, t, userName: (id) => L.authorName?.(id) ?? game.users?.get?.(id)?.name ?? "" }), { t }));
        L.dressPortraits?.(host);
        return;
      }
      const dates = L.dateCtx(rec, { t });
      const userName = (id) => L.authorName?.(id) ?? game.users?.get?.(id)?.name ?? "";
      const notes = L.notesModel?.(rec, { isGM, viewerId, userName, when: (n) => (n?.at || n?.gameDate ? L.dateWords(n, dates) : "") }) ?? [];
      const seen = new Set(L.webModel(rec, { isGM, viewerId }).nodes.map((n) => n.key));
      const theories = (L.theoriesList?.(rec, { isGM, userName, t }) ?? []).filter((x) => isGM || seen.has(x.key));
      host.innerHTML = L.homeNotesHtml(notes, theories, { t });
    }
    /** The Answers tab's count of new answers follows the record (an answer can come while another tab is open). */
    #syncAnswers() {
      const tab = this.element?.querySelector('.lk-map-views [data-view="answers"]');
      if (!tab || game.user?.isGM) return;
      const n = this.mode === "answers" ? 0 : this.#answers().filter((r) => r.fresh).length;
      let badge = tab.querySelector(".lk-badge");
      if (!n) { badge?.remove(); return; }
      if (!badge) { badge = globalThis.document.createElement("span"); badge.className = "lk-badge"; tab.append(" ", badge); }
      badge.textContent = String(n);
    }
    /** This player's asks and the GM's answers (14C); new since `seen` (ms), else since the tab was last opened. */
    #answers(seen = null) {
      const rec = L.getRecord(), viewerId = game.user?.id ?? null;
      const names = new Map(L.webModel(rec, { isGM: false, viewerId }).nodes.map((n) => [n.key, n.name]));
      return L.answersList?.(rec, { viewerId, seen: seen ?? (Number(L.setting("answersSeen")) || 0), names: (k) => names.get(k) ?? t("LOREKEEPER.Hub.AnswerSomeone") }) ?? [];
    }
    /** The home's clicks and typing, bound once a render. */
    #bindHome() {
      const host = this.element?.querySelector(".lk-home-host");
      if (!host) return;
      host.addEventListener("input", (ev) => { if (!ev.target.matches?.(".lk-home-search")) return; this.homeQuery = ev.target.value; this.#renderHome(); });
      host.addEventListener("click", (ev) => {
        // An answer's "See it on the Pinboard" (14C).
        if (ev.target.closest?.("[data-lk-ans-board]")) { this.mode = "board"; this.render(); return; }
        const caseTab = ev.target.closest?.("[data-lk-case-tab]");
        if (caseTab) { this.caseRead = caseTab.dataset.lkCaseTab === "read"; this.#renderHome(); return; }
        const face = ev.target.closest?.(".lk-home-face, .lk-case-name");
        if (!face) return;
        const key = face.dataset.key;
        // A group of strangers opens on the Web, each shown; a face opens its dossier.
        if (face.classList.contains("lk-home-strangers")) { if (!game.user?.isGM && !L.setting("playersWeb")) return; this.unfold.add(key); this.mode = "web"; this.render(); return; }
        if (key) L.openDossier?.({ key });
      });
    }

    // ---- The ledger beside the Web and the card on a tie (0.62.0) ----
    cardTie = null;
    litTie = null;
    #stale = false;
    /** A press inside the ledger or the card (0.63.0): a redraw before its release took the chip from under it, and the click was lost. */
    #pressing = false;
    /** The card's size, read once a redraw rather than every frame it is placed (0.63.0). */
    #cardSize = null;
    #unpress = null;
    /** The press is over: the redraw it held back goes ahead. */
    #letGo() { this.#unpress?.(); }
    /** Typing in the ledger or the card: a redraw now would take the words from under the GM's fingers. */
    #typing() { const a = globalThis.document?.activeElement; return !!a?.matches?.('input[type="text"]') && !!a.closest?.(".lk-web-ledger, .lk-web-card"); }
    /** The picked face's ties beside the Web, and the card on the tie the GM opened, as the record now stands. */
    #renderPanels() {
      const el = this.element;
      if (!el || this.mode !== "web") return;
      if (this.#typing() || this.#pressing) { this.#stale = true; return; }
      this.#stale = false;
      // The Add row's choices kept across a redraw (review: a player's roll redrew the ledger and Add tied the first face).
      const keepAdd = { other: el.querySelector('.lk-web-ledger [data-lkw="addOther"]')?.value ?? null, bond: el.querySelector('.lk-web-ledger [data-lkw="addBond"]')?.value ?? null };
      // Where the keys were, inside the ledger or the card, so a redraw keeps them there (review: Escape then reached Foundry).
      const had = { ledger: !!el.querySelector(".lk-web-ledger")?.contains(globalThis.document?.activeElement), card: !!el.querySelector(".lk-web-card")?.contains(globalThis.document?.activeElement) };
      const isGM = !!game.user?.isGM && !this.asPlayers, record = L.getRecord();
      const focus = this.view?.focus ?? null;
      const ledger = el.querySelector(".lk-web-ledger");
      if (ledger) {
        const face = focus && this.model.nodes.some((n) => n.key === focus && !n.kind) ? focus : null;
        ledger.hidden = !face;
        const prevKey = ledger.dataset.key;
        ledger.innerHTML = face ? L.webLedgerHtml(L.webLedger(record, face, { isGM, viewerId: game.user?.id ?? null, model: this.model }), { isGM, t, lit: this.litTie }) : "";
        ledger.dataset.key = face ?? "";
        if (face && face === prevKey) {
          const o = ledger.querySelector('[data-lkw="addOther"]'), k = ledger.querySelector('[data-lkw="addBond"]');
          if (o && keepAdd.other && [...o.options].some((x) => x.value === keepAdd.other)) o.value = keepAdd.other;
          if (k && keepAdd.bond !== null) k.value = keepAdd.bond;
        }
        if (had.ledger && face) ledger.focus({ preventScroll: true });
        el.querySelector(".lk-web-body")?.classList.toggle("lk-ledger-open", !!face);
      }
      const card = el.querySelector(".lk-web-card");
      if (card) {
        const tie = isGM && this.cardTie ? (record.ties ?? []).find((x) => L.tieKey(x.a, x.b) === this.cardTie) ?? null : null;
        if (this.cardTie && !tie) { this.cardTie = null; if (this.litTie && !(record.ties ?? []).some((x) => L.tieKey(x.a, x.b) === this.litTie)) this.litTie = null; }
        const heard = !tie && this.cardHeard ? this.model.threads.find((th) => th.id === this.cardHeard && th.kind === "heard") ?? null : null;
        if (this.cardHeard && !heard) this.cardHeard = null;
        card.hidden = !tie && !heard;
        if (heard) {
          const nameOf = (k) => this.model.nodes.find((n) => n.key === k)?.name ?? k;
          card.innerHTML = L.heardCardHtml(heard, { aName: nameOf(heard.a), bName: nameOf(heard.b), isGM, t });
          card.dataset.a = heard.a; card.dataset.b = heard.b;
          this.#measureCard(card);
          this.#placeCard();
        } else if (tie) {
          const nameOf = (k) => { const e = record.subjects?.[k]; return e ? (e.mask?.realName || e.name) : k; };
          card.innerHTML = L.webTieCardHtml(tie, { aName: nameOf(tie.a), bName: nameOf(tie.b), t, canReveal: L.canRevealTie(record, tie.a, tie.b) });
          card.dataset.a = tie.a; card.dataset.b = tie.b;
          this.#measureCard(card);
          this.#placeCard();
          if (had.card) card.focus({ preventScroll: true });
        } else { card.innerHTML = ""; if (had.card) el.querySelector("canvas.lk-web")?.focus({ preventScroll: true }); }
      }
      if (this.#canvas) { this.#canvas.view.litTie = this.litTie ?? null; this.#canvas.redraw(); }
    }
    #measureCard(card) { this.#cardSize = { cw: card.offsetWidth || 300, ch: card.offsetHeight || 280 }; return this.#cardSize; }
    /** The card beside its thread, below it or above where there is no room; along the bottom of a narrow window. */
    #placeCard() {
      const card = this.element?.querySelector(".lk-web-card"), stage = this.element?.querySelector(".lk-web-stage"), c = this.#canvas;
      if (!card || card.hidden || !stage || !c?.state) return;
      const a = c.state.nodes.get(card.dataset.a), b = c.state.nodes.get(card.dataset.b);
      if (!a || !b) return;
      const v = c.view, w = stage.clientWidth, h = stage.clientHeight;
      // Docked or not changes its size: read again then.
      if (card.classList.contains("docked") !== (w < 520)) { card.classList.toggle("docked", w < 520); this.#cardSize = null; }
      if (w < 520) { card.style.left = ""; card.style.top = ""; return; }
      const at = (p) => ({ x: p.x * v.z + v.px, y: p.y * v.z + v.py });
      const r = 16 * Math.min(1.5, Math.max(0.7, v.z)) + 6;
      // A face's name reaches further than its disc: half the wider of the two names, as last drawn.
      const half = Math.max(r, ...(v.labels ?? []).filter((l) => l.key === card.dataset.a || l.key === card.dataset.b).map((l) => (l.x1 - l.x0) / 2 + 4));
      const size = { r, rx: half, ...(this.#cardSize ?? this.#measureCard(card)), w, h };
      let spot = L.webCardSpot({ pa: at(a), pb: at(b), ...size });
      // No room on either side: the pair slides over so the card sits beside it, never on it.
      if (!spot.beside) { if (!c.dragging) { const dx = L.webCardRoom({ pa: at(a), pb: at(b), ...size }); if (dx) { c.panBy(dx); spot = L.webCardSpot({ pa: at(a), pb: at(b), ...size }); } } }
      card.style.left = `${spot.left}px`;
      card.style.top = `${spot.top}px`;
    }
    /** A tie drawn from one face to another: made (or the one they have), its card opened, the ledger on the first face. */
    async #linkFaces(a, b) {
      if (!game.user?.isGM) return;
      await L.makeTieNow({ a, b });
      const id = L.tieKey(a, b);
      if (!(L.getRecord().ties ?? []).some((x) => L.tieKey(x.a, x.b) === id)) return;
      this.cardTie = id; this.litTie = id;
      if (this.view?.focus !== a) this.#canvas?.focus(a);
      this.#renderPanels();
      this.element?.querySelector('.lk-web-card [data-lkw="words"]')?.focus();
    }
    /** A click on a tie: its card for the GM, its row lit in the ledger for anyone. */
    #openTie(id) {
      // A rumour (1.7.0, 3B): its card, for anyone; the GM's has Confirm and Deny.
      if (String(id).startsWith("heard-")) {
        const h = this.model.threads.find((th) => th.id === id);
        if (!h) return;
        this.cardHeard = id; this.cardTie = null; this.litTie = null;
        const focus = this.view?.focus;
        if (focus !== h.a && focus !== h.b) this.#canvas?.focus(h.a);
        this.#renderPanels();
        return;
      }
      this.cardHeard = null;
      const [a, b] = String(id).split("|");
      this.litTie = id;
      if (game.user?.isGM && !this.asPlayers) this.cardTie = id;
      const focus = this.view?.focus;
      if (focus !== a && focus !== b) this.#canvas?.focus(a);
      this.#renderPanels();
    }
    /** How two faces are connected (1.7.0, 1A): the chain lit, said in words under the Web; none, a note. */
    #showPath(a, b) {
      const path = L.webPath(this.#canvas?.model ?? this.model, a, b);
      const strip = this.element?.querySelector(".lk-web-path");
      const nameOf = (k) => (this.#canvas?.model ?? this.model).nodes.find((n) => n.key === k)?.name ?? "";
      if (!path) { ui.notifications?.info?.(t("LOREKEEPER.WebPath.None", { a: nameOf(a), b: nameOf(b) })); return; }
      this.#canvas?.setPath(path);
      if (strip) { strip.querySelector("span").textContent = L.webPathWords(this.#canvas.model, path, { t }); strip.hidden = false; }
    }
    /** For the GM's tools and checks: how two faces are connected, as Shift on the second face shows it. */
    showPath(a, b) { this.#showPath(a, b); }
    static #onPathClear() { this.#canvas?.clearPath(); const strip = this.element?.querySelector(".lk-web-path"); if (strip) strip.hidden = true; }
    /** Who do we know who… (1.7.0, 7C): a box beside the Web; the faces that fit, each a click from the Web. */
    static #onWhoOpen() { this.whoOn = !this.whoOn; this.#renderWho(); if (this.whoOn) this.element?.querySelector(".lk-who-input")?.focus(); }
    static #onWhoFace(event, target) { const key = target?.dataset?.key; if (key) this.#canvas?.focus(key); }
    #whoTimer = null;
    #renderWho() {
      const box = this.element?.querySelector(".lk-web-who");
      if (!box) return;
      box.hidden = !this.whoOn;
      if (!this.whoOn) return;
      const isGM = !!game.user?.isGM && !this.asPlayers;
      const rows = L.whoWeKnow(L.getRecord(), this.whoQuery ?? "", { isGM, viewerId: this.asPlayers ? null : game.user?.id ?? null, t,
        extra: isGM ? (key) => { const s = L.pageSections?.(key) ?? {}; return [s.Glance, s.Tells, s.Persona, s.Notes].filter(Boolean); } : null });
      const had = globalThis.document?.activeElement?.classList?.contains("lk-who-input");
      box.innerHTML = L.whoHtml(rows, { query: this.whoQuery ?? "", t });
      const input = box.querySelector(".lk-who-input");
      input?.addEventListener("input", () => { this.whoQuery = input.value; clearTimeout(this.#whoTimer); this.#whoTimer = setTimeout(() => this.#renderWho(), 250); });
      if (had && input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    }
    /** Replay (1.7.0, 5B): a chip a session over the Web; picking one draws the Web as it stood that night. */
    static #onReplayToggle() { this.replayOn = !this.replayOn; if (!this.replayOn && this.replayNight) { this.replayNight = null; this.#canvas?.rebuild({ keep: true }); } this.#renderReplay(); }
    static #onReplayAt(event, target) {
      const n = Number(target?.dataset?.n) || null;
      this.replayNight = n;
      this.#canvas?.clearPath();
      this.#canvas?.rebuild({ keep: true });
      this.#renderReplay();
    }
    #renderReplay() {
      const box = this.element?.querySelector(".lk-web-replay");
      if (!box) return;
      box.hidden = !this.replayOn;
      this.element?.querySelector('[data-action="replayToggle"]')?.classList.toggle("active", !!this.replayOn);
      if (!this.replayOn) return;
      const record = L.getRecord(), clock = L.dateCtx(record, { t }).clock;
      const sessions = L.webSessions(record, { clock });
      let line = "";
      if (this.replayNight && this.#canvas) {
        const full = L.webModel(record, { isGM: !!game.user?.isGM && !this.asPlayers, viewerId: this.asPlayers ? null : game.user?.id ?? null });
        line = L.webNightLine(L.webAsOf(full, record, this.replayNight, { clock }), full, { n: this.replayNight, t });
      }
      box.innerHTML = L.webReplayHtml(sessions, { at: this.replayNight ?? null, line, t });
    }
    /** A player's Try row folds under one button (1.7.0, the clean-up): two bars over the Web, not three. */
    static #onTryToggle() { this.tryOpen = !this.tryOpen; const row = this.element?.querySelector(".lk-home-try"); if (row) row.hidden = !this.tryOpen; this.element?.querySelector('[data-action="tryToggle"]')?.setAttribute("aria-expanded", String(!!this.tryOpen)); }
    static async #onHeardConfirm(event, target) { if (game.user?.isGM && target?.dataset?.id) { await L.confirmHeardNow(target.dataset.id); this.cardHeard = null; this.#renderPanels(); } }
    static async #onHeardDeny(event, target) { if (game.user?.isGM && target?.dataset?.id) { await L.denyHeardNow(target.dataset.id); this.cardHeard = null; this.#renderPanels(); } }
    static #onHeardOpen(event, target) { if (target?.dataset?.id) this.#openTie(target.dataset.id); }
    static #onHeardClose() { this.cardHeard = null; this.#renderPanels(); }
    /**
     * A thread cut (0.67.0): a tie removed at once, no question, or a met-together thread hidden; an Undo
     * strip stays ten seconds. The thread's ×, the ledger's × and the card's Remove all come here: one way to remove a tie.
     */
    async #cut(th) {
      if (this.asPlayers) return;
      if (!game.user?.isGM || !th) return;
      const undo = await (th.kind === "met" ? L.hideMetNow(th.a, th.b) : L.cutTieNow(th.a, th.b)).catch((err) => { console.warn(`${L.ID} | the web`, err); return null; });
      if (!undo) return;
      if (this.cardTie === L.tieKey(th.a, th.b) || this.litTie === L.tieKey(th.a, th.b)) { this.cardTie = null; this.litTie = null; }
      this.#renderPanels();
      this.#showUndo(undo);
      setTimeout(() => this.#keysToWeb(), 0);
    }
    #undo = null;
    #undoTimer = null;
    /** The strip under the Web: what went, whether the players' pages follow, and Undo for ten seconds. */
    #showUndo(undo) {
      const strip = this.element?.querySelector(".lk-web-undo");
      if (!strip) return;
      const nameOf = (k) => { const e = L.getRecord().subjects?.[k]; return e?.mask?.realName || e?.name || k; };
      const [a, b] = undo.kind === "met" ? [undo.a, undo.b] : [undo.tie.a, undo.tie.b];
      strip.querySelector("span").textContent = undo.kind === "met" ? t("LOREKEEPER.Web.CutMet", { a: nameOf(a), b: nameOf(b) })
        : [t("LOREKEEPER.Web.CutDone", { a: nameOf(a), b: nameOf(b) }), undo.tie.revealed ? t("LOREKEEPER.Web.CutKnown") : ""].filter(Boolean).join(" ");
      this.#undo = undo;
      strip.hidden = false;
      clearTimeout(this.#undoTimer);
      this.#undoTimer = setTimeout(() => { strip.hidden = true; this.#undo = null; }, UNDO_MS);
      if (!strip.__lkBound) {
        strip.__lkBound = true;
        strip.querySelector("[data-lk-web-undo]")?.addEventListener("click", () => {
          const u = this.#undo; this.#undo = null; strip.hidden = true; clearTimeout(this.#undoTimer);
          if (u) L.uncutNow(u).catch((err) => console.warn(`${L.ID} | the web`, err)).finally(() => this.#renderPanels());
        });
      }
    }
    /** The keys back to the Web itself (found live: a closed card left them on the page, and the next Escape closed the window). */
    #keysToWeb() { this.element?.querySelector("canvas.lk-web")?.focus({ preventScroll: true }); }
    #escLink = (ev) => { if (ev.key === "Escape" && this.#canvas?.cancelLink()) { ev.preventDefault(); ev.stopPropagation(); } };
    /** The words in the bar while a tie waits for its other face. */
    #linkHint(key) {
      // While a tie waits for its other face, Escape stops it wherever the keys are (0.99.0, found live: with the keys off
      // the Web, Foundry's own Escape closed every window).
      globalThis.document?.removeEventListener?.("keydown", this.#escLink, true);
      if (key) globalThis.document?.addEventListener?.("keydown", this.#escLink, true);
      const hint = this.element?.querySelector(".lk-web-hint");
      if (!hint) return;
      const name = key ? (this.model.nodes.find((n) => n.key === key)?.name ?? "") : "";
      hint.hidden = !key;
      hint.textContent = key ? t("LOREKEEPER.WebEdit.LinkTap", { name }) : "";
    }
    /** The ledger's and the card's controls, each change saved at once (words when the box is left). */
    #bindPanels() {
      const ledger = this.element?.querySelector(".lk-web-ledger"), card = this.element?.querySelector(".lk-web-card");
      const run = (p) => Promise.resolve(p).catch((err) => console.warn(`${L.ID} | the web`, err)).finally(() => this.#renderPanels());
      // A row pointed at in the list lights its thread on the web (0.97.0).
      const pointRow = (ev) => {
        const id = ev.type === "pointerleave" ? null : ev.target.closest?.("[data-tie]")?.dataset.tie ?? null;
        const view = this.#canvas?.view;
        if (!view || view.hoverTie === id) return;
        view.hoverTie = id; this.#canvas.redraw();
      };
      ledger?.addEventListener("pointerover", pointRow);
      ledger?.addEventListener("pointerleave", pointRow);
      ledger?.addEventListener("click", (ev) => {
        const b = ev.target.closest?.("[data-lkw]");
        if (!b) return;
        const act = b.dataset.lkw, key = ledger.dataset.key, other = b.closest("[data-other]")?.dataset.other;
        if (act === "focus") { this.litTie = null; return this.focus(b.dataset.key); }
        if (act === "unfocus") { this.#canvas?.unfocus(); return; }
        if (!game.user?.isGM) return;
        if (act === "remove" && other) return this.#cut({ kind: "bond", a: key, b: other });
        // A tie's one editor, its card (0.99.0).
        if (act === "card") { const id = b.closest("[data-tie]")?.dataset.tie; if (id) this.#openTie(id); return; }
        // A face picked in "Tie to…" (0.99.0): any tie half drawn stops, the tie is made and its card opens.
        // The search box let go first (found live: while it held the keys the list waited, and the card never opened).
        if (act === "pickFace" && b.dataset.key) { const box = ledger.querySelector('[data-lkw="addFind"]'); if (box) { box.value = ""; box.blur(); } this.#canvas?.cancelLink(); return this.#linkFaces(key, b.dataset.key); }
      });
      const findBox = () => ledger?.querySelector('[data-lkw="addFind"]');
      const showFound = () => {
        const box = findBox(), list = ledger?.querySelector(".lk-wl-found");
        if (!box || !list) return;
        const found = L.tieToMatches(L.webLedger(L.getRecord(), ledger.dataset.key, { isGM: true, model: this.model })?.addable ?? [], box.value, { t });
        list.hidden = !String(box.value).trim();
        list.innerHTML = list.hidden ? "" : L.tieToHtml(found, { t });
      };
      ledger?.addEventListener("input", (ev) => { if (ev.target?.matches?.('[data-lkw="addFind"]')) showFound(); });
      ledger?.addEventListener("keydown", (ev) => {
        if (!ev.target?.matches?.('[data-lkw="addFind"]')) return;
        if (ev.key === "Enter") { ev.preventDefault(); ledger.querySelector('.lk-wl-found [data-lkw="pickFace"]')?.click(); }
        if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); ev.target.value = ""; showFound(); ev.target.blur(); }
      });
      ledger?.addEventListener("change", (ev) => {
        const f = ev.target.closest?.("[data-lkw]");
        if (!f || !game.user?.isGM) return;
        const act = f.dataset.lkw, key = ledger.dataset.key, other = f.closest("[data-other]")?.dataset.other;
        if (!other) return;
        if (act === "bond") return run(L.editTieNow(key, other, { bond: f.value }));
        if (act === "words") return run(L.editTieNow(key, other, { label: f.value }));
        if (act === "way") return run(L.editTieNow(key, other, { from: f.value === "out" ? key : f.value === "in" ? other : null }));
        if (act === "known") return run(L.setTieKnownNow(key, other, f.checked));
      });
      card?.addEventListener("click", (ev) => {
        const b = ev.target.closest?.("[data-lkw]");
        if (!b || !game.user?.isGM) return;
        const a = card.dataset.a, c = card.dataset.b, act = b.dataset.lkw;
        if (act === "close") { this.cardTie = null; this.litTie = null; this.#renderPanels(); return this.#keysToWeb(); }
        if (act === "chip") {
          const tie = (L.getRecord().ties ?? []).find((x) => L.tieKey(x.a, x.b) === L.tieKey(a, c));
          return run(L.editTieNow(a, c, { bond: tie?.bond === b.dataset.bond ? "" : b.dataset.bond }));
        }
        if (act === "wayBtn") return run(L.editTieNow(a, c, { from: b.dataset.way === "a" ? a : b.dataset.way === "b" ? c : null }));
        if (act === "remove") return this.#cut({ kind: "bond", a, b: c });
      });
      card?.addEventListener("change", (ev) => {
        const f = ev.target.closest?.("[data-lkw]");
        if (!f || !game.user?.isGM) return;
        const a = card.dataset.a, c = card.dataset.b;
        if (f.dataset.lkw === "words") return run(L.editTieNow(a, c, { label: f.value }));
        if (f.dataset.lkw === "known") return run(L.setTieKnownNow(a, c, f.checked));
      });
      card?.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" && ev.target.matches?.('input[type="text"]')) { ev.preventDefault(); ev.target.blur(); }
        // Escape saves the words being typed (leaving the box saves them) and closes the card (review: it did nothing while typing).
        if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); ev.target.blur?.();
          this.cardTie = null; this.litTie = null; this.#renderPanels(); this.#keysToWeb(); }
      });
      // Typing held the redraw back: it happens once the words are left.
      for (const box of [ledger, card]) box?.addEventListener("focusout", () => setTimeout(() => { if (this.#stale && !this.#typing() && !this.#pressing) this.#renderPanels(); }, 0));
      // So did a press: the redraw waits for the click the press makes (a chip pressed just as the words saved was lost).
      for (const box of [ledger, card]) box?.addEventListener("pointerdown", () => {
        this.#letGo();
        this.#pressing = true;
        // Let go anywhere, or the window left mid-press (no pointerup ever comes; the window's own blur, not a field's).
        const release = () => {
          if (this.#unpress !== release) return;
          this.#unpress = null;
          globalThis.removeEventListener?.("pointerup", release, true); globalThis.removeEventListener?.("pointercancel", release, true); globalThis.removeEventListener?.("blur", release);
          setTimeout(() => { this.#pressing = false; if (this.#stale && !this.#typing()) this.#renderPanels(); }, 0);
        };
        this.#unpress = release;
        globalThis.addEventListener?.("pointerup", release, true); globalThis.addEventListener?.("pointercancel", release, true); globalThis.addEventListener?.("blur", release);
      });
      // A native select's popup can swallow the mouse-up (review): its choice lets the press go too. A select's only: the words a
      // press's own blur saves are a change as well, and must not let it go (found live).
      for (const box of [ledger, card]) box?.addEventListener("change", (ev) => { if (this.#pressing && ev.target?.matches?.("select")) this.#letGo(); });
    }

    /** The faction board (0.56.0): drawn from the record as this viewer may see it, again whenever the record changes. */
    #renderFactions(force = false) {
      const host = this.element?.querySelector(".lk-factions-host");
      if (!host) return;
      // Words being typed in the notebook are never wiped by a redraw (0.68.0): it waits until the box is left.
      const act = globalThis.document?.activeElement;
      if (!force && act && host.contains(act) && act.matches?.("input, select, textarea")) { act.addEventListener("blur", () => setTimeout(() => this.#renderFactions(true), 0), { once: true }); return; }
      const isGM = !!game.user?.isGM;
      const rec = L.getRecord(), viewerId = game.user?.id ?? null;
      // The factions and the party, with the party's notebook (0.68.0), above the faction board.
      const dates = L.dateCtx(rec, { t });
      const notes = L.notesModel?.(rec, { isGM, viewerId, userName: (id) => L.authorName?.(id) ?? game.users?.get?.(id)?.name ?? "", when: (n) => (n?.at || n?.gameDate ? L.dateWords(n, dates) : ""), limit: 12 }) ?? [];
      const top = L.factionRelationsPanelHtml?.(L.factionRelationsModel(rec, { isGM, viewerId, t }), notes, { isGM, t }) ?? "";
      // Each faction's clock beside it (0.132.0): a player's only as L.clockView gives it, read-only.
      const playersSee = !!L.setting("factionClocksShown");
      const clocks = L.factionClockViews?.(rec, { isGM, viewerId, playersSee, t }) ?? null;
      host.innerHTML = top + L.factionBoardHtml(L.factionBoard(rec, { isGM, viewerId }), { isGM, t, focus: this.factionFocus ?? null, lit: this.factionLit ?? null, clocks, playersSee }) + this.#factionStoryHtml(rec);
      L.wireFactionClocks?.(host);
      const slider = host.querySelector("[data-lk-fs-replay]");
      slider?.addEventListener("input", () => {
        this.storyUpTo = Number(slider.value) >= Number(slider.max) ? null : Number(slider.value);
        this.#renderFactions(true);
        this.element?.querySelector("[data-lk-fs-replay]")?.focus();
      });
      host.querySelector(".lk-fr-note")?.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && !ev.isComposing) { ev.preventDefault(); host.querySelector('[data-action="addFactionNote"]')?.click(); } });
      // Brought into view once (review: every refresh jumped back to it).
      const lit = host.querySelector(".lk-fb-card.lit");
      if (lit && !this.litShown) { lit.scrollIntoView?.({ block: "center" }); this.litShown = true; }
      L.landClocks?.(host);
    }
    /** A faction's story over the board (0.106.0, 13C): its card as it stood and what was learned, the sessions to slide through. */
    #factionStoryHtml(rec) {
      if (!this.storyFaction) return "";
      const isGM = !!game.user?.isGM, viewerId = game.user?.id ?? null;
      const model = L.corkModel(rec, { isGM, viewerId, t });
      if (this.storyUpTo !== null && !model.sessions[this.storyUpTo]) this.storyUpTo = null;
      const story = L.factionStory(rec, this.storyFaction, model, { isGM, viewerId, t, upTo: this.storyUpTo, userName: (id) => L.authorName?.(id) ?? game.users?.get?.(id)?.name ?? "" });
      if (!story) { this.storyFaction = null; return ""; }
      return L.factionStoryHtml(story, { t, sessions: model.sessions, upTo: this.storyUpTo });
    }
    storyFaction = null;
    storyUpTo = null;
    static #onFactionStory(event, target) {
      this.storyFaction = target?.dataset?.id || null; this.storyUpTo = null;
      this.#renderFactions(true);
    }
    /** How a faction stands with the party, a step at a time (0.68.0): the GM's hand. */
    static async #onFactionWarmer(event, target) { if (game.user?.isGM) await L.factionStandingNow(target?.dataset?.id, 1); }
    static async #onFactionColder(event, target) { if (game.user?.isGM) await L.factionStandingNow(target?.dataset?.id, -1); }
    /** A note for the whole party on a faction (0.68.0). */
    static async #onAddFactionNote() {
      const host = this.element?.querySelector(".lk-factions-host");
      const id = host?.querySelector(".lk-fr-note-on")?.value, box = host?.querySelector(".lk-fr-note");
      const text = String(box?.value ?? "").trim();
      // No GM to keep it: the note stays in its box (0.127.0, review).
      if (!id || !text || L.noGMHere()) return;
      await L.addPartyNoteNow({ kind: "faction", id }, text);
      if (box) box.value = "";
      if (!game.user?.isGM) this.#renderFactions();
    }
    static async #onRemoveNote(event, target) { const id = target?.dataset?.id; if (id) await L.removePartyNoteNow(id); }
    /** One faction at a time, or All (0.57.0). */
    static #onFocusFaction(event, target) { this.factionFocus = target?.dataset?.id || null; this.factionLit = null; this.#renderFactions(); }
    /** The hood (0.58.0): revealed with every member hooded, or hidden (shown whole too). */
    static async #onFactionKnown(event, target) { if (game.user?.isGM) await L.toggleFactionRevealNow(target?.dataset?.id, "hood"); }
    /** The red eye: everyone the party has met by name, or hooded again with the faction still revealed. */
    static async #onFactionEveryone(event, target) { if (game.user?.isGM) await L.toggleFactionRevealNow(target?.dataset?.id, "everyone"); }
    static async #onRevealClue(event, target) { if (game.user?.isGM) await L.revealClueNow(target?.dataset?.key, target?.dataset?.id); }
    static async #onUnmaskMember(event, target) {
      if (!game.user?.isGM) return;
      const { key, id } = target?.dataset ?? {};
      const e = L.getRecord().subjects?.[key];
      if (e) await L.setMembershipKnownNow(key, id, !(e.factionsKnown ?? []).includes(id));
    }
    static async #onSetHead(event, target) {
      if (!game.user?.isGM) return;
      const { key, id } = target?.dataset ?? {};
      const f = (L.getRecord().factions ?? []).find((x) => x.id === id);
      if (f) await L.setFactionHeadNow(id, f.head === key ? null : key);
    }
    /** A face's clues for a faction in the GM's own words, up to three. */
    static async #onEditClues(event, target) {
      if (!game.user?.isGM) return;
      const { key, id } = target?.dataset ?? {};
      const rec = L.getRecord();
      const e = rec.subjects?.[key];
      if (!e) return;
      const clues = e.factionClues?.[id] ?? [];
      const field = (i) => `<input type="text" name="clue${i}" value="${L.escape(clues[i]?.text ?? "")}" />`;
      const texts = await foundry.applications.api.DialogV2.prompt({
        window: { title: t("LOREKEEPER.Factions.EditCluesTitle", { name: e.mask?.realName || e.name }) },
        content: `<p class="hint">${L.escape(t("LOREKEEPER.Factions.EditCluesHint"))}</p>${field(0)}${field(1)}${field(2)}`,
        ok: { label: t("LOREKEEPER.Review.WordsSave"), callback: (ev, button) => [0, 1, 2].map((i) => button.form.elements[`clue${i}`].value) },
        rejectClose: false
      });
      if (Array.isArray(texts)) await L.setCluesNow(key, id, texts);
    }
    static #onOpenFace(event, target) { const key = target?.dataset?.key; if (key) L.openDossier?.({ key }); }

    /** The side list follows the record without a re-render, which would replace the canvas. */
    #renderPeople() {
      const list = this.element?.querySelector(".lk-web-people");
      if (!list) return;
      const model = this.#viewModel();
      const focus = this.view?.focus ?? null;
      // An empty web says so (the party has met no one yet); the first face takes the words away.
      const empty = this.element?.querySelector(".lk-web-empty");
      if (empty) empty.hidden = model.nodes.length > 0;
      // The list follows the search (0.93.0, look A): only the faces whose names hold what is typed.
      const q = L.normName(this.query ?? "");
      const groups = L.webPeople(model, t).map((g) => ({ ...g, people: q ? g.people.filter((p) => L.normName(p.name).includes(q)) : g.people })).filter((g) => g.people.length);
      // A quiet index (0.183.0): chapters fold, with a count; a face is one line with a diamond a band.
      // Open: the current chapter (else the first), whatever holds the face in view, everything while searching; a fold
      // the reader made by hand is kept for the sitting.
      const rec = L.getRecord(), viewerId = game.user?.isGM ? null : game.user?.id ?? null;
      const folds = (this.webFolds ??= new Map()), cur = String(L.currentChapter?.() ?? "");
      const isCur = (g) => !!cur && (g.label === cur || g.label.startsWith(`${cur}:`) || g.label.startsWith(`${cur} `));
      const anyCur = groups.some(isCur);
      list.innerHTML = L.webIndexHtml(groups.map((g, i) => ({ ...g, open: !!q || g.people.some((p) => p.key === focus) || (folds.has(g.label) ? folds.get(g.label) : anyCur ? isCur(g) : i === 0),
        people: g.people.map((p) => ({ ...p, on: p.key === focus, held: L.heldBands?.(rec, p.key, { viewerId }) ?? [] })) })));
      if (!list.dataset.lkFolds) {
        list.dataset.lkFolds = "1";
        list.addEventListener("click", (ev) => { const sum = ev.target.closest?.("summary"), d = sum?.parentElement; if (d?.classList?.contains("lk-web-chap")) folds.set(d.dataset.chap, !d.open); });
      }
    }

    #cork = null;
    /** The board first (0.47.0); the web a toggle away, and wherever a face is to be focused. */
    // The Web opens on the Web (0.65.0, the audit: "The Web" opened on its corkboard).
    mode = "web";
    static #onWebView(event, target) {
      const v = target?.dataset?.view;
      this.mode = ["web", "factions", "people", "notes", "answers", "casefile"].includes(v) ? v : "board";
      // Answers (14C): those new since the tab was last opened stay marked NEW while it is open; opening it marks them seen.
      if (this.mode === "answers" && !game.user?.isGM) { this.answersSeenAt = Number(L.setting("answersSeen")) || 0; game.settings.set(L.ID, "answersSeen", Date.now()).catch?.((err) => console.warn(`${L.ID} | answers`, err)); }
      this.render();
    }

    _onRender() {
      this.#cork?.stop?.(); this.#cork = null;
      try { L.refreshPartyCount?.(); } catch (err) { console.warn(`${L.ID} | ties ready`, err); }
      // 1.7.0: a player's Try row stays folded under its button until opened.
      { const row = this.element?.querySelector(".lk-home-try"); if (row) row.hidden = !this.tryOpen; }
      // A player's People and Our notes (0.94.0): no canvas, no board.
      if (this.mode === "people" || this.mode === "notes" || this.mode === "answers" || this.mode === "casefile") {
        this.#canvas?.stop?.(); this.#canvas = null;
        this.#renderHome(); this.#bindHome();
        return;
      }
      // The faction board (0.56.0): no canvas, no board; the GM's view writes clues for revealed factions' new members.
      if (this.mode === "factions") {
        this.#canvas?.stop?.(); this.#canvas = null;
        this.#renderFactions();
        if (game.user?.isGM) L.ensureAllCluesNow?.()?.catch?.((err) => console.warn(`${L.ID} | clues`, err));
        return;
      }
      if (this.mode !== "web") {
        this.#canvas?.stop?.(); this.#canvas = null;
        const host = this.element.querySelector(".lk-cork-host");
        if (host) { this.#cork = new L.CorkBoard(host, { onOpen: (key) => L.openDossier?.({ key }) }); this.#cork.mount(); }
        return;
      }
      const canvas = this.element.querySelector("canvas.lk-web");
      this.#canvas?.stop?.();
      // The side list is drawn as the index at once (0.183.0): the page's own list is only what shows before this runs.
      try { this.#renderPeople(); } catch (err) { console.warn(`${L.ID} | web index`, err); }
      const player = !game.user?.isGM;
      this.#canvas = new WebCanvas(canvas, { onFocus: (key) => { this.#followTrail(key); this.#syncBar(); }, onOpen: (node, shift) => this.open(node, shift), factions: () => !!L.setting("webFactions"),
        // A player's web tidied, a face read as its ring, a group of strangers opened when picked (0.93.0, looks A and B).
        tidy: player ? () => ({ met: this.showMet, unfold: this.unfold }) : () => (this.asPlayers ? { met: false, unfold: this.unfold } : null), ring: player ? () => true : null,
        asPlayers: () => this.asPlayers,
        // This person's view (0.103.0, the View drawer); the GM's As players sees the view the players start from.
        look: () => (this.asPlayers ? (L.setting("webPlayersLook")?.look ?? {}) : L.webLookNow()),
        fresh: (model, record) => (this.showNew ? L.webFresh(record, model, { since: L.lastSessionSince(), viewerId: game.user?.id ?? null, isGM: !!game.user?.isGM }) : null),
        guesses: (model, record) => (this.showGuesses ? L.webGuesses(record, model, { userName: (id) => game.users?.get?.(id)?.name ?? "" }) : null),
        onUnfold: (key) => { this.unfold.add(key); this.#canvas?.rebuild({ keep: true }); this.#renderPeople(); },
        // The GM draws and opens ties on the Web (0.62.0); a player's click on a tie lights it in the ledger.
        edit: !!game.user?.isGM && !this.asPlayers, onLink: (a, b) => this.#linkFaces(a, b), onTie: (id) => this.#openTie(id), onLinkPending: (key) => this.#linkHint(key),
        // The × on the thread pointed at (0.67.0), the GM's.
        onCut: game.user?.isGM ? (th) => this.#cut(th) : null,
        // 1.7.0: a session replayed (5B) and a chain between two faces (1A); a rumour's card follows its pair as a tie's does.
        asOf: () => this.replayNight ?? null, onPath: (a, b) => this.#showPath(a, b), onHeardFrame: () => { if (this.cardHeard) this.#placeCard(); },
        onFrame: () => { if (this.cardTie) this.#placeCard(); }, ink: true });
      this.#canvas.mount();
      if (!this.#revealed) { this.#revealed = true; this.#canvas.reveal(); }
      this.#bindPanels();
      this.#renderWho(); this.#renderReplay();
      if (this.pendingFocus) { this.focus(this.pendingFocus); this.pendingFocus = null; }
      // A player's Web opens on one face (0.93.0, look B): the one they last looked at, else the one the party met last.
      else if (player && !this.#opened) { const start = L.webStartFace(this.#canvas.model, { last: L.lastWebFace?.() }); if (start) this.focus(start); }
      this.#opened = true;
      // Asked for from outside before the Web was drawn (0.63.0, the dossier): a tie to open, a face to tie from.
      if (this.pendingTie) { const id = this.pendingTie; this.pendingTie = null; this.showTie(id); }
      if (this.pendingLink) { const k = this.pendingLink; this.pendingLink = null; this.linkFrom(k); }
      const search = this.element.querySelector(".lk-web-search");
      if (search) search.addEventListener("input", () => { this.query = search.value; const q = L.normName(this.query); this.results = q ? this.model.nodes.filter((n) => L.normName(n.name).includes(q)).slice(0, 8) : []; this.#renderResults(); this.#renderPeople(); });
      // A step back along the trail (0.93.0, look B).
      this.element.querySelector(".lk-web-bar")?.addEventListener("click", (ev) => { const key = ev.target.closest("[data-lk-trail]")?.dataset.lkTrail; if (key) this.focus(key); });
      // A face picked from the list; in a narrow window the list was slid over the map, so it slides away again.
      this.element.querySelector(".lk-web-people")?.addEventListener("click", (ev) => { const key = ev.target.closest("[data-key]")?.dataset.key; if (key) { this.focus(key); this.#showPeople(false); } });
      this.element.querySelector(".lk-web-results")?.addEventListener("click", (ev) => { const key = ev.target.closest("[data-key]")?.dataset.key; if (key) { this.focus(key); this.query = ""; search.value = ""; this.results = []; this.#renderResults(); } });
      // Escape stops a tie being drawn, then closes its card, then steps back to the whole web; while it has one of these to do it
      // is the Web's alone (review: Foundry's own Escape closed every window). Bound once for each window's element, as a closed
      // and reopened Web has a new one (review: a flag on the window that outlives it left the new element without).
      if (!this.element.__lkEscape) {
        this.element.__lkEscape = true;
        this.element.addEventListener("keydown", (ev) => {
          if (ev.key !== "Escape") return;
          if (this.#canvas?.cancelLink()) { ev.preventDefault(); ev.stopPropagation(); return; }
          if (this.cardTie) { ev.preventDefault(); ev.stopPropagation(); this.cardTie = null; this.litTie = null; this.#renderPanels(); this.#keysToWeb(); return; }
          if (this.view?.focus) { ev.preventDefault(); ev.stopPropagation(); this.#canvas?.unfocus(); }
        });
      }
      this.#renderPanels();
      this.#renderLook();
    }

    #renderResults() {
      const list = this.element?.querySelector(".lk-web-results");
      if (!list) return;
      list.innerHTML = (this.results ?? []).map((n) => `<li data-key="${L.escape(n.key)}">${L.escape(n.name)}</li>`).join("");
    }

    focus(key) { if (this.mode !== "web") { this.mode = "web"; this.pendingFocus = key; this.render(); return; } this.#canvas?.focus(key); }
    /** A tie opened from outside (0.63.0, a click on it in a dossier): its card for the GM, its row lit for a player. */
    showTie(id) {
      if (this.mode !== "web" || !this.#canvas?.canvas?.isConnected) { this.pendingTie = id; return; }
      this.#openTie(id);
    }
    /** A tie started from a face from outside (0.63.0, the dossier's + Tie): the Web waits for the face to tie it to, the keys on the Web for Escape. */
    linkFrom(key) {
      if (this.mode !== "web" || !this.#canvas?.canvas?.isConnected) { this.pendingLink = key; return; }
      if (this.#canvas.startLink(key)) this.#keysToWeb();
    }

    /** The trail follows the face looked at (0.93.0, look B): back to one already on it cuts it there; the whole web clears it. */
    #followTrail(key) {
      if (!key) { this.trail = []; return; }
      const at = this.trail.indexOf(key);
      this.trail = at >= 0 ? this.trail.slice(0, at + 1) : [...this.trail, key].slice(-5);
      L.rememberWebFace?.(key);
    }
    /**
     * As the players see it (0.99.0, the "an option for what do your players see"): the GM's web drawn from the
     * players' side, masked names, told ties and faces met only, strangers folded; nothing can be changed while it is on.
     */
    asPlayers = false;
    static #onAsPlayers() {
      if (!game.user?.isGM) return;
      this.asPlayers = !this.asPlayers;
      this.cardTie = null; this.litTie = null;
      this.#canvas?.cancelLink();
      if (this.#canvas) this.#canvas.edit = !this.asPlayers;
      this.element?.querySelector('[data-action="asPlayers"]')?.classList.toggle("active", this.asPlayers);
      this.element?.classList.toggle("lk-as-players", this.asPlayers);
      this.#canvas?.unfocus();
      this.rebuild({ keep: false });
    }
    /** Our guesses (0.106.0): the party's open strings on the Web as red dashes, this window's switch. */
    showGuesses = true;
    static #onGuesses() {
      this.showGuesses = !this.showGuesses;
      this.element?.querySelector('[data-action="guesses"]')?.classList.toggle("active", this.showGuesses);
      this.#canvas?.rebuild({ keep: true });
    }
    /** New since the last session (0.97.0): this window's toggle; on, the whole web with what is new glowing. */
    showNew = false;
    static #onShowNew() {
      this.showNew = !this.showNew;
      this.element?.querySelector('[data-action="showNew"]')?.classList.toggle("active", this.showNew);
      if (this.showNew) this.#canvas?.unfocus();
      this.#canvas?.rebuild({ keep: true });
      const fresh = this.#canvas?.view?.fresh;
      if (this.showNew && fresh && !fresh.faces.size) ui.notifications?.info?.(t("LOREKEEPER.Web.NothingNew"));
    }
    /** Met together on or off on this player's web (0.93.0, look A). */
    static #onMetTogether() {
      this.showMet = !this.showMet;
      try { globalThis.localStorage?.setItem(`${L.ID}.webMet`, this.showMet ? "1" : "0"); } catch { /* a private window keeps nothing */ }
      this.element?.querySelector('[data-action="metTogether"]')?.classList.toggle("active", this.showMet);
      this.element?.querySelector(".lk-key-met")?.toggleAttribute("hidden", !this.showMet);
      this.#canvas?.rebuild({ keep: true });
    }

    /** The bar follows the view without a re-render, which would replace the canvas under the pointer. */
    #syncBar() {
      const el = this.element; if (!el) return;
      const name = this.#canvas?.focusName?.() ?? "";
      let label = el.querySelector(".lk-web-focus");
      if (name && !label) { label = globalThis.document.createElement("span"); label.className = "lk-web-focus"; el.querySelector(".lk-web-results")?.after(label); }
      if (label) {
        // A player's trail back (0.93.0, look B): each face looked at before, a click away; the GM's bar names the focus.
        const back = game.user?.isGM ? [] : this.trail.slice(0, -1).map((k) => this.model.nodes.find((n) => n.key === k)).filter(Boolean);
        if (!name) label.remove();
        else if (back.length) label.innerHTML = `${back.map((n) => `<button type="button" class="lk-web-trail" data-lk-trail="${L.escape(n.key)}">${L.escape(n.name)}</button>`).join('<span class="lk-web-trail-sep" aria-hidden="true">›</span>')}<span class="lk-web-trail-sep" aria-hidden="true">›</span><b>${L.escape(name)}</b>`;
        else label.textContent = name;
      }
      const focus = this.view?.focus ?? null;
      for (const li of el.querySelectorAll(".lk-web-people li[data-key]")) { const on = li.dataset.key === focus; li.classList.toggle("on", on); if (on) li.closest("details")?.setAttribute("open", ""); }
      // The ledger follows the face picked (0.62.0); stepping back to the whole web closes a tie's card too.
      if (!focus) { this.cardTie = null; this.litTie = null; }
      this.#renderPanels();
      const hold = el.querySelector('button[data-action="hold"]');
      if (hold) hold.innerHTML = `<i class="fa-solid ${this.held ? "fa-play" : "fa-pause"}"></i> <span class="lk-web-lab">${L.escape(t(this.held ? "LOREKEEPER.Web.Release" : "LOREKEEPER.Web.Hold"))}</span>`;
    }

    /** Open the face's page: the players' page in The Lore, or with Shift the GM's Dramatis page. */
    open(node, dramatis = false) {
      // A faction's banner has no page; tapping it shows its members.
      if (!node || node.kind === "faction") return;
      const page = dramatis && game.user?.isGM ? L.dramatisPage(node.key) : L.subjectPage(L.loreJournal(), node.key);
      if (page) L.openPage(page); else ui.notifications?.info?.(t("LOREKEEPER.Web.NoPage"));
    }

    /** Factions on or off on this person's web (0.52.0); the canvas keeps its places. */
    static async #onFactions() {
      const on = !L.setting("webFactions");
      await game.settings.set(L.ID, "webFactions", on);
      this.element?.querySelector('[data-action="factions"]')?.classList.toggle("active", on);
      this.element?.querySelector(".lk-key-faction")?.toggleAttribute("hidden", !on);
      this.#canvas?.rebuild({ keep: true });
    }

    static #onUnfocus() { this.#canvas?.unfocus(); this.#canvas?.fitAll(); }
    static #onZoomIn() { this.#canvas?.zoomBy(1.25); }
    static #onZoomOut() { this.#canvas?.zoomBy(1 / 1.25); }
    static #onFitAll() { this.#canvas?.fitAll(); }
    static #onPeople() { this.#showPeople(!this.element?.querySelector(".lk-web-wrap")?.classList.contains("lk-people-open")); }
    /** The people list over the map, in a window too narrow to keep it beside (the CSS decides when). */
    #showPeople(open) {
      const wrap = this.element?.querySelector(".lk-web-wrap");
      if (!wrap) return;
      wrap.classList.toggle("lk-people-open", !!open);
      wrap.querySelector(".lk-web-people-toggle")?.setAttribute("aria-expanded", open ? "true" : "false");
    }
    static #onHold() { this.#canvas?.hold(!this.held); this.#syncBar(); }
    /** The key and how-to lines, over the corner of the map (0.155.0). */
    static #onWebKey(event, target) {
      this.keyOpen = !this.keyOpen;
      target?.setAttribute?.("aria-expanded", String(this.keyOpen));
      const key = this.element?.querySelector?.(".lk-web-key");
      if (key) key.hidden = !this.keyOpen;
    }
    /** The View drawer opened or closed (0.103.0). */
    static #onViewDrawer() { this.lookOpen = !this.lookOpen; this.#renderLook(); }
    lookOpen = false;
    /** The View drawer drawn into its host: this person's view, the GM's saved ones. */
    #renderLook() {
      const host = this.element?.querySelector(".lk-web-look");
      if (!host) return;
      host.hidden = !this.lookOpen;
      this.element.querySelector('[data-action="viewDrawer"]')?.classList.toggle("active", !!this.lookOpen);
      if (!this.lookOpen) return;
      const isGM = !!game.user?.isGM, own = L.setting("webLook") ?? {};
      host.innerHTML = L.webLookHtml(L.webLookNow(), { isGM, saved: L.setting("webLooks") ?? [], own: !isGM && Object.keys(own).length > 0, players: L.setting("webPlayersLook")?.id ?? null, t });
      if (host.__lkBound) return;
      host.__lkBound = true;
      const saveMine = (look) => game.settings.set(L.ID, "webLook", look);
      host.addEventListener("click", (ev) => {
        const el = ev.target.closest("button"); if (!el) return;
        const run = async () => {
          if (el.dataset.lkWl) await saveMine(L.webLookEdit(L.webLookNow(), el.dataset.lkWl, el.dataset.value));
          else if (el.dataset.lkWlUse) { const v = (L.setting("webLooks") ?? []).find((x) => x.id === el.dataset.lkWlUse); if (v) await saveMine(L.webLookOf(v.look)); }
          else if (el.dataset.lkWlDrop && game.user?.isGM) await game.settings.set(L.ID, "webLooks", (L.setting("webLooks") ?? []).filter((x) => x.id !== el.dataset.lkWlDrop));
          else if (el.hasAttribute("data-lk-wl-save") && game.user?.isGM) {
            const name = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.WebLook.Save") }, rejectClose: false,
              content: `<p>${L.escape(t("LOREKEEPER.WebLook.SaveAsk"))}</p><input type="text" name="lkView" maxlength="40" autofocus />`, ok: { label: t("LOREKEEPER.WebLook.Save"), callback: (e, b) => b.form.elements.lkView?.value ?? "" } });
            const clean = String(name ?? "").trim().slice(0, 40);
            if (!clean) return;
            const list = L.setting("webLooks") ?? [];
            await game.settings.set(L.ID, "webLooks", [...list, { id: L.webLookId(clean, list.map((x) => x.id)), name: clean, look: L.webLookOf(L.webLookNow()) }]);
          } else if (el.hasAttribute("data-lk-wl-players") && game.user?.isGM) {
            const look = L.webLookOf(L.webLookNow());
            const match = (L.setting("webLooks") ?? []).find((x) => JSON.stringify(L.webLookOf(x.look)) === JSON.stringify(look));
            await game.settings.set(L.ID, "webPlayersLook", { id: match?.id ?? null, look });
            ui.notifications?.info?.(t("LOREKEEPER.WebLook.PlayersSet"));
          } else if (el.hasAttribute("data-lk-wl-table")) await saveMine({});
          else return;
          this.#renderLook();
        };
        run().catch((err) => console.warn(`${L.ID} | web view`, err));
      });
      host.addEventListener("change", (ev) => {
        const box = ev.target.closest("[data-lk-wl-show]"); if (!box) return;
        saveMine(L.webLookEdit(L.webLookNow(), box.dataset.lkWlShow, !!box.checked)).then(() => this.#renderLook()).catch((err) => console.warn(`${L.ID} | web view`, err));
      });
    }

    async close(options) { this.#canvas?.stop?.(); this.#cork?.stop?.(); this.#revealed = false; return super.close(options); }
  }
  L.Web = LorekeeperWeb;

  let instance = null;
  /**
   * Open The Web, on a face if one is given. An open web is brought to the
   * front and focused where it is, never drawn again (which would throw its
   * layout away); one still opening focuses the face once its canvas is up.
   */
  // ---- The faction's page (1.28.0): one window, one faction at a time, every part edited in place; the GM's ----
  let factionWin = null;
  const factionClass = () => class LorekeeperFaction extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-faction", tag: "div", classes: ["lorekeeper", "lorekeeper-faction", "lk-book"],
      window: { title: "LOREKEEPER.FactionHome.Title", icon: "fa-solid fa-flag", resizable: true }, position: { width: 880, height: 640 } };
    factionId = null;
    get title() { const f = (L.getRecord().factions ?? []).find((x) => x.id === (this.shownId ?? this.factionId)); return f ? f.name : t("LOREKEEPER.FactionHome.Title"); }
    async _renderHTML() {
      const rec = L.getRecord();
      // The faction asked for, else the first; the one asked for is kept, so a faction still being saved shows once it lands.
      this.shownId = (rec.factions ?? []).some((f) => f.id === this.factionId) ? this.factionId : (rec.factions ?? []).find((f) => !f.rehearsal)?.id ?? null;
      const isGM = !!game.user?.isGM, viewerId = game.user?.id ?? null;
      this.readOnly = !isGM;
      // 1.30.0: a player reads the page cut to what they know; a faction they do not know of is never shown, not even its name.
      if (!isGM) this.shownId = (rec.factions ?? []).some((f) => f.id === this.factionId && L.factionKnown(rec, f, viewerId)) ? this.factionId : (rec.factions ?? []).find((f) => !f.rehearsal && L.factionKnown(rec, f, viewerId))?.id ?? null;
      // 1.30.0: the chart of every faction, when asked for (All factions) or when there is no faction page to show.
      if (this.view === "chart") {
        const strip = isGM ? L.factionPageHtml(L.factionPageModel(rec, this.shownId), { t }).match(/<nav class="lk-fp-roll"[\s\S]*?<\/nav>/)?.[0] ?? "" : L.factionPlayerHtml(L.factionPlayerModel(rec, this.shownId, viewerId), { t }).match(/<nav class="lk-fp-roll"[\s\S]*?<\/nav>/)?.[0] ?? "";
        return `<div class="lk-fp lk-fp-charting">${strip.replace('data-lk-fp="chart"', 'data-lk-fp="chart" aria-pressed="true"')}${L.factionChartHtml(L.factionChartModel(rec, { isGM, viewerId }), { t })}</div>`;
      }
      // 2026-11-27 (while you were away): the clocks (a player's only as shown) and the lines heard while the party was away.
      if (!isGM) return L.factionPlayerHtml(L.factionPlayerModel(rec, this.shownId, viewerId, { playersSee: !!L.setting("factionClocksShown"), t }), { t });
      const faces = [...new Set(Object.values(rec.subjects ?? {}).filter((e) => !e?.extra).map((e) => e.mask?.realName || e.name).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      return L.factionPageHtml(L.factionPageModel(rec, this.shownId, { t }), { t, faces });
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      const id = this.shownId;
      const act = (el, fn) => Promise.resolve(fn()).catch((err) => console.warn(`${L.ID} | the faction's page`, err)).finally(() => { if (el?.isConnected) this.render(); });
      for (const g of content.querySelectorAll(".lk-fc-node")) g.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); g.dispatchEvent(new MouseEvent("click", { bubbles: true })); } });
      // 1.52.0 (the owner's pick 2A): pointing at a banner (or tabbing to it) lights its ties and the factions at their ends, fades the
      // rest, and the side says its ties in words. The last one pointed at stays lit, so the eye can move to the side to read it.
      const chart = content.querySelector(".lk-fc");
      const lightUp = (id) => {
        if (!chart) return;
        const near = new Set([id]);
        for (const line of chart.querySelectorAll(".lk-fc-line")) {
          const on = line.dataset.a === id || line.dataset.b === id;
          line.classList.toggle("on", on);
          if (on) { near.add(line.dataset.a); near.add(line.dataset.b); }
        }
        for (const g of chart.querySelectorAll(".lk-fc-node")) { g.classList.toggle("near", near.has(g.dataset.id)); g.classList.toggle("on", g.dataset.id === id); }
        for (const a of chart.querySelectorAll(".lk-fc-about")) a.hidden = a.dataset.for !== id;
        const lead = chart.querySelector("[data-lk-fc-lead]"); if (lead) lead.hidden = true;
        chart.classList.add("lk-fc-lit");
      };
      for (const g of chart?.querySelectorAll(".lk-fc-node") ?? []) { g.addEventListener("pointerenter", () => lightUp(g.dataset.id)); g.addEventListener("focus", () => lightUp(g.dataset.id)); }
      // 1.31.1: a caption is one line of words; Enter keeps it (its change event saves it) instead of starting a new line.
      for (const el of content.querySelectorAll('textarea[data-lk-fp="picCaption"]')) el.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); el.blur(); } });
      for (const el of content.querySelectorAll("[data-lk-fp]")) {
        const what = el.dataset.lkFp;
        const ev = ["name", "colour", "about", "head", "feudBond", "picCaption"].includes(what) ? "change" : "click";
        el.addEventListener(ev, (event) => {
          event.preventDefault?.();
          if (what === "go") { this.factionId = el.dataset.id; this.view = "page"; L.sound?.("page"); return this.render(); }
          if (what === "chart") { this.view = this.view === "chart" ? "page" : "chart"; return this.render(); }
          if (what === "dossier") return L.openDossier?.({ key: el.dataset.key });
          if (what === "board") return L.openFactions?.(id);
          if (what === "new") return act(el, async () => {
            const name = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.FactionsEd.Add") }, rejectClose: false,
              content: `<p>${L.escape(t("LOREKEEPER.FactionsEd.AddAsk"))}</p><input type="text" name="facName" autofocus />`, ok: { label: t("LOREKEEPER.FactionsEd.Add"), callback: (e2, b) => b.form.elements.facName?.value ?? "" } });
            const n = String(name ?? "").trim();
            if (!n) return;
            if ((L.getRecord().factions ?? []).some((f) => L.normName(f.name) === L.normName(n))) return ui.notifications?.warn?.(t("LOREKEEPER.FactionsEd.Taken", { name: n }));
            const made = await L.addFactionNow({ name: n, colour: "#d4b25f" });
            if (made) this.factionId = made;
          });
          if (!id) return null;
          if (what === "name") return act(el, async () => { const n = el.value.trim(); if (n && (L.getRecord().factions ?? []).some((f) => f.id !== id && L.normName(f.name) === L.normName(n))) return ui.notifications?.warn?.(t("LOREKEEPER.FactionsEd.Taken", { name: n })); if (n) await L.setFactionLookNow(id, { name: n }); });
          if (what === "colour") return act(el, () => L.setFactionLookNow(id, { colour: el.value }));
          if (what === "about") return act(el, () => L.setFactionAboutNow(id, el.value));
          if (what === "picCaption") return act(el, () => L.setFactionPictureNow(id, Number(el.dataset.index), { caption: el.value }));
          if (what === "head") return act(el, () => L.setFactionHeadNow(id, el.value || null));
          if (what === "standing") return act(el, () => L.factionStandingNow(id, Number(el.dataset.delta) || 0));
          if (what === "level") return act(el, async () => {
            const f = (L.getRecord().factions ?? []).find((x) => x.id === id);
            for (const step of L.factionLevelSteps(L.factionRevealLevel(f), el.dataset.level)) await L.toggleFactionRevealNow(id, step);
          });
          if (what === "memberAdd") return act(el, async () => {
            const name = content.querySelector("[data-lk-fp-member]")?.value ?? "";
            const keys = L.subjectKeysByName(L.getRecord(), name);
            if (keys.length !== 1) return ui.notifications?.warn?.(t(keys.length ? "LOREKEEPER.FactionsEd.TwoFaces" : "LOREKEEPER.FactionsEd.NoFace", { name }));
            const now = L.getRecord().subjects[keys[0]]?.factions ?? [];
            if (!now.includes(id)) await L.setFactionsNow(keys[0], [...now, id]);
          });
          if (what === "memberRemove") return act(el, async () => { const k = el.dataset.key; if (await L.factionLeaveOk(k, id)) await L.setFactionsNow(k, (L.getRecord().subjects[k]?.factions ?? []).filter((x) => x !== id)); });
          if (what === "memberKnown") return act(el, () => L.setMembershipKnownNow(el.dataset.key, id, el.getAttribute("aria-pressed") !== "true"));
          if (what === "feudAdd") return act(el, async () => {
            const other = content.querySelector("[data-lk-fp-feud-other]")?.value, bond = content.querySelector("[data-lk-fp-feud-kind]")?.value ?? "enemy";
            if (other && !(await L.addFeudNow({ a: id, b: other, bond }))) ui.notifications?.warn?.(t("LOREKEEPER.Review.FeudRefused"));
          });
          // 1.30.0: the crest and pictures.
          if (what === "crestUpload") { this.fileFor = "crest"; const f = content.querySelector("[data-lk-fp-file]"); if (f) { f.multiple = false; f.click(); } return null; }
          if (what === "picUpload") { this.fileFor = "pictures"; const f = content.querySelector("[data-lk-fp-file]"); if (f) { f.multiple = true; f.click(); } return null; }
          if (what === "crestPick" || what === "picPick") return new foundry.applications.apps.FilePicker.implementation({ type: "image", current: L.factionPictureDir?.() ?? "",
            callback: (path) => act(el, () => (what === "crestPick" ? L.setFactionCrestNow(id, path) : L.addFactionPictureNow(id, { path }))) }).browse();
          if (what === "crestClear") return act(el, () => L.setFactionCrestNow(id, ""));
          if (what === "picShown") return act(el, () => L.setFactionPictureNow(id, Number(el.dataset.index), { shown: el.getAttribute("aria-pressed") !== "true" }));
          if (what === "picRemove") return act(el, () => L.removeFactionPictureNow(id, Number(el.dataset.index)));
          if (what === "feudBond") return act(el, () => L.setFeudNow(el.dataset.feud, { bond: el.value }));
          if (what === "feudShown") return act(el, () => L.setFeudNow(el.dataset.feud, { shown: el.getAttribute("aria-pressed") !== "true" }));
          if (what === "feudRemove") return act(el, async () => {
            if (L.feudLoss(L.getRecord(), el.dataset.feud) && !(await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.FactionsEd.RemoveFeud") }, rejectClose: false, content: `<p>${L.escape(t("LOREKEEPER.FactionsEd.RemoveFeudAsk"))}</p>` }))) return;
            await L.removeFeudNow(el.dataset.feud);
          });
          if (what === "remove") return act(el, async () => {
            const f = (L.getRecord().factions ?? []).find((x) => x.id === id);
            const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: f?.name ?? "" }, rejectClose: false, content: `<p>${L.escape(t("LOREKEEPER.FactionsEd.RemoveAsk", { name: f?.name ?? "" }))}</p>` });
            if (yes) { await L.backupRecord?.("removeFaction"); await L.removeFactionNow(id); this.factionId = null; this.shownId = null; }
          });
          return null;
        });
      }
    }
    _onRender(...args) {
      super._onRender?.(...args);
      try { this.window.title.textContent = this.title; } catch { /* the frame's own title */ }
      // 1.30.0: pictures from the file box or dropped anywhere on the page go to the world's folder, then onto the faction.
      const id = this.shownId, content = this.element?.querySelector?.(".window-content");
      if (!id || !content || !game.user?.isGM || this.readOnly) return;
      const take = async (files, as) => {
        const list = [...(files ?? [])].filter((f) => /^image\//.test(f.type ?? ""));
        if (!list.length) return;
        let n = 0;
        for (const f of as === "crest" ? list.slice(0, 1) : list) {
          try { const fid = this.shownId, path = await L.uploadFactionPicture(f); if (as === "crest") await L.setFactionCrestNow(fid, path); else await L.addFactionPictureNow(fid, { path, caption: f.name.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ") }); n += 1; }
          catch (err) { ui.notifications?.warn?.(t("LOREKEEPER.FactionHome.UploadFailed", { why: String(err?.message ?? err) })); }
        }
        if (n) ui.notifications?.info?.(t("LOREKEEPER.FactionHome.Uploaded", { n }));
        this.render();
      };
      content.querySelector("[data-lk-fp-file]")?.addEventListener("change", (ev) => { take(ev.target.files, this.fileFor ?? "pictures"); ev.target.value = ""; });
      if (content.dataset.lkDrop) return;
      content.dataset.lkDrop = "1";
      content.addEventListener("dragover", (ev) => { if ([...(ev.dataTransfer?.items ?? [])].some((i) => i.kind === "file")) { ev.preventDefault(); content.classList.add("lk-fp-dropping"); } });
      content.addEventListener("dragleave", () => content.classList.remove("lk-fp-dropping"));
      content.addEventListener("drop", (ev) => { if (!ev.dataTransfer?.files?.length || !this.shownId) return; ev.preventDefault(); content.classList.remove("lk-fp-dropping"); take(ev.dataTransfer.files, ev.target?.closest?.(".lk-fp-head") ? "crest" : "pictures"); });
    }
  };
  /** The faction's page (1.28.0): the one place a faction is defined and read; the first faction when none is named. GM only. */
  L.openFactionPage = (id = null, { chart = false } = {}) => {
    // 1.30.0: players read it too, cut to what they know.
    factionWin ??= new (factionClass())();
    factionWin.view = chart || (!id && !factionWin.factionId) ? "chart" : "page";
    if (id || !factionWin.factionId) factionWin.factionId = id;
    if (factionWin.minimized) factionWin.maximize?.();
    factionWin.render({ force: true });
    return factionWin;
  };
  /** The page drawn again when the record changes elsewhere, unless the GM is typing in it. */
  L.refreshFactionPage = () => { if (factionWin?.rendered && !factionWin.element?.contains(globalThis.document?.activeElement)) factionWin.render(); };
  for (const hook of ["updateSetting", "createSetting"]) Hooks.on(hook, (setting) => { if (setting?.key === `${L.ID}.record`) L.refreshFactionPage(); });
  /** The Factions view on one faction, a member's card lit (0.57.0: from a token's hover card). */
  L.openFactions = (id, key = null, { page = false } = {}) => {
    // 1.28.0: a GM's hover card opens the faction's own page, where it is defined.
    if (page && game.user?.isGM && L.openFactionPage) return L.openFactionPage(id);
    if (!game.user?.isGM && !L.setting("playersWeb")) return ui.notifications?.info?.(t("LOREKEEPER.Web.Closed"));
    instance ??= new LorekeeperWeb();
    Object.assign(instance, { mode: "factions", factionFocus: id ?? null, factionLit: key ?? null, litShown: false });
    if (instance.minimized) instance.maximize?.();
    // render({ force: true }) raises it once drawn; raising it before that threw on a closed Web (review, 0.58.0).
    instance.render({ force: true });
    return instance;
  };

  // ---- A token's faction on hover (0.57.0): a small card near the token, a moment after the
  // pointer rests on it; it stays while the pointer is over it, so its link can be pressed. ----
  let hoverTimer = null, hideTimer = null, hoverCard = null, overCard = false;
  const dropCard = () => { hoverCard?.remove(); hoverCard = null; overCard = false; };
  // Kept while its picker is open (0.58.0): the pointer leaves the card for the list a native picker draws.
  const hideSoon = () => { clearTimeout(hideTimer); hideTimer = setTimeout(() => { if (!overCard && !hoverCard?.contains(globalThis.document.activeElement)) dropCard(); }, 250); };
  const dropNow = () => { clearTimeout(hoverTimer); clearTimeout(hideTimer); dropCard(); };
  // A click anywhere else takes the card away, a picker left open on it too (review, 0.58.0).
  globalThis.document?.addEventListener?.("pointerdown", (ev) => { if (hoverCard && !hoverCard?.contains(ev.target)) dropCard(); }, true);
  // Measured once drawn and kept inside the window (review, 0.58.0: the GM's card grew with its count and picker).
  const keepIn = (el) => {
    const H = globalThis.innerHeight ?? 800;
    const box = el?.getBoundingClientRect?.();
    if (box && box.bottom > H - 4) el.style.top = `${Math.round(Math.max(4, H - box.height - 4))}px`;
  };
  // A token gone, released or the canvas torn down sends no hover-out (review): the card goes with them.
  for (const hook of ["canvasTearDown", "deleteToken", "controlToken"]) Hooks.on(hook, () => dropNow());
  L.onHoverToken = (token, hovered) => {
    clearTimeout(hoverTimer);
    if (!hovered) return hideSoon();
    // Back on the token from its card: keep the card (review: it flickered).
    clearTimeout(hideTimer);
    const doc = token?.document;
    if (!doc || !L.isNpcActor?.(doc.actor)) return;
    hoverTimer = setTimeout(() => {
      if (!token?.hover || token.destroyed) return;
      try {
        const persona = L.personaOf?.(doc);
        if (persona && !persona.face) return;
        const key = persona?.face ?? L.subjectFromToken(doc)?.key;
        const isGM = !!game.user?.isGM;
        const modelOf = () => L.tokenFactionCard(L.getRecord(), key, { isGM, viewerId: game.user?.id ?? null, texts: isGM ? L.tieReviewTexts?.(key) ?? null : null });
        const model = modelOf();
        dropCard();
        if (!model) return;
        hoverCard = globalThis.document.createElement("div");
        hoverCard.className = "lk-token-fac-card";
        const card = hoverCard;
        // Drawn, and drawn again once the GM puts them in a faction from the card's picker (0.58.0).
        const fill = (m) => {
          card.innerHTML = L.tokenFactionCardHtml(m, { t, isGM, canOpen: isGM || !!L.setting("playersWeb") });
          for (const a of card.querySelectorAll(".lk-tf-open")) a.addEventListener("click", (ev) => { ev.preventDefault(); dropCard(); L.openFactions(a.dataset.faction, a.dataset.key, { page: !!game.user?.isGM }); });
          for (const a of card.querySelectorAll(".lk-tf-review")) a.addEventListener("click", (ev) => { ev.preventDefault(); dropCard(); L.openTieReview({ face: a.dataset.key }); });
          for (const s of card.querySelectorAll(".lk-tf-put")) s.addEventListener("change", async () => {
            if (!s.value) return;
            try { await L.confirmFactionSuggestionNow(s.dataset.key, s.value); } catch (err) { console.warn(`${L.ID} | put in a faction`, err); }
            const next = modelOf();
            if (next && hoverCard === card) fill(next);
            if (!overCard) hideSoon();
            keepIn(card);
          });
        };
        fill(model);
        card.addEventListener("focusout", () => { if (!overCard) hideSoon(); });
        const at = globalThis.canvas?.clientCoordinatesFromCanvas?.({ x: token.x + token.w, y: token.y }) ?? { x: 200, y: 200 };
        // Kept inside the window (review: a token at the edge pushed it off).
        const W = globalThis.innerWidth ?? 1200, H = globalThis.innerHeight ?? 800;
        hoverCard.style.left = `${Math.round(Math.max(4, Math.min(at.x + 8, W - 300)))}px`;
        hoverCard.style.top = `${Math.round(Math.max(4, Math.min(at.y, H - 160)))}px`;
        hoverCard.addEventListener("mouseenter", () => { overCard = true; clearTimeout(hideTimer); });
        hoverCard.addEventListener("mouseleave", () => { overCard = false; hideSoon(); });
        globalThis.document.body.appendChild(hoverCard);
        keepIn(hoverCard);
      } catch (err) { console.warn(`${L.ID} | faction card`, err); }
    }, 450);
  };

  /** The face this player last looked at (0.93.0, look B), kept in this browser for this world: the Web opens on it. */
  const faceSlot = () => `${L.ID}.webFace.${game.world?.id ?? ""}.${game.user?.id ?? ""}`;
  L.rememberWebFace = (key) => { if (!key || String(key).startsWith(L.STRANGERS)) return; try { globalThis.localStorage?.setItem(faceSlot(), key); } catch { /* nothing kept */ } };
  L.lastWebFace = () => { try { return globalThis.localStorage?.getItem(faceSlot()) ?? null; } catch { return null; } };

  /** The view this person draws the Web with (0.103.0): the GM's own; a player's own once they set one, else the view the GM gave players. */
  L.webLookNow = () => {
    const own = L.setting?.("webLook") ?? {};
    if (game.user?.isGM || Object.keys(own).length) return own;
    return L.setting?.("webPlayersLook")?.look ?? {};
  };
  L.openWeb = ({ focus = null, mode = null, tie = null, link = false } = {}) => {
    const player = !game.user?.isGM;
    // A player's window is their home (0.94.0): it opens on People, and only the Web is barred when closed to them.
    const closed = player && !L.setting("playersWeb");
    if (closed && (focus || tie || mode === "web")) { ui.notifications?.info?.(t("LOREKEEPER.Web.Closed")); focus = null; tie = null; link = false; mode = "people"; }
    if (!instance && player && !mode && !focus) mode = "people";
    instance ??= new LorekeeperWeb();
    if (instance.rendered) {
      if (instance.minimized) instance.maximize?.();
      instance.bringToFront?.();
      // On the view asked for (0.58.0: What's new's Show me opens the Web's map, not the board).
      if (mode && instance.mode !== mode && !focus) { instance.mode = mode; instance.render(); }
      if (focus) instance.focus(focus);
      if (tie) instance.showTie(tie);
      if (link && focus) instance.linkFrom(focus);
      return instance;
    }
    instance.pendingFocus = focus;
    instance.pendingTie = tie;
    instance.pendingLink = link && focus ? focus : null;
    if (mode) instance.mode = mode;
    if (focus) instance.mode = "web";
    instance.render({ force: true });
    return instance;
  };
  /** The record changed: rebuild the open web, keeping positions. */
  L.refreshWeb = () => { if (instance?.rendered) instance.rebuild({ keep: true }); };
  /** The GM closed the web to players: a player's open window goes. */
  /** The Web closed to players: an open home steps off it to People (0.94.0); its tab goes with the next render. */
  L.closeWebIfBarred = () => { if (instance?.rendered && !game.user?.isGM && !L.setting("playersWeb")) { if (instance.mode === "web") instance.mode = "people"; instance.render(); } };
  /** A player's home, from their toolbar (0.94.0). */
  L.openHome = () => L.openWeb({ mode: "people" });

  // ---- the player's row (0.130.0) ----
  /** Ask around without the command: who, from the faces this player knows (or any name), and Investigation or Persuasion. */
  L.askAroundDialog = async () => {
    const rec = L.getRecord(), me = game.user?.id ?? null;
    const known = Object.values(rec.subjects ?? {}).filter((e) => !e.extra && (game.user?.isGM || L.mayView?.(e, me))).map((e) => L.maskLabel?.(rec, e.name) ?? e.name);
    const names = [...new Set(known)].sort((a, b) => a.localeCompare(b));
    const skill = (k) => CONFIG.DND5E?.skills?.[k]?.label ?? k;
    const content = `<p>${L.escape(t("LOREKEEPER.Hub.AskLead"))}</p><input type="text" name="who" list="lk-ask-who" autocomplete="off" placeholder="${L.escape(t("LOREKEEPER.Hub.AskWho"))}" /><datalist id="lk-ask-who">${names.map((n) => `<option value="${L.escape(n)}"></option>`).join("")}</datalist>`;
    const pick = await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.Hub.Ask") }, content, rejectClose: false,
      buttons: [{ action: "inv", label: skill("inv"), default: true, callback: (ev, button) => ({ skill: "inv", name: button.form.elements.who.value }) },
        { action: "per", label: skill("per"), callback: (ev, button) => ({ skill: "per", name: button.form.elements.who.value }) }] });
    const name = String(pick?.name ?? "").replace(/\s+/g, " ").trim();
    if (!name) return null;
    return L.askAround({ skill: pick.skill, name });
  };
  /** Size up an item without the command: one the hero carries, by name. */
  L.sizeUpItemDialog = async () => {
    const hero = game.user?.character ?? null;
    const items = [...new Set((hero?.items?.contents ?? [...(hero?.items ?? [])]).filter((x) => !["class", "subclass", "background", "race", "feat", "spell"].includes(x.type)).map((x) => x.name))].sort((a, b) => a.localeCompare(b));
    if (!items.length) return ui.notifications?.info?.(t("LOREKEEPER.Hub.ItemNone"));
    const content = `<p>${L.escape(t("LOREKEEPER.Hub.ItemLead"))}</p><select name="item">${items.map((n) => `<option value="${L.escape(n)}">${L.escape(n)}</option>`).join("")}</select>`;
    const name = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Hub.Item") }, content, rejectClose: false,
      ok: { label: t("LOREKEEPER.Hub.ItemGo"), callback: (ev, button) => button.form.elements.item.value } });
    return name ? L.sizeUp({ kind: "item", name }) : null;
  };

  /** Research in downtime (0.132.0): a face or place this player knows, and a skill; the GM says yes first. */
  L.researchDialog = async () => {
    const rec = L.getRecord(), me = game.user?.id ?? null;
    const faces = Object.entries(rec.subjects ?? {}).filter(([key]) => game.user?.isGM || L.researchCanAsk(rec, key, me)).map(([key, e]) => ({ key, name: L.maskLabel?.(rec, e.name) ?? e.name })).sort((a, b) => a.name.localeCompare(b.name));
    if (!faces.length) return ui.notifications?.info?.(t("LOREKEEPER.Research.Unknown"));
    const skill = (k) => CONFIG.DND5E?.skills?.[k]?.label ?? k;
    const content = `<p>${L.escape(t("LOREKEEPER.Research.Lead"))}</p><label>${L.escape(t("LOREKEEPER.Research.Pick"))} <select name="key">${faces.map((f) => `<option value="${L.escape(f.key)}">${L.escape(f.name)}</option>`).join("")}</select></label>`;
    const pick = await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.Research.Button") }, content, rejectClose: false,
      buttons: L.RESEARCH_SKILLS.map((k, i) => ({ action: k, label: skill(k), default: i === 0, callback: (ev, b) => ({ key: b.form.elements.key.value, skill: k }) })) });
    return pick?.key ? L.requestResearch(pick) : null;
  };

  // ---- Ties on the map (1.7.0, the owner's pick 4A; calmer in 1.28.0, the owner's pick A with B's card) ----
  // Lines between the tokens whose people are tied, as this viewer knows them: a player only what the party was told (and
  // rumours, dashed), the GM every tie, untold ones dashed. Off until the Tokens tool turns it on. Since 1.28.0 the lines are
  // quiet hairlines with no words until the viewer points: hover or select a token and its ties come up with their words, two
  // selected tokens show only the ties between them. A small card on the map picks Everyone, one faction or one person, and is
  // the legend, with only the kinds on this scene and a count. Since 1.40.1 (the owner: only when I am on a token) nothing is
  // drawn until the viewer points, in every focus: the hairlines are gone, and the focus only narrows what a pointed token shows.
  const MAP_TIES_KEY = () => `${L.ID}.mapTies.${game.world?.id ?? "world"}`;
  const MAP_FOCUS_KEY = () => `${L.ID}.mapTiesFocus.${game.world?.id ?? "world"}`;
  L.mapTiesOn = () => { try { return globalThis.localStorage?.getItem(MAP_TIES_KEY()) === "1"; } catch { return false; } };
  L.setMapTies = (on) => {
    try { globalThis.localStorage?.setItem(MAP_TIES_KEY(), on ? "1" : "0"); } catch { /* this screen only */ }
    L.drawMapTies();
    L.drawAlike?.();
    if (on) L.openMapTiesCard?.(); else L.closeMapTiesCard?.();
  };
  /** The card's choice as saved on this screen, every part checked: Everyone, a faction by id or a person by key. */
  L.mapTiesFocusOf = (saved = {}) => {
    const mode = ["all", "faction", "person"].includes(saved?.mode) ? saved.mode : "all";
    const which = mode === "all" ? null : (typeof saved?.which === "string" && saved.which ? saved.which : null);
    return { mode: which ? mode : "all", which };
  };
  L.mapTiesFocusNow = () => { try { return L.mapTiesFocusOf(JSON.parse(globalThis.localStorage?.getItem(MAP_FOCUS_KEY()) ?? "{}")); } catch { return L.mapTiesFocusOf(); } };
  L.setMapTiesFocus = (focus) => { try { globalThis.localStorage?.setItem(MAP_FOCUS_KEY(), JSON.stringify(L.mapTiesFocusOf(focus))); } catch { /* this screen only */ } L.drawMapTies(); };
  /**
   * The ties to draw on a scene (pure): from a model built for this viewer and the scene's tokens [{ id, key, x, y, hidden }],
   * one token a face (the first), each pair once, bond and rumour threads only.
   */
  L.mapTiesModel = (model, tokens, { isGM = false } = {}) => {
    const at = new Map();
    for (const tk of tokens) if (tk.key && !at.has(tk.key) && (isGM || !tk.hidden)) at.set(tk.key, tk);
    return (model?.threads ?? []).filter((th) => (th.kind === "bond" || th.kind === "heard") && at.has(th.a) && at.has(th.b))
      .map((th) => ({ id: th.id, a: at.get(th.a), b: at.get(th.b), bond: th.bond ?? "", words: String(th.label ?? "").trim(), dashed: th.kind === "heard" || th.known === false, heard: th.kind === "heard", untold: th.kind !== "heard" && th.known === false }));
  };
  /**
   * How each tie is drawn (pure, 1.28.0). `focus` is the card's choice; `point` the faces the viewer points at (hovered and
   * selected tokens' keys); `factionsOf(key)` a face's faction ids as this viewer knows them. Each tie comes back with `look`
   * "lit" (drawn, with words), "quiet" (kept by the focus, nothing pointed: not drawn since 1.40.1) or "faded" (not drawn);
   * ties the focus leaves out are not returned. `ringed`
   * is the keys to ring in the faction's colour (the faction focus).
   */
  L.mapTiesPick = (ties = [], { focus = { mode: "all" }, point = [], factionsOf = () => [] } = {}) => {
    const f = L.mapTiesFocusOf(focus);
    const touches = (tie, keys) => keys.has(tie.a.key) || keys.has(tie.b.key);
    let kept = ties, ringed = new Set();
    if (f.mode === "faction") {
      const members = new Set(ties.flatMap((x) => [x.a.key, x.b.key]).filter((k) => (factionsOf(k) ?? []).includes(f.which)));
      kept = ties.filter((x) => touches(x, members)); ringed = members;
    } else if (f.mode === "person") kept = ties.filter((x) => touches(x, new Set([f.which])));
    const pointed = new Set((point ?? []).filter(Boolean));
    const between = pointed.size >= 2;
    const out = kept.map((x) => {
      if (!pointed.size) return { ...x, look: "quiet" };
      const on = between ? pointed.has(x.a.key) && pointed.has(x.b.key) : touches(x, pointed);
      return { ...x, look: on ? "lit" : "faded" };
    });
    return { ties: out, ringed };
  };
  /** The legend (pure): the kinds drawn, each with its count, then rumours and untold ties; only what is on the map. */
  L.mapTiesLegend = (ties = []) => {
    const kinds = new Map();
    let heard = 0, untold = 0;
    for (const x of ties) {
      if (x.look === "faded") continue;
      if (x.heard) { heard++; continue; }
      kinds.set(x.bond || "tie", (kinds.get(x.bond || "tie") ?? 0) + 1);
      if (x.untold) untold++;
    }
    return { kinds: [...kinds].map(([bond, n]) => ({ bond, n })), heard, untold };
  };
  let mapTiesLayer = null, mapTiesTimer = null, mapHover = null;
  const hexOf = (c, fallback) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(c ?? "").trim()); return m ? parseInt(m[1], 16) : fallback; };
  const cssVar = (name, fallback) => { try { return getComputedStyle(globalThis.document.body).getPropertyValue(name).trim() || fallback; } catch { return fallback; } };
  const MAP_BOND = { kin: ["--lk-bond-kin", "#d4b25f"], beloved: ["--lk-bond-beloved", "#e07870"], sworn: ["--lk-bond-sworn", "#8fb3c9"], ally: ["--lk-bond-ally", "#7fae6e"], rival: ["--lk-bond-rival", "#d8883c"], enemy: ["--lk-bond-enemy", "#d23c2f"] };
  L.mapBondColour = (bond, heard = false) => { const [v, f] = heard ? ["--lk-hunters", "#d9a441"] : MAP_BOND[bond] ?? ["--lk-gold", "#d4b25f"]; return cssVar(v, f); };
  const clearMapTies = () => { try { mapTiesLayer?.destroy?.({ children: true }); } catch { /* gone with the canvas */ } mapTiesLayer = null; };
  /** A face's factions as this viewer knows them: the GM all, a player only memberships seen. */
  const factionsSeen = (rec, isGM, viewerId) => (key) => (rec.subjects?.[key]?.factions ?? [])
    .filter((id) => { const f = (rec.factions ?? []).find((x) => x.id === id); return f && (isGM || L.factionSeenOn?.(rec, f, key, viewerId)); });
  /** What the card and the canvas share: the ties here as this viewer sees them, picked by the focus and the pointer. */
  L.mapTiesNow = () => {
    const cv = globalThis.canvas;
    if (!cv?.ready || !cv.scene) return null;
    const isGM = !!game.user?.isGM, viewerId = game.user?.id ?? null;
    const rec = L.getRecord();
    const model = L.webModel(rec, { isGM, viewerId });
    // A token that is someone of its own (a persona, a plain token read) is that face; else its actor's.
    const keyOf = (doc) => (rec.subjects?.[`Token.${doc.id}`] ? `Token.${doc.id}` : L.subjectFromToken(doc)?.key ?? null);
    const tokens = (cv.tokens?.placeables ?? []).filter((tk) => isGM || tk.visible).map((tk) => ({ id: tk.id, key: keyOf(tk.document), x: tk.center.x, y: tk.center.y, hidden: !!tk.document.hidden, size: Math.max(tk.w ?? 0, tk.h ?? 0) }));
    const all = L.mapTiesModel(model, tokens, { isGM });
    const point = [...new Set([mapHover, ...(cv.tokens?.controlled ?? []).map((tk) => keyOf(tk.document))].filter(Boolean))];
    const factionsOf = factionsSeen(rec, isGM, viewerId);
    const focus = L.mapTiesFocusNow();
    const picked = L.mapTiesPick(all, { focus, point, factionsOf });
    const onMap = new Set(all.flatMap((x) => [x.a.key, x.b.key]));
    const names = new Map(model.nodes.map((n) => [n.key, n.name]));
    const factions = (rec.factions ?? []).filter((f) => [...onMap].some((k) => factionsOf(k).includes(f.id))).map((f) => ({ id: f.id, name: f.name, colour: f.colour }));
    const people = [...onMap].map((k) => ({ key: k, name: names.get(k) ?? rec.subjects?.[k]?.name ?? k })).sort((a, b) => a.name.localeCompare(b.name));
    return { all, tokens, focus, point, factions, people, names, isGM, ...picked };
  };
  L.drawMapTies = () => {
    clearTimeout(mapTiesTimer);
    clearMapTies();
    try {
      const cv = globalThis.canvas;
      if (!cv?.ready || !cv.interface || !cv.scene || !globalThis.PIXI || !L.mapTiesOn()) { L.refreshMapTiesCard?.(null); return; }
      const now = L.mapTiesNow();
      L.refreshMapTiesCard?.(now);
      if (!now) return;
      const root = new PIXI.Container();
      root.name = "lk-map-ties";
      root.eventMode = "none";
      const grid = cv.grid?.size ?? 100;
      const calm = !!L.motionCalm?.();
      // Rings first, under the lines: a faction's members on this scene in its colour.
      if (now.ringed.size) {
        const colour = hexOf(now.factions.find((f) => f.id === now.focus.which)?.colour, 0xd4b25f);
        const ring = new PIXI.Graphics();
        for (const tk of now.tokens.filter((x) => now.ringed.has(x.key))) {
          const r = (tk.size || grid) * 0.56;
          if (ring.lineStyle) { ring.lineStyle(Math.max(3, grid * 0.05), colour, 0.9); ring.drawCircle(tk.x, tk.y, r); } else ring.circle(tk.x, tk.y, r).stroke({ width: Math.max(3, grid * 0.05), color: colour, alpha: 0.9 });
        }
        root.addChild(ring);
      }
      // Only the ties of the token pointed at (1.40.1): quiet and faded ones are not drawn at all.
      for (const tie of now.ties.filter((x) => x.look === "lit")) {
        const colour = hexOf(L.mapBondColour(tie.bond, tie.heard), 0xd4b25f);
        const width = Math.max(3, grid * 0.04);
        const alpha = 0.92;
        const g = new PIXI.Graphics();
        const seg = (x1, y1, x2, y2) => { g.moveTo(x1, y1); g.lineTo(x2, y2); };
        g.lineStyle?.(width, colour, alpha);
        const { x: x1, y: y1 } = tie.a, { x: x2, y: y2 } = tie.b, len = Math.hypot(x2 - x1, y2 - y1) || 1;
        if (tie.dashed) { const dash = grid * 0.18, gap = grid * 0.12, ux = (x2 - x1) / len, uy = (y2 - y1) / len; for (let d = 0; d < len; d += dash + gap) seg(x1 + ux * d, y1 + uy * d, x1 + ux * Math.min(len, d + dash), y1 + uy * Math.min(len, d + dash)); }
        else seg(x1, y1, x2, y2);
        if (typeof g.stroke === "function" && !g.lineStyle) g.stroke({ width, color: colour, alpha });
        root.addChild(g);
        const words = tie.words || (tie.bond ? t(`LOREKEEPER.Bond.${tie.bond}`) : "");
        if (words) {
          const said = `${tie.heard ? "? " : tie.untold ? `${t("LOREKEEPER.MapTies.UntoldMark")} ` : ""}${words.length > 48 ? `${words.slice(0, 46)}…` : words}`;
          const label = new PIXI.Text(said, { fontFamily: "EB Garamond, Signika, serif", fontSize: Math.max(15, grid * 0.19), fontStyle: "italic", fill: colour, stroke: 0x111111, strokeThickness: 4 });
          label.anchor?.set?.(0.5);
          label.position.set((x1 + x2) / 2, (y1 + y2) / 2 - grid * 0.12);
          if (!calm) { label.alpha = 0; const t0 = performance.now(); const fade = () => { if (label.destroyed) return; label.alpha = Math.min(1, (performance.now() - t0) / 250); if (label.alpha < 1) requestAnimationFrame(fade); }; requestAnimationFrame(fade); }
          root.addChild(label);
        }
      }
      const controls = cv.interface.children.indexOf(cv.controls);
      if (controls >= 0) cv.interface.addChildAt(root, controls); else cv.interface.addChild(root);
      mapTiesLayer = root;
    } catch (err) { console.warn(`${L.ID} | ties on the map`, err); }
  };
  const mapTiesSoon = (ms = 200) => { clearTimeout(mapTiesTimer); mapTiesTimer = setTimeout(() => L.drawMapTies(), ms); };
  Hooks.on("canvasReady", () => mapTiesSoon());
  Hooks.on("canvasTearDown", () => clearMapTies());
  const tiesHere = (doc) => !!doc && doc.parent?.id === globalThis.canvas?.scene?.id;
  for (const hook of ["createToken", "deleteToken"]) Hooks.on(hook, (doc) => { if (tiesHere(doc)) mapTiesSoon(); });
  Hooks.on("updateToken", (doc, change) => { if (tiesHere(doc) && ["x", "y", "hidden", "name", "actorId", "width", "height"].some((k) => k in (change ?? {}))) mapTiesSoon(); });
  Hooks.on("refreshToken", () => { if (mapTiesLayer) mapTiesSoon(); });
  for (const hook of ["updateSetting", "createSetting"]) Hooks.on(hook, (setting) => { if (setting?.key === `${L.ID}.record`) mapTiesSoon(); });
  // Pointing (1.28.0): a hovered token, and the selected ones, light their ties.
  const keyOfToken = (tk) => { const rec = L.getRecord(); return rec.subjects?.[`Token.${tk?.document?.id}`] ? `Token.${tk.document.id}` : L.subjectFromToken(tk?.document)?.key ?? null; };
  Hooks.on("hoverToken", (tk, hovered) => {
    if (!L.mapTiesOn()) return;
    const key = hovered ? keyOfToken(tk) : null;
    if (!hovered && mapHover !== keyOfToken(tk)) return;
    if (key === mapHover) return;
    mapHover = key; mapTiesSoon(40);
  });
  Hooks.on("controlToken", () => { if (L.mapTiesOn()) mapTiesSoon(60); });
  Hooks.on("getSceneControlButtons", (controls) => {
    const group = controls?.tokens;
    if (!group?.tools) return;
    group.tools["lorekeeper-map-ties"] = { name: "lorekeeper-map-ties", title: "LOREKEEPER.MapTies.Tool", icon: "fa-solid fa-diagram-project", order: Object.keys(group.tools).length + 1,
      toggle: true, active: L.mapTiesOn(), visible: true, onChange: (event, active) => L.setMapTies(typeof active === "boolean" ? active : !L.mapTiesOn()) };
  });
  Hooks.once("ready", () => { if (L.mapTiesOn()) setTimeout(() => L.openMapTiesCard?.(), 800); });

  // ---- The ties card (1.28.0, the owner's pick B's card on A) ----
  /** The card's inside (pure): the three choices, the list for a faction or a person, the legend and the count. */
  // Since 1.40.1 the card rests folded to its count and hint; Faction, Person and the key open under a fold (always open
  // while a faction or a person is chosen), and the fold stays as the viewer left it on this screen.
  L.mapTiesCardHtml = (now, { t = (k) => k, open = false } = {}) => {
    const esc = L.escape;
    if (!now) return `<p class="lk-mt-none">${esc(t("LOREKEEPER.MapTies.NoScene"))}</p>`;
    const f = now.focus;
    const seg = ["all", "faction", "person"].map((m) => `<button type="button" data-lk-mt="mode" data-mode="${m}" aria-pressed="${f.mode === m}"${m === "faction" && !now.factions.length ? " disabled" : ""}>${esc(t(`LOREKEEPER.MapTies.Mode.${m}`))}</button>`).join("");
    const list = f.mode === "faction" ? now.factions.map((x) => [x.id, x.name]) : f.mode === "person" ? now.people.map((x) => [x.key, x.name]) : [];
    const pick = list.length ? `<select data-lk-mt="which" aria-label="${esc(t(`LOREKEEPER.MapTies.Which.${f.mode}`))}">${list.map(([v, n]) => `<option value="${esc(v)}"${v === f.which ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>` : "";
    const leg = L.mapTiesLegend(now.ties);
    const swatch = (colour, dashed) => `<i class="lk-mt-sw${dashed ? " dashed" : ""}" style="border-top-color:${esc(colour)}"></i>`;
    const rows = leg.kinds.map((k) => `<li>${swatch(L.mapBondColour(k.bond))}<span>${esc(k.bond === "tie" ? t("LOREKEEPER.MapTies.Tie") : t(`LOREKEEPER.Bond.${k.bond}`))}</span><b>${k.n}</b></li>`)
      .concat(leg.heard ? [`<li>${swatch(L.mapBondColour("", true), true)}<span>${esc(t("LOREKEEPER.MapTies.Heard"))}</span><b>${leg.heard}</b></li>`] : [])
      .concat(leg.untold && now.isGM ? [`<li>${swatch("#9a9a9a", true)}<span>${esc(t("LOREKEEPER.MapTies.Untold"))}</span><b>${leg.untold}</b></li>`] : []).join("");
    const pointed = now.point.length === 1 ? t("LOREKEEPER.MapTies.PointOne", { name: now.names.get(now.point[0]) ?? "" }) : now.point.length > 1 ? t("LOREKEEPER.MapTies.PointMany", { n: now.point.length }) : t("LOREKEEPER.MapTies.PointHint");
    const shown = now.ties.filter((x) => x.look !== "faded").length;
    const isOpen = open || f.mode !== "all";
    return `<div class="lk-mt" role="group" aria-label="${esc(t("LOREKEEPER.MapTies.Title"))}">`
      + (now.all.length ? `<p class="lk-mt-count">${esc(t("LOREKEEPER.MapTies.Count", { n: shown, of: now.all.length }))}</p>${pointed ? `<p class="lk-mt-hint">${esc(pointed)}</p>` : ""}` : `<p class="lk-mt-none">${esc(t("LOREKEEPER.MapTies.NoTies"))}</p>`)
      + `<details class="lk-mt-more"${isOpen ? " open" : ""}><summary>${esc(t("LOREKEEPER.MapTies.More"))}</summary><div class="lk-mt-in"><div class="lk-mt-seg">${seg}</div>${pick}`
      + (now.all.length ? `<ul class="lk-mt-key">${rows || `<li class="lk-mt-none">${esc(t("LOREKEEPER.MapTies.NoneHere"))}</li>`}</ul>` : "")
      + `</div></details></div>`;
  };
  let mapCard = null, mapCardOpen = false;
  const mapCardClass = () => class LorekeeperMapTiesCard extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-map-ties", tag: "div", classes: ["lorekeeper", "lorekeeper-map-ties"],
      window: { title: "LOREKEEPER.MapTies.Title", icon: "fa-solid fa-diagram-project", minimizable: true, resizable: false }, position: { width: 250, height: "auto", top: 80, left: 120 } };
    now = null;
    async _renderHTML() { return L.mapTiesCardHtml(this.now ?? L.mapTiesNow(), { t, open: mapCardOpen }); }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      // Only the viewer's own press is remembered: a fold opened by a chosen faction or person is not.
      content.querySelector(".lk-mt-more > summary")?.addEventListener("click", (ev) => { mapCardOpen = !ev.currentTarget.parentElement.open; });
      for (const b of content.querySelectorAll('[data-lk-mt="mode"]')) b.addEventListener("click", () => {
        const mode = b.dataset.mode, now = this.now ?? L.mapTiesNow();
        const first = mode === "faction" ? now?.factions?.[0]?.id : mode === "person" ? (now?.point?.[0] ?? now?.people?.[0]?.key) : null;
        L.setMapTiesFocus({ mode, which: first ?? null });
      });
      content.querySelector('[data-lk-mt="which"]')?.addEventListener("change", (ev) => L.setMapTiesFocus({ mode: L.mapTiesFocusNow().mode, which: ev.target.value }));
    }
    /** Closing the card turns the ties off, as the Tokens tool would. */
    async close(options) { const r = await super.close(options); mapCard = null; if (L.mapTiesOn() && !options?.keepTies) { try { globalThis.localStorage?.setItem(MAP_TIES_KEY(), "0"); } catch { /* this screen */ } L.drawMapTies(); L.drawAlike?.(); const tool = ui.controls?.controls?.tokens?.tools?.["lorekeeper-map-ties"]; if (tool) { tool.active = false; ui.controls?.render?.(); } } return r; }
  };
  L.openMapTiesCard = () => { if (!globalThis.canvas?.ready) return null; mapCard ??= new (mapCardClass())(); mapCard.render({ force: true }); return mapCard; };
  L.closeMapTiesCard = () => { mapCard?.close({ keepTies: true }); mapCard = null; };
  L.refreshMapTiesCard = (now) => { if (!mapCard?.rendered) return; mapCard.now = now; mapCard.render(); };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/web.js");
