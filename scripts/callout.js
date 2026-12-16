globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// Call it out: a player posts what their character read to the whole table.
(() => {
  const L = globalThis.Lorekeeper;
  const esc = (s) => L.escape(s);
  const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "'", "&nbsp;": " ", "&ldquo;": "“", "&rdquo;": "”" };
  const decode = (s) => String(s ?? "").replace(/&(amp|lt|gt|quot|#39|nbsp|ldquo|rdquo);/g, (m) => ENTITIES[m] ?? m);
  const text = (html) => decode(String(html ?? "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

  /** The lines of a whisper card worth calling out: the glimpse line, each band as "Name, the Band: text", the fight and social lines; the opener and the page link left out. */
  L.callOutText = (card) => {
    const body = String(card?.content ?? "").replace(/<p class="lk-link">[\s\S]*?<\/p>/g, "");
    const out = [];
    let heading = "";
    for (const m of body.matchAll(/<(p|h4)\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
      const cls = /class="([^"]*)"/.exec(m[2])?.[1] ?? "";
      const inner = text(m[3]);
      if (!inner) continue;
      if (m[1] === "h4") { heading = inner; continue; }
      if (cls.includes("lk-opener")) continue;
      out.push(heading && !cls.includes("lk-fight") && !cls.includes("lk-glimpse") ? `${heading}: ${inner}` : inner);
    }
    return out;
  };

  /** A glimpse or reveal card, whispered to this user (or any card for the GM), not yet called out, with something learned on it: a tier's heading or a read's lines, never a bare intro (0.48.0). */
  L.callOutAllowed = (card, { userId, isGM = false } = {}) => {
    const f = card?.flags?.[L.ID] ?? {};
    if ((!f.glimpse && !f.reveal) || f.calledOut) return false;
    if (!/<h4\b|class="lk-fight"|class="lk-note"/.test(String(card?.content ?? ""))) return false;
    const whisper = Array.isArray(card.whisper) ? card.whisper : [];
    return isGM || whisper.includes(userId);
  };

  L.callOutHtml = ({ name, lines = [], t = (k) => k } = {}) => `<div class="lk-callout"><p class="lk-callout-lead">${esc(t("LOREKEEPER.CallOut.Line", { name }))}</p><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></div>`;

  /** Post the card's lines to the table as the user's character, and mark the card called out. */
  L.callOut = async (message) => {
    const isGM = !!game.user?.isGM;
    if (!L.callOutAllowed(message, { userId: game.user?.id, isGM })) return null;
    const lines = L.callOutText(message);
    if (!lines.length) return null;
    const character = game.user?.character ?? (game.actors?.contents ?? []).find((a) => a.type === "character" && a.isOwner) ?? null;
    const name = character?.name ?? game.user?.name ?? "";
    const tokenDoc = character ? (globalThis.canvas?.scene?.tokens?.contents ?? []).find((tk) => tk.actorId === character.id) ?? null : null;
    const speaker = character ? { ...(tokenDoc ? ChatMessage.getSpeaker({ token: tokenDoc }) : ChatMessage.getSpeaker({ actor: character })), alias: name } : { alias: name };
    const t = (key, data) => (data ? game.i18n.format(key, data) : game.i18n.localize(key));
    const posted = await ChatMessage.create({ content: L.callOutHtml({ name, lines, t }), speaker, flags: { [L.ID]: { callout: true, of: message.id } } });
    // Called out aloud, a private tier is the party's now: share it, so The Lore agrees with the table (0.47.1).
    const r = message?.flags?.[L.ID]?.reveal;
    if (r?.privateTo && r.key && (isGM || r.privateTo === game.user?.id)) { try { await L.shareNow?.(r.key, r.privateTo); } catch (err) { console.warn(`${L.ID} | call out share`, err); } }
    try { if (message.isAuthor || isGM) await message.update({ [`flags.${L.ID}.calledOut`]: true }); else L.sendCalledOut(message.id); } catch (err) { console.warn(`${L.ID} | call out`, err); }
    return posted;
  };
  /** The GM's client marks a card called out on a player's behalf (players cannot update the GM's card). */
  /**
   * The card's "called out" mark goes to the GM, who alone may change it; with no GM on it waits in this browser and goes when one
   * logs in (0.130.0, the review's open end: it was lost).
   */
  const waiting = new Set();
  const marked = (id) => !!game.messages?.get?.(id)?.flags?.[L.ID]?.calledOut;
  L.sendCalledOut = (messageId) => {
    if (!game.users?.activeGM) { waiting.add(messageId); return false; }
    game.socket.emit(`module.${L.ID}`, { type: "calledOut", messageId });
    return true;
  };
  L.calledOutWaiting = () => [...waiting];
  /** Sent again until the card shows the mark: a GM just connected may still be loading, and hears nothing until it is ready (found live). */
  L.flushCalledOut = () => { for (const id of [...waiting]) { if (marked(id)) waiting.delete(id); else L.sendCalledOut(id); } };
  /**
   * Everything else a player sends the GM to keep (0.175.0, audit: a theory, hunch, share, string, mark, note or question sent while the
   * GM's screen was still loading was lost, though the player was told it was pinned): each carries an id and waits here until the lead
   * GM says it was heard, and goes again when a GM says it is ready. The GM keeps each id once, so a resend is never kept twice.
   */
  const outbox = new Map();
  const emitNow = (data) => { try { game.socket?.emit?.(`module.${L.ID}`, data); } catch (err) { console.warn(`${L.ID} | send`, err); } };
  L.sendToGM = (data) => {
    const sent = { ...data, lkId: data?.lkId ?? `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}` };
    if (!game.user?.isGM) outbox.set(sent.lkId, sent);
    emitNow(sent);
    return sent.lkId;
  };
  L.gmWaiting = () => [...outbox.values()];
  L.flushToGM = () => { for (const data of [...outbox.values()]) emitNow(data); };
  const heard = new Set();
  /** On the lead GM: true the first time a player's write is heard (and says so to its sender), false for a resend already kept. */
  L.gmHeard = (data, senderId = null) => {
    const id = data?.lkId;
    if (!id) return true;
    if (senderId) emitNow({ type: "gmHeard", lkId: id, to: senderId });
    if (heard.has(id)) return false;
    heard.add(id);
    return true;
  };
  Hooks.on?.("updateChatMessage", (message) => { if (waiting.has(message?.id) && marked(message.id)) waiting.delete(message.id); });
  Hooks.once?.("ready", () => { if (game.user?.isGM) setTimeout(() => { try { game.socket.emit(`module.${L.ID}`, { type: "gmReady" }); } catch (err) { console.warn(`${L.ID} | call out`, err); } }, 1000); });
  Hooks.on?.("userConnected", (user, connected) => {
    if (!connected || !user?.isGM || game.user?.isGM || (!waiting.size && !outbox.size)) return;
    for (const wait of [3000, 15000, 45000, 90000]) setTimeout(() => { if (waiting.size) L.flushCalledOut(); if (outbox.size) L.flushToGM(); }, wait);
  });
  /**
   * Messages only a Gamemaster's screen ever sends (1.74.0): opening a page, the map's moments and pulses, a GM's tap on a card,
   * and the GM's "ready" and "heard". From anyone else they are dropped, going by the sender id Foundry's server gives. Pure but for game.users.
   */
  L.GM_SENT = Object.freeze(["show", "moment", "pulse", "gmPick", "gmReady", "gmHeard", "researchRoll", "trackedNote"]);
  L.heardFrom = (data, senderId = null) => !L.GM_SENT.includes(data?.type) || !!game.users?.get?.(senderId)?.isGM;
  L.onCallOutSocket = (data, senderId = null) => {
    // A GM whose client has finished loading says so (0.131.0, found live: timers in a background tab can wait too long); what waits goes now.
    if (data?.type === "gmReady") { if (!game.user?.isGM && waiting.size) L.flushCalledOut(); if (!game.user?.isGM && outbox.size) L.flushToGM(); return; }
    if (data?.type === "gmHeard") { if (data.to === game.user?.id) outbox.delete(data.lkId); return; }
    if (data?.type !== "calledOut" || !game.user?.isGM || (game.users?.activeGM && !game.users.activeGM.isSelf)) return;
    // Only a whisper's own reader may call it out (1.74.0).
    const called = game.messages?.get?.(data.messageId);
    if (!called?.flags?.[L.ID] || !(called.whisper ?? []).includes(senderId)) return;
    called.update?.({ [`flags.${L.ID}.calledOut`]: true }).catch?.((err) => console.warn(`${L.ID} | call out`, err));
  };

  /** The button on a whisper card. */
  L.decorateCallOut = (message, html) => {
    if (!L.callOutAllowed(message, { userId: game.user?.id, isGM: !!game.user?.isGM })) return;
    const el = html instanceof HTMLElement ? html : html?.[0];
    if (!el || el.querySelector(".lk-callout-button")) return;
    const button = globalThis.document.createElement("button");
    button.type = "button";
    button.className = "lk-callout-button";
    button.innerHTML = `<i class="fa-solid fa-bullhorn"></i> ${L.escape(game.i18n.localize("LOREKEEPER.CallOut.Button"))}`;
    button.addEventListener("click", async () => { button.disabled = true; await L.callOut(message); button.remove(); });
    (el.querySelector(".message-content") ?? el).appendChild(button);
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/callout.js");
