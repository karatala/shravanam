/**
 * Browser page modes. The person turns them on for one website in the Browser page settings; the choice is kept for that site.
 * Desktop mode asks the site for its PC version (desktop user agent and a wide page). Reading mode shows the main text of the page
 * in one simple readable column. Both are plain page scripts: they need no app bridge and run only in the website page.
 */
export type PageMode = "desktop" | "reader";
export const pageModes: readonly PageMode[] = ["desktop", "reader"];
/** At most this many sites keep each mode. */
export const pageModeHostLimit = 500;

/** The site key of an address: its host name in lower case without "www.", so www.audioveda.ru and audioveda.ru share one choice. */
export function pageModeHost(address: string): string | undefined {
  try {
    const url = new URL(address);
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    return host || undefined;
  } catch { return undefined; }
}

export function validPageModeHosts(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= pageModeHostLimit && value.every(host => typeof host === "string" && host.length > 0 && host.length <= 253 && /^[a-z0-9.-]+$|^\[[0-9a-f:.]+\]$/.test(host));
}

/** Adds or removes one site and keeps the newest choice first. */
export function nextPageModeHosts(hosts: readonly string[], host: string, enabled: boolean): string[] {
  const others = hosts.filter(entry => entry !== host);
  return (enabled ? [host, ...others] : others).slice(0, pageModeHostLimit);
}

/**
 * Runs inside the website page. With on=true it shows a reading view of the main text above the hidden page; with on=false it
 * removes that view. Audio and video elements of the page move into the reading view and move back, so playback continues.
 * A player frame (an iframe whose id, class, name, title or address has "player" or "audio", as on audioveda.ru) cannot move
 * without a reload, so it stays in place, visible and fixed at the bottom of the screen.
 * It waits for the page load when the page is still loading. The function must not use anything outside its own body.
 */
function shravanamReaderMode(on: boolean): string {
  const doc = document, viewId = "shravanam-reader", styleId = "shravanam-reader-style", pageClass = "shravanam-reader-on", pathMark = "data-shravanam-reader-path", playerMark = "data-shravanam-reader-player";
  const state: any = (window as any).__shravanamReader ?? ((window as any).__shravanamReader = { marks: [], viewport: null });
  const restore = () => {
    const view = doc.getElementById(viewId);
    for (const [media, mark] of state.marks) if (mark.parentNode) mark.parentNode.replaceChild(media, mark);
    state.marks = [];
    view?.remove();
    doc.getElementById(styleId)?.remove();
    doc.documentElement.classList.remove(pageClass);
    for (const marked of Array.from(doc.querySelectorAll(`[${pathMark}],[${playerMark}]`))) { marked.removeAttribute(pathMark); marked.removeAttribute(playerMark); }
    const meta = doc.querySelector('meta[name="viewport"]');
    if (meta && state.viewport !== null) { if (state.viewport === "") meta.remove(); else meta.setAttribute("content", state.viewport); }
    state.viewport = null;
  };
  const current = doc.getElementById(viewId);
  if (on && current && current.dataset.url === location.href) return "on";
  restore();
  if (!on) return "off";
  if (doc.readyState !== "complete" || !doc.body) { addEventListener("load", () => shravanamReaderMode(true), { once: true }); return "wait"; }
  const skip = "script,style,noscript,template,iframe,object,embed,form,button,input,select,textarea,nav,aside,footer,header,svg,canvas,dialog,[role=navigation],[role=banner],[role=contentinfo],[role=dialog],[aria-hidden=true],[hidden]";
  const inline = new Set(["A", "B", "I", "EM", "STRONG", "SPAN", "BR", "CODE", "SMALL", "SUP", "SUB", "MARK", "U", "S", "Q", "ABBR", "TIME", "FONT"]);
  const scores = new Map<Element, number>();
  for (const block of Array.from(doc.body.querySelectorAll("p,pre,blockquote,li,td,dd,div,section,article,main"))) {
    if (block.closest(skip)) continue;
    let length = 0;
    for (const child of Array.from(block.childNodes)) {
      if (child.nodeType === 3) length += (child.textContent ?? "").trim().length;
      else if (child.nodeType === 1 && inline.has((child as Element).tagName)) length += (child.textContent ?? "").trim().length;
    }
    if (length < 25) continue;
    const linked = Array.from(block.querySelectorAll("a")).reduce((sum, link) => sum + (link.textContent ?? "").trim().length, 0);
    if (linked > length * 0.6) continue;
    const score = length + 20 * ((block.textContent ?? "").split(/[,.;:!?،。]/).length - 1);
    scores.set(block, (scores.get(block) ?? 0) + score);
    const parent = block.parentElement, grandparent = parent?.parentElement;
    if (parent && parent !== doc.body) scores.set(parent, (scores.get(parent) ?? 0) + score);
    if (grandparent && grandparent !== doc.body) scores.set(grandparent, (scores.get(grandparent) ?? 0) + score / 2);
  }
  let best: Element = doc.querySelector("article,main,[role=main]") ?? doc.body, bestScore = 0;
  for (const [element, score] of scores) if (score > bestScore) { best = element; bestScore = score; }
  if ((best.textContent ?? "").trim().length < 200) best = doc.querySelector("article,main,[role=main]") ?? doc.body;
  const content = best.cloneNode(true) as Element;
  for (const removed of Array.from(content.querySelectorAll(skip + ",audio,video,link,meta"))) removed.remove();
  for (const element of [content, ...Array.from(content.querySelectorAll("*"))]) {
    for (const attribute of Array.from(element.attributes)) if (/^(on|style$|class$|id$|width$|height$|align$|bgcolor$|color$|face$|size$)/i.test(attribute.name)) element.removeAttribute(attribute.name);
    if (element.tagName === "IMG") { const lazy = element.getAttribute("data-src") ?? element.getAttribute("data-original"); if (lazy && !element.getAttribute("src")) element.setAttribute("src", lazy); element.setAttribute("loading", "lazy"); }
  }
  const view = doc.createElement("div");
  view.id = viewId; view.dataset.url = location.href;
  const title = (doc.querySelector("h1")?.textContent ?? "").trim() || doc.title.trim();
  if (title && !content.querySelector("h1")) { const heading = doc.createElement("h1"); heading.textContent = title; view.append(heading); }
  for (const media of Array.from(doc.querySelectorAll("audio,video")) as HTMLMediaElement[]) {
    if (!media.currentSrc && !media.getAttribute("src") && !media.querySelector("source[src]")) continue;
    const mark = doc.createComment("shravanam-reader-media");
    media.parentNode?.replaceChild(mark, media);
    state.marks.push([media, mark]);
    media.controls = true;
    view.append(media);
  }
  view.append(...Array.from(content.childNodes));
  let playerHeight = 0;
  for (const frame of Array.from(doc.querySelectorAll("iframe"))) {
    if (!/player|audio/i.test(`${frame.id} ${frame.className} ${frame.name} ${frame.title} ${frame.getAttribute("src") ?? ""}`)) continue;
    playerHeight = Math.max(playerHeight, frame.offsetHeight);
    frame.setAttribute(playerMark, "");
    for (let parent = frame.parentElement; parent && parent !== doc.body; parent = parent.parentElement) parent.setAttribute(pathMark, "");
  }
  if (playerHeight) view.style.paddingBottom = `${playerHeight + 16}px`;
  const style = doc.createElement("style");
  style.id = styleId;
  style.textContent = `html.${pageClass},html.${pageClass} body{background:#000!important;margin:0!important;padding:0!important;overflow:auto!important;height:auto!important}`
    + `html.${pageClass} body>*:not(#${viewId}):not([${pathMark}]):not([${playerMark}]),html.${pageClass} [${pathMark}]>*:not([${pathMark}]):not([${playerMark}]){display:none!important}`
    + `html.${pageClass} [${pathMark}]{display:block!important;margin:0!important;padding:0!important;border:0!important;height:0!important;min-height:0!important;overflow:visible!important;background:none!important;position:static!important;transform:none!important;filter:none!important}`
    + `html.${pageClass} [${playerMark}]{display:block!important;visibility:visible!important;position:fixed!important;left:0!important;right:0!important;bottom:0!important;width:100%!important;max-width:none!important;margin:0!important;z-index:2147483647!important}`
    + `#${viewId}{all:initial;display:block;box-sizing:border-box;max-width:42em;margin:0 auto;padding:16px 16px 64px;background:#000;color:#e6e1d8;font:18px/1.65 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow-wrap:anywhere;text-align:start}`
    + `#${viewId} *{box-sizing:border-box;max-width:100%;color:inherit;background:transparent;font-family:inherit;font-size:inherit;line-height:inherit;text-align:start;position:static;float:none}`
    + `#${viewId} h1{font-size:1.5em;line-height:1.3;margin:.6em 0}#${viewId} h2{font-size:1.3em;line-height:1.3}#${viewId} h3{font-size:1.15em}`
    + `#${viewId} a{color:#c4abe8}#${viewId} img,#${viewId} video{height:auto;display:block;margin:12px auto}#${viewId} audio{display:block;width:100%;margin:12px 0}`
    + `#${viewId} pre{white-space:pre-wrap}#${viewId} table{display:block;overflow-x:auto}#${viewId} blockquote{margin:0 0 0 12px;padding-left:12px;color:#aaa69d}`;
  (doc.head ?? doc.documentElement).append(style);
  let meta = doc.querySelector('meta[name="viewport"]');
  state.viewport = meta?.getAttribute("content") ?? "";
  if (!meta) { meta = doc.createElement("meta"); meta.setAttribute("name", "viewport"); (doc.head ?? doc.documentElement).append(meta); }
  meta.setAttribute("content", "width=device-width, initial-scale=1");
  doc.documentElement.classList.add(pageClass);
  doc.body.append(view);
  scrollTo(0, 0);
  return "on";
}

/**
 * Runs inside the website page in desktop mode. It lays the page out 1024 pixels wide, as a PC browser would, and the phone
 * WebView zooms out to fit. The reading view keeps its own phone width.
 */
function shravanamDesktopViewport(): string {
  const doc = document;
  if (doc.getElementById("shravanam-reader")) return "reader";
  let meta = doc.querySelector('meta[name="viewport"]');
  if (!meta) { meta = doc.createElement("meta"); meta.setAttribute("name", "viewport"); (doc.head ?? doc.documentElement).append(meta); }
  if (meta.getAttribute("content") !== "width=1024") meta.setAttribute("content", "width=1024");
  return "desktop";
}

/** Page script text. Append "(true)" or "(false)" to readerModeScript to call it. */
export const readerModeScript = `(${shravanamReaderMode.toString()})`;
export const desktopViewportScript = `(${shravanamDesktopViewport.toString()})()`;
