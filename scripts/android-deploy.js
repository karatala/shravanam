import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runAndroidDeploy } from "../vendor/shared/tools/android/android-deploy.ts";
import { installedPackages } from "./installed-packages.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const args = Bun.argv.slice(2);
const rebuild = args.includes("--rebuild");

// The shared tool uses the last APK again when the Git sources did not change. It does not see node_modules, so other installed packages need a new APK too.
const recordPath = join(root, "tmp", "android-packages.txt");
const packages = await installedPackages(root);
const saved = await Bun.file(recordPath).text().catch(() => "");
if (saved !== packages && !rebuild && !args.includes("--help")) args.push("--rebuild");

// The shared tool finds ADB, the ready devices and Java, then installs the APK. Shravanam owns its two application names and the build step.
await runAndroidDeploy({
  root, appName: "Shravanam", alongsideName: "Shravanam Dev",
  async build({ alongside, gradle, run }) {
    if (await run([process.execPath, "run", "prepare:android", ...(rebuild ? ["--rebuild"] : [])]) !== 0) return false;
    // The unit tests of the player run first in the same Gradle call: a failed test stops the build, so no untested APK goes to a phone.
    const code = await run([...gradle, ":shravanam-player:testDebugUnitTest", ":app:assembleDebug", `-PshravanamAlongside=${alongside}`], join(root, "android"));
    if (code !== 0) console.error("The Android tests or the debug build failed, so no APK was installed. The failed tests are listed above and in android/shravanam-player/build/reports/tests/testDebugUnitTest/index.html. Fix them, then run bun run android:deploy again.");
    if (code === 0 && await installedPackages(root) === packages) await Bun.write(recordPath, packages);
    return code;
  },
}, args);
