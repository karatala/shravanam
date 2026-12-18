import { afterEach, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { WEB_UPDATES_ENABLED } from "../src/web-updates-switch";
import { applicationUpdateReady, applicationUpdatesSupported, applyApplicationUpdate, initializeApplicationUpdates, prepareApplicationUpdate } from "../src/application-updates";

const original = Object.getOwnPropertyDescriptor(globalThis, "window");
afterEach(() => { if (original) Object.defineProperty(globalThis, "window", original); else delete (globalThis as Record<string, unknown>).window; });

test("web updates are shelved: a production desktop page gets no update host and asks the host nothing", async () => {
  expect(WEB_UPDATES_ENABLED).toBe(false);
  const requests: string[] = [];
  Object.defineProperty(globalThis, "window", { configurable: true, value: { shravanamOfflineEnabled: true, shravanamDesktopHost: true, shravanamDesktop: { webUpdateRequest: async (action: string) => { requests.push(action); return { kind: "current" }; } } } });
  await initializeApplicationUpdates();
  await applicationUpdateReady();
  expect(applicationUpdatesSupported()).toBe(false);
  expect(requests).toEqual([]);
  await expect(prepareApplicationUpdate()).rejects.toThrow();
  await expect(applyApplicationUpdate(async () => {})).rejects.toThrow();
});

test("the desktop host and CI follow the same switch", async () => {
  expect(await readFile("desktop/main.js", "utf8")).toContain("WEB_UPDATES_ENABLED && !development");
  const workflow = Bun.YAML.parse(await readFile(".github/workflows/build.yml", "utf8")) as { jobs: Record<string, { steps: { run?: string; with?: { name?: string } }[] }> };
  const steps = Object.values(workflow.jobs).flatMap(job => job.steps);
  expect(steps.some(step => step.run?.includes("prepare:web-update") || step.with?.name === "shravanam-web-update")).toBe(false);
  expect(steps.some(step => step.with?.name === "shravanam-android-debug")).toBe(true);
});