import { expect, test } from "bun:test";
import { copyFile, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { basename, delimiter, join, resolve } from "node:path";

async function deploy({ args = [], devices = "phone\tdevice", serial = "", failure = "", jdkVersion = "21.0.9", studioVersion = null, pathVersion = null, javaHome = true, installedVersion = null } = {}) {
  await mkdir("tmp", { recursive: true });
  const directory = await mkdtemp(join(resolve("tmp"), "android-deploy-"));
  const sdk = join(directory, "sdk");
  const jdk = join(directory, "jdk");
  const sdkTools = join(sdk, "platform-tools");
  const jdkTools = join(jdk, "bin");
  const studio = join(directory, "Program Files", "Android", "Android Studio", "jbr");
  const pathJdk = join(directory, "path-jdk");
  const installedJdk = join(directory, ".jdks", "temurin-21");
  const apkDirectory = join(directory, "android", "app", "build", "outputs", "apk", "debug");
  const suffix = process.platform === "win32" ? ".exe" : "";
  await Promise.all(["scripts", "vendor/shared/tools/android", sdkTools, jdkTools, apkDirectory].map(path => mkdir(resolve(directory, path), { recursive: true })));
  await Promise.all([
    copyFile("scripts/android-deploy.js", join(directory, "scripts", "android-deploy.js")),
    copyFile("vendor/shared/tools/android/android-java.ts", join(directory, "vendor/shared/tools/android/android-java.ts")),
    writeFile(join(sdkTools, `adb${suffix}`), "fixture"),
    writeFile(join(jdkTools, `javac${suffix}`), "fixture"),
    writeFile(join(jdkTools, `java${suffix}`), "fixture"),
    writeFile(join(apkDirectory, "app-debug.apk"), "fixture APK"),
    writeFile(join(directory, "calls.jsonl"), ""),
    writeFile(join(directory, "mock.js"), `
      import { appendFileSync } from "node:fs";
      process.env.ProgramFiles = process.env.DEPLOY_TEST_PROGRAMFILES;
      const versions = JSON.parse(process.env.DEPLOY_TEST_JDKS);
      const originalWhich = Bun.which;
      Bun.which = (name, options) => name === "java" ? process.env.DEPLOY_TEST_PATH_JAVA || null : originalWhich(name, options);
      Bun.spawn = (args, options) => {
        appendFileSync("calls.jsonl", JSON.stringify({ args, cwd: options.cwd, javaHome: options.env.JAVA_HOME, path: options.env.PATH || options.env.Path, gradleOptions: options.env.GRADLE_OPTS }) + "\\n");
        const output = (value) => new Response(value).body;
        if (args[1] === "-XshowSettings:properties") {
          const installed = versions[args[0]];
          return { exited: Promise.resolve(installed ? 0 : 1), stdout: output(""), stderr: output(installed ? "    java.version = " + installed.version + "\\n    java.home = " + installed.home + "\\n" : "unavailable") };
        }
        if (args[1] === "devices") return { exited: Promise.resolve(0), stdout: output("List of devices attached\\n" + process.env.DEPLOY_TEST_DEVICES), stderr: output("") };
        if (args[3] === "install") {
          const mismatch = process.env.DEPLOY_TEST_FAILURE === "signature";
          return { exited: Promise.resolve(mismatch ? 1 : 0), stdout: output(mismatch ? "" : "Success\\n"), stderr: output(mismatch ? "INSTALL_FAILED_UPDATE_INCOMPATIBLE\\n" : "") };
        }
        const failed = args.includes(":app:assembleDebug") && process.env.DEPLOY_TEST_FAILURE === "gradle";
        return { exited: Promise.resolve(failed ? 1 : 0) };
      };
    `),
  ]);
  const versions = { [join(jdkTools, `java${suffix}`)]: { home: jdk, version: jdkVersion } };
  for (const [home, version] of [[studio, studioVersion], [pathJdk, pathVersion], [installedJdk, installedVersion]]) {
    if (!version) continue;
    await mkdir(join(home, "bin"), { recursive: true });
    await Promise.all(["java", "javac"].map(name => writeFile(join(home, "bin", name + suffix), "fixture")));
    versions[join(home, "bin", "java" + suffix)] = { home, version };
  }
  const shim = join(directory, "shims", "java" + suffix);
  if (pathVersion) {
    await mkdir(join(directory, "shims"));
    await writeFile(shim, "fixture shim");
    versions[shim] = { home: pathJdk, version: pathVersion };
  }
  const env = { ...process.env, ANDROID_HOME: sdk, JAVA_HOME: javaHome ? jdk : "", JAVA_HOME_21_X64: "", DEPLOY_TEST_PROGRAMFILES: join(directory, "Program Files"), USERPROFILE: directory, HOME: directory, ANDROID_SERIAL: serial, DEPLOY_TEST_DEVICES: devices, DEPLOY_TEST_FAILURE: failure, DEPLOY_TEST_JDKS: JSON.stringify(versions), DEPLOY_TEST_PATH_JAVA: pathVersion ? shim : "" };
  const child = Bun.spawn([process.execPath, "--preload", "./mock.js", "scripts/android-deploy.js", ...args], { cwd: directory, env, stdout: "pipe", stderr: "pipe" });
  const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
  const allCalls = (await readFile(join(directory, "calls.jsonl"), "utf8")).trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
  const calls = allCalls.filter(call => call.args[1] !== "-XshowSettings:properties");
  return { code, stdout, stderr, calls, directory, jdk, studio, pathJdk, installedJdk };
}

const gradleJava = result => process.platform === "win32" ? result.calls[2].gradleOptions : result.calls[2].args.join(" ");

test("local deployment prepares and builds the current tree before continuing the selected phone", async () => {
  const result = await deploy({ args: ["--alongside"], devices: "emulator-5554\tdevice\nphone\tdevice\nother\tunauthorized", serial: "phone" });
  expect(result.code).toBe(0);
  expect(result.stdout).toContain("Shravanam Dev is ready on phone.");
  expect(result.calls).toHaveLength(4);
  expect(result.calls[1].args.slice(1)).toEqual(["run", "prepare:android"]);
  expect(result.calls[2].cwd).toBe(join(result.directory, "android"));
  expect(result.calls[2].args.slice(-2)).toEqual([":app:assembleDebug", "-PshravanamAlongside=true"]);
  expect(gradleJava(result)).toContain(`-Dorg.gradle.java.home=${result.jdk}`);
  expect(result.calls[2].javaHome).toBe(result.jdk);
  expect(result.calls[2].path.startsWith(join(result.jdk, "bin") + delimiter)).toBe(true);
  expect(result.calls[3].args.slice(1, -1)).toEqual(["-s", "phone", "install", "-r"]);
  expect(basename(result.calls[3].args.at(-1))).toBe("app-debug.apk");
});

test("local deployment requires a ready, unambiguous ADB target before building", async () => {
  for (const options of [{ devices: "phone\tunauthorized" }, { devices: "phone\tdevice\nother\tdevice" }, { serial: "other" }]) {
    const result = await deploy(options);
    expect(result.code).toBe(1);
    expect(result.calls).toHaveLength(1);
    expect(result.stderr).toMatch(/No authorized Android device|Multiple Android devices|is not ready/);
  }
});

test("a failed debug build does not install an APK left by an earlier build", async () => {
  const result = await deploy({ failure: "gradle" });
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("Android debug build failed");
  expect(result.calls).toHaveLength(3);
});

test("a signing mismatch stops after the in-place update attempt and offers the separate app", async () => {
  const result = await deploy({ failure: "signature" });
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("bun run android:deploy --alongside");
  expect(result.calls).toHaveLength(4);
  expect(result.calls[2].args.slice(-2)).toEqual([":app:assembleDebug", "-PshravanamAlongside=false"]);
  expect(result.calls[3].args.slice(1, -1)).toEqual(["-s", "phone", "install", "-r"]);
});

test.skipIf(process.platform !== "win32")("Java 25 in JAVA_HOME falls back to a verified Android Studio JDK 21 before preparing the app", async () => {
  const result = await deploy({ jdkVersion: "25.0.4", studioVersion: "21.0.9" });
  expect(result.stderr).toBe("");
  expect(result.code).toBe(0);
  expect(result.stdout).toContain("Using Java 21.0.9");
  expect(result.calls[1].javaHome).toBe(result.studio);
  expect(gradleJava(result)).toContain(`-Dorg.gradle.java.home=${result.studio}`);
  expect(result.calls[2].javaHome).toBe(result.studio);
});

test("an incompatible JDK fails before preparation or installation and reports its version and recovery", async () => {
  for (const jdkVersion of ["25.0.4", "17.0.17"]) {
    const result = await deploy({ jdkVersion });
    expect(result.code).toBe(1);
    expect(result.calls).toHaveLength(1);
    expect(result.stderr).toContain(`Java ${jdkVersion}`);
    expect(result.stderr).toContain(result.jdk);
    expect(result.stderr).toContain("Install JDK 21");
  }
});

test("a PATH shim selects the real JDK home reported by Java", async () => {
  const result = await deploy({ jdkVersion: "25.0.4", pathVersion: "21.0.9", javaHome: false });
  expect(result.code).toBe(0);
  expect(result.calls[1].javaHome).toBe(result.pathJdk);
  expect(gradleJava(result)).toContain(`-Dorg.gradle.java.home=${result.pathJdk}`);
});

test("a supported Java 24 is accepted when JDK 21 is unavailable", async () => {
  const result = await deploy({ jdkVersion: "24.0.2" });
  expect(result.code).toBe(0);
  expect(result.stdout).toContain("Using Java 24.0.2");
});

test("JDK 21 in the user's .jdks folder takes priority over a compatible newer JAVA_HOME", async () => {
  const result = await deploy({ jdkVersion: "24.0.2", installedVersion: "21.0.9" });
  expect(result.code).toBe(0);
  expect(result.calls[1].javaHome).toBe(result.installedJdk);
  expect(gradleJava(result)).toContain(`-Dorg.gradle.java.home=${result.installedJdk}`);
});
