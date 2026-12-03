import { readAndroidRecords, newAndroidRecords } from "./data/android-records";
import { newSyncState, stampLocalChanges } from "./data/causal";
import { sourceFeedPolicy, type FeedAction } from "./source-feed-engine";
import { feedArguments, feedTitleLanguage, type FeedLocalState } from "./source-feeds";

export function androidSourceFeeds(input: { store: string | null; deviceId?: string; locale?: string; languages?: string[]; action: FeedAction; now: number }) {
  const store = (input.store === null ? newAndroidRecords(input.deviceId) : readAndroidRecords(input.store)) as ReturnType<typeof readAndroidRecords> & { sourceFeeds?: FeedLocalState };
  if (!store.sync) { store.sync = newSyncState(); store.library = stampLocalChanges({ schemaVersion: 1, records: [] }, store.library, store.deviceId, store.sync); }
  const locale = input.languages?.map(feedTitleLanguage).find(Boolean) ?? input.locale;
  const result = sourceFeedPolicy(store.library, store.sourceFeeds, input.action, input.now, locale);
  store.library = stampLocalChanges(store.library, result.library, store.deviceId, store.sync);
  store.sourceFeeds = result.local;
  return { store: JSON.stringify(store), state: result.state, operation: result.operation, pending: result.pending, scheduled: result.scheduled, arguments: result.operation && ["queued", "running"].includes(result.operation.status) ? feedArguments(result.operation.url, result.operation.offset, result.operation.titleLanguage) : [] };
}
Object.assign(globalThis, { shravanamSourceFeeds: (text: string) => JSON.stringify(androidSourceFeeds(JSON.parse(text))) });
