globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The corkboard on screen (0.47.0): pinned cards in a column per place, strings
// from pin to pin over them, tape for factions, stamps for fates, the party's
// suspicions as red yarn, a card on hover and a replay slider. cork-model.js
// decides what a viewer sees; this draws it and carries the edits.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const esc = (s) => L.escape(String(s ?? ""));
  const warn = (what, err) => console.warn(`${L.ID} | ${what}`, err);
  const STAND = { "-2": "#e07870", "-1": "#e0a85a", 0: "#b9a786", 1: "#8fcf9a", 2: "#d4b25f" };
  const boards = new Set();

  // ---- the record's edits: the GM writes; a player's travels by socket ----
  const save = (fn) => L.serial(async () => { await L.saveRecord(fn(L.getRecord())); });
  L.suspectNow = async (a, b, label) => {
    if (game.user?.isGM) return save((r) => L.addSuspicion(r, { a, b, label, by: game.user.id }).record);
    // 0.127.0 (review): a player's string, mark or rubbing out with no GM to keep it is said so, not dropped without a word.
    if (L.noGMHere()) return null;
    try { L.sendToGM({ type: "suspect", a, b, label }); } catch (err) { warn("suspect", err); }
    return null;
  };
  L.unsuspectNow = async (id) => {
    if (game.user?.isGM) return save((r) => L.removeSuspicion(r, id));
    if (L.noGMHere()) return null;
    try { L.sendToGM({ type: "unsuspect", id }); } catch (err) { warn("unsuspect", err); }
    return null;
  };
  // Marks drawn on the board (0.104.0): the GM's kept at once, a player's sent to the GM.
  L.markNow = async (mark) => {
    if (game.user?.isGM) return save((r) => L.addMark(r, mark, { by: game.user.id }).record);
    if (L.noGMHere()) return null;
    try { L.sendToGM({ type: "mark", mark }); } catch (err) { warn("mark", err); }
    return null;
  };
  /** Marks rubbed out: those `ids` (the GM's any, a player's own), else every one of this person's; `all` the GM's Clear every mark. */
  L.unmarkNow = async ({ ids = null, all = false } = {}) => {
    if (game.user?.isGM) return save((r) => L.removeMarks(r, { ids, by: game.user.id, all, any: !!(all || ids) }));
    if (L.noGMHere()) return null;
    try { L.sendToGM({ type: "unmark", ids }); } catch (err) { warn("unmark", err); }
    return null;
  };
  /** The GM's answer on a note that asks (12A); null takes it off. */
  L.answerMarkNow = (id, answer) => (game.user?.isGM ? save((r) => L.answerMark(r, id, answer)) : null);
  /** The GM's word on a suspicion in the threads list (9B): "no", or null for a guess again. */
  L.judgeSuspicionNow = (id, verdict) => (game.user?.isGM ? save((r) => L.judgeSuspicion(r, id, verdict)) : null);
  /** One GM keeps a player's mark: only while players may draw, and beside a card the sender can see. */
  L.onMarkSocket = (data, senderId) => {
    if (!["mark", "unmark"].includes(data?.type) || !senderId || !game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf) || !L.gmHeard(data, senderId)) return;
    if (data.type === "unmark") { save((r) => L.removeMarks(r, { ids: Array.isArray(data.ids) ? data.ids.map(String) : null, by: senderId })).catch((err) => warn("unmark", err)); return; }
    if (!L.boardLookOf(L.setting("boardLook") ?? {}).draw) return;
    const near = data.mark?.near ?? null;
    if (near) {
      const seen = new Set(L.corkModel(L.getRecord(), { isGM: false, viewerId: senderId }).columns.flatMap((c) => c.cards.map((x) => x.key)));
      if (!seen.has(near)) return;
    }
    save((r) => L.addMark(r, data.mark, { by: senderId }).record).catch((err) => warn("mark", err));
  };
  /** One GM answers, the active one; the sender is the socket's own word, never the message's. */
  L.onSuspectSocket = (data, senderId) => {
    if (!["suspect", "unsuspect"].includes(data?.type) || !senderId || !game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf) || !L.gmHeard(data, senderId)) return;
    if (data.type === "unsuspect") {
      const s = (L.getRecord().suspicions ?? []).find((x) => x.id === data.id);
      if (s && s.by === senderId) save((r) => L.removeSuspicion(r, data.id)).catch((err) => warn("unsuspect", err));
      return;
    }
    // Only between two cards the sender can see on their own board.
    const seen = new Set(L.corkModel(L.getRecord(), { isGM: false, viewerId: senderId }).columns.flatMap((c) => c.cards.map((x) => x.key)));
    if (!seen.has(data.a) || !seen.has(data.b)) return;
    save((r) => L.addSuspicion(r, { a: data.a, b: data.b, label: data.label, by: senderId }).record).catch((err) => warn("suspect", err));
  };
  /**
   * A suspicion confirmed: the pair's one tie, then told as every tie is (0.65.0), through the question that shows the exact line
   * first (review: an older tie's words can be a whole book sentence the GM never saw on the board).
   */
  L.confirmSuspicionNow = async (id) => {
    if (!game.user?.isGM) return null;
    const s = (L.getRecord().suspicions ?? []).find((x) => x.id === id);
    if (!s) return null;
    await save((r) => L.confirmSuspicion(r, id));
    if (L.canRevealTie(L.getRecord(), s.a, s.b)) await L.setTieKnownNow(s.a, s.b, true);
    L.refreshWeb?.(); L.refreshCorks?.();
    return true;
  };
  /**
   * Taking a face out of a faction (0.65.0, shared by the dossier and the Factions editor): asked first when it would lose that
   * faction's clues on the face, what players learned of it there, or the head. True to go ahead.
   */
  L.factionLeaveOk = async (key, facId) => {
    const record = L.getRecord(), loss = L.factionMemberLoss(record, key, facId);
    if (!loss.clues && !loss.learned && !loss.head) return true;
    const e = record.subjects?.[key];
    const say = (k, d) => L.escape(t(k, d));
    return !!(await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.FactionsEd.RemoveMember") }, rejectClose: false,
      content: `<p>${say("LOREKEEPER.FactionsEd.RemoveMemberAsk", { name: e?.mask?.realName || e?.name || "" })}${loss.clues ? ` ${say("LOREKEEPER.FactionsEd.LossClues", { n: loss.clues })}` : ""}${loss.learned ? ` ${say("LOREKEEPER.FactionsEd.LossLearned", { n: loss.learned })}` : ""}${loss.head ? ` ${say("LOREKEEPER.FactionsEd.RemoveHeadToo")}` : ""}</p>` }));
  };
  L.setPlaceNow = (key, place) => (game.user?.isGM ? save((r) => L.setPlace(r, key, place)) : null);
  L.setFateNow = (key, fate) => (game.user?.isGM ? save((r) => L.setFate(r, key, fate)) : null);
  L.setFactionsNow = (key, ids) => (game.user?.isGM ? save((r) => L.setFactions(r, key, ids)) : null);
  L.setFactionShownNow = (id, shown) => (game.user?.isGM ? save((r) => L.setFactionShown(r, id, shown)) : null);
  L.removeFactionNow = (id) => (game.user?.isGM ? save((r) => L.removeFaction(r, id)) : null);
  L.addFactionNow = async ({ name, colour, rehearsal = null }) => {
    if (!game.user?.isGM) return null;
    let id = null;
    await save((r) => { const made = L.addFaction(r, { name, colour, rehearsal }); id = made.id; return made.record; });
    return id;
  };

  /** Every open board follows the record. */
  L.refreshCorks = () => { for (const b of boards) { try { b.refresh(); } catch (err) { warn("board", err); } } };

  const TOOL_ICON = { pen: "fa-pen", circle: "fa-circle-notch", arrow: "fa-arrow-right-long", note: "fa-note-sticky" };
  const TOOL_WORDS = { pen: "LOREKEEPER.Board.ToolOf.pen", circle: "LOREKEEPER.Board.ToolOf.circle", arrow: "LOREKEEPER.Board.ToolOf.arrow", note: "LOREKEEPER.Board.ToolOf.note" };
  const userName = (id) => game.users?.get?.(id)?.name ?? "";

  /** The look on a board or a preview: its preset and paper, the GM's images and pieces as style variables. */
  const route = (p) => (/^(https?:)?\/\//i.test(p) || p.startsWith("/") ? p : (foundry.utils.getRoute?.(p) ?? `/${p}`));
  const paintLook = (el, l) => {
    // A path from the file picker is the server's, never the style sheet's (found live: "ui/anvil-bg.png" looked in styles/ui/).
    el.dataset.board = l.preset; el.dataset.paper = l.paper;
    for (const [k, v] of Object.entries(L.boardStyleVars(l, route))) el.style.setProperty(k, v);
    if (!l.hand) el.style.removeProperty("--lk-hand");
    el.classList.toggle("lk-board-own", !!l.image);
    el.classList.toggle("lk-board-tile", !!l.image && !!l.tile);
    el.classList.toggle("lk-paper-own", !!l.paperImage);
    el.classList.toggle("lk-pin-own", !!l.pinImage);
  };
  /** How light an image reads (0 dark to 1 light), from a small copy of it; null when it cannot be read. */
  const lightOf = (path) => new Promise((done) => {
    if (!path) { done(null); return; }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const c = document.createElement("canvas"); c.width = 16; c.height = 16;
        const g = c.getContext("2d"); g.drawImage(img, 0, 0, 16, 16);
        const d = g.getImageData(0, 0, 16, 16).data; let sum = 0;
        for (let i = 0; i < d.length; i += 4) sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
        done(sum / (d.length / 4));
      } catch { done(null); }
    };
    img.onerror = () => done(null);
    img.src = route(path);
  });

  const PACK_WORDS = (id) => `LOREKEEPER.Board.PackOf.${id}`;
  const PACK_ABOUT = (id) => `LOREKEEPER.Board.PackAbout.${id}`;
  const ownPacks = () => L.ownPacksOf(L.setting("boardPacks"));
  /** A small board: its look, two cards, their pins and a string, as the gallery and the maker show it. */
  const previewHtml = (big = false) => `<div class="lk-bl-mini lk-cork${big ? " big" : ""}"><div class="lk-cork-scroll"><div class="lk-cork-board">`
    + `<svg class="lk-cork-strings" viewBox="0 0 200 110" preserveAspectRatio="none"><g class="lk-cork-yarn"><path d="M52 22 Q 100 80 148 52" /></g></svg>`
    + `<article class="lk-cork-card" style="left:12%;top:16%;--stand:#e0a85a"><span class="lk-cork-pin"></span><span class="lk-cork-words"><b>${esc(t("LOREKEEPER.Look.PreviewName"))}</b><span class="lk-cork-hand">${esc(t("LOREKEEPER.Standing.wary"))}</span></span></article>`
    + `<article class="lk-cork-card" style="left:52%;top:46%;--stand:#8fcf9a"><span class="lk-cork-pin"></span><span class="lk-cork-words"><b>${esc(t("LOREKEEPER.Board.PreviewOther"))}</b><span class="lk-cork-hand">${esc(t("LOREKEEPER.Standing.warm"))}</span></span></article>`
    + `</div></div></div>`;

  /**
   * Board look (0.105.0: "all three together"): a gallery of ready-made boards and the GM's own, Make your own from
   * five pieces with the standards for each, and packs shared as files. Players-can-draw and Clear every mark stay here.
   */
  class LorekeeperBoardLook extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = {
      id: "the-lorekeeper-board-look", tag: "div", classes: ["lorekeeper", "lorekeeper-board-look"],
      window: { title: "LOREKEEPER.Board.Look", icon: "fa-solid fa-image", resizable: true },
      position: { width: 760, height: 640 }
    };
    view = "gallery";
    draft = null;
    editing = null;
    confirm = null;
    clearing = false;

    async _renderHTML() {
      const look = L.boardLookOf(L.setting("boardLook") ?? {});
      return this.view === "make" ? this.#makeHtml(look) : this.#galleryHtml(look);
    }
    _replaceHTML(result, content) { content.innerHTML = result; }

    #galleryHtml(look) {
      const own = ownPacks();
      // A look saved before packs (0.104.0) lights the ready-made board it matches.
      const isOn = (p) => (look.pack ? look.pack === p.id : !look.image && !look.paperImage && p.preset === look.preset && p.paper === look.paper && !own.includes(p));
      const tile = (p, mine) => `<div class="lk-bl-tile${isOn(p) ? " on" : ""}" data-pack="${esc(p.id)}">`
        + `<button type="button" class="lk-bl-use" data-lk-bl="use" aria-pressed="${isOn(p)}">${previewHtml()}<b>${esc(mine ? p.name : t(PACK_WORDS(p.id)))}</b><small>${esc(mine ? t("LOREKEEPER.Board.PackYours") : t(PACK_ABOUT(p.id)))}</small></button>`
        + (mine ? `<span class="lk-bl-tile-acts">${this.confirm === p.id
          ? `<button type="button" data-lk-bl="delete-yes">${esc(t("LOREKEEPER.Board.PackDeleteYes"))}</button><button type="button" data-lk-bl="delete-no">${esc(t("LOREKEEPER.Board.Cancel"))}</button>`
          : `<button type="button" data-lk-bl="edit" title="${esc(t("LOREKEEPER.Board.PackEdit"))}"><i class="fa-solid fa-pen"></i></button><button type="button" data-lk-bl="export" title="${esc(t("LOREKEEPER.Board.PackExport"))}"><i class="fa-solid fa-file-export"></i></button><button type="button" data-lk-bl="delete" title="${esc(t("LOREKEEPER.Board.PackDelete"))}"><i class="fa-solid fa-trash-can"></i></button>`}</span>` : "")
        + `</div>`;
      const n = (L.getRecord().marks ?? []).length;
      return `<div class="lk-bl lk-bl-gallery"><p class="lk-muted">${esc(t("LOREKEEPER.Board.GalleryLead"))}</p>`
        + `<div class="lk-bl-grid">${L.BOARD_PACKS.map((p) => tile(p, false)).join("")}${own.map((p) => tile(p, true)).join("")}`
        + `<button type="button" class="lk-bl-tile lk-bl-make" data-lk-bl="make"><i class="fa-solid fa-plus"></i><b>${esc(t("LOREKEEPER.Board.MakeOwn"))}</b><small>${esc(t("LOREKEEPER.Board.MakeOwnHint"))}</small></button></div>`
        + `<div class="lk-bl-foot"><button type="button" data-lk-bl="import"><i class="fa-solid fa-file-import"></i> ${esc(t("LOREKEEPER.Board.PackImport"))}</button><input type="file" accept=".json,application/json" data-lk-bl-file hidden />`
        + `<label class="lk-bl-check"><input type="checkbox" data-lk-bl="draw"${look.draw ? " checked" : ""} /> ${esc(t("LOREKEEPER.Board.PlayersDraw"))}</label>`
        + `<button type="button" class="lk-bl-clear" data-lk-bl="clear"${n ? "" : " disabled"}>${esc(t(this.clearing ? "LOREKEEPER.Board.ClearSure" : "LOREKEEPER.Board.ClearAll", { n }))}</button></div>`
        + this.#standardsHtml() + `</div>`;
    }

    #standardsHtml() {
      const rows = ["Board", "Paper", "Pins", "String", "Hand", "Check", "Share"].map((k) => `<li><b>${esc(t(`LOREKEEPER.Board.StdName.${k}`))}</b> ${esc(t(`LOREKEEPER.Board.Std.${k}`))}</li>`).join("");
      return `<details class="lk-bl-std"><summary>${esc(t("LOREKEEPER.Board.StdTitle"))}</summary><ul>${rows}</ul></details>`;
    }

    #makeHtml(look) {
      const d = this.draft ?? { name: "", ...L.packPieces(look) };
      const opt = (list, on, words) => list.map((v) => `<option value="${esc(v)}"${on === v ? " selected" : ""}>${esc(t(words(v)))}</option>`).join("");
      const file = (name, value) => `<span class="lk-bl-file"><input type="text" name="${name}" value="${esc(value)}" placeholder="${esc(t("LOREKEEPER.Board.ImageNone"))}" /><button type="button" data-lk-bl-browse="${name}" title="${esc(t("LOREKEEPER.Board.Browse"))}"><i class="fa-solid fa-file-image"></i></button></span>`;
      const fonts = ["", ...Object.keys(globalThis.CONFIG?.fontDefinitions ?? {})];
      if (d.hand && !fonts.includes(d.hand)) fonts.push(d.hand);
      const colours = (table, on, words) => `${Object.keys(table).map((k) => `<option value="${k}"${on === k ? " selected" : ""}>${esc(t(words(k)))}</option>`).join("")}${!table[on] ? `<option value="${esc(on)}" selected>${esc(on)}</option>` : ""}`;
      const piece = (k, body) => `<div class="lk-bl-piece"><b>${esc(t(`LOREKEEPER.Board.StdName.${k}`))}</b><div class="lk-bl-piece-in">${body}</div><small>${esc(t(`LOREKEEPER.Board.Std.${k}`))}</small></div>`;
      return `<form class="lk-bl lk-bl-maker"><div class="lk-bl-pieces">`
        + `<label class="lk-bl-name">${esc(t("LOREKEEPER.Board.PackName"))} <input type="text" name="name" maxlength="40" value="${esc(d.name)}" placeholder="${esc(t("LOREKEEPER.Board.PackNameHint"))}" /></label>`
        + piece("Board", `<select name="preset">${opt(L.BOARD_PRESETS, d.preset, (v) => `LOREKEEPER.Board.PresetOf.${v}`)}</select>${file("image", d.image)}<label class="lk-bl-check"><input type="checkbox" name="tile"${d.tile ? " checked" : ""} /> ${esc(t("LOREKEEPER.Board.Tile"))}</label>`)
        + piece("Paper", `<select name="paper">${opt(L.BOARD_PAPERS, d.paper, (v) => `LOREKEEPER.Board.PaperOf.${v}`)}</select>${file("paperImage", d.paperImage)}`)
        + piece("Pins", `<select name="pin">${colours(L.PIN_COLOURS, d.pin, (k) => `LOREKEEPER.Board.PinOf.${k}`)}</select>${file("pinImage", d.pinImage)}`)
        + piece("String", `<select name="string">${colours(L.STRING_COLOURS, d.string, (k) => `LOREKEEPER.Board.StringOf.${k}`)}</select><input type="color" name="stringOwn" value="${esc(L.STRING_COLOURS[d.string] ?? d.string)}" title="${esc(t("LOREKEEPER.Board.StringOwn"))}" />`)
        + piece("Hand", `<select name="hand">${fonts.map((f) => `<option value="${esc(f)}"${d.hand === f ? " selected" : ""}>${esc(f || t("LOREKEEPER.Board.HandDefault"))}</option>`).join("")}</select>`)
        + `</div><div class="lk-bl-side">${previewHtml(true)}<p class="lk-bl-warn" aria-live="polite"></p>`
        + `<div class="lk-bl-acts"><button type="button" data-lk-bl="save"><i class="fa-solid fa-check"></i> ${esc(t(this.editing ? "LOREKEEPER.Board.PackSaveEdit" : "LOREKEEPER.Board.PackSave"))}</button>`
        + `<button type="button" data-lk-bl="back"><i class="fa-solid fa-arrow-left"></i> ${esc(t("LOREKEEPER.Board.Back"))}</button></div>${this.#standardsHtml()}</div></form>`;
    }

    /** The maker's pieces as the form holds them. */
    #read(form) {
      const f = form.elements;
      const string = f.string.value === "__own" ? f.stringOwn.value : f.string.value;
      return { name: f.name.value, preset: f.preset.value, image: f.image.value.trim(), tile: f.tile.checked, paper: f.paper.value, paperImage: f.paperImage.value.trim(),
        pin: f.pin.value, pinImage: f.pinImage.value.trim(), string, hand: f.hand.value };
    }

    /** The preview follows the pieces; the check says when cards may not read. */
    async #preview() {
      const form = this.element?.querySelector(".lk-bl-maker"); if (!form) return;
      const d = L.packPieces(this.#read(form));
      const mini = form.querySelector(".lk-bl-mini");
      paintLook(mini, d);
      const light = L.lookLight(d);
      const [b, p] = await Promise.all([d.image ? lightOf(d.image) : light.boardLight, d.paperImage ? lightOf(d.paperImage) : light.paperLight]);
      const warns = L.lookWarnings({ boardLight: b, paperLight: p });
      const box = form.querySelector(".lk-bl-warn");
      box.classList.toggle("ok", !warns.length);
      box.textContent = warns.length ? warns.map((k) => t(k)).join(" ") : t("LOREKEEPER.Board.ReadsWell");
    }

    async #useLook(pieces, pack) {
      const now = L.boardLookOf(L.setting("boardLook") ?? {});
      await game.settings.set(L.ID, "boardLook", L.boardLookOf({ ...pieces, pack, draw: now.draw }));
    }

    _onRender() {
      const root = this.element; if (!root) return;
      root.querySelectorAll(".lk-bl-tile[data-pack]").forEach((tile) => {
        const p = L.boardPackById(tile.dataset.pack, ownPacks());
        if (p) paintLook(tile.querySelector(".lk-bl-mini"), L.packPieces(p));
      });
      const form = root.querySelector(".lk-bl-maker");
      if (form) {
        form.addEventListener("input", () => this.#preview());
        form.addEventListener("change", (ev) => { if (ev.target.name === "stringOwn") { const sel = form.elements.string; if (![...sel.options].some((o) => o.value === "__own")) sel.add(new Option(t("LOREKEEPER.Board.StringOwn"), "__own")); sel.value = "__own"; } this.#preview(); });
        form.querySelectorAll("[data-lk-bl-browse]").forEach((b) => b.addEventListener("click", () => {
          const input = form.querySelector(`input[name="${b.dataset.lkBlBrowse}"]`);
          new foundry.applications.apps.FilePicker.implementation({ type: "image", current: input.value, callback: (path) => { input.value = path; this.#preview(); } }).browse();
        }));
        this.#preview();
      }
      root.querySelector('input[data-lk-bl="draw"]')?.addEventListener("change", async (ev) => {
        const now = L.boardLookOf(L.setting("boardLook") ?? {});
        await game.settings.set(L.ID, "boardLook", L.boardLookOf({ ...now, draw: ev.target.checked }));
      });
      const fileIn = root.querySelector("[data-lk-bl-file]");
      fileIn?.addEventListener("change", async () => {
        const file = fileIn.files?.[0]; if (!file) return;
        let pack = null;
        try { pack = L.boardPackFromFile(JSON.parse(await file.text())); } catch { pack = null; }
        if (!pack) { ui.notifications?.warn?.(t("LOREKEEPER.Board.PackBadFile")); return; }
        const own = ownPacks();
        if (own.length >= L.PACK_LIMIT) { ui.notifications?.warn?.(t("LOREKEEPER.Board.PackFull", { n: L.PACK_LIMIT })); return; }
        await game.settings.set(L.ID, "boardPacks", [...own, pack]);
        ui.notifications?.info?.(t("LOREKEEPER.Board.PackImported", { name: pack.name }));
      });
      // The window's own element outlives each draw: its one click handler is bound once (found live: a press ran once per redraw).
      if (this.bound) return;
      this.bound = true;
      root.addEventListener("click", async (ev) => {
        const b = ev.target.closest("[data-lk-bl]"); if (!b || b.dataset.lkBl === "draw") return;
        const form = root.querySelector(".lk-bl-maker");
        const id = b.closest("[data-pack]")?.dataset.pack ?? null;
        const own = ownPacks(), pack = id ? L.boardPackById(id, own) : null;
        try {
          switch (b.dataset.lkBl) {
            case "use": if (pack) await this.#useLook(L.packPieces(pack), pack.id); break;
            case "make": this.view = "make"; this.editing = null; this.draft = { ...L.packPieces(L.boardLookOf(L.setting("boardLook") ?? {})), name: "" }; break;
            case "edit": if (pack) { this.view = "make"; this.editing = pack.id; this.draft = { ...pack }; } break;
            case "export": if (pack) foundry.utils.saveDataToFile(JSON.stringify(L.boardPackFile(pack), null, 2), "application/json", `${L.slug(pack.name) || "board"}.lorekeeper-board.json`); return;
            case "delete": this.confirm = id; break;
            case "delete-no": this.confirm = null; break;
            case "delete-yes": this.confirm = null; await game.settings.set(L.ID, "boardPacks", own.filter((p) => p.id !== id)); break;
            case "import": root.querySelector("[data-lk-bl-file]")?.click(); return;
            case "clear":
              if (!this.clearing) { this.clearing = true; break; }
              this.clearing = false; await L.unmarkNow({ all: true }); break;
            case "back": this.view = "gallery"; this.draft = null; this.editing = null; break;
            case "save": {
              const read = this.#read(form);
              const made = L.cleanPack(read, { id: this.editing });
              if (!made) { ui.notifications?.warn?.(t("LOREKEEPER.Board.PackNeedsName")); return; }
              const list = this.editing ? own.map((p) => (p.id === made.id ? made : p)) : [...own, made];
              if (list.length > L.PACK_LIMIT) { ui.notifications?.warn?.(t("LOREKEEPER.Board.PackFull", { n: L.PACK_LIMIT })); return; }
              await game.settings.set(L.ID, "boardPacks", list);
              await this.#useLook(L.packPieces(made), made.id);
              this.view = "gallery"; this.draft = null; this.editing = null; break;
            }
            default: return;
          }
        } catch (err) { warn("board look", err); }
        this.render();
      });
    }
  }
  let lookWindow = null;
  L.openBoardLook = async () => {
    if (!game.user?.isGM) return null;
    lookWindow ??= new LorekeeperBoardLook();
    lookWindow.render({ force: true });
    return lookWindow;
  };
  /** The window follows the packs and the look when they change. */
  L.refreshBoardLook = () => { if (lookWindow?.rendered && lookWindow.view === "gallery") lookWindow.render(); };
  const FATE_ICON = { dead: "fa-skull", missing: "fa-question", imprisoned: "fa-lock", gone: "fa-person-walking-arrow-right" };

  class CorkBoard {
    layers = { factions: true, fates: true, suspicions: true };
    tool = null;
    colour = L.MARK_COLOURS[0];
    upTo = null;
    picking = null;
    model = null;
    arrange = "place";
    onlyTonight = false;
    threadsOpen = false;
    story = null;
    /** A player's first visit (0.109.0, 20C): the practice cards' strings and marks, kept on this screen only, and the steps tried. */
    practice = null;

    constructor(host, { onOpen = null } = {}) { this.host = host; this.onOpen = onOpen; }

    mount() {
      boards.add(this);
      this.host.classList.add("lk-cork");
      this.host.classList.toggle("lk-cork-gm", !!game.user?.isGM);
      this.host.innerHTML = `
        <div class="lk-cork-bar">
          <span class="lk-cork-chip on" data-layer="factions">${esc(t("LOREKEEPER.Cork.Factions"))}</span>
          <span class="lk-cork-chip on" data-layer="fates">${esc(t("LOREKEEPER.Cork.Fates"))}</span>
          <span class="lk-cork-chip on" data-layer="suspicions">${esc(t("LOREKEEPER.Cork.Suspicions"))}</span>
          <span class="lk-cork-sep"></span>
          <span class="lk-cork-chip lk-cork-arr on" data-arrange="place">${esc(t("LOREKEEPER.Board.ByPlace"))}</span>
          <span class="lk-cork-chip lk-cork-arr" data-arrange="faction">${esc(t("LOREKEEPER.Board.ByFaction"))}</span>
          <span class="lk-spacer"></span>
          ${game.user?.isGM ? `<button type="button" class="lk-cork-asking" hidden></button>` : ""}
          <button type="button" class="lk-cork-threads-btn" aria-pressed="false"></button>
          <button type="button" class="lk-cork-suspect"><i class="fa-solid fa-link"></i> ${esc(t("LOREKEEPER.Cork.Suspect"))}</button>
          ${game.user?.isGM ? `<button type="button" class="lk-cork-looks"><i class="fa-solid fa-image"></i> ${esc(t("LOREKEEPER.Board.Look"))}</button>` : ""}
        </div>
        <div class="lk-cork-pick" hidden></div>
        <div class="lk-cork-tonight" hidden></div>
        <div class="lk-cork-practice" hidden></div>
        <div class="lk-cork-scroll"><div class="lk-cork-board"><svg class="lk-cork-strings"></svg><div class="lk-cork-cols"></div><svg class="lk-cork-marks"></svg><div class="lk-cork-notes"></div></div></div>
        <div class="lk-cork-belt" role="toolbar" aria-label="${esc(t("LOREKEEPER.Board.Tools"))}"></div>
        <div class="lk-cork-legend"></div>
        <div class="lk-cork-replay"><span>${esc(t("LOREKEEPER.Cork.Replay"))}</span><input type="range" min="0" max="0" value="0" /><b></b></div>
        <div class="lk-cork-hover" hidden></div>
        <aside class="lk-cork-threads" hidden></aside>
        <div class="lk-cork-story" hidden></div>`;
      this.host.querySelectorAll("[data-layer]").forEach((c) => c.addEventListener("click", () => { this.layers[c.dataset.layer] = !this.layers[c.dataset.layer]; c.classList.toggle("on", this.layers[c.dataset.layer]); this.draw(); }));
      this.host.querySelector(".lk-cork-suspect").addEventListener("click", () => this.#startPick());
      // By place or by faction (10D).
      this.host.querySelectorAll("[data-arrange]").forEach((c) => c.addEventListener("click", () => {
        this.arrange = c.dataset.arrange;
        this.host.querySelectorAll("[data-arrange]").forEach((x) => x.classList.toggle("on", x === c));
        this.refresh();
      }));
      this.host.querySelector(".lk-cork-threads-btn").addEventListener("click", () => { this.threadsOpen = !this.threadsOpen; this.#drawThreads(); });
      this.host.querySelector(".lk-cork-asking")?.addEventListener("click", () => { const m = L.marksAsking(L.getRecord())[0]; if (m) this.#answer(m.id); });
      this.#bindThreads();
      this.#bindStory();
      this.host.querySelector(".lk-cork-looks")?.addEventListener("click", () => L.openBoardLook().catch((err) => warn("board look", err)));
      this.#bindDrawing();
      if (!game.user?.isGM && !L.setting("pinboardPracticed")) this.practice = { strings: [], marks: [], tried: new Set((L.setting("pinboardPracticeTried") ?? []).filter((x) => L.practiceSteps().includes(x))), n: 0 };
      // A GM's first visit (0.110.0, 23C): a pretend player's ask in the tray and their string in Threads, on this screen only.
      if (game.user?.isGM && !L.setting("pinboardGmPracticed")) {
        this.practice = { gm: true, strings: [L.gmPracticeString({ t })], marks: [], tried: new Set((L.setting("pinboardGmPracticeTried") ?? []).filter((x) => L.GM_PRACTICE_STEPS.includes(x))), n: 1 };
        L.gmPracticeAsks = [L.gmPracticeAsk(1, { t })];
        L.refreshAskTray();
      }
      this.host.querySelector(".lk-cork-practice").addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-lk-practice]"); if (!b) return;
        if (b.dataset.lkPractice === "another" && this.practice?.gm) { L.gmPracticeAsks = [...(L.gmPracticeAsks ?? []).filter((a) => !a.answer), L.gmPracticeAsk(++this.practice.n, { t })]; L.refreshAskTray(); return; }
        this.#endPractice();
      });
      const slider = this.host.querySelector(".lk-cork-replay input");
      slider.addEventListener("input", () => { const last = Number(slider.max); this.upTo = Number(slider.value) >= last ? null : Number(slider.value); this.refresh(); });
      if (globalThis.ResizeObserver) { this.observer = new ResizeObserver(() => this.#drawStrings()); this.observer.observe(this.host); }
      this.refresh();
    }

    stop() {
      boards.delete(this); this.observer?.disconnect?.();
      // The pretend player's asks leave the tray with the board they came with (23C).
      if (this.practice?.gm && L.gmPracticeAsks?.length) { L.gmPracticeAsks = []; L.refreshAskTray(); }
    }
    /** A step the GM did outside the board, in the tray (23C). */
    practiceDone(step) { if (this.practice?.gm) this.#practiced(step); }

    refresh() {
      if (!this.host?.isConnected) { this.stop(); return; }
      this.model = L.corkModel(L.getRecord(), { isGM: !!game.user?.isGM, viewerId: game.user?.id ?? null, upTo: this.upTo, t, arrange: this.arrange });
      // The practice pair goes first, with its strings (20C); never while replaying.
      if (this.practice && !this.model.replay) { this.model.columns.unshift(L.practiceColumn({ t })); this.model.suspicions = [...(this.model.suspicions ?? []), ...this.practice.strings]; }
      const slider = this.host.querySelector(".lk-cork-replay input");
      const n = this.model.sessions.length;
      slider.max = String(Math.max(n - 1, 0)); slider.disabled = n < 2;
      if (this.upTo === null) slider.value = slider.max;
      const s = this.upTo === null ? null : this.model.sessions[this.upTo];
      this.host.querySelector(".lk-cork-replay b").textContent = s ? s.label : t("LOREKEEPER.Cork.Now");
      this.#applyLook();
      this.draw();
      this.#drawThreads();
      this.#drawAsking();
      this.#drawPractice();
      if (this.story) this.#drawStory();
    }

    /** The practice bar over the board (20C): the step to try now and those tried; gone once finished or skipped. */
    #drawPractice() {
      const bar = this.host.querySelector(".lk-cork-practice");
      if (!bar) return;
      bar.hidden = !this.practice || !!this.model?.replay;
      if (bar.hidden) return;
      bar.innerHTML = this.practice.gm ? L.gmPracticeBarHtml(this.practice.tried, { t }) : L.practiceBarHtml(this.practice.tried, { draw: !!this.look?.draw, t });
    }
    #practiced(action) {
      const step = this.practice?.gm ? (L.GM_PRACTICE_STEPS.includes(action) ? action : null) : L.practiceStepOf(action);
      if (!this.practice || !step || this.practice.tried.has(step)) return;
      this.practice.tried.add(step);
      // Kept on this screen (0.109.1): closing the board halfway no longer starts the practice over.
      game.settings.set(L.ID, this.practice.gm ? "pinboardGmPracticeTried" : "pinboardPracticeTried", [...this.practice.tried]).catch((err) => warn("practice", err));
      this.#drawPractice();
    }
    /** Skipped or finished: the practice cards leave and never come back on this screen. */
    #endPractice() {
      const gm = !!this.practice?.gm;
      this.practice = null;
      game.settings.set(L.ID, gm ? "pinboardGmPracticed" : "pinboardPracticed", true).catch((err) => warn("practice", err));
      if (gm) { L.gmPracticeAsks = []; L.refreshAskTray(); }
      if (this.story && L.isPracticeKey(this.story)) { this.story = null; this.host.querySelector(".lk-cork-story").hidden = true; }
      this.refresh();
    }

    /** The GM's board and paper (0.104.0, 8A): a preset, or an image of their own, on the host for the style sheet to read. */
    #applyLook() {
      const l = L.boardLookOf(L.setting("boardLook") ?? {});
      this.look = l;
      paintLook(this.host, l);
      if (!l.draw && !game.user?.isGM && this.tool) this.tool = null;
      this.#drawBelt();
    }

    /** The tool belt (8A): pointer, pen, circle, arrow, sticky note, rub out; the colours; rub out all mine. Players' only while the GM lets them draw. */
    #drawBelt() {
      const belt = this.host.querySelector(".lk-cork-belt");
      if (!belt) return;
      const can = !!game.user?.isGM || this.look?.draw !== false;
      belt.hidden = !can;
      if (!can) return;
      const tool = (id, icon, words) => `<button type="button" class="lk-belt-tool${this.tool === id ? " on" : ""}" data-lk-tool="${id}" aria-pressed="${this.tool === id}" title="${esc(t(words))}" aria-label="${esc(t(words))}"><i class="fa-solid ${icon}"></i></button>`;
      belt.innerHTML = tool("", "fa-arrow-pointer", "LOREKEEPER.Board.Pointer") + L.MARK_TOOLS.map((id) => tool(id, TOOL_ICON[id], TOOL_WORDS[id])).join("") + tool("string", "fa-route", "LOREKEEPER.Board.ToolString") + tool("erase", "fa-eraser", "LOREKEEPER.Board.Erase")
        + `<span class="lk-belt-colours">${L.MARK_COLOURS.map((c) => `<button type="button" class="lk-belt-colour${this.colour === c ? " on" : ""}" data-lk-colour="${c}" style="background:${c}" aria-label="${esc(c)}" aria-pressed="${this.colour === c}"></button>`).join("")}</span>`
        + `<button type="button" class="lk-belt-tool" data-lk-clear-mine title="${esc(t("LOREKEEPER.Board.ClearMine"))}" aria-label="${esc(t("LOREKEEPER.Board.ClearMine"))}"><i class="fa-solid fa-trash-can"></i></button>`;
      this.host.classList.toggle("lk-cork-drawing", !!this.tool && this.tool !== "erase");
      this.host.classList.toggle("lk-cork-erasing", this.tool === "erase");
    }

    /** Drawing on the board: the belt's buttons, then a stroke from press to release, kept beside the nearest card. */
    #bindDrawing() {
      const belt = this.host.querySelector(".lk-cork-belt"), board = this.host.querySelector(".lk-cork-board"), svg = this.host.querySelector(".lk-cork-marks");
      belt.addEventListener("click", (ev) => {
        const b = ev.target.closest("button"); if (!b) return;
        if (b.dataset.lkColour) { this.colour = b.dataset.lkColour; return this.#drawBelt(); }
        if (b.hasAttribute("data-lk-clear-mine")) { L.unmarkNow({}).catch((err) => warn("rub out", err)); return null; }
        if (b.dataset.lkTool !== undefined) { this.tool = b.dataset.lkTool || null; if (this.picking) this.#endPick(); return this.#drawBelt(); }
        return null;
      });
      const at = (ev) => { const r = board.getBoundingClientRect(); return [Math.round(ev.clientX - r.left), Math.round(ev.clientY - r.top)]; };
      let stroke = null;
      // The string (9B): pressed on one card, let go on another, the yarn follows the pointer between.
      const cardAt = (ev) => document.elementsFromPoint(ev.clientX, ev.clientY).map((el) => el.closest?.(".lk-cork-card[data-key]:not(.ghost)")).find(Boolean)?.dataset.key ?? null;
      let yarn = null;
      svg.addEventListener("pointerdown", (ev) => {
        if (!this.tool || this.tool === "erase" || ev.button !== 0) return;
        ev.preventDefault();
        if (this.tool === "note") { this.#placeNote(at(ev)); return; }
        if (this.tool === "string") {
          const a = cardAt(ev); if (!a) return;
          yarn = { a, from: this.#pinOf(a) }; svg.setPointerCapture?.(ev.pointerId); return;
        }
        stroke = { tool: this.tool, colour: this.colour, pts: [at(ev)] };
        svg.setPointerCapture?.(ev.pointerId);
      });
      svg.addEventListener("pointermove", (ev) => {
        if (yarn?.from) {
          const [x, y] = at(ev);
          let live = svg.querySelector(".lk-mark-live");
          if (!live) { live = document.createElementNS("http://www.w3.org/2000/svg", "g"); live.setAttribute("class", "lk-mark-live lk-cork-yarn"); svg.appendChild(live); }
          live.innerHTML = `<path d="M${yarn.from.x} ${yarn.from.y} Q ${(yarn.from.x + x) / 2} ${Math.max(yarn.from.y, y) + 30} ${x} ${y}" />`;
          return;
        }
        if (!stroke) return;
        const p = at(ev), last = stroke.pts[stroke.pts.length - 1];
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 3) return;
        stroke.pts.push(p);
        let live = svg.querySelector(".lk-mark-live");
        if (!live) { live = document.createElementNS("http://www.w3.org/2000/svg", "g"); live.setAttribute("class", "lk-mark-live"); svg.appendChild(live); }
        live.innerHTML = this.#markSvg({ ...stroke, id: "live" }, { x: 0, y: 0 });
      });
      const finish = () => {
        const s = stroke; stroke = null;
        svg.querySelector(".lk-mark-live")?.remove();
        if (!s || s.pts.length < 2) return;
        this.#keep(s);
      };
      svg.addEventListener("pointerup", (ev) => {
        if (!yarn) return finish();
        const a = yarn.a, b = cardAt(ev); yarn = null;
        svg.querySelector(".lk-mark-live")?.remove();
        if (b && b !== a) this.#askSuspicion(a, b).catch((err) => warn("suspect", err));
        return null;
      });
      svg.addEventListener("pointercancel", () => { stroke = null; yarn = null; svg.querySelector(".lk-mark-live")?.remove(); });
      // Rubbing out: a press on a mark (the GM's any, a player's own).
      const rub = (ev) => {
        if (this.tool !== "erase") return;
        const el = ev.target.closest("[data-mark]"); if (!el) return;
        if (this.practice && el.dataset.mark.startsWith("lkp-")) { this.practice.marks = this.practice.marks.filter((x) => x.id !== el.dataset.mark); this.#drawMarks(); return; }
        const m = (L.getRecord().marks ?? []).find((x) => x.id === el.dataset.mark);
        if (m && (game.user?.isGM || m.by === game.user?.id)) L.unmarkNow({ ids: [m.id] }).catch((err) => warn("rub out", err));
      };
      svg.addEventListener("click", rub);
      // A note that asks: the GM answers it with a press (12A).
      this.host.querySelector(".lk-cork-notes").addEventListener("click", (ev) => {
        if (this.tool === "erase") return rub(ev);
        const el = ev.target.closest(".lk-cork-note.asking[data-mark]");
        if (el && game.user?.isGM && !this.tool) this.#answer(el.dataset.mark);
        return null;
      });
    }

    /** Every card's pin on the board, by key. */
    #pins() {
      const pins = new Map();
      for (const el of this.host.querySelectorAll(".lk-cork-card[data-key]")) { const p = this.#pinOf(el.dataset.key); if (p) pins.set(el.dataset.key, p); }
      return pins;
    }

    /** A stroke kept: measured from the nearest card's pin when there is one near, so it moves with that card. */
    #keep(s) {
      const pins = this.#pins();
      // While practicing, a practice card in reach wins over a real one nearer (found live: a note under Maren went to the card below).
      const practicePins = this.practice ? new Map([...pins].filter(([k]) => L.isPracticeKey(k))) : null;
      const near = (practicePins?.size ? L.markNear(s.pts, practicePins) : null) ?? L.markNear(s.pts, pins);
      const o = near ? pins.get(near) : { x: 0, y: 0 };
      this.#practiced(s.tool);
      if (this.practice && L.isPracticeKey(near)) {
        this.practice.marks.push({ id: `lkp-${++this.practice.n}`, tool: s.tool, colour: s.colour, text: s.text ?? "", ask: false, near, by: game.user?.id ?? null, at: new Date().toISOString(), pts: s.pts.map(([x, y]) => [x - o.x, y - o.y]) });
        this.#drawMarks(); return;
      }
      L.markNow({ tool: s.tool, colour: s.colour, text: s.text ?? "", ask: !!s.ask, near, pts: s.pts.map(([x, y]) => [x - o.x, y - o.y]) }).catch((err) => warn("mark", err));
    }

    async #placeNote(p) {
      // No GM to keep a real note: said before anything is typed (0.127.0, review); a practice note needs none.
      if (!this.practice && L.noGMHere()) return;
      // A player may ask the GM whether it is right (12A); the GM's own notes are the GM's answers already.
      const ask = game.user?.isGM ? "" : `<label class="lk-bl-check"><input type="checkbox" name="ask" /> ${esc(t("LOREKEEPER.Board.AskGM"))}</label>`;
      const read = await foundry.applications.api.DialogV2.prompt({
        window: { title: t("LOREKEEPER.Board.ToolOf.note") },
        content: `<p>${esc(t("LOREKEEPER.Board.NoteAsk"))}</p><input type="text" name="text" maxlength="${L.MARK_LIMITS.text}" autofocus />${ask}`,
        ok: { label: t("LOREKEEPER.Board.Pin"), callback: (ev, button) => ({ text: button.form.elements.text.value, ask: !!button.form.elements.ask?.checked }) },
        rejectClose: false
      });
      const text = String(read?.text ?? "").trim();
      if (text) this.#keep({ tool: "note", colour: this.colour, text, ask: read.ask, pts: [p] });
    }

    /** The GM's answer to a note that asks: Right, Wrong, Warmer or Not yet, stamped on it for everyone. */
    async #answer(id) {
      const m = (L.getRecord().marks ?? []).find((x) => x.id === id && x.ask);
      if (!m || !game.user?.isGM) return;
      const buttons = L.MARK_ANSWERS.map((a) => ({ action: a, label: t(`LOREKEEPER.Board.AnswerOf.${a}`), default: a === "right" }));
      if (m.answer) buttons.push({ action: "clear", label: t("LOREKEEPER.Board.AnswerClear") });
      const pick = await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.Board.AnswerTitle", { name: userName(m.by) }) }, position: { width: 420 },
        content: `<p class="lk-cork-askline">“${esc(m.text)}”</p>`, buttons, rejectClose: false });
      if (pick === "clear") await L.answerMarkNow(id, null);
      else if (L.MARK_ANSWERS.includes(pick)) await L.answerMarkNow(id, pick);
    }

    /**
     * Tonight (0.106.0): a strip over the board counting what changed since this session began, and Show
     * only tonight, which fades every card and mark the night did not touch. Gone while replaying or before any session.
     */
    #drawTonight() {
      const strip = this.host.querySelector(".lk-cork-tonight");
      if (!strip || !this.model) return;
      const m = this.model.replay ? null : L.tonightModel(L.getRecord(), this.model, { since: L.lastSessionSince?.() ?? null });
      this.tonight = m;
      strip.hidden = !m;
      this.host.classList.toggle("lk-cork-only-tonight", !!m && this.onlyTonight);
      for (const el of this.host.querySelectorAll(".lk-cork-card[data-key]")) el.classList.toggle("lk-untouched", !!m && this.onlyTonight && !m.touched.has(el.dataset.key));
      if (!m) return;
      const bits = [m.faces ? t(m.faces === 1 ? "LOREKEEPER.Board.TonightFace" : "LOREKEEPER.Board.TonightFaces", { n: m.faces }) : "",
        m.strings ? t(m.strings === 1 ? "LOREKEEPER.Board.TonightString" : "LOREKEEPER.Board.TonightStrings", { n: m.strings }) : "",
        m.ties ? t(m.ties === 1 ? "LOREKEEPER.Board.TonightTie" : "LOREKEEPER.Board.TonightTies", { n: m.ties }) : "",
        m.answered ? t(m.answered === 1 ? "LOREKEEPER.Board.TonightAnsweredOne" : "LOREKEEPER.Board.TonightAnswered", { n: m.answered }) : "",
        m.asking ? t("LOREKEEPER.Board.Asking", { n: m.asking }) : ""].filter(Boolean);
      strip.innerHTML = `<b>${esc(t("LOREKEEPER.Board.Tonight"))}</b>${bits.length ? bits.map((b) => `<span>${esc(b)}</span>`).join("") : `<span class="lk-muted">${esc(t("LOREKEEPER.Board.TonightNothing"))}</span>`}`
        + `<button type="button" data-lk-tonight aria-pressed="${this.onlyTonight}" class="${this.onlyTonight ? "on" : ""}">${esc(t("LOREKEEPER.Board.TonightOnly"))}</button>`;
      strip.querySelector("[data-lk-tonight]").addEventListener("click", () => { this.onlyTonight = !this.onlyTonight; this.#drawTonight(); this.#drawMarks(); });
    }

    /** The GM's chip of notes still asking. */
    #drawAsking() {
      const chip = this.host.querySelector(".lk-cork-asking");
      if (!chip) return;
      const n = L.marksAsking(L.getRecord()).length;
      chip.hidden = !n;
      chip.innerHTML = `<i class="fa-solid fa-circle-question"></i> ${esc(t("LOREKEEPER.Board.Asking", { n }))}`;
    }

    /** One mark as SVG at `o` (its card's pin, or the board's corner). */
    #markSvg(m, o) {
      const P = m.pts.map(([x, y]) => [x + o.x, y + o.y]);
      const who = m.by ? esc(t("LOREKEEPER.Board.By", { name: userName(m.by) })) : "";
      const attrs = `class="lk-mark" data-mark="${esc(m.id)}" stroke="${esc(m.colour)}"`;
      if (m.tool === "pen") return `<path ${attrs} d="M${P.map((p) => p.join(" ")).join(" L")}"><title>${who}</title></path>`;
      const [a, b] = [P[0], P[P.length - 1]];
      if (m.tool === "circle") return `<ellipse ${attrs} cx="${(a[0] + b[0]) / 2}" cy="${(a[1] + b[1]) / 2}" rx="${Math.max(6, Math.abs(b[0] - a[0]) / 2)}" ry="${Math.max(6, Math.abs(b[1] - a[1]) / 2)}"><title>${who}</title></ellipse>`;
      if (m.tool === "arrow") {
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), h = 12;
        const l = [b[0] - h * Math.cos(ang - 0.45), b[1] - h * Math.sin(ang - 0.45)], r = [b[0] - h * Math.cos(ang + 0.45), b[1] - h * Math.sin(ang + 0.45)];
        return `<path ${attrs} d="M${a.join(" ")} L${b.join(" ")} M${l.join(" ")} L${b.join(" ")} L${r.join(" ")}"><title>${who}</title></path>`;
      }
      return "";
    }

    /** The marks this viewer sees, drawn over the cards; notes as paper slips. */
    #drawMarks() {
      const svg = this.host.querySelector(".lk-cork-marks"), notes = this.host.querySelector(".lk-cork-notes"), board = this.host.querySelector(".lk-cork-board");
      if (!svg || !notes || !board) return;
      svg.setAttribute("width", board.scrollWidth); svg.setAttribute("height", board.scrollHeight);
      const pins = this.#pins();
      let html = "", slips = "";
      for (const m of [...L.marksSeen(L.getRecord(), new Set(pins.keys())), ...(this.practice?.marks ?? [])]) {
        const o = m.near ? pins.get(m.near) : { x: 0, y: 0 };
        if (!o || (this.model?.replay && !this.model.inSpan(m.at))) continue;
        if (this.onlyTonight && this.tonight && (Date.parse(m.at ?? "") || 0) < this.tonight.since) continue;
        if (m.tool === "note") {
          const [x, y] = [m.pts[0][0] + o.x, m.pts[0][1] + o.y];
          const who = m.by ? esc(m.ask ? t("LOREKEEPER.Board.AsksGM", { name: userName(m.by) }) : userName(m.by)) : "";
          const stamp = m.answer ? `<span class="lk-cork-ans ans-${esc(m.answer)}">${esc(t(`LOREKEEPER.Board.AnswerOf.${m.answer}`))}</span>` : "";
          slips += `<div class="lk-cork-note${m.ask ? " asking" : ""}${m.answer ? " answered" : ""}" data-mark="${esc(m.id)}" style="left:${x}px;top:${y}px;--mark:${esc(m.colour)}">${esc(m.text)}${who ? `<small>${who}</small>` : ""}${stamp}</div>`;
        } else html += this.#markSvg(m, o);
      }
      const live = svg.querySelector(".lk-mark-live");
      svg.innerHTML = html;
      if (live) svg.appendChild(live);
      notes.innerHTML = slips;
    }

    draw() {
      const m = this.model; if (!m) return;
      const isGM = !!game.user?.isGM;
      const cols = this.host.querySelector(".lk-cork-cols");
      cols.innerHTML = m.columns.length ? m.columns.map((c, i) => `
        <section class="lk-cork-col">
          <h3 class="lk-cork-place${c.colour ? ` lk-ink-${L.factionInk(c.colour)}` : ""}" style="--tilt:${i % 2 ? 1 : -1}deg${c.colour ? `;--fac:${esc(c.colour)}` : ""}">${esc(c.place)}</h3>
          ${c.cards.map((card, j) => this.#cardHtml(card, (i + j) % 3 - 1)).join("")}
        </section>`).join("") : `<p class="lk-cork-empty">${esc(t("LOREKEEPER.Web.Empty"))}</p>`;
      cols.querySelectorAll(".lk-cork-card:not(.ghost)").forEach((el) => {
        const key = el.dataset.key;
        el.addEventListener("click", () => this.#pickOrOpen(key));
        el.addEventListener("mouseenter", () => this.#hover(key, el));
        el.addEventListener("mouseleave", () => { this.host.querySelector(".lk-cork-hover").hidden = true; });
      });
      this.#drawLegend();
      this.#drawTonight();
      // Strings after the cards have their places: on the next paint, and on a timer for a tab that is not painting.
      requestAnimationFrame(() => this.#drawStrings());
      setTimeout(() => this.#drawStrings(), 120);
    }

    /** The key: factions (the GM shows, hides or removes each here, a removal asked first in place), then the threads. */
    #drawLegend() {
      const m = this.model; if (!m) return;
      const isGM = !!game.user?.isGM;
      if (this.confirmFaction && !m.factions.some((f) => f.id === this.confirmFaction)) this.confirmFaction = null;
      const legend = this.host.querySelector(".lk-cork-legend");
      legend.innerHTML = L.corkLegendHtml({ factions: m.factions, isGM, layers: this.layers, t, confirm: this.confirmFaction ?? null });
      const idOf = (a) => a.closest("[data-id]")?.dataset.id;
      // The hood and the red eye (0.58.0).
      legend.querySelectorAll(".lk-cork-fac-page").forEach((a) => a.addEventListener("click", () => L.openFactionPage?.(idOf(a))));
      legend.querySelectorAll(".lk-cork-fac-hood").forEach((a) => a.addEventListener("click", () => { const id = idOf(a); L.toggleFactionRevealNow(id, "hood")?.catch?.((err) => warn("reveal faction", err)); }));
      legend.querySelectorAll(".lk-cork-fac-eye").forEach((a) => a.addEventListener("click", () => { const id = idOf(a); L.toggleFactionRevealNow(id, "everyone")?.catch?.((err) => warn("show everyone", err)); }));
      legend.querySelectorAll(".lk-cork-fac-remove").forEach((a) => a.addEventListener("click", () => { this.confirmFaction = idOf(a); this.#drawLegend(); }));
      legend.querySelectorAll(".lk-cork-fac-no").forEach((a) => a.addEventListener("click", () => { this.confirmFaction = null; this.#drawLegend(); }));
      legend.querySelectorAll(".lk-cork-fac-yes").forEach((a) => a.addEventListener("click", () => { const id = a.dataset.id; this.confirmFaction = null; L.removeFactionNow(id)?.catch?.((err) => warn("remove faction", err)); }));
    }

    #cardHtml(card, tilt) {
      const fate = this.layers.fates && card.fate ? card.fate : null;
      const tape = this.layers.factions ? card.factions.map((f, i) => `<i class="lk-cork-tape" style="background:${esc(f.colour)};--i:${i}" title="${esc(f.name)}"></i>`).join("") : "";
      const img = card.img ? `<img src="${esc(card.img)}" alt="" />` : `<i class="fa-solid fa-user"></i>`;
      // An index card (0.104.0): the standing as its top edge and in a hand, what the party knows as pips.
      const stand = STAND[card.standing] ?? STAND[0];
      const pips = (card.pips ?? []).length ? `<span class="lk-cork-pips">${card.pips.map((p) => `<i class="lk-cork-pip lk-tier-${esc(p.band)}${p.on ? " on" : ""}"></i>`).join("")}</span>` : "";
      return `<article class="lk-cork-card${card.practice ? " practice" : ""}${fate?.kind === "dead" ? " dead" : ""}${this.picking?.a === card.key ? " picked" : ""}${card.ghost ? " ghost" : ""}${card.fresh ? " fresh" : ""}" data-key="${esc(card.key)}" style="--tilt:${tilt}deg;--stand:${stand}"${card.ghost ? ` title="${esc(t("LOREKEEPER.Board.Later"))}"` : ""}>
        ${card.fresh ? `<span class="lk-cork-new">${esc(t("LOREKEEPER.Board.New"))}</span>` : ""}
        <span class="lk-cork-pin"></span>${tape}
        <span class="lk-cork-face" style="border-color:${stand}">${img}</span>
        <span class="lk-cork-words"><b>${esc(card.name)}</b><span class="lk-cork-hand">${esc(card.practice ? card.sub : t(`LOREKEEPER.Standing.${L.standingWord(card.standing)}`))}</span>${pips}</span>
        ${fate ? `<span class="lk-cork-stamp ${esc(fate.kind)}${fate.hidden ? " secret" : ""}"><i class="fa-solid ${FATE_ICON[fate.kind] ?? "fa-circle"}"></i> ${esc(t(`LOREKEEPER.Cork.Fate.${fate.kind}`))}</span>` : ""}
      </article>`;
    }

    /** The threads list (9B): every string the party pulled, the GM's tick, cross or a guess again beside each. */
    #drawThreads() {
      const box = this.host.querySelector(".lk-cork-threads"), btn = this.host.querySelector(".lk-cork-threads-btn");
      if (!box || !btn || !this.model) return;
      const isGM = !!game.user?.isGM;
      const rows = [...(this.practice?.gm ? L.gmPracticeThreadRows(this.practice.strings) : []), ...L.threadsList(L.getRecord(), this.model, { isGM, viewerId: game.user?.id ?? null })];
      const open = rows.filter((r) => r.status === "guess").length;
      btn.innerHTML = `<i class="fa-solid fa-route"></i> ${esc(t("LOREKEEPER.Board.Threads", { n: open }))}`;
      btn.setAttribute("aria-pressed", String(this.threadsOpen));
      btn.classList.toggle("on", this.threadsOpen);
      box.hidden = !this.threadsOpen;
      if (!this.threadsOpen) return;
      const act = (a, icon, words) => `<button type="button" data-lk-th="${a}" title="${esc(t(words))}"><i class="fa-solid ${icon}"></i> ${esc(t(words))}</button>`;
      const row = (r) => {
        const acts = r.status === "guess" ? (isGM ? act("tie", "fa-check", "LOREKEEPER.Board.ThreadTie") + act("no", "fa-xmark", "LOREKEEPER.Board.ThreadNo") : r.mine ? act("remove", "fa-trash-can", "LOREKEEPER.Cork.Remove") : "")
          : r.status === "no" ? (isGM ? act("guess", "fa-rotate-left", "LOREKEEPER.Board.ThreadAgain") + act("remove", "fa-trash-can", "LOREKEEPER.Cork.Remove") : r.mine ? act("remove", "fa-trash-can", "LOREKEEPER.Cork.Remove") : "") : "";
        if (r.practice) return `<li class="lk-th lk-th-${r.status} lk-th-practice" data-id="${esc(r.id)}"><b>${esc(r.aName)} <i class="fa-solid fa-arrows-left-right"></i> ${esc(r.bName)}</b>`
          + `<span class="lk-th-said">“${esc(r.label)}”</span><span class="lk-th-foot">${esc(t("LOREKEEPER.GmPractice.Player"))}${r.status === "guess" ? "" : `<em>${esc(t(`LOREKEEPER.GmPractice.Judged.${r.status}`))}</em>`}</span>`
          + `<span class="lk-th-acts">${r.status === "guess" ? act("tie", "fa-check", "LOREKEEPER.Board.ThreadTie") + act("no", "fa-xmark", "LOREKEEPER.Board.ThreadNo") : act("guess", "fa-rotate-left", "LOREKEEPER.Board.ThreadAgain")}</span></li>`;
        const state = r.status === "tie" ? t(r.told ? "LOREKEEPER.Board.ThreadIsTie" : "LOREKEEPER.Board.ThreadIsTieUntold") : r.status === "no" ? t(isGM ? "LOREKEEPER.Board.ThreadSaidNo" : "LOREKEEPER.Board.ThreadGMNo") : "";
        return `<li class="lk-th lk-th-${r.status}" data-id="${esc(r.id)}"><b>${esc(r.aName)} <i class="fa-solid fa-arrows-left-right"></i> ${esc(r.bName)}</b>`
          + `${r.label ? `<span class="lk-th-said">“${esc(r.label)}”</span>` : ""}<span class="lk-th-foot">${r.by ? esc(userName(r.by)) : ""}${state ? `<em>${esc(state)}</em>` : ""}</span>${acts ? `<span class="lk-th-acts">${acts}</span>` : ""}</li>`;
      };
      box.innerHTML = `<h4>${esc(t("LOREKEEPER.Board.ThreadsTitle"))}</h4>${rows.length ? `<ul>${rows.map(row).join("")}</ul>` : `<p class="lk-muted">${esc(t("LOREKEEPER.Board.ThreadsNone"))}</p>`}`;
    }
    #bindThreads() {
      this.host.querySelector(".lk-cork-threads").addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-lk-th]"); if (!b) return;
        const id = b.closest("[data-id]")?.dataset.id; if (!id) return;
        // The practice string is judged on this screen only (23C).
        const ps = this.practice?.gm ? this.practice.strings.find((x) => x.id === id) : null;
        if (ps) { ps.verdict = b.dataset.lkTh === "guess" ? null : b.dataset.lkTh; if (ps.verdict) this.#practiced("thread"); this.refresh(); return; }
        const go = { tie: () => L.confirmSuspicionNow(id), no: () => L.judgeSuspicionNow(id, "no"), guess: () => L.judgeSuspicionNow(id, null), remove: () => L.unsuspectNow(id) }[b.dataset.lkTh];
        go?.()?.catch?.((err) => warn("thread", err));
      });
    }

    /** A card's story (10F): the card as it stood, and what the party learned of it session by session; the replayed one lit. */
    #drawStory() {
      const box = this.host.querySelector(".lk-cork-story");
      const card = this.model?.columns.flatMap((c) => c.cards).find((c) => c.key === this.story && !c.ghost);
      if (!box || !card) { if (box) box.hidden = true; this.story = null; return; }
      const isGM = !!game.user?.isGM;
      const practice = L.isPracticeKey(card.key);
      const groups = practice ? [{ index: -1, label: t("LOREKEEPER.Practice.StoryLabel"), rows: [{ kind: "band", text: t(L.PRACTICE_CARDS.find((c) => c.key === card.key)?.story ?? "") }] }]
        : L.cardStory(L.getRecord(), card.key, this.model, { isGM, viewerId: game.user?.id ?? null, t, words: L.bandWordsNow?.() ?? null });
      const now = this.upTo;
      const group = (g) => `<li class="lk-story-group${now !== null && g.index === now ? " on" : ""}${now !== null && g.index > now ? " later" : ""}"><b>${esc(g.label)}</b><ul>${g.rows.map((r) => `<li class="lk-story-${esc(r.kind)}">${esc(r.text)}</li>`).join("")}</ul></li>`;
      box.innerHTML = `<div class="lk-story-in"><div class="lk-story-card">${this.#cardHtml(card, 0)}</div>`
        + `<div class="lk-story-list"><h4>${esc(t("LOREKEEPER.Board.StoryTitle"))}</h4>${groups.length ? `<ol>${groups.map(group).join("")}</ol>` : `<p class="lk-muted">${esc(t("LOREKEEPER.Board.StoryNone"))}</p>`}`
        + `${now !== null ? `<p class="lk-muted">${esc(t("LOREKEEPER.Board.StoryAsOf", { session: this.model.sessions[now]?.label ?? "" }))}</p>` : ""}</div>`
        + `<div class="lk-story-acts">${practice ? "" : `<button type="button" data-lk-story="open"><i class="fa-solid fa-book-open"></i> ${esc(t("LOREKEEPER.Board.StoryOpen"))}</button>`}<button type="button" data-lk-story="close"><i class="fa-solid fa-xmark"></i> ${esc(t("LOREKEEPER.Board.StoryClose"))}</button></div></div>`;
      box.hidden = false;
    }
    #bindStory() {
      const box = this.host.querySelector(".lk-cork-story");
      box.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-lk-story]");
        if (!b && ev.target !== box) return;
        const key = this.story;
        this.story = null; box.hidden = true;
        if (b?.dataset.lkStory === "open" && key) this.onOpen?.(key);
      });
    }

    #pinOf(key) {
      const board = this.host.querySelector(".lk-cork-board");
      const el = board?.querySelector(`.lk-cork-card[data-key="${CSS.escape(key)}"] .lk-cork-pin`);
      if (!el) return null;
      const b = board.getBoundingClientRect(), r = el.getBoundingClientRect();
      return { x: r.left - b.left + r.width / 2, y: r.top - b.top + r.height / 2 };
    }

    #drawStrings() {
      const m = this.model; if (!m || !this.host?.isConnected) return;
      const board = this.host.querySelector(".lk-cork-board"), svg = this.host.querySelector(".lk-cork-strings");
      if (!board || !svg) return;
      svg.setAttribute("width", board.scrollWidth); svg.setAttribute("height", board.scrollHeight);
      const sag = (A, B) => `M${A.x} ${A.y} Q ${(A.x + B.x) / 2} ${Math.max(A.y, B.y) + 30 + Math.abs(A.x - B.x) * 0.08} ${B.x} ${B.y}`;
      let html = "";
      for (const s of m.strings) {
        const A = this.#pinOf(s.a), B = this.#pinOf(s.b); if (!A || !B) continue;
        // A bond in its kind's colour, as on the web (0.52.0).
        html += `<path class="lk-cork-string ${s.kind === "bond" ? "tie" : "met"}${s.bond ? ` bond-${esc(s.bond)}` : ""}${s.dashed ? " dashed" : ""}" d="${sag(A, B)}"><title>${esc(s.label || "")}</title></path>`;
      }
      if (this.layers.suspicions) for (const s of m.suspicions) {
        const A = this.#pinOf(s.a), B = this.#pinOf(s.b); if (!A || !B) continue;
        const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2 + 16;
        html += `<g class="lk-cork-yarn${s.verdict === "no" ? " no" : ""}" data-id="${esc(s.id)}"><path d="${sag(A, B)}" /><text x="${mx}" y="${my}">${esc(s.label ? `“${s.label}”` : "?")}</text></g>`;
      }
      svg.innerHTML = html;
      this.#drawMarks();
      svg.querySelectorAll(".lk-cork-yarn").forEach((g) => g.addEventListener("click", () => this.#suspicionMenu(g.dataset.id)));
    }

    #hover(key, el) {
      const card = this.model?.columns.flatMap((c) => c.cards).find((c) => c.key === key);
      const box = this.host.querySelector(".lk-cork-hover");
      if (!card || !box) return;
      const fate = card.fate ? `<div class="lk-cork-hfate">${esc(t(`LOREKEEPER.Cork.Fate.${card.fate.kind}`))}${card.fate.note ? ` · ${esc(card.fate.note)}` : ""}${card.fate.hidden ? ` · ${esc(t("LOREKEEPER.Cork.Secret"))}` : ""}</div>` : "";
      const facs = card.factions.length ? ` · ${card.factions.map((f) => esc(f.name)).join(", ")}` : "";
      const standing = t(`LOREKEEPER.Standing.${L.standingWord(card.standing)}`);
      box.innerHTML = `<b>${esc(card.name)}</b><div class="lk-cork-hsub">${esc(standing)}${facs}</div>${card.quote ? `<div class="lk-cork-hquote">“${esc(card.quote)}”</div>` : ""}
        ${card.count ? `<div>${esc(t(card.count === 1 ? "LOREKEEPER.Web.MetOnce" : "LOREKEEPER.Web.MetTimes", { count: card.count }))}${card.firstPlace ? ` · ${esc(t("LOREKEEPER.Cork.FirstAt", { place: card.firstPlace }))}` : ""}</div>` : ""}${fate}`;
      const h = this.host.getBoundingClientRect(), r = el.getBoundingClientRect();
      box.hidden = false;
      const left = Math.min(r.right - h.left + 8, h.width - box.offsetWidth - 8);
      box.style.left = `${Math.max(8, left)}px`; box.style.top = `${Math.max(8, r.top - h.top)}px`;
    }

    #startPick() {
      this.picking = { a: null };
      const bar = this.host.querySelector(".lk-cork-pick");
      bar.hidden = false; bar.textContent = t("LOREKEEPER.Cork.PickFirst");
      this.host.classList.add("lk-cork-picking");
    }
    #endPick() { this.picking = null; this.host.querySelector(".lk-cork-pick").hidden = true; this.host.classList.remove("lk-cork-picking"); this.draw(); }

    async #pickOrOpen(key) {
      // A card opens its story (10F): what the party learned of it, and when; the full page one press further.
      if (!this.picking) { this.story = key; this.#drawStory(); if (L.isPracticeKey(key)) this.#practiced("open"); return; }
      if (!this.picking.a) { this.picking.a = key; this.host.querySelector(".lk-cork-pick").textContent = t("LOREKEEPER.Cork.PickSecond"); this.draw(); return; }
      const a = this.picking.a;
      if (a === key) { this.#endPick(); return; }
      this.#endPick();
      await this.#askSuspicion(a, key);
    }

    /** What the party suspects links two cards, then pinned as yarn. */
    async #askSuspicion(a, key) {
      // A practice string stays on this screen, and only between the two practice cards (20C).
      const pa = L.isPracticeKey(a), pb = L.isPracticeKey(key);
      if (pa !== pb) { ui.notifications?.info?.(t("LOREKEEPER.Practice.Pair")); return; }
      if (!pa && L.noGMHere()) return;
      const label = await foundry.applications.api.DialogV2.prompt({
        window: { title: t("LOREKEEPER.Cork.Suspect") },
        content: `<p>${esc(t("LOREKEEPER.Cork.SuspectWhy"))}</p><input type="text" name="label" maxlength="80" autofocus />`,
        ok: { label: t("LOREKEEPER.Cork.Pin"), callback: (ev, button) => button.form.elements.label.value },
        rejectClose: false
      });
      if (label === null || label === undefined) return;
      if (pa && this.practice) {
        this.practice.strings.push({ id: `lkp-${++this.practice.n}`, a, b: key, label: String(label).slice(0, 80), by: game.user?.id ?? null });
        this.#practiced("string"); this.refresh(); return;
      }
      await L.suspectNow(a, key, label);
    }

    async #suspicionMenu(id) {
      if (this.practice?.gm && String(id).startsWith("lkp-")) { this.threadsOpen = true; this.#drawThreads(); return; }
      if (this.practice && String(id).startsWith("lkp-")) { this.practice.strings = this.practice.strings.filter((x) => x.id !== id); this.refresh(); return; }
      const s = (L.getRecord().suspicions ?? []).find((x) => x.id === id);
      if (!s) return;
      const isGM = !!game.user?.isGM, mine = s.by === game.user?.id;
      if (!isGM && !mine) return;
      const buttons = [];
      if (isGM) buttons.push({ action: "confirm", label: t("LOREKEEPER.Cork.Confirm"), icon: "fa-solid fa-check" });
      buttons.push({ action: "remove", label: t("LOREKEEPER.Cork.Remove"), icon: "fa-solid fa-xmark" });
      const pick = await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.Cork.Suspicions") }, content: `<p>“${esc(s.label)}”</p>`, buttons, rejectClose: false });
      if (pick === "confirm") await L.confirmSuspicionNow(id);
      if (pick === "remove") await L.unsuspectNow(id);
    }
  }
  L.CorkBoard = CorkBoard;

  // ---- The asking tray (0.109.0): a small tray over the scene, a GM's, while any note asks ----
  L.refreshAskTray = () => {
    const doc = globalThis.document;
    if (!doc) return;
    const had = doc.getElementById("lk-asktray");
    const record = game.user?.isGM && L.setting("askTray") !== false ? L.getRecord() : null;
    const faceName = (k) => { const e = record?.subjects?.[k]; return e ? (e.mask?.realName || e.name) : null; };
    const rows = [...(game.user?.isGM ? L.gmPracticeAsks ?? [] : []), ...(record ? L.askTrayModel(record, { userName, faceName }) : [])];
    if (!rows.length) { had?.remove(); return; }
    let el = had;
    if (!el) {
      el = doc.createElement("section");
      el.id = "lk-asktray"; el.className = "lk-asktray";
      el.setAttribute("aria-label", t("LOREKEEPER.AskTray.Label"));
      el.addEventListener("click", (ev) => {
        const b = ev.target.closest("[data-lk-tray]"); if (!b) return;
        if (b.dataset.lkTray === "fold") { for (const board of boards) board.practiceDone("fold"); }
        if (b.dataset.lkTray === "fold") game.settings.set(L.ID, "askTrayFolded", !L.setting("askTrayFolded")).catch((err) => warn("tray", err));
        else if (b.dataset.lkTray === "practice" && L.MARK_ANSWERS.includes(b.dataset.answer)) {
          const a = (L.gmPracticeAsks ?? []).find((x) => x.id === b.dataset.id);
          if (a) { a.answer = b.dataset.answer; for (const board of boards) board.practiceDone("stamp"); L.refreshAskTray(); }
        }
        else if (b.dataset.lkTray === "answer" && L.MARK_ANSWERS.includes(b.dataset.answer)) { b.disabled = true; L.answerMarkNow(b.dataset.id, b.dataset.answer)?.catch?.((err) => warn("answer", err)); }
      });
      (doc.getElementById("ui-middle") ?? doc.body).appendChild(el);
    }
    el.classList.toggle("folded", !!L.setting("askTrayFolded"));
    el.innerHTML = L.askTrayHtml(rows, { folded: !!L.setting("askTrayFolded"), t });
  };
  Hooks.once("ready", () => { try { L.refreshAskTray(); } catch (err) { warn("tray", err); } });
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/cork.js");
