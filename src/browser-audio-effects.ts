import { compileAudioEffects, PcmAudioEffects, type AudioEffectsSettings } from "./audio-effects";
import { SpectralDenoiser, spectralConfig, validNoiseProfile, type NoiseProfile } from "./spectral-denoise";
type Graph = { context: AudioContext; node: AudioWorkletNode; source: MediaElementAudioSourceNode; learningGeneration: number; learned?: (level: number, profile?: NoiseProfile) => void };
const graphs = new WeakMap<HTMLMediaElement, Promise<Graph>>();
export const hasBrowserAudioEffects = (element: HTMLMediaElement) => graphs.has(element);
export const browserEffectsSupported = () => typeof AudioContext !== "undefined" && typeof AudioWorkletNode !== "undefined";
export async function browserAudioEffects(element: HTMLMediaElement, settings: AudioEffectsSettings, learned: (level: number, profile?: NoiseProfile) => void) {
  let pending = graphs.get(element);
  if (!pending) {
    const context = new AudioContext();
    pending = (async () => {
      const sourceCode = `const PcmAudioEffects = ${PcmAudioEffects.toString()}; PcmAudioEffects.Spectral = ${SpectralDenoiser.toString()}; class ShravanamRecordingEffects extends AudioWorkletProcessor { constructor() { super(); this.effect=null;this.generation=0; this.port.onmessage=event=>{this.generation=event.data.generation;if(event.data.config)this.effect=new PcmAudioEffects(event.data.config);if(event.data.reset&&this.effect)this.effect=new PcmAudioEffects(this.effect.config);if(event.data.learn&&this.effect)this.effect.startLearning(event.data.learn);if(event.data.cancelLearn&&this.effect)this.effect.spectral.cancelLearning();}; } process(inputs,outputs) { const source=inputs[0],target=outputs[0];for(let idx=0;idx<target.length;idx++){const channel=source?.[idx]||source?.[0];if(channel)target[idx].set(channel);else target[idx].fill(0);}if(this.effect){this.effect.process(target,!source?.length);if(this.effect.learnedDb!==null){this.port.postMessage({level:this.effect.learnedDb,profile:this.effect.learnedProfile,generation:this.generation});this.effect.learnedDb=null;}}return true;} } registerProcessor('shravanam-recording-effects',ShravanamRecordingEffects);`;
      const url = URL.createObjectURL(new Blob([sourceCode], { type: "text/javascript" }));
      try { await context.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
      const node = new AudioWorkletNode(context, "shravanam-recording-effects"), source = context.createMediaElementSource(element);
      source.connect(node).connect(context.destination);
      const graph: Graph = { context, node, source, learningGeneration: 0 };
      node.port.onmessage = event => { if (event.data?.generation === graph.learningGeneration && Number.isFinite(event.data?.level)) graph.learned?.(Math.max(-90, Math.min(-10, event.data.level)), validNoiseProfile(event.data.profile) ? event.data.profile : undefined); };
      return graph;
    })();
    graphs.set(element, pending);
  }
  const graph = await pending;
  graph.learned = learned;
  const config = compileAudioEffects(settings, graph.context.sampleRate), pitchRate = element.preservesPitch ? 1 : element.playbackRate;
  if (settings.noise.profile && Number.isFinite(pitchRate) && pitchRate > 0 && pitchRate !== 1) config.denoise = spectralConfig(settings.noise.enabled, graph.context.sampleRate, settings.noise.floorDb, settings.noise.reductionDb, { ...settings.noise.profile, sampleRate: settings.noise.profile.sampleRate * pitchRate });
  graph.node.port.postMessage({ config, generation: ++graph.learningGeneration });
  if (!element.paused) await graph.context.resume();
  return { reset: () => graph.node.port.postMessage({ reset: true, generation: ++graph.learningGeneration }), cancelLearning: () => graph.node.port.postMessage({ cancelLearn: true, generation: ++graph.learningGeneration }), resume: () => graph.context.resume(), learn: (seconds: number) => graph.node.port.postMessage({ learn: Math.round(seconds * graph.context.sampleRate), generation: ++graph.learningGeneration }), suspend: () => graph.context.suspend() };
}
