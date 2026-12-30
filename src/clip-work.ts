import { get, writable } from "svelte/store";
import type { ClipJob, ClipRequest, ClipState } from "./clip";
import { requestLibrary } from "./library-client";
import { localization } from "./localization";
import { notifyError } from "./notices";
import { showStatus } from "./status-banner";

/** The clip that the host saves now or saved last. The work goes on when its window closes: the end then shows as a status or as a notice with Retry. */
export const clipJob = writable<ClipJob | null>(null);
export const clipWorking = (job: ClipJob | null) => !!job && ["choosing", "downloading", "saving"].includes(job.phase);
/** The clip window is open and shows a failure itself. */
export const clipWindowOpen = writable(false);
let timer: ReturnType<typeof setTimeout> | undefined, lastRequest: ClipRequest | null = null;

const localized = (message: string) => message.includes(" / ") ? message.split(" / ")[get(localization).language === "ru" ? 1 : 0] : message;
function apply({ job }: ClipState) {
  const wasWorking = clipWorking(get(clipJob));
  clipJob.set(job);
  clearTimeout(timer);
  if (clipWorking(job)) { timer = setTimeout(() => void poll(), 700); return; }
  if (!wasWorking || !job) return;
  if (job.phase === "complete") showStatus((get(localization).language === "ru" ? "Клип сохранён: " : "Clip saved: ") + job.name);
  else if (job.phase === "failed" && !get(clipWindowOpen)) notifyError(localized(job.error), undefined, { label: get(localization).language === "ru" ? "Повторить" : "Retry", run: () => lastRequest && startClip(lastRequest) });
}
async function poll() {
  // A lost answer of the host is asked again; the host owns the work.
  try { apply(await requestLibrary({ type: "clip", command: { type: "state" } })); }
  catch { clearTimeout(timer); timer = setTimeout(() => void poll(), 2000); }
}
export async function startClip(clip: ClipRequest) { lastRequest = clip; apply(await requestLibrary({ type: "clip", command: { type: "start", clip } })); }
export async function cancelClip() { apply(await requestLibrary({ type: "clip", command: { type: "cancel" } })); }
