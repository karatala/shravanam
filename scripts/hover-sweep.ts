// Moves a real mouse over every visible button of the demo pages and checks the hover rules of STYLE_GUIDE.md. Source checks cannot see how several style rules add up; this one reads the final look.
// Start the interface server first (bun run dev:web), then: bun run check:hover [address of the interface]
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appPageIds } from "../src/app-pages.ts";

const base = process.argv[2] ?? "http://127.0.0.1:3000/";
const browser = process.env.BROWSER_PATH ?? (process.platform === "win32" ? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe" : process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "chromium");

/** Runs in the page: what one button looks like now. */
function look(id: string) {
  const button = document.querySelector(`[data-sweep="${id}"]`);
  if (!button) return null;
  // Fields, also a name that is edited in place, show only keyboard focus.
  const field = getComputedStyle(button).cursor === "text" || button.matches(".karatala-select-trigger, [role=combobox]");
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1;
  const paint = canvas.getContext("2d", { willReadFrequently: true })!;
  const parse = (color: string) => { paint.clearRect(0, 0, 1, 1); paint.fillStyle = color; paint.fillRect(0, 0, 1, 1); return [...paint.getImageData(0, 0, 1, 1).data].map(value => value / 255); };
  const visible = (color: string) => parse(color)[3] > .02;
  /** The color that the person sees in the element: its fill and overlay over the fills under it. */
  const seen = (element: Element) => {
    const layers: number[][] = [];
    for (let item: Element | null = element; item; item = item.parentElement) {
      const style = getComputedStyle(item), overlay = style.boxShadow.match(/^(.*?\)) 0px 0px 0px \d{3,}[\d.]*px inset/);
      if (overlay) layers.push(parse(overlay[1]));
      const fill = parse(style.backgroundColor); layers.push(fill);
      if (fill[3] > .99) break;
    }
    return layers.reverse().reduce((under, [red, green, blue, share]) => [red, green, blue].map((value, idx) => value * share + under[idx] * (1 - share)), [0, 0, 0]);
  };
  const parts = [button, ...button.querySelectorAll("*")];
  /** The button itself, or a filled part that is its whole visible body, for example a check mark. */
  const surface = parts.find(item => { const box = item.getBoundingClientRect(), style = getComputedStyle(item); return !item.closest("img, picture") && box.width >= 12 && box.height >= 12 && (visible(style.backgroundColor) || style.backgroundImage.includes("gradient") && !item.closest(".is-indicator-line")); });
  const glow = parts.some(item => { const style = getComputedStyle(item), blurred = (value: string) => value.split(/,(?![^(]*\))/).some(shadow => !shadow.includes("inset") && parseFloat(shadow.replace(/[a-z-]+\([^)]*\)/g, "").match(/-?[\d.]+px/g)?.[2] ?? "0") > 0 && visible(shadow.match(/[a-z-]+\([^)]*\)/)?.[0] ?? "transparent")); return blurred(style.filter.replace(/drop-shadow\((.*)\)/, "$1")) && style.filter.includes("drop-shadow") || style.textShadow !== "none" && blurred(style.textShadow) || style.boxShadow !== "none" && blurred(style.boxShadow); });
  const signature = parts.map(item => [item, "::before", "::after"].map((_, idx) => { const style = getComputedStyle(item, idx ? ["", "::before", "::after"][idx] : undefined); return [style.backgroundColor, style.backgroundImage, style.color, style.boxShadow, style.textShadow, style.filter, style.transform, style.translate, style.opacity, style.textDecorationLine, style.content].join(); }).join()).join();
  return { field, surface: surface ? seen(surface) : null, own: surface === button, glow, signature, color: parse(getComputedStyle(button).color), moved: getComputedStyle(button).transform !== "none" || getComputedStyle(button).translate !== "none", segment: !!button.closest(".ui-segmented-control"), under: seen(button) };
}
type Look = NonNullable<ReturnType<typeof look>>;

const linear = (value: number) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
/** OKLab: lightness, and how colorful the color is. */
function lab(color: number[]) {
  const [red, green, blue] = color.map(linear), long = Math.cbrt(.4122214708 * red + .5363325363 * green + .0514459929 * blue), medium = Math.cbrt(.2119034982 * red + .6806995451 * green + .1073969566 * blue), short = Math.cbrt(.0883024619 * red + .2817188376 * green + .6299787005 * blue);
  return { light: .2104542553 * long + .793617785 * medium - .0040720468 * short, chroma: Math.hypot(1.9779984951 * long - 2.428592205 * medium + .4505937099 * short, .0259040371 * long + .7827717662 * medium - .808675766 * short) };
}

export function hoverProblems(rest: Look, over: Look): string[] {
  const found: string[] = [];
  if (over.surface && over.glow && !rest.glow) found.push("has a surface and glows");
  if (rest.signature === over.signature && !rest.field) found.push("shows no change");
  if (over.segment && over.moved) found.push("is a segment and moves");
  const before = lab(rest.surface ?? rest.under), after = lab(over.surface ?? over.under);
  if (before.chroma > .04 && after.chroma < before.chroma * .6) found.push("loses its color");
  if (!rest.surface && !over.surface && lab(over.color).chroma > .06 && lab(rest.color).chroma < .04) found.push("has no surface and takes the accent color");
  return found;
}

if (import.meta.main) {
  const profile = await mkdtemp(join(tmpdir(), "shravanam-hover-")), port = 9300 + Math.floor(Math.random() * 500);
  const child = Bun.spawn([browser, "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--mute-audio", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--window-size=1000,1400", "about:blank"], { stdout: "ignore", stderr: "ignore" });
  const wait = (ms: number) => new Promise(done => setTimeout(done, ms));
  let failed = 0, checked = 0;
  try {
    let ready = false;
    for (let attempt = 0; attempt < 60 && !ready; attempt++) { await wait(250); ready = await fetch(`http://127.0.0.1:${port}/json/version`).then(reply => reply.ok, () => false); }
    if (!ready) throw new Error(`Cannot start the browser ${browser}. Set BROWSER_PATH to the program file of Edge, Chrome or Chromium.`);
    const seenButtons = new Set<string>();
    const version: { webSocketDebuggerUrl: string } = await fetch(`http://127.0.0.1:${port}/json/version`).then(reply => reply.json());
    /** A new window, not a tab: a hidden tab does not draw, and the browser holds its mouse events. */
    const newWindow = () => new Promise<string>((done, stop) => {
      const control = new WebSocket(version.webSocketDebuggerUrl);
      control.onerror = stop; control.onopen = () => control.send(JSON.stringify({ id: 1, method: "Target.createTarget", params: { url: "about:blank", newWindow: true, width: 1000, height: 1400 } }));
      control.onmessage = event => { const reply = JSON.parse(String(event.data)); if (reply.id !== 1) return; control.close(); done(`ws://127.0.0.1:${port}/devtools/page/${reply.result.targetId}`); };
    });
    /** One browser window with its own mouse, so several screens are checked at the same time. */
    async function tab(work: (tools: { sweep(screen: string): Promise<void>; open(address: string): Promise<void>; press(selector: string, index: number): Promise<string | null>; run(expression: string): Promise<any>; send(method: string, params?: object): Promise<any> }) => Promise<void>) {
    const socket = new WebSocket(await newWindow()), waiting = new Map<number, (reply: any) => void>(); let sequence = 0;
    await new Promise((done, stop) => { socket.onopen = done; socket.onerror = stop; });
    socket.onmessage = event => { const reply = JSON.parse(String(event.data)); waiting.get(reply.id)?.(reply); waiting.delete(reply.id); };
    const send = (method: string, params = {}) => new Promise<any>(done => { waiting.set(++sequence, done); socket.send(JSON.stringify({ id: sequence, method, params })); });
    const run = async (expression: string) => { const { result } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text); return result.result.value; };
    const move = (x: number, y: number) => send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    async function sweep(screen: string) {
      const buttons: { id: string; name: string; key: string }[] = await run(`[...document.querySelectorAll('button, [role=button], [role=menuitem]')].filter(item => item.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !item.disabled && item.getAttribute('aria-disabled') !== 'true' && !item.closest('[inert]')).map((item, idx) => { item.dataset.sweep = '${screen.replace(/\W/g, "")}' + idx; return { id: item.dataset.sweep, name: (item.getAttribute('aria-label') || item.innerText || '').trim().slice(0, 50), key: item.className + item.parentElement.className + item.getAttribute('aria-pressed') + item.getAttribute('aria-checked') }; })`);
      const started = performance.now(), before = checked;
      for (const { id, name, key } of buttons) {
        // One check for each kind of button in a place is enough: a list has hundreds of equal rows.
        if (seenButtons.has(key)) continue;
        const spot = await run(`(() => { const item = document.querySelector('[data-sweep="${id}"]'); if (!item) return null; item.scrollIntoView({ block: 'center', inline: 'center' }); const box = item.getBoundingClientRect(); for (const [across, down] of [[.5, .5], [.2, .5], [.8, .5], [.5, .2], [.5, .8]]) { const x = box.left + box.width * across, y = box.top + box.height * down, top = document.elementFromPoint(x, y); if (top?.closest('button, [role=button], [role=menuitem]') === item) return { x, y }; } return null; })()`);
        if (!spot) continue;
        seenButtons.add(key);
        await move(1, 1); await wait(40);
        const rest: Look | null = await run(`(${look})(${JSON.stringify(id)})`);
        await move(spot.x - 1, spot.y); await move(spot.x, spot.y); await wait(60);
        let over: Look | null = await run(`(${look})(${JSON.stringify(id)})`);
        // A page with many elements can need more time to draw the hover.
        for (let attempt = 0; attempt < 4 && over && rest?.signature === over.signature && !rest.field; attempt++) { await wait(100); over = await run(`(${look})(${JSON.stringify(id)})`); }
        if (!rest || !over) continue;
        checked++;
        const problems = hoverProblems(rest, over);
        if (problems.length) { failed++; console.error(`${screen}: "${name}" ${problems.join(", ")}\n    ${await run(`document.querySelector('[data-sweep="${id}"]')?.className.replace(/\\s+/g, ' ')`)}`); }
      }
      await move(1, 1);
      if (process.argv.includes("--timing")) console.log(`${screen}: ${buttons.length} buttons, ${checked - before} checked by all windows, ${Math.round(performance.now() - started)} ms`);
    }
    const open = async (address: string) => { await send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.setItem("shravanam-page-tabs", '${JSON.stringify({ order: appPageIds, visible: appPageIds })}'); } catch {}` }); await send("Page.navigate", { url: new URL(address, base).href }); for (let attempt = 0; attempt < 80 && !await run("document.querySelectorAll('.ui-button').length > 5").catch(() => false); attempt++) await wait(250); await wait(1500); await run(`document.documentElement.dataset.uiHover ??= 'true'; document.head.insertAdjacentHTML('beforeend', '<style>*, *::before, *::after { transition: none !important; animation-duration: 0s !important; animation-delay: 0s !important; }</style>'), 1`); };
    const press = (selector: string, index: number) => run(`(async () => { const item = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(entry => entry.checkVisibility())[${index}]; item?.click(); await new Promise(done => setTimeout(done, 700)); return item ? (item.getAttribute('aria-label') || item.innerText).trim().slice(0, 40) : null; })()`);
    await send("Page.enable");
    await work({ sweep, open, press, run, send });
    socket.close();
    }
    await Promise.all([
      tab(async ({ open, sweep }) => { await open("?demo=gallery"); await sweep("gallery"); }),
      ...Array.from({ length: 3 }, (_, part) => tab(async ({ open, sweep, press, run, send }) => {
        await open("?demo=app");
        for (let index = part; index < appPageIds.length; index += 3) {
          const name = await press("nav .ui-segmented-group .ui-button", index);
          if (!name) break;
          await sweep(name);
          for (const menu of [".nav-menu .ui-button", "[data-library-sort]", "article [aria-haspopup=menu]", "[data-playlist-actions]"]) {
            // A real mouse press: a script press opens the menu as the keyboard does, with its first row marked.
            const spot = await run(`(async () => { const item = [...document.querySelectorAll(${JSON.stringify(menu)})].filter(entry => entry.checkVisibility()); for (const entry of item.slice(0, 20)) { entry.scrollIntoView({ block: 'center' }); await new Promise(done => setTimeout(done, 60)); const box = entry.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2; if (entry.contains(document.elementFromPoint(x, y))) return { x, y, name: entry.getAttribute('aria-label') }; } return null; })()`);
            if (!spot) continue;
            for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: spot.x, y: spot.y, button: type === "mouseMoved" ? "none" : "left", clickCount: 1 });
            let opened = false;
            for (let attempt = 0; attempt < 15 && !opened; attempt++) { await wait(150); opened = await run("!!document.querySelector('[role=menu] [role=menuitem], [role=menu] button')"); }
            if (!opened) { console.error(`${name}: the menu "${spot.name}" did not open. At this point is ${await run(`document.elementFromPoint(${spot.x}, ${spot.y})?.outerHTML.slice(0, 200)`)}`); failed++; }
            await sweep(`${name}, menu ${spot.name}`); await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await wait(300);
          }
          const sections = await run("[...document.querySelectorAll('[data-settings-open]')].filter(item => item.checkVisibility()).map(item => item.dataset.settingsOpen)");
          for (const section of sections) { await run(`document.querySelector('[data-settings-open="${section}"]').click()`); await wait(500); await sweep(`${name}, ${section}`); }
          for (let detail = 0; ; detail++) { const detailName = await press(".details-tabs .ui-button", detail); if (!detailName) break; await sweep(`${name}, ${detailName}`); }
        }
      })),
    ]);
    console.log(`Hover: ${checked} kinds of buttons checked, ${failed} with a problem.`);
    if (checked < 40) { console.error("Too few buttons were found. Check that the interface server runs and shows the demo pages."); failed++; }
  } finally {
    child.kill(); await child.exited;
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
  }
  process.exit(failed ? 1 : 0);
}
