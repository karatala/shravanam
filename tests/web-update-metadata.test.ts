import { expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import { webUpdateMetadata } from "../scripts/web-update-metadata";

test("the runtime fingerprint follows native and packaged TS changes while UI-only edits stay compatible", async () => {
  await mkdir("tmp", { recursive: true }); const root = await mkdtemp(join(resolve("tmp"), "update-fingerprint-"));
  async function file(name: string, value: string | Uint8Array) { const path = join(root, name); await mkdir(dirname(path), { recursive: true }); await writeFile(path, value); }
  for (const name of ["native/Plugin.java", "desktop/host.js", "vendor/shared/packages/karatala-ts/src/web-updater/core.ts", "capacitor.config.ts", "scripts/prepare-android.js", "scripts/prepare-sleep.js", "scripts/prepare-background.js", "scripts/build-desktop.js", "src/data/model.ts", "src/data/causal.ts", "src/data/media-folder.ts", "src/playback.ts", "src/system-controls.ts"]) await file(name, "initial\n");
  await file("src/android-sleep-runtime.ts", 'import { policy } from "./source-script-policy";\n'); await file("src/source-script-policy.ts", "export const policy = 1;\n");
  await file("src/android-background-runtime.ts", 'import { policy } from "./data/background-policy";\n'); await file("src/data/background-policy.ts", "export const policy = 1;\n");
  await file("src/android-transfer-runtime.ts", 'import { policy } from "./transfer-queue";\n'); await file("src/transfer-queue.ts", "export const policy = 1;\n");
  await file("scripts/prepare-video.js", "initial\n");
  await file("src/source-toolbar.ts", "initial\n"); await file("src/icon-paths.ts", "initial\n");
  await file("src/android-media-runtime.ts", 'import { policy } from "./video-captions";\n'); await file("src/video-captions.ts", "export const policy = 1;\n");
  await file("src/android-source-feeds-runtime.ts", 'import { policy } from "./source-feed-engine";\n'); await file("src/source-feed-engine.ts", "export const policy = 1;\n");
  await file("package.json", JSON.stringify({ dependencies: { "@capacitor/core": "8.6.0" } })); await file("bun.lock", "fixture\n");
  const original = webUpdateMetadata("v1", root); expect(original.revision).toBe(""); expect(original.sequence).toBe(0);
  await file("src/App.svelte", "UI-only change"); expect(webUpdateMetadata("v2", root).runtime).toBe(original.runtime);
  await file("native/Plugin.java", "initial\r\n"); expect(webUpdateMetadata("v2", root).runtime).toBe(original.runtime);
  await file("src/source-script-policy.ts", "export const policy = 2;\n"); expect(webUpdateMetadata("v2", root).runtime).not.toBe(original.runtime);
  await file("src/source-script-policy.ts", "export const policy = 1;\n");
  for (const name of ["src/data/background-policy.ts", "src/transfer-queue.ts", "scripts/prepare-background.js", "src/video-captions.ts", "src/source-feed-engine.ts", "scripts/prepare-video.js"]) {
    const initial = name.endsWith(".ts") ? "export const policy = 1;\n" : "initial\n";
    await file(name, initial.replaceAll("\n", "\r\n")); expect(webUpdateMetadata("v2", root).runtime).toBe(original.runtime);
    await file(name, initial + "// changed native runtime\n"); expect(webUpdateMetadata("v2", root).runtime).not.toBe(original.runtime);
    await file(name, initial);
  }
  await file("native/Plugin.java", "different API\n"); expect(webUpdateMetadata("v2", root).runtime).not.toBe(original.runtime);
  await file("native/Plugin.java", "initial\n"); await file("src/system-controls.ts", "changed system action policy\n"); expect(webUpdateMetadata("v2", root).runtime).not.toBe(original.runtime);
});
