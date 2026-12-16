// Lorekeeper 1.50.0: which Size Up moment plays, the pure part (no Foundry, no PIXI). The owner approved three looks on
// 2026-12-04 (review page docs/hero-fx/sizeup.html): A told by the voice, B the appraising eye, C ink and seal. In look A
// Van Richten has two ways the owner wanted both of: the lantern's light and salt and stakes.

/** The looks a GM may pick ("ring" is the carved rune ring Lorekeeper drew before 1.50.0). */
export const LOOKS = Object.freeze(["voice", "eye", "seal", "ring"]);
/** Van Richten's ways: the lantern's light, salt and stakes, or salt and stakes on the undead and fiends alone. */
export const VR_WAYS = Object.freeze(["light", "salt", "undead"]);
/** How far a read went, as the moments know it. */
export const TIERS = Object.freeze(["none", "common", "learned", "secret"]);
/** The voices that have a moment of their own in look A. */
const OWN = new Set(["norse", "gothic", "sage", "vecna", "plain"]);

/** Whether a creature type is one Van Richten salts and stakes (undead, fiend). */
export const unholy = (type) => /^(undead|fiend)/i.test(String(type ?? "").trim());

/**
 * The moment for one read: { key, sel } naming a moment in the bundle (Looks[key]) and what it plays, or null for the
 * old carved ring. look: a LOOKS entry; voice: the voice telling the read (L.voiceNameNow); raiders: a Raiders world with
 * the Example Campaigns module on (the Skald on Ormur's coil); vrWay: a VR_WAYS entry; type: the creature's type.
 */
export function sizeUpMoment({ look = "voice", voice = "plain", raiders = false, vrWay = "light", type = "", band = "none" } = {}) {
  const tier = TIERS.includes(band) ? band : "none";
  if (look === "ring") return null;
  if (look === "eye" || look === "seal") return { key: look, sel: { tier } };
  const v = OWN.has(voice) ? voice : "plain";
  if (v === "gothic") {
    const way = vrWay === "salt" || (vrWay === "undead" && unholy(type)) ? "salt" : "light";
    return { key: "vr", sel: { way, tier } };
  }
  return { key: "voice", sel: { voice: v === "norse" && raiders ? "raiders" : v, tier } };
}

/** When a clue's pip should fly after the moment begins, in ms (after the peak and the tier's name). */
export const clueDelay = (moment) => (moment ? 2100 : null);

/* ---------- laying a review-stage moment over the canvas ---------- */
/** A grid square on the review stage, in review units. */
export const REVIEW_GRID = 110;
/** The creature's spot on the review stage, and the reader's beside it. */
export const HOME = Object.freeze({ C: { x: 520, y: 300, r: 56 }, R: { x: 250, y: 352, r: 42 } });
/** The farthest a reader may stand (in grid squares) and still play the reader's part; farther, the part is drawn at its spot. */
export const READER_REACH = 6;
/** The glowing copy of the creature's art drawn over it, on the canvas: real token art is often pale and would wash out. */
export const CANVAS_RIM = 0.5;
/** The largest camera shake, in screen pixels. */
export const MAX_SHAKE = 3;

/**
 * The frame for one play: review units scaled by k, the creature's review spot on its real centre. k is a grid square per
 * review square, or more for a creature bigger than the review's (a 2x2 dragon gets a moment twice the size, so the stones,
 * the words and the rings stay clear of it as they were drawn).
 */
export function frameFor(center, gridSize, home = HOME.C, width = 0) {
  const k = Math.max((Number(gridSize) || 100) / REVIEW_GRID, (Number(width) || 0) / 2 / home.r);
  const origin = { x: center.x - k * home.x, y: center.y - k * home.y };
  return { k, origin, toCanvas: (p) => ({ x: origin.x + k * p.x, y: origin.y + k * p.y }), toReview: (p) => ({ x: (p.x - origin.x) / k, y: (p.y - origin.y) / k }) };
}
/** A token's radius in review units, from its width on the canvas. */
export const reviewRadius = (width, k) => Math.max(10, (Number(width) || 100) / 2 / (k || 1));
/** Whether a reader at `at` plays the reader's part for a creature at `center` (both canvas points). */
export const readerNear = (center, at, gridSize) => !!at && Math.hypot(at.x - center.x, at.y - center.y) <= READER_REACH * (Number(gridSize) || 100) && Math.hypot(at.x - center.x, at.y - center.y) > 1;
/**
 * Where the reader's part plays, in review units, from where the reader stands. A reader closer than the review's spacing
 * would play inside the creature's own rings: the part plays at that spacing in the reader's direction instead (near: true,
 * drawn without the reader's token). Farther off, it plays on the reader.
 */
export function readerSpot(at, home = HOME) {
  const dx = at.x - home.C.x, dy = at.y - home.C.y, d = Math.hypot(dx, dy), want = Math.hypot(home.R.x - home.C.x, home.R.y - home.C.y);
  if (d >= want) return { home: { x: at.x, y: at.y }, near: false };
  const ux = d > 1e-6 ? dx / d : (home.R.x - home.C.x) / want, uy = d > 1e-6 ? dy / d : (home.R.y - home.C.y) / want;
  return { home: { x: home.C.x + ux * want, y: home.C.y + uy * want }, near: true };
}
/** Seconds into a moment from elapsed milliseconds, held inside [0, dur]. */
export const clock = (ms, dur) => Math.min(Math.max(ms / 1000, 0), dur);
/** The camera shake a moment asked for, scaled to screen pixels and held to a few pixels. */
export const capShake = (amp, k = 1, max = MAX_SHAKE) => Math.min(Math.abs(Number(amp) || 0) * (k || 1) * 0.35, max);
