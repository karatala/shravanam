import { expect, test } from "bun:test";
import { browserAudioEffects } from "../src/browser-audio-effects";
import { createBrowserPlayer } from "../src/browser-player";
import { defaultAudioEffects } from "../src/audio-effects";
import { defaultSettings } from "../src/data/model";
import type { browserLibrary } from "../src/data/browser-store";

class Media extends EventTarget {
  paused = true; currentTime = 0; duration = 120; readyState = 1; ended = false; error = null;
  src = ""; preservesPitch = true; defaultPlaybackRate = 1; playbackRate = 1; plays = 0;
  async play() { this.paused = false; this.plays++; this.dispatchEvent(new Event("play")); }
  pause() { this.paused = true; this.dispatchEvent(new Event("pause")); }
  removeAttribute(name: string) { if (name === "src") this.src = ""; }
  load() { if (this.src) this.dispatchEvent(new Event("loadedmetadata")); }
}

type TestContext = { state: string; sourceCount: number; resumes: number };
type TestWorklet = { messages: { config?: { filters: number[][] } }[] };
async function withAudio(check: (contexts: TestContext[], nodes: TestWorklet[]) => Promise<void>) {
  const names = ["AudioContext", "AudioWorkletNode", "window", "document"];
  const originals = names.map(name => Object.getOwnPropertyDescriptor(globalThis, name));
  const contexts: Context[] = [], nodes: Worklet[] = [];
  class Context {
    state = "suspended"; sampleRate = 48000; destination = {}; sourceCount = 0; resumes = 0;
    audioWorklet = { addModule: async () => {} };
    constructor() { contexts.push(this); }
    createMediaElementSource() { this.sourceCount++; return { connect: (node: Worklet) => node }; }
    async resume() { this.resumes++; this.state = "running"; }
    async suspend() { this.state = "suspended"; }
  }
  class Worklet {
    messages: { config?: { filters: number[][] } }[] = [];
    port = { onmessage: null, postMessage: (message: { config?: { filters: number[][] } }) => this.messages.push(message) };
    constructor() { nodes.push(this); }
    connect() { return {}; }
  }
  Object.defineProperty(globalThis, "AudioContext", { configurable: true, value: Context });
  Object.defineProperty(globalThis, "AudioWorkletNode", { configurable: true, value: Worklet });
  Object.defineProperty(globalThis, "window", { configurable: true, value: new EventTarget() });
  Object.defineProperty(globalThis, "document", { configurable: true, value: Object.assign(new EventTarget(), { hidden: false }) });
  try { await check(contexts, nodes); }
  finally { names.forEach((name, idx) => { if (originals[idx]) Object.defineProperty(globalThis, name, originals[idx]!); else Reflect.deleteProperty(globalThis, name); }); }
}

test("enabling browser effects during playback starts their audio context without another Play", () => withAudio(async (contexts, nodes) => {
  const media = new Media(); media.paused = false;
  const settings = structuredClone(defaultAudioEffects); settings.equalizer.enabled = true;
  const graph = await browserAudioEffects(media as unknown as HTMLVideoElement, settings, () => {});
  expect(contexts[0].state).toBe("running");
  expect(contexts[0].resumes).toBe(1);
  expect(nodes[0].messages.at(-1)?.config?.filters).toHaveLength(3);
  await graph.suspend(); media.paused = true;
  await browserAudioEffects(media as unknown as HTMLVideoElement, defaultAudioEffects, () => {});
  expect(contexts).toHaveLength(1);
  expect(contexts[0].sourceCount).toBe(1);
  expect(contexts[0].state).toBe("suspended");
  expect(nodes[0].messages.at(-1)?.config?.filters).toHaveLength(0);
}));

test("cancelled or replaced worklet measurements cannot publish a stale noise profile", () => withAudio(async (_, nodes) => {
  const levels: number[] = [], graph = await browserAudioEffects(new Media() as unknown as HTMLVideoElement, defaultAudioEffects, level => levels.push(level));
  const node = nodes[0] as unknown as { messages: { generation: number }[]; port: { onmessage: (event: { data: { level: number; generation: number } }) => void } };
  graph.learn(.1); const oldGeneration = node.messages.at(-1)!.generation; graph.cancelLearning(); node.port.onmessage({ data: { level: -40, generation: oldGeneration } }); expect(levels).toEqual([]);
  graph.learn(.1); const currentGeneration = node.messages.at(-1)!.generation; node.port.onmessage({ data: { level: -30, generation: currentGeneration } }); expect(levels).toEqual([-30]);
  graph.reset(); node.port.onmessage({ data: { level: -20, generation: currentGeneration } }); expect(levels).toEqual([-30]);
}));

test("browser pitch changes map a portable source noise profile to its current output frequencies", () => withAudio(async (_, nodes) => {
  const media = new Media(); media.preservesPitch = false; media.playbackRate = 2;
  const settings = structuredClone(defaultAudioEffects); settings.noise.enabled = true; settings.noise.profile = { version: 1, fftSize: 512, sampleRate: 48000, levelDb: -40, power: Array(257).fill(0) }; settings.noise.profile.power[32] = .00001;
  await browserAudioEffects(media as unknown as HTMLVideoElement, settings, () => {});
  const powers = () => (nodes[0].messages.at(-1)!.config as unknown as { denoise: { power: number[] } }).denoise.power;
  expect(powers().indexOf(Math.max(...powers()))).toBe(64);
  media.preservesPitch = true; await browserAudioEffects(media as unknown as HTMLVideoElement, settings, () => {}); expect(powers().indexOf(Math.max(...powers()))).toBe(32);
}));

test("browser noise measurement uses source pitch and restores the selected rate on completion or cancellation", () => withAudio(async (_, nodes) => {
  const media = new Media();
  const library = { async playbackDefaults() { return { settings: { ...defaultSettings, speed: 1.5 }, generation: 0 }; }, async recentFiles() { return []; }, async rememberRecent() {}, async openMedia() { return { mediaId: "book", progressId: "position", generation: 0 }; }, async position() { return 5; }, async tapeRate() { return 95; }, async audioEffects() { return undefined; }, async saveProgress() {} } as unknown as Awaited<ReturnType<typeof browserLibrary>>;
  let latest: { currentId: string | null; noiseLearning?: boolean } = { currentId: null };
  const player = await createBrowserPlayer(media as unknown as HTMLVideoElement, state => { latest = state; }, library);
  try {
    await player.addFiles([{ file: new File(["fixture"], "book.mp3") }], false); const id = latest.currentId!, selectedRate = media.playbackRate; expect(selectedRate).not.toBe(1);
    await player.command({ type: "audio-noise-learn", id, start: 1, end: 1.1 }); expect(media.playbackRate).toBe(1);
    const node = nodes[0] as unknown as { messages: { generation: number }[]; port: { onmessage: (event: { data: { level: number; generation: number } }) => void } };
    node.port.onmessage({ data: { level: -40, generation: node.messages.at(-1)!.generation } }); expect(media.playbackRate).toBe(selectedRate); expect(media.currentTime).toBe(5); expect(latest.noiseLearning).toBe(false);
    await player.command({ type: "audio-noise-learn", id, start: 1, end: 1.1 }); expect(media.playbackRate).toBe(1); await player.command({ type: "pause", value: true }); expect(media.playbackRate).toBe(selectedRate); expect(media.paused).toBe(true);
  } finally { await player.dispose(); }
}));

test("a plain recording and a recreated browser player reset and resume the existing media graph", () => withAudio(async (contexts, nodes) => {
  const media = new Media();
  const settings = structuredClone(defaultAudioEffects); settings.equalizer.enabled = true;
  const library = {
    async playbackDefaults() { return { settings: { ...defaultSettings }, generation: 0 }; },
    async recentFiles() { return []; }, async rememberRecent() {},
    async openMedia(file: { name: string }) { return { mediaId: file.name, progressId: `progress-${file.name}`, generation: 0 }; },
    async position() { return 0; }, async tapeRate() { return 100; },
    async audioEffects(binding: { mediaId: string }) { return binding.mediaId === "effects.mp3" ? settings : undefined; },
    async saveProgress() {},
  } as unknown as Awaited<ReturnType<typeof browserLibrary>>;
  let player = await createBrowserPlayer(media as unknown as HTMLVideoElement, () => {}, library);
  try {
    await player.addFiles([{ file: new File(["fixture"], "effects.mp3") }], false);
    await player.command({ type: "pause", value: false });
    expect(contexts[0].state).toBe("running");
    expect(nodes[0].messages.at(-1)?.config?.filters).toHaveLength(3);
    await player.addFiles([{ file: new File(["fixture"], "plain.mp3") }], false);
    expect(nodes[0].messages.at(-1)?.config?.filters).toHaveLength(0);
    await player.dispose();
    expect(contexts[0].state).toBe("suspended");
    player = await createBrowserPlayer(media as unknown as HTMLVideoElement, () => {}, library);
    await player.addFiles([{ file: new File(["fixture"], "plain.mp3") }], false);
    await player.command({ type: "pause", value: false });
    expect(contexts).toHaveLength(1);
    expect(contexts[0].sourceCount).toBe(1);
    expect(contexts[0].state).toBe("running");
    expect(media.paused).toBe(false);
    expect(nodes[0].messages.at(-1)?.config?.filters).toHaveLength(0);
  } finally { await player.dispose(); }
}));
