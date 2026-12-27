globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The Dossier window: a face on a click. Docks beside an NPC's sheet when
// one opens (and follows it), or stands alone from the HUD, the card or
// /dossier. One window per face.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

  // The Wide Card: face on the left, what is known on the right, the ties along the bottom.
  const WIDTH = 600;
  // Under this a page is the narrow one, beside a sheet or dragged there by hand (0.145.0).
  const NARROW = 560;
  // 1.85.0: the GM's dossier in four parts is a slim page.
  const FOUR = 460;
  /** The GM's dossier of someone in the record is in four parts; a player's, a passer-by's and a place's stay as they were. */
  const inFour = (key, persona) => { const e = L.getRecord?.()?.subjects?.[key]; return !!game.user?.isGM && !persona && !!e && !e.extra && e.kind !== "Places" && e.kind !== "Lore"; };
  const instances = new Map();

  const sectionsOfPage = (key) => L.pageSections?.(key) ?? {};

  /** The subject a record key stands for, for the face actions. */
  const subjectOf = (key) => {
    const e = L.getRecord().subjects[key];
    if (!e) return null;
    const actor = key.startsWith("Actor.") ? game.actors?.get?.(key.slice(6)) : null;
    const s = actor ? L.subjectFromActor(actor) : L.subjectFromName(e.mask?.realName || e.name);
    return s ? { ...s, key } : null;
  };
  L.subjectOfKey = subjectOf;

  /** 1.68.0: the tab a face's dossier was last left on, and keeping it (the newest 300 faces, on this computer). */
  L.dossierTabsKept = (kept = {}, key, tab, max = 300) => {
    const out = Object.fromEntries(Object.entries(kept ?? {}).filter(([k]) => k !== key));
    if (tab) out[key] = tab;
    const keys = Object.keys(out);
    return keys.length > max ? Object.fromEntries(keys.slice(keys.length - max).map((k) => [k, out[k]])) : out;
  };
  L.dossierTabOf = (key) => { try { return (game.settings.get(L.ID, "dossierTabs") ?? {})[key] ?? null; } catch { return null; } };
  L.keepDossierTab = (key, tab) => {
    if (!key) return;
    try { game.settings.set(L.ID, "dossierTabs", L.dossierTabsKept(game.settings.get(L.ID, "dossierTabs"), key, tab)).catch(() => {}); } catch { /* not registered yet */ }
  };
  /**
   * 1.70.0 (the owner's look A): the faces opened last, newest first, as { key, name, img }. `entry` goes to the front
   * (an older copy of the same face is dropped); at most `max` kept. Pure.
   */
  L.recentFacesKept = (list = [], entry, max = 12) => {
    const old = Array.isArray(list) ? list.filter((x) => x && typeof x.key === "string") : [];
    if (!entry?.key) return old.slice(0, max);
    return [{ key: entry.key, name: String(entry.name ?? ""), img: entry.img || "" }, ...old.filter((x) => x.key !== entry.key)].slice(0, max);
  };
  /** This world's recent faces on this computer (the setting holds one list per world). */
  L.recentFaces = () => { try { return (game.settings.get(L.ID, "dossierRecent") ?? {})[game.world?.id] ?? []; } catch { return []; } };
  L.keepRecentFace = (entry) => {
    try {
      const all = { ...(game.settings.get(L.ID, "dossierRecent") ?? {}) }, w = game.world?.id;
      if (!w) return;
      const before = all[w] ?? [], after = L.recentFacesKept(before, entry);
      if (JSON.stringify(before) === JSON.stringify(after)) return;
      all[w] = after;
      game.settings.set(L.ID, "dossierRecent", all).catch(() => {});
    } catch { /* not registered yet */ }
  };
  /** The row across the top: the open face first (ringed), then up to four others. "" with no other face yet. */
  L.recentRowHtml = (list, key, { label = "Recent", esc = (x) => String(x) } = {}) => {
    const here = list.find((x) => x.key === key), others = list.filter((x) => x.key !== key).slice(0, 4);
    if (!others.length) return "";
    const face = (x, now) => {
      const art = x.img && !L.isDefaultArt?.(x.img) ? `<img src="${esc(x.img)}" alt="" />` : (L.monogramHtml?.(x.name, "lk-recent-mono") ?? `<span class="lk-recent-mono">${esc(String(x.name).slice(0, 2))}</span>`);
      return now
        ? `<span class="lk-recent-face now" title="${esc(x.name)}" aria-current="true">${art}</span>`
        : `<button type="button" class="lk-recent-face" data-recent="${esc(x.key)}" title="${esc(x.name)}" aria-label="${esc(x.name)}">${art}</button>`;
    };
    return `<nav class="lk-recent-row" aria-label="${esc(label)}"><span class="lk-recent-label">${esc(label)}</span>${here ? face(here, true) : ""}${others.map((x) => face(x, false)).join("")}</nav>`;
  };
  /** 1.69.0: the tab an arrow key moves to: Left/Right step (wrapping), Home/End jump. null for any other key. Pure. */
  L.dossierTabStep = (ids = [], current, key) => {
    if (!ids.length) return null;
    const i = Math.max(0, ids.indexOf(current));
    if (key === "ArrowRight") return ids[(i + 1) % ids.length];
    if (key === "ArrowLeft") return ids[(i - 1 + ids.length) % ids.length];
    if (key === "Home") return ids[0];
    if (key === "End") return ids[ids.length - 1];
    return null;
  };

  class LorekeeperDossier extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      tag: "div", classes: ["lorekeeper", "lorekeeper-dossier"],
      window: { title: "LOREKEEPER.Dossier.Title", icon: "fa-solid fa-id-card", resizable: true },
      position: { width: WIDTH, height: "auto" },
      actions: { playThem: LorekeeperDossier.#onPlayThem, hunchAdd: LorekeeperDossier.#onHunchAdd, hunchRule: LorekeeperDossier.#onHunchRule, hunchRemove: LorekeeperDossier.#onHunchRemove,
        sayCanon: function () { return L.sayCanonDialog?.(this.key); },
        openBestiary: function (event, target) { const key = target?.dataset?.key; if (key && game.user?.isGM) game.modules?.get?.("the-bestiary")?.api?.open?.({ key }); },
        openFace: function (event, target) { const key = target?.dataset?.key; if (key) L.openDossier?.({ key }); },
        openWeb: LorekeeperDossier.#onOpenWeb, addTie: LorekeeperDossier.#onAddTie, openPage: LorekeeperDossier.#onOpenPage, pickTab: LorekeeperDossier.#onPickTab, ledgerAll: LorekeeperDossier.#onLedgerAll, jump: LorekeeperDossier.#onJump,
        toldEditTier: LorekeeperDossier.#onToldEditTier, toldSaveTier: LorekeeperDossier.#onToldSaveTier, toldTakeTier: LorekeeperDossier.#onToldTakeTier, toldTakeRead: LorekeeperDossier.#onToldTakeRead, toldForget: LorekeeperDossier.#onToldForget,
        toldEditBefell: LorekeeperDossier.#onToldEditBefell, toldSaveBefell: LorekeeperDossier.#onToldSaveBefell, toldRemoveBefell: LorekeeperDossier.#onToldRemoveBefell, toldCancel: LorekeeperDossier.#onToldCancel,
        met: LorekeeperDossier.#onMet, mask: LorekeeperDossier.#onMask, revealFace: LorekeeperDossier.#onReveal, unmaskFace: LorekeeperDossier.#onUnmask, say: LorekeeperDossier.#onSay,
        warmer: LorekeeperDossier.#onWarmer, colder: LorekeeperDossier.#onColder,
        factionShown: LorekeeperDossier.#onFactionShown, factionReveal: LorekeeperDossier.#onFactionReveal, membershipShown: LorekeeperDossier.#onMembershipShown, feudShown: LorekeeperDossier.#onFeudShown, openMate: LorekeeperDossier.#onOpenMate, openFaction: (event, target) => L.openFactionPage?.(target?.dataset?.id || null),
        theory: LorekeeperDossier.#onTheory, reroll: LorekeeperDossier.#onReroll, personaLoreAgain: LorekeeperDossier.#onPersonaLoreAgain, personaKeep: LorekeeperDossier.#onPersonaKeep, rerollName: LorekeeperDossier.#onRerollName, promote: LorekeeperDossier.#onPromote, demote: LorekeeperDossier.#onDemote, judgeTrue: LorekeeperDossier.#onJudgeTrue, judgeFalse: LorekeeperDossier.#onJudgeFalse, dropTheory: LorekeeperDossier.#onDropTheory,
        feelWarmer: LorekeeperDossier.#onFeelWarmer, feelColder: LorekeeperDossier.#onFeelColder, feelHide: LorekeeperDossier.#onFeelHide, feelRemove: LorekeeperDossier.#onFeelRemove,
        partyNote: LorekeeperDossier.#onPartyNote, removePartyNote: LorekeeperDossier.#onRemovePartyNote,
        guessTie: (event, target) => L.confirmSuspicionNow?.(target?.dataset?.id), guessNo: (event, target) => L.judgeSuspicionNow?.(target?.dataset?.id, "no"), guessAgain: (event, target) => L.judgeSuspicionNow?.(target?.dataset?.id, null),
        profileSuggest: () => L.openPartyTies?.({ step: 1 }), profileWeb: LorekeeperDossier.#onOpenWeb,
        profileAll: LorekeeperDossier.#onProfileAll, profileWrite: LorekeeperDossier.#onProfileWrite, profileSave: LorekeeperDossier.#onProfileSave, profileCancel: LorekeeperDossier.#onProfileCancel,
        tellsWrite: LorekeeperDossier.#onTellsWrite, tellsTake: LorekeeperDossier.#onTellsTake, tellsBack: LorekeeperDossier.#onTellsBack,
        aspectRoll: LorekeeperDossier.#onAspectRoll, aspectKeep: LorekeeperDossier.#onAspectKeep, aspectRollAll: LorekeeperDossier.#onAspectRollAll, aspectSave: LorekeeperDossier.#onAspectSave,
        stepTell: async function (event, target) { const b = target?.dataset?.band; if (await (target?.dataset?.known === "true" ? L.untellStepNow : L.tellStepNow)(this.key, b)) this.render(); },
        subjectPick: function (event, target) { this.subject = target?.dataset?.id ?? null; this.render(); },
        subjectWhisper: async function (event, target) { const id = target?.dataset?.id; if (await L.whisperSubjectNow(this.key, id)) { this.whispered.add(id); this.render(); } },
        subjectEdit: async function (event, target) { const id = await L.editSubjectTell(this.key, target?.dataset?.id ?? null); if (id) { this.subject = id; this.whispered.delete(id); } this.render(); },
        insightTell: async function () { const roll = this.insight; this.insight = null; await L.tellInsightNow(this.key, roll); this.render(); },
        insightDrop: function () { this.insight = null; this.render(); },
        profileEdit: function () { this.profileEdit = !this.profileEdit; this.profileWriting = null; this.render(); },
        useFame: LorekeeperDossier.#onUseFame, clueTold: LorekeeperDossier.#onClueTold, reads: LorekeeperDossier.#onReads, readsPage: LorekeeperDossier.#onReadsPage, readsMine: LorekeeperDossier.#onReadsMine, writeLore: LorekeeperDossier.#onWriteLore, editLore: LorekeeperDossier.#onEditLore }
    };
    static PARTS = { body: { template: "modules/the-lorekeeper/templates/dossier.hbs" } };

    #observer = null;

    constructor(key, options = {}) {
      const four = inFour(key, options.persona);
      super({ ...options, ...(four ? { position: { width: FOUR, height: Math.max(420, Math.min(760, (globalThis.innerHeight ?? 900) - 120)), ...(options.position ?? {}) } } : {}), id: `the-lorekeeper-dossier-${L.slug(key)}` });
      this.key = key;
      this.four = four;
      this.whispered = new Set();
      // 1.68.0: back on the tab it was last left on (on this computer); one that is gone falls back to the first.
      // 1.85.0: the four parts always open on Tells.
      this.tab = four ? null : L.dossierTabOf?.(key) ?? null;
      // Show how it reads (0.60.0): the GM's switch, the face's page marked tier by tier in place of the tabs.
      this.reads = false;
      this.sheet = null;
      this.spots = [];
      // Where to sit once the window exists (dockTo before the first paint).
      this.pendingPlace = null;
      // A token's persona (0.44.0): the dossier of a generated person rather than a face in the record.
      this.persona = options.persona ?? null;
      this.token = options.token ?? null;
    }

    get title() {
      const e = L.getRecord?.()?.subjects?.[this.key];
      const name = e ? (game.user?.isGM ? (e.mask?.realName || e.name) : e.name) : "";
      return name || t("LOREKEEPER.Dossier.Title");
    }

    async _prepareContext() {
      const isGM = !!game.user?.isGM;
      if (this.persona) {
        this.persona = L.personaOf?.(this.token) ?? this.persona;
        this.model = L.personaModel({ key: this.key, token: this.token, persona: this.persona });
        if (!this.model) return { gone: true, goneText: t("LOREKEEPER.Dossier.Gone") };
        const tabs = this.model.tabs.map((x) => ({ ...x, active: this.tab ? x.id === this.tab : !!x.active }));
        if (this.tab && !tabs.some((x) => x.active) && tabs.length) tabs[0].active = true;
        // Their own lore, made up from the profile (0.124.0, 37A), for the GM.
        const personaLoreHtml = isGM && this.token && L.setting("personaLore") !== false ? L.personaLoreHtml(L.personaLoreNow(this.token), { t }) : "";
        return { ...this.model, personaLoreHtml, tabs, current: tabs.find((x) => x.active) ?? null, hasThreads: false, emptyText: t("LOREKEEPER.Dossier.EmptyGM"), webAllowed: false };
      }
      this.model = L.dossierModel(L.getRecord(), this.key, { isGM, sections: isGM ? sectionsOfPage(this.key) : {}, t, myNote: L.myNotes()[this.key] ?? "", viewerId: game.user?.id ?? null, userName: (id) => L.authorName?.(id) ?? game.users?.get?.(id)?.name ?? "",
        characters: L.partyCharacters?.() ?? [], mine: L.myCharacterIds?.() ?? [], myName: L.authorName?.(game.user?.id) ?? "" });
      if (!this.model) return { gone: true, goneText: t("LOREKEEPER.Dossier.Gone") };
      // The lore's tabs, then the party's notes, the theories and my note (0.68.0).
      const all = [...this.model.tabs, ...(this.model.sideTabs ?? []).map((x) => ({ ...x, active: false }))];
      if (all.length && !all.some((x) => x.active)) all[0].active = true;
      const tabs = all.map((x) => ({ ...x, active: this.tab ? x.id === this.tab : !!x.active }));
      if (this.tab && !tabs.some((x) => x.active) && tabs.length) tabs[0].active = true;
      const current = tabs.find((x) => x.active) ?? null;
      // The Lore in two halves (0.126.0): what is said beside what was read, on a lore tab (a player's) or any tab (the GM's).
      const halves = !!this.model.readHalf && !!current && (isGM ? !String(current.id).startsWith("lk-") : [...L.BANDS, "seen", "lk-lore"].includes(current.id));
      // A face with no lore tab of the GM's (read through its aspects, nothing seen): what was read, above the side tabs (0.127.0, review).
      const readAlone = isGM && !!this.model.readHalf && !tabs.some((x) => !String(x.id).startsWith("lk-"));
      const fromPersona = isGM && !!L.getRecord().subjects?.[this.key]?.fromPersona;
      // On the board (0.47.0): the GM's place, fate and factions for this face.
      let board = null;
      if (isGM) {
        const rec = L.getRecord(), e = rec.subjects?.[this.key] ?? {};
        const places = [...new Set(L.corkModel?.(rec, { isGM: true, t }).columns.map((c) => c.place) ?? [])];
        board = { place: e.place ?? "", places, fate: e.fate?.kind ?? "", fateNote: e.fate?.note ?? "", fateShown: e.fate ? !!e.fate.shown : true,
          fates: (L.FATES ?? []).map((k) => ({ k, label: t(`LOREKEEPER.Cork.Fate.${k}`), on: e.fate?.kind === k })),
          factions: (rec.factions ?? []).map((f) => ({ id: f.id, name: f.name, colour: f.colour, on: (e.factions ?? []).includes(f.id) })) };
      }
      const readsHtml = isGM && this.reads && !this.persona ? L.readsHtml(await L.readsNow(this.key), { t }) : null;
      // Fame (0.86.0): the GM's slider, with what the Lorekeeper would suggest and why.
      let fame = null;
      const fe = isGM && !this.persona ? L.getRecord().subjects?.[this.key] : null;
      if (fe && !fe.extra && fe.kind !== "Places" && fe.kind !== "Lore") {
        const actor = String(this.key).startsWith("Actor.") ? game.actors?.get?.(String(this.key).slice(6)) : null;
        const sug = L.fameSuggest({ name: fe.mask?.realName || fe.name, masked: !!fe.mask?.masked && !fe.mask?.revealed, legendary: Number(actor?.system?.resources?.legact?.max) > 0, cr: actor?.system?.details?.cr ?? null });
        const shift = L.fameOf(fe);
        const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `\u2212${-n}` : "0");
        const dcs = L.faceDcs(L.getRecord(), this.key, L.dcsSetting());
        fame = { shift, shown: signed(shift), min: -L.FAME_RANGE, max: L.FAME_RANGE, ruling: !!L.findRuling?.(this.key),
          dcs: t("LOREKEEPER.Fame.Dcs", { common: dcs.common, learned: dcs.learned, secret: dcs.secret }),
          suggest: sug.shift !== shift ? { shift: sug.shift, text: t("LOREKEEPER.Fame.Suggest", { shift: signed(sug.shift), why: t(FAME_WHY[sug.why] ?? FAME_WHY.none, { title: sug.title ?? "" }) }) } : null };
      }
      // The row being changed in What the players know, and each theory's verdict to pick (0.65.0).
      const ed = this.toldEditing ?? null;
      const told = this.model.told ? { ...this.model.told,
        tiers: this.model.told.tiers.map((x) => ({ ...x, editing: ed?.kind === "tier" && ed.id === x.band })),
        befell: this.model.told.befell.map((x) => ({ ...x, editing: ed?.kind === "befell" && ed.id === x.index })),
        theories: this.model.told.theories.map((x) => ({ ...x, options: [["none", t("LOREKEEPER.Told.VerdictNone")], ["true", t("LOREKEEPER.Theory.VerdictTrue")], ["false", t("LOREKEEPER.Theory.VerdictFalse")]].map(([v, label]) => ({ v, label, selected: v === x.verdict })) })) } : null;
      // What the profile holds and lacks (0.97.0): the GM's, for a face with a profile page to fill.
      const profileCheck = fe && !fe.extra && fe.kind !== "Places" && fe.kind !== "Lore" ? L.profileCheck(sectionsOfPage(this.key), { t, writing: this.profileWriting ?? null, draft: this.profileDraft ?? "", all: this.four || !!this.profileAll, ties: (L.getRecord().ties ?? []).filter((x) => x.a === this.key || x.b === this.key).length }) : null;
      // A little life for a face with no Tells or Heart (0.115.0, 32A): its five aspects, each to roll, keep or type, and the lines they make.
      const own = fe ? sectionsOfPage(this.key) : {};
      const aspects = fe && !fe.extra && (fe.kind ?? "People") === "People" && L.setting("aspectsOn") !== false && !L.plainFace?.(L.getRecord(), this.key)
        && !(String(own.Tells ?? "").trim() && String(own.Heart ?? "").trim()) ? (() => {
          const use = L.aspectsFor({ key: this.key, name: fe.name });
          return { rows: L.ASPECT_KINDS.map((k) => ({ kind: k, label: t(`LOREKEEPER.Aspects.Kind.${k}`), text: use.aspects[k], kept: (use.state.kept ?? []).includes(k) || !!String(use.state.own?.[k] ?? "").trim() })),
            tells: [...use.read.common, ...use.read.learned].join(" "), heart: use.read.secret.join(" "),
            traits: (use.traits ?? []).map((x) => t(`LOREKEEPER.Aspects.Trait.${x}`)).join(", ") };
        })() : null;
      // Tells and Heart for the campaign (0.116.0, 33A to 33C): the writer's button, what changed since they were written, Step back.
      const tellsTools = profileCheck ? (() => {
        const changes = L.tellsChangesNow?.(this.key) ?? [];
        const n = fe.tellsHistory?.length ?? 0;
        return { changes: changes.map((c) => ({ ...c, why: t("LOREKEEPER.TH.Changed", { cause: c.cause }) })), history: n ? (n === 1 ? t("LOREKEEPER.TH.HistoryOne") : t("LOREKEEPER.TH.History", { n })) : "" };
      })() : null;
      // The parts under the face fold (0.128.0), each with a glance while shut and kept as this user left them.
      // A face in a hurry (0.132.0): the GM's three lines first; Hunches for everyone who can see the face.
      const hurry = isGM && !this.persona && L.hurryModel ? L.hurryModel(L.getRecord(), this.key, { sections: L.pageSections?.(this.key) ?? {}, t, characters: L.partyCharacters?.() ?? [] }) : null;
      const hunches = !this.persona && L.hunchesNow ? L.hunchesNow(this.key) : null;
      const folds = L.dossierFolds(L.setting("dossierFolds"));
      const glance = L.dossierGlance({ ...this.model, persona: !!this.persona }, { fame, board, isGM, t });
      // This person's creature in the Bestiary (1.22.0), for the GM: a Veteran's dossier opens the Veteran page.
      const bestiaryPage = isGM ? L.bestiaryPageFor(this.key, this.token ?? null) : null;
      const four = this.four ? await L.fourNow(this, this.model) : null;
      return { ...this.model, four, checkOn: !!profileCheck && (!four || four.editing), toolsOn: !four || four.editing, bestiaryPage, folds, glance, stripOn: !!((hurry && !hurry.empty && hurry.speak) || glance.standing), hurry: hurry && !hurry.empty ? { ...hurry, voice: L.voiceWords?.(L.pageSections?.(this.key) ?? {}) ?? [], same: L.hurrySame(hurry.heroes, glance.feelings) } : null, aspectsOpen: !!this.aspectsOpen, hurryEmpty: !!hurry?.empty, hunches, hunchesOn: !!hunches, hunchGlance: hunches ? t("LOREKEEPER.Hunch.Count", { n: hunches.length }) : "", halves, readAlone, told, fromPersona, board, fame, profileCheck, aspects, tellsTools, tabs, current, reads: !!readsHtml, readsHtml, canReads: isGM && !this.persona && !String(this.key ?? "").startsWith("Persona."), hasThreads: this.model.threads.length > 0, threadCount: this.model.threads.length, oneThread: this.model.threads.length === 1,
        unrevealed: this.model.threads.filter((x) => x.dashed).length, emptyText: t(isGM ? "LOREKEEPER.Dossier.EmptyGM" : "LOREKEEPER.Dossier.EmptyPlayer"),
        // A plain stat block is off the web (0.48.0): no button that would only be refused.
        webAllowed: (isGM || !!L.setting("playersWeb")) && !L.plainFace(L.getRecord(), this.key) };
    }

    /** What changed while the reader was away (0.150.0): a new clue lights, and a hunch just ruled takes its stamp. */
    #momentsOnThePage() {
      if (L.setting("moments") === false) return;
      // The seals are pressed one after another (0.193.0): the first time this reader opens the face, or
      // when they hold more bands than last time. Kept in this browser; calm motion and a screen that asks for less skip it.
      const seals = this.element?.querySelector?.(".lk-plate-seals"), held = this.model?.sealsHeld, sealStore = `lk-seals-seen-${game.world?.id}`;
      if (seals && Number.isFinite(held) && !L.motionCalm?.()) try {
        const seen = JSON.parse(globalThis.localStorage?.getItem(sealStore) ?? "{}");
        if (L.sealsPress(seen[this.key], held)) {
          seals.classList.remove("lk-seals-press"); void seals.offsetWidth; seals.classList.add("lk-seals-press");
          // 1.29.0: each seal's stamp as it lands (0.2 s, then one every 0.22 s), with the Bestiary's ring (CSS).
          const on = seals.querySelectorAll(".lk-seal.on").length;
          for (let i = 0; i < on; i++) setTimeout(() => L.sound?.("stamp"), 200 + i * 220 + 300);
        }
        if (seen[this.key] !== held) globalThis.localStorage?.setItem(sealStore, JSON.stringify({ ...seen, [this.key]: held }));
      } catch { /* a browser that keeps nothing simply shows the seals still */ }
      // 1.29.0 (the owner's pick A): a face met since this reader began the book is drawn in by the pen, once.
      const face = this.element?.querySelector?.("img.lk-dossier-face"), faceStore = `lk-faces-drawn-${game.world?.id}`;
      if (face && !L.motionCalm?.()) try {
        const take = L.faceDrawTake(JSON.parse(globalThis.localStorage?.getItem(faceStore) ?? "null"), this.key, L.getRecord().subjects?.[this.key]?.met?.first?.at);
        globalThis.localStorage?.setItem(faceStore, JSON.stringify(take.store));
        if (take.draw) { const go = () => L.drawFace?.(face); if (face.complete && face.naturalWidth) go(); else face.addEventListener("load", go, { once: true }); }
      } catch { /* a browser that keeps nothing simply shows the portrait */ }
      const line = this.element?.querySelector?.(".lk-dossier-clues"), known = this.model?.cluesKnown, store = `lk-clues-seen-${game.world?.id}`;
      if (line && Number.isFinite(known)) try {
        const seen = JSON.parse(globalThis.localStorage?.getItem(store) ?? "{}");
        if (L.cluesRose(seen[this.key], known)) line.classList.add("lk-clue-rose");
        if (seen[this.key] !== known) globalThis.localStorage?.setItem(store, JSON.stringify({ ...seen, [this.key]: known }));
      } catch { /* a browser that keeps nothing simply shows no tick */ }
      const rows = [...(this.element?.querySelectorAll?.(".lk-hunch[data-id]") ?? [])], now = Object.fromEntries(rows.map((r) => [r.dataset.id, r.dataset.verdict]));
      for (const id of L.hunchesRuled(this.hunchesSeen, now)) rows.find((r) => r.dataset.id === id)?.querySelector(".lk-hunch-verdict")?.classList.add("lk-stamped");
      this.hunchesSeen = now;
    }

    setPosition(position) {
      const out = super.setPosition(position);
      const width = Number(this.position?.width);
      if (Number.isFinite(width)) {
        this.compact = this.four || width < NARROW;
        this.element?.classList?.toggle?.("lk-dossier-compact", this.compact);
      }
      return out;
    }

    _onRender() {
      if (this.pendingPlace) {
        const place = this.pendingPlace;
        this.pendingPlace = null;
        try { this.setPosition(place); } catch (err) { console.warn(`${L.ID} | dossier place`, err); }
      }
      this.element?.classList?.toggle?.("lk-dossier-compact", this.four || !!this.compact);
      this.#showLedger();
      // A part opened or shut stays so in every dossier this user opens (0.128.0).
      this.element?.querySelectorAll?.("details.lk-fold[data-fold]")?.forEach((d) => d.addEventListener("toggle", () => {
        const saved = L.dossierFolds(L.setting("dossierFolds"));
        if (saved[d.dataset.fold] === d.open) return;
        game.settings.set(L.ID, "dossierFolds", { ...saved, [d.dataset.fold]: d.open }).catch((err) => console.warn(`${L.ID} | folds`, err));
      }));
      this.#bindBoard();
      this.#momentsOnThePage();
      // A little life starts folded, and a roll or a Keep does not shut it (0.145.0).
      const life = this.element?.querySelector?.("details.lk-aspects");
      life?.addEventListener("toggle", () => { this.aspectsOpen = life.open; });
      // An aspect typed over is kept as the GM's own once left (32A).
      for (const box of this.element?.querySelectorAll?.(".lk-asp-text") ?? []) box.addEventListener("change", async () => {
        if (!game.user?.isGM) return;
        const st = L.aspectsFor({ key: this.key }).state;
        await L.saveAspectState({ home: "record", key: this.key }, { ...st, own: { ...(st.own ?? {}), [box.dataset.kind]: box.value.trim() } }); this.render();
      });
      // The fame slider saves when let go; its number follows while it moves (0.86.0).
      const range = this.element?.querySelector?.(".lk-fame-range");
      if (range) {
        const n = this.element.querySelector(".lk-fame-n");
        range.addEventListener("input", () => { const v = Number(range.value); if (n) n.textContent = v > 0 ? `+${v}` : v < 0 ? `\u2212${-v}` : "0"; });
        range.addEventListener("change", () => { if (game.user?.isGM) L.setFameNow(this.key, Number(range.value)).catch((err) => console.warn(`${L.ID} | fame`, err)); });
      }
      // A theory's verdict picked in What the players know: its line replaced, its new verdict told (0.65.0).
      for (const sel of this.element?.querySelectorAll?.(".lk-told-verdict") ?? []) sel.addEventListener("change", () => { if (game.user?.isGM) L.setTheoryVerdictNow(this.key, sel.dataset.id, sel.value === "true" ? true : sel.value === "false" ? false : null).catch((err) => console.warn(`${L.ID} | verdict`, err)); });
      // The redraw held back while words are typed happens once they are left, and never during a press in the window (review: run
      // between a button's press and its click, it replaced the button and swallowed Save). Any redraw brings the record up to date.
      this.#stale = false;
      const el = this.element;
      if (el && !el.__lkTyping) {
        el.__lkTyping = true;
        el.addEventListener?.("pointerdown", () => { this.#pressed = true; }, true);
        this.#released = new AbortController();
        globalThis.document?.addEventListener?.("pointerup", () => { if (!this.#pressed) return; this.#pressed = false; setTimeout(() => this.#catchUp(), 0); }, { capture: true, signal: this.#released.signal });
        el.addEventListener?.("focusout", () => setTimeout(() => this.#catchUp(), 0));
      }
      // The notes, before the mini web: a face with no ties has no web, and its notes must still save.
      this.element?.querySelector?.(".lk-dossier-mynote")?.addEventListener("change", (ev) => { L.saveMyNote(this.key, ev.target.value).catch((err) => console.warn(`${L.ID} | my note`, err)); });
      // Enter in the party's note or a theory posts it, as its button does (0.68.0).
      for (const [cls, action] of [[".lk-dossier-partynote", "partyNote"], [".lk-dossier-theory", "theory"]]) {
        this.element?.querySelector?.(cls)?.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && !ev.isComposing) { ev.preventDefault(); this.element?.querySelector?.(`[data-action="${action}"]`)?.click(); } });
      }
      // 1.69.0: with a tab focused, the arrow keys move between tabs (Home and End to the ends); focus stays on the tab picked.
      const nav = this.element?.querySelector?.(".lk-dossier-tabs");
      nav?.addEventListener("keydown", (ev) => {
        if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || !ev.target?.closest?.(".lk-dossier-tab")) return;
        const ids = [...nav.querySelectorAll(".lk-dossier-tab")].map((b) => b.dataset.tab);
        const next = L.dossierTabStep(ids, nav.querySelector(".lk-dossier-tab.active")?.dataset?.tab, ev.key);
        if (!next) return;
        ev.preventDefault(); ev.stopPropagation();
        nav.querySelector(`.lk-dossier-tab[data-tab="${next}"]`)?.click();
      });
      // A tab just picked keeps the focus through the redraw (and a second redraw soon after), unless something else took it.
      // After Foundry has finished the redraw, which can leave the focus nowhere.
      if (Date.now() - this.#tabFocus < 1500) setTimeout(() => {
        const had = globalThis.document?.activeElement;
        if (!had || had === globalThis.document.body || !had.isConnected) this.element?.querySelector?.(".lk-dossier-tabs .lk-dossier-tab.active")?.focus?.();
      }, 0);
      // 1.70.0 (look A): the faces opened last, a row across the top of the window; one click switches this window to one.
      this.#recentRow();
      this.element?.querySelector?.(".lk-standing-whybox")?.addEventListener("change", (ev) => { L.setStandingWhyNow(this.key, ev.target.value).catch((err) => console.warn(`${L.ID} | standing`, err)); });
      this.element?.querySelector?.(".lk-dossier-note")?.addEventListener("change", (ev) => {
        const subject = subjectOf(this.key);
        if (subject && game.user?.isGM) L.setNote(subject, ev.target.value).catch((err) => console.warn(`${L.ID} | note`, err));
      });
      const canvas = this.element?.querySelector?.("canvas.lk-dossier-web");
      if (!canvas || !this.model) return;
      // The tie pointed at (0.63.0): drawn bolder, with its words.
      let hover = null;
      const draw = () => {
        // The window is a fixed width; the first paint can measure the frame before Foundry sizes it, so never draw wider than the window holds.
        const W = Math.min(canvas.clientWidth || (WIDTH - 32), WIDTH - 32), H = canvas.clientHeight || 160;
        canvas.width = W; canvas.height = H;
        const ctx = canvas.getContext?.("2d");
        if (ctx) this.spots = L.drawMiniWeb(ctx, this.model, { W, H, hover });
      };
      draw();
      // The frame takes its width after the first paint; draw again whenever the canvas is resized.
      if (globalThis.ResizeObserver) { this.#observer?.disconnect?.(); this.#observer = new ResizeObserver(() => draw()); this.#observer.observe(canvas); }
      else setTimeout(draw, 150);
      const at = (ev) => { const rect = canvas.getBoundingClientRect(); return { x: ev.clientX - rect.left, y: ev.clientY - rect.top }; };
      const said = this.element?.querySelector?.(".lk-dossier-websaid"), note = this.element?.querySelector?.(".lk-dossier-webnote");
      const faceAt = (x, y) => this.spots.find((s) => Math.hypot(s.x - x, s.y - y) <= 14) ?? null;
      canvas.addEventListener("pointermove", (ev) => {
        const { x, y } = at(ev);
        const hit = L.miniWebThreadAt(this.spots, x, y);
        const face = faceAt(x, y);
        canvas.style.cursor = face || hit ? "pointer" : "";
        const next = face ? null : hit?.id ?? null;
        if (next !== hover) {
          hover = next; draw();
          // Its words in the line beneath the web, where the count of threads stood.
          if (said) { said.textContent = L.miniWebSaid(hit, { t }); said.hidden = !said.textContent; if (note) note.hidden = !said.hidden; }
        }
      });
      canvas.addEventListener("pointerleave", () => { if (hover) { hover = null; draw(); } if (said) { said.hidden = true; if (note) note.hidden = false; } });
      // A face opens its dossier; a tie's thread opens that tie on the Web (its card for the GM, its row lit for a player); the field, the Web here.
      canvas.addEventListener("click", (ev) => {
        const { x, y } = at(ev);
        const face = faceAt(x, y);
        if (face) return L.openDossier({ key: face.key });
        const thread = L.miniWebThreadAt(this.spots, x, y);
        if (thread) return L.openWeb?.({ focus: this.key, tie: thread.id });
        LorekeeperDossier.#onOpenWeb.call(this);
      });
    }

    /** Sit beside a sheet and follow it. */
    dockTo(sheet) {
      this.sheet = sheet;
      const place = () => {
        if (instances.get(this.key) !== this || this.sheet !== sheet) return;
        const pos = sheet?.position ?? {};
        const { left, top, width, compact } = L.dockFit({ left: pos.left, top: pos.top, width: pos.width }, { wide: this.four ? FOUR : WIDTH, viewport: { width: globalThis.innerWidth ?? Infinity, height: globalThis.innerHeight ?? Infinity } });
        this.compact = this.four || compact;
        // Before the first paint there is no frame to move: remember the place and let the render apply it.
        // Never written into this.position: Foundry 13 guards it with a Proxy whose set trap returns the
        // value, so a sheet at the screen's top edge (top 0) threw out of the sheet's own setPosition.
        if (!this.rendered || !this.element) { this.pendingPlace = { left, top, width }; return; }
        this.element.classList.toggle("lk-dossier-compact", this.compact);
        try { this.setPosition({ left, top, width }); } catch (err) { console.warn(`${L.ID} | dossier place`, err); }
      };
      // The sheet follows its own drags and resizes through setPosition; the dossier follows the sheet.
      if (!sheet.__lkDossierFollow && typeof sheet.setPosition === "function") {
        const original = sheet.setPosition.bind(sheet);
        sheet.setPosition = (...args) => {
          const out = original(...args);
          // A dossier that cannot follow never breaks the sheet it follows.
          for (const d of instances.values()) if (d.sheet === sheet) { try { d.follow?.(); } catch (err) { console.warn(`${L.ID} | dossier follow`, err); } }
          return out;
        };
        sheet.__lkDossierFollow = true;
      }
      this.follow = place;
      place();
      // The render hook fires before the sheet has taken its place; follow it once it has.
      for (const ms of [0, 120, 400]) setTimeout(place, ms);
    }

    _onClose(options) {
      super._onClose?.(options);
      this.#observer?.disconnect?.(); this.#observer = null;
      this.#released?.abort?.(); this.#released = null;
      if (instances.get(this.key) === this) instances.delete(this.key);
    }

    /** A persona the GM does not like: roll the token again, and show the new one. */
    static async #onReroll() {
      if (!this.persona || !this.token) return;
      await L.givePersona?.(this.token, { reroll: true });
      this.render();
    }

    /** The GM's board controls: each change is written at once. */
    #bindBoard() {
      const box = this.element?.querySelector?.(".lk-dossier-board");
      if (!box || !game.user?.isGM) return;
      const key = this.key;
      box.querySelector(".lk-board-place")?.addEventListener("change", (ev) => L.setPlaceNow(key, ev.target.value));
      const fate = () => {
        const kind = box.querySelector(".lk-board-fate")?.value ?? "";
        return kind ? { kind, note: box.querySelector(".lk-board-fate-note")?.value ?? "", shown: !!box.querySelector(".lk-board-fate-shown")?.checked } : null;
      };
      for (const sel of [".lk-board-fate", ".lk-board-fate-note", ".lk-board-fate-shown"]) box.querySelector(sel)?.addEventListener("change", () => L.setFateNow(key, fate()));
      // Unticking asks first when the face would lose that faction's clues, learning or head (0.65.0, the audit: it went silently).
      box.querySelectorAll(".lk-board-faction").forEach((cb) => cb.addEventListener("change", async () => {
        if (!cb.checked && !(await L.factionLeaveOk(key, cb.value))) { cb.checked = true; return; }
        await L.setFactionsNow(key, [...box.querySelectorAll(".lk-board-faction:checked")].map((x) => x.value));
      }));
      box.querySelector(".lk-board-newfaction")?.addEventListener("click", async () => {
        const made = await foundry.applications.api.DialogV2.prompt({
          window: { title: t("LOREKEEPER.Cork.NewFaction") },
          content: `<p><label>${L.escape(t("LOREKEEPER.Cork.FactionName"))} <input type="text" name="name" maxlength="60" autofocus /></label></p><p><label>${L.escape(t("LOREKEEPER.Cork.FactionColour"))} <input type="color" name="colour" value="#d4b25f" /></label></p><p class="lk-muted">${L.escape(t("LOREKEEPER.Cork.FactionHint"))}</p>`,
          ok: { label: t("LOREKEEPER.Cork.Add"), callback: (ev, button) => ({ name: button.form.elements.name.value, colour: button.form.elements.colour.value }) },
          rejectClose: false
        });
        if (!made?.name?.trim()) return;
        const id = await L.addFactionNow(made);
        if (id) await L.setFactionsNow(key, [...(L.getRecord().subjects?.[key]?.factions ?? []), id]);
      });
    }

    /** The person stays, the name goes: roll only a new name. */
    static async #onRerollName() {
      if (!this.persona || !this.token) return;
      await L.renamePersonaToken?.(this.token);
      this.render();
    }

    /** Roll again (0.124.0, 37A): new aspects under the persona's lore. */
    static async #onPersonaLoreAgain() {
      if (!this.persona || !this.token) return;
      await L.rerollPersonaLore?.(this.token);
      this.render();
    }
    /** Keep (37A): this persona becomes a character with this lore as their own page. */
    static async #onPersonaKeep() {
      if (!this.persona || !this.token) return;
      const key = await L.promotePersona?.(this.token, { lore: L.personaLoreNow(this.token) });
      if (!key) return;
      ui.notifications?.info?.(game.i18n.format("LOREKEEPER.PersonaLore.Kept", { name: this.persona.name }));
      const sheet = this.sheet;
      await this.close();
      L.openDossier({ key, sheet });
    }

    /** The GM wants this one kept: a character of the Dramatis Personae, whose own dossier takes this one's place. */
    static async #onPromote() {
      if (!this.persona || !this.token) return;
      // The card (0.124.0, 37B): the profile and their drafted lore page, written together.
      const key = await L.promotePersonaCard?.(this.token);
      if (!key) return;
      ui.notifications?.info?.(game.i18n.format("LOREKEEPER.Persona.PromoteDone", { name: this.persona.name }));
      const sheet = this.sheet;
      await this.close();
      L.openDossier({ key, sheet });
    }

    /** Made a character by mistake: back to a persona; this dossier closes with the character. */
    static async #onDemote() {
      const name = L.getRecord().subjects?.[this.key]?.name ?? "";
      if (!(await L.demotePersona?.(this.key))) return;
      ui.notifications?.info?.(game.i18n.format("LOREKEEPER.Persona.DemoteDone", { name }));
      const sheet = this.sheet;
      await this.close();
      if (sheet?.rendered) L.dossierForSheet(sheet);
    }

    // ---- What the players know, put right (0.65.0) ----
    #stale = false;
    #tabFocus = 0;
    #recentRow() {
      const content = this.element?.querySelector?.(".window-content");
      content?.querySelector?.(":scope > .lk-recent-row")?.remove();
      if (!content || this.persona || !this.model) return;
      const name = this.element.querySelector(".lk-dossier-name")?.textContent?.trim();
      if (!name) return;
      L.keepRecentFace({ key: this.key, name, img: this.element.querySelector("img.lk-dossier-face")?.getAttribute("src") ?? "" });
      const html = L.recentRowHtml(L.recentFaces(), this.key, { label: game.i18n.localize("LOREKEEPER.Dossier.Recent"), esc: L.escape });
      if (!html) return;
      content.insertAdjacentHTML("afterbegin", html);
      content.querySelector(":scope > .lk-recent-row")?.addEventListener("click", (ev) => {
        const b = ev.target?.closest?.("[data-recent]");
        if (!b) return;
        ev.preventDefault();
        const { left, top } = this.position ?? {};
        const next = L.openDossier({ key: b.dataset.recent });
        if (!next || next === this) return;
        Promise.resolve(next.render?.({ force: true })).then(() => { if (Number.isFinite(left)) next.setPosition?.({ left, top }); }).catch(() => {});
        this.close();
      });
    }
    #pressed = false;
    #released = null;
    #catchUp() { if (this.#stale && !this.#pressed && !this.#typing()) this.render(); }
    /** Words being typed in this dossier: a redraw now would take them from under the fingers. */
    #typing() { const a = globalThis.document?.activeElement; return !!a && !!this.element?.contains?.(a) && (a.matches?.('input[type="text"], textarea') ?? false); }
    /** The record changed: draw again, unless words are being typed here (then once they are left). */
    refresh() { if (this.#typing()) { this.#stale = true; return; } return this.render(); }
    static #onToldEditTier(event, target) { this.toldEditing = { kind: "tier", id: target?.dataset?.band }; return this.render(); }
    static #onToldEditBefell(event, target) { this.toldEditing = { kind: "befell", id: Number(target?.dataset?.index) }; return this.render(); }
    static #onToldCancel() { this.toldEditing = null; return this.render(); }
    static async #onToldSaveTier(event, target) {
      const band = target?.dataset?.band, text = this.element?.querySelector?.(".lk-told-text")?.value ?? "";
      this.toldEditing = null;
      if (band && game.user?.isGM) await L.editTierTextNow(this.key, band, L.paragraphsOf(text));
      return this.render();
    }
    static async #onToldSaveBefell(event, target) {
      const index = Number(target?.dataset?.index), text = this.element?.querySelector?.(".lk-told-befell")?.value ?? "";
      this.toldEditing = null;
      if (Number.isInteger(index) && game.user?.isGM) await L.editBefellNow(this.key, index, text);
      return this.render();
    }
    static async #onToldTakeTier(event, target) { if (game.user?.isGM && target?.dataset?.band) await L.takeBackTierNow(this.key, target.dataset.band); return this.render(); }
    static async #onToldTakeRead(event, target) { if (game.user?.isGM && target?.dataset?.band) await L.takeBackReadNow(this.key, target.dataset.band); return this.render(); }
    static async #onToldForget(event, target) { if (game.user?.isGM) await L.forgetMeetingNow(this.key, Number(target?.dataset?.index)); return this.render(); }
    static async #onToldRemoveBefell(event, target) { if (game.user?.isGM) await L.removeBefellNow(this.key, Number(target?.dataset?.index)); return this.render(); }

    /** + Tie (0.63.0): the Web opens on this face, waiting for the face to tie it to. */
    // The Web takes a moment to open (0.99.0, found live: nothing said it was coming): the button waits, then lets go.
    static #onAddTie(event, target) {
      if (!game.user?.isGM) return;
      const web = L.openWeb?.({ focus: this.key, link: true });
      if (!target || web?.rendered) return;
      target.disabled = true; target.classList.add("lk-busy");
      const start = Date.now(), wait = setInterval(() => { if (web?.rendered || Date.now() - start > 5000) { clearInterval(wait); target.disabled = false; target.classList.remove("lk-busy"); } }, 100);
    }
    /** A hunch written down (0.132.0): a player's travels to the GM. */
    static async #onHunchAdd() {
      const text = await foundry.applications.api.DialogV2.prompt({ window: { title: t("LOREKEEPER.Hunch.Title") }, rejectClose: false,
        content: `<p>${L.escape(t("LOREKEEPER.Hunch.Lead", { name: this.model?.name ?? "" }))}</p><input type="text" name="text" autocomplete="off" placeholder="${L.escape(t("LOREKEEPER.Hunch.Hint"))}" />`,
        ok: { label: t("LOREKEEPER.Hunch.Add"), callback: (ev, b) => b.form.elements.text.value } });
      if (String(text ?? "").trim()) await L.addHunchNow(this.key, String(text).trim());
    }
    static async #onHunchRule(event, target) { await L.ruleHunchNow(target?.dataset?.id, target?.dataset?.verdict === "clear" ? null : target?.dataset?.verdict); }
    static async #onHunchRemove(event, target) { await L.removeHunchNow(target?.dataset?.id); }
    static #onOpenWeb() {
      // The face is focused once the web is up, whether it was open already or has to open first.
      L.openWeb?.({ focus: this.model ? this.key : null });
    }
    static async #onOpenPage() {
      if (!game.user?.isGM) return;
      const page = L.dramatisPage?.(this.key) ?? (await L.syncDramatis(L.getRecord(), this.key));
      if (page) L.openPage(page);
    }
    static #onReads() {
      if (!game.user?.isGM) return;
      this.reads = !this.reads;
      this.render();
    }
    /** Make it mine (0.123.0, 36A): the band's book lines into the face's own page, in the writer. */
    static async #onReadsMine(event, target) { if (game.user?.isGM) await L.makeLoreMineNow(this.key, target?.dataset?.band); }
    static async #onReadsPage(event, target) {
      const uuid = target?.dataset?.uuid;
      if (!game.user?.isGM || !uuid) return;
      const page = await fromUuid(uuid);
      if (page) L.openPage(page);
    }
    // ---- What the profile lacks (0.97.0): a section written right here, into the Dramatis page ----
    static #onProfileWrite(event, target) {
      if (!game.user?.isGM) return;
      const section = target?.dataset?.section ?? null;
      this.profileWriting = section;
      this.profileDraft = section === "Relationships" && !String(sectionsOfPage(this.key).Relationships ?? "").trim() ? L.relationshipsDraft(L.getRecord(), this.key, { t }) : "";
      this.render();
    }
    static #onProfileAll() { this.profileAll = !this.profileAll; this.render(); }
    static #onProfileCancel() { this.profileWriting = null; this.profileDraft = ""; this.render(); }
    static async #onProfileSave(event, target) {
      if (!game.user?.isGM) return;
      const section = target?.dataset?.section, text = this.element?.querySelector?.(`.lk-pc-text[data-section="${section}"]`)?.value ?? "";
      if (!section) return;
      try { await L.syncDramatis(L.getRecord(), this.key, { sections: { [section]: String(text).trim() } }); } catch (err) { console.warn(`${L.ID} | profile`, err); }
      this.profileWriting = null; this.profileDraft = "";
      this.render();
    }
    // ---- A little life (0.115.0, 32A): the face's aspects, rolled, kept, typed, then written as Tells and Heart ----
    static async #onAspectRoll(event, target) {
      const k = target?.dataset?.kind; if (!game.user?.isGM || !k) return;
      const st = L.aspectsFor({ key: this.key }).state;
      const next = L.rerollAspects({ ...st, own: { ...(st.own ?? {}), [k]: "" }, kept: (st.kept ?? []).filter((x) => x !== k) }, { kinds: [k] });
      await L.saveAspectState({ home: "record", key: this.key }, next); this.render();
    }
    static async #onAspectKeep(event, target) {
      const k = target?.dataset?.kind; if (!game.user?.isGM || !k) return;
      const st = L.aspectsFor({ key: this.key }).state, kept = st.kept ?? [];
      await L.saveAspectState({ home: "record", key: this.key }, { ...st, kept: kept.includes(k) ? kept.filter((x) => x !== k) : [...kept, k] }); this.render();
    }
    static async #onAspectRollAll() {
      if (!game.user?.isGM) return;
      await L.saveAspectState({ home: "record", key: this.key }, L.rerollAspects(L.aspectsFor({ key: this.key }).state)); this.render();
    }
    static async #onTellsWrite() { if (game.user?.isGM) await L.openTellsWriter(this.key); }
    static async #onTellsTake(event, target) { if (game.user?.isGM) await L.takeTellsChange(this.key, target?.dataset?.id, target?.dataset?.act); }
    static async #onTellsBack() { if (game.user?.isGM) await L.stepBackTellsNow(this.key); }
    static async #onAspectSave() {
      if (!game.user?.isGM) return;
      const use = L.aspectsFor({ key: this.key });
      try { await L.syncDramatis(L.getRecord(), this.key, { sections: L.aspectSections(use) }); } catch (err) { console.warn(`${L.ID} | aspects`, err); }
      await L.saveAspectState({ home: "record", key: this.key }, { ...use.state, saved: true });
      ui.notifications?.info?.(t("LOREKEEPER.Aspects.Saved", { name: L.getRecord().subjects?.[this.key]?.name ?? "" }));
      this.render();
    }
    static #onWriteLore() { if (game.user?.isGM) L.openLoreWriter(this.key); }
    static async #onEditLore() { if (game.user?.isGM) await L.editLoreInFoundry(this.key); }
    /** 1.61.0: the narrow dossier's short meetings line opens to the whole ledger and back; kept while this window is open. */
    static #onLedgerAll() {
      this.ledgerOpen = !this.ledgerOpen;
      this.#showLedger();
    }
    #showLedger() {
      const box = this.element?.querySelector?.(".lk-dossier");
      box?.classList?.toggle?.("lk-ledger-open", !!this.ledgerOpen);
      const b = this.element?.querySelector?.(".lk-ledger-more");
      if (b) { b.textContent = game.i18n.localize(this.ledgerOpen ? "LOREKEEPER.Ledger.ShowLess" : "LOREKEEPER.Ledger.ShowAll"); b.setAttribute("aria-expanded", String(!!this.ledgerOpen)); }
    }
    static #onPickTab(event, target) {
      this.tab = target?.dataset?.tab ?? null;
      this.#tabFocus = target?.classList?.contains?.("lk-dossier-tab") ? Date.now() : 0;
      if (!this.four) L.keepDossierTab?.(this.key, this.tab);
      this.render();
    }
    static #onJump(event, target) {
      const key = target?.dataset?.key;
      if (key) L.openDossier({ key });
    }
    static async #onMet() {
      const subject = subjectOf(this.key);
      if (subject && game.user?.isGM) await L.meetNow(subject);
    }
    static async #onMask() {
      const subject = subjectOf(this.key);
      if (subject && game.user?.isGM) await L.maskFaceAsked(subject);
    }
    static async #onReveal() {
      const subject = subjectOf(this.key);
      if (!subject || !game.user?.isGM) return;
      const e = L.getRecord().subjects?.[subject.key];
      if (!e?.mask?.masked || e.mask.revealed) return ui.notifications?.info?.(t("LOREKEEPER.Faces.NothingToReveal"));
      await L.revealFaceAsked(subject);
    }
    /** Unmask (0.67.0): quietly, after a yes/no question. */
    static async #onUnmask() {
      const subject = subjectOf(this.key);
      if (!subject || !game.user?.isGM) return;
      await L.unmaskFaceAsked(subject);
    }
    static async #onSay() {
      if (game.user?.isGM) await L.sayQuote(this.key);
    }
    static async #onTheory() {
      const box = this.element?.querySelector?.(".lk-dossier-theory");
      const text = box?.value ?? "";
      // No GM to keep it: the theory stays in its box (0.127.0, review).
      if (!String(text).trim() || L.noGMHere()) return;
      await L.pinTheoryNow(this.key, text);
      if (box) box.value = "";
      this.tab = "lk-theories";
      this.render();
    }
    static async #onJudgeTrue(event, target) { if (game.user?.isGM) await L.judgeTheoryNow(this.key, target?.dataset?.id, true); }
    static async #onJudgeFalse(event, target) { if (game.user?.isGM) await L.judgeTheoryNow(this.key, target?.dataset?.id, false); }
    static async #onDropTheory(event, target) { if (game.user?.isGM) await L.dropTheoryNow(this.key, target?.dataset?.id); }
    /** The red eye (0.58.0): everyone the party has met shown by name, or hooded again. */
    static async #onFactionShown(event, target) {
      if (!game.user?.isGM) return;
      await L.toggleFactionRevealNow(target?.dataset?.id, "everyone");
    }
    /** The hood (0.58.0): the faction revealed with every member hooded, or hidden from the players again. */
    static async #onFactionReveal(event, target) {
      if (!game.user?.isGM) return;
      await L.toggleFactionRevealNow(target?.dataset?.id, "hood");
    }
    /** Only that this face is of the faction, shown to the players or hidden again (0.55.0). */
    static async #onMembershipShown(event, target) {
      if (!game.user?.isGM) return;
      const id = target?.dataset?.id;
      const e = L.getRecord().subjects?.[this.key];
      if (e && id) await L.setMembershipKnownNow(this.key, id, !(e.factionsKnown ?? []).includes(id));
      L.refreshDossiers?.(); L.refreshWeb?.(); L.refreshCorks?.();
    }
    /** One feud shown to the players, or hidden again (0.55.0). */
    static async #onFeudShown(event, target) {
      if (!game.user?.isGM) return;
      const f = (L.getRecord().feuds ?? []).find((x) => x.id === target?.dataset?.feud);
      if (f) await L.setFeudNow(f.id, { shown: !f.shown });
      L.refreshDossiers?.();
    }
    /** Another member of the faction, by their dossier. */
    static #onOpenMate(event, target) { const key = target?.dataset?.key; if (key) L.openDossier?.({ key }); }

    /** How this face feels about one character, a step at a time (0.68.0): the GM's hand; a note comes with Read my notes. */
    static async #onFeelWarmer(event, target) { if (game.user?.isGM) await L.feelNow(this.key, target?.dataset?.char, 1); }
    static async #onFeelColder(event, target) { if (game.user?.isGM) await L.feelNow(this.key, target?.dataset?.char, -1); }
    static async #onFeelHide(event, target) {
      if (!game.user?.isGM) return;
      const { char, id } = target?.dataset ?? {};
      const line = L.getRecord().subjects?.[this.key]?.feelings?.[char]?.log?.find((l) => l.id === id);
      if (line) await L.setFeelingHiddenNow(this.key, char, id, !line.hidden);
    }
    static async #onFeelRemove(event, target) { if (game.user?.isGM) await L.removeFeelingLineNow(this.key, target?.dataset?.char, target?.dataset?.id); }
    /** A note for the whole party on this face (0.68.0). */
    static async #onPartyNote() {
      const box = this.element?.querySelector?.(".lk-dossier-partynote");
      const text = String(box?.value ?? "").trim();
      // No GM to keep it: the note stays in its box (0.127.0, review).
      if (!text || L.noGMHere()) return;
      await L.addPartyNoteNow({ kind: "face", key: this.key }, text);
      if (box) box.value = "";
      this.tab = "lk-notes";
      this.render();
    }
    static async #onRemovePartyNote(event, target) { const id = target?.dataset?.id; if (id) await L.removePartyNoteNow(id); this.render(); }
    static #onPlayThem() { if (game.user?.isGM) L.openPlayCard?.({ key: this.key }); }
    static async #onClueTold() { if (game.user?.isGM) await L.clueToldNow(this.key); }
    static async #onUseFame(event, target) { if (game.user?.isGM) await L.setFameNow(this.key, Number(target?.dataset?.shift) || 0); }
    static async #onWarmer() { if (game.user?.isGM) await L.setStandingNow(this.key, L.standingOf(L.getRecord().subjects[this.key]) + 1); }
    static async #onColder() { if (game.user?.isGM) await L.setStandingNow(this.key, L.standingOf(L.getRecord().subjects[this.key]) - 1); }
  }

  /** The GM's hand on a face's standing. */
  /**
   * A clue told at the table (0.88.0): the next clue the party lacks, lowest band first, marked known for everyone and on The
   * Lore, with no whisper (the GM said it aloud). Says so when there is none left.
   */
  L.clueToldNow = async (key) => {
    if (!game.user?.isGM) return false;
    const subject = L.recordSubject?.(key);
    const entry = L.getRecord().subjects?.[key];
    if (!subject || !entry) return false;
    const { harvested, sourceUuid } = await L.loreFor(subject);
    const clue = L.cluesFor({ band: "secret", harvested, entryBands: entry.bands ?? {}, count: 1 });
    if (!Object.keys(clue.texts).length) { ui.notifications?.info?.(t("LOREKEEPER.Clue.NoneLeft", { name: entry.mask?.realName || entry.name })); return false; }
    const stamp = L.stampDate?.() ?? { at: new Date().toISOString(), gameDate: null };
    await L.serial(async () => { await L.saveRecord(L.reveal(L.getRecord(), { subject, texts: clue.texts, by: { userId: game.user.id, actorName: "" }, at: stamp.at, gameDate: stamp.gameDate, sourceUuid, partial: clue.partial, totals: clue.totals, how: "told" })); });
    try { await L.syncSubject?.(L.getRecord(), key); } catch (err) { console.warn(`${L.ID} | a clue told`, err); }
    const [band] = Object.keys(clue.texts);
    ui.notifications?.info?.(t("LOREKEEPER.Clue.ToldDone", { band: t(`LOREKEEPER.Tier.${band}`), text: clue.texts[band][0] }));
    L.refreshDossiers?.();
    return true;
  };

  /** Why a fame is suggested, by L.fameSuggest's reason. */
  const FAME_WHY = { masked: "LOREKEEPER.Fame.Why.masked", legendary: "LOREKEEPER.Fame.Why.legendary", title: "LOREKEEPER.Fame.Why.title", mighty: "LOREKEEPER.Fame.Why.mighty", none: "LOREKEEPER.Fame.Why.none" };
  /** A face's fame set (0.86.0): the GM's; every open dossier and card reads it at once. */
  L.setFameNow = (key, n) => L.serial(async () => { await L.saveRecord(L.setFame(L.getRecord(), key, n)); });
  L.setStandingNow = (key, n) => L.serial(async () => { await L.saveRecord(L.setStanding(L.getRecord(), key, n)); });
  L.setStandingWhyNow = (key, note) => (game.user?.isGM ? L.serial(async () => { const b = L.getRecord(), n = L.setStandingWhy(b, key, note); if (n !== b) await L.saveRecord(n); }) : Promise.resolve());

  /**
   * Each player's own notes on faces, kept on the user (0.127.0). A GM's stay in their browser as before (final review): a
   * user setting reaches every client, and the GM's notes are no player's to hold.
   */
  const browserNotes = () => game.settings?.storage?.get?.("client") ?? globalThis.localStorage;
  const BROWSER_NOTES = `${L.ID}.playerNotes`;
  const readBrowserNotes = () => { try { const v = JSON.parse(browserNotes()?.getItem?.(BROWSER_NOTES) ?? "null"); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
  L.myNotes = () => { if (game.user?.isGM) return readBrowserNotes(); const v = L.setting("playerNotes"); return v && typeof v === "object" ? v : {}; };
  L.saveMyNote = async (key, text) => {
    const notes = { ...L.myNotes() };
    if (String(text ?? "").trim()) notes[key] = String(text); else delete notes[key];
    if (game.user?.isGM) return browserNotes()?.setItem?.(BROWSER_NOTES, JSON.stringify(notes));
    await game.settings.set(L.ID, "playerNotes", notes);
  };
  /**
   * 0.127.0 (review): notes kept in this browser before go to whoever logs in here first, once: this world's faces only, a note
   * already on the user kept beside the old one, and taken off the browser only once saved, so the next user here never sees them.
   */
  L.moveBrowserNotes = async () => {
    if (game.user?.isGM) return 0;
    const store = browserNotes(), id = BROWSER_NOTES;
    let old = null;
    try { old = JSON.parse(store?.getItem?.(id) ?? "null"); } catch { old = null; }
    if (!old || typeof old !== "object") return 0;
    const faces = L.getRecord().subjects ?? {};
    // Only faces this player may see (final review): a GM's old notes on this browser never go to a player who logs in here first.
    const moving = Object.keys(old).filter((k) => faces[k] && (L.mayView?.(faces[k], game.user?.id) ?? true) && String(old[k] ?? "").trim());
    if (!moving.length) return 0;
    const notes = { ...L.myNotes() };
    for (const k of moving) { const was = String(old[k]), now = String(notes[k] ?? ""); notes[k] = now.includes(was) ? now : now.trim() ? `${now} ${was}` : was; }
    await game.settings.set(L.ID, "playerNotes", notes);
    const left = Object.fromEntries(Object.entries(old).filter(([k]) => !moving.includes(k)));
    if (Object.keys(left).length) store.setItem(id, JSON.stringify(left)); else store.removeItem(id);
    return moving.length;
  };

  /** A theory pinned: the GM writes; a player's travels by socket. */
  L.pinTheoryNow = async (key, text) => {
    if (game.user?.isGM) return L.serial(async () => { await L.saveRecord(L.addTheory(L.getRecord(), key, { text, by: game.user.id, at: new Date().toISOString() })); });
    // 0.127.0 (review): no GM to keep it, so not "Theory pinned".
    if (L.noGMHere()) return false;
    try { L.sendToGM({ type: "theory", key, text, by: game.user?.id ?? null, at: new Date().toISOString() }); } catch (err) { console.warn(`${L.ID} | theory`, err); }
    ui.notifications?.info?.(t("LOREKEEPER.Theory.Pinned"));
    return null;
  };
  L.onTheorySocket = (data, senderId = null) => {
    if (data?.type !== "theory" || !game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf) || !L.gmHeard(data, senderId)) return;
    // From the one who sent it, whatever it claims (player audit); a rehearsal hands it in directly, with no sender.
    const by = senderId ?? data.by;
    const e = L.getRecord().subjects[data.key];
    if (!e || !L.mayView(e, by)) return;
    const text = String(data.text ?? "").slice(0, 500);
    L.serial(async () => { await L.saveRecord(L.addTheory(L.getRecord(), data.key, { text, by, at: data.at })); }).catch((err) => console.warn(`${L.ID} | theory`, err));
  };
  /**
   * The GM's verdict, set or changed (0.65.0): the record; its own What befell line replaced (Not yet takes it
   * away); a new verdict told to the table; the face's Lore page rewritten. The one way to judge (the Board and the rehearsal too).
   */
  L.setTheoryVerdictNow = (key, id, verdict) => L.serial(async () => {
    const before = L.getRecord();
    const th0 = before.subjects?.[key]?.theories?.find((x) => x.id === id);
    if (!th0 || (th0.verdict ?? null) === verdict) return false;
    const stamp = L.stampDate?.() ?? {};
    const next = L.retheory(before, key, id, verdict, { t, at: stamp.at ?? new Date().toISOString(), gameDate: stamp.gameDate ?? null });
    await L.saveRecord(next);
    const e = next.subjects[key], th = e?.theories?.find((x) => x.id === id);
    if (th && verdict !== null) {
      const line = L.theoryLine(th, { name: e.name, t });
      try { await ChatMessage.create({ content: `<div class="lk-whisper lk-theory"><p class="lk-opener">${L.escape(line)}</p></div>`, speaker: L.speaker(), flags: { [L.ID]: { theory: true, ...L.rehearsalFlag() } }, ...L.rehearsalWhisper() }); } catch (err) { console.warn(`${L.ID} | theory line`, err); }
    }
    try { await L.syncSubject(next, key); } catch (err) { console.warn(`${L.ID} | theory page`, err); }
    return true;
  });
  L.judgeTheoryNow = (key, id, verdict) => L.setTheoryVerdictNow(key, id, verdict);
  /** A theory taken down from the GM's panel (0.65.0 review): asked first with its words; its verdict line leaves What befell too. */
  L.dropTheoryNow = async (key, id) => {
    const e = L.getRecord().subjects?.[key], th = e?.theories?.find((x) => x.id === id);
    if (!game.user?.isGM || !th) return false;
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Theory.Drop") }, rejectClose: false,
      content: `<p>${L.escape(t("LOREKEEPER.Told.DropAsk", { name: e.mask?.realName || e.name || key }))}</p><p class="lk-told-line">${L.escape(th.text)}</p>` });
    if (!ok) return false;
    return L.serial(async () => {
      const before = L.getRecord(), next = L.dropTheory(before, key, id, { t });
      if (next === before) return false;
      await L.saveRecord(next);
      try { await L.syncSubject(next, key); } catch (err) { console.warn(`${L.ID} | theory page`, err); }
      return true;
    });
  };

  // ---- 0.133.0 (hunches): the GM writes; a player's hunch, or taking down their own, travels by socket to the active GM ----
  const activeGM = () => !!game.user?.isGM && !(game.users?.activeGM && !game.users.activeGM.isSelf);
  /** A hunch written on a face: saved by the GM; a player's sent (false when no GM is here to keep it, null once sent). */
  L.addHunchNow = async (key, text) => {
    if (!String(text ?? "").trim()) return false;
    if (game.user?.isGM) return L.serial(async () => {
      const before = L.getRecord(), next = L.addHunch(before, { key, text, by: game.user.id, byName: L.authorName?.(game.user.id) || game.user.name || "" });
      if (next === before) return false;
      await L.saveRecord(next);
      return next.hunches.at(-1);
    });
    if (L.noGMHere()) return false;
    try { L.sendToGM({ type: "hunch", key, text: String(text).slice(0, 300), at: new Date().toISOString() }); } catch (err) { console.warn(`${L.ID} | hunch`, err); }
    ui.notifications?.info?.(t("LOREKEEPER.Hunch.Sent"));
    return null;
  };
  /** A hunch taken down: the GM's own hand, or its author's, sent. */
  L.removeHunchNow = async (id) => {
    if (game.user?.isGM) return L.serial(async () => { const before = L.getRecord(), next = L.removeHunch(before, id, { isGM: true }); if (next === before) return false; await L.saveRecord(next); return true; });
    const h = (L.getRecord().hunches ?? []).find((x) => x.id === id);
    if (!h || h.by !== game.user?.id) return false;
    if (L.noGMHere()) return false;
    try { L.sendToGM({ type: "hunchRemove", id }); } catch (err) { console.warn(`${L.ID} | hunch`, err); }
    return null;
  };
  /** The active GM keeps a player's hunch, as its sender wrote it (never whoever the message claims), on a face they may see. */
  L.onHunchSocket = (data, senderId = null) => {
    if (!["hunch", "hunchRemove"].includes(data?.type) || !activeGM() || !L.gmHeard(data, senderId)) return;
    const by = senderId ?? data.by ?? null;
    if (data.type === "hunchRemove") {
      L.serial(async () => { const before = L.getRecord(), next = L.removeHunch(before, data.id, { by }); if (next !== before) await L.saveRecord(next); }).catch((err) => console.warn(`${L.ID} | hunch`, err));
      return;
    }
    const e = L.getRecord().subjects?.[data.key];
    if (!e || !by || !L.mayView(e, by)) return;
    const byName = L.authorName?.(by) || game.users?.get?.(by)?.name || "";
    L.serial(async () => { const before = L.getRecord(), next = L.addHunch(before, { key: data.key, text: String(data.text ?? "").slice(0, 300), by, byName, at: data.at }); if (next !== before) await L.saveRecord(next); })
      .catch((err) => console.warn(`${L.ID} | hunch`, err));
  };
  /**
   * The GM rules a hunch ("true", "false", or null to take the ruling back), saved directly. One proved true is said in chat:
   * to everyone when the whole party knows the face, else to its author and the GMs.
   */
  L.ruleHunchNow = (id, verdict) => L.serial(async () => {
    if (!game.user?.isGM) return false;
    const before = L.getRecord(), next = L.ruleHunch(before, id, verdict, { at: new Date().toISOString() });
    if (next === before) return false;
    await L.saveRecord(next);
    const h = next.hunches.find((x) => x.id === id), e = next.subjects?.[h?.key];
    if (h?.verdict === "true" && e) {
      const gms = (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
      const whisper = L.isPlayerVisible(e) ? [] : [...new Set([h.by, ...gms].filter(Boolean))];
      try { await ChatMessage.create({ content: `<div class="lk-whisper lk-hunch"><p class="lk-opener">${L.escape(L.hunchLine(h, { name: e.name, t }))}</p></div>`, speaker: L.speaker(), whisper, flags: { [L.ID]: { hunch: true, ...L.rehearsalFlag() } } }); } catch (err) { console.warn(`${L.ID} | hunch line`, err); }
    }
    return true;
  });
  /** A face's hunches for this viewer (the dossier's Hunches part). */
  L.hunchesNow = (key) => L.hunchesFor(L.getRecord(), key, { viewerId: game.user?.id ?? null, isGM: !!game.user?.isGM });
  // Heard on every client; only the active GM acts (0.133.0: its own listener, beside the module's one in main.js).
  Hooks.once?.("ready", () => { try { game.socket?.on?.(`module.${L.ID}`, (data, senderId) => L.onHunchSocket(data, senderId)); } catch (err) { console.warn(`${L.ID} | hunch socket`, err); } });

  /** Say it: one of the face's lines to chat, in its voice, under its shown name, from its token when it stands on the scene. */
  /** The lines said tonight, by face (1.20.0): kept in memory for the night, so no line repeats until all have been said. */
  const said = { night: null, by: new Map() };
  L.saidTonight = (key) => {
    const night = L.sessionNumberNow?.() ?? null;
    if (night !== said.night) { said.night = night; said.by = new Map(); }
    if (!said.by.has(key)) said.by.set(key, new Set());
    return said.by.get(key);
  };
  /** The heroes on this scene ({id, name}), else the whole party. */
  L.heroesHere = () => {
    const party = L.partyCharacters?.() ?? [];
    const here = new Set((globalThis.canvas?.scene?.tokens?.contents ?? []).map((d) => d.actorId));
    const on = party.filter((c) => here.has(c.id));
    return (on.length ? on : party).map((c) => ({ id: c.id, name: c.name }));
  };
  /** What a line is for right now, as the table stands (1.20.0): see L.lineMoment. */
  L.lineMomentNow = (key, tokenDoc = null) => {
    const entry = L.getRecord().subjects?.[key] ?? null;
    const combat = game.combat?.started ? game.combat : null;
    const fight = !!combat && !!tokenDoc && (combat.combatants?.contents ?? []).some((c) => c.tokenId === tokenDoc.id);
    const now = Date.now(), social = ["per", "itm", "dec", "ins"];
    // A hero just pressed them: a social roll in the last ninety seconds by a player who has this token targeted.
    const pressed = !!tokenDoc && (game.messages?.contents ?? []).slice(-12).some((m) => {
      const skill = L.dnd5eMessage(m).skill;
      return social.includes(skill) && now - Number(m.timestamp ?? 0) <= 90000 && !m.author?.isGM && m.author?.targets?.some?.((tk) => tk.document?.id === tokenDoc.id);
    });
    const last = Date.parse(entry?.met?.last?.at ?? "");
    const firstTonight = L.saidTonight(key).size === 0 && (!(entry?.met?.count > 0) || !Number.isFinite(last) || now - last > 6 * 3600000);
    return L.lineMoment({ fight, hurt: tokenDoc ? L.woundStage?.(tokenDoc.actor) : null, memory: tokenDoc ? L.memoryNow?.(tokenDoc) : null, feeling: Number(entry?.standing ?? 0) || 0, pressed, firstTonight });
  };
  L.sayQuote = async (key) => {
    const entry = L.getRecord().subjects[key];
    const actorId = key.startsWith("Actor.") ? key.slice(6) : null;
    const tokenDoc = actorId ? (globalThis.canvas?.scene?.tokens?.contents ?? []).find((tk) => tk.actorId === actorId) ?? null : null;
    // 1.20.0: the line this moment wants, never one already said tonight while another is left.
    const tonight = L.saidTonight(key);
    const line = L.sayLine(entry, Math.random, { use: L.lineMomentNow(key, tokenDoc), said: tonight });
    if (!line) return ui.notifications?.info?.(t("LOREKEEPER.Dossier.SaidNothing"));
    tonight.add(line);
    const base = tokenDoc ? ChatMessage.getSpeaker({ token: tokenDoc }) : actorId ? ChatMessage.getSpeaker({ actor: game.actors?.get?.(actorId) }) : {};
    const speaker = { ...base, alias: entry.name };
    return ChatMessage.create({ content: `<p class="lk-say">\u201C${L.escape(line)}\u201D</p>`, speaker });
  };

  /** Say it on an NPC token's HUD, for a face with a line. */
  L.hudSay = (app, html) => {
    const tokenDoc = app?.object?.document ?? app?.document ?? null;
    if (!L.isNpcActor(tokenDoc?.actor)) return;
    const key = L.faceKeyOf(tokenDoc.actor, tokenDoc.actorId ?? tokenDoc.actor?.id);
    if (!L.quotesOf(L.readRecord().subjects[key]).length) return;
    const el = typeof html?.querySelector === "function" ? html : html?.[0];
    const col = el?.querySelector?.(".col.right");
    if (!col || col.querySelector(".lk-hud-say")) return;
    const button = globalThis.document.createElement("button");
    button.type = "button";
    button.className = "control-icon lk-hud-say";
    button.title = t("LOREKEEPER.Dossier.SayHint");
    button.innerHTML = '<i class="fa-solid fa-comment"></i>';
    button.addEventListener("click", (ev) => { ev.preventDefault(); L.sayQuote(key).catch((err) => console.warn(`${L.ID} | say`, err)); });
    col.appendChild(button);
  };

  /** The Dossier button on an NPC token's HUD. */
  L.hudDossier = (app, html) => {
    const tokenDoc = app?.object?.document ?? app?.document ?? null;
    if (!L.isNpcActor(tokenDoc?.actor)) return;
    const el = typeof html?.querySelector === "function" ? html : html?.[0];
    const col = el?.querySelector?.(".col.right");
    if (!col || col.querySelector(".lk-hud-dossier")) return;
    const button = globalThis.document.createElement("button");
    button.type = "button";
    button.className = "control-icon lk-hud-dossier";
    button.title = t("LOREKEEPER.Hud.Dossier");
    button.innerHTML = '<i class="fa-solid fa-id-card"></i>';
    button.addEventListener("click", (ev) => { ev.preventDefault(); const subject = L.subjectFromToken(tokenDoc); if (subject) L.openDossier({ key: subject.key }); });
    col.appendChild(button);
  };
  L.Dossier = LorekeeperDossier;

  /** The face a player's double click on this token opens, or null (0.71.0). */
  L.doubleClickKey = (token) => {
    const doc = token?.document ?? null;
    if (!doc) return null;
    const subject = L.subjectFromToken(doc);
    return L.dossierKeyForDoubleClick({ on: !!L.setting("doubleClickDossier"), isGM: !!game.user?.isGM, isOwner: !!doc.actor?.isOwner, secret: !!doc.isSecret,
      persona: L.personaOf?.(doc) ?? null, key: subject?.key ?? null, record: L.getRecord(), viewerId: game.user?.id ?? null });
  };

  /**
   * A player's double click on a token they do not own opens the face's dossier, not a sheet (0.71.0). Foundry asks Token#_canView
   * first, which lets a player through only with Limited, so both are wrapped; every other double click is Foundry's own.
   */
  L.patchTokenDoubleClick = () => {
    const proto = (foundry.canvas?.placeables?.Token ?? globalThis.Token)?.prototype;
    if (!proto || proto._lkDoubleClick) return;
    const canView = proto._canView, onClickLeft2 = proto._onClickLeft2;
    // Foundry's own reasons to refuse a double click: a drag, another layer, a preview, the ruler.
    const free = (tk, event) => !tk.layer?._draggedToken && !!tk.layer?.active && !tk.isPreview && !canvas.controls?.ruler?.active
      && !(CONFIG.Canvas?.rulerClass?.canMeasure && event?.type === "pointerdown");
    proto._canView = function (user, event) {
      if (free(this, event) && L.doubleClickKey(this)) return true;
      return canView.call(this, user, event);
    };
    proto._onClickLeft2 = function (event) {
      const key = L.doubleClickKey(this);
      if (!key) return onClickLeft2.call(this, event);
      if (!this._propagateLeftClick?.(event)) event?.stopPropagation?.();
      L.openDossier({ key });
    };
    proto._lkDoubleClick = true;
  };

  /**
   * The page Bestiary keeps for this face's creature (1.22.0): its own actor, or the token a persona was read from.
   * Asks Bestiary's api.pageFor (Bestiary 0.45.0); null without it or with no page. Returns { key, name }.
   */
  L.bestiaryPageFor = (key, token = null) => {
    const mod = game.modules?.get?.("the-bestiary");
    if (!mod?.active || typeof mod.api?.pageFor !== "function") return null;
    let doc = token;
    if (!doc) { const uuid = L.getRecord().subjects?.[key]?.uuid; if (uuid) { try { doc = fromUuidSync(uuid); } catch { doc = null; } } }
    // Most faces keep no uuid (found live, 1.22.1): the key names the actor, or an actor names the face it plays.
    if (!doc && String(key).startsWith("Actor.")) doc = game.actors?.get?.(String(key).slice(6)) ?? null;
    if (!doc) doc = game.actors?.find?.((a) => a?.flags?.[L.ID]?.faceOf === key) ?? null;
    if (!doc && String(key).startsWith("Persona.")) { const id = String(key).slice(8); for (const sc of game.scenes ?? []) { const tk = sc.tokens?.get?.(id); if (tk) { doc = tk; break; } } }
    if (!["Token", "Actor"].includes(doc?.documentName)) return null;
    try { return mod.api.pageFor(doc) ?? null; } catch { return null; }
  };

  /** Open the dossier of one face; a player with nothing earned is told so. */
  L.openDossier = ({ key, sheet = null, persona = null, token = null } = {}) => {
    if (key && globalThis.game?.user?.isGM) L.lastFaceKey = key;
    if (!key) return null;
    const isGM = !!game.user?.isGM;
    if (!persona && !L.dossierModel(L.getRecord(), key, { isGM, t, viewerId: game.user?.id ?? null })) { ui.notifications?.info?.(t("LOREKEEPER.Dossier.Nothing")); return null; }
    // The face looked at last is the one a player's Web opens on (0.93.0, look B).
    if (!persona && !isGM) L.rememberWebFace?.(key);
    let app = instances.get(key);
    if (!app) { app = new LorekeeperDossier(key, persona ? { persona, token } : {}); instances.set(key, app); }
    const rendering = app.render({ force: true });
    if (sheet) { app.dockTo(sheet); Promise.resolve(rendering).then(() => app.follow?.()).catch(() => {}); }
    return app;
  };

  /** An NPC sheet opened: its dossier docks beside it when this client wants that. */
  L.dossierForSheet = (app) => {
    // A token that became someone (0.44.0) shows its persona, before any face its statblock has.
    if (L.setting("dossierWithSheet")) {
      const p = L.personaDossierFor?.(app);
      if (p) return p.face ? L.openDossier({ key: p.key, sheet: app }) : L.openDossier({ key: p.key, sheet: app, persona: p.persona, token: p.token });
    }
    const on = !!L.setting("dossierWithSheet");
    const key = L.dossierKeyForSheet(app, { isGM: !!game.user?.isGM, record: L.getRecord(), on });
    if (key) return L.openDossier({ key, sheet: app });
    // 1.14.0: a person the book writes (or one prepared under a name) gets their entry on the GM's first look, then the dossier.
    const actor = app?.document ?? app?.actor ?? null;
    if (on && game.user?.isGM && actor?.id && L.isNpcActor(actor) && !L.getRecord().subjects?.[L.faceKeyOf(actor)] && L.castForSheetNow) {
      L.castForSheetNow(actor).then((k) => { if (k && app.rendered !== false) L.openDossier({ key: k, sheet: app }); }).catch((err) => console.warn(`${L.ID} | sheet cast`, err));
    }
    return null;
  };

  /** The sheet closed: the dossier docked to it goes too. */
  L.closeDossierFor = (app) => {
    for (const d of instances.values()) if (d.sheet === app) d.close();
  };

  /** The GM's dossier in front of the others, or null with none open. */
  L.frontDossier = () => [...instances.values()].filter((d) => d.rendered && d.four).sort((a, b) => (Number(b.position?.zIndex) || 0) - (Number(a.position?.zIndex) || 0))[0] ?? null;
  /** The record changed: every open dossier follows it. */
  L.refreshDossiers = () => { for (const d of instances.values()) if (d.rendered) d.refresh(); };

  /**
   * The face under the pointer or targeted, for the dossier key: an NPC not your own, never the token you
   * have selected, which the key would be moving (0.48.0). /dossier, typed with nothing moving, also takes a selected one.
   */
  L.dossierTarget = ({ selected = false } = {}) => {
    const actorOf = (tk) => tk?.actor ?? tk?.document?.actor ?? null;
    const token = L.pickDossierToken({ hover: canvas?.tokens?.hover ?? null, targets: [...(game.user?.targets ?? [])], selected: selected ? [...(canvas?.tokens?.controlled ?? [])] : [],
      isNpc: (tk) => !!L.isNpcActor?.(actorOf(tk)), ownedByMe: (tk) => !game.user?.isGM && !!actorOf(tk)?.isOwner });
    const subject = token ? L.subjectFromToken(token.document ?? token) : null;
    return subject?.key ?? null;
  };
})();

// ---- The four parts (kept in this file, so an update needs no world restart) ----
// 1.85.0, the owner's look A: the GM's dossier in four parts (Tells, Play, Known, Profile), opening on what a read of this
// person finds. The first half is pure; the second tells the table. A tell never says whether anyone lies.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const warn = (what, err) => console.warn(`${L.ID} | ${what}`, err);

  L.DOSSIER_PANES = Object.freeze(["tells", "play", "known", "profile"]);
  /** Which part a tab id belongs to: its own, the one its old tab moved into, else the first there is. Pure. */
  const MOVED = { "lk-notes": "known", "lk-theories": "known", "lk-guesses": "known", seen: "known", "lk-feelings": "play", "lk-mine": "profile" };
  L.paneOf = (tab, panes = L.DOSSIER_PANES) => [tab, MOVED[tab]].find((x) => panes.includes(x)) ?? panes[0];

  const STEP_NAMES = { common: "LOREKEEPER.Four.Step.common", learned: "LOREKEEPER.Four.Step.learned", secret: "LOREKEEPER.Four.Step.secret" };
  L.stepName = (band, tr = t) => tr(STEP_NAMES[band] ?? STEP_NAMES.common);

  /** Who has read this deep: { open } when it is the whole party's, else the players' ids. A deeper read holds the ones above it. Pure. */
  L.noticedBy = (entry, band) => {
    const held = L.BANDS.slice(Math.max(0, L.BANDS.indexOf(band))).map((b) => entry?.reads?.[b]).filter((x) => x?.text?.length);
    const priv = (x) => (x.privateTo ? L.privateIds(x.privateTo, x.by) ?? [] : null);
    if (held.some((x) => priv(x) === null)) return { open: true, ids: [] };
    return { open: false, ids: [...new Set(held.flatMap(priv))] };
  };
  /** The three steps of a read, first to deepest: its DC, its words, who has it and what the button does. Pure. */
  L.tellSteps = ({ entry, read = null, dcs = {}, userName = (id) => id, t: tr = (k) => k } = {}) => L.BANDS.map((band) => {
    const own = entry?.reads?.[band], who = L.noticedBy(entry, band), mine = !!own?.text?.length && !own.privateTo;
    // Open only because a deeper step is: that step's Take back is the one to press, so this one has no button.
    return { band, name: tr(STEP_NAMES[band]), dc: dcs?.[band] ?? "", lines: read?.[band] ?? [], known: who.open,
      who: who.open ? tr("LOREKEEPER.Four.Everyone") : who.ids.map(userName).filter(Boolean).join(", ") || tr("LOREKEEPER.Four.NoOne"),
      label: who.open ? (mine ? tr("LOREKEEPER.Told.TakeBack") : "") : tr(who.ids.length ? "LOREKEEPER.Four.TellRest" : "LOREKEEPER.Four.TellParty") };
  }).filter((x) => x.lines.length);

  /** One step told to the whole party: kept as a read in the open, remembering who had it before. Pure. */
  L.openRead = (record, key, band, { lines = [], by = null, at = null, gameDate = null } = {}) => {
    const e = record?.subjects?.[key], was = e?.reads?.[band];
    if (!e || !L.BANDS.includes(band) || !lines.length || (was?.text?.length && !was.privateTo)) return record;
    const before = was?.text?.length ? { ...was } : null, last = e.reads?.last;
    const next = L.keepRead(record, key, { lines: { [band]: lines }, band, by, byName: before?.byName ?? "", at, gameDate });
    const reads = next.subjects[key].reads;
    // The mood last read in them is a reader's, not this telling's.
    if (last) reads.last = structuredClone(last); else delete reads.last;
    reads[band] = { ...reads[band], toldFrom: before ?? "none" };
    return next;
  };
  /** A step told by hand, taken back to who had it before; a read the party made itself is not this one's to take. Pure. */
  L.shutRead = (record, key, band) => {
    const was = record?.subjects?.[key]?.reads?.[band]?.toldFrom;
    if (!was) return record;
    if (was === "none") return L.takeBackRead(record, key, band);
    const next = structuredClone(record);
    next.subjects[key].reads[band] = structuredClone(was);
    return next;
  };

  /** What they give away when a subject comes up: the GM's own list, else the book's. Pure. */
  L.subjectTellsOf = (entry, profile = null) => {
    const list = Array.isArray(entry?.subjectTells) ? entry.subjectTells : Array.isArray(profile?.subjects) ? profile.subjects : [];
    return list.map((x, i) => ({ id: String(x?.id ?? `s${i}`), about: String(x?.about ?? "").trim(), show: String(x?.show ?? "").trim(), band: L.BANDS.includes(x?.band) ? x.band : "learned" })).filter((x) => x.about && x.show);
  };
  /** The list with one subject written, changed (same id) or, with null words, taken out. Pure. */
  L.subjectTellsWith = (list, id, words) => {
    const rest = list.map((x) => (x.id === id && words ? { ...x, ...words } : x)).filter((x) => words || x.id !== id);
    return words && !list.some((x) => x.id === id) ? [...rest, { id, ...words }] : rest;
  };
  L.setSubjectTells = (record, key, list) => {
    if (!record?.subjects?.[key]) return record;
    const next = structuredClone(record);
    next.subjects[key].subjectTells = list;
    return next;
  };

  const ONLY = (s) => /^only\b/i.test(s);
  /** The profile as rows to read, in the GM's plain words: [label key, text], blanks left out. Pure. */
  L.profileRows = (sections = {}) => {
    const of = (k) => { const x = String(sections?.[k] ?? "").trim(); return x && !L.isCreditLine?.(x) ? x : ""; };
    const persona = L.clueSentences(of("Persona")).map((s) => String(s).trim()).filter(Boolean);
    return [["LOREKEEPER.Four.Row.Wants", of("Motivations")], ["LOREKEEPER.Four.Row.Feels", of("Emotions")], ["LOREKEEPER.Four.Row.Who", persona.filter((s) => !ONLY(s)).join(" ")],
      ["LOREKEEPER.Four.Row.Like", of("Inspirations")], ["LOREKEEPER.Four.Row.Fight", of("Morale")], ["LOREKEEPER.Four.Row.Treat", of("Treatment")], ["LOREKEEPER.Four.Row.Win", of("Win")], ["LOREKEEPER.Four.Row.Loss", of("Loss")],
      ["LOREKEEPER.Four.Row.Only", persona.filter(ONLY).join(" ")], ["LOREKEEPER.Four.Row.Table", of("Resonance")], ["LOREKEEPER.Four.Row.Ties", of("Relationships")]].filter(([, x]) => x);
  };

  // ---- the table ----
  const players = () => (game.users?.contents ?? []).filter((u) => !u.isGM).map((u) => u.id);
  const nameOf = (id) => L.authorName?.(id) || game.users?.get?.(id)?.name || "";
  /** This person's own words for a read, with the book's laid on, and the book's profile. */
  L.tellSourceNow = async (key, sections = L.pageSections?.(key) ?? {}) => {
    const entry = L.getRecord().subjects?.[key], subject = L.recordSubject?.(key);
    const profile = L.profileFor?.(await L.readyProfileBook?.(), [...(subject?.names ?? []), entry?.mask?.realName, entry?.name].filter(Boolean))?.profile ?? null;
    const laid = L.withGlance(sections, profile);
    const read = L.socialRead(laid, { t }) ?? (L.setting("aspectsOn") !== false && !L.plainFace?.(L.getRecord(), key) ? L.aspectsFor?.({ key })?.read : null) ?? null;
    return { profile, sections: laid, read };
  };
  /** Everything the four parts show beyond what the dossier always had. */
  L.fourNow = async (app, model) => {
    const key = app.key, record = L.getRecord(), entry = record.subjects?.[key];
    const { profile, sections, read } = await L.tellSourceNow(key);
    const readable = (entry.kind ?? "People") === "People";
    const panes = L.DOSSIER_PANES.filter((p) => p !== "tells" || readable), now = L.paneOf(app.tab, panes);
    const steps = readable ? L.tellSteps({ entry, read, dcs: L.faceDcs(record, key, L.dcsSetting()), userName: nameOf, t }) : [];
    const list = readable ? L.subjectTellsOf(entry, profile) : [];
    const pick = list.find((x) => x.id === app.subject) ?? list[0] ?? null;
    const who = pick ? L.noticedBy(entry, pick.band) : null;
    const roll = app.insight;
    return { now, panes: panes.map((id) => ({ id, label: t(`LOREKEEPER.Four.Pane.${id}`), active: id === now })), readable, steps,
      sub: [model.factions?.[0]?.name, entry.place].filter(Boolean).join(", "), standing: t("LOREKEEPER.Four.Toward", { word: model.standing?.label ?? "" }),
      subjects: list.map((x) => ({ ...x, on: x.id === pick?.id })),
      pick: pick ? { ...pick, who: who.open ? t("LOREKEEPER.Four.NoticedAll") : who.ids.length ? t("LOREKEEPER.Four.NoticedBy", { names: who.ids.map(nameOf).join(", ") }) : t("LOREKEEPER.Four.NoticedNone", { step: L.stepName(pick.band) }),
        can: who.open || who.ids.length > 0, label: t(app.whispered?.has(pick.id) ? "LOREKEEPER.Four.Whispered" : "LOREKEEPER.Four.Whisper") } : null,
      roll: roll ? { ...roll, says: roll.band ? t("LOREKEEPER.Four.RollReaches", { name: roll.name, total: roll.total, step: L.stepName(roll.band) }) : t("LOREKEEPER.Four.RollMisses", { name: roll.name, total: roll.total }), tell: t("LOREKEEPER.Four.TellOne", { name: roll.name }) } : null,
      // Their own words head the Play part, so the list below does not say them again.
      lines: L.linesByUse(entry, { t }).map((g) => ({ ...g, lines: g.lines.filter((x) => x.text !== model.quote) })).filter((g) => g.lines.length), treat: String(sections.Treatment ?? "").trim(), rows: L.profileRows(sections).map(([k, text]) => ({ label: t(k), text })), editing: !!app.profileEdit,
      side: [...model.tabs, ...(model.sideTabs ?? [])].filter((x) => MOVED[x.id] && (x.id !== "lk-feelings" || x.html.includes("lk-flog-line"))).map((x) => ({ id: x.id, label: x.label, html: x.html, pane: MOVED[x.id] })) };
  };

  /** Words sent to these players as a read of this face; the GMs see them too. */
  const send = async (key, userIds, intro, lines) => {
    const record = L.getRecord(), subject = L.recordSubject(key);
    if (!subject || !userIds.length) return false;
    await L.sendLook({ subject, intro, skill: "ins", userIds, extra: lines.map((x) => L.maskLabel(record, x)), bare: true, withHeld: false });
    return true;
  };
  const shownName = (key) => L.cardName(L.recordSubject(key), L.getRecord().subjects?.[key]);
  const keep = async (key, change) => {
    const changed = await L.serial(async () => { const b = L.getRecord(), n = change(b); if (n === b) return false; await L.saveRecord(n); return true; });
    if (changed) try { await L.syncSubject?.(L.getRecord(), key); } catch (err) { warn("The Lore", err); }
    return changed;
  };
  /** Tell the rest: one step to every player who lacks it. */
  L.tellStepNow = async (key, band) => {
    if (!game.user?.isGM) return false;
    const { read } = await L.tellSourceNow(key), lines = read?.[band] ?? [];
    const had = L.noticedBy(L.getRecord().subjects?.[key], band);
    const stamp = L.stampDate();
    if (!(await keep(key, (r) => L.openRead(r, key, band, { lines, by: game.user.id, at: stamp.at, gameDate: stamp.gameDate })))) return false;
    await send(key, had.open ? [] : players().filter((id) => !had.ids.includes(id)), t("LOREKEEPER.Social.Lead", { name: shownName(key) }), lines);
    return true;
  };
  L.untellStepNow = async (key, band) => {
    if (!game.user?.isGM) return false;
    return (await keep(key, (r) => L.shutRead(r, key, band))) || L.takeBackReadNow(key, band);
  };
  /** What they give away on a subject, whispered to everyone who has read them deep enough. */
  L.whisperSubjectNow = async (key, id) => {
    const entry = L.getRecord().subjects?.[key];
    if (!game.user?.isGM || !entry) return false;
    const x = L.subjectTellsOf(entry, (await L.tellSourceNow(key)).profile).find((s) => s.id === id);
    if (!x) return false;
    const who = L.noticedBy(entry, x.band);
    return send(key, who.open ? players() : who.ids, t("LOREKEEPER.Four.WhisperLead", { name: shownName(key), about: x.about }), [x.show]);
  };
  /** An Insight check on no one, with a person's dossier open on the GM's screen: the front one shows what it reaches. True when one did. */
  L.dossierInsight = (row) => {
    const app = L.frontDossier?.();
    if (!app || !row || L.setting("insightReads") === false) return false;
    const entry = L.getRecord().subjects?.[app.key];
    if (!entry || (entry.kind ?? "People") !== "People") return false;
    const band = L.earnedBand({ total: row.total, skill: "ins", natural: "ins", dcs: L.faceDcs(L.getRecord(), app.key, L.dcsSetting()) }).band;
    app.insight = { userId: row.userId, name: row.actorName, total: row.total, band };
    app.tab = "tells";
    app.refresh();
    return true;
  };
  /** That roll told: each step up to the one it reached, to the one who rolled. */
  L.tellInsightNow = async (key, roll) => {
    if (!game.user?.isGM || !roll?.band) return false;
    const { read } = await L.tellSourceNow(key), upto = L.BANDS.slice(0, L.BANDS.indexOf(roll.band) + 1);
    const lines = Object.fromEntries(upto.map((b) => [b, read?.[b] ?? []])), stamp = L.stampDate();
    const gmIds = (game.users?.contents ?? []).filter((u) => u.isGM).map((u) => u.id);
    const privateTo = L.privateRecipient({ mode: "roller", on: !!L.setting("privateKnowledge"), userIds: [roll.userId], gmIds });
    await keep(key, (r) => L.keepRead(r, key, { lines, band: roll.band, by: roll.userId, byName: roll.name, at: stamp.at, gameDate: stamp.gameDate, privateTo, available: L.BANDS.filter((b) => read?.[b]?.length) }));
    return send(key, [roll.userId], t("LOREKEEPER.Social.Lead", { name: shownName(key) }), Object.values(lines).flat());
  };
  /** Write or change one subject. */
  L.editSubjectTell = async (key, id = null) => {
    if (!game.user?.isGM || !L.getRecord().subjects?.[key]) return null;
    const list = L.subjectTellsOf(L.getRecord().subjects[key], (await L.tellSourceNow(key)).profile), was = list.find((x) => x.id === id) ?? null;
    const steps = L.BANDS.map((b) => `<option value="${b}"${b === (was?.band ?? "learned") ? " selected" : ""}>${L.escape(L.stepName(b))}</option>`).join("");
    const content = `<p><label>${L.escape(t("LOREKEEPER.Four.Edit.About"))} <input type="text" name="about" maxlength="60" value="${L.escape(was?.about ?? "")}" autofocus /></label></p>`
      + `<p><label>${L.escape(t("LOREKEEPER.Four.Edit.Show"))} <textarea name="show" rows="3" maxlength="400">${L.escape(was?.show ?? "")}</textarea></label></p>`
      + `<p><label>${L.escape(t("LOREKEEPER.Four.Edit.Needs"))} <select name="band">${steps}</select></label></p>`;
    const read = (ev, b) => ({ about: b.form.elements.about.value.trim(), show: b.form.elements.show.value.trim(), band: b.form.elements.band.value });
    const got = await foundry.applications.api.DialogV2.wait({ window: { title: t(was ? "LOREKEEPER.Four.Edit.Title" : "LOREKEEPER.Four.AddSubject") }, position: { width: 420 }, content, rejectClose: false,
      buttons: [{ action: "save", label: t("LOREKEEPER.Told.Save"), default: true, callback: read }, ...(was ? [{ action: "remove", label: t("LOREKEEPER.Told.Remove"), callback: () => "remove" }] : []), { action: "cancel", label: t("LOREKEEPER.Preview.Cancel"), callback: () => null }] });
    if (!got || (got !== "remove" && (!got.about || !got.show))) return null;
    const use = was?.id ?? foundry.utils.randomID();
    await keep(key, (r) => L.setSubjectTells(r, key, L.subjectTellsWith(list, use, got === "remove" ? null : got)));
    return got === "remove" ? null : use;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/dossier.js");
