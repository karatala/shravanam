import { canonical, DataError, validateLibrary, type Library, type LibraryRecord } from "./data/model";
import { defaultFeedSubscription, feedRecordId, maxFeedItems, maxSourceFeeds, validFeedSubscription } from "./source-feed-types";
import { providerForFeed } from "./sites/index";
import { applyFeedPage, feedAddress, feedItemUrl, feedTitleLanguage, newFeedLocalState, parseFeedPage, sourceFeeds, validFeedCommand, type FeedCommand, type FeedDownload, type FeedLocalState, type FeedOperation } from "./source-feeds";

export type FeedState = { supported: boolean; operation: FeedOperation | null; feeds: { sourceId: string; title: string; url: string; imported: number; subscription: import("./source-feed-types").FeedSubscription; nextOffset: number | null; total: number | null; checkedAt: number | null; error: string }[] };
export type FeedAction = { type: "public"; command: FeedCommand } | { type: "claim" | "retry"; id: number } | { type: "complete"; id: number; raw: unknown } | { type: "fail"; id: number; code: string; interrupted?: boolean } | { type: "recover" | "due" | "state" } | { type: "ack-download"; download: FeedDownload };
const errors = ["", "network", "format", "changed", "storage", "interrupted"];
const integer = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number => Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= max;
const exact = (value: unknown, names: string) => !!value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).sort().join(" ") === names.split(" ").sort().join(" ");
function languageField(value: { titleLanguage?: string }) {
  if (!value || typeof value !== "object" || !("titleLanguage" in value)) return "";
  if (typeof value.titleLanguage !== "string" || feedTitleLanguage(value.titleLanguage) !== value.titleLanguage) throw new DataError("format");
  return " titleLanguage";
}
export function readFeedLocal(input: unknown): FeedLocalState {
  if (input === undefined || input === null) return newFeedLocalState();
  const state = input as FeedLocalState;
  if (!state || state.version !== 1 || !integer(state.sequence) || Object.keys(state).sort().join(" ") !== "checks operation pending sequence version" || !state.checks || typeof state.checks !== "object" || Array.isArray(state.checks) || Object.keys(state.checks).length > maxSourceFeeds || !Array.isArray(state.pending) || state.pending.length > maxFeedItems) throw new DataError("format");
  if (state.operation !== null) {
    const operation = state.operation;
    if (!exact(operation, "id sourceId url offset subscription expected status automatic attempts retryAt error" + languageField(operation)) || !integer(operation.id) || operation.id < 1 || operation.id > state.sequence || operation.sourceId !== null && !feedRecordId(operation.sourceId) || typeof operation.automatic !== "boolean" || !integer(operation.attempts, 3) || !integer(operation.retryAt) || !errors.includes(operation.error) || !["queued", "running", "failed", "cancelled", "complete"].includes(operation.status) || !integer(operation.offset, maxFeedItems - 1) || operation.subscription !== null && !validFeedSubscription(operation.subscription) || operation.expected !== null && (typeof operation.expected !== "string" || operation.expected.length > 1024 * 1024)) throw new DataError("format");
    feedAddress(operation.url);
  }
  for (const [id, check] of Object.entries(state.checks)) if (!feedRecordId(id) || !exact(check, "attemptedAt checkedAt nextOffset total error" + languageField(check)) || !integer(check.attemptedAt) || check.checkedAt !== null && !integer(check.checkedAt) || check.nextOffset !== null && !integer(check.nextOffset, maxFeedItems - 1) || check.total !== null && !integer(check.total, maxFeedItems) || !errors.includes(check.error)) throw new DataError("format");
  for (const download of state.pending) if (!exact(download, "sourceId url audioOnly quality") || !feedRecordId(download.sourceId) || feedItemUrl(download.url) !== download.url || typeof download.audioOnly !== "boolean" || ![480, 720, 1080].includes(download.quality)) throw new DataError("format");
  if (new Set(state.pending.map(feedDownloadKey)).size !== state.pending.length) throw new DataError("format");
  return JSON.parse(JSON.stringify(state));
}
export const feedDownloadKey = (item: FeedDownload) => `${item.sourceId}:${item.url}:${item.audioOnly}:${item.audioOnly ? 0 : item.quality}`;
export function feedState(library: Library, local: FeedLocalState): FeedState {
  return { supported: true, operation: local.operation ? { ...local.operation, expected: null, subscription: null } : null, feeds: sourceFeeds(library).map(source => ({ sourceId: source.id, title: source.value.title, url: source.value.url, imported: source.value.feed!.items.length, subscription: source.value.feed!.subscription, nextOffset: local.checks[source.id]?.nextOffset ?? null, total: local.checks[source.id]?.total ?? null, checkedAt: local.checks[source.id]?.checkedAt ?? null, error: local.checks[source.id]?.error ?? "" })) };
}
export function sourceFeedPolicy(library: Library, rawLocal: unknown, action: FeedAction, now: number, locale?: string) {
  if (!integer(now)) throw new DataError("format");
  let current = library;
  const local = readFeedLocal(rawLocal);
  const busy = () => !!local.operation && ["queued", "running"].includes(local.operation.status);
  const selected = (id: string) => { const source = sourceFeeds(current).find(source => source.id === id); if (!source) throw new DataError("changed"); return source; };
  function replace(record: LibraryRecord) { const index = current.records.findIndex(item => item.id === record.id); current = { ...current, records: current.records.map((item, idx) => idx === index ? { ...record, updatedAt: Math.max(now, item.updatedAt + 1) } : item) }; }
  function start(command: Extract<FeedCommand, { type: "import" | "refresh" | "more" }>, automatic: boolean) {
    if (busy()) throw new DataError("changed");
    const source = command.type === "import" ? sourceFeeds(current).find(source => source.value.url === feedAddress(command.url).url) : selected(command.sourceId);
    const url = command.type === "import" ? feedAddress(command.url).url : source!.value.url;
    const offset = command.type === "more" ? local.checks[source!.id]?.nextOffset : 0;
    if (offset === null || offset === undefined || !integer(offset, maxFeedItems - 1) || local.sequence >= Number.MAX_SAFE_INTEGER) throw new DataError("format");
    const titleLanguage = command.titleLanguage ?? (source && local.checks[source.id]?.titleLanguage) ?? feedTitleLanguage(locale);
    const language = titleLanguage ? { titleLanguage } : {};
    local.operation = { ...language, id: ++local.sequence, sourceId: source?.id ?? null, url, offset, subscription: command.type === "import" ? { ...command.subscription } : command.type === "more" ? { ...source!.value.feed!.subscription } : null, expected: source ? canonical(source.value.feed) : null, status: "queued", automatic, attempts: 0, retryAt: 0, error: "" };
    if (source) local.checks[source.id] = { ...language, attemptedAt: now, checkedAt: local.checks[source.id]?.checkedAt ?? null, nextOffset: local.checks[source.id]?.nextOffset ?? null, total: local.checks[source.id]?.total ?? null, error: "" };
  }
  if (action.type === "public") {
    const command = action.command;
    if (!validFeedCommand(command)) throw new DataError("format");
    if (command.type === "import" || command.type === "refresh" || command.type === "more") start(command, false);
    if (command.type === "cancel" && busy()) local.operation = { ...local.operation!, status: "cancelled", error: "" };
    if (command.type === "configure" || command.type === "remove") {
      const source = selected(command.sourceId), value = { ...source.value };
      if (command.type === "remove") { delete value.feed; delete local.checks[source.id]; }
      else value.feed = { ...source.value.feed!, subscription: { ...command.subscription } };
      replace({ ...source, value });
      if (busy() && local.operation!.sourceId === source.id) local.operation = { ...local.operation!, status: "cancelled", error: "" };
      local.pending = local.pending.filter(item => item.sourceId !== source.id);
    }
  }
  if (action.type === "claim") {
    const operation = local.operation;
    if (!operation || operation.id !== action.id || operation.status !== "queued" || operation.attempts >= 3 || now < operation.retryAt) throw new DataError("changed");
    local.operation = { ...operation, status: "running", attempts: operation.attempts + 1, retryAt: 0 };
  }
  if (action.type === "retry") {
    const operation = local.operation;
    if (!operation || operation.id !== action.id || !["failed", "cancelled"].includes(operation.status)) throw new DataError("changed");
    if (operation.sourceId && canonical(selected(operation.sourceId).value.feed) !== operation.expected) throw new DataError("changed");
    local.operation = { ...operation, status: "queued", attempts: 0, retryAt: 0, error: "" };
  }
  if (action.type === "recover" && local.operation?.status === "running") local.operation = { ...local.operation, status: local.operation.attempts < 3 ? "queued" : "failed", retryAt: 0, error: local.operation.attempts < 3 ? "" : "interrupted" };
  if (action.type === "fail" && local.operation?.id === action.id && busy()) {
    const code = action.code && errors.includes(action.code) ? action.code : "network", operation = local.operation;
    const retry = !!action.interrupted || code === "network" && operation.attempts < 3;
    local.operation = { ...operation, attempts: action.interrupted ? Math.max(0, operation.attempts - 1) : operation.attempts, status: retry ? "queued" : "failed", retryAt: retry && !action.interrupted ? now + 5000 * 2 ** Math.max(0, operation.attempts - 1) : 0, error: retry ? "" : code };
    if (operation.sourceId) local.checks[operation.sourceId] = { ...local.checks[operation.sourceId], attemptedAt: now, error: code };
  }
  if (action.type === "complete") {
    const operation = local.operation;
    if (!operation || operation.id !== action.id || operation.status !== "running") throw new DataError("changed");
    if (operation.sourceId && canonical(selected(operation.sourceId).value.feed) !== operation.expected) throw new DataError("changed");
    const page = parseFeedPage(action.raw, operation.url, operation.offset), previous = sourceFeeds(current).find(source => source.value.url === page.url);
    const known = new Set(previous?.value.feed?.items.map(item => item.mediaId) ?? []);
    const byId = new Map<string, LibraryRecord>(); for (const record of current.records) if (!byId.has(record.id)) byId.set(record.id, record);
    const knownUrls = new Set<string>(); for (const id of known) { const media = byId.get(id), source = media?.kind === "media" && media.value.sourceId ? byId.get(media.value.sourceId) : null; if (source?.kind === "source") knownUrls.add(source.value.url); }
    const reachedKnown = page.items.some(item => knownUrls.has(item.url));
    const result = applyFeedPage(current, page, previous && !operation.sourceId ? null : operation.subscription, operation.sourceId ? operation.expected : null, now);
    current = result.library;
    local.operation = { ...operation, sourceId: result.sourceId, status: "complete", error: "" };
    local.checks[result.sourceId] = { ...(operation.titleLanguage ? { titleLanguage: operation.titleLanguage } : {}), attemptedAt: now, checkedAt: now, nextOffset: page.nextOffset, total: page.total, error: "" };
    const keys = new Set(local.pending.map(feedDownloadKey));
    if (operation.subscription === null) for (const item of result.downloads) if (!keys.has(feedDownloadKey(item))) { local.pending.push(item); keys.add(feedDownloadKey(item)); }
    if (local.pending.length > maxFeedItems) throw new DataError("size");
    if (page.nextOffset !== null && (operation.subscription !== null || page.kind === "playlist" || !providerForFeed(page.url).provider.newestFirst || !reachedKnown)) {
      if (local.sequence >= Number.MAX_SAFE_INTEGER) throw new DataError("size");
      local.operation = { ...operation, id: ++local.sequence, sourceId: result.sourceId, url: page.url, offset: page.nextOffset, expected: canonical(selected(result.sourceId).value.feed), status: "queued", attempts: 0, retryAt: 0, error: "" };
    }
  }
  if (action.type === "due" && !busy()) {
    const due = sourceFeeds(current).filter(source => { const attempted = local.checks[source.id]?.attemptedAt ?? 0; return source.value.feed!.subscription.enabled && (attempted > now + 300000 || now - attempted >= source.value.feed!.subscription.intervalHours * 3600000); }).sort((first, second) => (local.checks[first.id]?.attemptedAt ?? 0) - (local.checks[second.id]?.attemptedAt ?? 0) || first.id.localeCompare(second.id))[0];
    if (due) start({ type: "refresh", sourceId: due.id }, true);
  }
  if (action.type === "ack-download") local.pending = local.pending.filter(item => feedDownloadKey(item) !== feedDownloadKey(action.download));
  const feeds = sourceFeeds(current);
  local.pending = local.pending.filter(item => { const settings = feeds.find(source => source.id === item.sourceId)?.value.feed?.subscription; return settings?.enabled && settings.autoDownload === (item.audioOnly ? "audio" : "video") && (item.audioOnly || settings.quality === item.quality); });
  current = validateLibrary(current);
  readFeedLocal(local);
  return { library: current, local, state: feedState(current, local), pending: local.pending, operation: local.operation, scheduled: feeds.some(source => source.value.feed!.subscription.enabled) || busy() || local.pending.length > 0 };
}
