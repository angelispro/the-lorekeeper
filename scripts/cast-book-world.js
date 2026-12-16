globalThis.Lorekeeper ??= {};

// The cast in the world (1.10.0): the Dramatis Personae's own window (the list a GM scans, one character on a plate with
// tabs, the truth beside what the party knows, several changed at once), the card to play a character from beside their
// token, and tonight's personas settled as the session ends. cast-book.js holds the pure parts.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const warn = (what, err) => console.warn(`${L.ID} | ${what}`, err);
  const subjectOf = (key) => { const e = L.getRecord().subjects?.[key]; return e ? { key, name: e.name ?? "", img: e.img ?? null, kind: e.kind ?? "People" } : null; };
  const typing = (root) => { const a = globalThis.document?.activeElement; return !!a && !!root?.contains?.(a) && a.matches?.("input[type=text], textarea"); };

  // ---- D3A: one clue (or one band) told at the table ----
  /**
   * A clue the GM picked, told aloud (the cast's Tell): marked known for everyone and on The Lore, with no whisper. `i` is its
   * place among the band's clues; -1 tells the whole band, which is all a world that learns band by band can do.
   */
  L.tellClueNow = async (key, band, i = -1, { to = null } = {}) => {
    // 1.11.0: to one player alone (theirs to share), when a player's id is given; else the whole party.
    const one = to && game.users?.get?.(to) && !game.users.get(to).isGM ? game.users.get(to) : null;
    if (!game.user?.isGM || !L.BANDS.includes(band)) return false;
    const subject = L.recordSubject?.(key);
    const entry = L.getRecord().subjects?.[key];
    if (!subject || !entry) return false;
    const { harvested, sourceUuid } = await L.loreFor(subject);
    let texts = null, partial = null, totals = null;
    if (L.clueModeOn() && Number(i) >= 0) {
      const list = L.clueList(harvested), text = list[band]?.[Number(i)];
      if (!text) return false;
      const known = new Set((entry.bands?.[band]?.text ?? []).flatMap((l) => L.clueSentences(l)).map((s) => L.normName(s)));
      if (known.has(L.normName(text)) || (entry.bands?.[band] && !entry.bands[band].partial)) return false;
      const left = list[band].filter((s) => !known.has(L.normName(s)) && L.normName(s) !== L.normName(text)).length;
      texts = { [band]: [text] }; partial = { [band]: left > 0 }; totals = Object.fromEntries(L.BANDS.map((b) => [b, list[b].length]));
    } else {
      const lines = harvested?.[band] ?? [];
      if (!lines.length || entry.bands?.[band]) return false;
      texts = { [band]: [...lines] };
    }
    const stamp = L.stampDate?.() ?? { at: new Date().toISOString(), gameDate: null };
    await L.serial(async () => { await L.saveRecord(L.reveal(L.getRecord(), { subject, texts, by: one ? { userId: one.id, actorName: one.character?.name ?? "" } : { userId: game.user.id, actorName: "" }, at: stamp.at, gameDate: stamp.gameDate, sourceUuid, ...(one ? { privateTo: one.id } : {}), ...(partial ? { partial, totals } : {}), how: "told" })); });
    try { await L.syncSubject?.(L.getRecord(), key); } catch (err) { warn("a clue told", err); }
    // Told to one alone, they hear it by a whisper (the table did not hear it said).
    if (one) { try { await ChatMessage.create({ content: `<div class="lk-whisper"><p class="lk-opener">${L.escape(t("LOREKEEPER.CastBook.ToldYou", { name: entry.name }))}</p><p>${L.escape(texts[band].join(" "))}</p></div>`, speaker: L.speaker(), whisper: [one.id, ...gmIds()], flags: { [L.ID]: { told: true } } }); } catch (err) { warn("a clue told to one", err); } }
    ui.notifications?.info?.(t(one ? "LOREKEEPER.CastBook.ToldOneDone" : "LOREKEEPER.Clue.ToldDone", { band: t(`LOREKEEPER.Tier.${band}`), text: texts[band][0], name: one?.character?.name ?? one?.name ?? "" }));
    L.refreshDossiers?.();
    return true;
  };

  const gmIds = () => (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
  /** The players a Tell may go to alone, by their character's name. */
  L.castPlayers = () => (game.users?.contents ?? []).filter((u) => !u.isGM).map((u) => ({ id: u.id, name: u.character?.name || u.name }));
  /** A clue as a rumour (1.11.0): whispered to every player as something heard; nothing is marked known. */
  L.rumourClueNow = async (key, band, i = -1) => {
    if (!game.user?.isGM || !L.BANDS.includes(band)) return false;
    const subject = L.recordSubject?.(key);
    if (!subject) return false;
    const { harvested } = await L.loreFor(subject);
    const text = Number(i) >= 0 && L.clueModeOn() ? L.clueList(harvested)[band]?.[Number(i)] : (harvested?.[band] ?? []).join(" ");
    const userIds = (game.users?.contents ?? []).filter((u) => !u.isGM).map((u) => u.id);
    if (!text || !userIds.length) { ui.notifications?.info?.(t("LOREKEEPER.CastBook.RumourNoOne")); return false; }
    const ok = await L.handRumourNow({ text, true: false }, { userIds });
    if (ok) ui.notifications?.info?.(t("LOREKEEPER.CastBook.RumourDone", { text }));
    return !!ok;
  };
  /** One correction from the cast: saved only when it changed something, then their Lore page and Dramatis page follow. */
  const castChange = async (key, fn) => {
    const changed = await L.serial(async () => { const before = L.getRecord(); const next = fn(before); if (next === before) return false; await L.saveRecord(next); return true; });
    if (!changed) return false;
    const record = L.getRecord();
    try { await L.syncSubject?.(record, key); } catch (err) { warn("could not write The Lore", err); }
    try { if (L.dramatisPage?.(key)) await L.syncDramatis(record, key); } catch (err) { warn(`could not write the entry for ${key}`, err); }
    L.refreshCard?.(); L.refreshDossiers?.();
    return true;
  };
  /** One clue taken back (1.11.0): a misclick put right without a question; a whole band (no clue named) asks first, as the dossier does. */
  L.takeBackClueNow = async (key, band, text = "") => {
    if (!game.user?.isGM || !L.BANDS.includes(band)) return false;
    if (!String(text).trim() || !L.clueModeOn()) return L.takeBackTierNow(key, band);
    const done = await castChange(key, (r) => L.takeBackClue(r, key, band, text));
    if (done) ui.notifications?.info?.(t("LOREKEEPER.CastBook.TakenBack", { text }));
    return done;
  };
  /** A portrait picked from the picture browser (1.11.0, PA). */
  L.pickFaceImgNow = (key) => new Promise((resolve) => {
    const e = L.getRecord().subjects?.[key];
    if (!game.user?.isGM || !e) return resolve(false);
    const FP = foundry.applications.apps.FilePicker.implementation;
    const current = e.mask?.realImg || e.img || "";
    let picked = false;
    const fp = new FP({ type: "image", current: L.isDefaultArt(current) ? "" : current, callback: async (path) => { picked = true; resolve(await castChange(key, (r) => L.setFaceImg(r, key, path))); } });
    const close = fp.close.bind(fp);
    fp.close = async (...a) => { const r = await close(...a); if (!picked) setTimeout(() => { if (!picked) resolve(false); }, 0); return r; };
    fp.render(true);
  });

  // ---- 1.13.0: more lines ----
  /** Each temper of the line bank in the GM's words: a literal map, so every key is in the language file. */
  const TEMPER_WORDS = { warm: "LOREKEEPER.Lines.Temper.warm", wary: "LOREKEEPER.Lines.Temper.wary", proud: "LOREKEEPER.Lines.Temper.proud", afraid: "LOREKEEPER.Lines.Temper.afraid", gruff: "LOREKEEPER.Lines.Temper.gruff",
    sly: "LOREKEEPER.Lines.Temper.sly", devout: "LOREKEEPER.Lines.Temper.devout", weary: "LOREKEEPER.Lines.Temper.weary", plain: "LOREKEEPER.Lines.Temper.plain" };
  let lineBank = null;
  /** The bank of lines a draft picks from, read once. */
  L.loadLineBank = () => {
    lineBank ??= globalThis.fetch(`modules/${L.ID}/data/line-bank.json`, { cache: "no-store" }).then((r) => { if (!r?.ok) throw new Error("no line bank"); return r.json(); }).catch((err) => { lineBank = null; throw err; });
    return lineBank;
  };
  /** The lines the campaign's book writes for a character that they do not say yet. */
  L.bookLinesFor = (key, book = L.currentProfileBook?.() ?? {}, index = null) => {
    const e = L.getRecord().subjects?.[key];
    if (!e || e.extra) return [];
    // profileFor answers { name, profile } (found live: read as the profile itself, no character had book lines).
    const profile = L.profileFor?.(book, L.allFaceNames(L.unmaskedEntry(e), L.actorsOfFace(key, index ?? L.actorsByFace())))?.profile;
    if (!profile?.lines) return [];
    const have = new Set(L.quotesOf(e).map((q) => L.normName(q)));
    return L.bookLinesOf(profile).filter((x) => !have.has(L.normName(x.text)));
  };
  /** Lines added beside the ones they have; a first line becomes their quote on their page. */
  L.addLinesNow = async (key, lines = []) => {
    if (!game.user?.isGM || !lines.length) return 0;
    const before = L.quotesOf(L.getRecord().subjects?.[key]);
    const done = await castChange(key, (r) => L.addLines(r, key, lines));
    if (!done) return 0;
    const now = L.quotesOf(L.getRecord().subjects?.[key]);
    if (!before.length && now.length) { try { await L.serial(async () => { await L.syncDramatis(L.getRecord(), key, { quote: now[0] }); }); } catch (err) { warn("lines: the quote", err); } }
    return now.length - before.length;
  };
  /** The lines typed in the cast's box: each line's use read from the word in front, the lines saved as they always were. */
  L.setLinesTextNow = async (key, text) => {
    const parsed = L.parseLinesText(text, { t });
    const saved = await L.dramatisSetNow(key, "lines", parsed.map((x) => x.text).join("\n"));
    const uses = await L.serial(async () => { const before = L.getRecord(), next = L.setLineUses(before, key, parsed); if (next === before) return false; await L.saveRecord(next); return true; });
    return saved || uses;
  };
  /** Lines shown before they are kept: tick, change, then Add. `again` (a draft) gives other lines. Returns how many were added. */
  L.reviewLinesNow = async (key, proposals = [], { title = "", note = "", again = null } = {}) => {
    const name = L.getRecord().subjects?.[key]?.mask?.realName || L.getRecord().subjects?.[key]?.name || "";
    const got = await foundry.applications.api.DialogV2.wait({ window: { title: title || t("LOREKEEPER.Lines.ReviewTitle", { name }) }, position: { width: 620 }, classes: ["lk-lines-dialog"], rejectClose: false,
      content: L.linesReviewHtml(proposals, { t, note }),
      buttons: [...(again ? [{ action: "again", label: t("LOREKEEPER.Lines.Again"), icon: "fa-solid fa-dice", callback: () => "again" }] : []),
        { action: "cancel", label: t("LOREKEEPER.Mood.Cancel") },
        ...(proposals.length ? [{ action: "add", label: t("LOREKEEPER.Lines.Add"), default: true, callback: (ev, b) => L.linesReviewPicked(b.form, proposals.length) }] : [])] });
    if (got === "again" && again) return again();
    if (!Array.isArray(got) || !got.length) return 0;
    const n = await L.addLinesNow(key, got);
    ui.notifications?.info?.(t("LOREKEEPER.Lines.Added", { n, name }));
    return n;
  };
  /** Draft lines with no AI at hand: from the bank, by how their profile says they feel and sound. */
  L.draftLinesNow = async (key, again = 0) => {
    const e = L.getRecord().subjects?.[key];
    if (!game.user?.isGM || !e) return 0;
    let bank = null;
    try { bank = await L.loadLineBank(); } catch (err) { warn("line bank", err); ui.notifications?.warn?.(t("LOREKEEPER.Lines.NoBank")); return 0; }
    const d = L.draftLines(L.pageSections?.(key) ?? {}, { bank, seed: key, have: L.quotesOf(e), again });
    return L.reviewLinesNow(key, d.lines, { note: t("LOREKEEPER.Lines.DraftNote", { temper: t(TEMPER_WORDS[d.temper] ?? TEMPER_WORDS.plain) }), again: () => L.draftLinesNow(key, again + 1) });
  };
  /** The book's lines for one character, shown first. */
  L.bookLinesNow = async (key) => { await L.readyProfileBook?.(); return L.reviewLinesNow(key, L.bookLinesFor(key), { note: t("LOREKEEPER.Lines.BookNote", { book: L.packTitle?.(L.campaignNow?.()) ?? "" }) }); };
  /** The book's lines for every character that lacks them, asked once. */
  L.bookLinesAllNow = async () => {
    if (!game.user?.isGM) return 0;
    await L.readyProfileBook?.();
    const book = L.currentProfileBook?.() ?? {}, index = L.actorsByFace();
    const todo = Object.keys(L.getRecord().subjects ?? {}).map((key) => [key, L.bookLinesFor(key, book, index)]).filter(([, lines]) => lines.length);
    if (!todo.length) { ui.notifications?.info?.(t("LOREKEEPER.Lines.BookNone")); return 0; }
    const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Lines.More") }, rejectClose: false, content: `<p>${L.escape(t("LOREKEEPER.Lines.BookAllAsk", { n: todo.length, lines: todo.reduce((n, [, l]) => n + l.length, 0) }))}</p>` });
    if (!yes) return 0;
    let n = 0;
    for (const [key, lines] of todo) { try { n += await L.addLinesNow(key, lines); } catch (err) { warn(`book lines: ${key}`, err); } }
    ui.notifications?.info?.(t("LOREKEEPER.Lines.BookAllDone", { n, who: todo.length }));
    return n;
  };
  /** Lines with your own AI: copy what to ask, paste what it wrote, then the same review. */
  L.aiLinesNow = async (key) => {
    const e = L.getRecord().subjects?.[key];
    if (!game.user?.isGM || !e) return 0;
    const name = e.mask?.realName || e.name;
    const prompt = L.linesAiPrompt({ name, sections: L.pageSections?.(key) ?? {}, lines: L.quotesOf(e), campaign: L.packTitle?.(L.campaignNow?.()) ?? "", t });
    const esc = L.escape;
    const pasted = await foundry.applications.api.DialogV2.wait({ window: { title: t("LOREKEEPER.Lines.Ai.Title", { name }) }, position: { width: 620 }, classes: ["lk-lines-dialog"], rejectClose: false,
      content: `<div class="lk-lines-ai"><p>${esc(t("LOREKEEPER.Lines.Ai.StepCopy"))}</p><textarea name="prompt" rows="7" readonly>${esc(prompt)}</textarea><p><button type="button" data-lk-copy>${esc(t("LOREKEEPER.Lines.Ai.Copy"))}</button></p><p>${esc(t("LOREKEEPER.Lines.Ai.StepPaste"))}</p><textarea name="pasted" rows="7" placeholder="${esc(t("LOREKEEPER.Lines.Ai.PasteHint"))}"></textarea></div>`,
      render: (ev, dlg) => { const root = dlg?.element ?? ev?.target; root?.querySelector?.("[data-lk-copy]")?.addEventListener("click", async (c) => { c.preventDefault(); try { await globalThis.navigator.clipboard.writeText(prompt); ui.notifications?.info?.(t("LOREKEEPER.Lines.Ai.Copied")); } catch { root.querySelector('textarea[name="prompt"]')?.select(); } }); },
      buttons: [{ action: "cancel", label: t("LOREKEEPER.Mood.Cancel") }, { action: "read", label: t("LOREKEEPER.Lines.Ai.Read"), default: true, callback: (ev, b) => String(b.form.elements.pasted?.value ?? "") }] });
    if (typeof pasted !== "string" || !pasted.trim()) return 0;
    const have = new Set(L.quotesOf(e).map((q) => L.normName(q)));
    return L.reviewLinesNow(key, L.parseLinesText(pasted, { t }).filter((x) => !have.has(L.normName(x.text))));
  };

  // ---- D5: several characters changed at once ----
  /** One change to every ticked character it would touch, asked first; each goes through the act a single change uses. */
  L.castBulkNow = async (keys = [], { what = "", value = "" } = {}) => {
    if (!game.user?.isGM) return 0;
    const to = what === "chapter" && value === "__elsewhere" ? "" : value;
    const plan = L.castBulkPlan(L.getRecord(), keys, { what, value: to });
    if (!plan.length) { ui.notifications?.info?.(t("LOREKEEPER.CastBook.Bulk.Nothing")); return 0; }
    const faction = what === "faction" ? (L.getRecord().factions ?? []).find((f) => f.id === to)?.name ?? "" : "";
    const ask = { chapter: t("LOREKEEPER.CastBook.Bulk.AskChapter", { n: plan.length, chapter: to || t("LOREKEEPER.Faces.Elsewhere") }), faction: t("LOREKEEPER.CastBook.Bulk.AskFaction", { n: plan.length, faction }),
      extra: t("LOREKEEPER.CastBook.Bulk.AskExtra", { n: plan.length }), notExtra: t("LOREKEEPER.CastBook.Bulk.AskNotExtra", { n: plan.length }), mask: t("LOREKEEPER.CastBook.Bulk.AskMask", { n: plan.length }) }[what];
    if (!ask) return 0;
    const names = plan.slice(0, 12).map((r) => r.name).join(", ") + (plan.length > 12 ? t("LOREKEEPER.Dossier.AndMore", { n: plan.length - 12 }) : "");
    const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.CastBook.Bulk.Title") }, rejectClose: false, content: `<p>${L.escape(ask)}</p><p class="lk-muted">${L.escape(names)}</p>` });
    if (!yes) return 0;
    let done = 0;
    for (const { key } of plan) {
      const subject = subjectOf(key);
      if (!subject) continue;
      try {
        if (what === "chapter") { await L.setChapterNow(subject, to); await L.serial(async () => { await L.syncDramatis(L.getRecord(), key); }); }
        else if (what === "faction") await L.setFactionsNow(key, [...(L.getRecord().subjects[key]?.factions ?? []), to]);
        else if (what === "extra" || what === "notExtra") await L.setExtra(subject, what === "extra");
        else if (what === "mask") await L.maskFace(subject, {});
        done += 1;
      } catch (err) { warn(`several at once: ${key}`, err); }
    }
    ui.notifications?.info?.(t("LOREKEEPER.CastBook.Bulk.Done", { n: done }));
    L.refreshCard?.();
    return done;
  };

  // ---- D6A: a line said as them, and the card beside their token ----
  /** One chosen line to chat, under the name the players know, from their token when it stands on the scene. */
  L.sayLineAs = async ({ key = null, token = null, line = "", name = "", meet = true } = {}) => {
    const text = String(line ?? "").trim();
    if (!game.user?.isGM || !text) return null;
    const actorId = key?.startsWith?.("Actor.") ? key.slice(6) : null;
    const tokenDoc = token ?? (actorId ? (globalThis.canvas?.scene?.tokens?.contents ?? []).find((tk) => tk.actorId === actorId) ?? null : null);
    const base = tokenDoc ? ChatMessage.getSpeaker({ token: tokenDoc }) : actorId ? ChatMessage.getSpeaker({ actor: game.actors?.get?.(actorId) }) : {};
    return ChatMessage.create({ content: `<p class="lk-say">“${L.escape(text)}”</p>`, speaker: { ...base, alias: name || base.alias || "" },
      // 1.11.0: a line said to try a voice is no meeting: a module flag keeps the speech hook off it.
      ...(meet ? {} : { flags: { [L.ID]: { said: true } } }) });
  };

  let playWin = null;
  const playClass = () => class LorekeeperPlay extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-play", tag: "div", classes: ["lorekeeper", "lorekeeper-play"],
      window: { title: "LOREKEEPER.PlayCard.Title", icon: "fa-solid fa-comment-dots", resizable: true }, position: { width: 380, height: 560 } };
    key = null; token = null; persona = null; model = null;
    /** 1.11.0: the card follows the token picked; a line said counts as meeting them; the lines said tonight, by who said them. */
    follow = true; meet = true; said = new Map(); placed = false;
    #id() { return this.persona ? `Persona.${this.token?.id ?? ""}` : this.key; }
    /** A persona is nobody the record holds: its own little record, as its dossier has it. */
    #build() {
      if (this.persona) {
        const key = `Persona.${this.token?.id ?? ""}`;
        const record = { subjects: { [key]: { name: this.persona.name, img: this.token?.texture?.src ?? this.token?.actor?.img ?? null, kind: "People", quote: this.persona.quote ?? "", met: L.emptyMet(), bands: {}, befell: [] } }, ties: [] };
        return L.playCardModel(record, key, { sections: this.persona.sections ?? {}, t });
      }
      // 1.20.0: the big line the moment wants, lines said tonight left for last, and lines that remember each hero here.
      const record = L.getRecord(), entry = record.subjects?.[this.key];
      const remember = L.rememberLines(entry, L.heroesHere(), { memory: this.token ? L.memoryNow?.(this.token) : null, t, seed: this.key });
      return L.playCardModel(record, this.key, { sections: L.pageSections?.(this.key) ?? {}, t, characters: L.partyCharacters?.() ?? [], use: L.lineMomentNow(this.key, this.token), said: L.saidTonight(this.#id()), remember });
    }
    async _renderHTML() {
      this.model = this.#build();
      return this.model ? L.playCardHtml(this.model, { t, persona: !!this.persona, said: [...L.saidTonight(this.#id())], meet: this.meet, follow: this.follow }) : `<p class="lk-muted">${L.escape(t("LOREKEEPER.PlayCard.Empty"))}</p>`;
    }
    _replaceHTML(result, content, options) {
      const same = content.querySelector(".lk-play")?.dataset?.who === this.#id();
      const at = same ? content.querySelector(".lk-play-scroll")?.scrollTop ?? 0 : 0;
      content.innerHTML = result;
      const card = content.querySelector(".lk-play"), scroll = content.querySelector(".lk-play-scroll");
      if (card) card.dataset.who = this.#id() ?? "";
      if (scroll) scroll.scrollTop = at;
      // 1.31.0: the lines settle in as the window opens or turns to another face, like the other windows (Less motion: still).
      // (The window draws twice as it opens: the rows settle on each draw of its first moment, so the second keeps the motion.)
      if (options?.isFirstRender) this._settleUntil = Date.now() + 900;
      if (!same || Date.now() < (this._settleUntil ?? 0)) L.settleRows?.(content, ".lk-play-opt");
      for (const box of content.querySelectorAll("[data-play-opt]")) box.addEventListener("change", () => { this[box.dataset.playOpt === "follow" ? "follow" : "meet"] = !!box.checked; });
      const go = (action, fn) => { for (const el of content.querySelectorAll(`[data-action="${action}"]`)) el.addEventListener("click", (ev) => { ev.preventDefault(); Promise.resolve(fn(el)).catch((err) => warn("play card", err)); }); };
      // Said under the name the players know: the alias while masked, the persona's own name.
      const shown = () => (this.persona ? this.persona.name : L.getRecord().subjects?.[this.key]?.name ?? this.model?.name ?? "");
      go("playSay", async (el) => {
        const line = this.model?.lines?.[Number(el.dataset.i)] ?? "";
        if (!line) return;
        await L.sayLineAs({ key: this.persona ? null : this.key, token: this.token, line, name: shown(), meet: this.meet });
        L.saidTonight(this.#id()).add(line);
        this.render();
      });
      // The scroller's own top set (found live: scrollIntoView moved nothing inside the window).
      go("playJump", (el) => { const box = content.querySelector(".lk-play-scroll"), sec = content.querySelector(`.lk-play-sec[data-part="${el.dataset.part}"]`); if (box && sec) box.scrollTop = sec.offsetTop - box.offsetTop; });
      go("playDossier", () => (this.persona ? L.openDossier?.({ key: `Persona.${this.token.id}`, persona: this.persona, token: this.token }) : L.openDossier?.({ key: this.key })));
      go("playCast", () => L.openCast({ key: this.key }));
    }
    /** Beside its token, right of it, kept on the screen; left where it is when the token is not on this scene. */
    beside() {
      const obj = this.token?.object ?? null;
      const cv = globalThis.canvas;
      if (!obj || !cv?.ready || this.token.parent?.id !== cv.scene?.id || typeof cv.clientCoordinatesFromCanvas !== "function") return;
      try {
        const p = cv.clientCoordinatesFromCanvas({ x: obj.x + (obj.w ?? 0), y: obj.y });
        const W = globalThis.innerWidth ?? 1200, H = globalThis.innerHeight ?? 800;
        this.setPosition({ left: Math.max(8, Math.min(W - 330, Math.round(p.x) + 14)), top: Math.max(8, Math.min(H - 320, Math.round(p.y))) });
      } catch (err) { warn("play card place", err); }
    }
  };
  /** The card to play a character from: by their key, or by a token (a persona's too). */
  L.openPlayCard = ({ key = null, token = null } = {}) => {
    if (!game.user?.isGM) return null;
    const persona = token ? L.personaOf?.(token) ?? null : null;
    const faceKey = key ?? (persona?.face || (token ? L.subjectFromToken(token)?.key : null));
    const asPersona = !!persona && !persona.face && !key;
    if (!asPersona && !L.getRecord().subjects?.[faceKey]) { ui.notifications?.info?.(t("LOREKEEPER.PlayCard.NoOne")); return null; }
    const actorId = !asPersona && faceKey?.startsWith?.("Actor.") ? faceKey.slice(6) : null;
    playWin ??= new (playClass())();
    playWin.key = asPersona ? null : faceKey;
    playWin.persona = asPersona ? persona : null;
    playWin.token = token ?? (actorId ? (globalThis.canvas?.scene?.tokens?.contents ?? []).find((tk) => tk.actorId === actorId) ?? null : null);
    // Placed beside the token when it opens; after that it stays where the GM put it while it follows their picks.
    const first = !playWin.rendered;
    Promise.resolve(playWin.render({ force: true })).then(() => { if (first) playWin.beside(); }).catch((err) => warn("play card", err));
    return playWin;
  };
  // 1.11.0: the open card follows the NPC token the GM picks, while Follow is ticked.
  Hooks.on("controlToken", (token, controlled) => {
    try {
      if (!controlled || !game.user?.isGM || !playWin?.rendered || !playWin.follow) return;
      const doc = token?.document;
      if (!doc || !L.isNpcActor(doc.actor) || doc.id === playWin.token?.id) return;
      if (!L.personaOf?.(doc) && !L.getRecord().subjects?.[L.subjectFromToken(doc)?.key]) return;
      L.openPlayCard({ token: doc });
    } catch (err) { warn("play card follows", err); }
  });
  /** Play them, on an NPC token's HUD, for the GM: a character of the cast, or a persona. */
  L.hudPlay = (app, html) => {
    if (!game.user?.isGM) return;
    const tokenDoc = app?.object?.document ?? app?.document ?? null;
    if (!L.isNpcActor(tokenDoc?.actor)) return;
    const persona = L.personaOf?.(tokenDoc);
    const key = L.subjectFromToken(tokenDoc)?.key;
    if (!persona && !L.getRecord().subjects?.[key]) return;
    const el = typeof html?.querySelector === "function" ? html : html?.[0];
    const col = el?.querySelector?.(".col.right");
    if (!col || col.querySelector(".lk-hud-play")) return;
    const button = globalThis.document.createElement("button");
    button.type = "button";
    button.className = "control-icon lk-hud-play";
    button.title = t("LOREKEEPER.PlayCard.Hud");
    // Its own icon (1.41.2, the owner): the Faces button beside it on the token is the theatre masks.
    button.innerHTML = '<i class="fa-solid fa-comment-dots"></i>';
    button.addEventListener("click", (ev) => { ev.preventDefault(); L.openPlayCard({ token: tokenDoc }); });
    col.appendChild(button);
  };

  // ---- D7A: tonight's personas ----
  /** The personas to settle as the night ends, read from every scene's tokens. */
  L.tonightPersonasNow = () => {
    const since = Number(L.sagaMarksFrom?.(L.setting("sagaMarks"), null)?.marks?.since) || 0;
    // Who was spoken as since the last session ended: a chat line from their token.
    const spoke = new Set((game.messages?.contents ?? []).filter((m) => m.speaker?.token && Number(m.timestamp ?? 0) >= since).map((m) => m.speaker.token));
    const tokens = (game.scenes?.contents ?? []).flatMap((scene) => (scene.tokens?.contents ?? []).map((tk) => {
      const p = L.personaOf?.(tk);
      const flags = tk.flags?.[L.ID] ?? {};
      return p ? { id: tk.id, uuid: tk.uuid, sceneId: scene.id, scene: L.sceneLabel?.(scene) || scene.name || "", name: p.name, role: p.role, at: p.at, face: p.face ?? null, read: !!(flags.aspectsTold || flags.memory), spoke: spoke.has(tk.id) } : null;
    }).filter(Boolean));
    return L.tonightPersonas(tokens, { since, sceneId: game.scenes?.active?.id ?? null });
  };
  /** Each choice carried out: a kept persona joins the Dramatis Personae with its profile; one let go is its statblock again. */
  L.settlePersonasNow = async (choices = {}) => {
    if (!game.user?.isGM) return { kept: 0, gone: 0 };
    let kept = 0, gone = 0;
    for (const [uuid, what] of Object.entries(choices ?? {})) {
      try {
        const tk = await globalThis.fromUuid(uuid);
        const p = L.personaOf?.(tk);
        if (!tk || !p || p.face) continue;
        if (what === "keep") { if (await L.promotePersona(tk)) kept += 1; }
        else if (what === "go") { await tk.update({ name: tk.actor?.prototypeToken?.name ?? tk.actor?.name ?? tk.name, [`flags.${L.ID}.-=persona`]: null, [`flags.${L.ID}.-=aspectsTold`]: null }); gone += 1; }
      } catch (err) { warn(`tonight's personas: ${uuid}`, err); }
    }
    if (kept || gone) ui.notifications?.info?.(t("LOREKEEPER.PersonaNight.Done", { kept, gone }));
    L.refreshCast?.();
    return { kept, gone };
  };

  // ---- D1A and D2A: the window ----
  let castWin = null;
  const castClass = () => class LorekeeperCast extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-cast", tag: "div", classes: ["lorekeeper", "lorekeeper-cast"],
      window: { title: "LOREKEEPER.CastBook.Title", icon: "fa-solid fa-masks-theater", resizable: true }, position: { width: 1000, height: 700 } };
    sel = null; query = ""; filter = "all"; tab = "who"; picked = new Set(); saved = null; sort = "name"; tellTo = "all";
    /** How many characters the book has new lines for (1.13.0), counted once and again after lines are added; null while unread. */
    #bookAll = null;
    #countBook() { L.readyProfileBook?.().then(() => { const book = L.currentProfileBook?.() ?? {}, index = L.actorsByFace(); this.#bookAll = Object.keys(L.getRecord().subjects ?? {}).filter((k) => L.bookLinesFor(k, book, index).length).length; this.refresh(); }).catch((err) => warn("cast: book lines", err)); }
    /** Tonight (TA): the cast on the scene in play, and the current chapter. */
    #tonight() {
      const scene = game.scenes?.active ?? game.scenes?.current ?? null, subjects = L.getRecord().subjects ?? {};
      const keys = (scene?.tokens?.contents ?? []).filter((tk) => tk.actor && L.isNpcActor(tk.actor)).map((tk) => L.subjectFromToken(tk)?.key).filter((k) => k && subjects[k]);
      return { scene: [...new Set(keys)], chapter: L.currentChapter?.() ?? "" };
    }
    /** Each character's lore by band as a roll reads it, read once a window: null while unread. */
    lore = new Map();
    #reading = false; #stale = false; #findFocus = false; #focusAfter = null;
    /** A character's written sections, parsed again only when their page's words change. */
    #pages = new Map();
    #sectionsOf = (key) => {
      const src = L.dramatisPage?.(key)?.text?.content ?? "";
      const had = this.#pages.get(key);
      if (had && had.src === src) return had.sections;
      const sections = src ? (L.pageSections?.(key) ?? {}) : {};
      this.#pages.set(key, { src, sections });
      return sections;
    };
    #loreOf = (key) => this.lore.get(key) ?? null;
    /** Every character's lore read in the background, the picked one first; the rows say what lacks as it comes in. */
    async #readLore() {
      if (this.#reading) return;
      this.#reading = true;
      try {
        const keys = Object.entries(L.getRecord().subjects ?? {}).filter(([, e]) => e && !e.extra && ["People", "Beasts"].includes(e.kind ?? "People")).map(([k]) => k);
        if (this.sel && keys.includes(this.sel)) { keys.splice(keys.indexOf(this.sel), 1); keys.unshift(this.sel); }
        let n = 0;
        for (const key of keys) {
          if (!this.rendered) break;
          if (this.lore.has(key)) continue;
          const subject = L.recordSubject?.(key);
          if (!subject) continue;
          try { this.lore.set(key, (await L.loreFor(subject)).harvested ?? {}); } catch (err) { warn("cast: lore", err); this.lore.set(key, {}); }
          n += 1;
          if (key === this.sel || n % 20 === 0) this.refresh();
        }
        this.refresh();
      } finally { this.#reading = false; }
    }
    async #readOne(key) {
      if (this.lore.has(key)) return;
      const subject = L.recordSubject?.(key);
      if (!subject) return;
      try { this.lore.set(key, (await L.loreFor(subject)).harvested ?? {}); } catch (err) { warn("cast: lore", err); this.lore.set(key, {}); }
      this.refresh();
    }
    /** Drawn again, unless a box is being typed in: then once it is left. */
    refresh() { if (!this.rendered) return; if (typing(this.element)) { this.#stale = true; return; } this.render(); }
    pick(key) { if (key && L.getRecord().subjects?.[key]) { this.sel = key; this.saved = null; } }
    async _renderHTML() {
      const record = L.getRecord();
      if (this.sel && !record.subjects?.[this.sel]) this.sel = null;
      for (const k of [...this.picked]) if (!record.subjects?.[k]) this.picked.delete(k);
      const list = L.castListModel(record, { query: this.query, filter: this.filter, selected: this.sel, picked: [...this.picked], sectionsOf: this.#sectionsOf, loreOf: this.#loreOf, t, sort: this.sort, tonight: this.#tonight() });
      let face = null, whoHtml = "";
      if (this.sel) {
        if (!this.lore.has(this.sel)) this.#readOne(this.sel);
        const sections = this.#sectionsOf(this.sel);
        const ed = L.dramatisEditorModel(record, { selected: this.sel, sections, t }).face;
        face = L.castFaceModel(record, this.sel, { face: ed, sections, lore: this.#loreOf(this.sel), tab: this.tab, clueMode: L.clueModeOn(), t, dates: L.dateCtx?.(record, { t }) ?? null,
          bookLines: this.tab === "lines" && this.#bookAll !== null ? L.bookLinesFor(this.sel).length : 0, bookAll: this.#bookAll ?? 0 });
        if (ed && face?.tab === "who") whoHtml = L.dramatisFieldsHtml(ed, { t, lines: false, act: "data-action" });
      }
      return `<div class="lk-cast">${L.castListHtml(list, { t })}${L.castFaceHtml(face, { t, saved: this.saved ? t("LOREKEEPER.Dramatis.Saved", { what: this.saved }) : "", whoHtml, tellTo: this.tellTo, players: L.castPlayers() })}</div>`;
    }
    _replaceHTML(result, content, options) {
      const rowsAt = content.querySelector(".lk-cast-rows")?.scrollTop ?? 0, bodyAt = content.querySelector(".lk-cast-body")?.scrollTop ?? 0;
      const sameFace = content.querySelector(".lk-cast-face")?.dataset?.key === this.sel && content.querySelector(".lk-cast-body")?.classList?.contains(`lk-cast-body-${this.tab}`);
      content.innerHTML = result;
      this.#stale = false;
      const rows = content.querySelector(".lk-cast-rows"), body = content.querySelector(".lk-cast-body");
      if (rows) rows.scrollTop = rowsAt;
      // 1.31.0: the cast settles in once as the window opens, as the other framed windows' rows do (Less motion: still).
      // (Opening draws twice, the first face picked straight after: each draw of its first moment settles, so the motion stays.)
      if (options?.isFirstRender) this._settleUntil = Date.now() + 900;
      if (Date.now() < (this._settleUntil ?? 0)) L.settleRows?.(content, ".lk-cast-row");
      if (body && sameFace) body.scrollTop = bodyAt;
      if (this.#findFocus) { this.#findFocus = false; const f = content.querySelector("[data-cast-find]"); if (f) { f.focus(); const n = f.value.length; f.setSelectionRange?.(n, n); } }
      if (this.#focusAfter) { const el = content.querySelector(this.#focusAfter); this.#focusAfter = null; if (el) { el.scrollIntoView?.({ block: "center" }); el.focus?.(); } }
      if (content.__lkCast) return;
      content.__lkCast = true;
      let findTimer = null;
      content.addEventListener("input", (ev) => {
        if (!ev.target?.matches?.("[data-cast-find]")) return;
        clearTimeout(findTimer);
        const value = ev.target.value;
        findTimer = setTimeout(() => { this.query = String(value ?? ""); this.#findFocus = true; this.render(); }, 200);
      });
      content.addEventListener("change", (ev) => { this.#changed(ev.target, content).catch((err) => warn("cast", err)); });
      content.addEventListener("focusout", () => setTimeout(() => { if (this.#stale && !typing(this.element)) this.render(); }, 0));
      content.addEventListener("click", (ev) => {
        const el = ev.target?.closest?.("[data-action]");
        if (!el || !content.contains(el)) return;
        ev.preventDefault();
        this.#act(el, content).catch((err) => warn("cast", err));
      });
    }
    async #changed(input, content) {
      if (input?.dataset?.castPick) { if (input.checked) this.picked.add(input.dataset.castPick); else this.picked.delete(input.dataset.castPick); return this.render(); }
      if (input?.hasAttribute?.("data-cast-sort")) { this.sort = String(input.value ?? "name"); return this.render(); }
      if (input?.hasAttribute?.("data-cast-tellto")) { this.tellTo = String(input.value ?? "all"); return this.render(); }
      if (input?.dataset?.castBulk) {
        const what = input.dataset.castBulk, value = String(input.value ?? "");
        if (!value) return null;
        await L.castBulkNow([...this.picked], { what, value });
        return this.render();
      }
      if (input?.dataset?.lkDp === "lines" && this.sel) {
        if (await L.setLinesTextNow(this.sel, String(input.value ?? ""))) this.saved = t("LOREKEEPER.Dramatis.Lines");
        this.#countBook();
        return this.refresh();
      }
      if (input?.dataset?.lkDp && this.sel) {
        const value = input.type === "checkbox" ? !!input.checked : String(input.value ?? "");
        const saved = await L.dramatisSetNow(this.sel, input.dataset.lkDp, value, { section: input.dataset.section });
        if (saved) this.saved = input.dataset.section || input.closest("label")?.querySelector("span")?.firstChild?.textContent?.trim() || input.dataset.lkDp;
        return this.refresh();
      }
      return null;
    }
    async #act(el, content) {
      const act = el.dataset.action, key = this.sel;
      const subject = key ? subjectOf(key) : null;
      if (act === "castPick") { this.pick(el.dataset.key); return this.render(); }
      if (act === "castFilter") { this.filter = el.dataset.filter; return this.render(); }
      if (act === "castTab") { this.tab = el.dataset.tab; this.saved = null; return this.render(); }
      if (act === "castBulk") { await L.castBulkNow([...this.picked], { what: el.dataset.what }); return this.render(); }
      if (act === "castBulkClear") { this.picked.clear(); return this.render(); }
      if (!key || !subject) return null;
      if (act === "castTell") {
        if (this.tellTo === "rumour") await L.rumourClueNow(key, el.dataset.band, Number(el.dataset.i));
        else await L.tellClueNow(key, el.dataset.band, Number(el.dataset.i), { to: this.tellTo === "all" ? null : this.tellTo });
        return this.render();
      }
      if (act === "castTellTie") {
        // A tie has no single holder: told to the whole party, or as something heard on their Web.
        if (this.tellTo === "rumour") {
          const tie = (L.getRecord().ties ?? []).find((x) => L.tieKey(x.a, x.b) === L.tieKey(el.dataset.a, el.dataset.b));
          await L.addHeardNow({ a: el.dataset.a, b: el.dataset.b, words: String(tie?.label ?? "").trim() || (tie?.bond ? t(`LOREKEEPER.Bond.${tie.bond}`) : ""), source: t("LOREKEEPER.CastBook.Title") });
        } else await L.revealTieNow(el.dataset.a, el.dataset.b);
        return this.render();
      }
      if (act === "castTakeBack") { await L.takeBackClueNow(key, el.dataset.band, el.dataset.text ?? ""); return this.render(); }
      if (act === "castPortrait") { await L.pickFaceImgNow(key); return this.render(); }
      if (act === "castTells") return L.openTellsWriter?.(key);
      if (act === "castLinesBook") { await L.bookLinesNow(key); this.#countBook(); return this.render(); }
      if (act === "castLinesDraft") { await L.draftLinesNow(key); return this.render(); }
      if (act === "castLinesAi") { await L.aiLinesNow(key); return this.render(); }
      if (act === "castLinesBookAll") { await L.bookLinesAllNow(); this.#countBook(); return this.render(); }
      if (act === "castReveal" || act === "dpReveal") { await L.revealFaceAsked(subject); return this.render(); }
      if (act === "dpMask") { await L.maskFaceAsked(subject); return this.render(); }
      if (act === "dpUnmask") { await L.unmaskFaceAsked(subject); return this.render(); }
      if (act === "dpFacAdd") {
        const id = content.querySelector("[data-lk-dp-fac]")?.value, now = L.getRecord().subjects[key]?.factions ?? [];
        if (id && !now.includes(id)) await L.setFactionsNow(key, [...now, id]);
        return this.render();
      }
      if (act === "dpFacRemove") {
        const id = el.dataset.id;
        if (!(await L.factionLeaveOk(key, id))) return null;
        await L.setFactionsNow(key, (L.getRecord().subjects[key]?.factions ?? []).filter((x) => x !== id));
        return this.render();
      }
      if (act === "castPlay") return L.openPlayCard({ key });
      if (act === "castDossier") return L.openDossier?.({ key });
      if (act === "castPage") { const page = L.dramatisPage(key) ?? (await L.serial(() => L.syncDramatis(L.getRecord(), key))); if (page) L.openPage(page); return null; }
      if (act === "castWeb") return L.openWeb?.({ focus: key, mode: "web" });
      if (act === "castSay") return L.sayLineAs({ key, line: L.quotesOf(L.getRecord().subjects[key])[Number(el.dataset.i)] ?? "", name: L.getRecord().subjects[key]?.name ?? "" });
      if (act === "castFix") return this.#fix(el.dataset.gap, key);
      return null;
    }
    /** A gap's button: each opens the tool that already fills it. */
    async #fix(gap, key) {
      if (gap === "portrait") { await L.pickFaceImgNow(key); return this.render(); }
      if (gap === "profile") { this.tab = "who"; this.#focusAfter = 'textarea[data-lk-dp="section"]:placeholder-shown, textarea[data-lk-dp="section"]:empty'; this.render(); return L.openGaps?.({ step: 1 }); }
      if (gap === "lines") { this.tab = "lines"; this.#focusAfter = 'textarea[data-lk-dp="lines"]'; return this.render(); }
      if (gap === "lore") { this.lore.delete(key); return L.openLoreWriter?.(key); }
      if (gap === "ties") return L.openTieReview?.({ face: key });
      if (gap === "chapter") { this.tab = "who"; this.#focusAfter = 'select[data-lk-dp="chapter"]'; return this.render(); }
      return null;
    }
    async _onFirstRender(context, options) { await super._onFirstRender?.(context, options); this.#readLore(); this.#countBook(); }
    /** The lore is read afresh the next time the window opens. */
    async _onClose(options) { await super._onClose?.(options); this.lore.clear(); this.#pages.clear(); }
  };
  /** The cast, for a GM; on one character when a key is given. */
  L.openCast = ({ key = null, tab = null } = {}) => {
    if (!game.user?.isGM) return null;
    castWin ??= new (castClass())();
    if (key) castWin.pick(key);
    if (tab && L.CAST_TABS.includes(tab)) castWin.tab = tab;
    castWin.render({ force: true });
    return castWin;
  };
  L.refreshCast = () => { if (castWin?.rendered) castWin.refresh(); };

  // The record or a Dramatis page changed elsewhere: the open window follows.
  Hooks.on("updateSetting", (setting) => { if (setting?.key === `${L.ID}.record`) L.refreshCast(); });
  Hooks.on("updateJournalEntryPage", (page) => { if (page?.parent?.flags?.[L.ID]?.dramatis || page?.flags?.[L.ID]) L.refreshCast(); });
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/cast-book-world.js");
