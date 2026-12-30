import { execFile } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { homedir } from "node:os";
import { promisify } from "node:util";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { localHost } from "../src/sites/local-address.ts";
import { errorFacts } from "./error-facts.js";

const scheme = "shravanam", classKey = `HKCU\\Software\\Classes\\${scheme}`, commandKey = `${classKey}\\shell\\open\\command`, entryName = "org.karatala.shravanam.links.desktop";

/** A launch argument that is a link and not a file. @param {string} argument */
export const isLink = argument => /^(?:https?|shravanam):/i.test(argument);
/**
 * The web address of a link from another program: a usual address, shravanam:<address> or shravanam://open?url=<address>.
 * A web page can send such a link too, so an address of this device or the home network is refused.
 * @param {string} text @returns {{ url: string } | { code: "youtube-link" | "site-local", name: string }}
 */
export function incomingLink(text) {
  let address = text.trim();
  try {
    if (/^shravanam:/i.test(address)) address = /^shravanam:\/\/open\/?\?/i.test(address) ? new URL(address).searchParams.get("url") ?? "" : address.slice(scheme.length + 1);
    const url = new URL(address);
    if (!["http:", "https:"].includes(url.protocol) || address.length > 2048) throw new Error("Not a web address");
    return localHost(url.hostname) ? { code: "site-local", name: url.hostname } : { url: address };
  } catch { return { code: "youtube-link", name: text.slice(0, 200) }; }
}

const failure = () => new Error("Cannot change the opening of links. Check that you can change your own system settings, then try again. / Не удалось изменить открытие ссылок. Проверьте, что вам разрешено менять свои настройки системы, и повторите.");
const run = promisify(execFile);
/** Desktop Entry escaping, as in native/linux/register-file-types.py. @param {string} path */
const entryPath = path => [["\\", "\\\\\\\\"], ['"', '\\\\"'], ["`", "\\\\`"], ["$", "\\\\$"], ["%", "%%"]].reduce((text, [from, to]) => text.replaceAll(from, () => to), path);

/**
 * Lets other programs open links in Shravanam through its own address type `shravanam:`. Usual web links stay with the browser of the person.
 * The earlier owner of the address type is kept in app-links.json. Turning off restores it, but only while Shravanam is still the owner: a newer choice stays.
 * @param {string} profile
 */
export function createAppLinks(profile, { platform = process.platform, executable = process.execPath, execute = /** @type {(file: string, args: string[], options?: object) => Promise<{ stdout: string }>} */ (/** @type {unknown} */ (run)), dataHome = process.env.XDG_DATA_HOME || join(homedir(), ".local", "share") } = {}) {
  // Only the complete application can be started by the system; `bun` alone does not know the project.
  const complete = !/^bun(?:\.exe)?$/i.test(basename(executable));
  const savedPath = join(profile, "app-links.json"), entryFile = join(dataHome, "applications", entryName);
  const own = platform === "win32" ? `"${executable}" "%1"` : entryName;
  const registry = (/** @type {string[]} */ ...args) => execute("reg.exe", args, { windowsHide: true });
  async function owner() {
    try {
      if (platform === "win32") return /REG_(?:EXPAND_)?SZ\s+(.*\S)/.exec((await registry("query", commandKey, "/ve")).stdout)?.[1] ?? null;
      return (await execute("xdg-mime", ["query", "default", `x-scheme-handler/${scheme}`])).stdout.trim() || null;
    } catch { return null; }
  }
  /** @param {string} value */
  async function setOwner(value) {
    if (platform !== "win32") { await execute("xdg-mime", ["default", value, `x-scheme-handler/${scheme}`]); return; }
    await registry("add", classKey, "/ve", "/d", "URL:Shravanam", "/f");
    await registry("add", classKey, "/v", "URL Protocol", "/d", "", "/f");
    await registry("add", commandKey, "/ve", "/d", value, "/f");
  }
  async function state() {
    // The macOS package declares the address type in Info.plist, and the system connects it.
    if (platform === "darwin") return { supported: complete, enabled: complete, changeable: false };
    return { supported: complete && ["win32", "linux"].includes(platform), enabled: complete && await owner() === own, changeable: true };
  }
  return {
    /** @param {{ type: "state" } | { type: "set", enabled: boolean }} request */
    async request(request) {
      if (request?.type === "state") return state();
      const before = await state();
      if (request?.type !== "set" || typeof request.enabled !== "boolean" || !before.supported || !before.changeable) throw failure();
      if (before.enabled === request.enabled) return before;
      try {
        if (request.enabled) {
          await writeFileAtomic(savedPath, JSON.stringify({ previous: await owner() }));
          if (platform === "linux") {
            await mkdir(dirname(entryFile), { recursive: true });
            await writeFile(entryFile, `[Desktop Entry]\nType=Application\nName=Shravanam\nExec="${entryPath(executable)}" %u\nTerminal=false\nNoDisplay=true\nMimeType=x-scheme-handler/${scheme};\n`);
          }
          await setOwner(own);
        } else {
          const previous = await readFile(savedPath, "utf8").then(text => JSON.parse(text).previous, () => null);
          if (typeof previous === "string" && previous && previous !== own) await setOwner(previous);
          else if (platform === "win32") await registry("delete", classKey, "/f");
          // The entry stays as a disabled copy in the profile.
          if (platform === "linux") await rename(entryFile, join(profile, `${entryName}.off`));
        }
      } catch (error) { console.error("Cannot change the link registration", errorFacts(error).code ?? errorFacts(error).name); throw failure(); }
      const after = await state();
      if (after.enabled !== request.enabled) throw failure();
      return after;
    },
  };
}
