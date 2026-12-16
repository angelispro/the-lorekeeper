globalThis.Lorekeeper ??= {};

// Lorekeeper 1.67.0, the GM vault (the owner said "Yes, build it", 2026-12-12).
// A player's browser receives every world setting, so the record's GM-only parts move to the kit vault (kit-vault.js):
// the GM's screen holds the whole record and saves it there; the world setting keeps only L.safeRecord, which players read.
(() => {
  const L = globalThis.Lorekeeper;
  const KEY = "the-lorekeeper.record";
  const warn = (what, err) => console.warn(`${L.ID} | ${what}`, err);
  const t = (k, d) => game.i18n?.format?.(k, d) ?? k;
  const clone = (o) => structuredClone(o);

  let full = null;         // the whole record, on a GM's screen once the vault was read
  let state = "off";       // "loading" | "on" | "off" (no vault: a player, a GM without file rights, or a failed read)
  let lastAt = 0;          // the stamp of the last whole record this screen holds
  let failedOnce = false;
  let finish = () => {};
  L.vaultReady = Promise.resolve();
  L.vaultState = () => state;

  const vault = () => (globalThis.KitVault?.usable?.() ? globalThis.KitVault : null);
  const stamp = () => Math.max(Date.now(), lastAt + 1);
  const bare = (r) => { const x = clone(r); delete x.vaultAt; delete x.safe; return x; };

  /** The whole record this GM screen holds once the vault was read (record.js's L.getRecord prefers it), else null. */
  L.vaultRecord = () => full;

  const tellFailure = (err) => {
    warn("the GM vault", err);
    if (failedOnce || !game.user?.isGM) return;
    failedOnce = true;
    ui.notifications?.warn?.(t("LOREKEEPER.Vault.Failed"), { permanent: true });
  };

  /** Saves the record. On a GM's screen with the vault: the whole record to the vault, the safe copy to the world setting. */
  L.vaultSave = async (record) => {
    if (!game.user?.isGM) return game.settings.set(L.ID, "record", record);
    await L.vaultReady;
    const v = vault();
    if (state !== "on" || !v) {
      // No vault: a safe-based edit stays safe (nothing GM-only to add); a whole record is kept as before 1.67.0.
      return game.settings.set(L.ID, "record", record);
    }
    const whole = record?.safe ? L.mergeSafe(full ?? L.emptyRecord(), record) : bare(record);
    const at = stamp();
    whole.vaultAt = at;
    full = whole; lastAt = at;
    v.write(KEY, whole).catch(tellFailure);
    return game.settings.set(L.ID, "record", { ...L.safeRecord(bare(whole)), vaultAt: at });
  };

  /** The whole record from the vault, made current with the safe copy in the setting when that is newer. */
  const fromVault = async (raw, { tries = 1 } = {}) => {
    const v = vault();
    for (let i = 0; i < tries; i++) {
      const stored = await v.read(KEY);
      if (stored && (!raw?.vaultAt || (stored.vaultAt ?? 0) >= raw.vaultAt)) return { whole: L.migrateRecord(stored), at: stored.vaultAt ?? 0, exact: true };
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 1000));
      else if (stored) return { whole: L.migrateRecord(L.mergeSafe(L.migrateRecord(stored), raw)), at: raw.vaultAt ?? 0, exact: false };
    }
    return null;
  };

  /** The old ring's backups (worlds/<world>/the-lorekeeper/backups/slot-N.json, a name anyone could guess) move into the vault. */
  const moveOldBackups = async () => {
    const index = L.setting("recordBackups") ?? [];
    if (!index.some((e) => !e.vault)) return;
    const v = vault();
    const FP = foundry.applications.apps.FilePicker.implementation;
    const next = [];
    for (const e of index) {
      if (e.vault) { next.push(e); continue; }
      try {
        const res = await globalThis.fetch(`${L.backupDir()}/slot-${e.slot}.json?v=${Date.now()}`, { cache: "no-store" });
        const data = res?.ok ? await res.json() : null;
        if (data?.record) {
          await v.write(`the-lorekeeper.backup-${e.slot}`, data);
          const blank = new File(["{}"], `slot-${e.slot}.json`, { type: "application/json" });
          await L.uploadAsIs(FP, "data", L.backupDir(), blank, {}, { notify: false });
          next.push({ ...e, vault: true });
        }
      } catch (err) { warn(`moving backup ${e.slot}`, err); next.push(e); }
    }
    await game.settings.set(L.ID, "recordBackups", next);
  };

  /** A GM's screen reads the vault (and, the first time, moves the record into it). */
  L.vaultBoot = async () => {
    const v = vault();
    if (!v) { state = "off"; finish(); return; }
    state = "loading";
    try {
      const raw = game.settings.get(L.ID, "record");
      if (!raw?.safe) {
        // Before 1.67.0 (or a world the vault could not hold): the setting is the whole record. The active GM moves it.
        const whole = L.migrateRecord(raw);
        if (game.users?.activeGM?.isSelf ?? true) {
          const at = stamp();
          await v.write(KEY, { ...whole, vaultAt: at });
          full = { ...whole, vaultAt: at }; lastAt = at; state = "on";
          await game.settings.set(L.ID, "record", { ...L.safeRecord(whole), vaultAt: at });
          ui.notifications?.info?.(t("LOREKEEPER.Vault.Moved"));
        } else { full = whole; state = "on"; }
      } else {
        const got = await fromVault(raw, { tries: 3 });
        if (got) { full = got.whole; lastAt = got.at; }
        else { full = L.mergeSafe(L.emptyRecord(), raw); lastAt = raw.vaultAt ?? 0; ui.notifications?.warn?.(t("LOREKEEPER.Vault.Missing"), { permanent: true }); }
        state = "on";
      }
      try { await moveOldBackups(); } catch (err) { warn("moving the old backups", err); }
    } catch (err) {
      full = null; state = "off"; tellFailure(err);
    } finally { finish(); }
  };

  /** Another GM saved: this screen reads the vault again, then redraws as for any record change. */
  const otherSaved = async (value) => {
    if (!game.user?.isGM || state !== "on" || !value?.safe || (value.vaultAt ?? 0) <= lastAt) return;
    try {
      globalThis.KitVault?.forget?.();
      const got = await fromVault(value, { tries: 5 });
      if (got && (got.at ?? 0) > lastAt) { full = got.whole; lastAt = got.at; L.onRecordChanged?.(); }
    } catch (err) { tellFailure(err); }
  };

  Hooks.once("setup", () => {
    if (!game.user?.isGM) return;
    L.vaultReady = new Promise((resolve) => { finish = resolve; });
  });
  // Read at "ready" (at "setup" the file browser could not answer yet); this file loads before main.js, so this runs first.
  // The 30 seconds start here, not at setup: a heavy world (Molten's Strahd, 51 to 77 s) can take longer than that to get
  // from setup to ready, and the live check of 2026-12-12 saw a setup-time clock run out before the vault was even asked.
  Hooks.once("ready", () => {
    if (!game.user?.isGM) return;
    const timer = setTimeout(() => { if (state === "loading") state = "off"; finish(); }, 30000);
    L.vaultBoot().catch(tellFailure).finally(() => clearTimeout(timer));
  });
  Hooks.on("updateSetting", (setting) => { if (setting?.key === `${L.ID}.record`) { let v = null; try { v = game.settings.get(L.ID, "record"); } catch { v = null; } otherSaved(v).catch(tellFailure); } });
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/vault-world.js");
