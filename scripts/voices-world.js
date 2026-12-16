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
    const content = `<div class="lk-whisper lk-voice-missing"><p>${L.escape(t("LOREKEEPER.Voices.Nothing", { voice: v.name, name }))}</p>`
      + `<button type="button" data-lk-voice-write data-voice="${L.escape(id)}" data-name="${L.escape(name)}" data-aliases="${L.escape(aliases)}"><i class="fa-solid fa-feather"></i> ${L.escape(t("LOREKEEPER.Voices.WriteIt"))}</button></div>`;
    ChatMessage.create({ content, speaker: L.speaker?.() ?? {}, whisper: gmIds, flags: { [L.ID]: { voiceMissing: true } } }).catch((err) => warn("voice warning", err));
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
        L.openCard?.({ tab: "settings", group: "campaign" });
      } catch (err) { warn("install voice", err); report.innerHTML = lastReport = `<p class="lk-voice-bad">${L.escape(t("LOREKEEPER.Voices.UploadFailed", { error: err?.message ?? err }))}</p>`; }
    });
    // What each of the GM's voices is missing here, counted once the books are read.
    for (const v of mine) {
      L.voiceMissingHere(v.id).then((missing) => {
        const label = container.querySelector(`.lk-voice-missing-count[data-voice="${CSS.escape(v.id)}"]`);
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
  });
  // ---- The voice library (1.47.0, the owner's B with looks 2 and 3): each Size Up voice with how often it tells a read and
  // how much it says, a sample read of a creature of this world, and voices of the GM's own written in prose. ----
  const esc = (s) => L.escape(String(s ?? ""));
  const OFTEN = ["off", "some", "often"];
  const sizeUpBank = () => L.loadVoiceBank?.() ?? null;
  /** The creatures a sample can read: this world's NPCs no player owns, by name. */
  const sampleActors = () => (game.actors?.contents ?? []).filter((a) => a.type === "npc" && !a.hasPlayerOwner).sort((a, b) => a.name.localeCompare(b.name));
  /** A sample read in one voice (look 2): what a Learned roll sees of the creature, told as that voice tells it, new on each `n`. */
  L.sizeUpSample = async (actor, id, n = 0) => {
    if (!actor) return [];
    const rows = L.sizeUpRowsNow(), own = String(id).startsWith("own:") ? L.sizeUpOwnVoices().find((v) => L.ownSizeUpKey(v.id) === id) : null;
    const told = { id, own, much: rows[id]?.much ?? "full", minds: own ? own.base : id, mixed: false };
    const facts = L.factConfig(L.setting("sizeUpFacts") ?? {});
    const extra = [L.voiceSizeFact(actor.system?.traits?.size)].filter(Boolean);
    return (await L.voicedLines((w) => L.observeLines(actor, { band: "learned", t: w, facts }), { actor, seed: `sample|${actor.id}|${n}`, t, extra, band: "learned", name: actor.name, told, used: null })) ?? [];
  };
  const saveRows = async (rows) => { try { await game.settings.set(L.ID, "sizeUpVoices", rows); } catch (err) { warn("Size Up voices", err); } };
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
      const tools = own
        ? `<button type="button" data-lk-sl="edit"><i class="fa-solid fa-pen-nib"></i> ${esc(t("LOREKEEPER.SizeLib.Edit"))}</button><button type="button" data-lk-sl="download"><i class="fa-solid fa-download"></i> ${esc(t("LOREKEEPER.Voices.Download"))}</button><button type="button" data-lk-sl="remove"><i class="fa-solid fa-trash"></i> ${esc(t("LOREKEEPER.Voices.Remove"))}</button>`
        : `<button type="button" data-lk-sl="download"><i class="fa-solid fa-download"></i> ${esc(t("LOREKEEPER.SizeLib.DownloadProse"))}</button>`;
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
