import { readAndroidRecords, newAndroidRecords } from "./data/android-records";
import { newSyncState, stampLocalChanges } from "./data/causal";
import { sourceFeedPolicy, type FeedAction } from "./source-feed-engine";
import { feedArguments, type FeedLocalState } from "./source-feeds";

export function androidSourceFeeds(input: { store: string | null; deviceId?: string; action: FeedAction; now: number }) {
  const store = (input.store === null ? newAndroidRecords(input.deviceId) : readAndroidRecords(input.store)) as ReturnType<typeof readAndroidRecords> & { sourceFeeds?: FeedLocalState };
  if (!store.sync) { store.sync = newSyncState(); store.library = stampLocalChanges({ schemaVersion: 1, records: [] }, store.library, store.deviceId, store.sync); }
  const result = sourceFeedPolicy(store.library, store.sourceFeeds, input.action, input.now);
  store.library = stampLocalChanges(store.library, result.library, store.deviceId, store.sync);
  store.sourceFeeds = result.local;
  return { store: JSON.stringify(store), state: result.state, operation: result.operation, pending: result.pending, scheduled: result.scheduled, arguments: result.operation && ["queued", "running"].includes(result.operation.status) ? feedArguments(result.operation.url, result.operation.offset) : [] };
}
Object.assign(globalThis, { shravanamSourceFeeds: (text: string) => JSON.stringify(androidSourceFeeds(JSON.parse(text))) });
