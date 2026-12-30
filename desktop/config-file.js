import { readFileSync, statSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { writeFileAtomic } from "@karatala/karatala-ts/atomic-write";
import { changeConfig, configProblemText, readConfig } from "../src/data/db/config.ts";
import { IniDocument } from "../src/data/db/ini.ts";
import { normalizedSystemControlSettings, validSystemControlSettings } from "../src/system-controls.ts";
import { validTranscriptionConfig } from "../src/transcription.ts";
import { errorFacts } from "./error-facts.js";

/** @typedef {import("../src/data/db/config.ts").Config} Config */
/** @typedef {import("../src/data/db/config.ts").ConfigChanges} ConfigChanges */

const configName = "config.ini";
/** Saves of one file run one after another, also when several owners have opened it. @type {Map<string, Promise<void>>} */
const writers = new Map();

/** @param {string} path @returns {string | null} The text, or null when the file does not exist. */
function readText(path) {
  try {
    if (statSync(path).size > 1024 * 1024) throw new Error(`The settings file is larger than 1 MB: ${path}`);
    return readFileSync(path, "utf8");
  } catch (error) { if (errorFacts(error).code === "ENOENT") return null; throw error; }
}

export const shortcutKeys = /** @type {const} */ ({ toggle: "PlayPause", back: "Back", forward: "Forward", open: "Open" });

/**
 * Settings of the JSON files that config.ini replaces. A damaged old file is reported and left out; the other files are still used.
 * @type {{ file: string, read: (saved: any) => ConfigChanges | null }[]}
 */
const oldSettings = [
  { file: "window.json", read: ({ normal, maximized }) => normal && [normal.x, normal.y, normal.width, normal.height].every(Number.isFinite) ? { Window: { X: normal.x, Y: normal.y, Width: normal.width, Height: normal.height, Maximized: maximized === true } } : normal === null ? { Window: { Maximized: maximized === true } } : null },
  { file: "player.json", read: ({ mpvPath }) => typeof mpvPath === "string" && !/[\0\r\n]/.test(mpvPath) ? { Player: { MpvPath: mpvPath } } : null },
  { file: "system-controls.json", read: saved => validSystemControlSettings(saved) ? { Hotkeys: hotkeyChanges(normalizedSystemControlSettings(saved)) } : null },
  { file: "transcription.json", read: ({ config }) => validTranscriptionConfig(config) ? { Transcription: { Whisper: config.executable, Model: config.model, Ffmpeg: config.ffmpeg, Language: config.language } } : null },
];

/** @param {import("../src/system-controls.ts").SystemControlSettings} settings */
export function hotkeyChanges(settings) {
  const key = (/** @type {string} */ action) => settings.shortcuts.find(shortcut => shortcut.action === action)?.key ?? "";
  return { MediaKeys: settings.mediaEnabled, PlayPause: key("toggle"), Back: key("back"), Forward: key("forward"), Open: key("open") };
}

/**
 * The one reader and writer of `config.ini` in a desktop profile.
 * Until the file exists, reads give the settings of the old JSON files, and the first save writes them all into it. The old files are never changed or removed.
 * Each save reads the file again, so a change that the person made by hand in the meantime stays. A damaged file is never replaced.
 * @param {string} profile
 */
export function createConfigFile(profile) {
  const path = resolve(join(profile, configName));
  /** @type {Set<string>} */
  const reported = new Set();
  const warn = (/** @type {string} */ text) => { if (!reported.has(text)) { reported.add(text); console.warn(text); } };
  function open() {
    const text = readText(path);
    const document = new IniDocument(configName, text ?? "");
    if (text !== null) return document;
    for (const { file, read } of oldSettings) {
      try {
        const saved = readText(join(profile, file));
        if (saved === null) continue;
        const changes = read(JSON.parse(saved));
        if (!changes) throw new Error("The values are not valid.");
        changeConfig(document, changes);
      } catch (error) { warn(`Cannot read the old settings file ${file}, so its settings start with the usual values. The file is kept. ${errorFacts(error).message}`); }
    }
    return document;
  }
  return {
    /** @returns {Config} */
    read() {
      const { config, problems } = readConfig(open());
      for (const problem of problems) warn(configProblemText(problem));
      return config;
    },
    /** @param {ConfigChanges} changes @returns {Promise<void>} */
    save(changes) {
      const saved = (writers.get(path) ?? Promise.resolve()).then(async () => {
        const document = open();
        changeConfig(document, changes);
        await mkdir(profile, { recursive: true, mode: 0o700 });
        await writeFileAtomic(path, document.render());
      });
      writers.set(path, saved.catch(() => {}));
      return saved;
    },
  };
}
