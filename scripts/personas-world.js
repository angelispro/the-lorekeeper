globalThis.Lorekeeper ??= {};

// Personas in the world (0.44.0): a token of a generic statblock that can talk or reason, placed on a
// scene by the GM, is renamed to the person it becomes and carries that person's profile on the token
// (flags.the-lorekeeper.persona). The dossier beside its sheet shows it. personas.js rolls them.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));

  let tables = null;
  /** The persona tables, read once a session. */
  L.loadPersonaTables = () => {
    tables ??= globalThis.fetch(`modules/${L.ID}/data/personas.json`, { cache: "no-store" })
      .then((r) => { if (!r?.ok) throw new Error("no persona tables"); return r.json(); })
      .then((x) => { L.notePronouns?.(x); return x; })
      .catch((err) => { tables = null; throw err; });
    return tables;
  };

  /** The persona tables with this world's own names in them (0.60.0). */
  // A pack installed from a file brings names of its own (0.60.0), added before this world's.
  // Merged once for each list of names, not on every roll (runtime audit: two copies of a 280 KB table a token).
  const memo = new Map();
  L.personaTablesNow = async () => {
    const base = await L.loadPersonaTables(), campaign = L.personaCampaign(), packNames = L.packById(L.campaignNow?.())?.names ?? null, own = L.setting("personaNames");
    const key = JSON.stringify([campaign, packNames, own]);
    if (memo.base !== base) { memo.clear(); memo.base = base; }
    if (!memo.has(key)) memo.set(key, L.withOwnNames(L.withOwnNames(base, campaign, packNames), campaign, own));
    return memo.get(key);
  };
  /** This world's own names changed in one save. */
  L.saveOwnNamesNow = async (change) => {
    if (!game.user?.isGM) return null;
    const now = structuredClone(L.setting("personaNames") ?? { mode: "add", kinds: {} });
    now.kinds ??= {};
    change(now);
    await game.settings.set(L.ID, "personaNames", now);
    return now;
  };
  /** Five names as a persona of this kind would roll them, for the GM to see what they will get. */
  L.rollFiveNames = async (kind = "humanoid") => {
    const tables = await L.personaTablesNow();
    return Array.from({ length: 5 }, (_, i) => L.rollPersonaName({ tables, campaign: L.personaCampaign(), category: kind, seed: `five#${Date.now()}#${i}` }).name);
  };
  /** This world's campaign pack: the profile book it reads, else the generic one. */
  L.personaCampaign = () => L.packById(L.campaignNow?.())?.personas ?? "default";

  const GENERIC_FOLDER = /allies\s*(&|and)\s*antagonists/i;

  /** A unique character never becomes a stranger: one the book of profiles writes, or a named NPC (not a Babau or a Bard). */
  L.isUniqueStatblock = (actor) => {
    const book = L.currentProfileBook?.() ?? {};
    if (L.profileFor?.(book, [actor?.name, actor?.prototypeToken?.name])) return true;
    // A folder of ready-made generic NPCs (Allies & Antagonists names them in Latin) holds nobody unique (0.45.0).
    if (GENERIC_FOLDER.test(String(actor?.folder?.name ?? ""))) return false;
    // The named-actor rule calls any one-word fiend or humanoid a person; a kind of creature or a job is not one.
    return (!!L.isNamedActor?.(actor) || L.isTitledName(actor?.name)) && !L.isSpeciesName(actor?.name);
  };

  /** The first names the scene's personas already wear, but for one token (the one being rolled). */
  L.sceneFirstNames = (scene, exceptId = null) => (scene?.tokens?.contents ?? [])
    .filter((t) => t.id !== exceptId)
    .map((t) => t.flags?.[L.ID]?.persona?.first)
    .filter(Boolean);

  /** The token's persona, or null. */
  L.personaOf = (tokenDoc) => tokenDoc?.flags?.[L.ID]?.persona ?? null;

  /**
   * Give one token its persona, if it should have one: roll, rename the token, keep the profile on it.
   * `reroll` replaces a persona already given (the GM's Reroll), with a new seed.
   * @returns {Promise<boolean>} whether the token became someone
   */
  L.givePersona = async (tokenDoc, { reroll = false, auto = false } = {}) => {
    if (!game.user?.isGM || !tokenDoc) return false;
    const actor = tokenDoc.actor;
    // 1.46.0: never a player's token, even one that wore a persona before a player owned it.
    if (L.ownedByPlayer(actor)) return false;
    // Placed, not asked for (1.1.0): a creature the monster book tells of keeps its own name.
    if (auto && !reroll && await L.bookKeepsCreatureNow(actor)) return false;
    await L.readyProfileBook?.();
    const had = L.personaOf(tokenDoc);
    // Never a persona made a character (review): the token is their face now.
    if (reroll && had?.face) return false;
    // A reroll judges the token as it was placed: its statblock's name, and no persona yet.
    // (A plain object: a Foundry document's fields live on its prototype, so a spread would lose them.)
    const asPlaced = reroll && had ? { name: actor?.name, actorLink: tokenDoc.actorLink, flags: {} } : tokenDoc;
    if (reroll && !had) return false;
    if (!L.personaEligible({ actor, token: asPlaced, unique: L.isUniqueStatblock(actor) })) return false;
    const seed = `${tokenDoc.uuid ?? tokenDoc.id}${reroll ? `#${Date.now()}` : ""}`;
    // 1.71.0: she or he, half and half, and a picture from the role's folder on that side when the GM keeps one.
    let art = null;
    try { art = await L.personaArtFor(actor); } catch (err) { console.warn(`${L.ID} | persona art`, err); }
    const side = L.pickPersonaSide(L.seededRandom(`${seed}|side`), { she: art?.she?.length ?? 0, he: art?.he?.length ?? 0 });
    const p = L.rollPersona({ tables: await L.personaTablesNow(), campaign: L.personaCampaign(), category: L.personaCategoryOf(actor), role: actor.name, seed, kinds: L.personaKinds(actor), avoid: L.sceneFirstNames(tokenDoc.parent, tokenDoc.id), side });
    const was = had?.was ?? tokenDoc.texture?.src ?? null;
    const img = L.pickPersonaArt(L.seededRandom(`${seed}|art`), art?.[side] ?? [], L.sceneArtWorn(tokenDoc.parent, tokenDoc.id));
    if (img) claimArt(tokenDoc.parent, img);
    const look = img ? L.artUpdate(tokenDoc, img) : had?.art && was ? L.artUpdate(tokenDoc, was) : {};
    await tokenDoc.update({ name: p.name, ...look, [`flags.${L.ID}.persona`]: { ...p, side, ...(img ? { art: img, was } : {}), role: L.personaRole(actor.name), at: new Date().toISOString(), tokenId: tokenDoc.id } });
    return true;
  };

  // ---- 1.71.0: token art from the GM's folder ----
  const FP = () => foundry.applications.apps.FilePicker.implementation;
  /** The art folder the GM picked, or null. */
  L.personaArtRoot = () => {
    const a = L.setting("personaArt") ?? {};
    const path = String(a.path ?? "").trim().replace(/\/+$/, "");
    return path ? { source: a.source || "data", path } : null;
  };
  // A folder read once a half minute: a crowd placed at once reads it once, and pictures the GM just uploaded show soon.
  const listed = new Map();
  const LIST_MS = 30000;
  L.forgetArtFolders = () => listed.clear();
  const browse = async (source, path) => {
    const key = `${source}|${path}`, now = Date.now(), hit = listed.get(key);
    if (hit && now - hit.at < LIST_MS) return hit.got;
    const got = await FP().browse(source, path).then((r) => ({ dirs: r?.dirs ?? [], files: r?.files ?? [] })).catch(() => ({ dirs: [], files: [], missing: true }));
    listed.set(key, { at: now, got });
    return got;
  };
  /** The pictures for this statblock's role, by side: { she: [...], he: [...] }, or null with no folder for it. */
  L.personaArtFor = async (actor) => {
    const root = L.personaArtRoot();
    if (!root || !actor) return null;
    const top = await browse(root.source, root.path);
    const dir = L.matchRoleFolder(top.dirs, actor.name);
    if (!dir) return null;
    const inRole = await browse(root.source, dir);
    const out = { she: [], he: [], dir };
    for (const d of inRole.dirs) {
      const side = L.artSideOf(L.folderName(d));
      if (side) out[side].push(...(await browse(root.source, d)).files.filter((f) => L.ART_FILE.test(f)));
    }
    return out;
  };
  // A crowd placed at once rolls before any of it is saved: each picture picked is held a few seconds for the scene.
  const claimed = new Map();
  const CLAIM_MS = 15000;
  const claimArt = (scene, src) => { const key = scene?.id ?? ""; const list = (claimed.get(key) ?? []).filter((c) => Date.now() - c.at < CLAIM_MS); list.push({ src, at: Date.now() }); claimed.set(key, list); };
  /** The pictures the scene's other tokens wear, and those just picked for it, so a crowd is not all one face. */
  L.sceneArtWorn = (scene, exceptId = null) => [
    ...(scene?.tokens?.contents ?? []).filter((t) => t.id !== exceptId).map((t) => t.texture?.src),
    ...(claimed.get(scene?.id ?? "") ?? []).filter((c) => Date.now() - c.at < CLAIM_MS).map((c) => c.src)
  ].filter(Boolean);
  /** The token's picture changed: its texture, and a dynamic ring's subject when it has one. */
  L.artUpdate = (tokenDoc, src) => ({ "texture.src": src, ...(tokenDoc.ring?.enabled && tokenDoc.ring?.subject?.texture ? { "ring.subject.texture": src } : {}) });

  /** Pick the art folder with Foundry's own browser. */
  L.pickArtFolderNow = () => new Promise((resolve) => {
    if (!game.user?.isGM) return resolve(false);
    const root = L.personaArtRoot();
    let done = false;
    const fp = new (FP())({ type: "folder", current: root?.path ?? "", activeSource: root?.source ?? "data", callback: async (path, picker) => {
      done = true;
      await game.settings.set(L.ID, "personaArt", { source: picker?.activeSource || "data", path: String(path ?? "").replace(/\/+$/, "") });
      L.forgetArtFolders();
      resolve(true);
    } });
    const close = fp.close.bind(fp);
    fp.close = async (...a) => { const r = await close(...a); setTimeout(() => { if (!done) resolve(false); }, 0); return r; };
    fp.render(true);
  });
  /** The folder typed by hand. */
  L.setArtFolderNow = async (path) => {
    if (!game.user?.isGM) return false;
    const now = L.setting("personaArt") ?? {};
    await game.settings.set(L.ID, "personaArt", { source: now.source || "data", path: String(path ?? "").trim().replace(/\/+$/, "") });
    L.forgetArtFolders();
    return true;
  };

  /** Whether this statblock is a stock one that becomes someone when placed: the roles a folder can be made for. */
  const stockRole = (actor) => {
    if (!actor || actor.type !== "npc" || L.ownedByPlayer(actor)) return false;
    if (actor.prototypeToken?.actorLink || L.isUniqueStatblock(actor)) return false;
    if (/^CPR\b/i.test(String(actor.name ?? "")) || /summon/i.test(String(actor.folder?.name ?? ""))) return false;
    return L.isThinker(actor) && L.personaCategoryOf(actor) === "humanoid";
  };
  /**
   * The roles a GM may want a folder for: every stock humanoid statblock in the world, by its title, A to Z; `onScene` for
   * the ones standing on a scene now (a world with a monster library has hundreds, so those come first and ticked).
   */
  L.personaRolesInWorld = () => {
    const roles = new Map();
    for (const actor of game.actors?.contents ?? []) {
      if (!stockRole(actor)) continue;
      const title = L.roleFolderTitle(actor.name), key = L.roleFolderKey(title);
      if (title && key && !roles.has(key)) roles.set(key, { title, onScene: false });
    }
    for (const scene of game.scenes?.contents ?? []) for (const tk of scene.tokens?.contents ?? []) {
      if (tk.actorLink) continue;
      const actor = game.actors?.get(tk.actorId);
      const role = roles.get(L.roleFolderKey(actor?.name));
      if (role && stockRole(actor)) role.onScene = true;
    }
    return [...roles.values()].sort((a, b) => (b.onScene - a.onScene) || a.title.localeCompare(b.title));
  };

  // 1.72.0 (the owner: "have it done for all SRD actors and COS/Rotss actors as well"): the compendiums' statblocks too.
  const PACK_FIELDS = ["type", "folder", "system.details.type", "system.abilities.int.value", "system.traits.languages", "prototypeToken.actorLink", "prototypeToken.name"];
  /** A compendium entry as much of an actor as the stock rules read. */
  L.indexAsActor = (entry, folders = null) => ({ name: entry?.name, type: entry?.type, system: entry?.system ?? {}, prototypeToken: entry?.prototypeToken ?? {},
    folder: entry?.folder ? { name: folders?.get?.(entry.folder)?.name ?? "" } : null, hasPlayerOwner: false, id: entry?._id });
  /** The roles of one compendium, by title. */
  L.packRoles = async (pack) => {
    const index = await pack.getIndex({ fields: PACK_FIELDS });
    const out = [];
    for (const entry of index) {
      const actor = L.indexAsActor(entry, pack.folders);
      let ok = false;
      try { ok = stockRole(actor); } catch { ok = false; }
      if (ok) out.push(L.roleFolderTitle(entry.name));
    }
    return out;
  };
  /** A compendium's place in the list: the rules' own (SRD) first, then the campaigns' modules, then the rest. */
  L.packOrder = (pack) => (pack.metadata?.packageType === "system" ? 0 : /strahd|cos|serpent|rotss|raiders/i.test(`${pack.metadata?.packageName} ${pack.metadata?.label}`) ? 1 : 2);
  /**
   * Every group of roles for Make role folders: on your scenes, the rest of this world, then each Actor compendium (SRD, Curse
   * of Strahd, Raiders and any other); a role is listed once, in the first group that has it.
   */
  L.personaRoleGroups = async () => {
    const seen = new Set(), groups = [];
    const add = (id, label, titles, onScene = false) => {
      const roles = [];
      for (const title of titles) { const key = L.roleFolderKey(title); if (!title || !key || seen.has(key)) continue; seen.add(key); roles.push({ title, onScene }); }
      roles.sort((x, y) => x.title.localeCompare(y.title));
      if (roles.length) groups.push({ id, label, roles });
    };
    const world = L.personaRolesInWorld();
    add("scene", t("LOREKEEPER.PersonaArt.OnScenes"), world.filter((r) => r.onScene).map((r) => r.title), true);
    add("world", t("LOREKEEPER.PersonaArt.InWorld"), world.filter((r) => !r.onScene).map((r) => r.title));
    const packs = (game.packs?.contents ?? []).filter((p) => p.documentName === "Actor").sort((x, y) => (L.packOrder(x) - L.packOrder(y)) || String(x.title).localeCompare(String(y.title)));
    for (const pack of packs) {
      let titles = [];
      try { titles = await L.packRoles(pack); } catch (err) { console.warn(`${L.ID} | role folders: ${pack.collection}`, err); continue; }
      const from = pack.metadata?.packageType === "system" ? game.system?.title : game.modules?.get(pack.metadata?.packageName)?.title ?? (pack.metadata?.packageType === "world" ? game.world?.title : pack.metadata?.packageName);
      add(`pack:${pack.collection}`, t("LOREKEEPER.PersonaArt.FromPack", { pack: pack.title, from: from ?? "" }), titles);
    }
    return groups;
  };

  /**
   * Make role folders: each role with what it holds now, the ones on a scene first and ticked, a find box for the rest;
   * the GM ticks the ones to make, each with female and male inside.
   */
  L.makeRoleFoldersNow = async () => {
    const root = L.personaArtRoot();
    if (!game.user?.isGM) return false;
    if (!root) { ui.notifications?.warn?.(t("LOREKEEPER.PersonaArt.PickFirst")); return false; }
    L.forgetArtFolders();
    const top = await browse(root.source, root.path);
    const count = async (dir) => {
      const n = { she: 0, he: 0 };
      for (const d of (await browse(root.source, dir)).dirs) { const side = L.artSideOf(L.folderName(d)); if (side) n[side] += (await browse(root.source, d)).files.filter((f) => L.ART_FILE.test(f)).length; }
      return n;
    };
    const groups = await L.personaRoleGroups();
    const rows = [];
    for (const g of groups) for (const r of g.roles) {
      const dir = L.matchRoleFolder(top.dirs, r.title);
      rows.push({ ...r, group: g.id, dir, ...(dir ? await count(dir) : { she: 0, he: 0 }) });
    }
    const e = L.escape;
    const row = (r, i) => `<label class="lk-art-role" data-group="${e(r.group)}" data-name="${e(r.title.toLowerCase())}" style="display:flex;align-items:center;gap:8px"><input type="checkbox" name="r${i}"${r.dir ? " disabled" : r.onScene ? " checked" : ""} style="flex:none;margin:0" /><b>${e(r.title)}</b>`
      + `<span class="lk-muted" style="margin-left:auto;font-size:0.9em;opacity:0.75">${e(r.dir ? t("LOREKEEPER.PersonaArt.Has", { she: r.she, he: r.he }) : r.onScene ? t("LOREKEEPER.PersonaArt.OnScene") : t("LOREKEEPER.PersonaArt.NoFolder"))}</span></label>`;
    const block = (g) => {
      const mine = rows.map((r, i) => [r, i]).filter(([r]) => r.group === g.id);
      return `<div class="lk-art-head" data-group="${e(g.id)}" style="display:flex;align-items:center;gap:8px;margin:10px 0 2px;font-size:0.8em;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;opacity:0.8">`
        + `<span>${e(g.label)} (${mine.length})</span><label style="margin-left:auto;text-transform:none;letter-spacing:0;font-weight:400;display:flex;align-items:center;gap:4px"><input type="checkbox" data-lk-art-all="${e(g.id)}" style="margin:0" /> ${e(t("LOREKEEPER.PersonaArt.TickAll"))}</label></div>`
        + mine.map(([r, i]) => row(r, i)).join("");
    };
    const content = `<p>${e(t("LOREKEEPER.PersonaArt.MakeLead", { path: root.path }))}</p>`
      + (rows.length ? `<input type="search" data-lk-art-find placeholder="${e(t("LOREKEEPER.PersonaArt.Find"))}" style="width:100%;margin-bottom:4px" />`
        + `<div class="lk-art-roles" style="max-height:24rem;overflow:auto;display:flex;flex-direction:column;gap:2px">${groups.map(block).join("")}</div>`
        : `<p class="lk-muted">${e(t("LOREKEEPER.PersonaArt.NoRoles"))}</p>`);
    const picked = await foundry.applications.api.DialogV2.wait({
      window: { title: t("LOREKEEPER.PersonaArt.Make") }, content, rejectClose: false, position: { width: 480 },
      render: (ev, dialog) => {
        const el = dialog?.element ?? ev?.target?.element;
        const find = el?.querySelector?.("[data-lk-art-find]");
        // Tick all in a group: every role shown in it that has no folder yet.
        el?.querySelectorAll?.("[data-lk-art-all]").forEach((box) => box.addEventListener("change", () => {
          el.querySelectorAll(`.lk-art-role[data-group="${CSS.escape(box.dataset.lkArtAll)}"]`).forEach((lab) => { const b = lab.querySelector("input"); if (!b.disabled && lab.style.display !== "none") b.checked = box.checked; });
        }));
        find?.addEventListener("input", () => {
          const q = find.value.trim().toLowerCase();
          el.querySelectorAll(".lk-art-role").forEach((lab) => { lab.style.display = !q || lab.dataset.name.includes(q) ? "flex" : "none"; });
          el.querySelectorAll(".lk-art-head").forEach((h) => { h.style.display = [...el.querySelectorAll(`.lk-art-role[data-group="${h.dataset.group}"]`)].some((lab) => lab.style.display !== "none") ? "" : "none"; });
        });
      },
      buttons: [{ action: "make", label: t("LOREKEEPER.PersonaArt.MakeGo"), default: true, callback: (ev, btn) => rows.filter((r, i) => !r.dir && btn.form?.elements?.[`r${i}`]?.checked).map((r) => r.title) },
        { action: "cancel", label: t("LOREKEEPER.PersonaArt.Cancel"), callback: () => null }]
    });
    if (!Array.isArray(picked) || !picked.length) return false;
    const make = async (path) => { try { await FP().createDirectory(root.source, path, {}); } catch (err) { if (!/exist/i.test(String(err?.message ?? err))) throw err; } };
    let made = 0;
    try {
      await make(root.path);
      for (const title of picked) {
        const dir = `${root.path}/${title}`;
        await make(dir); await make(`${dir}/female`); await make(`${dir}/male`);
        made += 1;
      }
    } catch (err) {
      console.warn(`${L.ID} | role folders`, err);
      ui.notifications?.error?.(t("LOREKEEPER.PersonaArt.MakeFailed", { error: String(err?.message ?? err) }));
    }
    L.forgetArtFolders();
    if (made) ui.notifications?.info?.(t("LOREKEEPER.PersonaArt.Made", { n: made }));
    return made > 0;
  };

  /** The GM keeps the person and rolls only a new name (0.45.0). */
  L.renamePersonaToken = async (tokenDoc) => {
    const had = L.personaOf(tokenDoc);
    if (!game.user?.isGM || !had || L.ownedByPlayer(tokenDoc.actor)) return false;
    const actor = tokenDoc.actor;
    const n = L.rollPersonaName({ tables: await L.personaTablesNow(), campaign: L.personaCampaign(), category: L.personaCategoryOf(actor), seed: `${tokenDoc.uuid ?? tokenDoc.id}#name#${Date.now()}`, kinds: L.personaKinds(actor), avoid: [had.first, ...L.sceneFirstNames(tokenDoc.parent, tokenDoc.id)], side: had.side ?? null });
    const next = L.renamePersona(had, n);
    await tokenDoc.update({ name: next.name, [`flags.${L.ID}.persona`]: next });
    return true;
  };

  /**
   * 1.46.0: the GM renames a named token by hand (its HUD, or the token's own Name field). The token and the persona's profile
   * and quote take the new name; a persona made a character takes it everywhere Lorekeeper wrote it: its entry (the old name
   * kept as another name it answers to), its quote and lines, its Dramatis Personae page, its lore page and every token it
   * stands on. Never a player's token. `tokenDone`: the token's own name is already the new one (a rename in its sheet).
   */
  L.renameNamedToken = async (tokenDoc, name, { tokenDone = false } = {}) => {
    const had = L.personaOf(tokenDoc);
    const clean = String(name ?? "").replace(/\s+/g, " ").trim();
    if (!game.user?.isGM || !had || !clean || L.ownedByPlayer(tokenDoc.actor) || clean === had.name) return false;
    const next = L.personaRenamedTo(had, clean);
    const how = { from: had.name, fromFirst: had.first, to: next.name, toFirst: next.first };
    const swap = (s) => L.swapPersonName(s, how);
    const key = had.face ?? null;
    if (!key) {
      // 1.72.0: a name that says she or he moves the token to that side, and to a picture from that side when the role has one.
      let look = {};
      const side = L.nameSideOf(next.first);
      if (side && side !== had.side) {
        next.side = side;
        let art = null;
        try { art = await L.personaArtFor(tokenDoc.actor); } catch (err) { console.warn(`${L.ID} | persona art`, err); }
        const img = L.pickPersonaArt(L.seededRandom(`${tokenDoc.uuid ?? tokenDoc.id}#art#${Date.now()}`), art?.[side] ?? [], L.sceneArtWorn(tokenDoc.parent, tokenDoc.id));
        if (img) { claimArt(tokenDoc.parent, img); look = L.artUpdate(tokenDoc, img); next.art = img; next.was = had.was ?? tokenDoc.texture?.src ?? null; }
      }
      await tokenDoc.update({ ...(tokenDone ? {} : { name: next.name }), ...look, [`flags.${L.ID}.persona`]: next }, { lkRename: true });
      return true;
    }
    await L.serial(async () => {
      const before = L.getRecord();
      const renamed = structuredClone(L.renameFace(before, key, next.name));
      const e = renamed.subjects?.[key];
      if (e) {
        if (e.quote) e.quote = swap(e.quote);
        if (Array.isArray(e.quotes)) e.quotes = e.quotes.map((q) => (typeof q === "string" ? swap(q) : q?.text ? { ...q, text: swap(q.text) } : q));
        if (Array.isArray(e.names)) e.names = [...new Set([next.name, next.first, ...e.names.filter((n) => n !== had.name && n !== had.first)])];
      }
      await L.saveRecord(renamed);
      // The pages' words, then their heads from the record.
      const page = L.dramatisPage?.(key);
      if (page) { try { await page.update({ name: swap(page.name), "text.content": swap(page.text?.content ?? "") }); } catch (err) { console.warn(`${L.ID} | rename's Dramatis page`, err); } }
      try { await L.syncDramatis(L.getRecord(), key); } catch (err) { console.warn(`${L.ID} | rename's Dramatis page`, err); }
      try {
        const own = L.ownLorePage?.(await L.ownLoreJournal?.({ create: false }), key);
        if (own) await own.update({ name: swap(own.name), "text.content": swap(own.text?.content ?? "") });
      } catch (err) { console.warn(`${L.ID} | rename's lore page`, err); }
      try { await L.syncSubject?.(L.getRecord(), key); } catch (err) { console.warn(`${L.ID} | rename's Lore`, err); }
    });
    // Every token the character stands on, on every scene.
    for (const scene of game.scenes?.contents ?? []) {
      const ups = scene.tokens.contents.filter((tk) => L.personaOf(tk)?.face === key).map((tk) => {
        const p = L.personaOf(tk);
        const mine = L.personaRenamedTo(p, next.name);
        return { _id: tk.id, ...(tokenDone && tk.id === tokenDoc.id ? {} : { name: next.name }), [`flags.${L.ID}.persona`]: mine };
      });
      if (ups.length) { try { await scene.updateEmbeddedDocuments("Token", ups, { lkRename: true }); } catch (err) { console.warn(`${L.ID} | rename's tokens on ${scene.name}`, err); } }
    }
    L.refreshCard?.();
    return true;
  };
  /** Rename from the token's HUD: the name typed, then everywhere. */
  L.renameNamedTokenAsk = async (tokenDoc) => {
    const had = L.personaOf(tokenDoc);
    if (!game.user?.isGM || !had) return false;
    const esc = L.escape;
    const got = await foundry.applications.api.DialogV2.prompt({
      window: { title: t("LOREKEEPER.Persona.RenameTitle", { name: tokenDoc.name }) }, rejectClose: false,
      content: `<label class="lk-rename-row">${esc(t("LOREKEEPER.Persona.RenameLabel"))} <input type="text" name="name" value="${esc(had.name)}" autofocus></label><p class="hint">${esc(t(had.face ? "LOREKEEPER.Persona.RenameHintFace" : "LOREKEEPER.Persona.RenameHint"))}</p>`,
      ok: { label: t("LOREKEEPER.Persona.RenameSave"), callback: (ev, button) => button.form.elements.name.value }
    });
    if (typeof got !== "string" || !got.trim()) return false;
    const old = had.name;
    const done = await L.renameNamedToken(tokenDoc, got);
    if (done) ui.notifications?.info?.(t("LOREKEEPER.Persona.RenamedTo", { old, name: got.replace(/\s+/g, " ").trim() }));
    return done;
  };
  // A named token renamed in its own sheet (1.46.0): Lorekeeper follows, as if renamed from the HUD. Its own writes and the
  // masks' are left alone, as is any change that carries the persona with it.
  Hooks.on("updateToken", (doc, change, options, userId) => {
    if (userId !== game.user?.id || !game.user?.isGM || options?.lkRename || options?.lkMaskSync || !("name" in (change ?? {}))) return;
    if (change.flags?.[L.ID] && Object.keys(change.flags[L.ID]).some((k) => /persona/.test(k))) return;
    const had = L.personaOf(doc);
    if (!had || !String(change.name ?? "").trim() || change.name === had.name || L.ownedByPlayer(doc.actor)) return;
    if (had.face && L.getRecord().subjects?.[had.face]?.mask?.masked && !L.getRecord().subjects[had.face].mask.revealed) return;
    L.renameNamedToken(doc, change.name, { tokenDone: true }).catch((err) => console.warn(`${L.ID} | rename`, err));
  });

  /** The GM makes the token's persona a character of the Dramatis Personae; its token is that character from then on. */
  L.promotePersona = async (tokenDoc, { lore = null } = {}) => {
    const key = await L.serial(async () => {
      const persona = L.personaOf(tokenDoc);
      if (!game.user?.isGM || !persona || persona.face) return persona?.face ?? null;
      const { record, key } = L.promoteRecord(L.getRecord(), persona, { img: tokenDoc.texture?.src ?? tokenDoc.actor?.img ?? null, chapter: L.currentChapter?.() ?? "", tokenId: tokenDoc.id });
      await L.saveRecord(record);
      await L.syncDramatis(L.getRecord(), key, { sections: persona.sections ?? {} });
      await tokenDoc.update({ [`flags.${L.ID}.persona.face`]: key });
      return key;
    });
    // Their lore page with them (0.124.0, 37A Keep and 37B's card): the lines kept, written as the face's own page.
    const lines = Array.isArray(lore) ? lore : lore ? L.BANDS.flatMap((b) => (lore[b] ?? []).map((text) => ({ band: b, text }))) : [];
    if (key && lines.length) { try { await L.saveOwnLore(key, L.loreProseToHtml(L.draftProse({}, lines))); } catch (err) { console.warn(`${L.ID} | persona lore page`, err); } }
    L.refreshCard?.();
    return key;
  };

  /** A persona's aspects for its lore (0.124.0), seeded by its token and its lore roll, the same until Roll again. */
  L.personaAspectsNow = (tokenDoc, { claim = false } = {}) => {
    const p = L.personaOf(tokenDoc);
    if (!p) return null;
    try {
      const tables = L.aspectTablesFor(L.aspectTablesNow(), L.statTraits(tokenDoc.actor, { name: tokenDoc.name }), { tone: L.openerSetNow?.() ?? "plain", own: L.setting("aspectTables") ?? {}, t });
      const raw = L.rollAspects(`${tokenDoc.uuid ?? tokenDoc.id}#lore${p.loreSeed ?? ""}`, tables, { fresh: L.freshFor?.(`Token.${tokenDoc.id}`, p.first || tokenDoc.name, claim) ?? null });
      // What a read already told of this persona stays theirs (0.191.0).
      const told = (tokenDoc.flags ?? tokenDoc._source?.flags)?.[L.ID]?.aspectsTold;
      if (told) return { ...raw, ...told };
      return L.tieAspectsNear ? L.tieAspectsNear(raw, `Persona.${tokenDoc.id}`, tokenDoc) : Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, L.tieAspect(v)]));
    } catch { return null; }
  };
  /** A persona's own lore now (37A): its profile and aspects. */
  L.personaLoreNow = (tokenDoc) => L.personaLore(L.personaOf(tokenDoc), { aspects: L.personaAspectsNow(tokenDoc), t });
  /** Roll again (37A): new aspects for the lore, the profile kept. */
  L.rerollPersonaLore = async (tokenDoc) => {
    if (!game.user?.isGM || !L.personaOf(tokenDoc)) return false;
    await tokenDoc.update({ [`flags.${L.ID}.persona.loreSeed`]: String(Date.now()), [`flags.${L.ID}.-=aspectsTold`]: null });
    return true;
  };
  /** Make a character (37B): the card with the profile and the drafted lore; Add writes both. Null when cancelled. */
  L.promotePersonaCard = async (tokenDoc) => {
    const persona = L.personaOf(tokenDoc);
    if (!game.user?.isGM || !persona || persona.face) return null;
    let lore = L.personaLoreNow(tokenDoc);
    const got = await foundry.applications.api.DialogV2.wait({
      window: { title: t("LOREKEEPER.PersonaLore.CardTitle", { name: persona.name }) }, position: { width: 760 }, classes: ["lk-promote-dialog"],
      content: L.promoteCardHtml(persona, lore, { t }), rejectClose: false,
      buttons: [{ action: "again", label: t("LOREKEEPER.PersonaLore.AgainLore"), icon: "fa-solid fa-dice", callback: () => "again" },
        { action: "cancel", label: t("LOREKEEPER.Mood.Cancel") },
        { action: "add", label: t("LOREKEEPER.PersonaLore.Add"), default: true, callback: (ev, b) => ({ lines: L.promoteCardLines(b.form, lore) }) }]
    });
    if (got === "again") { await L.rerollPersonaLore(tokenDoc); return L.promotePersonaCard(tokenDoc); }
    if (!got || typeof got !== "object") return null;
    return L.promotePersona(tokenDoc, { lore: got.lines });
  };

  /**
   * A token pasted or duplicated from a persona token carries that persona (0.45.1). It is a copy when the
   * persona was rolled for another token, or, for a persona rolled before 0.45.1, when an identical twin stands
   * on the scene. A promoted character's copy stays that character.
   */
  L.isPersonaCopy = (tokenDoc, scene) => {
    const p = L.personaOf(tokenDoc);
    if (!p || p.face) return false;
    if (p.tokenId) return p.tokenId !== tokenDoc.id;
    return (scene?.tokens?.contents ?? []).some((t) => t.id !== tokenDoc.id && L.personaOf(t)?.at === p.at && L.personaOf(t)?.name === p.name);
  };

  // Placed by this GM: becomes someone, and a copy of someone becomes someone else.
  // Only the client that placed it writes, so two GMs never roll twice.
  /** Whether tokens become someone by themselves: personas on, and no new world's setup still to finish (0.59.0). */
  L.personasAuto = () => L.setting("personas") !== false && !L.setting("setupPending");
  Hooks.on("createToken", (token, options, userId) => {
    if (userId !== game.user?.id || !game.user?.isGM || !L.personasAuto()) return;
    const act = L.isPersonaCopy(token, token.parent) ? L.givePersona(token, { reroll: true }) : L.givePersona(token, { auto: true });
    act.catch((err) => console.warn(`${L.ID} | persona`, err));
  });

  /** Whether the world's monster book tells of this statblock and it is no humanoid, so it stays a creature (1.1.0). */
  L.bookKeepsCreatureNow = async (actor) => {
    if (!actor) return false;
    const category = L.personaCategoryOf(actor);
    if (category === "humanoid") return false;
    let known = false;
    try { known = !!(await L.creatureEntryNow?.(String(actor.name ?? ""))); } catch { known = false; }
    return L.bookKeepsCreature({ category, known });
  };
  /** Of the tokens a character stood on: the one its persona was rolled for keeps it (else the first); the rest reroll. */
  L.demoteSplit = (tokens = []) => {
    const keep = tokens.find((tk) => L.personaOf(tk)?.tokenId === tk.id) ?? tokens[0] ?? null;
    return { keep, reroll: tokens.filter((tk) => tk !== keep) };
  };

  /**
   * Return a character made from a persona to being a persona (0.45.1): its pages in the Dramatis Personae and
   * The Lore and its entry go; its tokens keep their persona. Asks first when the party has met them.
   */
  L.demotePersona = async (key) => {
    const e = L.getRecord().subjects?.[key];
    if (!game.user?.isGM || !e?.fromPersona) return false;
    if ((e.met?.count ?? 0) > 0 || L.isPlayerVisible(e)) {
      const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t("LOREKEEPER.Persona.Demote") }, content: `<p>${L.escape(t("LOREKEEPER.Persona.DemoteMet", { name: e.name }))}</p>`, rejectClose: false });
      if (!yes) return false;
    }
    return L.serial(async () => {
      for (const j of game.journal?.contents ?? []) for (const page of j.pages?.contents ?? []) if (page.flags?.[L.ID]?.[L.FLAGS.subjectKey] === key) await page.delete();
      await L.saveRecord(L.demoteRecord(L.getRecord(), key));
      const linked = (game.scenes?.contents ?? []).flatMap((scene) => scene.tokens.contents.filter((tk) => L.personaOf(tk)?.face === key));
      for (const scene of game.scenes?.contents ?? []) {
        const ids = scene.tokens.contents.filter((tk) => L.personaOf(tk)?.face === key).map((tk) => ({ _id: tk.id, [`flags.${L.ID}.persona.-=face`]: null }));
        if (ids.length) await scene.updateEmbeddedDocuments("Token", ids);
      }
      // Pasted copies of the character would now be twins of one persona (0.45.2): each rolls someone of its own.
      for (const tk of L.demoteSplit(linked).reroll) {
        try { await L.givePersona(tk, { reroll: true }); } catch (err) { console.warn(`${L.ID} | persona ${tk.name}`, err); }
      }
      L.refreshCard?.();
      return true;
    });
  };

  /** The Faces tool: every stock token on the current scene becomes someone; one already named is left alone. */
  L.givePersonasToScene = async (scene = globalThis.canvas?.scene, { quiet = false } = {}) => {
    if (!game.user?.isGM) return 0;
    let count = 0;
    for (const token of scene?.tokens?.contents ?? []) {
      try { if (await L.givePersona(token, { auto: true })) count += 1; } catch (err) { console.warn(`${L.ID} | persona ${token.name}`, err); }
    }
    if (!quiet || count) ui.notifications?.info?.(t("LOREKEEPER.Persona.SceneDone", { count }));
    return count;
  };

  /** The key as the GM has it set ("Shift+N"), or "" when none is bound. */
  const nameKey = () => {
    const b = game.keybindings?.get?.(L.ID, "nameSelected")?.[0];
    return b?.key ? [...(b.modifiers ?? []), String(b.key).replace(/^Key/, "").replace(/^Digit/, "")].join("+") : "";
  };
  /**
   * Names for the selected NPC tokens (0.67.0, the GM: "a click and drag then a button binding ... names for npcs for
   * flavor"): stock NPCs get a persona; when every one picked has a name already, each gets a new one (the same person).
   * Characters of the Dramatis Personae, player characters, tokens named by hand and beasts that do not talk keep theirs.
   */
  L.nameSelectedNow = async () => {
    if (!game.user?.isGM) return 0;
    const tokens = (globalThis.canvas?.tokens?.controlled ?? []).map((tk) => tk.document).filter(Boolean);
    if (!tokens.length) {
      const key = nameKey();
      ui.notifications?.info?.(key ? t("LOREKEEPER.Persona.SelectFirst", { key }) : t("LOREKEEPER.Persona.SelectFirstButton"));
      return 0;
    }
    await L.readyProfileBook?.();
    const states = tokens.map((tk) => {
      if (L.ownedByPlayer(tk.actor)) return "other";
      const had = L.personaOf(tk);
      if (had?.face) return "character";
      if (had) return "named";
      return tk.actor && L.personaEligible({ actor: tk.actor, token: tk, unique: L.isUniqueStatblock(tk.actor) }) ? "stock" : "other";
    });
    const plan = L.namePlan(states);
    const done = [];
    for (const i of plan.give) { try { if (await L.givePersona(tokens[i])) done.push(tokens[i].name); } catch (err) { console.warn(`${L.ID} | persona ${tokens[i].name}`, err); } }
    for (const i of plan.rename) { try { if (await L.renamePersonaToken(tokens[i])) done.push(tokens[i].name); } catch (err) { console.warn(`${L.ID} | persona ${tokens[i].name}`, err); } }
    if (!done.length) { ui.notifications?.info?.(t("LOREKEEPER.Persona.NoneToName")); return 0; }
    const said = t(plan.rename.length ? "LOREKEEPER.Persona.Renamed" : "LOREKEEPER.Persona.Named", { count: done.length, names: done.join(", ") });
    ui.notifications?.info?.(plan.skipped ? `${said} ${t("LOREKEEPER.Persona.KeptNames", { count: plan.skipped })}` : said);
    return done.length;
  };

  /** The tools button, focused (0.57.0): the selected tokens become someone when any are selected, else the scene's. */
  L.givePersonasToChosen = async () => {
    if (!game.user?.isGM) return 0;
    const selected = (globalThis.canvas?.tokens?.controlled ?? []).map((tk) => tk.document).filter(Boolean);
    // A selection is named as the key names it (0.67.0): pressed again, new names.
    if (selected.length) return L.nameSelectedNow();
    const scene = globalThis.canvas?.scene;
    const targets = L.personaTargets(selected, scene?.tokens?.contents ?? []);
    // None selected: the whole scene renames many tokens, so it asks first, with the count (0.58.0).
    await L.readyProfileBook?.();
    const kept = new Set();
    if (!selected.length) for (const tk of scene?.tokens?.contents ?? []) if (tk.actor && await L.bookKeepsCreatureNow(tk.actor)) kept.add(tk.id);
    const stock = selected.length ? [] : (scene?.tokens?.contents ?? []).filter((tk) => tk.actor && !kept.has(tk.id) && !L.personaOf(tk) && L.personaEligible({ actor: tk.actor, token: tk, unique: L.isUniqueStatblock(tk.actor) }));
    const press = L.personaPress({ selected: selected.length, eligible: stock.length });
    if (press.act === "none") { ui.notifications?.info?.(t("LOREKEEPER.Persona.NoneToGive", { scene: scene?.name ?? "" })); return 0; }
    if (press.act === "ask") {
      const yes = await foundry.applications.api.DialogV2.confirm({
        window: { title: t("LOREKEEPER.Persona.AskSceneTitle") },
        content: `<p>${L.escape(t(press.count === 1 ? "LOREKEEPER.Persona.AskSceneOne" : "LOREKEEPER.Persona.AskScene", { count: press.count, scene: scene?.name ?? "" }))}</p>`,
        yes: { label: t(press.count === 1 ? "LOREKEEPER.Persona.GiveOne" : "LOREKEEPER.Persona.GiveAll", { count: press.count }) }, rejectClose: false
      });
      return yes ? L.givePersonasToScene() : 0;
    }
    let count = 0;
    for (const token of targets) {
      try { if (await L.givePersona(token, { auto: true })) count += 1; } catch (err) { console.warn(`${L.ID} | persona ${token.name}`, err); }
    }
    ui.notifications?.info?.(t("LOREKEEPER.Persona.SelectedDone", { count, of: selected.length }));
    return count;
  };
  /** On a token's HUD, for the GM (0.57.0): give this one token a persona, or roll its persona again. */
  L.hudPersona = (app, html) => {
    if (!game.user?.isGM || !L.setting("personas")) return;
    const tokenDoc = app?.object?.document ?? app?.document ?? null;
    const actor = tokenDoc?.actor;
    if (!actor || !L.isNpcActor?.(actor) || L.ownedByPlayer(actor)) return;
    const el = typeof html?.querySelector === "function" ? html : html?.[0];
    const col = el?.querySelector?.(".col.left") ?? el?.querySelector?.(".col.right");
    if (!col) return;
    // 1.46.0: a named token's Rename, typed by the GM and carried everywhere.
    if (L.personaOf(tokenDoc) && !col.querySelector(".lk-hud-rename")) {
      const rename = globalThis.document.createElement("button");
      rename.type = "button";
      rename.className = "control-icon lk-hud-rename";
      rename.title = t("LOREKEEPER.Hud.RenamePersona");
      rename.setAttribute("aria-label", rename.title);
      rename.innerHTML = '<i class="fa-solid fa-signature"></i>';
      rename.addEventListener("click", (ev) => { ev.preventDefault(); L.renameNamedTokenAsk(tokenDoc).catch((err) => console.warn(`${L.ID} | rename`, err)); });
      col.appendChild(rename);
    }
    // A persona made a character keeps its name: no Roll again (review).
    if (L.personaOf(tokenDoc)?.face) return;
    const had = !!L.personaOf(tokenDoc);
    if (!had && !L.personaEligible({ actor, token: tokenDoc, unique: L.isUniqueStatblock(actor) })) return;
    if (col.querySelector(".lk-hud-persona")) return;
    const button = globalThis.document.createElement("button");
    button.type = "button";
    button.className = "control-icon lk-hud-persona";
    button.title = t(had ? "LOREKEEPER.Hud.RerollPersona" : "LOREKEEPER.Hud.GivePersona");
    button.innerHTML = `<i class="fa-solid ${had ? "fa-dice" : "fa-user-plus"}"></i>`;
    button.addEventListener("click", (ev) => { ev.preventDefault(); L.givePersona(tokenDoc, { reroll: had }).catch((err) => console.warn(`${L.ID} | persona`, err)); });
    col.appendChild(button);
  };

  /** Whether activating this scene should give its tokens their personas: the first time only, by the lead GM. */
  L.personasOnActivate = (scene, changes, { on, leadGM }) => !!on && !!leadGM && changes?.active === true && !scene?.flags?.[L.ID]?.personasGiven;

  // A prepared scene (0.45.0): the first time it is activated, its stock tokens become people.
  Hooks.on("updateScene", (scene, changes) => {
    const leadGM = !!game.user?.isGM && (!game.users?.activeGM || game.users.activeGM.isSelf);
    if (!L.personasOnActivate(scene, changes, { on: L.personasAuto(), leadGM })) return;
    scene.setFlag(L.ID, "personasGiven", true)
      .then(() => L.givePersonasToScene(scene, { quiet: true }))
      .catch((err) => console.warn(`${L.ID} | personas on activate`, err));
  });

  /** The persona an open sheet belongs to, for its dossier: the GM's only. */
  L.personaDossierFor = (app) => {
    if (!game.user?.isGM) return null;
    const actor = app?.document ?? app?.actor ?? null;
    const token = actor?.token ?? null;
    const persona = L.personaOf(token);
    if (!persona) return null;
    // Made a character: the sheet opens that character's own dossier.
    if (persona.face && L.getRecord?.()?.subjects?.[persona.face]) return { key: persona.face, face: true };
    return { key: `Persona.${token.id}`, token, persona };
  };

  /** The dossier's model for a persona: the face's shape, a nobody the record never holds. */
  L.personaModel = ({ key, token, persona }) => {
    const record = { subjects: { [key]: { name: persona.name, img: token?.texture?.src ?? token?.actor?.img ?? null, kind: "People", quote: persona.quote ?? "", chapter: "", met: L.emptyMet(), bands: {}, extra: false } }, ties: [] };
    const model = L.dossierModel(record, key, { isGM: true, sections: persona.sections ?? {}, t });
    return model ? { ...model, persona: true, ledgerShort: "", ledger: L.escape(t("LOREKEEPER.Persona.Ledger", { role: persona.role ?? "" })) } : null;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/personas-world.js");
