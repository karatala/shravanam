import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// ProfileData has a fixed list of stores and settings sections. A store name that is not in the list has no entry, so a read once gave a crash in every player snapshot (the "covers" section, 2026-12-27).
const folder = join(import.meta.dir, "../native/android/player/src/main/java/org/karatala/shravanam/player");
const sources = readdirSync(folder).filter(name => name.endsWith(".java")).map(name => ({ name, text: readFileSync(join(folder, name), "utf8") }));
const source = (name: string) => sources.find(item => item.name === name)!.text;
const list = (text: string, field: string) => {
  const found = new RegExp(`${field}\\s*=\\s*Arrays\\.asList\\(([^)]*)\\)`).exec(text);
  if (!found) throw new Error(`No list ${field}`);
  return [...found[1].matchAll(/"([^"]+)"|SettingsFile\.(\w+)/g)].map(match => match[1] ?? constants[match[2]]);
};
const constants: Record<string, string> = Object.fromEntries([...source("SettingsFile.java").matchAll(/(\b[A-Z]+) = "([^"]+)"/g)].map(match => [match[1], match[2]]));
const profile = source("ProfileData.java"), settings = source("SettingsFile.java");
const stores = list(profile, "stores"), settingStores = list(profile, "settingStores");
const known = new Set([...stores, ...settingStores]);

test("every store that Android code reads or writes is in the lists of ProfileData", () => {
  const used = new Map<string, string>();
  for (const { name, text } of sources) for (const match of text.matchAll(/ProfileData\.(?:values|edit)\(\s*(?:"([^"]+)"|SettingsFile\.(\w+))|ProfilePreferences\.get\([^,]+,\s*"([^"]+)"/g)) {
    const store = match[1] ?? (match[2] ? constants[match[2]] : undefined) ?? match[3];
    if (store) used.set(store, name);
  }
  expect(used.size).toBeGreaterThan(3);
  const missing = [...used].filter(([store]) => !known.has(store)).map(([store, name]) => `${store} (${name})`);
  expect(missing).toEqual([]);
});

test("every settings store has a section in config.ini and counts as a setting", () => {
  const sections = new Set([...settings.matchAll(/SECTIONS\.put\(\s*(?:"([^"]+)"|(\w+))\s*,/g)].map(match => match[1] ?? constants[match[2]]));
  const isSetting = /static boolean isSetting[\s\S]*?case "shravanam-interface":([^\n]*)return true;/.exec(settings)?.[1] ?? "";
  const cases = new Set([...isSetting.matchAll(/case (?:"([^"]+)"|(\w+)):/g)].map(match => match[1] ?? constants[match[2]]));
  for (const store of settingStores) {
    expect(sections.has(store)).toBe(true);
    expect(cases.has(store)).toBe(true);
  }
});

test("a store that does not exist gives no values and no crash", () => {
  expect(profile).toMatch(/static Map<String, Object> values\(String store\) \{[^\n]*entry == null \|\| entry\.values == null \? Collections\.emptyMap\(\)/);
  expect(profile).toMatch(/static boolean edit\([^\n]*\n[^\n]*\n[^\n]*\n\s*if \(entry == null \|\| entry\.values == null\) return false;/);
});
