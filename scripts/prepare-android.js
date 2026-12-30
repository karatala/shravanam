import { prepareSleepAssets } from "./prepare-sleep.js";
import { prepareBackgroundAssets } from "./prepare-background.js";
import { prepareVideoAssets } from "./prepare-video.js";
import { nativeProfileOptions } from "./native-profile.js";
import { writeAndroidProfile } from "@karatala/karatala-ts/app-data-folder/prepare";
import { applyAndroidLaunchScreen } from "@karatala/karatala-ts/android-launch-screen/prepare";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { withoutAndroidBackup } from "./android-manifest.js";
import { dirname } from "node:path";
import { mediaExtensions, mediaKind, tapeCorrection } from "../src/playback.ts";
import { metadataOptions } from "../src/youtube-library.ts";
import { defaultDownloadPreferences, mediaCachePolicy } from "../src/offline-downloads.ts";
import { sourceToolbar } from "../src/source-toolbar.ts";
import { iconPaths } from "../src/icon-paths.ts";

const vector = icon => `<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24"><path android:fillColor="#FFFFFFFF" android:pathData="${iconPaths[icon]}" /></vector>\n`;

export async function applyAndroidPlayer() {
  const modulePath = "android/shravanam-player";
  await cp("native/android/player", modulePath, { recursive: true });
  await writeAndroidProfile(`${modulePath}/src/main/java`, nativeProfileOptions);
  const mediaTypes = `${modulePath}/src/main/res/raw/shravanam_media_types.json`;
  await mkdir(dirname(mediaTypes), { recursive: true });
  await writeFile(`${modulePath}/src/main/res/raw/shravanam_source_toolbar.json`, JSON.stringify(sourceToolbar));
  const drawables = `${modulePath}/src/main/res/drawable`;
  await mkdir(drawables, { recursive: true });
  for (const [name, icon] of Object.entries({ back: "back", forward: "browserForward", refresh: "refresh", search: "search", chevron_down: "expand", volume: "volume", video: "watch", download: "download", playlist: "playlist", history: "history", tune: "effects", check: "check", close: "close" })) {
    await writeFile(`${drawables}/shravanam_browser_${name}.xml`, vector(icon));
  }
  for (const [name, icon] of Object.entries({ bookmark: "bookmarkAdd", ab: "abLoop", ab_start: "abLoopStart", ab_on: "abLoopOn" })) await writeFile(`${drawables}/shravanam_action_${name}.xml`, vector(icon));
  await writeFile(`${modulePath}/src/main/res/raw/shravanam_download_policy.json`, JSON.stringify({ ...defaultDownloadPreferences, ...mediaCachePolicy }));
  await writeFile(`${modulePath}/src/main/res/raw/shravanam_youtube_metadata.json`, JSON.stringify(metadataOptions));
  await prepareSleepAssets(dirname(mediaTypes));
  await prepareBackgroundAssets(dirname(mediaTypes));
  await prepareVideoAssets(dirname(mediaTypes));
  await writeFile(mediaTypes, JSON.stringify(Object.fromEntries(mediaExtensions.map(extension => [extension, mediaKind(`media.${extension}`)]))));
  await writeFile(`${modulePath}/src/main/java/org/karatala/shravanam/player/TapeCorrection.java`, `// Generated from src/playback.ts.
package org.karatala.shravanam.player;

final class TapeCorrection {
    static final int MIN = ${tapeCorrection.min};
    static final int MAX = ${tapeCorrection.max};
    static final int NEUTRAL = ${tapeCorrection.neutral};
    private TapeCorrection() {}
}
`);
  const activity = "android/app/src/main/java/org/karatala/shravanam/MainActivity.java";
  await mkdir(dirname(activity), { recursive: true });
  await cp("native/android/MainActivity.java", activity);
  // Launcher icons replace the Capacitor template icons.
  await cp("native/android/app-res", "android/app/src/main/res", { recursive: true });
  await applyAndroidLaunchScreen("android");
  const manifest = "android/app/src/main/AndroidManifest.xml";
  await writeFile(manifest, withoutAndroidBackup(await readFile(manifest, "utf8")));
  const entries = [
    ["android/settings.gradle", "// Shravanam native player", "include ':shravanam-player'\nproject(':shravanam-player').projectDir = new File('./shravanam-player/')"],
    ["android/app/build.gradle", "// Shravanam native player", "dependencies { implementation project(':shravanam-player') }"],
    ["android/app/build.gradle", "// Shravanam extraction runtime", "android { packaging { jniLibs { useLegacyPackaging = true } } }"],
    ["android/app/build.gradle", "// Shravanam local debug copy", `if (providers.gradleProperty('shravanamAlongside').getOrNull() == 'true') {
    android.buildTypes.debug {
        applicationIdSuffix '.dev'
        resValue 'string', 'app_name', 'Shravanam Dev'
        resValue 'string', 'title_activity_main', 'Shravanam Dev'
    }
}`],
  ];
  for (const [filename, marker, content] of entries) {
    const source = await readFile(filename, "utf8");
    if (!source.includes(marker)) await writeFile(filename, `${source}\n${marker}\n${content}\n`);
  }
}
