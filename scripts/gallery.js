globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The Faces gallery: every face the viewer may see, each opening its dossier.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
  let instance = null;

  class LorekeeperGallery extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-lorekeeper-gallery", tag: "div", classes: ["lorekeeper", "lorekeeper-gallery"],
      window: { title: "LOREKEEPER.Gallery.Title", icon: "fa-solid fa-people-group", resizable: true },
      position: { width: 620, height: 520 },
      actions: { open: LorekeeperGallery.#onOpen }
    };
    static PARTS = { body: { template: "modules/the-lorekeeper/templates/gallery.hbs" } };

    query = "";
    filter = "all";
    since = 0;

    async _prepareContext() {
      const isGM = !!game.user?.isGM, viewerId = game.user?.id ?? null, record = L.getRecord();
      const model = L.galleryModel(record, { isGM, t, viewerId });
      const since = L.lastSessionSince?.() ?? null;
      const groups = L.galleryGroups(model.faces, L.webPeople(L.webModel(record, { isGM, viewerId }), t), { since, t })
        .map((g) => ({ ...g, faces: g.faces.map((f) => ({ ...f, hasArt: [f.img, L.faceArt?.(f.key, { isGM })].some((src) => !!src && src !== L.SILHOUETTE && !L.isDefaultArt?.(src)), nameKey: L.normName(f.name), unfog: L.storyIsNew(f.firstAt, this.since) })) }));
      return { ...model, groups, hasFaces: model.faces.length > 0, hasNew: groups.some((g) => g.isNew) };
    }

    /** The search box and the filters narrow what is on the page, so the box keeps the keyboard while typing. */
    #narrow() {
      const root = this.element, q = L.normName(this.query ?? "");
      for (const li of root?.querySelectorAll?.(".lk-gallery-face") ?? []) {
        li.hidden = !(!q || li.dataset.name.includes(q)) || (this.filter === "new" && li.dataset.new !== "1") || (this.filter === "art" && li.dataset.art !== "1");
      }
      let shown = 0;
      for (const g of root?.querySelectorAll?.(".lk-gallery-group") ?? []) { const n = g.querySelectorAll(".lk-gallery-face:not([hidden])").length; g.hidden = !n; shown += n; }
      const none = root?.querySelector?.(".lk-gallery-none");
      if (none) none.hidden = shown > 0;
      for (const b of root?.querySelectorAll?.("[data-lk-gallery-filter]") ?? []) { const on = b.dataset.lkGalleryFilter === this.filter; b.classList.toggle("active", on); b.setAttribute("aria-pressed", String(on)); }
    }

    _onRender(context, options) {
      const root = this.element;
      const find = root?.querySelector?.(".lk-gallery-find");
      if (find) { find.value = this.query ?? ""; find.addEventListener("input", (ev) => { this.query = ev.target.value; this.#narrow(); }); }
      for (const b of root?.querySelectorAll?.("[data-lk-gallery-filter]") ?? []) b.addEventListener("click", () => { this.filter = b.dataset.lkGalleryFilter; this.#narrow(); });
      if (this.filter === "new" && !context?.hasNew) this.filter = "all";
      this.#narrow();
      if (!options?.isFirstRender) return;
      // The first faces settle in, and someone met since this person last looked comes out of the fog, once (0.155.0).
      L.settleRows(root, ".lk-gallery-face:not([hidden])");
      if (!L.motionCalm()) [...(root?.querySelectorAll?.(".lk-gallery-face[data-unfog='1']") ?? [])].slice(0, 6).forEach((li) => li.classList.add("lk-unfog"));
    }

    static #onOpen(event, target) {
      const key = target?.dataset?.key;
      if (key) L.openDossier?.({ key });
    }
  }
  L.Gallery = LorekeeperGallery;
  L.openGallery = () => { instance ??= new LorekeeperGallery(); if (!instance.rendered) instance.since = L.storySeenTake("gallery"); instance.render({ force: true }); return instance; };
  L.refreshGallery = () => { if (instance?.rendered) instance.render(); };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/gallery.js");
