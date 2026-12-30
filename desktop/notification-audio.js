import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { notificationSoundSamples } from "../src/notifications.ts";
import { notificationPatternSamples } from "../src/notification-pattern.ts";
/** @import { NotificationPattern } from "../src/notification-pattern.ts" */
/** @import { NotificationSound } from "../src/notifications.ts" */

export function notificationPatternWave(/** @type {NotificationPattern} */ pattern, /** @type {number} */ gain, maximumSeconds = 30) {
  const samples = notificationPatternSamples(pattern, gain, maximumSeconds);
  const result = Buffer.alloc(44 + samples.length * 2);
  result.write("RIFF", 0); result.writeUInt32LE(result.length - 8, 4); result.write("WAVEfmt ", 8);
  result.writeUInt32LE(16, 16); result.writeUInt16LE(1, 20); result.writeUInt16LE(1, 22);
  result.writeUInt32LE(8000, 24); result.writeUInt32LE(16000, 28); result.writeUInt16LE(2, 32); result.writeUInt16LE(16, 34);
  result.write("data", 36); result.writeUInt32LE(samples.length * 2, 40);
  for (let idx = 0; idx < samples.length; idx++) result.writeInt16LE(samples[idx], 44 + idx * 2);
  return result;
}

export function notificationWave(/** @type {NotificationSound} */ sound, /** @type {number} */ seconds, /** @type {number} */ gain, gapSeconds = 0) {
  const samples = notificationSoundSamples(sound, seconds);
  const gapSamples = Math.round(Math.max(0, Math.min(30, gapSeconds)) * 8000);
  const count = gapSamples > 0 ? samples.length * 2 + gapSamples : samples.length;
  const result = Buffer.alloc(44 + count * 2);
  result.write("RIFF", 0); result.writeUInt32LE(result.length - 8, 4); result.write("WAVEfmt ", 8);
  result.writeUInt32LE(16, 16); result.writeUInt16LE(1, 20); result.writeUInt16LE(1, 22);
  result.writeUInt32LE(8000, 24); result.writeUInt32LE(16000, 28); result.writeUInt16LE(2, 32); result.writeUInt16LE(16, 34);
  result.write("data", 36); result.writeUInt32LE(count * 2, 40);
  const fade = Math.min(samples.length / 2, 1600);
  const amplitude = Math.min(1, Math.max(0, gain));
  for (let idx = 0; idx < samples.length; idx++) result.writeInt16LE(Math.round(samples[idx] * amplitude * Math.min(1, idx / fade, (samples.length - 1 - idx) / fade)), 44 + idx * 2);
  if (gapSamples > 0) result.copy(result, 44 + (samples.length + gapSamples) * 2, 44, 44 + samples.length * 2);
  return result;
}

/** @import { ProcessOptions } from "./types.d.ts" */
/** @param {string} profile @param {ProcessOptions} [options] */
export function createNotificationAudio(/** @type {string} */ profile, options = {}) {
  const platform = options.platform ?? process.platform;
  const launch = options.spawn ?? spawn;
  const which = options.which ?? ((/** @type {string} */ name) => Bun.which(name));
  let /** @type {import("node:child_process").ChildProcess | null | undefined} */ child;
  let closed = false;
  let generation = 0;
  function stop() { generation++; child?.kill(); child = null; }
  return {
    async play(/** @type {any} */ effect) {
      if (closed) return;
      stop();
      const request = generation;
      const wave = effect.pattern ? notificationPatternWave(effect.pattern, effect.gain, effect.type === "signal-start" ? effect.seconds : 30) : notificationWave(effect.sound ?? "brown", effect.seconds, effect.gain, effect.gapSeconds);
      let executable, args, /** @type {string | Buffer | undefined} */ input;
      if (platform === "win32") {
        executable = "powershell.exe";
        args = ["-NoProfile", "-NonInteractive", "-Command", "$bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd());$stream=[IO.MemoryStream]::new($bytes);$sound=[Media.SoundPlayer]::new($stream);$sound.PlaySync();$sound.Dispose();$stream.Dispose()"];
        input = wave.toString("base64");
      } else if (platform === "darwin") {
        const directory = join(profile, "notification-audio");
        await mkdir(directory, { recursive: true });
        const path = join(directory, "sound.wav");
        await writeFile(path, wave, { mode: 0o600 });
        executable = "/usr/bin/afplay"; args = [path];
      } else {
        executable = which("aplay");
        if (!executable) throw new Error("Cannot play the notification sound. Install aplay or use speech. / Не удалось проиграть оповещение. Установите aplay или включите озвучивание.");
        args = ["-q"]; input = wave;
      }
      if (closed || generation !== request) return;
      await new Promise((resolve, reject) => {
        const process = launch(executable, args, { stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
        child = process;
        const timer = setTimeout(() => { process.kill(); }, 35000);
        const finish = (/** @type {Error | null} */ error) => { clearTimeout(timer); if (child === process) child = null; if (error) reject(error); else resolve(undefined); };
        process.on("error", () => finish(new Error("Cannot play the notification sound. Check audio output and try again. / Не удалось проиграть оповещение. Проверьте вывод звука и повторите.")));
        process.on("exit", (/** @type {number | null} */ code, /** @type {string | null} */ signal) => finish(code === 0 || signal ? null : new Error("Cannot play the notification sound. Check audio output and try again. / Не удалось проиграть оповещение. Проверьте вывод звука и повторите.")));
        process.stdin.on("error", () => {});
        process.stdin.end(input);
      });
    },
    stop,
    close() { closed = true; stop(); },
  };
}
