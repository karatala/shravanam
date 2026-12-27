// Test preload (bunfig.toml): tests make their folders under tmp/; this removes the folders and files that this test run made, when the run ends.
// Entries that were there before the run stay (also older Android deploy folders), and so do phone backups, also new ones.
import { afterAll } from "bun:test";
import { spawn } from "node:child_process";
import { readdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve("tmp");
const kept = [/^phone-backup-/];
const names = () => { try { return readdirSync(root); } catch { return []; } };
const before = new Set(names());

// Runs in a separate process after this one ends: Windows keeps a database file busy until its process closes it.
const lateCleanup = `
const { rmSync } = require("node:fs");
const [parent, ...paths] = process.argv.slice(1);
const alive = () => { try { process.kill(Number(parent), 0); return true; } catch { return false; } };
const started = Date.now();
const timer = setInterval(() => {
  if (alive() && Date.now() - started < 30000) return;
  clearInterval(timer);
  for (const path of paths) { try { rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} }
}, 250);
`;

// A hook in the preload runs once, after the last test file.
afterAll(() => {
  const busy: string[] = [];
  for (const name of names()) {
    if (before.has(name) || kept.some(pattern => pattern.test(name))) continue;
    try { rmSync(resolve(root, name), { recursive: true, force: true }); } catch { busy.push(resolve(root, name)); }
  }
  if (busy.length) spawn(process.execPath, ["-e", lateCleanup, String(process.pid), ...busy], { detached: true, stdio: "ignore", windowsHide: true }).unref();
});
