import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, dirname, resolve } from "node:path";
import configuration from "../application-updates.json";

// Native bridges and data shape are immutable compatibility boundaries for a UI update.
export function webUpdateMetadata(version: string, root = join(import.meta.dirname, "..")) {
  const hash = createHash("sha256").update(JSON.stringify(configuration));
  function include(path: string) {
    for (const entry of readdirSync(path, { withFileTypes: true }).sort((first, second) => first.name.localeCompare(second.name, "en"))) {
      const child = join(path, entry.name);
      if (entry.isDirectory()) include(child);
      else if (entry.isFile() && !entry.name.endsWith(".md")) {
        const bytes = readFileSync(child);
        hash.update(relative(root, child).replaceAll("\\", "/") + "\0").update(/\.(?:java|swift|ps1|js|ts|json|xml|gradle|kt|m|mm|h|hpp|c|cpp|plist|entitlements|txt|properties|bat|cmd|yml|yaml|svg|pro|sh)$/.test(entry.name) ? bytes.toString("utf8").replaceAll("\r\n", "\n") : bytes).update("\0");
      }
    }
  }
  for (const path of ["native", "desktop", "vendor/shared/packages/karatala-ts/src/web-updater"]) include(join(root, path));
  const runtimeFiles = new Set<string>();
  function includeRuntime(path: string) {
    if (runtimeFiles.has(path)) return; runtimeFiles.add(path);
    const source = readFileSync(path, "utf8").replaceAll("\r\n", "\n"); hash.update(relative(root, path).replaceAll("\\", "/") + "\0").update(source).update("\0");
    for (const match of source.matchAll(/from\s+["'](\.[^"']+)["']/g)) includeRuntime(resolve(dirname(path), match[1] + (match[1].endsWith(".ts") ? "" : ".ts")));
  }
  for (const entry of ["android-sleep-runtime", "android-background-runtime", "android-transfer-runtime", "android-media-runtime", "android-source-feeds-runtime"]) includeRuntime(join(root, `src/${entry}.ts`));
  for (const path of ["capacitor.config.ts", "scripts/prepare-android.js", "scripts/prepare-sleep.js", "scripts/prepare-background.js", "scripts/prepare-video.js", "scripts/build-desktop.js", "src/data/model.ts", "src/data/causal.ts", "src/data/media-folder.ts", "src/playback.ts", "src/source-toolbar.ts", "src/icon-paths.ts", "src/system-controls.ts", "src/android-sleep-runtime.ts"]) hash.update(path + "\0").update(readFileSync(join(root, path), "utf8").replaceAll("\r\n", "\n"));
  const packages = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  hash.update(JSON.stringify(Object.entries({ ...packages.dependencies, ...packages.devDependencies }).filter(([name]) => /^@(capacitor|capgo|webviewjs|mdi)\//.test(name)).sort()));
  hash.update(readFileSync(join(root, "bun.lock"), "utf8").split(/\r?\n/).filter(line => /^\s+"@(capacitor|capgo|webviewjs|mdi)\//.test(line) && line.includes(": [")).sort().join("\n"));
  let revision = "", sequence = 0;
  try {
    const git = (args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const actualRoot = resolve(git(["rev-parse", "--show-toplevel"])), expectedRoot = resolve(root);
    if ((process.platform === "win32" ? actualRoot.toLowerCase() !== expectedRoot.toLowerCase() : actualRoot !== expectedRoot) || git(["status", "--porcelain"])) throw new Error("Uncommitted source is not a releasable update");
    revision = git(["rev-parse", "HEAD"]);
    sequence = Number(git(["show", "-s", "--format=%ct", "HEAD"]));
  } catch { /* Source archives without Git can run but cannot accept remote code updates. */ }
  return { appId: configuration.appId, runtime: hash.digest("hex"), version, revision, sequence };
}
