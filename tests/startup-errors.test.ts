import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";

const source = new Bun.Transpiler({ loader: "ts" }).transformSync((await Bun.file(new URL("../src/startup.ts", import.meta.url)).text()).replace(/^import .*;\r?$/gm, ""));
function startupHarness() {
  const listeners = new Map<string, (event: Record<string, unknown>) => void>();
  let failures = 0, notices = 0;
  const context = { navigator: { language: "en", clipboard: {} }, document: { documentElement: { lang: "" }, getElementById: () => null }, window: { addEventListener: (name: string, listener: (event: Record<string, unknown>) => void) => listeners.set(name, listener) }, startupMessages: { en: { labels: {}, failure: "failure" } }, connectStartup: () => ({ complete() {}, showError() { failures++; } }), readAppLanguagePreference: () => null, browserLanguages: () => ["en"], resolveAppLanguage: () => "en", console: { error() {}, warn() { notices++; } } };
  runInNewContext(source, context);
  return { dispatch: (name: string, event: Record<string, unknown>) => listeners.get(name)!(event), counts: () => ({ failures, notices }) };
}
test("browser resize notices keep the running interface available", () => {
  const startup = startupHarness();
  startup.dispatch("error", { message: "ResizeObserver loop completed with undelivered notifications.", filename: "", error: null });
  startup.dispatch("error", { message: "ResizeObserver loop limit exceeded", filename: "app.js", error: "ResizeObserver loop limit exceeded" });
  expect(startup.counts()).toEqual({ failures: 0, notices: 2 });
});
test("actual exceptions, script errors and rejections still open recovery", () => {
  const startup = startupHarness();
  startup.dispatch("error", { message: "ResizeObserver loop completed with undelivered notifications.", filename: "app.js", error: new Error("broken") });
  startup.dispatch("error", { message: "Script error.", filename: "", error: null });
  startup.dispatch("unhandledrejection", { reason: new Error("rejected") });
  expect(startup.counts()).toEqual({ failures: 3, notices: 0 });
});
