// Brings a clone to a working state with one command: submodules at the commits that the project records, then the locked packages.
// An application runs its own copy of this file, because the shared repository is not there before the first run. Keep the copies equal to tools/project-setup.ts in karatala-ts.
// Usage, from the folder that has package.json: bun scripts/setup.ts [--submodules-only] [extra "bun install" options, for example --ignore-scripts]
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

const notes: string[] = [];

function read(folder: string, args: string[]): { ok: boolean; text: string } {
  const result = spawnSync("git", ["-c", "submodule.recurse=false", "-C", folder, ...args], { encoding: "utf8" });
  return { ok: result.status === 0, text: String(result.stdout ?? "").trim() };
}

function run(folder: string, command: string, args: string[]): boolean {
  console.log(`> ${[command === process.execPath ? "bun" : command, ...args].join(" ")}   (in ${folder})`);
  return spawnSync(command, args, { cwd: folder, stdio: "inherit" }).status === 0;
}

/** Returns false when Git could not download or check out a submodule. A submodule with local work is kept and reported. */
function prepareSubmodules(repository: string): boolean {
  if (!existsSync(join(repository, ".gitmodules"))) return true;
  read(repository, ["submodule", "sync"]);
  for (const line of read(repository, ["submodule", "status"]).text.split("\n")) {
    const match = /^([ +\-U])[0-9a-f]+ (.+?)(?: \([^()]*\))?$/.exec(line.trimEnd());
    if (!match) continue;
    const [, state, path] = match as unknown as [string, string, string];
    const folder = join(repository, path);
    if (state === "U") { notes.push(`"${folder}" has a merge conflict. Finish the merge in the project, then run setup again.`); continue; }
    if (state === "-" && !run(repository, "git", ["submodule", "update", "--init", "--", path])) {
      console.error(`Could not download "${folder}". Check the network and your access to the repository in .gitmodules (for example with "git fetch" in the project), then run setup again.`);
      return false;
    }
    if (state === "+") {
      const pin = read(repository, ["rev-parse", `HEAD:${path}`]).text;
      const short = pin.slice(0, 8);
      if (!read(folder, ["cat-file", "-e", `${pin}^{commit}`]).ok) read(folder, ["fetch", "origin"]);
      if (!read(folder, ["cat-file", "-e", `${pin}^{commit}`]).ok) notes.push(`"${folder}" does not have the recorded commit ${short}, and origin does not have it too. Push that commit from the computer that made it, then run setup again.`);
      else if (read(folder, ["status", "--porcelain", "--untracked-files=no"]).text) notes.push(`"${folder}" has files that are not committed, so it was kept as it is. The project records commit ${short}.`);
      else if (!read(folder, ["merge-base", "--is-ancestor", "HEAD", pin]).ok) notes.push(`"${folder}" has commits that the recorded commit ${short} does not have, so it was kept as it is.`);
      else if (!run(folder, "git", read(folder, ["branch", "--show-current"]).text ? ["merge", "--ff-only", pin] : ["checkout", "--detach", pin])) return false;
    }
    if (existsSync(join(folder, ".git")) && !prepareSubmodules(folder)) return false;
  }
  return true;
}

function main(args: string[]): number {
  const top = read(process.cwd(), ["rev-parse", "--show-toplevel"]);
  if (!top.ok) { console.error(`"${process.cwd()}" is not inside a Git repository. Clone the project with Git, open its folder and run setup again.`); return 2; }
  if (!prepareSubmodules(top.text)) return 1;
  const installOptions = args.filter(option => option !== "--submodules-only");
  if (!args.includes("--submodules-only") && !run(process.cwd(), process.execPath, ["install", "--frozen-lockfile", "--force", ...installOptions])) {
    console.error('Packages were not installed. If the message above says that the lockfile is out of date, a dependency changed without its lockfile: run "bun install" and commit bun.lock. Otherwise check the network and run setup again.');
    return 1;
  }
  for (const note of notes) console.warn(`Note: ${note}`);
  console.log(notes.length ? "Setup finished with the notes above." : "Setup finished. The project is ready to run and build.");
  return 0;
}

process.exitCode = main(process.argv.slice(2));
