globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Marks on the token (drawn on the canvas) and the who-knows window.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const warn = (what, err) => console.warn(`${L.ID} | ${what}`, err);
  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

  /** The keys of the characters this user owns. */
  const myCharacterKeys = () => (game.actors?.contents ?? []).filter((a) => a.type === "character" && a.isOwner).map((a) => `Actor.${a.id}`);
  const fightIdOf = (tokenDoc) => {
    const combats = [game.combat, ...(game.combats?.contents ?? [])].filter(Boolean);
    return combats.find((c) => c.started !== false && (c.combatants?.contents ?? []).some((cb) => cb.tokenId === tokenDoc.id))?.id ?? null;
  };

  // 0.175.0 (audit): the record read once per change of it, not cloned again on every token refresh; refreshTokenMarks (which the
  // record's own change calls) lets it go.
  let marksRecord = null;
  const marksRecordNow = () => (marksRecord ??= L.readRecord());
  let myKeys = null; // held only while every token is drawn in one go
  const alive = (box) => !!box && !box.destroyed && !!box.parent;
  /**
   * Draw (or clear) the marks on one token placeable. `flags` are refreshToken's: a refresh that is not of the token's size leaves
   * marks already drawn as they are (they ride the token as it moves); a redraw happens only when the glyphs or the size change.
   */
  L.drawTokenMarks = (token, flags = null) => {
    try {
      const doc = token?.document;
      if (!doc || !globalThis.PIXI) return;
      // A redraw always carries refreshSize (redraw > refresh > refreshTransform > refreshSize); "" is a token worked out to wear none.
      if (flags && typeof flags === "object" && !flags.refreshSize && (alive(token.__lkMarks) || token.__lkMarksKey === "")) return;
      const clear = (key = null) => { if (token.__lkMarks) { try { token.removeChild(token.__lkMarks); token.__lkMarks.destroy({ children: true }); } catch { /* gone */ } token.__lkMarks = null; } token.__lkMarksKey = key; };
      if (!L.setting("tokenMarks") || !L.isNpcActor(doc.actor)) return clear("");
      const entry = marksRecordNow().subjects?.[L.faceKeyOf(doc.actor, doc.actorId ?? doc.actor?.id)] ?? null;
      const marks = L.tokenMarks(entry, { combatId: fightIdOf(doc), isGM: !!game.user?.isGM, characterKeys: myKeys ?? myCharacterKeys(), now: Date.now(), viewerId: game.user?.id ?? null });
      const glyphs = L.markGlyphs(marks);
      const size = Math.max(10, Math.round((token.w ?? 100) * 0.16));
      const key = glyphs.length ? `${glyphs.join("\u0001")}|${marks.mine ? 1 : 0}|${size}` : "";
      if (key && key === token.__lkMarksKey && alive(token.__lkMarks)) return;
      clear(key);
      if (!glyphs.length) return;
      const box = new PIXI.Container();
      box.name = "lk-marks";
      const style = new PIXI.TextStyle({ fontFamily: "sans-serif", fontSize: size, fill: marks.mine ? "#d4b25f" : "#f1e6cf", stroke: "#000000", strokeThickness: Math.max(2, Math.round(size / 5)) });
      let x = 3;
      for (const g of glyphs) { const text = new PIXI.Text(g, style); text.x = x; text.y = 2; box.addChild(text); x += text.width + 3; }
      token.addChild(box);
      token.__lkMarks = box;
      token.__lkMarksKey = key;
    } catch (err) { warn("token marks", err); }
  };

  /** Every token on the canvas, drawn again (the record or a fight changed). */
  // 1.82.1: whose characters are mine is asked once for them all, not once a token.
  L.refreshTokenMarks = () => {
    marksRecord = null;
    myKeys = myCharacterKeys();
    try { for (const token of globalThis.canvas?.tokens?.placeables ?? []) L.drawTokenMarks(token); } finally { myKeys = null; }
  };

  // ---- 0.132.0 (lore on the map): small gold pins on the scene for what the party knows, grey ones for
  // the GM alone; resting the pointer on one shows a card of what is known. A person's pin rides on its token. ----
  const PIN_GOLD = 0xd4b25f, PIN_GREY = 0x8f887c, PIN_EDGE = 0x15110f;
  let pinLayer = null, pinsDrawn = [], pinCard = null, pinCardKey = null, overPinCard = false, pinHideTimer = null, pinRedrawTimer = null, placing = false;
  const pinRadius = () => Math.max(8, Math.min(18, Math.round((Number(globalThis.canvas?.grid?.size ?? globalThis.canvas?.dimensions?.size) || 100) * 0.12)));
  const pinView = () => globalThis.canvas?.app?.canvas ?? globalThis.canvas?.app?.view ?? null;
  /** A pointer's place on the scene, in the scene's own units; null with no canvas. */
  const toScene = (ev) => {
    const cv = globalThis.canvas;
    if (!cv?.ready) return null;
    const p = cv.canvasCoordinatesFromClient?.({ x: ev.clientX, y: ev.clientY });
    if (p && Number.isFinite(p.x)) return { x: p.x, y: p.y };
    const box = pinView()?.getBoundingClientRect?.();
    const q = box && cv.stage?.worldTransform?.applyInverse?.({ x: ev.clientX - box.left, y: ev.clientY - box.top });
    return q && Number.isFinite(q.x) ? { x: q.x, y: q.y } : null;
  };
  const faceKeyOfDoc = (doc) => { try { return L.isNpcActor(doc?.actor) ? L.subjectFromToken(doc)?.key ?? null : null; } catch { return null; } };
  /** The token a person's pin stands for: one of that face whose centre is the pin's (a seen one, for a player). */
  const tokenFor = (pin) => {
    const grid = Number(globalThis.canvas?.grid?.size ?? globalThis.canvas?.dimensions?.size) || 100;
    let best = null, bestD = Infinity;
    for (const tk of globalThis.canvas?.tokens?.placeables ?? []) {
      const doc = tk?.document;
      if (!doc || (!game.user?.isGM && doc.hidden) || faceKeyOfDoc(doc) !== pin.key) continue;
      const d = Math.hypot(Number(doc.x) + (Number(doc.width) || 1) * grid / 2 - pin.x, Number(doc.y) + (Number(doc.height) || 1) * grid / 2 - pin.y);
      if (d < bestD) { best = tk; bestD = d; }
    }
    return best;
  };
  // On the token's top right corner, where it moves (its drawn place, so it follows the token as it slides).
  const tokenSpot = (tk, r) => ({ x: Number(tk.x) + (Number(tk.w) || 100) - r * 0.6, y: Number(tk.y) + r * 0.6 });
  // A player sees a person's pin only while they see the token (never through the fog); the GM always.
  const tokenSeen = (tk) => !!game.user?.isGM || (!tk.document?.hidden && (tk.isVisible ?? tk.visible) !== false);
  const pinGraphic = (r, colour) => {
    const g = new PIXI.Graphics();
    g.lineStyle({ width: Math.max(2, r * 0.22), color: PIN_EDGE, alpha: 0.9 });
    g.beginFill(colour, 0.95);
    g.drawCircle(0, 0, r * 0.62);
    g.endFill();
    g.lineStyle(0);
    g.beginFill(PIN_EDGE, 0.85);
    g.drawCircle(0, 0, r * 0.2);
    g.endFill();
    return g;
  };
  const dropPinCard = () => { clearTimeout(pinHideTimer); pinCard?.remove(); pinCard = null; pinCardKey = null; overPinCard = false; };
  const pinCardSoon = () => { clearTimeout(pinHideTimer); pinHideTimer = setTimeout(() => { if (!overPinCard) dropPinCard(); }, 250); };
  const clearPinLayer = () => {
    if (pinLayer) { try { pinLayer.parent?.removeChild(pinLayer); pinLayer.destroy({ children: true }); } catch { /* gone with the canvas */ } }
    pinLayer = null; pinsDrawn = [];
  };
  /**
   * The scene's pins drawn again. Each viewer's pins are only those L.mapPinsNow gives them: L.mapPinsModel with isGM false for
   * a player (known faces only, their own private lines), every face for the GM. Nothing while the canvas is not ready or the
   * person switched them off.
   */
  L.drawMapPins = () => {
    clearTimeout(pinRedrawTimer);
    dropPinCard();
    clearPinLayer();
    try {
      const cv = globalThis.canvas;
      if (!cv?.ready || !cv.interface || !cv.scene || !globalThis.PIXI || L.setting("lorePins") === false) return;
      const pins = L.mapPinsNow?.(cv.scene) ?? [];
      if (!pins.length) return;
      const r = pinRadius();
      const root = new PIXI.Container();
      root.name = "lk-map-pins";
      // Never in the way of a click: the pins are read by the pointer's place (pinHover), not by the canvas's events.
      root.eventMode = "none";
      for (const pin of pins) {
        const g = pinGraphic(r, pin.known ? PIN_GOLD : PIN_GREY);
        const tk = pin.from === "token" ? tokenFor(pin) : null;
        const spot = tk ? tokenSpot(tk, r) : { x: pin.x, y: pin.y };
        g.position.set(spot.x, spot.y);
        g.visible = tk ? tokenSeen(tk) : true;
        root.addChild(g);
        pinsDrawn.push({ pin, g, tokenId: tk?.id ?? null, r });
      }
      // Above the tokens, just under Foundry's own controls (found live: added last but one, the token layer drew over every pin).
      const controls = cv.interface.children.indexOf(cv.controls);
      if (controls >= 0) cv.interface.addChildAt(root, controls); else cv.interface.addChild(root);
      pinLayer = root;
    } catch (err) { warn("map pins", err); }
  };
  const mapPinsSoon = () => { clearTimeout(pinRedrawTimer); pinRedrawTimer = setTimeout(() => L.drawMapPins(), 150); };
  /** A token moved or seen again: its pin goes with it. */
  const followToken = (token) => {
    for (const d of pinsDrawn) {
      if (d.tokenId !== token?.id || d.g.destroyed) continue;
      const spot = tokenSpot(token, d.r);
      d.g.position.set(spot.x, spot.y);
      d.g.visible = tokenSeen(token);
      if (!d.g.visible && pinCardKey === d.pin.key) dropPinCard();
    }
  };
  /** The card near a pin: its name and what the party knows, escaped (L.mapPinCardHtml); the GM's own pin can be taken away. */
  const showPinCard = (d) => {
    clearTimeout(pinHideTimer);
    if (pinCard && pinCardKey === d.pin.key) return;
    dropPinCard();
    const cv = globalThis.canvas;
    const card = globalThis.document.createElement("div");
    card.className = "lk-token-fac-card lk-map-pin-card";
    card.innerHTML = L.mapPinCardHtml(d.pin, { isGM: !!game.user?.isGM, t });
    card.querySelector("[data-lk-pin-remove]")?.addEventListener("click", async (ev) => {
      ev.preventDefault();
      dropPinCard();
      try { await L.removeMapPinNow(d.pin.key, cv?.scene?.id ?? null); } catch (err) { warn("map pin", err); }
    });
    const at = cv?.clientCoordinatesFromCanvas?.({ x: d.g.x + d.r, y: d.g.y - d.r }) ?? { x: 200, y: 200 };
    const W = globalThis.innerWidth ?? 1200, H = globalThis.innerHeight ?? 800;
    card.style.left = `${Math.round(Math.max(4, Math.min(at.x + 6, W - 300)))}px`;
    card.style.top = `${Math.round(Math.max(4, Math.min(at.y, H - 160)))}px`;
    card.addEventListener("mouseenter", () => { overPinCard = true; clearTimeout(pinHideTimer); });
    card.addEventListener("mouseleave", () => { overPinCard = false; pinCardSoon(); });
    globalThis.document.body.appendChild(card);
    const box = card.getBoundingClientRect?.();
    if (box && box.bottom > H - 4) card.style.top = `${Math.round(Math.max(4, H - box.height - 4))}px`;
    pinCard = card; pinCardKey = d.pin.key;
  };
  /** The pointer over the board: the pin under it, if any, shows its card (read by place, a frame at a time). */
  let pinFrame = 0, pinEvent = null;
  const pinHover = (ev) => {
    if (!pinsDrawn.length) { if (pinCard && !overPinCard) pinCardSoon(); return; }
    pinEvent = ev;
    if (pinFrame) return;
    pinFrame = globalThis.requestAnimationFrame?.(() => {
      pinFrame = 0;
      try {
        const p = pinEvent ? toScene(pinEvent) : null;
        const scale = Math.abs(Number(globalThis.canvas?.stage?.scale?.x) || 1);
        const near = p ? L.mapPinAt(pinsDrawn.filter((d) => !d.g.destroyed && d.g.visible).map((d) => ({ x: d.g.x, y: d.g.y, d })), p, Math.max(pinRadius(), 10 / scale)) : null;
        if (near) showPinCard(near.d); else if (pinCard && !overPinCard) pinCardSoon();
      } catch (err) { warn("map pins", err); }
    }) ?? 0;
  };
  const wirePinHover = () => {
    const view = pinView();
    if (!view || view.__lkPins) return;
    view.__lkPins = true;
    view.addEventListener("pointermove", pinHover);
    view.addEventListener("pointerleave", () => { if (pinCard && !overPinCard) pinCardSoon(); });
  };
  // A press anywhere but the card takes it away.
  globalThis.document?.addEventListener?.("pointerdown", (ev) => { if (pinCard && !pinCard.contains(ev.target)) dropPinCard(); }, true);

  /**
   * The GM pins a face on this scene (0.132.0): the next left click on the map puts it there (L.setMapPinNow); Escape or a
   * right click stops. A person with a token on the scene stands at its token all the same.
   */
  L.placeMapPin = (key) => new Promise((resolve) => {
    const cv = globalThis.canvas, view = pinView();
    if (!game.user?.isGM || !cv?.ready || !cv.scene || !view || placing) return resolve(false);
    const e = L.getRecord().subjects?.[key];
    if (!e) return resolve(false);
    const name = e.mask?.realName || e.name, sceneId = cv.scene.id;
    placing = true;
    ui.notifications?.info?.(t("LOREKEEPER.MapPin.ClickMap", { name }));
    const stop = (v) => {
      placing = false;
      view.removeEventListener("pointerdown", onDown, true);
      globalThis.document.removeEventListener("keydown", onKey, true);
      Hooks.off?.("canvasTearDown", torn);
      resolve(v);
    };
    const onKey = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); stop(false); } };
    const onDown = async (ev) => {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (ev.button !== 0) return stop(false);
      const p = toScene(ev);
      if (!p) return stop(false);
      let ok = false;
      try { ok = await L.setMapPinNow(key, p, sceneId); } catch (err) { warn("map pin", err); }
      if (ok) ui.notifications?.info?.(t("LOREKEEPER.MapPin.Done", { name }));
      stop(ok);
    };
    const torn = Hooks.on?.("canvasTearDown", () => stop(false));
    view.addEventListener("pointerdown", onDown, true);
    globalThis.document.addEventListener("keydown", onKey, true);
  });
  /** The GM's Pin a place on the map: which face, then where. */
  L.pinPlaceDialog = async () => {
    if (!game.user?.isGM) return false;
    const cv = globalThis.canvas;
    if (!cv?.ready || !cv.scene) { ui.notifications?.warn?.(t("LOREKEEPER.MapPin.NoScene")); return false; }
    const choices = L.mapPinChoices(L.getRecord(), cv.scene.id);
    if (!choices.length) { ui.notifications?.info?.(t("LOREKEEPER.MapPin.NoFaces")); return false; }
    const key = await foundry.applications.api.DialogV2.prompt({
      window: { title: t("LOREKEEPER.MapPin.Title") },
      content: L.mapPinPickHtml(choices, { t }),
      ok: { label: t("LOREKEEPER.MapPin.Choose"), callback: (ev, button) => button.form.elements.key.value },
      rejectClose: false
    });
    return key ? L.placeMapPin(key) : false;
  };

  // Drawn with the scene, again when the record, a token or a map Note changes; gone with the canvas.
  Hooks.on("canvasReady", () => { wirePinHover(); L.drawMapPins(); });
  Hooks.on("canvasTearDown", () => { dropPinCard(); clearPinLayer(); });
  const onThisScene = (doc) => !!doc && doc.parent?.id === globalThis.canvas?.scene?.id;
  for (const hook of ["createToken", "deleteToken", "createNote", "updateNote", "deleteNote"]) Hooks.on(hook, (doc) => { if (onThisScene(doc)) mapPinsSoon(); });
  Hooks.on("updateToken", (doc, change) => { if (onThisScene(doc) && ["x", "y", "hidden", "width", "height", "actorId", "name", "flags"].some((k) => k in (change ?? {}))) mapPinsSoon(); });
  Hooks.on("refreshToken", (token) => { if (pinsDrawn.length) followToken(token); });
  for (const hook of ["updateSetting", "createSetting"]) Hooks.on(hook, (setting) => { if (setting?.key === `${L.ID}.record`) mapPinsSoon(); });
  // The GM's tool on the Notes bar: Pin a place on the map.
  Hooks.on("getSceneControlButtons", (controls) => {
    const group = controls?.notes;
    if (!group?.tools || !game.user?.isGM) return;
    group.tools["lorekeeper-map-pin"] = { name: "lorekeeper-map-pin", title: "LOREKEEPER.MapPin.Tool", icon: "fa-solid fa-map-pin", order: Object.keys(group.tools).length + 1, button: true, visible: true, onChange: () => { L.pinPlaceDialog().catch((err) => warn("map pin", err)); } };
  });

  // ---- who knows ----
  let instance = null;
  class LorekeeperWhoKnows extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-lorekeeper-whoknows", tag: "div", classes: ["lorekeeper", "lorekeeper-whoknows"],
      window: { title: "LOREKEEPER.WhoKnows.Title", icon: "fa-solid fa-table-cells", resizable: true },
      position: { width: 640, height: 520 },
      actions: { open: LorekeeperWhoKnows.#onOpen }
    };
    static PARTS = { body: { template: "modules/the-lorekeeper/templates/whoknows.hbs" } };

    async _prepareContext() {
      const characters = (game.actors?.contents ?? []).filter((a) => a.type === "character" && a.hasPlayerOwner).map((a) => ({ key: `Actor.${a.id}`, name: a.name }));
      const g = L.whoKnows(L.getRecord(), characters, { t });
      const rows = g.rows.map((r) => ({ ...r, bandLabel: r.band ? t(`LOREKEEPER.Tier.${r.band}`) : "", bandGlyph: L.markGlyphs({ band: r.band, readThisFight: [] })[0] ?? "" }));
      return { characters: g.characters, rows, hasRows: rows.length > 0, span: g.characters.length + 2 };
    }
    static #onOpen(event, target) { const key = target?.dataset?.key; if (key) L.openDossier?.({ key }); }
  }
  L.WhoKnows = LorekeeperWhoKnows;
  L.openWhoKnows = () => { if (!game.user?.isGM) return null; instance ??= new LorekeeperWhoKnows(); instance.render({ force: true }); return instance; };
  L.refreshWhoKnows = () => { if (instance?.rendered) instance.render(); };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/marks-world.js");
