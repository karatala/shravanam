import { measureRecordingNoise } from "./noise-measurement.js";
import { defaultAudioEffects, mpvAudioEffectsFilter } from "../src/audio-effects.ts";
import { mpvClipFadeFilter } from "../src/clip.ts";
import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { access, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, join } from "node:path";
import { homedir, tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { playbackAudioRate, tapeCorrection } from "../src/playback.ts";
import { errorFacts } from "./error-facts.js";
/** @import { VideoTrack } from "./types.d.ts" */
/** @import { AudioEffectsSettings } from "../src/audio-effects.ts" */
/** @import { ClipFade } from "../src/playback.ts" */

export class MpvPlayer {
  constructor(/** @type {string} */ profile, /** @type {(event?: string) => void} */ onChange) {
    this.profile = profile;
    this.onChange = onChange;
    this.state = { time: 0, duration: 0, paused: true, speed: 1, loading: false, volume: 100 };
    /** @type {Map<number, { resolve: (value: any) => void, reject: (reason: unknown) => void, timer: ReturnType<typeof setTimeout> | undefined }>} */
    this.pending = new Map();
    this.sequence = 0;
    this.socket = null;
    this.disconnecting = null;
    this.process = null;
    this.starting = null;
    this.closed = false;
    this.loaded = false;
    this.ended = false;
    this.waitForLoad = null;
    this.backend = null;
    this.audioOnly = true;
    this.videoWindowOpen = false;
    this.executablePath = "";
    this.systemMediaOwner = false;
    this.mediaKeyDefault = undefined;
    this.mediaGeneration = 0;
    this.videoGeneration = 0;
    this.videoTrackId = null;
    /** @type {VideoTrack[]} */
    this.videoTracks = [];
    this.audioMaster = false;
    /** The subtitles of the library that lie over the video now. @type {string | null} */
    this.captionText = null;
    this.independentPitch = undefined;
    this.videoAdding = Promise.resolve();
    /** @type {string[]} */
    this.audioHeaders = [];
    this.audioSource = "";
    /** True when a part of the open stream did not arrive. media.js sets it. */
    this.streamBroken = () => false;
    /** The recording played when its stream stopped at a missing part. */
    this.gapPlaying = false;
    this.pausedAt = 0;
  }

  async setSystemMediaOwner(/** @type {boolean} */ active, platform = process.platform) {
    this.systemMediaOwner = Boolean(active);
    if (platform === "win32" || !this.socket || this.socket.destroyed || this.backend === "iina") return;
    try {
      if (this.mediaKeyDefault === undefined) this.mediaKeyDefault = await this.request(["get_property", "options/input-media-keys"]);
      if (typeof this.mediaKeyDefault === "boolean") await this.request(["set_property", "options/input-media-keys", this.systemMediaOwner ? false : this.mediaKeyDefault]);
    } catch { /* An older engine can lack this runtime option. Keep playback and its existing input configuration. */ }
  }

  async start() {
    if (this.disconnecting) await this.disconnecting;
    if (this.socket && !this.socket.destroyed) return;
    if (this.starting) return this.starting;
    this.starting = this.startProcess(this.backend === "iina" && !this.executablePath);
    try { await this.starting; }
    finally { this.starting = null; }
  }

  /** @returns {Promise<void>} */
  async startProcess(iinaOnly = false) {
    if (this.closed) throw new Error("Player is closed");
    this.independentPitch = undefined;
    const binaryName = process.platform === "win32" ? "mpv.exe" : "mpv";
    const candidates = [join(dirname(process.execPath), "mpv", binaryName), join(dirname(process.execPath), "..", "Resources", "mpv", "bin", binaryName), Bun.which(binaryName)];
    if (process.platform === "darwin") candidates.push("/opt/homebrew/bin/mpv", "/usr/local/bin/mpv", "/Applications/mpv.app/Contents/MacOS/mpv", join(homedir(), "Applications/mpv.app/Contents/MacOS/mpv"));
    let executable;
    for (const candidate of this.executablePath ? [this.executablePath] : iinaOnly ? [] : candidates.filter(candidate => candidate !== null)) {
      try { await access(candidate, constants.X_OK); executable = candidate; break; }
      catch { /* Try the next supported installation location. */ }
    }
    this.backend = "mpv";
    if (!executable && !this.executablePath && process.platform === "darwin") {
      for (const application of ["/Applications/IINA.app", join(homedir(), "Applications/IINA.app")]) {
        const candidate = join(application, "Contents/MacOS/IINA");
        try { await access(candidate, constants.X_OK); executable = candidate; this.backend = "iina"; break; }
        catch { /* Try the next IINA installation location. */ }
      }
    }
    if (!executable) { this.backend = null; throw Object.assign(new Error("No supported player was found"), { code: this.executablePath ? "player-path" : "missing-player", mediaName: this.executablePath || undefined }); }
    const configDirectory = join(this.profile, "mpv");
    await mkdir(configDirectory, { recursive: true });
    const defaults = {
      "mpv.conf": "# Shravanam playback defaults. Edit this file while the app is closed.\ncache=yes\ncache-on-disk=no\ndemuxer-max-bytes=128MiB\ndemuxer-max-back-bytes=32MiB\n",
      "input.conf": "# Bindings for the mpv video window. These are not global shortcuts.\nSPACE cycle pause\nLEFT seek -15\nRIGHT seek 30\n",
    };
    for (const [filename, content] of Object.entries(defaults)) {
      try { await writeFile(join(configDirectory, filename), content, { flag: "wx" }); }
      catch (error) { if (errorFacts(error).code !== "EEXIST") throw error; }
    }
    const socketPath = process.platform === "win32" ? `\\\\.\\pipe\\shravanam-${process.pid}-${randomBytes(12).toString("hex")}` : join(await mkdtemp(join(tmpdir(), "shravanam-mpv-")), "ipc");
    let args = [`--config-dir=${configDirectory}`, `--input-ipc-server=${socketPath}`, "--idle=yes", "--keep-open=yes", "--terminal=no", "--input-terminal=no", "--force-window=no", "--resume-playback=no", "--save-position-on-quit=no", "--pause=yes", "--vid=no", "--network-timeout=15"];
    let bootstrap;
    if (this.backend === "iina") {
      // IINA applies command-line mpv properties only when it opens an input.
      // Bootstrap with silence, never the user's file, until IPC is connected.
      const silence = Buffer.alloc(16044);
      silence.write("RIFF", 0); silence.writeUInt32LE(silence.length - 8, 4); silence.write("WAVEfmt ", 8);
      silence.writeUInt32LE(16, 16); silence.writeUInt16LE(1, 20); silence.writeUInt16LE(1, 22);
      silence.writeUInt32LE(8000, 24); silence.writeUInt32LE(16000, 28); silence.writeUInt16LE(2, 32); silence.writeUInt16LE(16, 34);
      silence.write("data", 36); silence.writeUInt32LE(silence.length - 44, 40);
      bootstrap = join(this.profile, "iina-bootstrap.wav");
      await writeFile(bootstrap, silence, { mode: 0o600 });
      // Spawn the application binary directly, as iina-cli does, to own its PID.
      // Single-dash arguments override preferences for this process only.
      args = [
        "-recordPlaybackHistory", "NO", "-recordRecentFiles", "NO", "-resumeLastPosition", "NO", "-pauseWhenOpen", "YES", "-enableThumbnailPreview", "NO", "-enableAdvancedSettings", "NO", "-useMediaKeys", "NO", "-useAppleRemote", "NO",
        "-playlistAutoPlayNext", "NO", "-pauseWhenInactive", "NO", "-pauseWhenMinimized", "NO", "-quitWhenNoOpenedWindow", "NO", "-NSQuitAlwaysKeepsWindows", "NO",
        `--mpv-input-ipc-server=${socketPath}`, "--mpv-idle=yes", "--mpv-keep-open=yes", "--mpv-pause=yes", "--mpv-mute=yes", "--mpv-vid=no", "--mpv-network-timeout=15",
        "--mpv-resume-playback=no", "--mpv-save-position-on-quit=no", bootstrap,
      ];
    }
    const child = spawn(executable, args, { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    this.process = child;
    let startupError;
    const backend = this.backend;
    child.stderr.on("data", chunk => console.error(`[${backend}] ${chunk.toString().trim().replace(/https?:\/\/[^\s"'<>]+/g, "[stream URL]")}`));
    child.on("error", error => { startupError = error; if (this.process === child) this.disconnected(error); });
    child.on("exit", (code, signal) => { if (this.process === child) this.disconnected(new Error("mpv exited"), code === 0 && signal === null); });
    try {
      for (let attempt = 0; attempt < (this.backend === "iina" ? 300 : 100); attempt++) {
        if (startupError) throw startupError;
        if (child.exitCode !== null || child.signalCode !== null) throw new Error("mpv stopped during startup");
        try {
          this.socket = await new Promise((resolve, reject) => {
            const socket = createConnection(socketPath);
            socket.once("error", error => { socket.destroy(); reject(error); });
            socket.once("connect", () => resolve(socket));
          });
          break;
        } catch { await new Promise(resolve => setTimeout(resolve, 50)); }
      }
      if (!this.socket || this.socket.destroyed) throw new Error("Cannot connect to mpv");
      const socket = this.socket;
      socket.setEncoding("utf8");
      let buffer = "";
      socket.on("data", (/** @type {string} */ chunk) => {
        if (this.socket !== socket) return;
        buffer += chunk;
        let newline;
        while ((newline = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          try { this.receive(JSON.parse(line)); }
          catch (error) { console.error("Invalid mpv response", error); }
        }
      });
      socket.on("error", (/** @type {Error} */ error) => { if (this.socket === socket) this.disconnected(error); });
      socket.on("close", () => {
        // A clean child exit can arrive just after its IPC stream closes.
        if (this.socket !== socket) return;
        this.disconnecting = new Promise(resolve => setTimeout(() => {
          if (this.socket === socket) this.disconnected(new Error("mpv connection closed"), child.exitCode === 0);
          this.disconnecting = null;
          resolve(undefined);
        }, 100));
      });
      if (bootstrap) {
        // IPC can be ready before IINA opens its launch file. Wait before replacing it.
        const loaded = new Promise((resolve, reject) => { this.waitForLoad = { path: bootstrap, resolve, reject }; });
        void loaded.catch(() => {});
        const timer = setTimeout(() => this.waitForLoad?.reject(new Error("IINA startup media loading timed out")), 15000);
        try {
          const path = await this.request(["get_property", "path"]).catch(() => null);
          const duration = await this.request(["get_property", "duration"]).catch(() => null);
          if (path === bootstrap && Number.isFinite(duration) && duration > 0) this.waitForLoad?.resolve(undefined);
          await loaded;
        } finally { clearTimeout(timer); this.waitForLoad = null; }
      }
      for (const [idx, name] of ["time-pos", "duration", "pause", "speed", "eof-reached", "volume", "vo-configured"].entries()) await this.request(["observe_property", idx + 1, name]);
      this.mediaKeyDefault = undefined;
      if (this.systemMediaOwner) await this.setSystemMediaOwner(true);
      await this.setAudioOnly(this.audioOnly);
    } catch (error) {
      // Clear the failed process and socket before starting another backend.
      // Late exit/close events from this attempt must not stop its replacement.
      this.disconnected(error);
      if (backend === "mpv" && process.platform === "darwin" && !this.executablePath && !this.closed) {
        console.warn("mpv could not start. Trying installed IINA.");
        try { return await this.startProcess(true); }
        catch (fallbackError) { if (errorFacts(fallbackError).code !== "missing-player") throw fallbackError; }
      }
      throw Object.assign(/** @type {Error} */ (error), this.executablePath ? { code: "player-path", mediaName: this.executablePath } : backend === "iina" ? { code: "iina-player" } : {});
    }
  }

  receive(/** @type {any} */ message) {
    const pending = this.pending.get(message.request_id);
    if (pending) {
      clearTimeout(pending.timer);
      this.pending.delete(message.request_id);
      if (message.error === "success") pending.resolve(message.data);
      else pending.reject(new Error(message.error));
    }
    if (message.event === "property-change") {
      // Ignore bootstrap and shutdown properties outside an active media load.
      if (!this.loaded && !this.waitForLoad) return;
      if (message.name === "time-pos" && Number.isFinite(message.data)) this.state.time = Math.max(0, message.data);
      if (message.name === "duration" && Number.isFinite(message.data)) this.state.duration = Math.max(0, message.data);
      if (message.name === "pause" && typeof message.data === "boolean") { if (message.data && !this.state.paused) this.pausedAt = performance.now(); this.state.paused = message.data; }
      if (message.name === "speed" && Number.isFinite(message.data)) this.state.speed = message.data;
      if (message.name === "volume" && Number.isFinite(message.data)) this.state.volume = Math.max(0, Math.min(100, message.data));
      if (message.name === "eof-reached" && message.data === true && this.loaded && this.streamBroken() && this.state.duration - this.state.time > 2) {
        // The network was lost, so the stream stopped before the end. mpv pauses at such a stop by itself. Keep the position: this is not a completed recording.
        this.gapPlaying = !this.state.paused || performance.now() - this.pausedAt < 500;
        this.unload("stream-gap");
        return;
      }
      if (message.name === "eof-reached" && typeof message.data === "boolean") this.ended = message.data;
      if (message.name === "vo-configured") this.videoWindowOpen = message.data === true;
      // Late position and pause updates must not erase a completed file.
      if (this.ended) { this.state.time = this.state.duration; this.state.paused = true; }
      this.onChange();
    }
    if (message.event === "file-loaded") {
      const waiting = this.waitForLoad;
      if (waiting) void this.request(["get_property", "path"]).then(path => {
        if (this.waitForLoad === waiting && path === waiting.path) waiting.resolve(undefined);
      }).catch(error => waiting.reject(error));
    }
    if (message.event === "shutdown" || message.event === "end-file" && message.reason === "quit") {
      this.disconnected(new Error("mpv quit"), true);
    } else if (message.event === "end-file" && message.reason === "stop" && this.loaded) {
      this.unload("player-stopped");
    }
    if (message.event === "end-file" && message.reason === "error") {
      // A paused stream can lose its connection (an online stream address expires after some hours). This is not a playback failure: Play loads the recording again with a fresh address at the same position.
      const idle = this.loaded && this.state.paused && !this.waitForLoad;
      this.videoWindowOpen = false;
      this.loaded = false;
      this.state.loading = false;
      this.state.paused = true;
      this.waitForLoad?.reject(new Error(message.file_error ?? "Cannot open media"));
      this.onChange(idle ? "stream-closed" : "play");
    }
  }

  unload(/** @type {string} */ code) {
    const wasLoaded = this.loaded;
    if (wasLoaded && !this.closed) this.onChange();
    this.loaded = false;
    this.ended = false;
    this.videoWindowOpen = false;
    this.state.paused = true;
    this.state.loading = false;
    if (wasLoaded && !this.closed && !this.starting) this.onChange(code);
  }

  disconnected(/** @type {any} */ error, stopped = false) {
    if (stopped) error.code = "player-stopped";
    this.socket?.destroy();
    this.socket = null;
    const child = this.process;
    this.process = null;
    child?.kill();
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(error); }
    this.pending.clear();
    this.waitForLoad?.reject(error);
    this.unload(stopped ? "player-stopped" : "player-closed");
  }

  request(/** @type {unknown[]} */ command, timeout = 5000, asynchronous = false) {
    if (!this.socket || this.socket.destroyed) return Promise.reject(new Error("mpv is not connected"));
    const requestId = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = timeout > 0 ? setTimeout(() => { this.pending.delete(requestId); reject(new Error("mpv command timed out")); }, timeout) : undefined;
      this.pending.set(requestId, { resolve, reject, timer });
      this.socket.write(JSON.stringify({ command, request_id: requestId, ...(asynchronous ? { async: true } : {}) }) + "\n");
    });
  }

  async setAudioOnly(/** @type {boolean} */ audioOnly) {
    if (this.disconnecting) await this.disconnecting;
    if (audioOnly) this.videoGeneration++;
    if (this.socket && !this.socket.destroyed) {
      if (this.backend === "iina") {
        await this.request(["set_property", "cache", "yes"]);
        await this.request(["set_property", "cache-on-disk", false]);
        await this.request(["set_property", "demuxer-max-bytes", (audioOnly ? 32 : 128) * 1024 * 1024]);
        await this.request(["set_property", "demuxer-max-back-bytes", (audioOnly ? 8 : 32) * 1024 * 1024]);
        await this.request(["set_property", "hwdec", "auto-safe"]);
      }
      const video = audioOnly || (this.audioMaster && this.videoTrackId === null) ? "no" : this.videoTrackId ?? "auto";
      if (video !== "no" && this.loaded && !this.audioOnly && !this.videoWindowOpen) await this.request(["set_property", "vid", "no"]);
      await this.request(["set_property", "vid", video]);
      if (video !== "no" && this.backend === "mpv" && this.loaded) {
        try { await this.request(["set_property", "window-minimized", false]); }
        catch { /* Some video outputs cannot be unminimized by IPC. */ }
      }
      if (audioOnly) {
        const tracks = this.videoTracks;
        this.videoTracks = [];
        this.videoTrackId = null;
        await this.removeVideoTracks(tracks, this.mediaGeneration, this.socket);
      }
    }
    this.audioOnly = audioOnly;
    if (audioOnly) this.videoWindowOpen = false;
  }

  async removeVideoTracks(/** @type {VideoTrack[]} */ tracks, /** @type {number} */ mediaGeneration, /** @type {import("node:net").Socket | null} */ socket) {
    for (const track of tracks) {
      if (socket !== this.socket || mediaGeneration !== this.mediaGeneration) return;
      if (track.removed) continue;
      track.removed = true;
      try { await this.request([`${track.type === "sub" ? "sub" : track.type}-remove`, track.id]); }
      catch { /* A simultaneous disable or source end can already have removed this track. */ }
    }
  }

  /**
   * mpv reads a track that was added during playback from its first second, so a picture for the present time would come only after all earlier parts.
   * When the track has its first data, selecting it again moves only this track to the present time. The sound does not stop, as it would with a seek.
   * @param {number} trackId @param {() => boolean} wanted
   */
  async moveVideoToNow(trackId, wanted) {
    for (let attempt = 0; attempt < 200 && wanted() && !this.videoWindowOpen; attempt++) {
      if (await this.request(["get_property", "video-params"]).catch(() => null)) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    if (!wanted() || this.videoWindowOpen) return;
    await this.request(["set_property", "vid", "no"]);
    if (wanted()) await this.request(["set_property", "vid", trackId]);
  }

  async addVideo(/** @type {{ url: string, headers: string[] }} */ stream) {
    if (!this.loaded || this.audioOnly) return false;
    const mediaGeneration = this.mediaGeneration;
    const videoGeneration = ++this.videoGeneration;
    const socket = this.socket;
    const previous = this.videoAdding;
    let finish = () => {};
    this.videoAdding = new Promise(resolve => { finish = () => resolve(undefined); });
    let changedHeaders = false;
    let added = [];
    let activated = false;
    const sameMedia = () => socket === this.socket && mediaGeneration === this.mediaGeneration;
    const wanted = () => sameMedia() && videoGeneration === this.videoGeneration && this.loaded && !this.audioOnly;
    try {
      await previous;
      if (!wanted()) return false;
      const previousTracks = await this.request(["get_property", "track-list"]);
      if (!wanted()) return false;
      const previousIds = new Set(previousTracks.map((/** @type {VideoTrack} */ track) => `${track.type}:${track.id}`));
      changedHeaders = JSON.stringify(stream.headers) !== JSON.stringify(this.audioHeaders);
      if (changedHeaders) await this.request(["set_property", "http-header-fields", stream.headers]);
      if (!wanted()) return false;
      // A JS timeout cannot cancel this native operation. Drain its eventual reply for stale-track cleanup.
      await this.request(["video-add", stream.url, "auto"], 0, true);
      if (!sameMedia()) return false;
      const tracks = await this.request(["get_property", "track-list"]);
      if (!sameMedia()) return false;
      added = tracks.filter((/** @type {VideoTrack} */ track) => !previousIds.has(`${track.type}:${track.id}`) && track.external && track["external-filename"] === stream.url && ["video", "audio", "sub"].includes(track.type));
      const track = added.find((/** @type {VideoTrack} */ item) => item.type === "video");
      if (!wanted() || !track) { if (!wanted()) return false; throw new Error("The video track did not load"); }
      this.videoTracks = added;
      this.videoTrackId = track.id;
      await this.request(["set_property", "video-sync", "audio"]);
      if (!wanted()) return false;
      await this.request(["set_property", "vid", track.id]);
      await this.moveVideoToNow(track.id, wanted);
      if (!wanted()) return false;
      activated = true;
      return true;
    } finally {
      try {
        if (!activated && added.length) {
          await this.removeVideoTracks(added, mediaGeneration, socket);
          if (sameMedia() && this.videoTracks === added) { this.videoTracks = []; this.videoTrackId = null; }
        }
      } finally {
        try { if (changedHeaders && sameMedia()) await this.request(["set_property", "http-header-fields", this.audioHeaders]); }
        finally { finish(); }
      }
    }
  }

  /** Puts WebVTT text over the video, or removes the earlier one. mpv reads one private file, which the next subtitles replace; key V in the video window hides them. */
  async setCaptions(/** @type {string | null} */ text) {
    if (text === this.captionText) return;
    const mediaGeneration = this.mediaGeneration, path = join(this.profile, "mpv", "subtitles.vtt");
    const own = async () => (await this.request(["get_property", "track-list"])).filter((/** @type {VideoTrack} */ track) => track.type === "sub" && track.external && track["external-filename"] === path);
    for (const track of await own()) await this.request(["sub-remove", track.id]);
    if (text !== null) {
      await writeFile(path, text, { mode: 0o600 });
      if (mediaGeneration !== this.mediaGeneration) return;
      await this.request(["sub-add", path, "select", "Shravanam"]);
    }
    if (mediaGeneration === this.mediaGeneration) this.captionText = text;
  }

  async setAudioEffects(/** @type {AudioEffectsSettings} */ settings) {
    const filter = mpvAudioEffectsFilter(settings);
    try { await this.request(["af", "remove", "@shravanam-effects"]); } catch { /* No previous recording filter. */ }
    if (filter) await this.request(["af", "add", filter]);
  }
  async setClipFade(/** @type {ClipFade | null} */ fade) {
    try { await this.request(["af", "remove", "@shravanam-clip-fade"]); } catch { /* No previous fade. */ }
    if (fade) await this.request(["af", "add", mpvClipFadeFilter(fade)]);
  }
  async setAudioLoop(/** @type {{ start: number, end?: number } | null} */ loop) {
    await this.request(["set_property", "ab-loop-a", loop ? loop.start : "no"]);
    await this.request(["set_property", "ab-loop-b", loop ? loop.end : "no"]);
  }
  async cancelNoiseMeasurement() {
    const measurement = this.noiseMeasurement;
    if (!measurement) return;
    this.noiseMeasurement = null; measurement.abort.abort();
  }
  async measureNoise(/** @type {number} */ start, /** @type {number} */ end) {
    await this.cancelNoiseMeasurement();
    const measurement = { generation: this.mediaGeneration, abort: new AbortController() }; this.noiseMeasurement = measurement;
    try {
      const result = await measureRecordingNoise(this.audioSource, this.audioSourceHeaders ?? [], start, end, measurement.abort.signal);
      if (this.noiseMeasurement !== measurement || this.mediaGeneration !== measurement.generation) return undefined;
      return result;
    } finally { if (this.noiseMeasurement === measurement) this.noiseMeasurement = null; }
  }
  async setAudioRate(/** @type {number} */ speed, /** @type {number} */ tapeRate) {
    if (tapeRate !== tapeCorrection.neutral && this.independentPitch === undefined) {
      try { await this.request(["get_property", "pitch"]); this.independentPitch = true; }
      catch (error) {
        if (errorFacts(error).message !== "property not found") throw error;
        this.independentPitch = false;
      }
    }
    const rate = playbackAudioRate(speed, tapeRate, this.independentPitch !== false);
    if (this.independentPitch === true) await this.request(["set_property", "pitch", rate.pitch]);
    if (this.independentPitch === false) await this.request(["set_property", "audio-pitch-correction", rate.preservePitch]);
    await this.request(["set_property", "speed", rate.speed]);
    this.state.speed = rate.speed;
  }

  /** @typedef {{ title?: string, headers?: string[], hasVideo?: boolean, audio?: { url: string, headers: string[] } }} MpvStream A network stream that the player opens in place of a local file. */
  async load(/** @type {string} */ path, /** @type {number} */ speed, position = 0, autoplay = true, stream = /** @type {MpvStream | null} */ (null), tapeRate = /** @type {number} */ (tapeCorrection.neutral), effects = defaultAudioEffects) {
    await this.cancelNoiseMeasurement();
    this.mediaGeneration++;
    this.videoGeneration++;
    this.videoTrackId = null;
    this.videoTracks = [];
    this.videoWindowOpen = false;
    this.captionText = null;
    this.audioMaster = Boolean(stream && !stream.audio && !stream.hasVideo);
    this.audioHeaders = stream?.headers ?? [];
    this.audioSource = stream?.audio?.url ?? path; this.audioSourceHeaders = stream?.audio?.headers ?? stream?.headers ?? [];
    this.loaded = false;
    this.ended = false;
    await this.start();
    this.state = { time: 0, duration: 0, paused: true, loading: true, speed, volume: this.state.volume ?? 100 };
    const loaded = new Promise((resolve, reject) => { this.waitForLoad = { path, resolve, reject }; });
    // Observe rejection immediately, including a process exit before loadfile replies.
    void loaded.catch(() => {});
    const timer = setTimeout(() => this.waitForLoad?.reject(new Error("Media loading timed out")), 15000);
    try {
      if (this.backend === "iina") await this.request(["set_property", "mute", true]);
      await this.request(["set_property", "pause", true]);
      await this.setAudioLoop(null);
      await this.setClipFade(null);
      try { await this.request(["af", "remove", "@shravanam-learn"]); } catch { /* New source has no learning filter. */ }
      await this.request(["set_property", "force-media-title", stream?.title ?? ""]);
      await this.request(["set_property", "http-header-fields", stream?.headers ?? []]);
      await this.request(["set_property", "ytdl", false]);
      if (stream) {
        await this.request(["set_property", "cache", "yes"]);
        await this.request(["set_property", "cache-on-disk", false]);
        await this.request(["set_property", "hwdec", "auto-safe"]);
      }
      await this.request(["loadfile", path, "replace"]);
      await loaded;
      await this.request(["set_property", "vid", this.audioOnly || this.audioMaster ? "no" : "auto"]);
      if (stream?.audio) {
        await this.request(["set_property", "http-header-fields", stream.audio.headers]);
        await this.request(["audio-add", stream.audio.url, "select"], 30000);
      }
      const duration = await this.request(["get_property", "duration"]).catch(() => 0);
      if (Number.isFinite(duration)) this.state.duration = duration;
      if (position > 0 && (!autoplay || !this.state.duration || position < this.state.duration)) {
        const start = this.state.duration > 0 ? Math.min(position, this.state.duration) : position;
        await this.request(["seek", start, "absolute+exact"]);
        this.state.time = start;
      }
      await this.setAudioRate(speed, tapeRate);
      await this.setAudioEffects(effects);
      await this.setAudioLoop(null);
      await this.request(["set_property", "pause", !autoplay]);
      if (this.backend === "iina") await this.request(["set_property", "mute", false]);
      this.state.paused = !autoplay;
      this.loaded = true;
    } finally {
      clearTimeout(timer);
      this.waitForLoad = null;
      this.state.loading = false;
    }
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    await this.cancelNoiseMeasurement();
    try { if (this.socket && !this.socket.destroyed) await this.request(["quit"]); }
    catch { /* A quit command can close IPC before its reply. */ }
    this.socket?.destroy();
    this.process?.kill();
  }
}
