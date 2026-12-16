globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The world side of notes.js (0.68.0): the party's characters, the GM's hand on
// feelings and faction standing, the players' notes travelling to the active
// GM by socket (as theories and questions do), and Read my notes.
(() => {
  const L = globalThis.Lorekeeper;
  const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
  const warn = (what, err) => console.warn(`${L.ID} | ${what}`, err);
  const activeGM = () => !!game.user?.isGM && (!game.users?.activeGM || game.users.activeGM.isSelf);
  const stamp = () => L.stampDate?.() ?? { at: new Date().toISOString(), gameDate: null };

  /**
   * The party (found live in Raiders: a summon's sheet, a shared Party actor and an old copy all read as player characters):
   * each player's assigned character; a player with none, the characters they own by name (never one every player owns).
   */
  /**
   * Who wrote a note or a theory, as the table knows them (0.78.0):
   * the player's character, else their user name (the GM's own notes).
   */
  L.authorName = (id) => { const u = game.users?.get?.(id); return u ? (u.character?.name || u.name || "") : ""; };
  L.partyCharacters = () => {
    const out = new Map();
    const add = (a) => { if (a && a.type === "character" && !out.has(a.id)) out.set(a.id, { id: a.id, name: a.name, img: a.img ?? null }); };
    for (const u of game.users?.contents ?? []) {
      if (u.isGM) continue;
      if (u.character) { add(u.character); continue; }
      for (const a of game.actors?.contents ?? []) if (a.type === "character" && (a.ownership?.[u.id] ?? 0) >= 3 && (a.ownership?.default ?? 0) < 3) add(a);
    }
    return [...out.values()];
  };
  /** This player's own characters (the GM has none). */
  L.myCharacterIds = () => (game.user?.isGM ? [] : L.partyCharacters().filter((c) => game.actors?.get?.(c.id)?.isOwner).map((c) => c.id));

  // ---- feelings and standing: the GM's hand ----
  L.feelNow = (key, charId, delta, { note = "", hidden = false } = {}) => {
    if (!game.user?.isGM) return Promise.resolve(false);
    return L.serial(async () => {
      const s = stamp(), before = L.getRecord();
      const next = L.applyFeeling(before, key, charId, { delta, note, hidden, at: s.at, gameDate: s.gameDate, by: "gm" });
      if (next === before) return false;
      await L.saveRecord(next);
      return true;
    });
  };
  const gmChange = (fn) => (game.user?.isGM ? L.serial(async () => { const before = L.getRecord(), next = fn(before); if (next === before) return false; await L.saveRecord(next); return true; }) : Promise.resolve(false));
  L.setFeelingHiddenNow = (key, charId, id, hidden) => gmChange((r) => L.setFeelingHidden(r, key, charId, id, hidden));
  L.removeFeelingLineNow = (key, charId, id) => gmChange((r) => L.removeFeelingLine(r, key, charId, id));
  L.factionStandingNow = (id, delta) => gmChange((r) => { const f = (r.factions ?? []).find((x) => x.id === id); return f ? L.setFactionStanding(r, id, L.factionStanding(f) + delta) : r; });

  // ---- the party's notes ----
  /** A note for the party: the GM writes it; a player's travels to the active GM, who checks they may see what it is about. */
  L.addPartyNoteNow = async (about, text) => {
    const words = String(text ?? "").trim();
    if (!words) return false;
    const s = stamp();
    if (game.user?.isGM) return gmChange((r) => L.addPartyNote(r, { about, text: words, by: game.user.id, at: s.at, gameDate: s.gameDate }));
    // 0.127.0 (review): no GM to keep it, so not "on its way".
    if (L.noGMHere()) return false;
    L.sendToGM({ type: "partyNote", about, text: words.slice(0, 500), at: s.at });
    ui.notifications?.info?.(t("LOREKEEPER.PartyNotes.Sent"));
    return true;
  };
  L.removePartyNoteNow = async (id) => {
    if (game.user?.isGM) return gmChange((r) => L.removePartyNote(r, id, { isGM: true }));
    if (L.noGMHere()) return false;
    L.sendToGM({ type: "partyNoteRemove", id });
    return true;
  };
  L.onNotesSocket = (data, senderId = null) => {
    if (!["partyNote", "partyNoteRemove"].includes(data?.type) || !activeGM() || !L.gmHeard(data, senderId)) return;
    // From the one who sent it, whatever it claims; a rehearsal hands it in directly, with no sender.
    const by = senderId ?? data.by ?? null;
    if (data.type === "partyNoteRemove") { L.serial(async () => { const b = L.getRecord(), n = L.removePartyNote(b, data.id, { by }); if (n !== b) await L.saveRecord(n); }).catch((err) => warn("note", err)); return; }
    if (!L.noteSubjectSeen(L.getRecord(), data.about, { isGM: false, viewerId: by })) return;
    L.serial(async () => {
      const b = L.getRecord(), n = L.addPartyNote(b, { about: data.about, text: String(data.text ?? "").slice(0, 500), by, at: data.at ?? new Date().toISOString(), gameDate: L.stampDate?.()?.gameDate ?? null });
      if (n !== b) await L.saveRecord(n);
    }).catch((err) => warn("note", err));
  };

  // ---- Read my notes ----
  /**
   * Paste or upload session notes (0.68.0), or this week's files (0.69.0, the weekly Note Cat exports and recaps): the
   * names list kept from last time, several files at once, a recording's transcript only when asked. The review proposes each
   * change; only what the GM keeps is written, each change stamped with its own recording's date.
   */
  L.readNotesDialog = async () => {
    if (!game.user?.isGM) return false;
    const { DialogV2 } = foundry.applications.api;
    const esc = (x) => L.escape(x);
    let files = [];
    const got = await DialogV2.wait({
      window: { title: t("LOREKEEPER.ReadNotes.Title"), icon: "fa-solid fa-feather-pointed" }, position: { width: 600 },
      content: `<p class="hint">${esc(t("LOREKEEPER.ReadNotes.Lead"))}</p><textarea name="notes" rows="10" class="lk-rn-input" placeholder="${esc(t("LOREKEEPER.ReadNotes.Placeholder"))}"></textarea>`
        + `<label class="lk-rn-file">${esc(t("LOREKEEPER.ReadNotes.Files"))} <input type="file" name="file" multiple accept=".txt,.md,.markdown,.text,text/plain,text/markdown" /></label>`
        + `<p class="lk-rn-picked lk-muted" hidden></p>`
        + `<label class="lk-rn-hide"><input type="checkbox" name="transcript"${L.setting("notesTranscript") ? " checked" : ""} /> ${esc(t("LOREKEEPER.ReadNotes.Transcript"))}</label>`
        + `<details class="lk-rn-names"><summary>${esc(t("LOREKEEPER.ReadNotes.Names"))}</summary><p class="hint">${esc(t("LOREKEEPER.ReadNotes.NamesHintMore"))}</p><textarea name="names" rows="5" placeholder="NightOwl = Tikk">${esc(L.setting("notesNames") ?? "")}</textarea></details>`,
      buttons: [{ action: "read", label: t("LOREKEEPER.ReadNotes.Read"), icon: "fa-solid fa-magnifying-glass", default: true,
        callback: (ev, button) => ({ text: button.form.elements.notes.value, transcript: !!button.form.elements.transcript.checked, names: button.form.elements.names.value }) },
        { action: "cancel", label: t("LOREKEEPER.Preview.Cancel") }],
      render: (event, dialog) => {
        const el = dialog.element ?? dialog;
        const input = el?.querySelector?.('input[name="file"]');
        input?.addEventListener("change", async () => {
          files = [];
          for (const f of input.files ?? []) { try { files.push({ name: f.name, text: await f.text() }); } catch (err) { warn("notes file", err); } }
          const shown = el.querySelector(".lk-rn-picked");
          if (shown) { shown.hidden = !files.length; shown.textContent = t("LOREKEEPER.ReadNotes.Picked", { names: files.map((f) => f.name).join(", ") }); }
        });
      },
      rejectClose: false
    });
    if (!got || typeof got !== "object") return false;
    if (!!got.transcript !== !!L.setting("notesTranscript")) { try { await game.settings.set(L.ID, "notesTranscript", !!got.transcript); } catch (err) { warn("transcript tick", err); } }
    if (String(got.names ?? "") !== String(L.setting("notesNames") ?? "")) { try { await game.settings.set(L.ID, "notesNames", String(got.names ?? "")); } catch (err) { warn("names", err); } }
    // A campaign's whole notes file is one source a session (0.70.0).
    const sources = [...files.flatMap((f) => L.readNoteFiles(f.text, { name: f.name, transcript: got.transcript })),
      ...(String(got.text ?? "").trim() ? L.readNoteFiles(got.text, { name: t("LOREKEEPER.ReadNotes.Pasted"), transcript: got.transcript }) : [])];
    if (!sources.length) return false;
    // Oldest first, so the changes run in the order they happened.
    sources.sort((a, b) => String(a.at ?? "9").localeCompare(String(b.at ?? "9")));
    const rec = L.getRecord();
    const faces = Object.entries(rec.subjects ?? {}).filter(([, e]) => !e.extra).map(([key, e]) => ({ key, names: [e.mask?.realName || e.name, e.mask?.masked ? e.name : null, ...(e.aliases ?? [])].filter(Boolean),
      met: e.met?.count ?? 0, notesMet: L.notesMetOf(e) }));
    const party = L.partyCharacters();
    const characters = party.map((c) => ({ id: c.id, names: [c.name] }));
    const out = L.readNotes(sources, { faces, characters, aliases: L.parseNameList(got.names, { faces, characters }), written: L.notesWritten(rec), earlier: L.notesEarlier(rec), applied: L.notesApplied(rec) });
    const before = out.sources.map((x) => L.notesReadBefore(rec, x));
    // A file read before comes in with nothing ticked (1.19.0): the GM ticks what is new.
    L.untickReadBefore(out, before);
    if (!out.proposals.length && !out.meetings.length && !out.lines.length && !out.heard.length) { ui.notifications?.info?.(t(before.some(Boolean) ? "LOREKEEPER.ReadNotes.NothingNew" : "LOREKEEPER.ReadNotes.NoneFound")); return false; }
    const faceName = (k) => { const e = rec.subjects[k]; return e ? (e.mask?.realName || e.name) : k; };
    const charName = (id) => party.find((c) => c.id === id)?.name ?? id;
    // The recording's own date (found live: the session words read every date past the last known session as that session).
    const sourceLine = (i) => { const x = out.sources[i]; if (!x) return ""; const when = x.at ? new Date(x.at).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }) : ""; return [x.label, when].filter(Boolean).join(", ") + (before[i] ? ` (${t("LOREKEEPER.ReadNotes.ReadBefore")})` : ""); };
    const kept = await DialogV2.wait({
      window: { title: out.meetings.length ? t("LOREKEEPER.ReadNotes.ReviewTitleMet", { n: out.proposals.length, m: out.meetings.length }) : t("LOREKEEPER.ReadNotes.ReviewTitle", { n: out.proposals.length }), icon: "fa-solid fa-feather-pointed" }, position: { width: 920 },
      content: (before.some(Boolean) ? `<p class="hint lk-rn-before">${esc(t("LOREKEEPER.ReadNotes.ReadBeforeLead", { names: out.sources.filter((_, i) => before[i]).map((x) => x.label).filter(Boolean).join(", ") }))}</p>` : "")
        + L.readNotesReviewHtml(out, { faceName, charName, sourceLine, whoNames: [...characters.flatMap((c) => c.names), ...faces.map((f) => f.names[0]).filter(Boolean)].sort((a, b) => a.localeCompare(b)), feelingWord: (k, c) => ["hostile", "wary", "neutral", "warm", "devoted"][L.feelingOf(rec.subjects[k], c) + 2], t }),
      buttons: [{ action: "apply", label: t("LOREKEEPER.ReadNotes.Apply"), icon: "fa-solid fa-check", default: true, callback: (ev, button) => { const read = (n) => button.form.elements[n] ?? null; return { feelings: L.keptProposals(out, read), meetings: L.keptMeetings(out, read), lines: L.keptLines(out, read), heard: L.keptHeard(out, read) }; } },
        { action: "cancel", label: t("LOREKEEPER.Preview.Cancel") }],
      // The bulk ticks (0.76.0).
      render: (event, dialog) => {
        const el = dialog.element ?? dialog;
        el?.querySelectorAll?.("[data-rn-bulk]")?.forEach((b) => b.addEventListener("click", (ev) => { ev.preventDefault(); L.readNotesBulk(el, b); }));
        // Who an unplaced word is (1.19.0): picked from the list, it goes in Names in my notes at once.
        el?.querySelectorAll?.("input[data-rn-name]")?.forEach((input) => input.addEventListener("change", async () => {
          const who = input.value.trim(), word = input.dataset.rnName;
          if (!who) return;
          try {
            await game.settings.set(L.ID, "notesNames", L.addNameLine(L.setting("notesNames") ?? "", word, who));
            input.classList.add("saved");
            ui.notifications?.info?.(t("LOREKEEPER.ReadNotes.NameSaved", { word, who }));
          } catch (err) { warn("name line", err); }
        }));
      },
      rejectClose: false
    });
    if (!kept || !Array.isArray(kept.feelings)) return false;
    const s = stamp();
    const done = await L.serial(async () => {
      // Meetings first, so a face met for the first time has its meeting before the change it brings.
      // A face first met in the notes is masked as play would mask it (0.73.0): its token hides its name, or it is flagged.
      let base = L.getRecord();
      for (const x of kept.meetings) base = L.maskForMeeting?.(base, { key: x.key }, { how: "notes", scene: null, at: x.at }) ?? base;
      const m = L.applyNoteMeetings(base, kept.meetings, { line: (x) => L.meetingLine(x, t) });
      // Then what happened (0.74.0): a face's lines to its What befell, every line to its session's record.
      const b0 = L.applyNoteLines(m.record, kept.lines);
      const h = L.applyHeardDeeds(b0.record, kept.heard ?? []);
      const b = { ...b0, record: h.record, heard: h.applied };
      const r = L.applyNoteProposals(b.record, kept.feelings, { at: s.at, gameDate: s.gameDate, by: "gm", characters: party });
      const next = L.markNotesRead(r.record, out.sources, { at: s.at });
      if (next !== L.getRecord()) await L.saveRecord(next);
      // A face now met is on The Lore's pages.
      for (const key of new Set([...m.keys, ...b.keys])) { try { await L.syncSubject(next, key); } catch (err) { warn("notes page", err); } }
      return { feelings: r.applied, meetings: m.applied, lines: b.applied, heard: b.heard };
    });
    ui.notifications?.info?.(done.heard ? t("LOREKEEPER.ReadNotes.DoneDeeds", { n: done.feelings, m: done.meetings, b: done.lines, d: done.heard }) : done.lines ? t("LOREKEEPER.ReadNotes.DoneLines", { n: done.feelings, m: done.meetings, b: done.lines }) : done.meetings ? t("LOREKEEPER.ReadNotes.DoneMet", { n: done.feelings, m: done.meetings }) : t("LOREKEEPER.ReadNotes.Done", { n: done.feelings }));
    L.refreshSessions?.();
    return done.feelings + done.meetings + done.lines;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/notes-world.js");
