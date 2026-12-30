import { spawn } from "node:child_process";

const attributes = ["application", "org.karatala.shravanam", "purpose", "library-key"];

/** Runs secret-tool with an argument array. The secret goes through standard input or output, never through the command line. @param {string} tool @param {string[]} parameters @param {string} [input] @returns {Promise<string>} */
function run(tool, parameters, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(tool, parameters, { stdio: ["pipe", "pipe", "ignore"] });
    const /** @type {Buffer[]} */ chunks = [];
    const timer = setTimeout(() => child.kill(), 10000);
    child.stdout.on("data", chunk => chunks.push(chunk));
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", code => { clearTimeout(timer); if (code === 0) resolve(Buffer.concat(chunks).toString("utf8")); else reject(new Error("secret-tool did not complete the action.")); });
    child.stdin.on("error", () => {});
    child.stdin.end(input ?? "");
  });
}

/**
 * The Secret Service of the desktop session (GNOME Keyring, KWallet) through the `secret-tool` program of libsecret.
 * Without that program, or without an unlocked keyring, the secret is not stored and the application asks for the password.
 */
export function createLinuxDeviceSecrets(/** @type {string} */ profile) {
  const tool = Bun.which("secret-tool");
  // Two profiles (the packaged application and development) keep separate keys.
  const selected = [...attributes, "profile", profile];
  return {
    supported: Boolean(tool),
    async load() {
      if (!tool) return null;
      try {
        const text = (await run(tool, ["lookup", ...selected])).trim();
        return /^(?:[0-9a-f]{2})+$/.test(text) ? Uint8Array.from(Buffer.from(text, "hex")) : null;
      } catch { return null; }
    },
    async store(/** @type {Uint8Array} */ secret) {
      if (!tool) throw new Error("secret-tool is not installed.");
      await run(tool, ["store", "--label=Shravanam library key", ...selected], Buffer.from(secret).toString("hex"));
    },
    async remove() { if (tool) await run(tool, ["clear", ...selected]).catch(() => {}); },
  };
}
