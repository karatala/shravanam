import { unsupportedDeviceSecrets } from "../src/device-secret.ts";
import { createWindowsDeviceSecrets } from "./device-secret-windows.js";
import { createLinuxDeviceSecrets } from "./device-secret-linux.js";

/**
 * Selects the protected storage of this operating system for the library key.
 * macOS has no adapter: its `security` program takes a secret only as a command-line argument, which other programs of the user can read.
 * @param {string} profile
 */
export function createDeviceSecrets(profile) {
  if (process.platform === "win32") return createWindowsDeviceSecrets(profile);
  if (process.platform === "linux") return createLinuxDeviceSecrets(profile);
  return unsupportedDeviceSecrets;
}
