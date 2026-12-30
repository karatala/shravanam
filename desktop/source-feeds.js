import { extractFeed } from "./youtube.js";
import { fetchSitePage } from "./site-fetch.js";
import { feedRequest, validFeedCommand } from "../src/source-feeds.ts";
import { errorFacts } from "./error-facts.js";

/** Runs the shared provider request: yt-dlp for YouTube, a bounded page read for configured sites. */
export function extractSourceFeed(url, offset, signal, options = {}, dependencies = {}) {
  const request = feedRequest(url, offset, options.titleLanguage);
  if (request.type === "http") return (dependencies.fetchPage ?? fetchSitePage)(request.url, request.auth, signal, { cookieHeader: dependencies.cookieHeader });
  return (dependencies.extractFeed ?? extractFeed)(url, offset, signal, options);
}
const failureCode = error => ["storage", "changed"].includes(error?.code) ? error.code : ["format", "identity", "size", "missing-downloader"].includes(error?.code) ? "format" : "network";

export async function createSourceFeeds({ library, extract = extractSourceFeed, enqueueDownload = /** @type {((download: object) => boolean | Promise<boolean>) | null} */ (null), now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let closed = false, active = null, timer = null, pumping = null, rerun = false, nextDue = 0, latest = null;
  let serial = Promise.resolve();
  function action(command) {
    const result = serial.then(() => library.feedAction(command, now()));
    serial = result.catch(() => {});
    return result;
  }
  function schedule(delay = 0) {
    if (closed) return;
    clearTimer(timer);
    timer = setTimer(() => { timer = null; void pump(); }, Math.max(0, delay));
    timer?.unref?.();
  }
  async function execute(current, operation) {
    try {
      const raw = await extract(operation.url, operation.offset, current.abort.signal, { titleLanguage: operation.titleLanguage });
      if (closed || current.abort.signal.aborted || active !== current) return;
      await action({ type: "complete", id: current.id, raw });
    } catch (error) {
      if (!current.abort.signal.aborted && !closed) await action({ type: "fail", id: current.id, code: failureCode(error) });
    } finally {
      if (closed) await action({ type: "fail", id: current.id, code: "interrupted", interrupted: true }).catch(() => {});
      if (active === current) active = null;
      schedule();
    }
  }
  async function check() {
    const time = now(), due = time >= nextDue;
    if (due) nextDue = time + 60000;
    latest = await action({ type: due ? "due" : "state" });
    const operation = latest.operation;
    if (active && (operation?.id !== active.id || operation.status !== "running")) active.abort.abort();
    if (!active && operation?.status === "queued" && operation.retryAt <= now() && !closed) {
      try {
        const claimed = await action({ type: "claim", id: operation.id });
        latest = claimed;
        if (!closed) { const current = { id: operation.id, abort: new AbortController(), done: /** @type {Promise<void> | null} */ (null) }; active = current; current.done = execute(current, claimed.operation).catch(error => { console.error("Cannot save subscription result", failureCode(error)); }); }
      } catch (error) { if (errorFacts(error).code !== "changed") throw error; }
    }
    if (!closed && enqueueDownload && latest.pending.length) {
      const download = latest.pending[0];
      if (await enqueueDownload(download)) latest = await action({ type: "ack-download", download });
    }
  }
  function pump() {
    if (closed) return Promise.resolve();
    if (pumping) { rerun = true; return pumping; }
    let failed = false;
    pumping = check().catch(error => { failed = true; console.error("Cannot update source subscriptions", failureCode(error)); }).finally(() => {
      pumping = null;
      if (closed) return;
      if (failed) { schedule(60000); return; }
      if (rerun) { rerun = false; schedule(); return; }
      const retry = latest?.operation?.status === "queued" ? Math.max(0, latest.operation.retryAt - now()) : 60000;
      schedule(Math.min(Math.max(0, nextDue - now()), retry, enqueueDownload && latest?.pending.length ? 1000 : 60000));
    });
    return pumping;
  }
  await action({ type: "recover" });
  await pump();
  return {
    async command(command) {
      if (closed || !validFeedCommand(command)) throw new Error("Cannot use this subscription action. Reopen Shravanam and use a supported collection link, for example a YouTube playlist or https://audioveda.ru/unions/123. / Не удалось изменить подписку. Откройте Shravanam заново и укажите ссылку на поддерживаемый список, например плейлист YouTube или https://audioveda.ru/unions/123.");
      const result = await action({ type: "public", command });
      if (active && (result.operation?.id !== active.id || result.operation.status !== "running")) active.abort.abort();
      schedule();
      return result.state;
    },
    async snapshot() { return (await action({ type: "state" })).state; },
    attachDownloads(callback) { enqueueDownload = callback; schedule(); },
    async close() { closed = true; clearTimer(timer); active?.abort.abort(); await pumping; await active?.done; await serial; },
    terminate() { closed = true; clearTimer(timer); active?.abort.abort(); },
  };
}
