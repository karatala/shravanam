import { expect, test } from "bun:test";
import { copyFile, cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { tapeCorrection } from "../src/playback.ts";
import { sourceToolbar } from "../src/source-toolbar.ts";
import { iconPaths } from "../src/icon-paths.ts";

async function fixture() {
  await mkdir(resolve("tmp"), { recursive: true });
  const directory = await mkdtemp(join(resolve("tmp"), "android-prepare-"));
  await Promise.all(["scripts", "dist", "android"].map(name => mkdir(join(directory, name))));
  for (const filename of ["scripts/prepare-mobile.js", "scripts/android-dev.js", "capacitor.config.ts"]) await copyFile(filename, join(directory, filename));
  await writeFile(join(directory, "dist/index.html"), "fixture");
  await writeFile(join(directory, "scripts/prepare-android.js"), 'export async function applyAndroidPlayer() { await Bun.write("overlay-applied", "yes"); }');
  await writeFile(join(directory, "record-commands.js"), `
    import { readFileSync, writeFileSync, existsSync } from "node:fs";
    Bun.spawn = (args, options) => {
      const calls = existsSync("calls.json") ? JSON.parse(readFileSync("calls.json", "utf8")) : [];
      calls.push({ args, url: options.env.SHRAVANAM_ANDROID_DEV_URL ?? null });
      writeFileSync("calls.json", JSON.stringify(calls));
      return { exited: Promise.resolve(0) };
    };
  `);
  return directory;
}

async function run(directory, args, developmentUrl) {
  const env = { ...process.env };
  delete env.SHRAVANAM_ANDROID_DEV_URL;
  if (developmentUrl !== undefined) env.SHRAVANAM_ANDROID_DEV_URL = developmentUrl;
  const child = Bun.spawn([process.execPath, ...args], { cwd: directory, env, stdout: "pipe", stderr: "pipe" });
  const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
  return { code, stdout, stderr };
}

function prepareArgs(...options) {
  return ["--preload", "./record-commands.js", "scripts/prepare-mobile.js", "android", ...options];
}

test("normal Android preparation removes a stale dev URL before sync and applies the native overlay", async () => {
  const directory = await fixture();
  const result = await run(directory, prepareArgs(), "invalid inherited value");
  expect(result.code).toBe(0);
  const calls = JSON.parse(await readFile(join(directory, "calls.json"), "utf8"));
  expect(calls).toHaveLength(2);
  expect(calls[0].args.slice(1)).toEqual(["scripts/build-web.js"]);
  expect(calls[1].args.slice(-3)).toEqual(["cap", "sync", "android"]);
  expect(calls[1].url).toBeNull();
  expect(await readFile(join(directory, "overlay-applied"), "utf8")).toBe("yes");
});

test("Android dev preparation passes the explicit URL to Capacitor, ahead of an environment override", async () => {
  const directory = await fixture();
  const result = await run(directory, prepareArgs("--dev", "--url", "http://192.168.1.20:3001/"), "http://10.1.2.3:3001");
  expect(result.code).toBe(0);
  const calls = JSON.parse(await readFile(join(directory, "calls.json"), "utf8"));
  expect(calls[1].url).toBe("http://192.168.1.20:3001");
  expect(result.stdout).toContain("Android development URL: http://192.168.1.20:3001");
});

test("Android dev preparation accepts a local environment URL", async () => {
  const directory = await fixture();
  const result = await run(directory, prepareArgs("--dev"), "http://10.1.2.3:3001");
  expect(result.code).toBe(0);
  expect(JSON.parse(await readFile(join(directory, "calls.json"), "utf8"))[1].url).toBe("http://10.1.2.3:3001");
});

test("--rebuild goes to the web build", async () => {
  const directory = await fixture();
  expect((await run(directory, prepareArgs("--rebuild"))).code).toBe(0);
  expect(JSON.parse(await readFile(join(directory, "calls.json"), "utf8"))[0].args.slice(1)).toEqual(["scripts/build-web.js", "--rebuild"]);
});

test("invalid dev URLs and preparation options fail before invoking Capacitor", async () => {
  for (const options of [["--dev", "--url", "https://example.com"], ["--url", "http://192.168.1.20:3001"], ["--dev", "--dev"], ["--dev", "--url"]]) {
    const directory = await fixture();
    const result = await run(directory, prepareArgs(...options));
    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain("Cannot use");
    expect(await Bun.file(join(directory, "calls.json")).exists()).toBe(false);
    expect(await Bun.file(join(directory, "overlay-applied")).exists()).toBe(false);
  }
});

test("Capacitor config enables remote HTTP only with a validated dev URL", async () => {
  const directory = await fixture();
  const args = ["-e", 'console.log(JSON.stringify((await import("./capacitor.config.ts")).default))'];
  const bundled = await run(directory, args);
  expect(bundled.code).toBe(0);
  expect(JSON.parse(bundled.stdout).server).toBeUndefined();
  const development = await run(directory, args, "http://192.168.1.20:3001/");
  expect(development.code).toBe(0);
  expect(JSON.parse(development.stdout).server).toEqual({ url: "http://192.168.1.20:3001", cleartext: true });
  const invalid = await run(directory, args, "http://example.com:3001");
  expect(invalid.code).not.toBe(0);
  expect(invalid.stderr).toContain("Cannot use Android development URL");
});

test("standard Android preparation includes runtime server settings and the debug-only HTTP overlay", async () => {
  const directory = await fixture();
  await mkdir(join(directory, "src"));
  await mkdir(join(directory, "native"));
  await cp("native/android", join(directory, "native/android"), { recursive: true });
  await cp("src", join(directory, "src"), { recursive: true });
  await copyFile("scripts/prepare-sleep.js", join(directory, "scripts/prepare-sleep.js"));
  await copyFile("scripts/prepare-background.js", join(directory, "scripts/prepare-background.js"));
  await copyFile("scripts/prepare-video.js", join(directory, "scripts/prepare-video.js"));
  await copyFile("scripts/prepare-android.js", join(directory, "scripts/prepare-android.js"));
  await copyFile("scripts/native-profile.js", join(directory, "scripts/native-profile.js"));
  await copyFile("scripts/android-manifest.js", join(directory, "scripts/android-manifest.js"));
  await mkdir(join(directory, "android/app/src/main"), { recursive: true });
  await writeFile(join(directory, "android/app/src/main/AndroidManifest.xml"), '<application android:allowBackup="true"></application>');
  await writeFile(join(directory, "android/settings.gradle"), "// fixture settings\n");
  await mkdir(join(directory, "android/app/src/main/res/mipmap-mdpi"), { recursive: true });
  await writeFile(join(directory, "android/app/src/main/res/mipmap-mdpi/ic_launcher.png"), "template");
  await writeFile(join(directory, "android/app/build.gradle"), "// fixture app\n");
  // Each Capacitor project has this template file. The launch theme is copied from the Capacitor template.
  await mkdir(join(directory, "android/app/src/main/res/values"));
  await writeFile(join(directory, "android/app/src/main/res/values/styles.xml"), '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">\n        <item name="android:background">@drawable/splash</item>\n    </style>\n</resources>\n');
  const result = await run(directory, prepareArgs());
  expect(result.code).toBe(0);
  expect(await readFile(join(directory, "android/app/src/main/AndroidManifest.xml"), "utf8")).toContain('android:allowBackup="false"');
  const styles = await readFile(join(directory, "android/app/src/main/res/values/styles.xml"), "utf8");
  expect(styles).not.toContain("@drawable/splash");
  expect(styles).toContain('<item name="windowSplashScreenBackground">#000000</item>');
  expect(styles).toContain('<item name="windowSplashScreenAnimatedIcon">@android:color/transparent</item>');
  const modulePath = join(directory, "android/shravanam-player");
  const appResources = join(directory, "android/app/src/main/res");
  for (const name of ["ic_launcher", "ic_launcher_round"]) {
    const adaptive = await readFile(join(appResources, `mipmap-anydpi-v26/${name}.xml`), "utf8");
    for (const layer of ["background", "foreground", "monochrome"]) {
      expect(adaptive).toContain(`<${layer} android:drawable="@drawable/shravanam_launcher_${layer}"`);
      expect(await Bun.file(join(appResources, `drawable/shravanam_launcher_${layer}.xml`)).exists()).toBe(true);
    }
    for (const [density, size] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
      const png = await readFile(join(appResources, `mipmap-${density}/${name}.png`));
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size]);
      expect(png).not.toEqual(Buffer.from("template"));
    }
  }
  expect(await readFile(join(modulePath, "src/main/res/drawable/shravanam_notification.xml"), "utf8")).toContain("#FFFFFFFF");
  expect(JSON.parse(await readFile(join(modulePath, "src/main/res/raw/shravanam_source_toolbar.json"), "utf8"))).toEqual(sourceToolbar);
  for (const [name, icon] of Object.entries({ back: "back", forward: "browserForward", refresh: "refresh", search: "search", chevron_down: "expand", volume: "volume", video: "watch", download: "download", playlist: "playlist", history: "history", tune: "effects", check: "check", close: "close" })) {
    const vector = await readFile(join(modulePath, `src/main/res/drawable/shravanam_browser_${name}.xml`), "utf8");
    expect(vector).toContain('android:viewportWidth="24"'); expect(vector).toContain('android:viewportHeight="24"'); expect(vector).toContain(`android:pathData="${iconPaths[icon]}"`);
  }
  expect(await readFile(join(modulePath, "src/main/res/raw/shravanam_media.js"), "utf8")).toContain("shravanamMedia");
  expect(await readFile(join(modulePath, "src/main/res/raw/shravanam_feeds.js"), "utf8")).toContain("shravanamSourceFeeds");
  expect(await readFile(join(directory, "android/app/src/main/java/org/karatala/shravanam/MainActivity.java"), "utf8")).toContain("SourceFeedsPlugin.class");
  expect(JSON.parse(await readFile(join(modulePath, "src/main/res/raw/shravanam_download_policy.json"), "utf8"))).toMatchObject({ autoAudio: true, cacheBytes: 4294967296, saveAfterSeconds: 30 });
  const runtime = {};
  runInNewContext(await readFile(join(modulePath, "src/main/res/raw/shravanam_sleep.js"), "utf8"), runtime);
  const siteMetadata = JSON.parse(runtime.shravanamSourceScriptPolicy(JSON.stringify({type:"parse",name:"cleanup.js",source:"// ==UserScript==\n// @name Cleanup\n// @match https://example.com/*\n// @grant none\n// ==/UserScript==\nwindow.cleaned=true;"})));
  expect(siteMetadata.matches).toEqual(["https://example.com/*"]);
  expect(siteMetadata.runAt).toBe("document-end");
  const context = { mediaId: "book", time: 0, playing: true, volume: 100, screenLocked: true };
  const step = (type, command, seconds) => JSON.parse(runtime.shravanamSleep(JSON.stringify({ type, command, context, elapsedMs: seconds * 1000, wallMs: 1000000 + seconds * 1000 })));
  const defaults = step("init", null, 0).state;
  step("command", { type: "configure", settings: { ...defaults.settings, firstMinutes: 3, repeatMinutes: 1, repeats: 2 }, speech: defaults.speech }, 0);
  step("command", { type: "start" }, 0);
  let markers;
  const effects = [];
  for (let second = 1; second <= 315; second++) {
    context.time = second;
    const result = step("tick", null, second);
    if (result.saved) markers = result.saved.markers;
    for (const effect of result.effects) {
      effects.push(effect.type);
      if (effect.type === "volume") context.volume = effect.value;
    }
  }
  expect(effects.filter(type => type === "signal-start")).toHaveLength(3);
  expect(effects.at(-1)).toBe("pause");
  expect(markers.book).toEqual({ mediaId: "book", time: 180, pausedAt: 315, resumePending: true });
  expect(JSON.parse(runtime.shravanamHistory(JSON.stringify({ mediaId: "book", position: 0, playing: true, now: 1000 })))).toBeNull();
  expect(JSON.parse(runtime.shravanamHistory(JSON.stringify({ mediaId: "book", position: 1, playing: true, now: 2000 }))).value.to).toBe(1);
  const modes = {};
  runInNewContext(await readFile(join(modulePath, "src/main/res/raw/shravanam_playback_modes.js"), "utf8"), modes);
  const mode = request => JSON.parse(modes.shravanamPlaybackModes(JSON.stringify(request))).value;
  expect(mode({ type: "next-repeat", value: "off" })).toBe("queue");
  expect(mode({ type: "repeat", value: "all" })).toBeNull();
  expect(mode({ type: "ab-loop", loop: { start: 10 }, time: 25, duration: 100 })).toEqual({ start: 10, end: 25 });
  expect(mode({ type: "ab-loop", loop: null, time: 25, duration: 100 })).toEqual({ start: 25 });
  expect(mode({ type: "shuffle", length: 5, idx: 2 })[0]).toBe(2);
  expect(mode({ type: "order", order: [0, 0], length: 2 })).toBeNull();
  expect(mode({ type: "order", length: 2 })).toBeNull();
  expect(mode({ type: "sequence", length: 3, idx: 2, order: null, repeat: "queue", direction: 1 })).toEqual([0, 1, 2]);
  expect(mode({ type: "insert", order: [1, 0], idx: 1, insertion: 2, count: 1 })).toEqual([1, 2, 0]);
  expect(mode({ type: "move", order: [2, 0, 3, 1], from: 1, to: 3 })).toEqual([1, 0, 2, 3]);
  expect(mode({ type: "move", order: [2, 0, 3, 1], from: 1 })).toEqual([1, 0, 2]);
  expect(mode({ type: "pick", order: [0, 3, 1, 2], idx: 0, chosen: 2 })).toEqual([0, 2, 3, 1]);
  const buttons = mode({ type: "default-buttons" });
  expect(buttons).toEqual({ backSecondary: "none", back: "seek-back", forward: "seek-forward", forwardSecondary: "bookmark" });
  expect(mode({ type: "buttons", value: buttons })).toEqual(buttons);
  expect(mode({ type: "buttons", value: {} })).toBeNull();
  for (const [name, icon] of Object.entries({ bookmark: "bookmarkAdd", ab: "abLoop", ab_start: "abLoopStart", ab_on: "abLoopOn" })) expect(await readFile(join(modulePath, `src/main/res/drawable/shravanam_action_${name}.xml`), "utf8")).toContain(`android:pathData="${iconPaths[icon]}"`);
  const tapeLimits = await readFile(join(modulePath, "src/main/java/org/karatala/shravanam/player/TapeCorrection.java"), "utf8");
  for (const [name, value] of Object.entries(tapeCorrection)) expect(tapeLimits).toContain(`static final int ${name.toUpperCase()} = ${value};`);
  const debugManifest = await readFile(join(modulePath, "src/debug/AndroidManifest.xml"), "utf8");
  expect(debugManifest).toContain('android:usesCleartextTraffic="true"');
  const mainManifest = await readFile(join(modulePath, "src/main/AndroidManifest.xml"), "utf8");
  // Site pages, media and downloads may fall back to plain HTTP after HTTPS failed.
  expect(mainManifest).toContain('android:usesCleartextTraffic="true"');
  expect(mainManifest).toContain('android:mimeType="text/plain"');
  // YouTube video links go to an alias that Settings can turn off; youtu.be and the video paths of youtube.com only.
  expect(mainManifest).toContain('android:name="org.karatala.shravanam.YouTubeLinks" android:targetActivity="org.karatala.shravanam.MainActivity"');
  for (const host of ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"]) expect(mainManifest).toContain(`android:host="${host}"`);
  expect(mainManifest).toContain('android:scheme="https" android:host="youtu.be"');
  expect(mainManifest).toContain('android:path="/watch"');
  expect(mainManifest.indexOf("org.karatala.shravanam.YouTubeLinks")).toBeGreaterThan(mainManifest.indexOf('android:name="org.karatala.shravanam.MainActivity"'));
  expect(await Bun.file(join(modulePath, "src/test/java/org/karatala/shravanam/player/SharedYouTubeIntentTest.java")).exists()).toBe(true);
  expect(mainManifest).toContain('android:extractNativeLibs="true"');
  expect(mainManifest).toContain('android:name="org.karatala.shravanam.player.NativeVideoActivity" android:exported="false"');
  expect(mainManifest).toContain('android:name="org.karatala.shravanam.player.SourceBrowserActivity" android:exported="false"');
  expect(mainManifest).toContain('android:name="org.karatala.shravanam.player.BackgroundTransferService" android:exported="false" android:foregroundServiceType="dataSync"');
  expect(mainManifest).toContain('android:name="org.karatala.shravanam.player.BackgroundJobService" android:exported="false" android:permission="android.permission.BIND_JOB_SERVICE"');
  expect(mainManifest).toContain('android.permission.RECEIVE_BOOT_COMPLETED');
  expect(mainManifest).toContain('android.permission.ACCESS_NETWORK_STATE');
  const background = {};
  runInNewContext(await readFile(join(modulePath, "src/main/res/raw/shravanam_background.js"), "utf8"), background);
  runInNewContext(await readFile(join(modulePath, "src/main/res/raw/shravanam_transfers.js"), "utf8"), background);
  expect(() => background.shravanamBackground('{"type":"project-clear","store":"broken","expectedPending":{"positions":{}}}', () => "0".repeat(64))).toThrow();
  expect(JSON.parse(background.shravanamTransferUserCommand('{"type":"complete","id":"t1","generation":1,"bytes":0}'))).toEqual({valid:false});
  expect(await Bun.file(join(modulePath, "src/test/java/org/karatala/shravanam/player/TransferPrefixTest.java")).exists()).toBe(true);
  expect(mainManifest).toContain('android.permission.FOREGROUND_SERVICE_DATA_SYNC');
  expect(mainManifest).toContain('android.permission.POST_NOTIFICATIONS');
  expect(mainManifest).toContain('android:name="org.karatala.shravanam.player.ResumeMediaButtonReceiver" android:exported="true"');
  expect(mainManifest).toContain('android:name="android.intent.action.MEDIA_BUTTON"');
  expect(await readFile(join(modulePath, "src/main/res/layout/shravanam_video.xml"), "utf8")).toContain('app:surface_type="texture_view"');
  expect(await readFile(join(directory, "android/app/build.gradle"), "utf8")).toContain("useLegacyPackaging = true");
  expect(await Bun.file(join(modulePath, "src/main/java/org/karatala/shravanam/player/YouTubeResolver.java")).exists()).toBe(true);
  for (const name of ["SourceScripts", "FolderPlugin"]) expect(await Bun.file(join(modulePath, `src/main/java/org/karatala/shravanam/player/${name}.java`)).exists()).toBe(true);
  expect(await Bun.file(join(modulePath,"src/test/java/org/karatala/shravanam/player/SourceScriptsTest.java")).exists()).toBe(true);
  for (const name of ["YouTubeRuntime", "YouTubeHttp"]) expect(await Bun.file(join(modulePath, `src/main/java/org/karatala/shravanam/player/${name}.java`)).exists()).toBe(true);
  for (const name of ["YouTubeRuntimeTest", "YouTubeHttpTest"]) expect(await Bun.file(join(modulePath, `src/test/java/org/karatala/shravanam/player/${name}.java`)).exists()).toBe(true);
  expect(await readFile(join(modulePath, "src/main/res/raw/shravanam_ytdlp.zip"))).toEqual(await readFile("native/android/player/src/main/res/raw/shravanam_ytdlp.zip"));
  expect(JSON.parse(await readFile(join(modulePath, "src/main/res/raw/shravanam_extractor.json"), "utf8")).version).toBe("2026.12.12");
  expect(await Bun.file(join(modulePath, "src/main/assets/licenses/yt-dlp-NOTICE.txt")).exists()).toBe(true);
  expect(await Bun.file(join(modulePath, "src/main/java/org/karatala/shravanam/player/DevelopmentServer.java")).exists()).toBe(true);
  expect(await Bun.file(join(modulePath, "src/test/java/org/karatala/shravanam/player/DevelopmentServerUrlTest.java")).exists()).toBe(true);
  expect(await Bun.file(join(modulePath, "src/test/java/org/karatala/shravanam/player/SystemControlsTest.java")).exists()).toBe(true);
  expect(await Bun.file(join(modulePath, "src/test/java/org/karatala/shravanam/player/PlaybackResumeTest.java")).exists()).toBe(true);
  expect(await Bun.file(join(modulePath, "src/test/java/org/karatala/shravanam/player/DiagnosticLogTest.java")).exists()).toBe(true);
  expect(await Bun.file(join(modulePath, "src/main/java/org/karatala/shravanam/player/PlaybackDiagnostics.java")).exists()).toBe(true);
  expect(await Bun.file(join(modulePath, "src/main/java/org/karatala/shravanam/player/DiagnosticLog.java")).exists()).toBe(true);
  for (const name of ["DownloadService", "OfflineDownloads", "DownloadProtocol"]) expect(await Bun.file(join(modulePath, `src/main/java/org/karatala/shravanam/player/${name}.java`)).exists()).toBe(true);
  for (const name of ["OfflineDownloadsTest", "DownloadProtocolTest"]) expect(await Bun.file(join(modulePath, `src/test/java/org/karatala/shravanam/player/${name}.java`)).exists()).toBe(true);
  expect(await readFile(join(modulePath, "build.gradle"), "utf8")).toContain("io.github.junkfood02.youtubedl-android:ffmpeg:0.18.1");
  expect(await readFile(join(modulePath, "build.gradle"), "utf8")).toContain("androidx.media3:media3-inspector:1.11.1");
  expect(await Bun.file(join(modulePath, "src/main/java/org/karatala/shravanam/player/ResumeMediaButtonReceiver.java")).exists()).toBe(true);
  expect(await Bun.file(join(modulePath, "src/main/java/org/karatala/shravanam/player/SavedPlayback.java")).exists()).toBe(true);
  expect(await readFile(join(modulePath, "src/main/res/values/strings.xml"), "utf8")).toContain('name="shravanam_playback_channel"');
  expect(await readFile(join(modulePath, "src/main/res/values-ru/strings.xml"), "utf8")).toContain('name="shravanam_playback_channel"');
  expect(await readFile(join(modulePath, "src/main/res/values/strings.xml"), "utf8")).toContain('name="shravanam_download_channel"');
  expect(await readFile(join(modulePath, "src/main/res/values-ru/strings.xml"), "utf8")).toContain('name="shravanam_download_channel"');
  expect(await readFile(join(directory, "android/app/src/main/java/org/karatala/shravanam/MainActivity.java"), "utf8")).toContain("DevelopmentServer.configuration(this)");
  expect(await readFile(join(directory,"android/app/src/main/java/org/karatala/shravanam/MainActivity.java"),"utf8")).toContain("this.registerPlugin(org.karatala.shravanam.player.FolderPlugin.class)");
  const appGradle = await readFile(join(directory, "android/app/build.gradle"), "utf8");
  expect(appGradle).toContain("providers.gradleProperty('shravanamAlongside').getOrNull() == 'true'");
  expect(appGradle).toContain("applicationIdSuffix '.dev'");
}, 15000);
