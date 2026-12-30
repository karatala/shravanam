import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import { canonicalTransferUrl, createTransferQueue, defaultTransferLimits, readTransferQueue, reduceTransferQueue, selectTransferJob, transferKey, transferQueueBounds, transferQueueDispatch, validTransferCommand, validTransferUserCommand, validTransferQueue, writeTransferQueue, type TransferContext, type TransferQueue, type TransferQueueCommand, type TransferRequest } from "../src/transfer-queue";

const context: TransferContext = { now: 1000, connected: true, wifi: true, metered: false, storedBytes: 0, freeBytes: 100 * 1024 * 1024 * 1024 };
const audio: TransferRequest = { type: "download", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", audioOnly: true, quality: 0 };
const video: TransferRequest = { ...audio, audioOnly: false, quality: 720 };
const copy: TransferRequest = { type: "media", mediaId: "book", direction: "copy" };
const restore: TransferRequest = { type: "media", mediaId: "book", direction: "restore", manifest: `asset-book-${"a".repeat(64)}.json`, expected: JSON.stringify({ id: "book", kind: "media", value: { title: "Book", mediaType: "audio", file: null, sourceId: null } }) };
const step = (state: TransferQueue, command: TransferQueueCommand, changes: Partial<TransferContext> = {}) => reduceTransferQueue(state, command, { ...context, ...changes });
const enqueue = (state = createTransferQueue(), request = audio, origin: "manual" | "auto" = "manual", total = 0) => step(state, { type: "enqueue", request, origin, total });
const start = (state: TransferQueue, changes: Partial<TransferContext> = {}) => step(state, { type: "start", id: selectTransferJob(state, { ...context, ...changes })!.id }, changes);
const current = (state: TransferQueue) => state.jobs.find(job => job.status === "running")!;

test("canonical dedupe keeps modes/qualities distinct and does not restart paused/cancelled jobs", () => {
  let state = enqueue(undefined, { ...audio, url: "https://youtu.be/dQw4w9WgXcQ?t=20", quality: 720 }, "auto");
  state = enqueue(state, audio);
  expect(state.jobs).toHaveLength(1);
  expect(state.jobs[0].origin).toBe("manual");
  expect(state.jobs[0].request).toEqual(audio);
  state = step(state, { type: "pause", id: "t1" });
  state = enqueue(state, audio);
  expect(state.jobs[0].status).toBe("paused");
  state = step(state, { type: "cancel", id: "t1" });
  state = enqueue(state, audio);
  expect(state.jobs[0].status).toBe("cancelled");
  state = enqueue(state, video);
  state = enqueue(state, { ...video, quality: 1080 });
  expect(state.jobs).toHaveLength(3);
  expect(canonicalTransferUrl("https://m.youtube.com/shorts/dQw4w9WgXcQ")).toBe(audio.type === "download" ? audio.url : "");
  for (const url of ["https://youtube.com.evil/watch?v=dQw4w9WgXcQ", "https://user@youtube.com/watch?v=dQw4w9WgXcQ", "file:///etc/passwd", "https://youtube.com/watch?v=dQw4w9WgXcQ&v=9bZkp7q19f0"]) expect(() => canonicalTransferUrl(url)).toThrow();
});

test("manual jobs precede automatic jobs, move preserves that priority, one worker runs", () => {
  let state = enqueue(undefined, audio, "auto");
  state = enqueue(state, video, "manual");
  state = enqueue(state, copy, "manual");
  expect(selectTransferJob(state, context)?.id).toBe("t2");
  state = step(state, { type: "move", id: "t3", beforeId: "t2" });
  expect(selectTransferJob(state, context)?.id).toBe("t3");
  state = step(state, { type: "start", id: "t1" });
  expect(current(state)).toBeUndefined();
  state = start(state);
  expect(current(state).id).toBe("t3");
  expect(selectTransferJob(state, context)).toBeNull();
  expect(() => step(state, { type: "remove", id: "t3" })).toThrow("Cancel");
});

test("pause-all stops the current generation, retains manual pause and requires resume-all", () => {
  let state = enqueue(enqueue(), copy);
  state = step(state, { type: "pause", id: "t2" });
  state = start(state);
  const input = writeTransferQueue(state);
  const result = JSON.parse(transferQueueDispatch(JSON.stringify({ state, command: { type: "pause-all" }, context })));
  expect(writeTransferQueue(state)).toBe(input);
  expect(result.stop).toEqual({ id: "t1", generation: 1 });
  expect(result.next).toBeNull();
  expect(result.state.paused).toBe(true);
  state = readTransferQueue(JSON.stringify(result.state));
  state = step(state, { type: "resume-all" });
  expect(selectTransferJob(state, context)?.id).toBe("t1");
  expect(state.jobs[1].status).toBe("paused");
  state = start(state);
  expect(current(state).generation).toBe(2);
  state = step(state, { type: "complete", id: "t1", generation: 1, bytes: 100 });
  expect(current(state).status).toBe("running");
  state = step(state, { type: "cancel", id: "t1" });
  state = step(state, { type: "complete", id: "t1", generation: 2, bytes: 100 });
  expect(state.jobs[0].status).toBe("cancelled");
});

test("constraints wait without deleting files or changing unrelated jobs", () => {
  const limits = { ...defaultTransferLimits, storageBytes: 1000, maxJobBytes: 800, reserveBytes: 100, wifiOnly: true, meteredBudgetBytes: 500 };
  const state = enqueue(createTransferQueue(limits), audio, "manual", 300);
  expect(step(state, { type: "tick" }, { connected: false }).jobs[0].reason).toBe("network");
  expect(step(state, { type: "tick" }, { wifi: false }).jobs[0].reason).toBe("wifi");
  expect(step(state, { type: "tick" }, { storedBytes: 800 }).jobs[0].reason).toBe("storage");
  expect(step(state, { type: "tick" }, { freeBytes: 399 }).jobs[0].reason).toBe("storage");
  const large = enqueue(createTransferQueue(limits), video, "manual", 900);
  expect(large.jobs[0].reason).toBe("job-limit");
  const local = enqueue(createTransferQueue(limits), copy, "manual", 300);
  expect(selectTransferJob(local, { ...context, connected: false, wifi: false })?.id).toBe("t1");
  expect(selectTransferJob(local, { ...context, freeBytes: 150, storedBytes: 2000 })?.id).toBe("t1");
  expect(selectTransferJob(local, { ...context, freeBytes: 99 })).toBeNull();
  expect(state.jobs[0].status).toBe("queued");
});

test("automatic downloads wait for Wi-Fi, work of the person and other transfers do not", () => {
  const mobile = { wifi: false, metered: true };
  const automatic = step(enqueue(undefined, audio, "auto"), { type: "tick" }, mobile);
  expect(automatic.jobs[0]).toMatchObject({ status: "waiting", reason: "wifi" });
  expect(step(automatic, { type: "tick" }).jobs[0].status).toBe("queued");
  expect(selectTransferJob(step(automatic, { type: "urgent", id: "t1" }, mobile), { ...context, ...mobile })?.id).toBe("t1");
  expect(selectTransferJob(enqueue(automatic, audio), { ...context, ...mobile })?.id).toBe("t1");
  for (const [request, origin] of [[audio, "manual"], [{ type: "folder-sync" }, "auto"]] as [TransferRequest, "manual" | "auto"][]) expect(selectTransferJob(enqueue(undefined, request, origin), { ...context, ...mobile })?.id).toBe("t1");
  expect(selectTransferJob(enqueue(createTransferQueue({ ...defaultTransferLimits, autoWifiOnly: false }), audio, "auto"), { ...context, ...mobile })?.id).toBe("t1");
  const { autoWifiOnly, ...older } = defaultTransferLimits;
  expect(autoWifiOnly).toBe(true);
  expect(readTransferQueue(JSON.stringify({ ...automatic, limits: older })).limits).toEqual(defaultTransferLimits);
});

test("resume reserves only verified remaining bytes and meters new bytes rather than cached parts", () => {
  const limits = { ...defaultTransferLimits, storageBytes: 1200, maxJobBytes: 1000, reserveBytes: 100, meteredBudgetBytes: 300 };
  let state = enqueue(createTransferQueue(limits), audio, "manual", 1000);
  const resumed = { metered: true, storedBytes: 800, freeBytes: 400, resumableBytes: { t1: 800 } };
  expect(selectTransferJob(state, { ...context, metered: true, storedBytes: 800, freeBytes: 400 })).toBeNull();
  expect(selectTransferJob(state, { ...context, ...resumed })?.id).toBe("t1");
  state = start(state, resumed);
  expect(current(state).bytes).toBe(800);
  state = step(state, { type: "progress", id: "t1", generation: 1, bytes: 900, transferred: 100 }, resumed);
  expect(state.budget.bytes).toBe(100);
  state = step(state, { type: "progress", id: "t1", generation: 1, bytes: 900, transferred: 100 }, resumed);
  expect(state.budget.bytes).toBe(100);
  state = step(state, { type: "complete", id: "t1", generation: 1, bytes: 1000, transferred: 200, total: 1000 }, resumed);
  expect(state.budget.bytes).toBe(200);
  expect(state.jobs[0].status).toBe("ready");
  expect(selectTransferJob(enqueue(state, video, "manual", 200), { ...context, ...resumed })).toBeNull();
});

test("metered accounting handles multipart counters, UTC reset and unknown-size overrun", () => {
  let state = enqueue(createTransferQueue({ ...defaultTransferLimits, reserveBytes: 0, meteredBudgetBytes: 100 }));
  state = start(state, { metered: true });
  state = step(state, { type: "progress", id: "t1", generation: 1, bytes: 80, transferred: 50 }, { metered: true });
  state = step(state, { type: "progress", id: "t1", generation: 1, bytes: 30, transferred: 90 }, { metered: true });
  expect(state.jobs[0].bytes).toBe(80);
  expect(state.budget.bytes).toBe(90);
  state = step(state, { type: "progress", id: "t1", generation: 1, bytes: 95, transferred: 101 }, { metered: true });
  expect(state.jobs[0].status).toBe("waiting");
  expect(state.jobs[0].reason).toBe("metered-budget");
  state = step(state, { type: "tick" }, { now: 86400000, metered: true });
  expect(state.budget.bytes).toBe(0);
  expect(state.jobs[0].status).toBe("queued");
  state = step(state, { type: "tick" }, { now: 1000, metered: true });
  expect(state.budget.day).toBe(1);
});

test("only transient failures and authorized preemption retry with bounded exponential delays", () => {
  let state = enqueue();
  let now = 1000;
  for (let attempt = 1; attempt <= 4; attempt++) {
    state = start(state, { now });
    state = step(state, { type: "fail", id: "t1", generation: attempt, reason: "transient" }, { now });
    expect(state.jobs[0].retries).toBe(Math.min(attempt, 3));
    if (attempt <= 3) {
      expect(state.jobs[0].status).toBe("waiting");
      expect(state.jobs[0].retryAt).toBe(now + 5000 * 2 ** (attempt - 1));
      expect(selectTransferJob(state, { ...context, now: state.jobs[0].retryAt - 1 })).toBeNull();
      now = state.jobs[0].retryAt;
    } else expect(state.jobs[0].status).toBe("failed");
  }
  for (const reason of ["permission", "validation", "permanent"] as const) {
    const failed = step(start(enqueue()), { type: "fail", id: "t1", generation: 1, reason });
    expect(failed.jobs[0].status).toBe("failed");
    expect(failed.jobs[0].retries).toBe(0);
    expect(selectTransferJob(failed, context)).toBeNull();
  }
  state = step(state, { type: "retry", id: "t1" });
  expect(state.jobs[0].retries).toBe(0);
});

test("persisted recovery retains queued/waiting and never revives manual pause/cancel", () => {
  let state = enqueue(enqueue(enqueue(), copy), video);
  state = step(state, { type: "pause", id: "t2" });
  state = step(state, { type: "cancel", id: "t3" });
  state = start(state);
  state = readTransferQueue(writeTransferQueue(state));
  state = step(state, { type: "recover" });
  expect(state.jobs.map(job => job.status)).toEqual(["waiting", "paused", "cancelled"]);
  expect(state.jobs[0].retryAt).toBe(6000);
  expect(state.jobs[0].retries).toBe(1);
  const retained = step(state, { type: "recover" });
  expect(retained).toEqual(state);
  let explicit = step(createTransferQueue(), { type: "enqueue", request: audio, origin: "manual", resumePolicy: "explicit" });
  explicit = step(start(explicit), { type: "recover" });
  expect(explicit.jobs[0].status).toBe("interrupted");
  expect(selectTransferJob(explicit, { ...context, now: 100000 })).toBeNull();
  expect(step(explicit, { type: "resume", id: "t1" }).jobs[0].status).toBe("queued");
});

test("folder-sync can repeat after success while media ready/deduped identity remains safe", () => {
  let state = enqueue(undefined, { type: "folder-sync" }, "auto");
  state = step(start(state), { type: "complete", id: "t1", generation: 1, bytes: 10 });
  state = enqueue(state, { type: "folder-sync" }, "auto");
  expect(state.jobs).toHaveLength(1);
  expect(state.jobs[0].status).toBe("queued");
  state = start(state);
  expect(current(state).generation).toBe(2);
  let media = enqueue(undefined, copy);
  media = step(start(media), { type: "complete", id: "t1", generation: 1, bytes: 10 });
  expect(enqueue(media, copy).jobs[0].status).toBe("ready");
  expect(transferKey(copy)).not.toBe(transferKey({ ...copy, sourceRevision: "sha256:abc" }));
  expect(transferKey(restore)).not.toBe(transferKey({ ...restore, manifest: `asset-book-${"b".repeat(64)}.json` }));
  expect(validTransferCommand({ type: "enqueue", request: { ...restore, expected: undefined }, origin: "manual" })).toBe(false);
  expect(validTransferCommand({ type: "enqueue", request: { ...restore, expected: '{"id":"other","kind":"media","value":{}}' }, origin: "manual" })).toBe(false);
});

test("versioned JSON rejects malformed, duplicate, excessive and untrusted queue state", () => {
  const state = enqueue();
  expect(readTransferQueue(writeTransferQueue(state))).toEqual(state);
  expect(validTransferQueue({ ...state, version: 2 })).toBe(false);
  expect(validTransferQueue({ ...state, jobs: [state.jobs[0], state.jobs[0]] })).toBe(false);
  expect(validTransferQueue({ ...state, jobs: [{ ...state.jobs[0], nativePath: "secret" }] })).toBe(false);
  expect(validTransferQueue({ ...state, jobs: [{ ...state.jobs[0], generation: 2 }] })).toBe(false);
  expect(() => readTransferQueue("broken")).toThrow();
  expect(() => readTransferQueue(" ".repeat(transferQueueBounds.jsonChars + 1))).toThrow();
  expect(() => step(state, { type: "tick" }, { freeBytes: NaN })).toThrow();
  expect(validTransferCommand({ type: "configure", limits: { ...defaultTransferLimits, maxRetries: 9 } })).toBe(false);
  expect(validTransferCommand({ type: "enqueue", request: { ...audio, path: "secret" }, origin: "manual" })).toBe(false);
  expect(validTransferCommand({ type: "enqueue", request: audio, origin: "manual", requiresNetwork: false })).toBe(false);
});

test("runtime constraints stop the active generation and allow a different eligible job", () => {
  let state = enqueue(enqueue(), copy);
  state = start(state);
  const result = JSON.parse(transferQueueDispatch(JSON.stringify({ state, command: { type: "tick" }, context: { ...context, connected: false } })));
  expect(result.stop).toEqual({ id: "t1", generation: 1 });
  expect(result.state.jobs[0].reason).toBe("network");
  expect(result.next.id).toBe("t2");
  const paused = step(result.state, { type: "pause", id: "t1" });
  expect(step(paused, { type: "tick" }).jobs[0].status).toBe("paused");
});

test("known-size metered transfers can finish exactly at the budget without waiting forever", () => {
  const changes = { metered: true };
  let state = enqueue(createTransferQueue({ ...defaultTransferLimits, reserveBytes: 0, meteredBudgetBytes: 100 }), audio, "manual", 100);
  state = start(state, changes);
  state = step(state, { type: "progress", id: "t1", generation: 1, bytes: 100, transferred: 100, total: 100 }, changes);
  expect(state.jobs[0].status).toBe("running");
  state = step(state, { type: "complete", id: "t1", generation: 1, bytes: 100, transferred: 100, total: 100 }, changes);
  expect(state.jobs[0].status).toBe("ready");
  expect(state.budget.bytes).toBe(100);
});

test("public commands cannot change worker facts or accept unknown fields", () => {
  for (const command of [{ type: "enqueue", request: audio, origin: "manual" }, { type: "pause", id: "t1" }, { type: "pause-all" }, { type: "configure", limits: defaultTransferLimits }]) expect(validTransferUserCommand(command)).toBe(true);
  for (const command of [{ type: "start", id: "t1" }, { type: "progress", id: "t1", generation: 1, bytes: 100 }, { type: "complete", id: "t1", generation: 1, bytes: 100 }, { type: "fail", id: "t1", generation: 1, reason: "permission" }, { type: "interrupted", id: "t1", generation: 1, recoverable: true }, { type: "recover" }, { type: "tick" }]) {
    expect(validTransferCommand(command)).toBe(true);
    expect(validTransferUserCommand(command)).toBe(false);
  }
  expect(validTransferUserCommand({ type: "pause", id: "t1", bytes: 0 })).toBe(false);
  expect(validTransferUserCommand({ type: "start-all" })).toBe(false);
});

test("clear-completed removes only ready/cancelled queue metadata and retains all active or failed jobs", () => {
  let state = enqueue(enqueue(enqueue(enqueue(enqueue(), video), copy), restore), { type: "folder-sync" });
  state = step(start(state), { type: "complete", id: "t1", generation: 1, bytes: 10 });
  state = step(state, { type: "cancel", id: "t2" });
  state = step(state, { type: "pause", id: "t3" });
  state = step(start(state), { type: "fail", id: "t4", generation: 1, reason: "permission" });
  state = start(state);
  const previous = writeTransferQueue(state);
  expect(validTransferUserCommand({ type: "clear-completed" })).toBe(true);
  const result = JSON.parse(transferQueueDispatch(JSON.stringify({ state, command: { type: "clear-completed" }, context })));
  expect(result.state.jobs.map(job => [job.id, job.status])).toEqual([["t3", "paused"], ["t4", "failed"], ["t5", "running"]]);
  expect(result.stop).toBeNull();
  expect(result.state.nextId).toBe(state.nextId);
  expect(writeTransferQueue(state)).toBe(previous);
});

test("the actual shared source dispatch runs without DOM, URL, filesystem or crypto", async () => {
  // The queue imports only the shared YouTube link parser, so both files run together as one plain script.
  const plain = async (path: string) => new Bun.Transpiler({ loader: "ts", target: "browser" }).transformSync(await Bun.file(path).text()).replace(/^import .*$/gm, "").replace(/^export /gm, "");
  const source = await Bun.file("src/transfer-queue.ts").text();
  expect(source.match(/^import .*$/gm)).toEqual(['import { youtubeAddress } from "./youtube-address";']);
  expect(await Bun.file("src/youtube-address.ts").text()).not.toMatch(/^import /m);
  const emitted = await plain("src/youtube-address.ts") + "\n" + await plain("src/transfer-queue.ts");
  const sandbox = { input: JSON.stringify({ state: null, command: { type: "enqueue", request: audio, origin: "manual" }, context }), result: "" };
  runInNewContext(`${emitted}\nresult = transferQueueDispatch(input);`, sandbox);
  const result = JSON.parse(sandbox.result);
  expect(result.state.jobs[0].request).toEqual(audio);
  expect(result.next.id).toBe("t1");
  expect(result.stop).toBeNull();
});

test("a batch is one change: a playlist enters the queue at once or not at all", () => {
  const adding = (count: number, from = 0): TransferQueueCommand => ({ type: "batch", commands: Array.from({ length: count }, (_value, idx) => ({ type: "enqueue", request: { type: "download", url: `https://www.youtube.com/watch?v=${String(from + idx).padStart(11, "a")}`, audioOnly: true, quality: 0 }, origin: "manual" })) });
  let state = step(createTransferQueue(), adding(3));
  state = step(state, adding(3, 1));
  expect(state.jobs.map(job => job.id)).toEqual(["t1", "t2", "t3", "t4"]);
  state = start(state);
  state = step(state, { type: "batch", commands: [{ type: "move", id: "t4", beforeId: "t2" }, { type: "pause", id: "t1" }, { type: "cancel", id: "t3" }, { type: "remove", id: "t3" }] });
  expect(state.jobs.map(job => `${job.id} ${job.status}`)).toEqual(["t1 paused", "t4 queued", "t2 queued"]);
  expect(() => step(state, adding(transferQueueBounds.jobs, 10))).toThrow();
  expect(state.jobs).toHaveLength(3);
  expect(validTransferUserCommand({ type: "batch", commands: [{ type: "start", id: "t1" }] })).toBe(false);
  expect(validTransferUserCommand({ type: "batch", commands: [adding(1)] })).toBe(false);
  expect(validTransferUserCommand({ type: "batch", commands: [] })).toBe(false);
});

test("an urgent job runs first and also while the queue is paused; pause of the queue or of the job removes the mark", () => {
  let state = enqueue(undefined, video);
  state = enqueue(state, audio);
  state = step(state, { type: "pause-all" });
  expect(selectTransferJob(state, context)).toBeNull();
  state = step(state, { type: "urgent", id: "t2" });
  expect(state.paused).toBe(true);
  expect(selectTransferJob(state, context)?.id).toBe("t2");
  expect(readTransferQueue(writeTransferQueue(state)).jobs[1].urgent).toBe(true);
  expect(validTransferQueue({ ...state, jobs: state.jobs.map(job => ({ ...job, urgent: false })) })).toBe(false);
  expect(validTransferUserCommand({ type: "urgent", id: "t2" })).toBe(true);
  state = start(state);
  expect(current(state).id).toBe("t2");
  // The other job stays held by the paused queue when the urgent one ends.
  state = step(state, { type: "complete", id: "t2", generation: 1, bytes: 10 });
  expect(state.jobs[1].urgent).toBeUndefined();
  expect(selectTransferJob(state, context)).toBeNull();
  state = step(state, { type: "urgent", id: "t1" });
  state = step(state, { type: "pause", id: "t1" });
  expect(state.jobs[0].urgent).toBeUndefined();
  state = step(step(state, { type: "resume", id: "t1" }), { type: "urgent", id: "t1" });
  state = start(state);
  state = step(state, { type: "pause-all" });
  expect(state.jobs[0]).toMatchObject({ status: "queued" });
  expect(state.jobs[0].urgent).toBeUndefined();
  expect(selectTransferJob(state, context)).toBeNull();
});