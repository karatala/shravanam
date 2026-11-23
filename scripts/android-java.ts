import { existsSync, readdirSync } from "node:fs";
import { delimiter, join } from "node:path";

const windows = process.platform === "win32";
const javaName = windows ? "java.exe" : "java";
const javacName = windows ? "javac.exe" : "javac";

function installations(directory: string): string[] {
  try {
    return readdirSync(directory).sort().map(name => process.platform === "darwin" ? join(directory, name, "Contents", "Home") : join(directory, name));
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "EACCES", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "")) return [];
    throw error;
  }
}

async function inspectJava(executable: string, env: NodeJS.ProcessEnv) {
  try {
    const child = Bun.spawn([executable, "-XshowSettings:properties", "-version"], { env, stdout: "pipe", stderr: "pipe", timeout: 10000 });
    const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    const output = stdout + "\n" + stderr;
    const version = /^\s*java\.version\s*=\s*(\S+)/m.exec(output)?.[1];
    const home = /^\s*java\.home\s*=\s*(.+)/m.exec(output)?.[1].trim();
    const major = Number(version?.split(".")[0]);
    if (code === 0 && home && version && existsSync(join(home, "bin", javacName))) return { home, version, major };
  } catch { /* Check the other installed JDKs if this executable cannot start. */ }
  return null;
}

export async function androidJava(env: NodeJS.ProcessEnv) {
  const pathKey = windows ? Object.keys(env).find(name => name.toUpperCase() === "PATH") ?? "PATH" : "PATH";
  const userHome = env.USERPROFILE || env.HOME;
  const programFiles = env.ProgramFiles || env.PROGRAMFILES || (windows ? "C:\\Program Files" : "");
  const studio = windows ? join(programFiles, "Android", "Android Studio", "jbr")
    : process.platform === "darwin" ? "/Applications/Android Studio.app/Contents/jbr/Contents/Home" : "/opt/android-studio/jbr";
  const roots = userHome ? [join(userHome, ".jdks")] : [];
  if (windows) roots.push(...["Java", "Eclipse Adoptium", "Microsoft", "Amazon Corretto"].map(name => join(programFiles, name)));
  else roots.push(process.platform === "darwin" ? "/Library/Java/JavaVirtualMachines" : "/usr/lib/jvm");
  const homes = [env.JAVA_HOME, env.JAVA_HOME_21_X64, studio, ...roots.flatMap(installations)].filter((home): home is string => Boolean(home));
  const candidates = homes.map(home => join(home.trim().replace(/^"(.*)"$/, "$1"), "bin", javaName));
  const pathJava = Bun.which("java", { PATH: env[pathKey] });
  if (pathJava) candidates.push(pathJava);
  const checked: string[] = [];
  let selected: Awaited<ReturnType<typeof inspectJava>> = null;
  for (const executable of new Set(candidates)) {
    if (!existsSync(executable)) continue;
    const candidate = await inspectJava(executable, env);
    if (!candidate) { checked.push(`'${executable}' could not start as a JDK`); continue; }
    checked.push(`Java ${candidate.version} at '${candidate.home}'`);
    if (candidate.major === 21) { selected = candidate; break; }
    if (candidate.major >= 22 && candidate.major <= 24) selected ??= candidate;
  }
  if (!selected) {
    throw new Error(`No compatible Java JDK was found. ${checked.length ? `Found ${checked.join("; ")}. ` : ""}This project needs JDK 21 or a compatible JDK 22-24 for Gradle 8.14.3. Install JDK 21 (for example Eclipse Temurin), then set JAVA_HOME to its folder, or install it in '${userHome ? join(userHome, ".jdks") : "your system JDK folder"}'. Run bun run android:deploy --alongside again.`);
  }
  env.JAVA_HOME = selected.home;
  env[pathKey] = join(selected.home, "bin") + delimiter + (env[pathKey] || "");
  return selected;
}
