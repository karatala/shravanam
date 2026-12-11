import { DataError } from "../data/model";

/** A small, bounded HTML reader for site parsers. It reads static markup only and never runs page code. */
export type HtmlNode = { tag: string; attrs: Record<string, string>; children: (HtmlNode | string)[]; parent: HtmlNode | null };
export const maxHtmlLength = 4 * 1024 * 1024;
const maxNodes = 200000;
const voidTags = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const rawTags = new Set(["script", "style", "textarea", "title"]);
// A new element of these kinds closes an open paragraph, as browsers do.
const closesParagraph = new Set("address article aside blockquote div dl fieldset footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table ul".split(" "));
const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", laquo: "«", raquo: "»", ndash: "–", mdash: "—", hellip: "…", copy: "©", reg: "®", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bdquo: "„", middot: "·", times: "×" };

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]{2,8});/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      if (!(code > 0 && code <= 0x10ffff) || code >= 0xd800 && code <= 0xdfff) return whole;
      return code < 0x10000 ? String.fromCharCode(code) : String.fromCharCode(0xd800 + ((code - 0x10000) >> 10), 0xdc00 + ((code - 0x10000) & 0x3ff));
    }
    const decoded = entities[name.toLowerCase()];
    return decoded === undefined ? whole : decoded;
  });
}

function parseAttributes(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const pattern = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source))) {
    const name = match[1].toLowerCase();
    if (!(name in attrs)) attrs[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attrs;
}

/** xml: true reads feeds: no void or raw-text tags, no implied paragraph ends, CDATA as text. */
export function parseHtml(source: string, options: { xml?: boolean } = {}): HtmlNode {
  const xml = !!options.xml;
  if (typeof source !== "string") throw new DataError("format");
  if (source.length > maxHtmlLength) throw new DataError("size");
  const root: HtmlNode = { tag: "#root", attrs: {}, children: [], parent: null };
  const lower = source.toLowerCase();
  let current = root, idx = 0, count = 0;
  const append = (node: HtmlNode | string) => { if (++count > maxNodes) throw new DataError("size"); current.children.push(node); };
  const close = (tag: string) => {
    for (let node: HtmlNode | null = current; node && node !== root; node = node.parent) if (node.tag === tag) { current = node.parent!; return; }
  };
  while (idx < source.length) {
    const open = source.indexOf("<", idx);
    if (open < 0) { append(decodeEntities(source.slice(idx))); break; }
    if (open > idx) append(decodeEntities(source.slice(idx, open)));
    if (source.startsWith("<!--", open)) { const end = source.indexOf("-->", open + 4); idx = end < 0 ? source.length : end + 3; continue; }
    if (source.startsWith("<![CDATA[", open)) { const end = source.indexOf("]]>", open + 9); append(source.slice(open + 9, end < 0 ? source.length : end)); idx = end < 0 ? source.length : end + 3; continue; }
    if (source[open + 1] === "!" || source[open + 1] === "?") { const end = source.indexOf(">", open); idx = end < 0 ? source.length : end + 1; continue; }
    const head = /^<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)/.exec(source.slice(open, open + 80));
    let end = head ? open + head[0].length : -1, quote = "";
    for (; head && end < source.length; end++) {
      const char = source[end];
      if (quote) { if (char === quote) quote = ""; }
      else if (char === "\"" || char === "'") quote = char;
      else if (char === ">") break;
    }
    if (!head || end >= source.length) { append("<"); idx = open + 1; continue; }
    const tagMatch = [source.slice(open, end + 1), head[1], head[2], source.slice(open + head[0].length, end)];
    idx = end + 1;
    const tag = tagMatch[2].toLowerCase();
    if (tagMatch[1]) { close(tag); continue; }
    if (!xml && (tag === "p" || closesParagraph.has(tag))) close("p");
    if (!xml && tag === "li") close("li");
    const node: HtmlNode = { tag, attrs: parseAttributes(tagMatch[3]), children: [], parent: current };
    append(node);
    if (!xml && voidTags.has(tag) || /\/\s*$/.test(tagMatch[3])) continue;
    if (!xml && rawTags.has(tag)) {
      const end = lower.indexOf("</" + tag, idx);
      const text = source.slice(idx, end < 0 ? source.length : end);
      node.children.push(tag === "script" || tag === "style" ? text : decodeEntities(text));
      const after = end < 0 ? -1 : source.indexOf(">", end);
      idx = after < 0 ? source.length : after + 1;
      continue;
    }
    current = node;
  }
  return root;
}

export function textOf(node: HtmlNode | string): string {
  if (typeof node === "string") return node;
  if (node.tag === "script" || node.tag === "style") return "";
  let result = "";
  for (const child of node.children) result += typeof child === "string" ? child : child.tag === "br" ? "\n" : textOf(child);
  return result;
}
export const cleanText = (value: string) => value.replace(/[ \t\r\f\v ]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();

type AttributeTest = { name: string; operator: "" | "=" | "^=" | "$=" | "*=" | "~="; value: string };
type Compound = { tag: string | null; id: string | null; classes: string[]; attrs: AttributeTest[] };
type Step = { compound: Compound; combinator: " " | ">" };
const selectorCache = new Map<string, Step[][]>();

export function parseSelector(selector: string): Step[][] {
  const cached = selectorCache.get(selector);
  if (cached) return cached;
  if (typeof selector !== "string" || !selector.trim() || selector.length > 512) throw new DataError("format");
  const groups: Step[][] = [];
  let steps: Step[] = [], idx = 0, combinator: " " | ">" = " ", compound: Compound | null = null;
  const name = () => { const match = /^[a-zA-Z0-9_-]+/.exec(selector.slice(idx)); if (!match) throw new DataError("format"); idx += match[0].length; return match[0]; };
  const finish = () => { if (compound) { steps.push({ compound, combinator }); compound = null; combinator = " "; } };
  const current = () => compound ?? (compound = { tag: null, id: null, classes: [], attrs: [] });
  while (idx < selector.length) {
    const char = selector[idx];
    if (/\s/.test(char)) { finish(); idx++; continue; }
    if (char === ">") { finish(); if (!steps.length) throw new DataError("format"); combinator = ">"; idx++; continue; }
    if (char === ",") { finish(); if (!steps.length) throw new DataError("format"); groups.push(steps); steps = []; combinator = " "; idx++; continue; }
    if (char === "#") { idx++; current().id = name(); continue; }
    if (char === ".") { idx++; current().classes.push(name()); continue; }
    if (char === "*") { idx++; current(); continue; }
    if (char === "[") {
      const match = /^\[\s*([a-zA-Z_:][a-zA-Z0-9_:.-]*)\s*(?:([\^$*~]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\s\]"']+))\s*)?\]/.exec(selector.slice(idx));
      if (!match) throw new DataError("format");
      current().attrs.push({ name: match[1].toLowerCase(), operator: (match[2] ?? "") as AttributeTest["operator"], value: match[3] ?? match[4] ?? match[5] ?? "" });
      idx += match[0].length; continue;
    }
    if (/[a-zA-Z]/.test(char)) { if (compound) throw new DataError("format"); current().tag = name().toLowerCase(); continue; }
    throw new DataError("format");
  }
  finish();
  if (!steps.length || combinator === ">") throw new DataError("format");
  groups.push(steps);
  if (selectorCache.size > 256) selectorCache.clear();
  selectorCache.set(selector, groups);
  return groups;
}

function matchesCompound(node: HtmlNode, compound: Compound) {
  if (compound.tag && node.tag !== compound.tag) return false;
  if (compound.id && node.attrs.id !== compound.id) return false;
  if (compound.classes.length) { const classes = (node.attrs.class ?? "").split(/\s+/); if (!compound.classes.every(item => classes.includes(item))) return false; }
  for (const test of compound.attrs) {
    const value = node.attrs[test.name];
    if (value === undefined) return false;
    if (test.operator === "=" && value !== test.value) return false;
    if (test.operator === "^=" && !value.startsWith(test.value)) return false;
    if (test.operator === "$=" && !value.endsWith(test.value)) return false;
    if (test.operator === "*=" && !value.includes(test.value)) return false;
    if (test.operator === "~=" && !value.split(/\s+/).includes(test.value)) return false;
  }
  return true;
}
function matchesSteps(node: HtmlNode, steps: Step[], position: number): boolean {
  if (!matchesCompound(node, steps[position].compound)) return false;
  if (position === 0) return true;
  const combinator = steps[position].combinator;
  for (let parent = node.parent; parent && parent.tag !== "#root"; parent = parent.parent) {
    if (matchesSteps(parent, steps, position - 1)) return true;
    if (combinator === ">") return false;
  }
  return false;
}
function walk(node: HtmlNode, visit: (node: HtmlNode) => boolean | void) {
  const stack: HtmlNode[] = [node];
  while (stack.length) {
    const item = stack.pop()!;
    if (item !== node && visit(item) === true) return;
    for (let idx = item.children.length - 1; idx >= 0; idx--) { const child = item.children[idx]; if (typeof child !== "string") stack.push(child); }
  }
}
/** Elements in document order. Only descendants of scope are matched. */
export function selectAll(scope: HtmlNode, selector: string, limit = 10000): HtmlNode[] {
  const groups = parseSelector(selector), result: HtmlNode[] = [];
  walk(scope, node => {
    if (groups.some(steps => matchesSteps(node, steps, steps.length - 1))) result.push(node);
    return result.length >= limit;
  });
  return result;
}
export const selectFirst = (scope: HtmlNode, selector: string) => selectAll(scope, selector, 1)[0] ?? null;
