import { compileAudioEffects, PcmAudioEffects, type AudioEffectsSettings } from "./audio-effects";
type Graph = { context: AudioContext; node: AudioWorkletNode; source: MediaElementAudioSourceNode; learned?: (level: number) => void };
const graphs = new WeakMap<HTMLMediaElement, Promise<Graph>>();
export const hasBrowserAudioEffects = (element: HTMLMediaElement) => graphs.has(element);
export const browserEffectsSupported = () => typeof AudioContext !== "undefined" && typeof AudioWorkletNode !== "undefined";
export async function browserAudioEffects(element: HTMLMediaElement, settings: AudioEffectsSettings, learned: (level: number) => void) {
  let pending = graphs.get(element);
  if (!pending) {
    const context = new AudioContext();
    pending = (async () => {
      const sourceCode = `const PcmAudioEffects = ${PcmAudioEffects.toString()}; class ShravanamRecordingEffects extends AudioWorkletProcessor { constructor() { super(); this.effect=null; this.port.onmessage=event=>{if(event.data.config)this.effect=new PcmAudioEffects(event.data.config);if(event.data.learn&&this.effect)this.effect.startLearning(event.data.learn);if(event.data.cancelLearn&&this.effect){this.effect.learningSamples=0;this.effect.learnedDb=null;}}; } process(inputs,outputs) { const source=inputs[0],target=outputs[0]; if(!source?.length)return true;for(let idx=0;idx<target.length;idx++)target[idx].set(source[idx]||source[0]);if(this.effect){this.effect.process(target);if(this.effect.learnedDb!==null){this.port.postMessage({level:this.effect.learnedDb});this.effect.learnedDb=null;}}return true;} } registerProcessor('shravanam-recording-effects',ShravanamRecordingEffects);`;
      const url = URL.createObjectURL(new Blob([sourceCode], { type: "text/javascript" }));
      try { await context.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
      const node = new AudioWorkletNode(context, "shravanam-recording-effects"), source = context.createMediaElementSource(element);
      source.connect(node).connect(context.destination);
      const graph: Graph = { context, node, source };
      node.port.onmessage = event => { if (Number.isFinite(event.data?.level)) graph.learned?.(Math.max(-90, Math.min(-10, event.data.level))); };
      return graph;
    })();
    graphs.set(element, pending);
  }
  const graph = await pending;
  graph.learned = learned;
  graph.node.port.postMessage({ config: compileAudioEffects(settings, graph.context.sampleRate) });
  if (!element.paused) await graph.context.resume();
  return { cancelLearning: () => graph.node.port.postMessage({ cancelLearn: true }), resume: () => graph.context.resume(), learn: (seconds: number) => graph.node.port.postMessage({ learn: Math.round(seconds * graph.context.sampleRate) }), suspend: () => graph.context.suspend() };
}
