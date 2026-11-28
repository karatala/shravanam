export const feedPageSize = 100;
export const maxFeedItems = 5000;
export const maxSourceFeeds = 64;
export const feedIntervals = [1, 6, 24, 168] as const;
export type FeedSubscription = { enabled: boolean; intervalHours: number; autoDownload: "off" | "audio" | "video"; quality: number };
export type SourceFeed = { subscription: FeedSubscription; playlistId: string; items: { mediaId: string; index: number }[] };
export const defaultFeedSubscription: FeedSubscription = { enabled: true, intervalHours: 24, autoDownload: "off", quality: 720 };
const fields = (value: unknown, names: string) => !!value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).sort().join(" ") === names.split(" ").sort().join(" ");
export const feedRecordId = (value: unknown): value is string => typeof value === "string" && /^[a-z][a-z0-9_-]{0,95}$/.test(value);
export function validFeedSubscription(value: unknown): value is FeedSubscription {
  if (!fields(value, "enabled intervalHours autoDownload quality")) return false;
  const settings = value as FeedSubscription;
  return typeof settings.enabled === "boolean" && (feedIntervals as readonly number[]).includes(settings.intervalHours) && ["off", "audio", "video"].includes(settings.autoDownload) && [480, 720, 1080].includes(settings.quality);
}
export function validSourceFeed(value: unknown): value is SourceFeed {
  if (!fields(value, "subscription playlistId items")) return false;
  const feed = value as SourceFeed;
  return validFeedSubscription(feed.subscription) && feedRecordId(feed.playlistId) && Array.isArray(feed.items) && feed.items.length <= maxFeedItems && new Set(feed.items.map(item => item?.mediaId)).size === feed.items.length && feed.items.every(item => fields(item, "mediaId index") && feedRecordId(item.mediaId) && Number.isSafeInteger(item.index) && item.index >= 1 && item.index <= maxFeedItems);
}
