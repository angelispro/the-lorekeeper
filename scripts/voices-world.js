globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Your own voices, the world side (0.41.0): installed into the world's folder
// through Foundry's file picker, listed in the voices setting, downloaded as
// plain text, removed; a warning when a voice has nothing on a creature, with
// Write it; and what this world's creatures the voice is missing.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const warn = (what, err) => console.warn(`${L.ID} | ${what}`, err);
  const FP = () => foundry.applications.apps.FilePicker.implementation;

  L.installedVoices = () => [...(L.setting("voices") ?? [])].filter((v) => v?.id && v?.name);
  L.voiceDir = () => `worlds/${game.world?.id}/${L.ID}/voices`;
  L.voicePath = (id) => `${L.voiceDir()}/${id}.json`;

  /** The world's folder for voices, made when missing (a folder that is there already is fine). */
  const ensureDir = async () => {
    for (const dir of [`worlds/${game.world?.id}/${L.ID}`, L.voiceDir()]) {
      try { await FP().createDirectory("data", dir, {}); } catch (err) { if (!/exist/i.test(String(err?.message ?? err))) throw err; }
    }
  };
  /** Save a voice's book (the built-in books' shape) as its file. */
  const upload = async (id, book) => {
    await ensureDir();
    const file = new File([JSON.stringify(book)], `${id}.json`, { type: "application/json" });
    const res = await L.uploadAsIs(FP(), "data", L.voiceDir(), file, {}, { notify: false });
    // FilePicker answers a failed upload with an empty object: only a path means the file is there.
    if (!res?.path) throw new Error(res?.error ?? res?.message ?? "upload refused");
    return L.voicePath(id);
  };
  /** A voice's book as saved, read afresh; null when it cannot be read, so nothing is written over it. */
  const readBook = async (id) => {
    try { const res = await globalThis.fetch(L.voicePath(id), { cache: "no-store" }); const book = res?.ok ? await res.json() : null; return book && typeof book === "object" ? book : null; }
    catch (err) { warn("read voice", err); return null; }
  };
  const remember = async (entry) => {
    const list = L.installedVoices().filter((v) => v.id !== entry.id);
    await game.settings.set(L.ID, "voices", [...list, entry]);
    L.resetMonsterBooks?.();
  };

  /**
   * Install a voice file. Nothing is saved when the file has a mistake; a
   * voice of the same name already installed is added to or replaced, as the
   * GM chooses (choose resolves "add", "replace", or null to stop).
   */
  L.installVoiceText = async (text, fileName, { choose = askAddOrReplace } = {}) => {
    if (!game.user?.isGM) return { problems: [{ line: 0, reason: t("LOREKEEPER.GmOnly") }] };
    // Prose too (0.59.0): a heading per creature, read into the three tiers.
    // 1.86.0: a file of Size Up lines is no creature lore: it goes to the window that makes a Size Up voice of it.
    if (L.isSizeUpText?.(text)) { ui.notifications?.info?.(t("LOREKEEPER.Voices.LinesFile")); L.openSizeUpWriter?.({ text, name: L.voiceNameFromFile(fileName) }); return { cancelled: true, sizeUpLines: true, problems: [] }; }
    const prose = L.looksLikeProse(text);
    const read = L.looksLikeProse(text) ? L.voiceFromProse(text, { name: L.voiceNameFromFile(fileName), t }) : L.parseVoice(text, { fileName });
    // A creature left empty in prose is said, not fatal; any other mistake stops the install.
    if (read.problems.length && (!prose || !Object.keys(read.book).length)) return read;
    const done = await L.installVoiceBook(read.name, read.book, { choose, narration: read.narration });
    return { ...read, ...done };
  };
  /** A voice's book installed under its name: one of that name already there is added to or replaced, as the GM chooses. */
  L.installVoiceBook = async (name, book, { choose = askAddOrReplace, narration = {} } = {}) => {
    if (!game.user?.isGM) return { problems: [{ line: 0, reason: t("LOREKEEPER.GmOnly") }] };
    // Matched by name as well as id (review, 0.49.0): a voice named in another alphabet before 0.49.0 kept the id "voice".
    const existing = L.installedVoices().find((v) => v.id === L.voiceId(name)) ?? L.installedVoices().find((v) => L.normName(v.name) === L.normName(name));
    const id = existing?.id ?? L.voiceId(name);
    let next = book, told = { ...(narration ?? {}) };
    if (existing) {
      const mode = await choose(existing);
      if (!mode) return { cancelled: true };
      if (mode === "add") {
        const saved = await readBook(id);
        if (!saved) return { problems: [{ line: 0, reason: t("LOREKEEPER.Voices.ReadFailed", { name: existing.name }) }] };
        next = L.mergeVoice(saved, book, "add");
        // A narrator's lines (1.5.0): the file's take a slot over, the rest stay as they were.
        told = { ...(existing.narration ?? {}), ...told };
      }
    }
    const file = await upload(id, next);
    const entry = { id, name: existing?.name ?? name, file, count: Object.keys(next).length, installedAt: new Date().toISOString() };
    if (Object.keys(told).length) entry.narration = told;
    await remember(entry);
    L.applyNarrations();
    return { id, count: Object.keys(next).length, narrated: Object.keys(told).length };
  };
  /** A new voice of the GM's own, empty, to write in (0.59.0); one of that name already there is opened instead. */
  L.createVoice = async (name) => {
    const clean = String(name ?? "").trim();
    if (!game.user?.isGM || !clean) return null;
    // By its id too (review): "Old-Mother" and "Old Mother" are one file, and an existing voice is never emptied.
    const existing = L.installedVoices().find((v) => v.id === L.voiceId(clean) || L.normName(v.name) === L.normName(clean));
    if (existing) return existing.id;
    const id = L.voiceId(clean);
    const file = await upload(id, {});
    await remember({ id, name: clean, file, count: 0, installedAt: new Date().toISOString() });
    return id;
  };
  /** One creature written as prose , read into its tiers and saved in the voice; nothing written takes it out. */
  L.saveVoiceCreature = async (id, name, { prose = "", aliases = "" } = {}) => {
    const v = L.installedVoices().find((x) => x.id === id);
    const creature = String(name ?? "").trim();
    if (!v || !creature || !game.user?.isGM) return false;
    // Read first: a voice that cannot be read back is never written over.
    const saved = await readBook(id);
    if (!saved) { ui.notifications?.error?.(t("LOREKEEPER.Voices.ReadFailed", { name: v.name })); return false; }
    const tiers = L.proseTiers(prose);
    const book = { ...saved };
    // Written over the entry the voice already keeps for it, another case or an alias (review), else a new one.
    const key = L.voiceKeyFor(saved, creature) ?? creature;
    if (![...tiers.common, ...tiers.learned, ...tiers.secret].length) delete book[key];
    else book[key] = { aliases: String(aliases ?? "").split(",").map((x) => x.trim()).filter(Boolean), ...tiers };
    try { await upload(id, book); } catch (err) { ui.notifications?.error?.(t("LOREKEEPER.Voices.UploadFailed", { error: err?.message ?? err })); return false; }
    await remember({ ...v, count: Object.keys(book).length });
    told.delete(`${id}|${L.normName(creature)}`);
    return true;
  };
  const askAddOrReplace = (existing) => foundry.applications.api.DialogV2.wait({
    window: { title: existing.name }, content: `<p>${L.escape(t("LOREKEEPER.Voices.AddOrReplace", { name: existing.name }))}</p>`, rejectClose: false,
    buttons: [{ action: "add", label: t("LOREKEEPER.Voices.Add"), default: true }, { action: "replace", label: t("LOREKEEPER.Voices.Replace") }]
  }).then((r) => (r === "add" || r === "replace" ? r : null));

  /** Remove a voice from the list (its file stays in the world's folder); a world speaking in it goes back to Auto. */
  L.removeVoice = async (id) => {
    const v = L.installedVoices().find((x) => x.id === id);
    if (!v || !game.user?.isGM) return false;
    const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: v.name }, content: `<p>${L.escape(t("LOREKEEPER.Voices.RemoveAsk", { name: v.name }))}</p>`, rejectClose: false });
    if (!yes) return false;
    await game.settings.set(L.ID, "voices", L.installedVoices().filter((x) => x.id !== id));
    if (L.setting("monsterVoice") === `custom:${id}`) await game.settings.set(L.ID, "monsterVoice", "auto");
    L.resetMonsterBooks?.();
    ui.notifications?.info?.(t("LOREKEEPER.Voices.Removed", { name: v.name }));
    return true;
  };

  /**
   * A voice as a plain-text file: one of the GM's, or one of the module's (the sage's, the Skald's, Van Richten's) to start from.
   * The Wandering Scholar's (1.5.0) carries his narration too, so a GM can change any line and install it as their own narrator.
   */
  L.downloadVoice = async (id) => {
    const builtIn = (L.MODULE_VOICES ?? ["skald", "vanrichten"]).includes(id);
    const mine = builtIn ? null : L.installedVoices().find((v) => v.id === id);
    const name = builtIn ? t(`LOREKEEPER.Voice.${id}`) : mine?.name ?? id;
    const book = (await L.loadMonsterBook(builtIn ? id : `custom:${id}`)) ?? {};
    const narration = id === "sage" ? L.narrationFromLang("sage", (k) => game.i18n.localize(k)) : mine?.narration ?? {};
    foundry.utils.saveDataToFile(L.voiceFileText(name, book, narration), "text/plain", `${id}.txt`);
  };
  /**
   * Every installed voice's narrator lines put where the language file's are (1.5.0), under "own-<id>", so a whisper reads them
   * as it reads the Wandering Scholar's or Vecna's. Run at ready and after an install; a removed voice's lines go at the next load.
   */
  L.applyNarrations = () => {
    const tr = game.i18n?.translations; if (!tr) return 0;
    let n = 0;
    for (const v of L.installedVoices()) for (const [k, line] of Object.entries(L.narrationKeys(L.ownNarratorSet(v.id), v.narration ?? {}))) { foundry.utils.setProperty(tr, k, line); n += 1; }
    return n;
  };
  Hooks.once("ready", () => { try { L.applyNarrations(); } catch (err) { warn("narrations", err); } });
  // Every client hears a newly installed narrator at once, not at its next load.
  for (const hook of ["createSetting", "updateSetting"]) Hooks.on(hook, (setting) => { if (setting?.key === `${L.ID}.voices`) try { L.applyNarrations(); } catch (err) { warn("narrations", err); } });

  /** This world's creatures by name: the NPCs on its scenes and the creatures its record knows. */
  L.worldCreatureNames = () => {
    const names = [];
    // Creatures only: the named people of the world are the Dramatis Personae's (0.49.0; Ireena and Ismark filled the list).
    for (const scene of game.scenes?.contents ?? []) for (const tk of scene.tokens?.contents ?? []) if (tk.actor?.type === "npc" && L.voiceWants(tk.actor)) names.push(tk.actor.name);
    for (const [key, e] of Object.entries(L.getRecord?.()?.subjects ?? {})) {
      if (e?.kind !== "Beasts" || !e?.name) continue;
      const actor = String(key).startsWith("Actor.") ? game.actors?.get?.(String(key).slice(6)) : null;
      if (!actor || L.voiceWants(actor)) names.push(e.name);
    }
    return names;
  };
  /** What a voice has nothing on in this world. */
  L.voiceMissingHere = async (id) => L.missingInVoice((await L.loadMonsterBook(`custom:${id}`)) ?? {}, L.worldCreatureNames());
  /** The missing as a file of empty entries, to fill in and install. */
  L.downloadMissing = async (id) => {
    const v = L.installedVoices().find((x) => x.id === id);
    if (!v) return;
    foundry.utils.saveDataToFile(L.voiceStubs(v.name, await L.voiceMissingHere(id)), "text/plain", `${id}-missing.txt`);
  };

  /** A creature a GM's voice has nothing on: the GM is told once a session, with Write it. */
  const told = new Set();
  L.warnVoiceMissing = (id, subject) => {
    // A rehearsal's wolf is no creature to write for (review): no warning card during a run.
    if (L.rehearsing) return false;
    const v = L.installedVoices().find((x) => x.id === id);
    const name = String(subject?.name ?? "").trim();
    if (!v || !name || !game.user?.isGM || told.has(`${id}|${L.normName(name)}`)) return false;
    told.add(`${id}|${L.normName(name)}`);
    const gmIds = (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
    const aliases = (subject.names ?? []).filter((n) => L.normName(n) !== L.normName(name)).join(", ");
    // 1.86.0: Size Up lines kept as creature lore know no creature: said once a session, with the page that puts it right.
    if (L.isSizeUpBook?.(L.monsterBookNow?.(`custom:${id}`))) {
      if (told.has(`${id}|lines`)) return false;
      told.add(`${id}|lines`);
      ChatMessage.create({ content: `<div class="lk-whisper lk-voice-missing"><p>${L.escape(t("LOREKEEPER.Voices.Misfiled", { voice: v.name }))}</p><button type="button" data-lk-voice-fix="${L.escape(id)}"><i class="fa-solid fa-feather"></i> ${L.escape(t("LOREKEEPER.Voices.MisfiledFix", { voice: v.name }))}</button></div>`,
        speaker: L.speaker?.() ?? {}, whisper: gmIds, flags: { [L.ID]: { voiceMissing: true } } }).catch((err) => warn("voice warning", err));
      return true;
    }
    const content = `<div class="lk-whisper lk-voice-missing"><p>${L.escape(t("LOREKEEPER.Voices.Nothing", { voice: v.name, name }))}</p>`
      + `<button type="button" data-lk-voice-write data-voice="${L.escape(id)}" data-name="${L.escape(name)}" data-aliases="${L.escape(aliases)}"><i class="fa-solid fa-feather"></i> ${L.escape(t("LOREKEEPER.Voices.WriteIt"))}</button></div>`;
    ChatMessage.create({ content, speaker: L.speaker?.() ?? {}, whisper: gmIds, flags: { [L.ID]: { voiceMissing: true } } }).catch((err) => warn("voice warning", err));
    return true;
  };
  /**
   * 1.86.0: a voice whose creature lore is really Size Up lines, put right in one press: the creature lore goes back to By the
   * sources, and the Size Up voice of that name tells every read (the ones that told them stay in the library, switched off).
   * With no such voice yet, the writer opens on its lines. The file itself is left where it is.
   */
  L.fixMisfiledVoice = async (id) => {
    const v = L.installedVoices().find((x) => x.id === id);
    if (!game.user?.isGM || !v) return false;
    // "Teller Voice", as its file was called, is "Teller" in the library.
    const bare = (n) => L.normName(String(n ?? "").replace(/\s*\bvoice$/i, "")), own = L.sizeUpOwnVoices().find((x) => bare(x.name) === bare(v.name));
    if (!own) {
      const book = await readBook(id);
      if (!book) { ui.notifications?.error?.(t("LOREKEEPER.Voices.ReadFailed", { name: v.name })); return false; }
      return !!(await L.openSizeUpWriter({ text: L.sizeUpTextOfBook(book, v.name), name: v.name }));
    }
    if (L.setting("monsterVoice") === `custom:${id}`) await game.settings.set(L.ID, "monsterVoice", "auto");
    const key = L.ownSizeUpKey(own.id), rows = L.sizeUpRowsNow();
    for (const [k, r] of Object.entries(rows)) if (k !== key && r.often === "often") rows[k] = { ...r, often: "off" };
    rows[key] = { much: "full", ...(rows[key] ?? {}), often: "often" };
    await saveRows(rows);
    ui.notifications?.info?.(t("LOREKEEPER.Voices.MisfiledDone", { voice: own.name }));
    L.openSizeUpVoices(key);
    return true;
  };
  /** Write it: a creature's lines in the GM's voice, added to its file. */
  L.writeVoiceEntry = async (id, name, aliases = "") => {
    const v = L.installedVoices().find((x) => x.id === id);
    if (!v || !game.user?.isGM) return false;
    // Read first: a voice that cannot be read back is never written over, and the GM's lines are not typed for nothing.
    const saved = await readBook(id);
    if (!saved) { ui.notifications?.error?.(t("LOREKEEPER.Voices.ReadFailed", { name: v.name })); return false; }
    const field = (key, label, value = "") => `<div class="form-group stacked"><label>${L.escape(t(label))}</label>${key === "aliases" ? `<input type="text" name="aliases" value="${L.escape(value)}" />` : `<textarea name="${key}" rows="3"></textarea>`}</div>`;
    const got = await foundry.applications.api.DialogV2.prompt({
      window: { title: t("LOREKEEPER.Voices.WriteTitle", { name, voice: v.name }) }, rejectClose: false,
      content: `${field("aliases", "LOREKEEPER.Voices.Aliases", aliases)}${field("common", "LOREKEEPER.Voices.Common")}${field("learned", "LOREKEEPER.Voices.Learned")}${field("secret", "LOREKEEPER.Voices.Secret")}`,
      ok: { label: t("LOREKEEPER.Voices.WriteIt"), callback: (event, button) => Object.fromEntries(["aliases", "common", "learned", "secret"].map((k) => [k, button.form.elements[k]?.value ?? ""])) }
    });
    if (!got) return false;
    const split = (s) => String(s ?? "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    const entry = { aliases: String(got.aliases ?? "").split(",").map((x) => x.trim()).filter(Boolean), common: split(got.common), learned: split(got.learned), secret: split(got.secret) };
    if (!entry.common.length && !entry.learned.length && !entry.secret.length) return false;
    const book = L.mergeVoice(saved, { [name]: entry }, "add");
    try { await upload(id, book); } catch (err) { ui.notifications?.error?.(t("LOREKEEPER.Voices.UploadFailed", { error: err?.message ?? err })); return false; }
    await remember({ ...v, count: Object.keys(book).length });
    told.delete(`${id}|${L.normName(name)}`);
    ui.notifications?.info?.(t("LOREKEEPER.Voices.Written", { name, voice: v.name }));
    return true;
  };

  // ---- The writing window (0.59.0): this world's creatures, the sage's lines as the example, the GM's
  // prose in one box, the split into the three tiers as they type. ----
  let Writer = null, writer = null;
  const writerClass = () => (Writer ??= class LorekeeperVoiceWriter extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-voice-writer", tag: "div", classes: ["lorekeeper", "lorekeeper-voice-writer"],
      window: { title: "LOREKEEPER.VoiceWriter.Title", icon: "fa-solid fa-feather", resizable: true }, position: { width: 760, height: 620 } };
    voice = null; current = null; extra = []; pending = null;
    /** What is typed and not yet saved, saved now (review: closing, or Write it on another, lost it); true when it saved. */
    async saveIfDirty() { const p = this.pending; this.pending = null; return p ? p() : false; }
    async close(options) { try { await this.saveIfDirty(); } catch (err) { warn("voice writer", err); } return super.close(options); }
    async _renderHTML() {
      const v = L.installedVoices().find((x) => x.id === this.voice);
      const book = (await readBook(this.voice)) ?? {};
      const sage = (await L.loadMonsterBook?.(L.DEFAULT_VOICE)) ?? {};
      const scene = globalThis.canvas?.scene;
      const onScene = (scene?.tokens?.contents ?? []).filter((tk) => tk.actor?.type === "npc" && L.voiceWants(tk.actor)).map((tk) => tk.actor.name);
      const model = L.voiceWriterModel({ names: [...L.worldCreatureNames(), ...this.extra], onScene, book, example: (n) => L.monsterLore(sage, n), current: this.current });
      this.current = model.current?.name ?? null;
      return L.voiceWriterHtml(model, { t, voiceName: v?.name ?? "" });
    }
    _replaceHTML(result, content) {
      L.keepScroll(content, [".lk-vw-list", ".lk-vw-main"], () => { content.innerHTML = result; });
      const q = (s) => content.querySelector(s);
      const prose = q('[data-lk-vw="prose"]'), aliases = q('[data-lk-vw="aliases"]');
      const start = { prose: prose?.value ?? "", aliases: aliases?.value ?? "" };
      const dirty = () => !!prose && (prose.value !== start.prose || (aliases?.value ?? "") !== start.aliases);
      const voice = this.voice, creature = this.current;
      // Kept on the window, so a close or another voice saves it too; for this voice and creature only, whatever opens next.
      this.pending = async () => (creature && dirty() ? L.saveVoiceCreature(voice, creature, { prose: prose.value, aliases: aliases?.value ?? "" }) : false);
      const save = () => this.saveIfDirty();
      const go = (el, type, fn) => el?.addEventListener(type, () => Promise.resolve(fn()).catch((err) => warn("voice writer", err)));
      // The split shows as the GM types.
      go(prose, "input", () => { const p = q("[data-lk-vw-preview]"); if (p) p.innerHTML = L.tierPreviewHtml(L.proseTiers(prose.value), { t }); });
      for (const b of content.querySelectorAll('[data-lk-vw="pick"]')) go(b, "click", async () => { await save(); this.current = b.dataset.name; this.render(); });
      go(q('[data-lk-vw="save"]'), "click", async () => { if (await this.saveIfDirty()) ui.notifications?.info?.(t("LOREKEEPER.VoiceWriter.Saved", { name: this.current })); this.render(); });
      go(q('[data-lk-vw="next"]'), "click", async () => { await save(); this.current = null; this.render(); });
      go(q('[data-lk-vw="add"]'), "click", async () => {
        const name = String(q('[data-lk-vw="addName"]')?.value ?? "").trim();
        if (!name) return;
        await save();
        if (!this.extra.includes(name)) this.extra.push(name);
        this.current = name;
        this.render();
      });
    }
  });
  /** The writing window on one of the GM's voices, on a creature when one is named (Write it). */
  L.openVoiceWriter = async (id, name = null) => {
    if (!game.user?.isGM || !L.installedVoices().some((v) => v.id === id)) return null;
    writer ??= new (writerClass())();
    // What is typed on the one open now is saved before another voice or creature takes the window (review).
    await writer.saveIfDirty();
    if (writer.voice !== id) writer.extra = [];
    writer.voice = id;
    writer.current = name;
    if (name && !writer.extra.includes(name)) writer.extra.push(name);
    writer.render({ force: true });
    return writer;
  };

  // ---- Install from prose (0.59.0): paste or drop prose, see each creature's split, install. ----
  let Prose = null, prose = null;
  const proseClass = () => (Prose ??= class LorekeeperProseInstall extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-prose-install", tag: "div", classes: ["lorekeeper", "lorekeeper-prose-install"],
      window: { title: "LOREKEEPER.ProseInstall.Title", icon: "fa-solid fa-file-import", resizable: true }, position: { width: 680, height: 640 } };
    text = ""; name = "";
    async _renderHTML() { return L.proseInstallHtml(L.voiceFromProse(this.text, { name: this.name, t }), { t, text: this.text }); }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      const q = (s) => content.querySelector(s);
      const area = q('[data-lk-pi="text"]'), nameIn = q('[data-lk-pi="name"]'), btn = q('[data-lk-pi="install"]');
      const refresh = () => {
        const v = L.voiceFromProse(this.text, { name: this.name, t });
        // A "voice:" line names it, unless the GM typed a name of their own.
        if (nameIn && !this.name && v.name) nameIn.value = v.name;
        const p = q(".lk-pi-preview"); if (p) p.innerHTML = L.proseInstallPreview(v, { t });
        if (btn) { const n = Object.keys(v.book).length; btn.disabled = !n; btn.textContent = t("LOREKEEPER.ProseInstall.Install", { n }); }
      };
      area?.addEventListener("input", () => { this.text = area.value; refresh(); });
      nameIn?.addEventListener("input", () => { this.name = nameIn.value.trim(); });
      q('[data-lk-pi="file"]')?.addEventListener("change", async (ev) => {
        const f = ev.target?.files?.[0];
        if (!f) return;
        this.text = await f.text();
        if (area) area.value = this.text;
        if (!this.name && !L.proseBook(this.text).voice) { this.name = f.name.replace(/\.[^.]+$/, ""); if (nameIn) nameIn.value = this.name; }
        refresh();
      });
      btn?.addEventListener("click", async () => {
        if (L.isSizeUpText?.(this.text)) { await L.installVoiceText(this.text, this.name); return this.close(); }
        const v = L.voiceFromProse(this.text, { name: this.name, t });
        const name = (nameIn?.value ?? "").trim() || v.name;
        if (!name) return ui.notifications?.warn?.(t("LOREKEEPER.ProseInstall.NeedName"));
        try {
          const done = await L.installVoiceBook(name, v.book);
          if (done?.cancelled) return;
          if (done?.problems?.length) return ui.notifications?.error?.(done.problems[0].reason);
          ui.notifications?.info?.(t("LOREKEEPER.ProseInstall.Installed", { name, count: done.count }));
          this.text = ""; this.name = "";
          this.close();
          L.refreshCard?.();
        } catch (err) { warn("install from prose", err); ui.notifications?.error?.(t("LOREKEEPER.Voices.UploadFailed", { error: err?.message ?? err })); }
      });
    }
  });
  /** Install from prose, the GM's alone. */
  L.openProseInstall = () => {
    if (!game.user?.isGM) return null;
    prose ??= new (proseClass())();
    prose.render({ force: true });
    return prose;
  };

  /** The last install's list of mistakes, drawn again when the card redraws, until the next install (0.49.0). */
  let lastReport = "";

  /** The voices list under Monster book voice: the two that ship, the GM's own, and Install a voice. */
  L.renderVoices = (container) => {
    if (!container) return;
    const mine = L.installedVoices();
    const row = (id, name, sub, own) => `<li data-voice="${L.escape(id)}"><span><b>${L.escape(name)}</b><small>${L.escape(sub)}</small>${own ? ` <small class="lk-voice-missing-count" data-voice="${L.escape(id)}"></small>` : ""}</span>`
      + `<button type="button" data-lk="voiceDownload" data-voice="${L.escape(id)}">${L.escape(t("LOREKEEPER.Voices.Download"))}</button>`
      + (own ? `<button type="button" data-lk="voiceWrite" data-voice="${L.escape(id)}"><i class="fa-solid fa-feather"></i> ${L.escape(t("LOREKEEPER.Voices.Write"))}</button><button type="button" data-lk="voiceMissing" data-voice="${L.escape(id)}" hidden>${L.escape(t("LOREKEEPER.Voices.DownloadMissing"))}</button><button type="button" data-lk="voiceRemove" data-voice="${L.escape(id)}">${L.escape(t("LOREKEEPER.Voices.Remove"))}</button>` : "") + `</li>`;
    container.innerHTML = `<ul class="lk-voice-list">${(L.MODULE_VOICES ?? ["skald", "vanrichten"]).map((v) => row(v, t(`LOREKEEPER.Voice.${v}`), t("LOREKEEPER.Voices.Builtin"), false)).join("")}`
      + `${mine.map((v) => row(v.id, v.name, t("LOREKEEPER.Voices.Count", { count: v.count ?? 0 }), true)).join("")}</ul>`
      // Your own voice (0.59.0): made here and written in prose, or brought in as prose.
      + `<div class="lk-voice-own"><button type="button" data-lk="voiceCreate"><i class="fa-solid fa-feather"></i> ${L.escape(t("LOREKEEPER.Voices.Create"))}</button><button type="button" data-lk="voiceProse"><i class="fa-solid fa-paste"></i> ${L.escape(t("LOREKEEPER.Voices.FromProse"))}</button><small>${L.escape(t("LOREKEEPER.Voices.OwnHint"))}</small></div>`
      + `<div class="lk-voice-install"><button type="button" data-lk="voiceInstall"><i class="fa-solid fa-file-import"></i> ${L.escape(t("LOREKEEPER.Voices.Install"))}</button><small>${L.escape(t("LOREKEEPER.Voices.InstallHint"))}</small>`
      + `<input type="file" accept=".txt,.md,.json,text/plain,application/json" hidden /></div><div class="lk-voice-report"></div>`;
    container.querySelector(".lk-voice-report").innerHTML = lastReport;
    const input = container.querySelector('input[type="file"]');
    input?.addEventListener("change", async () => {
      const file = input.files?.[0];
      input.value = "";
      if (!file) return;
      const report = container.querySelector(".lk-voice-report");
      try {
        const got = await L.installVoiceText(await file.text(), file.name);
        if (got.problems?.length) {
          report.innerHTML = lastReport = `<p class="lk-voice-bad">${L.escape(t("LOREKEEPER.Voices.Problems"))}</p><ul>${got.problems.map((p) => `<li>${L.escape(p.line ? t("LOREKEEPER.Voices.Line", { line: p.line, reason: p.reason }) : p.reason)}</li>`).join("")}</ul>`;
          return;
        }
        report.innerHTML = lastReport = "";
        if (got.cancelled) return;
        ui.notifications?.info?.(t("LOREKEEPER.Voices.Installed", { name: got.name, count: got.count }));
        if (got.narrated) ui.notifications?.info?.(t("LOREKEEPER.Voices.InstalledNarrator", { name: got.name, count: got.narrated }));
        if (got.skipped?.length) ui.notifications?.info?.(t("LOREKEEPER.Voices.Skipped", { names: got.skipped.join(", ") }));
        L.openCard?.({ tab: "settings", group: "voices" });
      } catch (err) { warn("install voice", err); report.innerHTML = lastReport = `<p class="lk-voice-bad">${L.escape(t("LOREKEEPER.Voices.UploadFailed", { error: err?.message ?? err }))}</p>`; }
    });
    // What each of the GM's voices is missing here, counted once the books are read.
    for (const v of mine) {
      L.voiceMissingHere(v.id).then((missing) => {
        const label = container.querySelector(`.lk-voice-missing-count[data-voice="${CSS.escape(v.id)}"]`);
        // 1.86.0: Size Up lines kept here know no creature: the row says so, with the button that puts it right.
        if (L.isSizeUpBook?.(L.monsterBookNow?.(`custom:${v.id}`))) {
          if (label) label.textContent = t("LOREKEEPER.Voices.MisfiledRow");
          const fix = container.querySelector(`button[data-lk="voiceMissing"][data-voice="${CSS.escape(v.id)}"]`);
          if (fix) { fix.dataset.lk = "voiceFix"; fix.textContent = t("LOREKEEPER.Voices.MisfiledFix", { voice: v.name }); fix.hidden = false; }
          return;
        }
        if (label) label.textContent = missing.length ? t("LOREKEEPER.Voices.Missing", { count: missing.length }) : t("LOREKEEPER.Voices.MissingNone");
        const btn = container.querySelector(`button[data-lk="voiceMissing"][data-voice="${CSS.escape(v.id)}"]`);
        if (btn) btn.hidden = !missing.length;
      }).catch((err) => warn("missing here", err));
    }
  };

  /** The voices list's buttons, from the Settings tab's panel (ink.js routes them here). */
  L.voiceAction = async (act, data, host) => {
    if (act === "voiceInstall") return globalThis.document?.querySelector?.('.lk-voice-install input[type="file"]')?.click();
    if (act === "voiceDownload") return L.downloadVoice(data.voice);
    if (act === "voiceMissing") return L.downloadMissing(data.voice);
    if (act === "voiceFix") { if (await L.fixMisfiledVoice(data.voice)) host?.rerender?.(); return; }
    if (act === "voiceRemove") { if (await L.removeVoice(data.voice)) host?.rerender?.(); }
    if (act === "voiceWrite") return L.openVoiceWriter(data.voice);
    if (act === "voiceProse") return L.openProseInstall();
    if (act === "voiceCreate") {
      const name = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Voices.Create") }, rejectClose: false,
        content: `<p>${L.escape(t("LOREKEEPER.Voices.CreateAsk"))}</p><input type="text" name="voiceName" autofocus />`,
        ok: { label: t("LOREKEEPER.Voices.Create"), callback: (ev, button) => button.form.elements.voiceName?.value ?? "" } });
      const id = await L.createVoice(name);
      // Put in use when the GM says so (consistency audit): the sage fills its gaps only once it is the world's voice.
      if (id && L.setting("monsterVoice") !== `custom:${id}` && (await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Voices.Create") }, rejectClose: false,
        content: `<p>${L.escape(t("LOREKEEPER.Voices.UseNow", { name: L.installedVoices().find((v) => v.id === id)?.name ?? name }))}</p>` }))) await game.settings.set(L.ID, "monsterVoice", `custom:${id}`);
      if (id) { host?.rerender?.(); L.openVoiceWriter(id); }
      return id;
    }
    return null;
  };

  // Write it, on the warning card: the GM's alone.
  if (typeof Hooks !== "undefined") Hooks.on("renderChatMessageHTML", (message, html) => {
    if (!game.user?.isGM) return;
    for (const btn of html?.querySelectorAll?.("[data-lk-voice-write]") ?? []) {
      // The writing window on that creature (0.59.0).
      btn.addEventListener("click", (ev) => { ev.preventDefault(); L.openVoiceWriter(btn.dataset.voice, btn.dataset.name); });
    }
    for (const btn of html?.querySelectorAll?.("[data-lk-voice-fix]") ?? []) btn.addEventListener("click", (ev) => { ev.preventDefault(); L.fixMisfiledVoice(btn.dataset.lkVoiceFix).catch((err) => warn("voice fix", err)); });
  });
  // ---- The voice library (1.47.0, the owner's B with looks 2 and 3): each Size Up voice with how often it tells a read and
  // how much it says, a sample read of a creature of this world, and voices of the GM's own written in prose. ----
  const esc = (s) => L.escape(String(s ?? ""));
  const OFTEN = ["off", "some", "often"];
  const sizeUpBank = () => L.loadVoiceBank?.() ?? null;
  /** The creatures a sample can read: this world's NPCs no player owns, by name. */
  const sampleActors = () => (game.actors?.contents ?? []).filter((a) => a.type === "npc" && !a.hasPlayerOwner).sort((a, b) => a.name.localeCompare(b.name));
  /** A sample read in one voice (look 2): what a Learned roll sees of the creature, told as that voice tells it, new on each `n`. */
  L.sizeUpSample = async (actor, id, n = 0, { used = null, band = "learned", moment = null } = {}) => {
    if (!actor) return [];
    const rows = L.sizeUpRowsNow(), own = String(id).startsWith("own:") ? L.sizeUpOwnVoices().find((v) => L.ownSizeUpKey(v.id) === id) : null;
    const told = { id, own, much: rows[id]?.much ?? "full", minds: own ? own.base : id, mixed: false };
    const facts = L.factConfig(L.setting("sizeUpFacts") ?? {});
    const extra = [L.voiceSizeFact(actor.system?.traits?.size)].filter(Boolean);
    return (await L.voicedLines((w) => L.observeLines(actor, { band: "learned", t: w, facts }), { actor, seed: `sample|${actor.id}|${n}`, t, extra, band, moment, name: actor.name, told, used })) ?? [];
  };
  const saveRows = async (rows) => { try { await game.settings.set(L.ID, "sizeUpVoices", rows); } catch (err) { warn("Size Up voices", err); } };
  // ---- Who tells the reads, as one choice (1.87.0) ----
  const tellerNow = () => L.tellerChoice(L.setting("sizeUpVoices") ?? {}, { on: L.setting("sizeUpVoice") !== false, ids: L.sizeUpVoiceIds(), campaign: L.voiceNameNow() });
  /** The choice as Settings draws it: the campaign's voice, each voice of the library, a mix only while there is one, and plain words. */
  L.tellerPick = () => {
    const value = tellerNow();
    return { value, choices: [["auto", t("LOREKEEPER.Teller.Auto", { name: L.sizeUpVoiceName(L.voiceNameNow(), t) })], ...L.sizeUpVoiceIds().filter((id) => id !== "plain").map((id) => [id, L.sizeUpVoiceName(id, t)]),
      ...(value === "plain" ? [["plain", L.sizeUpVoiceName("plain", t)]] : []), ...(value === "mix" ? [["mix", t("LOREKEEPER.Teller.Mix")]] : []), ["off", t("LOREKEEPER.Teller.Off")]] };
  };
  /** The choice saved. Off leaves the library as it was, so choosing again brings it back. */
  L.setTellerNow = async (id) => {
    if (!game.user?.isGM || id === "mix") return false;
    if (id === "off") { await game.settings.set(L.ID, "sizeUpVoice", false); return true; }
    const ids = L.sizeUpVoiceIds();
    if (id !== "auto" && !ids.includes(id)) return false;
    await saveRows(L.tellerRows(id, L.setting("sizeUpVoices") ?? {}, { ids, campaign: L.voiceNameNow() }));
    if (L.setting("sizeUpVoice") === false) await game.settings.set(L.ID, "sizeUpVoice", true);
    return true;
  };
  const fileName = (name) => `${String(name ?? "voice").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "voice"}.md`;
  /** A voice as prose, to download or to copy from: a voice of your own as written, one that ships from its lines. */
  L.sizeUpProseOf = async (id) => {
    const own = String(id).startsWith("own:") ? L.sizeUpOwnVoices().find((v) => L.ownSizeUpKey(v.id) === id) : null;
    if (own) return own.prose;
    const bank = await sizeUpBank();
    return L.sizeUpVoiceToProse(bank?.voices?.[id] ?? {}, { name: L.sizeUpVoiceName(id, t), base: L.sizeUpVoiceName(id, t) });
  };

  let libWin = null;
  const libClass = () => class LorekeeperSizeUpVoices extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-sizeup-voices", tag: "div", classes: ["lorekeeper", "lorekeeper-sizeup-voices"],
      window: { title: "LOREKEEPER.SizeLib.Title", icon: "fa-solid fa-book-open-reader", resizable: true }, position: { width: 820, height: 640 } };
    pick = null; actorId = null; n = 0;
    async _renderHTML() {
      const rows = L.sizeUpRowsNow(), ids = Object.keys(rows);
      if (!ids.includes(this.pick)) this.pick = ids.find((id) => rows[id].often !== "off") ?? ids[0];
      const id = this.pick, row = rows[id], own = String(id).startsWith("own:") ? L.sizeUpOwnVoices().find((v) => L.ownSizeUpKey(v.id) === id) : null;
      const actors = sampleActors();
      if (!actors.some((a) => a.id === this.actorId)) this.actorId = actors[0]?.id ?? null;
      const actor = actors.find((a) => a.id === this.actorId) ?? null;
      const sample = actor ? await L.sizeUpSample(actor, id, this.n) : [];
      const sum = (r) => `${t(`LOREKEEPER.SizeLib.Often.${r.often}`)} · ${t(`LOREKEEPER.SizeLib.Much.${r.much}`)}`;
      const list = ids.map((v) => `<button type="button" class="lk-sl-row${v === id ? " on" : ""}${rows[v].often === "off" ? " off" : ""}" data-lk-sl-pick="${esc(v)}"><b>${esc(L.sizeUpVoiceName(v, t))}</b>`
        + `${v.startsWith("own:") ? ` <span class="lk-sl-own">${esc(t("LOREKEEPER.SizeLib.Yours"))}</span>` : ""}<span class="lk-sl-sum">${esc(sum(rows[v]))}</span></button>`).join("");
      const seg = (kind, keys, now) => `<div class="lk-sl-seg" role="group">${keys.map((k) => `<button type="button" data-lk-sl-${kind}="${k}" aria-pressed="${k === now}"${k === now ? ' class="on"' : ""}>${esc(t(`LOREKEEPER.SizeLib.${kind === "often" ? "Often" : "Much"}.${k}`))}</button>`).join("")}</div>`;
      const written = own ? L.sizeUpWritten(L.sizeUpVoiceFromProse(own.prose)) : null;
      const about = own ? t("LOREKEEPER.SizeLib.OwnAbout", { base: L.sizeUpVoiceName(own.base, t), n: written.written, of: written.of }) : t(`LOREKEEPER.SizeLib.About.${id}`);
      const off = L.setting("sizeUpVoice") === false ? `<p class="lk-sl-note">${esc(t("LOREKEEPER.SizeLib.SwitchedOff"))}</p>` : !ids.some((v) => rows[v].often !== "off") ? `<p class="lk-sl-note">${esc(t("LOREKEEPER.SizeLib.AllOff"))}</p>` : "";
      const choose = actors.length ? `<label class="lk-sl-reading">${esc(t("LOREKEEPER.SizeLib.Reading"))} <select data-lk-sl="actor">${actors.map((a) => `<option value="${esc(a.id)}"${a.id === this.actorId ? " selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label><button type="button" data-lk-sl="again"><i class="fa-solid fa-rotate"></i> ${esc(t("LOREKEEPER.SizeLib.Again"))}</button>` : "";
      const read = actor ? (sample.length ? `<div class="lk-sl-sample"><p class="lk-told-by">${esc(t("LOREKEEPER.SizeLib.ToldBy", { name: L.sizeUpVoiceName(id, t) }))}</p><p>${esc(sample.join(" "))}</p></div>` : `<p class="lk-sl-note">${esc(t("LOREKEEPER.SizeLib.NoSample"))}</p>`) : `<p class="lk-sl-note">${esc(t("LOREKEEPER.SizeLib.NoActors"))}</p>`;
      const tools = `<button type="button" data-lk-sl="lines"><i class="fa-solid fa-align-left"></i> ${esc(t("LOREKEEPER.VoiceLines.OpenThese"))}</button>` + (own
        ? `<button type="button" data-lk-sl="edit"><i class="fa-solid fa-pen-nib"></i> ${esc(t("LOREKEEPER.SizeLib.Edit"))}</button><button type="button" data-lk-sl="download"><i class="fa-solid fa-download"></i> ${esc(t("LOREKEEPER.Voices.Download"))}</button><button type="button" data-lk-sl="remove"><i class="fa-solid fa-trash"></i> ${esc(t("LOREKEEPER.Voices.Remove"))}</button>`
        : `<button type="button" data-lk-sl="download"><i class="fa-solid fa-download"></i> ${esc(t("LOREKEEPER.SizeLib.DownloadProse"))}</button>`);
      return `<div class="lk-sl"><p class="lk-muted">${esc(t("LOREKEEPER.SizeLib.Lead"))}</p>${off}<div class="lk-sl-body">`
        + `<div class="lk-sl-list">${list}<div class="lk-sl-add"><span>${esc(t("LOREKEEPER.SizeLib.Add"))}</span>`
        + `<button type="button" data-lk-sl="prose"><i class="fa-solid fa-feather"></i> ${esc(t("LOREKEEPER.SizeLib.FromProse"))}</button>`
        + `<button type="button" data-lk-sl="pickfile"><i class="fa-solid fa-file-import"></i> ${esc(t("LOREKEEPER.SizeLib.FromFile"))}</button><input type="file" data-lk-sl="file" accept=".md,.txt,text/plain,text/markdown" hidden />`
        + `<button type="button" data-lk-sl="copy"><i class="fa-solid fa-copy"></i> ${esc(t("LOREKEEPER.SizeLib.Copy", { name: L.sizeUpVoiceName(id, t) }))}</button></div>`
        + `<button type="button" class="lk-sl-reset" data-lk-sl="reset">${esc(t("LOREKEEPER.SizeLib.Reset"))}</button></div>`
        + `<div class="lk-sl-main"><h3>${esc(L.sizeUpVoiceName(id, t))}</h3><p class="lk-muted">${esc(about)}</p><div class="lk-sl-readrow">${choose}</div>${read}`
        + `<div class="lk-sl-set"><span>${esc(t("LOREKEEPER.SizeLib.OftenLabel"))}</span>${seg("often", OFTEN, row.often)}<span>${esc(t("LOREKEEPER.SizeLib.MuchLabel"))}</span>${seg("much", L.SIZEUP_MUCH, row.much)}</div>`
        + `<p class="lk-muted">${esc(t("LOREKEEPER.SizeLib.MuchHint"))}</p><div class="lk-sl-tools">${tools}</div></div></div></div>`;
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      const rerender = () => this.render();
      const setRow = async (patch) => { const rows = L.sizeUpRowsNow(); rows[this.pick] = { ...rows[this.pick], ...patch }; await saveRows(rows); rerender(); };
      content.addEventListener("click", async (ev) => {
        const b = ev.target.closest?.("button");
        if (!b) return;
        if (b.dataset.lkSlPick) { this.pick = b.dataset.lkSlPick; this.n = 0; return rerender(); }
        if (b.dataset.lkSlOften) return setRow({ often: b.dataset.lkSlOften });
        if (b.dataset.lkSlMuch) return setRow({ much: b.dataset.lkSlMuch });
        const act = b.dataset.lkSl, id = this.pick;
        if (act === "pickfile") return content.querySelector('[data-lk-sl="file"]')?.click();
        if (act === "again") { this.n += 1; return rerender(); }
        if (act === "lines") return L.openVoiceLines({ v: id });
        if (act === "prose") return L.openSizeUpWriter();
        if (act === "copy") return L.openSizeUpWriter({ copyOf: id });
        if (act === "edit") return L.openSizeUpWriter({ edit: id });
        if (act === "download") return foundry.utils.saveDataToFile(await L.sizeUpProseOf(id), "text/markdown", fileName(L.sizeUpVoiceName(id, t)));
        if (act === "reset") { await saveRows({}); this.pick = null; return rerender(); }
        if (act === "remove") {
          const name = L.sizeUpVoiceName(id, t);
          if (!(await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Voices.Remove") }, rejectClose: false, content: `<p>${esc(t("LOREKEEPER.SizeLib.RemoveAsk", { name }))}</p>` }))) return;
          try {
            await game.settings.set(L.ID, "sizeUpOwnVoices", L.sizeUpOwnVoices().filter((v) => L.ownSizeUpKey(v.id) !== id));
            const saved = foundry.utils.deepClone(L.setting("sizeUpVoices") ?? {}); delete saved[id]; await saveRows(saved);
            ui.notifications?.info?.(t("LOREKEEPER.Voices.Removed", { name }));
          } catch (err) { warn("remove a Size Up voice", err); }
          this.pick = null; return rerender();
        }
      });
      content.querySelector('[data-lk-sl="actor"]')?.addEventListener("change", (ev) => { this.actorId = ev.target.value; this.n = 0; rerender(); });
      content.querySelector('[data-lk-sl="file"]')?.addEventListener("change", async (ev) => {
        const f = ev.target?.files?.[0];
        if (f) L.openSizeUpWriter({ text: await f.text(), name: f.name.replace(/\.[^.]+$/, "") });
      });
    }
  };
  /** The voice library, the GM's alone; `pick` opens it on one voice. */
  L.openSizeUpVoices = (pick = null) => {
    if (!game.user?.isGM) return null;
    libWin ??= new (libClass())();
    if (pick) libWin.pick = pick;
    libWin.render({ force: true });
    return libWin;
  };
  if (typeof Hooks !== "undefined") for (const hook of ["createSetting", "updateSetting"]) Hooks.on(hook, (st) => {
    if ([`${L.ID}.sizeUpVoices`, `${L.ID}.sizeUpOwnVoices`, `${L.ID}.sizeUpVoice`].includes(st?.key) && libWin?.rendered) libWin.render();
  });

  // ---- Voices and tells (1.83.0, the owner's picks C and B): a page of the Settings tab with two views. Read and fix draws a
  // sample read and opens the line behind any sentence pressed; The checklist lists every line, to search, reword and tick off. ----
  const D = (k, d) => t(`LOREKEEPER.VoiceDesk.${k}`, d);
  /** Voices and tells on the card's strip and its contents (1.85.0): whose voice tells the reads now, how many lines the GM has changed, and the ways in. */
  L.voicesFront = () => {
    const mine = (L.setting("voiceEdits") ?? []).length, who = tellerNow();
    // 1.87.0: the voice the GM chose, not the campaign's (it named the Skald whoever was telling).
    const name = who === "mix" ? D("Front.Mix") : L.sizeUpVoiceName(who === "auto" ? L.voiceNameNow?.() ?? L.VOICES[0] : who, t);
    return { title: D("Front.Title"), sub: D("Front.Sub"), lead: D("Front.Lead"),
      now: who === "off" ? D("Front.Off") : D(mine === 1 ? "Front.NowOne" : mine ? "Front.NowMine" : "Front.Now", { name, n: mine }),
      lines: [...["read", "list", "files"].map((v) => ({ action: "openVoices", view: v, label: D(`View.${v}`), hint: D(`Lead.${v}`) })),
        { action: "openVoiceLines", label: D("Whole"), hint: t("LOREKEEPER.Room.Hint.table.voices") }, { action: "openCast", label: D("Front.Cast"), hint: D("Front.CastHint") }] };
  };
  /** Which of the page's three views it opens on. */
  L.voiceDeskView = (v) => { desk.view = ["list", "files"].includes(v) ? v : "read"; desk.held = null; };
  /** A row as every settings page draws one: the words on the left, the control on the right. */
  const deskRow = (label, hint, control) => `<div class="lk-set-row"><span class="lk-set-words"><b>${esc(label)}</b><small>${esc(hint)}</small></span>${control}</div>`;
  const VD_STEP = 40;
  const desk = { el: null, view: "read", voice: null, who: "person", n: 0, actorId: null, sel: null, edit: null, drafts: new Map(), show: "look", part: "", in: "", to: "", query: "", limit: VD_STEP, held: null, ticks: null, scroll: 0, turn: 0, out: "", paste: "", docs: [], next: 0, fresh: null };
  const isOwn = (v) => String(v).startsWith("own:");
  const ownOf = (v) => L.sizeUpOwnVoices().find((o) => L.ownSizeUpKey(o.id) === v) ?? null;
  let rowsFrom = null, rowsKey = "", rowsNow = [];
  const checkedNow = () => desk.ticks ?? (Array.isArray(L.setting("voiceChecked")) ? L.setting("voiceChecked") : []);
  /** Every line as it stands, worked out again only when something changed. */
  const deskRows = async () => {
    const bank = await L.loadVoiceBankShipped?.();
    if (!bank) return null;
    const edits = L.setting("voiceEdits") ?? [], checked = checkedNow(), own = L.sizeUpOwnVoices(), key = JSON.stringify([edits, checked, own]);
    if (bank !== rowsFrom || key !== rowsKey) { rowsNow = L.voiceDeskRows(bank, { edits, checked, own }); rowsFrom = bank; rowsKey = key; }
    return rowsNow;
  };
  const placeWords = (to) => { const p = L.voicePlace(to); return D(`Place.${p.key}`, p.data ?? {}); };
  const flagsHtml = (r) => [...(r.checked ? [] : r.flags).map((f) => `<span class="lk-vd-flag">${esc(D(`Flag.${f}`))}</span>`), r.mine ? `<span class="lk-vd-good">${esc(D("Yours"))}</span>` : "", r.off ? `<span class="lk-vd-flag">${esc(D("IsOff"))}</span>` : "", r.checked ? `<span class="lk-vd-good">${esc(D("Checked"))}</span>` : ""].join("");
  /** How a line being written is told of a person, when it says "it". */
  const personSays = (r, x) => {
    if (/^_people\//.test(r.to) || !/\b(?:it|its|itself)\b/i.test(x)) return "";
    const twins = rowsFrom?.people?.[isOwn(r.v) ? ownOf(r.v)?.base : r.v] ?? {}, twin = twins[r.o] === "" ? "" : x === r.o && twins[r.o] ? twins[r.o] : L.personTwin(x, L.twinVerbs(twins));
    return twin ? D("OfPerson", { line: L.sayPerson(twin, "she") }) : twin === "" ? D("NotOfPerson") : "";
  };
  const problemWords = (ready) => ready.problems.map((p) => D(`Problem.${p.reason}`, { word: `{${p.word ?? ""}}` })).join(" ");
  const editorHtml = (r) => {
    const x = desk.drafts.get(r.id) ?? r.x, { needs, may } = L.voiceLineWords(r.to), ready = L.voiceLineReady(r.to, x);
    return `<div class="lk-vd-edit"><label><span>${esc(D("Rewrite"))}</span><textarea data-lk-vd-text="${esc(r.id)}" rows="3" spellcheck="true">${esc(x)}</textarea></label>`
      + `<p class="lk-muted lk-vd-person" aria-live="polite">${esc(personSays(r, ready.x))}</p>`
      + (needs.length ? `<p class="lk-muted">${esc(D("Needs", { words: needs.map((w) => `{${w}}`).join(", ") }))}</p>` : may.length ? `<p class="lk-muted">${esc(D("May", { words: may.map((w) => `{${w}}`).join(", ") }))}</p>` : "")
      + `<p class="lk-vd-problem" role="alert"></p><div class="lk-vd-bar"><button type="button" data-lk-vd="save" data-id="${esc(r.id)}">${esc(D("Save"))}</button><button type="button" data-lk-vd="cancel" data-id="${esc(r.id)}">${esc(D("Cancel"))}</button>`
      + (r.mine && r.o ? `<button type="button" data-lk-vd="orig" data-id="${esc(r.id)}">${esc(D("Original"))}</button>` : "") + (!r.fresh && (isOwn(r.v) || (r.mine && !r.o)) ? `<button type="button" data-lk-vd="orig" data-id="${esc(r.id)}">${esc(D("Remove"))}</button>` : "") + `</div></div>`;
  };
  const offBtn = (r) => (r.o && !isOwn(r.v) ? `<button type="button" data-lk-vd="off" data-id="${esc(r.id)}">${esc(D(r.off ? "SwitchOn" : "SwitchOff"))}</button>` : "");
  const tickBtn = (r) => `<button type="button" data-lk-vd="tick" data-id="${esc(r.id)}" aria-pressed="${r.checked}"${r.checked ? ' class="on"' : ""}>${esc(D("Checked"))}</button>`;
  const seg = (act, list, now) => `<div class="lk-vd-seg" role="group">${list.map(([id, label]) => `<button type="button" data-lk-vd="${act}" data-id="${esc(id)}" aria-pressed="${id === now}"${id === now ? ' class="on"' : ""}>${esc(label)}</button>`).join("")}</div>`;
  const voiceList = () => L.sizeUpVoiceIds().map((v) => [v, L.sizeUpVoiceName(v, t)]);

  /** A sample read of a person: each tell opened in the voice's words, with its remark after it. */
  const personSample = (rows) => {
    const of = (to) => rows.filter((r) => r.to === to && !r.off), at = (list, k = 0) => (list.length ? list[(desk.n + k) % list.length] : null);
    const level = ["mid", "low", "high"];
    return [["look", 0], ["tell", 1], ["heart", 2], ["again", 0], ["missed", 0]].map(([kind, k]) => {
      const frame = kind === "missed" ? null : at(of(`_people/frames/${level[(desk.n + k) % 3]}`), k), said = D(`Sample.${kind}`), remark = at(of(`_people/remarks/${kind}`));
      return { cuts: [...(frame ? [{ s: `${frame.x} `, row: frame }] : []), { s: `${said} `, row: null }, ...(remark ? [{ s: remark.x, row: remark }] : [])] };
    });
  };
  const creatureSample = async (rows, actor) => {
    const used = new Set(), bands = ["learned", "common", "secret"], moments = [null, ...L.VOICE_MOMENTS];
    const lines = await L.sizeUpSample(actor, desk.voice, desk.n, { used, band: bands[desk.n % 3], moment: moments[desk.n % moments.length] });
    const mine = rows.filter((r) => !r.off && used.has(r.x)), twins = (await L.loadVoiceBank())?.people?.[isOwn(desk.voice) ? ownOf(desk.voice)?.base : desk.voice] ?? null;
    return lines.map((s) => ({ cuts: L.voiceLineCuts(s, mine, twins) }));
  };
  const wholeBtn = () => `<button type="button" data-lk-vd="whole"><i class="fa-solid fa-align-left"></i> ${esc(D("Whole"))}</button>`;
  const readView = async (all) => {
    if (!L.sizeUpVoiceIds().includes(desk.voice)) { const now = L.voiceNameNow?.(); desk.voice = L.VOICES.includes(now) ? now : L.VOICES[0]; }
    const rows = all.filter((r) => r.v === desk.voice), actors = sampleActors();
    if (!actors.some((a) => a.id === desk.actorId)) desk.actorId = actors[0]?.id ?? null;
    const actor = actors.find((a) => a.id === desk.actorId) ?? null;
    const said = desk.who === "person" ? personSample(rows) : actor ? await creatureSample(rows, actor) : [];
    const shown = said.flatMap((x) => x.cuts).map((c) => c.row).filter(Boolean);
    const r = all.find((x) => x.id === desk.sel && x.v === desk.voice) ?? shown[0] ?? null;
    desk.sel = r?.id ?? null;
    const mute = desk.who === "person" && !rows.some((x) => x.part === "people");
    const card = mute ? `<p class="lk-muted">${esc(D("NoPeople"))}</p>` : said.length ? said.map((x) => `<p>${x.cuts.map((c) => (c.row ? `<button type="button" class="lk-vd-said${c.row.id === desk.sel ? " on" : ""}" data-lk-vd="sel" data-id="${esc(c.row.id)}" aria-pressed="${c.row.id === desk.sel}">${esc(c.s.trim())}</button> ` : `<span>${esc(c.s)}</span>`)).join("")}</p>`).join("")
      : `<p class="lk-muted">${esc(desk.who === "creature" && !actor ? t("LOREKEEPER.SizeLib.NoActors") : t("LOREKEEPER.SizeLib.NoSample"))}</p>`;
    const choose = desk.who === "creature" && actors.length ? `<select data-lk-vd-set="actorId" aria-label="${esc(t("LOREKEEPER.SizeLib.Reading"))}">${actors.map((a) => `<option value="${esc(a.id)}"${a.id === desk.actorId ? " selected" : ""}>${esc(a.name)}</option>`).join("")}</select>` : "";
    return deskRow(D("Row.Voice"), D("Row.VoiceHint"), `<select data-lk-vd-set="voice" aria-label="${esc(D("Row.Voice"))}">${voiceList().map(([v, label]) => `<option value="${esc(v)}"${v === desk.voice ? " selected" : ""}>${esc(label)}</option>`).join("")}</select>`)
      + deskRow(D("Row.Sample"), D("Row.SampleHint"), seg("who", [["person", D("Who.person")], ["creature", D("Who.creature")]], desk.who)) + (choose ? deskRow(t("LOREKEEPER.SizeLib.Reading"), D("Row.ReadingHint"), choose) : "")
      + `<div class="lk-vd-two"><div class="lk-vd-card"><p class="lk-told-by">${esc(t("LOREKEEPER.SizeLib.ToldBy", { name: L.sizeUpVoiceName(desk.voice, t) }))}</p><h4>${esc(desk.who === "person" ? D("Sample.Name") : actor?.name ?? "")}</h4>${card}<p class="lk-muted">${esc(D("PressHint"))}</p></div>`
      + (r ? `<div class="lk-vd-line"><h4>${esc(placeWords(r.to))}</h4><p class="lk-vd-flags">${flagsHtml(r) || `<span class="lk-muted">${esc(D("NoProblems"))}</span>`}</p>${editorHtml(r)}<div class="lk-vd-bar">${offBtn(r)}${tickBtn(r)}<button type="button" data-lk-vd="like" data-id="${esc(r.id)}">${esc(D("Like"))}</button></div></div>` : "") + `</div>`
      + `<div class="lk-vd-bar lk-vd-foot"><button type="button" data-lk-vd="next"><i class="fa-solid fa-rotate"></i> ${esc(D("Next"))}</button>${wholeBtn()}</div>`;
  };
  /** The checklist's rows. A line ticked, switched off or reworded stays where it is until the filters change, so nothing jumps away. */
  const listRows = (all) => {
    if (!desk.held) desk.held = L.voiceDeskFilter(all, { voice: desk.in, part: desk.part, to: desk.to, show: desk.show, query: desk.query }).map((r) => r.id);
    const by = new Map(all.map((r) => [r.id, r]));
    return desk.held.map((id) => by.get(id)).filter(Boolean);
  };
  const listHtml = (all) => {
    const rows = listRows(all), within = L.voiceDeskFilter(all, { voice: desk.in, part: desk.part, to: desk.to, show: "all" }), done = within.filter((r) => r.checked).length;
    const row = (r) => `<li class="lk-vd-row${r.off ? " off" : ""}"><div class="lk-vd-words"><p>${esc(r.x)}</p><small>${esc(L.sizeUpVoiceName(r.v, t))} · ${esc(placeWords(r.to))}</small> ${flagsHtml(r)}</div>`
      + `<div class="lk-vd-bar"><button type="button" data-lk-vd="edit" data-id="${esc(r.id)}" aria-expanded="${desk.edit === r.id}">${esc(D("Edit"))}</button>${offBtn(r)}${tickBtn(r)}</div>${desk.edit === r.id ? editorHtml(r) : ""}</li>`;
    return `<p class="lk-muted lk-vd-count">${esc(D("Count", { done, of: within.length, shown: rows.length }))}</p><progress max="${Math.max(1, within.length)}" value="${done}" aria-label="${esc(D("Progress"))}"></progress>`
      + (desk.fresh ? `<div class="lk-vd-fresh"><b>${esc(D("NewLine", { what: placeWords(desk.fresh.to), name: L.sizeUpVoiceName(desk.fresh.v, t) }))}</b>${editorHtml(desk.fresh)}</div>` : "")
      + (rows.length ? `<ul class="lk-vd-list">${rows.slice(0, desk.limit).map(row).join("")}</ul>` : `<p class="lk-muted">${esc(D(desk.show === "look" && !desk.query ? "NoneLook" : "None"))}</p>`)
      + `<div class="lk-vd-bar">${rows.length > desk.limit ? `<button type="button" data-lk-vd="more">${esc(D("More", { n: Math.min(VD_STEP, rows.length - desk.limit) }))}</button>` : ""}`
      + `${rows.slice(0, desk.limit).some((r) => !r.checked) ? `<button type="button" data-lk-vd="tickAll">${esc(D("TickAll"))}</button>` : ""}${desk.to && desk.in && !desk.fresh ? `<button type="button" data-lk-vd="add"><i class="fa-solid fa-plus"></i> ${esc(D("Add"))}</button>` : ""}</div>`;
  };
  const listView = (all) => {
    const pick = (key, list) => `<select data-lk-vd-set="${key}" aria-label="${esc(D(`Pick.${key}`))}">${list.map(([id, label]) => `<option value="${esc(id)}"${id === desk[key] ? " selected" : ""}>${esc(label)}</option>`).join("")}</select>`;
    return `<div class="lk-vd-bar lk-vd-filters"><input type="search" data-lk-vd-query placeholder="${esc(D("Search"))}" aria-label="${esc(D("Search"))}" value="${esc(desk.query)}" />`
      + pick("in", [["", D("AllVoices")], ...voiceList()]) + pick("part", [["", D("Part.all")], ...["size", "people", "self"].map((p) => [p, D(`Part.${p}`)])]) + pick("show", L.VOICE_SHOWS.map((s) => [s, D(`Show.${s}`)])) + `</div>`
      + (desk.to ? `<div class="lk-vd-bar"><button type="button" data-lk-vd="clearTo" title="${esc(D("ClearTo"))}">${esc(placeWords(desk.to))} <i class="fa-solid fa-xmark"></i></button></div>` : "")
      + `<div data-lk-vd-list>${listHtml(all)}</div>`;
  };
  // Files and paste (1.83.0, the owner's ask): a voice copied or saved out as text; files and pastes read in, compared line by
  // line, and saved over a voice or as a new one. Nothing is changed until Save.
  const baseOf = (v) => (isOwn(v) ? ownOf(v)?.base ?? "plain" : v);
  const voiceText = (v, all) => L.voiceTextOf(L.voiceRowLists(all.filter((r) => r.v === v)), { name: L.sizeUpVoiceName(v, t), base: t(`LOREKEEPER.SizeLib.${baseOf(v)}`), words: placeWords });
  const takeIn = (text, name = "") => {
    const got = L.voiceTextRead(text, { name }).map((d) => { const into = L.voiceNamed(d.name, L.sizeUpOwnVoices(), t) ?? "new"; return { ...d, id: String(++desk.next), into, base: d.base ?? "plain", drop: false }; });
    desk.docs.push(...got);
    return got.length;
  };
  const diffOf = (d, all) => L.voiceTextDiff(d, d.into === "new" ? [] : all.filter((r) => r.v === d.into), { shipped: L.VOICES.includes(d.into) });
  const canSave = (d, diff) => (d.into === "new" ? !!d.name.trim() && !L.voiceNamed(d.name, L.sizeUpOwnVoices(), t) && diff.added.length > 0 : diff.changed.length + diff.added.length + (d.drop ? diff.missing.length : 0) > 0);
  const docHtml = (d, all) => {
    const diff = diffOf(d, all), isNew = d.into === "new", some = (list, line) => `<ul class="lk-vd-found">${list.slice(0, 60).map((x) => `<li>${line(x)}</li>`).join("")}${list.length > 60 ? `<li class="lk-muted">${esc(D("AndMore", { n: list.length - 60 }))}</li>` : ""}</ul>`;
    const fold = (kind, list, line, open = false) => (list.length ? `<details data-lk-vd-fold="${esc(`${d.id}|${kind}`)}"${(d.open ?? {})[kind] ?? open ? " open" : ""}><summary>${esc(D(`Found.${kind}`, { n: list.length }))}</summary>${some(list, line)}</details>` : "");
    const where = (to) => `<small>${esc(placeWords(to))}</small>`, at = (n) => `<small>${esc(D("AtLine", { n }))}</small> `;
    return `<section class="lk-vd-doc"><h4>${esc(d.name || D("NoName"))}</h4><div class="lk-vd-bar"><label>${esc(D("Into"))} <select data-lk-vd-doc="into|${d.id}">${[["new", D("IntoNew")], ...voiceList()].map(([v, label]) => `<option value="${esc(v)}"${v === d.into ? " selected" : ""}>${esc(label)}</option>`).join("")}</select></label>`
      + (isNew ? `<label>${esc(t("LOREKEEPER.SizeLib.Name"))} <input type="text" maxlength="60" data-lk-vd-name="${d.id}" value="${esc(d.name)}" /></label><label>${esc(t("LOREKEEPER.SizeLib.BuiltOn"))} <select data-lk-vd-doc="base|${d.id}">${L.VOICES.map((v) => `<option value="${v}"${v === d.base ? " selected" : ""}>${esc(L.sizeUpVoiceName(v, t))}</option>`).join("")}</select></label>` : "") + `</div>`
      + `<p>${esc(D(isNew ? "SumNew" : "Sum", { read: d.items.length, same: diff.same, changed: diff.changed.length, added: diff.added.length }))}</p>`
      + (isNew && L.voiceNamed(d.name, L.sizeUpOwnVoices(), t) ? `<p class="lk-vd-problem">${esc(D("NameTaken"))}</p>` : isNew ? `<p class="lk-muted">${esc(D("NewHint"))}</p>` : "")
      + fold("problems", diff.problems, (p) => `${at(p.n)}${esc(D(`Problem.${p.reason}`, { word: `{${p.word ?? ""}}`, heading: p.heading ?? "" }))}${p.x ? ` <q>${esc(p.x)}</q>` : ""}`, true)
      + fold("changed", diff.changed, (c) => `<s>${esc(c.row.x)}</s><br />${esc(c.x)} ${where(c.row.to)}`, true)
      + (isNew ? "" : fold("added", diff.added, (a) => `${esc(a.x)} ${where(a.to)}`, true)) + fold("missing", diff.missing, (r) => `${esc(r.x)} ${where(r.to)}`)
      + fold("look", diff.look, (x) => `${at(x.n)}${esc(x.x)} ${x.flags.map((f) => `<span class="lk-vd-flag">${esc(D(`Flag.${f}`))}</span>`).join("")}`)
      + (diff.missing.length ? `<label class="lk-vd-drop"><input type="checkbox" data-lk-vd-doc="drop|${d.id}"${d.drop ? " checked" : ""} /> ${esc(D(isOwn(d.into) ? "DropOwn" : "Drop"))}</label>` : "")
      + `<div class="lk-vd-bar"><button type="button" data-lk-vd="docSave" data-id="${d.id}"${canSave(d, diff) ? "" : " disabled"}>${esc(D(isNew ? "SaveNew" : "SaveInto", { name: isNew ? d.name : L.sizeUpVoiceName(d.into, t) }))}</button><button type="button" data-lk-vd="docDrop" data-id="${d.id}">${esc(D("TakeOut"))}</button></div></section>`;
  };
  const filesView = (all) => `${outHtml()}${inHtml(all)}`;
  const outHtml = () => {
    if (!L.sizeUpVoiceIds().includes(desk.out)) desk.out = L.sizeUpVoiceIds().includes(desk.in) ? desk.in : L.VOICES[0];
    return `<h4>${esc(D("OutHead"))}</h4><div class="lk-vd-bar"><select data-lk-vd-set="out" aria-label="${esc(D("Pick.in"))}">${voiceList().map(([v, label]) => `<option value="${esc(v)}"${v === desk.out ? " selected" : ""}>${esc(label)}</option>`).join("")}</select>`
      + `<button type="button" data-lk-vd="copy"><i class="fa-solid fa-copy"></i> ${esc(D("Copy"))}</button><button type="button" data-lk-vd="download"><i class="fa-solid fa-download"></i> ${esc(D("Download"))}</button><button type="button" data-lk-vd="downloadAll">${esc(D("DownloadAll"))}</button></div>`;
  };
  const inHtml = (all) => `<h4>${esc(D("InHead"))}</h4><textarea class="lk-vd-paste" data-lk-vd-paste rows="7" spellcheck="false" placeholder="${esc(D("PastePlaceholder"))}" aria-label="${esc(D("InHead"))}">${esc(desk.paste)}</textarea>`
      + `<div class="lk-vd-bar"><button type="button" data-lk-vd="readPaste">${esc(D("ReadPaste"))}</button><button type="button" data-lk-vd="pickFiles"><i class="fa-solid fa-file-import"></i> ${esc(D("PickFiles"))}</button><input type="file" data-lk-vd-files multiple accept=".txt,.md,text/plain,text/markdown" hidden />`
      + (desk.docs.length > 1 ? `<button type="button" data-lk-vd="docSaveAll">${esc(D("SaveAll", { n: desk.docs.length }))}</button>` : "") + `</div>` + desk.docs.map((d) => docHtml(d, all)).join("");
  /** Save one text into its voice; true when it was saved. */
  const saveDoc = async (d, all) => {
    const diff = diffOf(d, all);
    if (!canSave(d, diff)) return false;
    let name = L.sizeUpVoiceName(d.into, t), ok;
    if (L.VOICES.includes(d.into)) ok = await saveEdits(L.voiceTextApply(L.setting("voiceEdits"), d.into, diff, all.filter((r) => r.v === d.into), { drop: d.drop }));
    else {
      name = d.into === "new" ? d.name.trim() : name;
      const own = d.into === "new" ? { id: `${fileName(name).replace(/\.md$/, "")}-${foundry.utils.randomID(4).toLowerCase()}`, name, base: d.base, prose: "" } : ownOf(d.into);
      if (!own) return false;
      ok = await saveOwn({ ...own, prose: ownProse(own, L.ownVoiceLaid(L.ownVoiceLists(own), diff, { drop: d.drop })) });
    }
    if (!ok) return false;
    desk.docs = desk.docs.filter((x) => x !== d);
    ui.notifications?.info?.(D(d.into === "new" ? "SavedNew" : "SavedInto", { name }));
    return true;
  };
  const saveFile = (text, name) => foundry.utils.saveDataToFile(text, "text/plain", `${fileName(name).replace(/\.md$/, "")}.txt`);
  /** The buttons of Files and paste; true when the press was one of them. */
  const onFileClick = async (act, id, all, root = desk.el) => {
    const d = desk.docs.find((x) => x.id === id);
    if (act === "copy") { try { await game.clipboard.copyPlainText(voiceText(desk.out, all)); ui.notifications?.info?.(D("Copied", { name: L.sizeUpVoiceName(desk.out, t) })); } catch (err) { warn("copy a voice", err); ui.notifications?.warn?.(D("NotCopied")); } }
    else if (act === "download") saveFile(voiceText(desk.out, all), L.sizeUpVoiceName(desk.out, t));
    else if (act === "downloadAll") saveFile(L.sizeUpVoiceIds().map((v) => voiceText(v, all)).join("\n"), D("AllFile"));
    else if (act === "pickFiles") root?.querySelector("[data-lk-vd-files]")?.click();
    else if (act === "readPaste") { if (takeIn(desk.paste)) desk.paste = ""; else ui.notifications?.warn?.(D("NothingRead")); await drawDesk(); }
    else if (act === "docDrop") { desk.docs = desk.docs.filter((x) => x !== d); await drawDesk(); }
    else if (act === "docSave") { if (d) await saveDoc(d, all); await drawDesk(); }
    // One after another, each against the lines as the last one left them.
    else if (act === "docSaveAll") { for (const x of [...desk.docs]) await saveDoc(x, await deskRows()); await drawDesk(); }
    else return false;
    return true;
  };
  /** Draw the page again, keeping what is typed, where it was scrolled and what had the focus. */
  const drawDesk = async ({ listOnly = false } = {}) => {
    const el = desk.el, turn = ++desk.turn;
    if (!el) return;
    const all = await deskRows();
    const html = !all ? `<p class="lk-muted">${esc(D("NoLines"))}</p>` : listOnly && desk.view === "list" ? listHtml(all) : `<div class="lk-vd-views" role="group">${["read", "list", "files"].map((v) => `<button type="button" data-lk-vd="view" data-id="${v}" aria-pressed="${v === desk.view}"${v === desk.view ? ' class="on"' : ""}>${esc(D(`View.${v}`))}</button>`).join("")}</div><p class="lk-muted">${esc(D(`Lead.${desk.view}`))}</p>${L.setting("sizeUpVoice") === false ? `<p class="lk-sl-note">${esc(t("LOREKEEPER.SizeLib.SwitchedOff"))}</p>` : ""}${desk.view === "read" ? await readView(all) : `${desk.view === "list" ? listView(all) : filesView(all)}<div class="lk-vd-bar lk-vd-foot">${wholeBtn()}</div>`}`;
    // A later draw has started: this one is stale.
    if (turn !== desk.turn) return;
    const box = listOnly && desk.view === "list" ? el.querySelector("[data-lk-vd-list]") ?? el : el;
    const now = el.contains(document.activeElement) ? document.activeElement : null;
    const key = now && ["lkVdText", "lkVdQuery", "lkVdPaste", "lkVdName", "lkVdDoc", "lkVdSet"].find((k) => k in now.dataset), sel = key ? `[data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${CSS.escape(now.dataset[key])}"]` : now?.dataset?.lkVd ? `[data-lk-vd="${CSS.escape(now.dataset.lkVd)}"]${now.dataset.id ? `[data-id="${CSS.escape(now.dataset.id)}"]` : ""}` : null;
    const caret = key && !["lkVdSet", "lkVdDoc"].includes(key) ? [now.selectionStart, now.selectionEnd] : null, top = el.querySelector(".lk-vd-list")?.scrollTop ?? desk.scroll;
    box.innerHTML = html;
    const list = el.querySelector(".lk-vd-list"); if (list) list.scrollTop = top;
    const back = sel ? el.querySelector(sel) : null;
    if (back) { back.focus({ preventScroll: true }); if (caret) back.setSelectionRange?.(...caret); }
  };
  const saveEdits = async (next) => { try { await game.settings.set(L.ID, "voiceEdits", next); return true; } catch (err) { warn("voices and tells", err); ui.notifications?.error?.(D("NotSaved")); return false; } };
  /** A voice of the GM's own with its lines changed, kept in the voice itself; false when that could not be saved. */
  const saveOwn = async (entry) => {
    const list = L.sizeUpOwnVoices(), have = list.some((o) => o.id === entry.id);
    try { await game.settings.set(L.ID, "sizeUpOwnVoices", have ? list.map((o) => (o.id === entry.id ? entry : o)) : [...list, entry]); return true; } catch (err) { warn("voices and tells", err); ui.notifications?.error?.(D("NotSaved")); return false; }
  };
  const ownProse = (o, lists) => L.voiceTextOf(lists, { name: o.name, base: t(`LOREKEEPER.SizeLib.${L.VOICES.includes(o.base) ? o.base : "plain"}`), words: placeWords });
  /** One line changed: over the voices that ship, or in the GM's own voice. */
  const saveLine = async (c) => {
    if (!isOwn(c.v)) return saveEdits(L.voiceEditPut(L.setting("voiceEdits"), c));
    const own = ownOf(c.v); if (!own) return false;
    const lists = L.ownVoiceLists(own), list = lists.get(c.to) ?? [];
    lists.set(c.to, c.clear ? list.filter((x) => x !== c.o) : c.o ? list.map((x) => (x === c.o ? c.x : x)) : [...list, c.x]);
    return saveOwn({ ...own, prose: ownProse(own, lists) });
  };
  // Ticks are saved together a moment after the last, so ticking down a list is not a save a line.
  let tickTimer = null;
  const saveTicks = async () => { clearTimeout(tickTimer); tickTimer = null; const list = desk.ticks; if (!list) return; try { await game.settings.set(L.ID, "voiceChecked", list); if (desk.ticks === list) desk.ticks = null; } catch (err) { warn("voices and tells", err); ui.notifications?.error?.(D("NotSaved")); } };
  const tick = (rows, on) => { const set = new Set(checkedNow()); for (const r of rows) { const m = L.voiceMark(r.v, r.to, r.x); if (on) set.add(m); else set.delete(m); } desk.ticks = [...set]; clearTimeout(tickTimer); tickTimer = setTimeout(saveTicks, 700); };
  const refilter = () => { desk.held = null; desk.limit = VD_STEP; desk.edit = null; desk.fresh = null; desk.scroll = 0; const list = desk.el?.querySelector(".lk-vd-list"); if (list) list.scrollTop = 0; };
  const onDeskClick = async (ev) => {
    const b = ev.target.closest?.("[data-lk-vd]");
    if (!b || !game.user?.isGM) return;
    const act = b.dataset.lkVd, id = b.dataset.id, all = await deskRows(), r = all?.find((x) => x.id === id) ?? (id === "fresh" ? desk.fresh : null);
    if (act === "whole") return L.openVoiceLines({ v: desk.view === "list" ? desk.in || desk.voice : desk.view === "files" ? desk.out : desk.voice });
    if (act === "view") { desk.view = ["list", "files"].includes(id) ? id : "read"; desk.held = null; return drawDesk(); }
    if (act === "who") { desk.who = id === "creature" ? "creature" : "person"; desk.sel = null; return drawDesk(); }
    if (act === "next") { desk.n += 1; desk.sel = null; return drawDesk(); }
    if (act === "sel") { desk.sel = id; return drawDesk(); }
    if (act === "like" && r) { desk.view = "list"; desk.in = r.v; desk.part = ""; desk.to = r.to; desk.show = "all"; desk.query = ""; refilter(); return drawDesk(); }
    if (act === "clearTo") { desk.to = ""; refilter(); return drawDesk(); }
    if (act === "more") { desk.limit += VD_STEP; return drawDesk({ listOnly: true }); }
    if (act === "edit") { desk.edit = desk.edit === id ? null : id; await drawDesk({ listOnly: true }); return desk.el?.querySelector(`[data-lk-vd-text="${CSS.escape(id)}"]`)?.focus(); }
    if (act === "cancel") { desk.drafts.delete(id); desk.edit = null; if (id === "fresh") desk.fresh = null; return drawDesk(); }
    if (act === "tickAll") { tick(listRows(all).slice(0, desk.limit), true); return drawDesk({ listOnly: true }); }
    if (await onFileClick(act, id, all)) return;
    // A line of the GM's own is written first and kept only when saved, so no one is told a half-written one.
    if (act === "add") {
      desk.fresh = { id: "fresh", v: desk.in, to: desk.to, o: "", x: "", fresh: true }; desk.drafts.delete("fresh");
      await drawDesk({ listOnly: true });
      return desk.el?.querySelector('[data-lk-vd-text="fresh"]')?.focus();
    }
    if (!r) return;
    const place = { v: r.v, to: r.to, o: r.o, was: r.x };
    if (act === "tick") { tick([r], !r.checked); return drawDesk({ listOnly: true }); }
    if (act === "off") {
      if (!r.off && all.filter((y) => y.v === r.v && y.to === r.to && !y.off).length < 2) return ui.notifications?.warn?.(D("LastOne"));
      await saveEdits(L.voiceEditPut(L.setting("voiceEdits"), { ...place, off: !r.off })); return drawDesk();
    }
    if (act === "orig") { desk.drafts.delete(id); if (await saveLine({ ...place, clear: true })) desk.edit = null; return drawDesk(); }
    if (act === "save") {
      const box = desk.el.querySelector(`[data-lk-vd-text="${CSS.escape(id)}"]`), ready = L.voiceLineReady(r.to, box?.value ?? r.x), say = desk.el.querySelector(".lk-vd-problem");
      const twice = all.some((y) => y.id !== r.id && y.v === r.v && y.x === ready.x);
      if (ready.problems.length || twice) { if (say) say.textContent = ready.problems.length ? problemWords(ready) : D("Problem.twice"); return box?.focus(); }
      if (!(await saveLine({ ...place, x: ready.x }))) return;
      desk.drafts.delete(id); desk.edit = null;
      if (r.fresh) { desk.fresh = null; desk.held = [L.voiceMark(r.v, r.to, isOwn(r.v) ? ready.x : `+${ready.x}`), ...(desk.held ?? [])]; return drawDesk(); }
      // A line of the GM's own is known by its words, so it keeps its place in the list under its new ones.
      if (!r.o || isOwn(r.v)) { const now = L.voiceMark(r.v, r.to, isOwn(r.v) ? ready.x : `+${ready.x}`); desk.held = desk.held?.map((y) => (y === id ? now : y)) ?? null; if (desk.sel === id) desk.sel = now; }
      return drawDesk();
    }
  };
  let queryTimer = null;
  const onDeskInput = (ev) => {
    const el = ev.target, d = el?.dataset ?? {};
    if ("lkVdText" in d) {
      desk.drafts.set(d.lkVdText, el.value);
      const r = rowsNow.find((x) => x.id === d.lkVdText) ?? (d.lkVdText === "fresh" ? desk.fresh : null), who = el.closest(".lk-vd-edit")?.querySelector(".lk-vd-person");
      if (r && who) who.textContent = personSays(r, L.voiceLineReady(r.to, el.value).x);
    }
    if ("lkVdPaste" in d) desk.paste = el.value;
    if ("lkVdName" in d) { const doc = desk.docs.find((x) => x.id === d.lkVdName); if (doc) { doc.name = el.value; drawDesk(); } }
    if ("lkVdQuery" in d) { desk.query = el.value; clearTimeout(queryTimer); queryTimer = setTimeout(() => { refilter(); drawDesk({ listOnly: true }); }, 150); }
  };
  const onDeskChange = async (ev) => {
    const el = ev.target, key = el?.dataset?.lkVdSet;
    if (el?.matches?.("[data-lk-vd-files]")) {
      const files = [...(el.files ?? [])]; let read = 0;
      for (const f of files) read += takeIn(await f.text(), f.name.replace(/\.[^.]+$/, ""));
      if (files.length && !read) ui.notifications?.warn?.(D("NothingRead"));
      return drawDesk();
    }
    if (el?.dataset?.lkVdDoc) {
      const [what, id] = el.dataset.lkVdDoc.split("|"), doc = desk.docs.find((x) => x.id === id);
      if (doc) { doc[what] = what === "drop" ? el.checked : el.value; if (what === "into") doc.drop = false; }
      return drawDesk();
    }
    if (key === "out") { desk.out = el.value; return undefined; }
    if (!["in", "part", "show", "actorId", "voice"].includes(key)) return;
    desk[key] = ev.target.value;
    if (key === "actorId" || key === "voice") { desk.sel = null; return drawDesk(); }
    // Another part lets the place go; so does a voice with nothing there.
    if (key === "part" || (key === "in" && desk.to && desk.in && !(await deskRows())?.some((r) => r.v === desk.in && r.to === desk.to))) desk.to = "";
    refilter(); return drawDesk();
  };
  /** Put the page in its place on the Settings tab; the same page through the card's redraws, so nothing typed is lost. */
  L.mountVoiceDesk = (host) => {
    if (!host || !game.user?.isGM) return;
    if (!desk.el) {
      desk.el = document.createElement("div"); desk.el.className = "lk-vd";
      desk.el.addEventListener("click", (ev) => { onDeskClick(ev).catch((err) => warn("voices and tells", err)); });
      desk.el.addEventListener("input", onDeskInput); desk.el.addEventListener("change", (ev) => { onDeskChange(ev).catch((err) => warn("voices and tells", err)); });
      desk.el.addEventListener("toggle", (ev) => { const [id, kind] = (ev.target?.dataset?.lkVdFold ?? "").split("|"), doc = desk.docs.find((x) => x.id === id); if (doc) (doc.open ??= {})[kind] = ev.target.open; }, true);
      desk.el.addEventListener("scroll", (ev) => { if (ev.target?.classList?.contains("lk-vd-list")) desk.scroll = ev.target.scrollTop; }, true);
    }
    const focus = L.deskFocus?.() ?? null;
    host.replaceChildren(desk.el);
    const list = desk.el.querySelector(".lk-vd-list"); if (list) list.scrollTop = desk.scroll;
    focus?.focus?.({ preventScroll: true });
    drawDesk().catch((err) => warn("voices and tells", err));
  };
  /** What had the focus on the page before the card redrew, noted as it is taken out. */
  let lastFocus = null;
  if (typeof document !== "undefined") document.addEventListener?.("focusin", (ev) => { lastFocus = desk.el?.contains(ev.target) ? ev.target : null; });
  L.deskFocus = () => (lastFocus && desk.el?.contains(lastFocus) && (document.activeElement === document.body || !document.activeElement) ? lastFocus : null);
  if (typeof Hooks !== "undefined") for (const hook of ["createSetting", "updateSetting"]) Hooks.on(hook, (st) => {
    if ([`${L.ID}.voiceEdits`, `${L.ID}.voiceChecked`, `${L.ID}.sizeUpOwnVoices`, `${L.ID}.sizeUpVoice`, `${L.ID}.campaign`].includes(st?.key) && desk.el?.isConnected) drawDesk({ listOnly: true }).catch((err) => warn("voices and tells", err));
  });

  // ---- Size Up lines (1.84.0, the owner's pick A, "it should show all blocks or 1"): a whole voice as one text in a large window,
  // every block or one at a time; press a line to write, take the text out, bring text in. Nothing changes until Save. ----
  const W = (k, d) => t(`LOREKEEPER.VoiceLines.${k}`, d);
  const vl = { v: null, show: "all", block: null, edit: new Set(), drafts: new Map(), bring: false, turn: 0 };
  let vlWin = null, vlRows = [], vlBlocks = [];
  const vlDrafts = () => { if (!vl.drafts.has(vl.v)) vl.drafts.set(vl.v, new Map()); return vl.drafts.get(vl.v); };
  const vlLive = (to) => vlRows.filter((r) => r.to === to && !r.off).map((r) => r.x);
  const vlNow = (to) => { const d = vlDrafts().get(to); return d === undefined ? vlLive(to) : d.split(/\r\n|\r|\n/).map((x) => x.trim()).filter(Boolean); };
  const vlDiff = () => L.voiceDraftDiff(vlDrafts(), vlRows, { shipped: L.VOICES.includes(vl.v) });
  const vlLoad = async () => {
    const all = await deskRows(); if (!all) return null;
    const ids = L.sizeUpVoiceIds();
    if (!ids.includes(vl.v)) { const now = L.voiceNameNow?.(); vl.v = ids.includes(now) ? now : ids[0]; vl.block = null; vl.edit.clear(); }
    vlRows = all.filter((r) => r.v === vl.v);
    // A voice of the GM's own shows what it has not written too: the voice it is built on says that.
    const base = isOwn(vl.v) ? all.filter((r) => r.v === baseOf(vl.v) && !r.to.startsWith("_self/")).map((r) => r.to) : [];
    vlBlocks = L.voiceBlocks([...new Set([...base, ...vlRows.map((r) => r.to)])]);
    if (!vlBlocks.some((b) => b.id === vl.block)) vl.block = vlBlocks[0]?.id ?? null;
    return all;
  };
  const wordSaid = (w, to) => { const id = L.voiceBlockOf(to).replace(/^_(?:told|ghost)\//, ""), key = `LOREKEEPER.VoiceLines.Word.${w}.${id}`, own = t(key); return own === key ? t(`LOREKEEPER.VoiceLines.Word.${w}.any`) : own; };
  const vlPlaceHtml = (to, two) => {
    const list = vlNow(to), was = new Set(vlLive(to)), drafted = vlDrafts().has(to), on = vl.edit.has(to), off = vlRows.filter((r) => r.to === to && r.off).length;
    const needs = L.voiceLineWords(to).needs, name = `${placeWords(to)}`;
    const head = `<div class="lk-vt-head">${two ? `<span>${esc(W(/\/tail$/.test(to) ? "Tail" : "Lead"))}</span>` : "<span></span>"}<button type="button" data-lk-vt="${on ? "done" : "edit"}" data-to="${esc(to)}" aria-label="${esc(`${W(on ? "Done" : "Edit")}: ${name}`)}">${esc(W(on ? "Done" : "Edit"))}</button></div>`;
    const body = on ? `<textarea data-lk-vt-text="${esc(to)}" rows="${Math.max(3, list.length + 2)}" spellcheck="true" aria-label="${esc(name)}">${esc(vlDrafts().get(to) ?? vlLive(to).join("\n"))}</textarea><p class="lk-vt-note">${esc(needs.length ? W("Keep", { word: needs.map((w) => `{${w}}`).join(", "), what: needs.map((w) => wordSaid(w, to)).join(", ") }) : W("OneEach"))}</p>`
      : list.length ? `<div class="lk-vt-lines" data-lk-vt="edit" data-to="${esc(to)}">${list.map((x, i) => `<p data-i="${i}"${drafted && !was.has(x) ? ' class="new"' : ""}>${esc(x).replace(/\{(\w+)\}/g, (_m, w) => `<mark>${esc(wordSaid(w, to))}</mark>`)}</p>`).join("")}</div>`
        : `<p class="lk-vt-note">${esc(isOwn(vl.v) ? W("NotWritten", { name: L.sizeUpVoiceName(baseOf(vl.v), t) }) : W("Empty"))}</p>`;
    return `${head}${body}<p class="lk-vt-bad" role="alert"></p>${off && !on ? `<p class="lk-vt-note">${esc(W("Off", { n: off }))}</p>` : ""}`;
  };
  const vlBlockHtml = (b) => `<section class="lk-vt-block" data-block="${esc(b.id)}"><h3>${esc(placeWords(b.places[0]))}</h3>${b.places.map((to) => `<div class="lk-vt-place" data-place="${esc(to)}">${vlPlaceHtml(to, b.places.length > 1)}</div>`).join("")}</section>`;
  const vlSection = () => vlBlocks.find((b) => b.id === vl.block)?.section;
  const vlNavHtml = () => { const open = vlSection(); return L.VOICE_SECTIONS.map((s) => { const mine = vlBlocks.filter((b) => b.section === s); if (!mine.length) return "";
    const n = vlRows.filter((r) => !r.off && L.voiceSectionOf(r.to) === s).length;
    return `<button type="button" class="lk-vt-sec" data-lk-vt="go" data-block="${esc(mine[0].id)}" aria-expanded="${s === open}"><span>${esc(W(`Section.${s}`))}</span><i>${n}</i></button>`
      + (s === open && mine.length > 1 ? `<div>${mine.map((b) => `<button type="button" data-lk-vt="go" data-block="${esc(b.id)}"${b.id === vl.block ? ' aria-current="true"' : ""}>${esc(placeWords(b.places[0]))}</button>`).join("")}</div>` : ""); }).join(""); };
  const vlDocHtml = () => {
    if (vl.show === "one") { const i = vlBlocks.findIndex((b) => b.id === vl.block), step = (b, k) => (b ? `<button type="button" data-lk-vt="go" data-block="${esc(b.id)}">${esc(W(k, { name: placeWords(b.places[0]) }))}</button>` : "<span></span>");
      return `${vlBlocks[i] ? vlBlockHtml(vlBlocks[i]) : ""}<div class="lk-vt-step">${step(vlBlocks[i - 1], "Before")}${step(vlBlocks[i + 1], "After")}</div>`; }
    let last = null;
    return vlBlocks.map((b) => { const h = b.section !== last ? `<h2>${esc(W(`Section.${b.section}`))}</h2>` : ""; last = b.section; return h + vlBlockHtml(b); }).join("");
  };
  /** The foot's words and buttons, changed in place so a press is never lost to a redraw. */
  const vlFoot = () => {
    const el = vlWin?.element; if (!el) return;
    const { problems, count } = vlDiff(), save = el.querySelector('[data-lk-vt="save"]'), back = el.querySelector('[data-lk-vt="undo"]'), say = el.querySelector(".lk-vt-say");
    if (!save) return;
    const some = vlDrafts().size > 0;
    say.textContent = problems.length ? W(problems.length > 1 ? "Wrong" : "Wrong1", { n: problems.length }) : count ? W(count > 1 ? "Changed" : "Changed1", { n: count }) : vl.bring ? "" : W("Same");
    save.disabled = !problems.length && !count; back.disabled = !some;
    for (const p of el.querySelectorAll("[data-place]")) { const bad = p.querySelector(".lk-vt-bad"); if (bad) bad.textContent = problems.filter((x) => x.to === p.dataset.place).slice(0, 4).map((x) => (x.reason === "last" ? W("KeepOne") : `${D("AtLine", { n: x.n })}: ${D(`Problem.${x.reason}`, { word: `{${x.word ?? ""}}` })}`)).join(" "); }
    return problems;
  };
  const vlPlaceDraw = (to) => { const el = vlWin?.element?.querySelector(`[data-place="${CSS.escape(to)}"]`), b = vlBlocks.find((x) => x.places.includes(to)); if (el && b) el.innerHTML = vlPlaceHtml(to, b.places.length > 1); vlFoot(); };
  const vlShowBlock = (id) => { const el = vlWin?.element?.querySelector(`.lk-vt-doc [data-block="${CSS.escape(id)}"]`), doc = el?.closest(".lk-vt-doc"); if (el && doc) doc.scrollTop += el.getBoundingClientRect().top - doc.getBoundingClientRect().top - 12; };
  const vlNavDraw = () => { const nav = vlWin?.element?.querySelector(".lk-vt-nav"); if (nav) nav.innerHTML = vlNavHtml(); };
  const vlText = () => { const pick = vl.show === "one" ? vlBlocks.filter((b) => b.id === vl.block) : vlBlocks; return L.voiceTextOf(new Map(pick.flatMap((b) => b.places).map((to) => [to, vlNow(to)])), { name: L.sizeUpVoiceName(vl.v, t), base: t(`LOREKEEPER.SizeLib.${baseOf(vl.v)}`), words: placeWords }); };
  const vlSave = async () => {
    const got = vlDiff();
    if (got.problems.length) {
      const to = got.problems[0].to, b = vlBlocks.find((x) => x.places.includes(to)); if (!b) return;
      vl.block = b.id; vl.edit.add(to); await vlWin.render(); vlShowBlock(b.id); return vlWin.element.querySelector(`[data-lk-vt-text="${CSS.escape(to)}"]`)?.focus({ preventScroll: true });
    }
    if (!got.count) return;
    let ok; const v = vl.v;
    if (L.VOICES.includes(v)) ok = await saveEdits(L.voiceDraftApply(L.setting("voiceEdits"), v, got, vlRows));
    else { const own = ownOf(v); ok = own ? await saveOwn({ ...own, prose: ownProse(own, L.ownVoiceLaid(L.ownVoiceLists(own), got.diff, { drop: true })) }) : false; }
    if (!ok) return;
    vl.drafts.delete(v); vl.edit.clear();
    ui.notifications?.info?.(D("SavedInto", { name: L.sizeUpVoiceName(v, t) }));
    return vlWin.render();
  };
  const vlClick = async (ev) => {
    const el = vlWin.element, d = ev.target.closest?.("[data-lk-vd]");
    if (d) {
      const doc = desk.docs.find((x) => x.id === d.dataset.id), into = doc?.into, name = doc?.name;
      // Lines written here and not saved would undo what the text brings, or it them: one at a time.
      if (/^docSave/.test(d.dataset.lkVd)) { const held = (doc ? [into] : desk.docs.map((x) => x.into)).find((x) => vl.drafts.get(x)?.size); if (held) return ui.notifications?.warn?.(W("SaveFirst", { name: L.sizeUpVoiceName(held, t) })); }
      if (!(await onFileClick(d.dataset.lkVd, d.dataset.id, await deskRows(), el))) return;
      if (d.dataset.lkVd === "docSave" && !desk.docs.includes(doc)) { const now = into === "new" ? L.voiceNamed(name, L.sizeUpOwnVoices(), t) : into; if (now) { vl.v = now; vl.edit.clear(); } if (!desk.docs.length) vl.bring = false; }
      if (d.dataset.lkVd !== "pickFiles") return vlWin.render();
      return;
    }
    const b = ev.target.closest?.("[data-lk-vt]"); if (!b) return;
    const act = b.dataset.lkVt, to = b.dataset.to;
    if (act === "edit") {
      // Words being picked out to copy are not a press.
      if (!b.matches("button") && String(getSelection?.() ?? "")) return;
      const line = Number(ev.target.closest?.("[data-i]")?.dataset.i ?? 0);
      vl.edit.add(to); vlPlaceDraw(to);
      const box = el.querySelector(`[data-lk-vt-text="${CSS.escape(to)}"]`); if (!box) return;
      const at = box.value.split("\n").slice(0, line).reduce((n, x) => n + x.length + 1, 0); box.focus({ preventScroll: true }); box.setSelectionRange(at, at); return;
    }
    if (act === "done") { vl.edit.delete(to); vlPlaceDraw(to); return el.querySelector(`[data-place="${CSS.escape(to)}"] [data-lk-vt="edit"]`)?.focus({ preventScroll: true }); }
    if (act === "show") { vl.show = b.dataset.id; vl.bring = false; await vlWin.render(); return vl.show === "all" ? vlShowBlock(vl.block) : undefined; }
    if (act === "go") {
      vl.block = b.dataset.block; vl.bring = false;
      if (vl.show === "one" || !el.querySelector(".lk-vt-doc [data-block]")) { await vlWin.render(); const doc = el.querySelector(".lk-vt-doc"); if (doc) doc.scrollTop = 0; } else vlNavDraw();
      if (vl.show === "all") vlShowBlock(vl.block);
      return el.querySelector(`.lk-vt-nav [data-block="${CSS.escape(vl.block)}"][aria-current], .lk-vt-nav [data-block="${CSS.escape(vl.block)}"]`)?.focus({ preventScroll: true });
    }
    if (act === "bring") { vl.bring = !vl.bring; await vlWin.render(); return vl.bring ? el.querySelector("[data-lk-vd-paste]")?.focus() : undefined; }
    if (act === "copy") { try { await game.clipboard.copyPlainText(vlText()); ui.notifications?.info?.(D("Copied", { name: vl.show === "one" ? placeWords(vlBlocks.find((x) => x.id === vl.block).places[0]) : L.sizeUpVoiceName(vl.v, t) })); } catch (err) { warn("copy a voice", err); ui.notifications?.warn?.(D("NotCopied")); } return; }
    if (act === "file") return saveFile(vlText(), vl.show === "one" ? `${L.sizeUpVoiceName(vl.v, t)} ${placeWords(vlBlocks.find((x) => x.id === vl.block).places[0])}` : L.sizeUpVoiceName(vl.v, t));
    if (act === "who") return L.openSizeUpVoices(vl.v);
    if (act === "undo") { vl.drafts.delete(vl.v); vl.edit.clear(); return vlWin.render(); }
    if (act === "save") return vlSave();
  };
  const vlClass = () => class LorekeeperVoiceLines extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-voice-lines", tag: "div", classes: ["lorekeeper", "lorekeeper-voice-lines"],
      window: { title: "LOREKEEPER.VoiceLines.Title", icon: "fa-solid fa-align-left", resizable: true }, position: { width: 1180, height: 820 } };
    constructor(o = {}) { super(o); this.position.width = Math.min(1180, Math.max(360, innerWidth - 80)); this.position.height = Math.min(860, Math.max(420, innerHeight - 60)); }
    async _renderHTML() {
      const all = await vlLoad(); if (!all) return `<p class="lk-vt-note">${esc(D("NoLines"))}</p>`;
      const seg = [["all", "ShowAll"], ["one", "ShowOne"]].map(([id, k]) => `<button type="button" data-lk-vt="show" data-id="${id}" aria-pressed="${vl.show === id}"${vl.show === id ? ' class="on"' : ""}>${esc(W(k))}</button>`).join("");
      return `<div class="lk-vt"><div class="lk-vt-bar"><label>${esc(W("Voice"))} <select data-lk-vt-voice>${voiceList().map(([v, label]) => `<option value="${esc(v)}"${v === vl.v ? " selected" : ""}>${esc(label)}</option>`).join("")}</select></label><div role="group" aria-label="${esc(W("Show"))}">${seg}</div>`
        + `<div class="lk-vt-out"><button type="button" data-lk-vt="copy">${esc(W(vl.show === "one" ? "CopyOne" : "CopyAll"))}</button><button type="button" data-lk-vt="file">${esc(W("File"))}</button><button type="button" data-lk-vt="bring" aria-pressed="${vl.bring}"${vl.bring ? ' class="on"' : ""}>${esc(W(vl.bring ? "BackToText" : "Bring"))}</button></div></div>`
        + (vl.bring ? `<div class="lk-vd lk-vt-in"><p>${esc(W("BringLead", { name: L.sizeUpVoiceName(vl.v, t) }))}</p>${inHtml(all)}</div>`
          : `<div class="lk-vt-cols"><nav class="lk-vt-nav" aria-label="${esc(W("Subjects"))}">${vlNavHtml()}</nav><div class="lk-vt-doc" tabindex="0" role="region" aria-label="${esc(L.sizeUpVoiceName(vl.v, t))}">${vlDocHtml()}</div></div>`)
        + `<div class="lk-vt-foot"><span class="lk-vt-say" aria-live="polite"></span><button type="button" data-lk-vt="who">${esc(W("Who"))}</button><button type="button" data-lk-vt="undo">${esc(W("Undo"))}</button><button type="button" data-lk-vt="save">${esc(D("Save"))}</button></div></div>`;
    }
    _replaceHTML(result, content) {
      const at = `${vl.v}|${vl.show}|${vl.bring}|${vl.show === "one" ? vl.block : ""}`, same = content.dataset.at === at, was = content.querySelector(".lk-vt-doc, .lk-vt-in")?.scrollTop ?? 0, rail = content.querySelector(".lk-vt-nav")?.scrollTop ?? 0;
      const now = content.contains(document.activeElement) ? document.activeElement : null, key = ["lkVtText", "lkVdPaste", "lkVdName", "lkVdDoc"].find((k) => now && k in now.dataset), attr = key?.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), caret = key && key !== "lkVdDoc" ? [now.selectionStart, now.selectionEnd] : null;
      const find = key ? `[data-${attr}="${CSS.escape(now.dataset[key])}"]` : now?.dataset?.lkVt ? `[data-lk-vt="${CSS.escape(now.dataset.lkVt)}"]${now.dataset.id ? `[data-id="${CSS.escape(now.dataset.id)}"]` : ""}` : now?.matches?.("[data-lk-vt-voice]") ? "[data-lk-vt-voice]" : null;
      content.innerHTML = result; content.dataset.at = at;
      const nav = content.querySelector(".lk-vt-nav"); if (nav) nav.scrollTop = rail;
      const doc = content.querySelector(".lk-vt-doc, .lk-vt-in"); if (doc && same) doc.scrollTop = was;
      const back = find ? content.querySelector(find) : null; if (back) { back.focus({ preventScroll: true }); if (caret) back.setSelectionRange?.(...caret); }
    }
    _onFirstRender(c, o) {
      super._onFirstRender?.(c, o);
      const el = this.element.querySelector(".window-content"), safe = (p) => Promise.resolve(p).catch((err) => warn("Size Up lines", err));
      el.addEventListener("click", (ev) => { safe(vlClick(ev)); });
      el.addEventListener("input", (ev) => {
        const to = ev.target?.dataset?.lkVtText;
        if (to !== undefined) { if (ev.target.value === vlLive(to).join("\n")) vlDrafts().delete(to); else vlDrafts().set(to, ev.target.value); return void vlFoot(); }
        onDeskInput(ev); if ("lkVdName" in (ev.target?.dataset ?? {})) this.render();
      });
      el.addEventListener("change", (ev) => {
        if (ev.target?.matches?.("[data-lk-vt-voice]")) { vl.v = ev.target.value; vl.edit.clear(); return void this.render(); }
        if (ev.target?.matches?.("[data-lk-vd-files], [data-lk-vd-doc]")) safe(onDeskChange(ev).then(() => this.render()));
      });
      el.addEventListener("toggle", (ev) => { const [id, kind] = (ev.target?.dataset?.lkVdFold ?? "").split("|"), doc = desk.docs.find((x) => x.id === id); if (doc) (doc.open ??= {})[kind] = ev.target.open; }, true);
      // Reading down every block, the subjects at the left keep up.
      let wait = 0;
      el.addEventListener("scroll", (ev) => {
        const doc = ev.target; if (vl.show !== "all" || wait || !doc?.matches?.(".lk-vt-doc")) return;
        wait = setTimeout(() => {
          wait = 0; if (!doc.isConnected) return;
          const top = doc.getBoundingClientRect().top + 60, at = [...doc.querySelectorAll("[data-block]")].findLast((b) => b.getBoundingClientRect().top <= top)?.dataset.block;
          if (!at || at === vl.block || el.querySelector(".lk-vt-nav")?.contains(document.activeElement)) return;
          vl.block = at; vlNavDraw(); el.querySelector(".lk-vt-nav [aria-current]")?.scrollIntoView({ block: "nearest" });
        }, 120);
      }, true);
      // Escape leaves the writing, not the window.
      el.addEventListener("keydown", (ev) => { const to = ev.target?.dataset?.lkVtText; if (ev.key === "Escape" && to !== undefined) { ev.preventDefault(); ev.stopPropagation(); vl.edit.delete(to); vlPlaceDraw(to); el.querySelector(`[data-place="${CSS.escape(to)}"] [data-lk-vt="edit"]`)?.focus({ preventScroll: true }); } });
    }
    _onRender(c, o) { super._onRender?.(c, o); vlFoot(); }
    _onClose(o) { super._onClose?.(o); if ([...vl.drafts.values()].some((m) => m.size)) ui.notifications?.warn?.(W("Unsaved")); }
  };
  /** A voice's whole text, the GM's alone: `v` the voice, `to` a place to open on (`one`: that block by itself). */
  L.openVoiceLines = async ({ v = null, to = null, one = false } = {}) => {
    if (!game.user?.isGM) return null;
    if (v && v !== vl.v) { vl.v = v; vl.edit.clear(); }
    if (to) { vl.block = L.voiceBlockOf(to); vl.bring = false; }
    if (one) vl.show = "one";
    vlWin ??= new (vlClass())();
    await vlWin.render({ force: true }); vlWin.bringToFront?.();
    if (to && vl.show === "all") vlShowBlock(vl.block);
    return vlWin;
  };
  if (typeof Hooks !== "undefined") {
    for (const hook of ["createSetting", "updateSetting"]) Hooks.on(hook, (st) => { if ([`${L.ID}.voiceEdits`, `${L.ID}.sizeUpOwnVoices`, `${L.ID}.campaign`].includes(st?.key) && vlWin?.rendered) vlWin.render(); });
    // On a told read in the GM's chat: its lines, open at the first one said.
    Hooks.on("renderChatMessageHTML", (_message, html) => {
      if (!game.user?.isGM) return;
      const list = html?.querySelector?.(".lk-whisper .lk-observed"); if (!list || html.querySelector(".lk-vt-door")) return;
      const b = document.createElement("button"); b.type = "button"; b.className = "lk-vt-door"; b.textContent = W("EditThese");
      b.addEventListener("click", async (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        try { const all = await deskRows(), twins = (await L.loadVoiceBank())?.people ?? {}, hit = L.voiceOfSaid([...list.querySelectorAll("li")].map((li) => li.textContent), all ?? [], twins); await L.openVoiceLines(hit ? { v: hit.v, to: hit.to, one: true } : {}); } catch (err) { warn("Size Up lines", err); }
      });
      list.after(b);
    });
  }

  // ---- The writer of a voice of your own (1.47.0, look 3): prose under headings, what is covered beside it. ----
  const problemText = (p) => t(`LOREKEEPER.SizeLib.Problem.${p.reason}`, { line: p.line, heading: p.heading ?? "", word: p.word ? `{${p.word}}` : "" });
  const headsHtml = (read) => `<p class="lk-muted">${esc(t("LOREKEEPER.SizeLib.Heads"))}</p><ul>${L.SIZEUP_HEADINGS.map((h) => {
    const has = (read.lines[h.to] ?? []).length > 0;
    return `<li class="${has ? "has" : ""}">${has ? '<i class="fa-solid fa-check"></i> ' : ""}${esc(h.label)}${h.needs.length ? ` <code>${h.needs.map((w) => `{${w}}`).join(" ")}</code>` : ""}</li>`;
  }).join("")}</ul>`;
  let suWriterWin = null;
  const suWriterClass = () => class LorekeeperSizeUpWriter extends foundry.applications.api.ApplicationV2 {
    static DEFAULT_OPTIONS = { id: "the-lorekeeper-sizeup-writer", tag: "div", classes: ["lorekeeper", "lorekeeper-sizeup-writer"],
      window: { title: "LOREKEEPER.SizeLib.WriterTitle", icon: "fa-solid fa-feather", resizable: true }, position: { width: 780, height: 680 } };
    edit = null; name = ""; base = "plain"; text = "";
    async _renderHTML() {
      const read = L.sizeUpVoiceFromProse(this.text);
      const bases = L.VOICES.map((v) => `<option value="${v}"${v === this.base ? " selected" : ""}>${esc(L.sizeUpVoiceName(v, t))}</option>`).join("");
      const froms = L.sizeUpVoiceIds().map((v) => `<option value="${esc(v)}">${esc(L.sizeUpVoiceName(v, t))}</option>`).join("");
      return `<div class="lk-sw"><div class="lk-sw-top"><label>${esc(t("LOREKEEPER.SizeLib.Name"))} <input type="text" data-lk-sw="name" value="${esc(this.name)}" maxlength="60" /></label>`
        + `<label>${esc(t("LOREKEEPER.SizeLib.BuiltOn"))} <select data-lk-sw="base">${bases}</select></label></div>`
        + `<p class="lk-muted">${esc(t("LOREKEEPER.SizeLib.WriterHint"))}</p>`
        + `<div class="lk-sw-body"><textarea data-lk-sw="text" spellcheck="true" placeholder="${esc(t("LOREKEEPER.SizeLib.Placeholder"))}">${esc(this.text)}</textarea><div class="lk-sw-heads">${headsHtml(read)}</div></div>`
        + `<div class="lk-sw-problems"></div>`
        + `<div class="lk-sw-foot"><button type="button" data-lk-sw="save"></button>`
        + `<button type="button" data-lk-sw="pickfile"><i class="fa-solid fa-file-import"></i> ${esc(t("LOREKEEPER.SizeLib.ChooseFile"))}</button><input type="file" data-lk-sw="file" accept=".md,.txt,text/plain,text/markdown" hidden />`
        + `<label><span>${esc(t("LOREKEEPER.SizeLib.StartFrom"))}</span> <select data-lk-sw="from">${froms}</select></label><button type="button" data-lk-sw="copy">${esc(t("LOREKEEPER.SizeLib.CopyIn"))}</button></div></div>`;
    }
    _replaceHTML(result, content) {
      content.innerHTML = result;
      const q = (s) => content.querySelector(s);
      const area = q('[data-lk-sw="text"]'), nameIn = q('[data-lk-sw="name"]'), baseIn = q('[data-lk-sw="base"]'), save = q('[data-lk-sw="save"]');
      const refresh = () => {
        const read = L.sizeUpVoiceFromProse(this.text);
        // A "Name:" or "Built on:" line fills its field when the GM has not.
        if (!this.name && read.name) { this.name = read.name; if (nameIn) nameIn.value = read.name; }
        if (read.base && read.base !== this.base) { this.base = read.base; if (baseIn) baseIn.value = read.base; }
        const heads = q(".lk-sw-heads"); if (heads) heads.innerHTML = headsHtml(read);
        const probs = q(".lk-sw-problems"); if (probs) probs.innerHTML = read.problems.slice(0, 6).map((p) => `<p class="lk-sw-problem">${esc(problemText(p))}</p>`).join("");
        const w = L.sizeUpWritten(read);
        if (save) {
          save.disabled = !w.written || read.problems.length > 0 || !this.name;
          save.textContent = t(this.edit ? "LOREKEEPER.SizeLib.SaveEdit" : "LOREKEEPER.SizeLib.SaveNew", { name: this.name || "…", n: w.written, of: w.of, base: L.sizeUpVoiceName(this.base, t) });
        }
      };
      refresh();
      area?.addEventListener("input", () => { this.text = area.value; refresh(); });
      nameIn?.addEventListener("input", () => { this.name = nameIn.value.trim(); refresh(); });
      baseIn?.addEventListener("change", () => { this.base = baseIn.value; refresh(); });
      const fill = (text) => { this.text = text; if (area) area.value = text; refresh(); };
      q('[data-lk-sw="pickfile"]')?.addEventListener("click", () => q('[data-lk-sw="file"]')?.click());
      q('[data-lk-sw="file"]')?.addEventListener("change", async (ev) => { const f = ev.target?.files?.[0]; if (f) { if (!this.name) this.name = ""; fill(await f.text()); } });
      q('[data-lk-sw="copy"]')?.addEventListener("click", async () => {
        if (this.text.trim() && !(await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.SizeLib.CopyIn") }, rejectClose: false, content: `<p>${esc(t("LOREKEEPER.SizeLib.CopyAsk"))}</p>` }))) return;
        const from = q('[data-lk-sw="from"]')?.value;
        if (from) fill(L.sizeUpCopyText(await L.sizeUpProseOf(from), this.name));
      });
      save?.addEventListener("click", async () => {
        const read = L.sizeUpVoiceFromProse(this.text);
        if (!this.name || read.problems.length || !L.sizeUpWritten(read).written) return;
        const list = L.sizeUpOwnVoices();
        const id = this.edit ? this.edit.slice(4) : `${fileName(this.name).replace(/\.md$/, "")}-${foundry.utils.randomID(4).toLowerCase()}`;
        const entry = { id, name: this.name, base: this.base, prose: this.text };
        try {
          await game.settings.set(L.ID, "sizeUpOwnVoices", this.edit ? list.map((v) => (v.id === id ? entry : v)) : [...list, entry]);
          // A new voice joins the draw sometimes, in full; the rows of the rest stay as they were.
          if (!this.edit) { const rows = L.sizeUpRowsNow(); rows[L.ownSizeUpKey(id)] = { often: "some", much: "full" }; await saveRows(rows); }
          ui.notifications?.info?.(t("LOREKEEPER.SizeLib.Saved", { name: this.name }));
          this.close();
          L.openSizeUpVoices(L.ownSizeUpKey(id));
        } catch (err) { warn("save a Size Up voice", err); }
      });
    }
  };
  /** The writer: a new voice, one of your own to edit (`edit`), a copy of any (`copyOf`), or text from a file. */
  L.openSizeUpWriter = async ({ edit = null, copyOf = null, text = null, name = "" } = {}) => {
    if (!game.user?.isGM) return null;
    suWriterWin ??= new (suWriterClass())();
    const own = edit ? L.sizeUpOwnVoices().find((v) => L.ownSizeUpKey(v.id) === edit) : null;
    suWriterWin.edit = own ? edit : null;
    suWriterWin.name = own?.name ?? "";
    suWriterWin.base = own?.base ?? (copyOf && L.VOICES.includes(copyOf) ? copyOf : L.sizeUpOwnVoices().find((v) => L.ownSizeUpKey(v.id) === copyOf)?.base ?? "plain");
    suWriterWin.text = own?.prose ?? (copyOf ? L.sizeUpCopyText(await L.sizeUpProseOf(copyOf), "") : text ?? "");
    if (!own && text !== null && name && !L.sizeUpVoiceFromProse(text).name) suWriterWin.name = name;
    suWriterWin.render({ force: true });
    return suWriterWin;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/voices-world.js");
