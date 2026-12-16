// Lorekeeper 1.50.0: plays the approved Size Up moments over the real canvas. A moment is written against a small stage
// API (st.sprite, st.size, st.token, st.dim, st.shake, layers groundN / groundA / fxN / fxA). Here that API is laid over
// the scene: the ground layers sit under the tokens (in the primary group), the effect layers above them (an interface
// layer sorted over the tokens), all scaled so a review grid square is a scene grid square and placed on the creature.
// Real tokens stand in for the stage's two tokens (C the creature, R the reader) through Ref, which turns the moment's
// writes into changes on the token mesh and puts everything back after. Loaded only on the first Size Up moment.
import { frameFor, reviewRadius, readerNear, readerSpot, clock, capShake, HOME, CANVAS_RIM } from "./choose.js";
export { sizeUpMoment } from "./choose.js";

const MOD = "the-lorekeeper";
let bundle = null;
/** The moments, loaded once. */
export const loadMoments = () => (bundle ??= import("./moments.js"));
const playing = new Set();

const pt = (x, y) => ({ x, y, set(a, b = a) { this.x = a; this.y = b; return this; }, copyFrom(p) { this.x = p.x; this.y = p.y; return this; } });
const meshOf = (t) => (t?.mesh && !t.mesh.destroyed ? t.mesh : null);
/** Where a token is drawn now: its mesh follows a gliding token; token.center is the document's. */
const centreOf = (t) => { const m = meshOf(t); return m?.position && Number.isFinite(m.position.x) ? { x: m.position.x, y: m.position.y } : t?.center ?? { x: 0, y: 0 }; };
const kill = (o) => { if (o && !o.destroyed) o.destroy({ children: true }); };

/* ---------- layers ---------- */
function frontLayer() {
  const parent = canvas.interface ?? canvas.stage;
  let c = parent.children.find((ch) => ch.name === "lk-sizeup-fx" && !ch.destroyed);
  if (!c) { c = new PIXI.Container(); c.name = "lk-sizeup-fx"; c.eventMode = "none"; c.zIndex = (Number(canvas.tokens?.zIndex) || 200) + 1; parent.addChild(c); parent.sortDirty = true; }
  return c;
}
const front = () => { const c = new PIXI.Container(); c.eventMode = "none"; frontLayer().addChild(c); return c; };
// Under the tokens: a container in the primary group sorted just below the tokens at the creature's elevation.
function back(token) {
  const primary = canvas.primary;
  if (!primary) return front();
  const c = new PIXI.Container(); c.eventMode = "none";
  c.elevation = token?.document?.elevation ?? 0;
  c.sortLayer = (globalThis.foundry?.canvas?.groups?.PrimaryCanvasGroup?.SORT_LAYERS?.TOKENS ?? 700) - 1;
  primary.addChild(c); primary.sortDirty = true;
  return c;
}

/** A token as a moment sees it: home and radius in review units, and writes that become changes on the real mesh. */
class Ref {
  constructor(token, home, r, frame, phantom = false) {
    this.token = token; this.phantom = phantom; this.k = frame.k;
    this.home = { x: home.x, y: home.y, r };
    this.position = pt(home.x, home.y); this.scale = pt(r / 118, r / 118);
    this.rotation = 0; this.alpha = 1; this.visible = true; this.tint = 0xffffff; this.filters = null;
    const m = meshOf(token);
    this.texture = m?.texture ?? PIXI.Texture.EMPTY;
    // A copy of the picture drawn at the moment's nominal token scale covers the real token.
    const tw = Number(this.texture?.width) || 0, mw = Number(m?.width) || Number(token?.w) || 0;
    this.fit = tw && mw ? (mw / (tw * frame.k)) / (r / 118) : 1;
    this.base = null;
  }
  get x() { return this.position.x; } set x(v) { this.position.x = v; }
  get y() { return this.position.y; } set y(v) { this.position.y = v; }
  apply() {
    const m = meshOf(this.token);
    if (!m || this.phantom) return;
    const b = (this.base ??= { alpha: m.alpha, tint: m.tint, filters: m.filters, faded: false, tinted: false, filtered: false });
    const a = this.visible === false ? 0 : this.alpha;
    if (a !== 1 || b.faded) { b.faded = true; m.alpha = (b.alpha ?? 1) * a; }
    if (this.tint !== 0xffffff || b.tinted) { b.tinted = true; m.tint = this.tint; }
    if (this.filters?.length && !b.filtered) { b.filtered = true; m.filters = [...(b.filters ?? []), ...this.filters]; }
  }
  restore() {
    const m = meshOf(this.token), b = this.base;
    if (!m || !b) return;
    if (b.faded) m.alpha = b.alpha;
    if (b.tinted) m.tint = b.tint;
    if (b.filtered) m.filters = b.filters;
    this.base = null;
    try { this.token?.renderFlags?.set?.({ refreshMesh: true }); } catch { /* older core */ }
  }
}

/** The stage a moment draws on, laid over the canvas around the creature. */
class LiveStage {
  constructor(B, creature, frame, cast) {
    const S = B.Stage.Stage.prototype;
    this.live = true; this.sprite = S.sprite; this.size = S.size;
    this.frame = frame; this.k = frame.k; this.cast = cast; this.toks = {}; this.refs = [];
    this.zoom = 1; this.dimV = 0; this.shakeAmp = 0; this.shakeS = 0; this.tokens = new PIXI.Container();
    this.back = back(creature); this.front = front();
    for (const c of [this.back, this.front]) { c.position.set(frame.origin.x, frame.origin.y); c.scale.set(frame.k); }
    this.wash = new PIXI.Sprite(B.Stage.T.soft()); this.wash.anchor.set(0.5); this.wash.tint = 0x0a0c14; this.wash.alpha = 0;
    this.groundN = new PIXI.Container(); this.groundA = new PIXI.Container();
    this.back.addChild(this.wash, this.groundN, this.groundA);
    this.fxN = new PIXI.Container(); this.fxA = new PIXI.Container();
    this.front.addChild(this.fxN, this.fxA);
    // The glow: the additive layer drawn again at a quarter size over the moment, blurred there, laid over it scaled up.
    const R = canvas.app?.renderer;
    if (R && PIXI.RenderTexture?.create) {
      this.rs = 0.25;
      this.rt = PIXI.RenderTexture.create({ width: 240, height: 135 }); this.rt2 = PIXI.RenderTexture.create({ width: 240, height: 135 });
      this.blurSrc = new PIXI.Sprite(this.rt); const blur = new PIXI.BlurFilter(2, 2); blur.resolution = 1; this.blurSrc.filters = [blur];
      this.glow = new PIXI.Sprite(this.rt2); this.glow.scale.set(1 / this.rs); this.glow.blendMode = PIXI.BLEND_MODES.ADD; this.glow.alpha = 0.8;
      this.front.addChild(this.glow);
      this.glowMatrix = new PIXI.Matrix(this.rs, 0, 0, this.rs, 0, 0);
    }
  }
  token(key, ch, col, x, y, r = 54) {
    const who = this.cast[key];
    const ref = who?.token ? new Ref(who.token, who.home, who.r, this.frame) : new Ref(null, who?.home ?? { x, y }, who?.r ?? r, this.frame, true);
    this.toks[key] = ref; this.refs.push(ref);
    return ref;
  }
  dim(v) { this.dimV = v; }
  ripple() { /* the map ripple is left out on the canvas: too costly for what it adds */ }
  shake(amp, s) { this.shakeAmp = amp; this.shakeS = s; }
  /** After the moment drew a frame: the token writes, the dark wash, the glow pass, the camera nudge. */
  frameDone() {
    for (const r of this.refs) r.apply();
    const h = HOME.C;
    this.wash.position.set(h.x, h.y); this.wash.width = this.wash.height = 1500; this.wash.alpha = Math.min(0.55, 0.35 * Math.max(0, this.dimV));
    if (this.rt && !this.rt.destroyed) {
      try { const R = canvas.app.renderer; R.render(this.fxA, { renderTexture: this.rt, clear: true, transform: this.glowMatrix }); R.render(this.blurSrc, { renderTexture: this.rt2, clear: true }); } catch { /* a lost context: no glow this frame */ }
    }
    const px = capShake(this.shakeAmp, this.k), st = canvas.stage;
    if (st?.position && this.shakeBase) st.position.set(this.shakeBase.x + (px ? Math.sin(this.shakeS * 93) * px : 0), this.shakeBase.y + (px ? Math.cos(this.shakeS * 71) * px * 0.7 : 0));
  }
  end() {
    for (const r of this.refs) try { r.restore(); } catch { /* the token went */ }
    if (this.shakeBase && canvas.stage?.position) canvas.stage.position.set(this.shakeBase.x, this.shakeBase.y);
    kill(this.back); kill(this.front); kill(this.blurSrc); kill(this.glow);
    for (const rt of [this.rt, this.rt2]) if (rt && !rt.destroyed) rt.destroy(true);
  }
}

/** Stop everything playing (the canvas is going away). */
export function stopAll() { for (const end of [...playing]) end(); playing.clear(); }

/**
 * Plays one Size Up moment on a creature's token: moment { key, sel } (see choose.js sizeUpMoment), reader the reader's
 * token on this scene (or null), words the tier names to rise ({ none, common, learned, secret }), font their face.
 * Resolves true when it played and everything is put back; false when there is nothing to play it with.
 */
export async function playSizeUp({ token, reader = null, moment, words = null, font = null } = {}) {
  if (!token || !moment || !globalThis.PIXI || !canvas?.app?.ticker) return false;
  const B = await loadMoments();
  const fx = B.Looks?.[moment.key];
  if (!fx || token.destroyed) return false;
  if (font) { try { await Promise.race([globalThis.document?.fonts?.load?.(`700 30px "${font}"`), new Promise((r) => setTimeout(r, 800))]); } catch { /* the default face */ } }
  const grid = canvas.grid?.size || 100, c = centreOf(token), frame = frameFor(c, grid, HOME.C, token.w);
  const cast = { C: { token, home: HOME.C, r: reviewRadius(token.w, frame.k) } };
  if (reader && !reader.destroyed && reader.visible !== false && readerNear(c, centreOf(reader), grid)) {
    const spot = readerSpot(frame.toReview(centreOf(reader)));
    cast.R = { token: spot.near ? null : reader, home: spot.home, r: reviewRadius(reader.w, frame.k) };
  }
  B.Looks.words = words; B.Looks.font = font; B.Looks.rimK = CANVAS_RIM;
  let st, at;
  try {
    st = new LiveStage(B, token, frame, cast);
    fx.scene(st);
    if (canvas.stage?.position) st.shakeBase = { x: canvas.stage.position.x, y: canvas.stage.position.y };
    at = fx.play(st, moment.sel);
  } catch (err) { st?.end(); B.Looks.words = null; throw err; }
  finally { B.Looks.words = null; B.Looks.font = null; B.Looks.rimK = null; }
  const dur = fx.dur;
  await new Promise((resolve) => {
    const ticker = canvas.app.ticker;
    let ms = 0;
    const end = () => { ticker.remove(tick); playing.delete(end); try { st.end(); } catch (err) { console.warn(MOD, "size up moment", err); } resolve(); };
    const tick = () => {
      if (token.destroyed) return end();
      // Live checks: CONFIG.debug.lkFxSpeed slows a moment down; CONFIG.debug.lkFxHold holds it at that second.
      const dbg = globalThis.CONFIG?.debug, hold = dbg?.lkFxHold;
      ms += (Number(ticker.elapsedMS) || Number(ticker.deltaMS) || 16) * (Number(dbg?.lkFxSpeed) || 1);
      const held = hold != null && Number.isFinite(Number(hold)), s = held ? clock(Number(hold) * 1000, dur) : clock(ms, dur);
      try { at(s); st.frameDone(); } catch (err) { console.error(MOD, "size up moment", err); return end(); }
      if (!held && s >= dur) end();
    };
    playing.add(end);
    ticker.add(tick);
  });
  return true;
}
