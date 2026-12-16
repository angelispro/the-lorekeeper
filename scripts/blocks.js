globalThis.Lorekeeper ??= {};

// Foundry loads every module script as a classic script in one shared global
// scope, so nothing here may be declared at the top level. The IIFE keeps
// every name local; the only things that leave are put on `Lorekeeper`.
//
// A page's HTML as a flat list of blocks, without a DOM, so the harvest runs
// the same in Foundry and in the test harness. Only what the harvest reads is
// modelled: headings, paragraphs, list items and table rows, each knowing
// whether it sits inside a read-aloud box or a secret block.
(() => {
  const L = globalThis.Lorekeeper;

  const CONTAINERS = new Set(["blockquote", "aside", "section", "div", "article"]);
  const HEADING = /^h([1-6])$/;
  const READ_ALOUD_CLASS = /read-?aloud|boxed|player/i;
  /** A run-in title: a bold italic lead, as the Strahd Reloaded import writes its sub-headings. */
  const RUN_IN = /^\s*(?:<strong>\s*<em>|<em>\s*<strong>)([\s\S]*?)(?:<\/em>\s*<\/strong>|<\/strong>\s*<\/em>)\s*/i;
  /** A paragraph that is nothing but one bold phrase. */
  /** A bold phrase opening a paragraph, when a run-in title follows it. */
  const BOLD_LEAD = /^\s*<strong>([^<]{1,60})<\/strong>\s*/i;
  const BOLD_ONLY = /^\s*<strong>(?:(?!<\/strong>)[\s\S])*<\/strong>\s*$/i;
  const TAG = /<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*?)\/?>/g;

  const attr = (attrs, name) => {
    const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(attrs);
    return m ? (m[2] ?? m[3] ?? "") : "";
  };
  const classesOf = (attrs) => attr(attrs, "class").split(/\s+/).filter(Boolean);

  /** The lines of a cell: one per paragraph or line break, entities read, empties dropped. */
  const cellLines = (raw) => raw.split(/<\/p>|<br\s*\/?>|<\/li>|<\/h\d>/i).map((s) => L.stripTags(s)).filter(Boolean);

  /**
   * @param {string} html
   * @returns {Array<{kind: "heading"|"para"|"item"|"row", level: number|null, text: string, runIn: string|null, readAloud: boolean, secret: boolean, classes: string[]}>}
   */
  L.blocks = (html) => {
    const src = String(html ?? "");
    const out = [];
    const stack = [{ tag: null, readAloud: false, secret: false }];
    const top = () => stack[stack.length - 1];
    let block = null; // { kind, level, raw, classes, readAloud, secret }
    let loose = "";   // text between blocks, outside any block tag
    let row = null;   // { cellIndex, header, raw }

    const emitPara = (raw, classes, ctx) => {
      // A bold lead ahead of a run-in title ("<strong>Roleplaying Information</strong> <strong><em>Resonance.</em></strong> ...")
      // is a heading of its own; the rest of the paragraph is read again without it.
      const lead = BOLD_LEAD.exec(raw);
      if (lead && RUN_IN.test(raw.slice(lead[0].length))) {
        out.push({ kind: "heading", level: 4, text: L.stripTags(lead[1]), runIn: null, readAloud: ctx.readAloud, secret: ctx.secret, classes });
        raw = raw.slice(lead[0].length);
      }
      const text = L.stripTags(raw);
      if (!text) return;
      if (BOLD_ONLY.test(raw) && text.length <= 60) {
        out.push({ kind: "heading", level: 4, text, runIn: null, readAloud: ctx.readAloud, secret: ctx.secret, classes });
        return;
      }
      const m = RUN_IN.exec(raw);
      const runIn = m ? L.stripTags(m[1]).replace(/[.:]\s*$/, "") || null : null;
      const body = m ? L.stripTags(raw.slice(m[0].length)) : text;
      out.push({ kind: "para", level: null, text: runIn ? body : text, runIn, readAloud: ctx.readAloud, secret: ctx.secret, classes });
    };
    const flushLoose = () => {
      if (loose.trim()) emitPara(loose, [], top());
      loose = "";
    };
    const flushBlock = () => {
      if (!block) return;
      const b = block;
      block = null;
      if (b.kind === "heading") {
        const text = L.stripTags(b.raw);
        if (text) out.push({ kind: "heading", level: b.level, text, runIn: null, readAloud: b.readAloud, secret: b.secret, classes: b.classes });
      } else if (b.kind === "item") {
        const text = L.stripTags(b.raw);
        if (text) out.push({ kind: "item", level: null, text, runIn: null, readAloud: b.readAloud, secret: b.secret, classes: b.classes });
      } else emitPara(b.raw, b.classes, b);
    };
    const open = (kind, level, classes) => {
      flushBlock();
      flushLoose();
      const ctx = top();
      block = { kind, level, raw: "", classes, readAloud: ctx.readAloud, secret: ctx.secret };
    };

    let last = 0;
    for (const m of src.matchAll(TAG)) {
      const text = src.slice(last, m.index);
      last = m.index + m[0].length;
      if (row) { if (row.cellIndex === 1) row.raw += text; }
      else if (block) block.raw += text;
      else loose += text;

      const closing = m[0].startsWith("</");
      const tag = m[1].toLowerCase();
      const attrs = m[2] ?? "";
      const h = HEADING.exec(tag);

      if (row) {
        if (!closing && (tag === "td" || tag === "th")) { row.cellIndex += 1; if (tag === "th") row.header = true; }
        else if (closing && tag === "tr") {
          const lines = cellLines(row.raw);
          if (!row.header && lines.length) out.push({ kind: "row", level: null, text: lines.join(": "), runIn: null, readAloud: top().readAloud, secret: top().secret, classes: [] });
          row = null;
        } else if (row.cellIndex === 1 && !(closing && (tag === "td" || tag === "th"))) row.raw += m[0];
        continue;
      }

      if (CONTAINERS.has(tag)) {
        flushBlock();
        flushLoose();
        if (closing) { if (stack.length > 1) stack.pop(); continue; }
        const parent = top();
        const style = attr(attrs, "style");
        const cls = attr(attrs, "class");
        stack.push({
          tag,
          readAloud: parent.readAloud || tag === "blockquote" || tag === "aside" || /font-style\s*:\s*italic/i.test(style) || READ_ALOUD_CLASS.test(cls),
          secret: parent.secret || /\bsecret\b/i.test(cls)
        });
        continue;
      }
      if (tag === "table" || tag === "thead" || tag === "tbody") { flushBlock(); flushLoose(); continue; }
      if (tag === "tr") { if (!closing) { flushBlock(); flushLoose(); row = { cellIndex: 0, header: false, raw: "" }; } continue; }
      if (h) { if (closing) flushBlock(); else open("heading", Number(h[1]), classesOf(attrs)); continue; }
      if (tag === "p") { if (closing) flushBlock(); else open("para", null, classesOf(attrs)); continue; }
      if (tag === "li") { if (closing) flushBlock(); else open("item", null, classesOf(attrs)); continue; }
      if (tag === "ul" || tag === "ol") { flushBlock(); flushLoose(); continue; }
      // An inline tag (strong, em, a, span, br, img) stays with its text.
      if (block) block.raw += m[0];
      else loose += m[0];
    }
    const tail = src.slice(last);
    if (block) block.raw += tail; else loose += tail;
    flushBlock();
    flushLoose();
    return out;
  };
})();

(globalThis.LK_RAN ??= new Set()).add("scripts/blocks.js");
