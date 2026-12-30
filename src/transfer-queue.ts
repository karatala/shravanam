import { youtubeAddress } from "./youtube-address";
export type TransferStatus = "queued" | "running" | "waiting" | "paused" | "ready" | "cancelled" | "failed" | "interrupted";
export type TransferReason = "network" | "wifi" | "storage" | "job-limit" | "metered-budget" | "retry" | "permission" | "validation" | "permanent" | "transient" | "interrupted";
export type TransferRequest = { type: "download"; url: string; audioOnly: boolean; quality: number; explicit?: true } | { type: "media"; mediaId: string; direction: "copy" | "restore"; manifest?: string; expected?: string; sourceRevision?: string } | { type: "folder-sync" } | { type: "feed"; operationId: number; title: string };
export type TransferLimits = { storageBytes: number; maxJobBytes: number; reserveBytes: number; wifiOnly: boolean; /** Downloads that the application starts by itself wait for Wi-Fi. Downloads that the person starts and other transfers follow only wifiOnly. */ autoWifiOnly: boolean; meteredBudgetBytes: number; maxRetries: number };
export type TransferJob = { id: string; request: TransferRequest; origin: "manual" | "auto"; resumePolicy: "automatic" | "explicit"; requiresNetwork: boolean; status: TransferStatus; reason: TransferReason | null; bytes: number; total: number; transferred: number; generation: number; attempts: number; retries: number; retryAt: number; createdAt: number; updatedAt: number; /** The person waits for this job now (the audio of a transcription): it runs before the other jobs and also while the queue is paused. Pause of the queue or of the job, cancel and the end of the job remove the mark. */ urgent?: true };
export type TransferQueue = { format: "shravanam-transfers"; version: 1; paused: boolean; nextId: number; limits: TransferLimits; budget: { day: number; bytes: number }; jobs: TransferJob[] };
export type TransferContext = { now: number; connected: boolean; wifi: boolean; metered: boolean; storedBytes: number; freeBytes: number; resumableBytes?: Record<string, number> };
export type TransferUserCommand =
  | { type: "enqueue"; request: TransferRequest; origin: "manual" | "auto"; resumePolicy?: "automatic" | "explicit"; requiresNetwork?: boolean; total?: number }
  | { type: "configure"; limits: TransferLimits }
  | { type: "pause" | "resume" | "cancel" | "retry" | "remove" | "urgent"; id: string }
  | { type: "move"; id: string; beforeId: string | null }
  | { type: "pause-all" | "resume-all" | "clear-completed" }
  | { type: "batch"; commands: Exclude<TransferUserCommand, { type: "batch" }>[] };
export type TransferQueueCommand = TransferUserCommand
  | { type: "start"; id: string }
  | { type: "progress" | "complete"; id: string; generation: number; bytes: number; total?: number; transferred?: number }
  | { type: "fail"; id: string; generation: number; reason: "permission" | "validation" | "permanent" | "transient" }
  | { type: "interrupted"; id: string; generation: number; recoverable: boolean }
  | { type: "recover" | "tick" };

const statuses: TransferStatus[] = ["queued", "running", "waiting", "paused", "ready", "cancelled", "failed", "interrupted"];
const reasons: TransferReason[] = ["network", "wifi", "storage", "job-limit", "metered-budget", "retry", "permission", "validation", "permanent", "transient", "interrupted"];
const maxBytes = 1024 * 1024 * 1024 * 1024 * 1024;
export const transferQueueBounds = { jobs: 256, batch: 512, jsonChars: 1024 * 1024, maxJobBytes: 20 * 1024 * 1024 * 1024, retryBaseMs: 5000, retryMaxMs: 30 * 60 * 1000 };
export const defaultTransferLimits: TransferLimits = { storageBytes: 0, maxJobBytes: transferQueueBounds.maxJobBytes, reserveBytes: 64 * 1024 * 1024, wifiOnly: false, autoWifiOnly: true, meteredBudgetBytes: 0, maxRetries: 3 };
const integer = (value: unknown, maximum = Number.MAX_SAFE_INTEGER): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= maximum;
const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const exact = (value: Record<string, unknown>, required: string[], optional: string[] = []) => required.every(key => Object.prototype.hasOwnProperty.call(value, key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
const jobId = (value: unknown): value is string => typeof value === "string" && /^t[1-9][0-9]{0,14}$/.test(value);
const fail = () => new Error("Cannot read the transfer queue. Keep the existing data and retry, or restore a saved copy. / Не удалось прочитать очередь передач. Сохраните текущие данные и повторите попытку либо восстановите сохранённую копию.");

/** The canonical address of one YouTube video. The shared parser in youtube-address.ts owns the accepted link forms. */
export function canonicalTransferUrl(value: string): string {
  const address = youtubeAddress(value);
  if (!address) throw fail();
  return address.url;
}

function normalizeRequest(value: unknown): TransferRequest {
  if (!object(value)) throw fail();
  if (value.type === "feed" && exact(value, ["type", "operationId", "title"]) && integer(value.operationId) && Number(value.operationId) > 0 && typeof value.title === "string" && value.title.length <= 4096) return { type: "feed", operationId: value.operationId as number, title: value.title };
  if (value.type === "folder-sync" && exact(value, ["type"])) return { type: "folder-sync" };
  if (value.type === "download" && exact(value, ["type", "url", "audioOnly", "quality"], ["explicit"]) && typeof value.url === "string" && typeof value.audioOnly === "boolean" && (value.audioOnly ? [0, 480, 720, 1080] : [480, 720, 1080]).includes(value.quality as number) && (value.explicit === undefined || value.explicit === true)) {
    // A site recording page that the native site parser already accepted downloads as one audio file.
    // explicit marks a link that the person chose; only then may the native side ask yt-dlp when the page has no media.
    if (value.audioOnly && value.url.length <= 2048 && /^https:\/\/[A-Za-z0-9.-]+\/[^\s#]*$/.test(value.url) && !/^https:\/\/(?:youtu\.be|(?:[a-z0-9-]+\.)?youtube\.com)\//i.test(value.url)) return { type: "download", url: value.url, audioOnly: true, quality: 0, ...(value.explicit ? { explicit: true } : {}) };
    return { type: "download", url: canonicalTransferUrl(value.url), audioOnly: value.audioOnly, quality: value.audioOnly ? 0 : value.quality as number };
  }
  if (value.type === "media" && exact(value, ["type", "mediaId", "direction"], ["manifest", "expected", "sourceRevision"]) && typeof value.mediaId === "string" && /^[a-z][a-z0-9_-]{0,95}$/.test(value.mediaId) && ["copy", "restore"].includes(value.direction as string)) {
    if (value.direction === "restore" && (typeof value.manifest !== "string" || !new RegExp(`^asset-${value.mediaId}-[a-f0-9]{64}\\.json$`).test(value.manifest))) throw fail();
    if (value.direction === "restore") {
      if (typeof value.expected !== "string" || value.expected.length > 16384) throw fail();
      let expected: unknown;
      try { expected = JSON.parse(value.expected); } catch { throw fail(); }
      if (!object(expected) || expected.id !== value.mediaId || expected.kind !== "media" || !object(expected.value)) throw fail();
    }
    if (value.direction === "copy" && (value.manifest !== undefined || value.expected !== undefined)) throw fail();
    if (value.sourceRevision !== undefined && (typeof value.sourceRevision !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(value.sourceRevision))) throw fail();
    return { type: "media", mediaId: value.mediaId, direction: value.direction as "copy" | "restore", ...(value.direction === "restore" ? { manifest: value.manifest as string, expected: value.expected as string } : {}), ...(value.sourceRevision ? { sourceRevision: value.sourceRevision as string } : {}) };
  }
  throw fail();
}

export function transferKey(request: TransferRequest): string {
  const value = normalizeRequest(request);
  if (value.type === "feed") return `feed:${value.operationId}`;
  return value.type === "download" ? `download:${value.url}:${value.audioOnly ? "audio" : `video:${value.quality}`}` : value.type === "media" ? `media:${value.mediaId}:${value.direction}:${value.sourceRevision || value.manifest || ""}` : "folder-sync";
}
export function validTransferLimits(value: unknown): value is TransferLimits {
  return object(value) && exact(value, ["storageBytes", "maxJobBytes", "reserveBytes", "wifiOnly", "autoWifiOnly", "meteredBudgetBytes", "maxRetries"]) && integer(value.storageBytes, maxBytes) && integer(value.maxJobBytes, transferQueueBounds.maxJobBytes) && value.maxJobBytes > 0 && integer(value.reserveBytes, maxBytes) && typeof value.wifiOnly === "boolean" && typeof value.autoWifiOnly === "boolean" && integer(value.meteredBudgetBytes, maxBytes) && integer(value.maxRetries, 8);
}
export function createTransferQueue(limits: TransferLimits = defaultTransferLimits): TransferQueue {
  if (!validTransferLimits(limits)) throw fail();
  return { format: "shravanam-transfers", version: 1, paused: false, nextId: 1, limits: { ...limits }, budget: { day: 0, bytes: 0 }, jobs: [] };
}
export function validTransferQueue(value: unknown): value is TransferQueue {
  if (!object(value) || !exact(value, ["format", "version", "paused", "nextId", "limits", "budget", "jobs"]) || value.format !== "shravanam-transfers" || value.version !== 1 || typeof value.paused !== "boolean" || !integer(value.nextId, 999999999999999) || value.nextId < 1 || !validTransferLimits(value.limits) || !object(value.budget) || !exact(value.budget, ["day", "bytes"]) || !integer(value.budget.day) || !integer(value.budget.bytes, maxBytes) || !Array.isArray(value.jobs) || value.jobs.length > transferQueueBounds.jobs) return false;
  const ids: string[] = [], keys: string[] = [];
  let running = 0;
  for (const job of value.jobs) {
    if (!object(job) || !exact(job, ["id", "request", "origin", "resumePolicy", "requiresNetwork", "status", "reason", "bytes", "total", "transferred", "generation", "attempts", "retries", "retryAt", "createdAt", "updatedAt"], ["urgent"]) || job.urgent !== undefined && job.urgent !== true || !jobId(job.id) || Number(job.id.slice(1)) >= value.nextId || ids.includes(job.id) || !["manual", "auto"].includes(job.origin as string) || !["automatic", "explicit"].includes(job.resumePolicy as string) || typeof job.requiresNetwork !== "boolean" || !statuses.includes(job.status as TransferStatus) || job.reason !== null && !reasons.includes(job.reason as TransferReason)) return false;
    for (const key of ["bytes", "total", "transferred", "generation", "attempts", "retries", "retryAt", "createdAt", "updatedAt"]) if (!integer(job[key], ["bytes", "total", "transferred"].includes(key) ? maxBytes : Number.MAX_SAFE_INTEGER)) return false;
    if ((job.total as number) > 0 && (job.bytes as number) > (job.total as number) || (job.retries as number) > 8 || (job.generation as number) !== job.attempts || job.status === "running" && !(job.generation as number)) return false;
    let request: TransferRequest;
    try { request = normalizeRequest(job.request); } catch { return false; }
    if (request.type === "download" && (job.request as TransferRequest & { url: string; quality: number }).url !== request.url || request.type === "download" && (job.request as TransferRequest & { quality: number }).quality !== request.quality) return false;
    if (["download", "feed"].includes(request.type) && !job.requiresNetwork) return false;
    const key = transferKey(request);
    if (keys.includes(key)) return false;
    ids.push(job.id); keys.push(key);
    if (job.status === "running") running++;
  }
  return running <= 1;
}
export function readTransferQueue(text: string): TransferQueue {
  if (typeof text !== "string" || text.length > transferQueueBounds.jsonChars) throw fail();
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw fail(); }
  // A queue saved before the separate rule for automatic downloads gets its default, so its jobs stay.
  if (object(value) && object(value.limits) && value.limits.autoWifiOnly === undefined) value.limits.autoWifiOnly = defaultTransferLimits.autoWifiOnly;
  if (!validTransferQueue(value)) throw fail();
  return value;
}
export function writeTransferQueue(state: TransferQueue): string {
  if (!validTransferQueue(state)) throw fail();
  const text = JSON.stringify(state);
  if (text.length > transferQueueBounds.jsonChars) throw fail();
  return text;
}
function checkContext(context: TransferContext) {
  if (!object(context) || !integer(context.now, Number.MAX_SAFE_INTEGER - transferQueueBounds.retryMaxMs) || typeof context.connected !== "boolean" || typeof context.wifi !== "boolean" || typeof context.metered !== "boolean" || !integer(context.storedBytes, maxBytes) || !integer(context.freeBytes, maxBytes)) throw fail();
  if (context.resumableBytes !== undefined && (!object(context.resumableBytes) || Object.keys(context.resumableBytes).length > transferQueueBounds.jobs || Object.keys(context.resumableBytes).some(id => !jobId(id) || !integer(context.resumableBytes![id], maxBytes)))) throw fail();
}
export function validTransferCommand(command: unknown): command is TransferQueueCommand {
  if (!object(command)) return false;
  if (["recover", "tick", "pause-all", "resume-all", "clear-completed"].includes(command.type as string)) return exact(command, ["type"]);
  if (command.type === "batch") return exact(command, ["type", "commands"]) && Array.isArray(command.commands) && command.commands.length > 0 && command.commands.length <= transferQueueBounds.batch && command.commands.every(item => object(item) && item.type !== "batch" && validTransferUserCommand(item));
  if (command.type === "configure") return exact(command, ["type", "limits"]) && validTransferLimits(command.limits);
  if (command.type === "enqueue") {
    if (!exact(command, ["type", "request", "origin"], ["resumePolicy", "requiresNetwork", "total"]) || !["manual", "auto"].includes(command.origin as string) || command.resumePolicy !== undefined && !["automatic", "explicit"].includes(command.resumePolicy as string) || command.requiresNetwork !== undefined && typeof command.requiresNetwork !== "boolean" || command.total !== undefined && !integer(command.total, maxBytes)) return false;
    try { return !["download", "feed"].includes(normalizeRequest(command.request).type) || command.requiresNetwork !== false; } catch { return false; }
  }
  if (!jobId(command.id)) return false;
  if (["pause", "resume", "cancel", "retry", "remove", "start", "urgent"].includes(command.type as string)) return exact(command, ["type", "id"]);
  if (command.type === "move") return exact(command, ["type", "id", "beforeId"]) && (command.beforeId === null || jobId(command.beforeId));
  if (!integer(command.generation) || !command.generation) return false;
  if (command.type === "progress" || command.type === "complete") return exact(command, ["type", "id", "generation", "bytes"], ["total", "transferred"]) && integer(command.bytes, maxBytes) && (command.total === undefined || integer(command.total, maxBytes)) && (command.transferred === undefined || integer(command.transferred, maxBytes));
  if (command.type === "fail") return exact(command, ["type", "id", "generation", "reason"]) && ["permission", "validation", "permanent", "transient"].includes(command.reason as string);
  return command.type === "interrupted" && exact(command, ["type", "id", "generation", "recoverable"]) && typeof command.recoverable === "boolean";
}
export function validTransferUserCommand(command: unknown): command is TransferUserCommand {
  return validTransferCommand(command) && !["start", "progress", "complete", "fail", "interrupted", "recover", "tick"].includes(command.type);
}

function verifiedOffset(job: TransferJob, context: TransferContext): number {
  const offset = context.resumableBytes && Object.prototype.hasOwnProperty.call(context.resumableBytes, job.id) ? context.resumableBytes[job.id] : 0;
  return job.total ? Math.min(job.total, offset) : offset;
}
/** An automatic download that nobody waits for. The audio of a transcription is urgent, so it does not wait. */
export function waitsForWifi(job: TransferJob, limits: TransferLimits): boolean { return limits.autoWifiOnly && job.origin === "auto" && job.request.type === "download" && !job.urgent; }
function blocked(job: TransferJob, state: TransferQueue, context: TransferContext): TransferReason | null {
  if (job.retryAt > context.now) return "retry";
  if (job.requiresNetwork && !context.connected) return "network";
  if (job.requiresNetwork && !context.wifi && (state.limits.wifiOnly || waitsForWifi(job, state.limits))) return "wifi";
  const completed = job.status === "running" ? job.bytes : verifiedOffset(job, context);
  if (Math.max(job.total, completed) > state.limits.maxJobBytes) return "job-limit";
  const remaining = job.total ? Math.max(0, job.total - completed) : 0;
  const privateRemaining = job.request.type === "download" ? remaining : 0;
  if (context.freeBytes < state.limits.reserveBytes + privateRemaining || job.request.type === "download" && state.limits.storageBytes && Math.max(context.storedBytes, completed) + privateRemaining > state.limits.storageBytes) return "storage";
  const budget = state.budget.day < Math.floor(context.now / 86400000) ? 0 : state.budget.bytes;
  if (job.requiresNetwork && context.metered && state.limits.meteredBudgetBytes && ((job.status === "running" ? budget > state.limits.meteredBudgetBytes : budget >= state.limits.meteredBudgetBytes) || remaining > state.limits.meteredBudgetBytes - budget)) return "metered-budget";
  return null;
}
export function selectTransferJob(state: TransferQueue, context: TransferContext): TransferJob | null {
  checkContext(context);
  if (state.jobs.some(job => job.status === "running")) return null;
  for (const job of state.jobs) if (job.urgent && ["queued", "waiting"].includes(job.status) && !blocked(job, state, context)) return job;
  if (state.paused) return null;
  for (const origin of ["manual", "auto"]) for (const job of state.jobs) if (job.origin === origin && ["queued", "waiting"].includes(job.status) && !blocked(job, state, context)) return job;
  return null;
}
function retryFailure(job: TransferJob, state: TransferQueue, now: number, reason: "transient" | "interrupted") {
  job.reason = reason; job.updatedAt = now;
  if (job.resumePolicy === "automatic" && job.retries < state.limits.maxRetries) {
    job.retries++; job.status = "waiting";
    job.retryAt = now + Math.min(transferQueueBounds.retryMaxMs, transferQueueBounds.retryBaseMs * Math.pow(2, job.retries - 1));
  } else { job.status = reason === "interrupted" ? "interrupted" : "failed"; job.retryAt = 0; }
}
function reconcile(state: TransferQueue, context: TransferContext) {
  const day = Math.floor(context.now / 86400000);
  if (day > state.budget.day) state.budget = { day, bytes: 0 };
  for (const job of state.jobs) {
    if (!["queued", "waiting", "running"].includes(job.status)) { delete job.urgent; continue; }
    const reason = blocked(job, state, context);
    if (reason) { job.status = "waiting"; job.reason = reason; }
    else if (job.status !== "running") { job.status = "queued"; job.reason = null; job.retryAt = 0; }
  }
}
export function reduceTransferQueue(input: TransferQueue, command: TransferQueueCommand, context: TransferContext): TransferQueue {
  checkContext(context);
  if (!validTransferCommand(command)) throw fail();
  const state = readTransferQueue(writeTransferQueue(input));
  const day = Math.floor(context.now / 86400000);
  if (day > state.budget.day) state.budget = { day, bytes: 0 };
  // One batch is one saved change: either every command applies or the queue keeps its previous state.
  if (command.type === "batch") {
    const keys: Record<string, string> = {};
    for (const job of state.jobs) keys[transferKey(job.request)] = job.id;
    for (const item of command.commands) applyTransferCommand(state, item, context, keys);
  } else applyTransferCommand(state, command, context);
  reconcile(state, context);
  writeTransferQueue(state);
  return state;
}
function applyTransferCommand(state: TransferQueue, command: Exclude<TransferQueueCommand, { type: "batch" }>, context: TransferContext, keys?: Record<string, string>) {
  if (command.type === "configure") state.limits = { ...command.limits };
  else if (command.type === "clear-completed") state.jobs = state.jobs.filter(job => job.status !== "ready" && job.status !== "cancelled");
  else if (command.type === "pause-all") {
    state.paused = true;
    for (const job of state.jobs) { delete job.urgent; if (job.status === "running") { job.status = "queued"; job.reason = null; job.retryAt = 0; job.updatedAt = context.now; } }
  } else if (command.type === "resume-all") state.paused = false;
  else if (command.type === "recover") {
    for (const job of state.jobs) if (job.status === "running") retryFailure(job, state, context.now, "interrupted");
  } else if (command.type === "enqueue") {
    const request = normalizeRequest(command.request), key = transferKey(request);
    const existing = keys ? state.jobs.find(job => job.id === keys[key]) : state.jobs.find(job => transferKey(job.request) === key);
    if (existing) {
      if (command.origin === "manual") existing.origin = "manual";
      if (request.type === "folder-sync" && existing.status === "ready") { existing.status = "queued"; existing.reason = null; existing.bytes = 0; existing.transferred = 0; existing.total = command.total || 0; existing.retries = 0; existing.retryAt = 0; existing.updatedAt = context.now; }
      // Dedupe cannot undo an explicit pause/cancel or silently retry a failed job.
    } else {
      if (state.jobs.length >= transferQueueBounds.jobs || state.nextId >= 999999999999999) throw fail();
      if (keys) keys[key] = `t${state.nextId}`;
      state.jobs.push({ id: `t${state.nextId++}`, request, origin: command.origin, resumePolicy: command.resumePolicy || "automatic", requiresNetwork: command.requiresNetwork ?? ["download", "feed"].includes(request.type), status: "queued", reason: null, bytes: 0, total: command.total || 0, transferred: 0, generation: 0, attempts: 0, retries: 0, retryAt: 0, createdAt: context.now, updatedAt: context.now });
    }
  } else if ("id" in command) {
    const job = state.jobs.find(value => value.id === command.id);
    if (job) {
      if (command.type === "remove") {
        if (job.status === "running") throw new Error("Cancel the transfer before removing it. / Отмените передачу перед удалением из очереди.");
        state.jobs = state.jobs.filter(value => value.id !== job.id);
      } else if (command.type === "move") {
        if (command.beforeId !== job.id && (command.beforeId === null || state.jobs.some(value => value.id === command.beforeId))) {
          state.jobs = state.jobs.filter(value => value.id !== job.id);
          state.jobs.splice(command.beforeId === null ? state.jobs.length : state.jobs.findIndex(value => value.id === command.beforeId), 0, job);
        }
      } else if (command.type === "start") {
        reconcile(state, context);
        if (selectTransferJob(state, context)?.id === job.id) { job.status = "running"; job.reason = null; job.bytes = verifiedOffset(job, context); job.transferred = 0; job.generation++; job.attempts++; job.retryAt = 0; job.updatedAt = context.now; }
      } else if (command.type === "urgent") { if (["queued", "running", "waiting"].includes(job.status)) job.urgent = true; }
      else if (command.type === "pause" && ["queued", "running", "waiting", "interrupted"].includes(job.status)) { job.status = "paused"; job.reason = null; job.retryAt = 0; job.updatedAt = context.now; }
      else if (command.type === "cancel" && !["ready", "cancelled"].includes(job.status)) { job.status = "cancelled"; job.reason = null; job.retryAt = 0; job.updatedAt = context.now; }
      else if ((command.type === "resume" && ["paused", "interrupted"].includes(job.status)) || command.type === "retry" && ["failed", "interrupted", "cancelled"].includes(job.status)) { job.status = "queued"; job.reason = null; job.retries = 0; job.retryAt = 0; job.updatedAt = context.now; }
      else if ("generation" in command && job.status === "running" && command.generation === job.generation) {
        if (command.type === "progress" || command.type === "complete") {
          const transferred = command.transferred ?? command.bytes;
          if (transferred >= job.transferred) {
            const delta = transferred - job.transferred;
            if (job.requiresNetwork && context.metered) state.budget.bytes = Math.min(maxBytes, state.budget.bytes + delta);
            job.bytes = Math.max(job.bytes, command.bytes); job.transferred = transferred; job.total = Math.max(command.total || job.total, job.bytes); job.updatedAt = context.now;
            if (command.type === "complete" && Math.max(job.total, job.bytes) <= state.limits.maxJobBytes) { job.status = "ready"; job.reason = null; job.retryAt = 0; }
          }
        } else if (command.type === "fail") {
          if (command.reason === "transient") retryFailure(job, state, context.now, "transient");
          else { job.status = "failed"; job.reason = command.reason; job.retryAt = 0; job.updatedAt = context.now; }
        } else if (command.type === "interrupted") {
          if (command.recoverable) retryFailure(job, state, context.now, "interrupted");
          else { job.status = "interrupted"; job.reason = "interrupted"; job.retryAt = 0; job.updatedAt = context.now; }
        }
      }
    }
  }
}

export function transferQueueDispatch(text: string): string {
  if (typeof text !== "string" || text.length > 2 * transferQueueBounds.jsonChars) throw fail();
  const input = JSON.parse(text) as { state: TransferQueue | null; command: TransferQueueCommand; context: TransferContext };
  if (!object(input) || !exact(input, ["state", "command", "context"])) throw fail();
  const previous = input.state === null ? createTransferQueue() : readTransferQueue(JSON.stringify(input.state));
  const before = previous.jobs.find(job => job.status === "running");
  const state = reduceTransferQueue(previous, input.command, input.context);
  const after = state.jobs.find(job => job.status === "running");
  const stop = before && (!after || after.id !== before.id || after.generation !== before.generation) ? { id: before.id, generation: before.generation } : null;
  return JSON.stringify({ state, next: selectTransferJob(state, input.context), stop });
}
