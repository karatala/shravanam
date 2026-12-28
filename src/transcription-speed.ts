/**
 * The speed of local transcription (owner request of 2026-12-28): seconds of audio that are recognized in one second of work. 3 means that one hour of
 * a recording takes 20 minutes. The interface measures it from the percent of the job and the duration of the recording, and keeps the sum of all
 * measured runs for each model on this device, so the person sees which model is how fast here. Nothing of this leaves the device.
 */
export type SpeedTotals = Record<string, { audio: number; work: number }>;
/** One measured job: the first sample of the recognition phase and the last one. Times are milliseconds, the duration is seconds. */
export type SpeedRun = { jobId: number; model: string; duration: number; startPercent: number; startAt: number; percent: number; at: number };
export const transcriptionSpeedKey = "shravanam.transcription-speed";
const maxModels = 40, minWorkSeconds = 20;

const positive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
export function readSpeedTotals(source: string | null): SpeedTotals {
  const totals: SpeedTotals = {};
  try {
    const value: unknown = JSON.parse(source ?? "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return totals;
    for (const [model, item] of Object.entries(value as Record<string, { audio?: unknown; work?: unknown } | null>).slice(0, maxModels)) if (model.length <= 200 && item && positive(item.audio) && positive(item.work)) totals[model] = { audio: item.audio, work: item.work };
  } catch { /* A damaged value starts the measurement again. */ }
  return totals;
}
const runAudio = (run: SpeedRun) => (run.percent - run.startPercent) / 100 * run.duration;
const runWork = (run: SpeedRun) => (run.at - run.startAt) / 1000;
/** The speed of the job in work, or null while the measured part is too short for a stable number. */
export function runSpeed(run: SpeedRun | null): number | null {
  if (!run || runWork(run) < minWorkSeconds || runAudio(run) <= 0) return null;
  return runAudio(run) / runWork(run);
}
/** Seconds until the end of the recognition at the measured speed. */
export function runRemaining(run: SpeedRun | null): number | null {
  const speed = runSpeed(run);
  return speed && run ? Math.max(0, (100 - run.percent) / 100 * run.duration / speed) : null;
}
/** Adds a finished, failed or cancelled run to the sum of its model. A run without a stable speed changes nothing. */
export function addSpeedRun(totals: SpeedTotals, run: SpeedRun | null): SpeedTotals {
  if (!run || !run.model || runSpeed(run) === null) return totals;
  const before = totals[run.model] ?? { audio: 0, work: 0 };
  const next = { ...totals, [run.model]: { audio: before.audio + runAudio(run), work: before.work + runWork(run) } };
  return Object.keys(next).length > maxModels ? totals : next;
}
export function averageSpeed(totals: SpeedTotals, model: string): number | null { const item = totals[model]; return item ? item.audio / item.work : null; }
/** "3.2×" below ten, "12×" above. */
export function formatSpeed(speed: number) { return `${speed < 10 ? speed.toFixed(1) : Math.round(speed)}×`; }
/** "40 s", "12 min", "1 h 5 min". */
export function formatRemaining(seconds: number, russian: boolean) {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} ${russian ? "с" : "s"}`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} ${russian ? "мин" : "min"}`;
  return `${Math.floor(minutes / 60)} ${russian ? "ч" : "h"} ${minutes % 60} ${russian ? "мин" : "min"}`;
}
/** The key of the totals: the file name of the model in use. Android gives the name, the computer a path. */
export function speedModel(state: { model?: { name: string } | null; config: { model: string } } | null): string {
  return state?.model?.name ?? state?.config.model.replace(/\\/g, "/").split("/").pop() ?? "";
}
