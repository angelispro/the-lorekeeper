globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// The chat commands, in one table with their roles, and the help card.
// Pure: main.js runs them.
(() => {
  const L = globalThis.Lorekeeper;

  /** Every command: its name after the slash, whether it is the Gamemaster's, and the help key that describes it. */
  L.COMMANDS = Object.freeze([
    { name: "lore", gm: false, help: "LOREKEEPER.Help.lore" },
    { name: "sizeup", gm: false, help: "LOREKEEPER.Help.sizeup" },
    { name: "room", gm: false, help: "LOREKEEPER.Help.room" },
    { name: "ask", gm: false, help: "LOREKEEPER.Help.ask" },
    { name: "dossier", gm: false, help: "LOREKEEPER.Help.dossier" },
    { name: "faces", gm: false, help: "LOREKEEPER.Help.faces" },
    { name: "timeline", gm: false, help: "LOREKEEPER.Help.timeline" },
    { name: "sessions", gm: false, help: "LOREKEEPER.Help.sessions" },
    { name: "web", gm: false, help: "LOREKEEPER.Help.web" },
    { name: "ink", gm: false, help: "LOREKEEPER.Help.ink" },
    { name: "board", gm: false, help: "LOREKEEPER.Help.board" },
    { name: "question", gm: false, help: "LOREKEEPER.Help.question" },
    { name: "backstory", gm: false, help: "LOREKEEPER.Help.backstory" },
    // 0.130.0 (findability): the card on a command, as every window of play already is.
    { name: "card", gm: true, help: "LOREKEEPER.Help.card" },
    { name: "lorekeeper", gm: true, help: "LOREKEEPER.Help.lorekeeper" },
    { name: "recap", gm: true, help: "LOREKEEPER.Help.recap" },
    { name: "whoknows", gm: true, help: "LOREKEEPER.Help.whoknows" },
    { name: "night", gm: true, help: "LOREKEEPER.Help.nightGlance" },
    // 1.10.0: the Dramatis Personae in a window of its own.
    { name: "cast", gm: true, help: "LOREKEEPER.Help.cast" },
    // 1.16.0 (C3): Begin tonight.
    { name: "tonight", gm: true, help: "LOREKEEPER.Help.tonight" },
    // 0.130.0 (findability): /sessionend says it is the recap, timeline and backup, and that End the session is another thing.
    { name: "sessionend", gm: true, help: "LOREKEEPER.Help.sessionendRecap" },
    { name: "rehearse", gm: true, help: "LOREKEEPER.Help.rehearse" },
    { name: "ties", gm: true, help: "LOREKEEPER.Help.tiesDesk" },
    // 0.133.0: the spoiler check.
    { name: "spoilers", gm: true, help: "LOREKEEPER.Help.spoilers" },
    { name: "notes", gm: true, help: "LOREKEEPER.Help.notes" },
    // 0.191.0 (the table's lore kept): a fact said aloud, kept as told; the check of what was told.
    { name: "canon", gm: true, help: "LOREKEEPER.Help.canon" },
    // 1.87.1: dnd5e 6 answers /check itself, so this is /lorecheck; /check still works where the system leaves it.
    { name: "lorecheck", gm: true, help: "LOREKEEPER.Help.check" }
  ]);

  /**
   * "/canon Name: what was said" (0.191.0): a fact the GM said aloud at the table, about the face of that
   * name; with no name, the token selected or targeted. Null with no words.
   */
  L.parseCanon = (text) => {
    const rest = String(text ?? "").replace(/^\/canon\b\s*/i, "").trim();
    if (!rest) return null;
    const m = /^([^:]{1,60}):\s*(.+)$/.exec(rest);
    return m ? { name: m[1].trim(), text: m[2].trim() } : { name: null, text: rest };
  };
  /** The commands a viewer may use. */
  L.commandsFor = (isGM) => L.COMMANDS.filter((c) => isGM || !c.gm);

  /** "/name rest" at the start of a chat line, or null. */
  L.matchCommand = (text) => {
    const m = /^\/([a-z]+)\b\s*(.*)$/i.exec(String(text ?? "").trim());
    if (!m) return null;
    const typed = m[1].toLowerCase(), name = typed === "check" ? "lorecheck" : typed;
    return L.COMMANDS.some((c) => c.name === name) ? { name, rest: m[2].trim() } : null;
  };

  /** What a /sizeup line points at: the hovered or targeted token, this place, or an item by name. */
  L.readTarget = (text) => {
    const m = /^\/sizeup\b\s*(.*)$/i.exec(String(text ?? "").trim());
    const rest = (m?.[1] ?? "").trim();
    if (/^here$/i.test(rest)) return { kind: "place" };
    const item = /^item\s+(.+)$/i.exec(rest);
    if (item) return { kind: "item", name: item[1].trim() };
    return { kind: "token" };
  };

  /** A key binding as the help card names it (0.50.0): "X", "Shift + Q", or that it has none. */
  L.keyLabel = (bindings, display = (code) => code, t = (k) => k) => {
    const b = (bindings ?? []).find((x) => x?.key);
    if (!b?.key) return t("LOREKEEPER.Help.NoKey");
    return [...(b.modifiers ?? []), display(b.key)].join(" + ");
  };

  /** The help card for a viewer: their commands and the keys, as bound (0.50.0; it said X and I whatever the GM chose). */
  L.helpHtml = ({ isGM = false, t = (k) => k, keys = {} } = {}) => {
    const rows = L.commandsFor(isGM).map((c) => `<li><code>/${c.name}</code> ${L.escape(t(c.help))}</li>`);
    const keyRows = [`<li><strong>${L.escape(keys.sizeUp ?? "X")}</strong> ${L.escape(t("LOREKEEPER.Help.KeyX"))}</li>`, `<li><strong>${L.escape(keys.dossier ?? "I")}</strong> ${L.escape(t("LOREKEEPER.Help.KeyD"))}</li>`];
    return `<div class="lk-whisper lk-help"><h4>${L.escape(t("LOREKEEPER.Help.Title"))}</h4><ul>${rows.join("")}</ul><h4>${L.escape(t("LOREKEEPER.Help.Keys"))}</h4><ul>${keyRows.join("")}</ul><p>${L.escape(t(isGM ? "LOREKEEPER.Help.GMNote" : "LOREKEEPER.Help.PlayerNote"))}</p></div>`;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/commands.js");
