// Warns when a known large source file grows. line-limits.json maps a file path to its recorded line count. A path is relative to the folder that has line-limits.json.
// An application runs its own copy of this file, because the shared repository can be at another commit. Keep the copies equal to tools/line-limits.ts in karatala-ts.
// Usage: bun scripts/line-limits.ts [folder that has line-limits.json, default: the current folder] [--strict] [--update]
// --strict gives exit code 1 when a file grew. --update writes the current line counts to line-limits.json and keeps the order of the entries.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const example = '{ "src/app/editor.ts": 1200 }';

function countLines(path: string): number {
  const text = readFileSync(path, "utf8");
  if (!text) return 0;
  const breaks = text.split("\n").length - 1;
  return text.endsWith("\n") ? breaks : breaks + 1;
}

function main(args: string[]): number {
  const strict = args.includes("--strict");
  const update = args.includes("--update");
  const unknown = args.find(option => option.startsWith("--") && option !== "--strict" && option !== "--update");
  if (unknown) { console.error(`Option "${unknown}" is not known. Use --strict, --update or no option, for example: bun scripts/line-limits.ts --strict`); return 2; }
  const folder = resolve(args.find(option => !option.startsWith("--")) ?? ".");
  const listPath = join(folder, "line-limits.json");
  if (!existsSync(listPath)) { console.error(`"${listPath}" does not exist. Create it with one entry for each large file, for example: ${example}`); return 2; }

  let limits: Record<string, unknown>;
  try { limits = JSON.parse(readFileSync(listPath, "utf8")); } catch { limits = []; }
  if (typeof limits !== "object" || limits === null || Array.isArray(limits)) { console.error(`"${listPath}" is not a JSON object. Write one entry for each large file, for example: ${example}`); return 2; }

  const current: Record<string, unknown> = {};
  let grown = 0;
  let smaller = 0;
  let missing = 0;
  for (const [file, recorded] of Object.entries(limits)) {
    current[file] = recorded;
    if (typeof recorded !== "number") { console.error(`"${file}" in "${listPath}" has the value ${JSON.stringify(recorded)}, which is not a number. Write its line count, for example: ${example}`); return 2; }
    const path = join(folder, file);
    if (!existsSync(path)) {
      missing++;
      console.warn(`Not found: "${file}". If the file was moved or renamed, correct its path in line-limits.json. If it was removed, remove its entry.`);
      continue;
    }
    const lines = countLines(path);
    current[file] = lines;
    if (update) continue;
    if (lines > recorded) {
      grown++;
      console.warn(`Warning: "${file}" has ${lines} lines, ${lines - recorded} more than the recorded ${recorded}. Move code out of this file, or raise the number in line-limits.json on purpose and say why in the commit.`);
    } else if (lines <= recorded * 0.9) {
      smaller++;
      console.log(`Note: "${file}" has ${lines} lines, ${recorded - lines} fewer than the recorded ${recorded}. Lower the number in line-limits.json to ${lines}.`);
    }
  }

  const total = Object.keys(limits).length;
  if (update) {
    writeFileSync(listPath, `${JSON.stringify(current, null, 2)}\n`);
    console.log(`Line limits: wrote the current line counts of ${total - missing} files to line-limits.json${missing ? `, ${missing} not found` : ""}.`);
    return 0;
  }
  console.log(`Line limits: ${total} files checked, ${grown ? `${grown} grew` : "none grew"}${smaller ? `, ${smaller} can have a lower number` : ""}${missing ? `, ${missing} not found` : ""}.`);
  return strict && grown ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
