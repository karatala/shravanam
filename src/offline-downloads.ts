export const defaultDownloadPreferences = { autoAudio: true };
export type DownloadCommand = { type: "start"; url: string; audioOnly: boolean; quality: number } | { type: "cancel" | "retry"; id: string } | { type: "favorite"; id: string; value: boolean } | { type: "remove"; ids: string[] } | { type: "auto-audio"; value: boolean };
export const validDownloadId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{11}-(?:audio|video-(?:480|720|1080))$/.test(value);
export function validDownloadCommand(value: unknown): value is DownloadCommand {
  if (!value || typeof value !== "object") return false;
  const command = value as DownloadCommand;
  if (command.type === "auto-audio") return typeof command.value === "boolean";
  if (command.type === "remove") return Array.isArray(command.ids) && command.ids.length > 0 && command.ids.length <= 100 && command.ids.every(validDownloadId) && new Set(command.ids).size === command.ids.length;
  if (command.type === "favorite") return validDownloadId(command.id) && typeof command.value === "boolean";
  if (command.type === "cancel" || command.type === "retry") return validDownloadId(command.id);
  return command.type === "start" && typeof command.url === "string" && command.url.length > 0 && command.url.length <= 2048 && typeof command.audioOnly === "boolean" && [480, 720, 1080].includes(command.quality);
}
export function removableDownloads<Item extends { id: string; sourceId?: string; favorite?: boolean; status: string }>(items: readonly Item[], activeId: string | null, playingId?: string | null, ids?: readonly string[], playingSourceId?: string | null) {
  const selected = ids ? new Set(ids) : null;
  return items.filter(item => (!selected || selected.has(item.id)) && !item.favorite && item.id !== activeId && item.id !== playingId && (!playingSourceId || item.sourceId !== playingSourceId) && !["downloading", "finishing", "cancelling"].includes(item.status));
}
export function groupDownloads<Item extends { sourceId: string; title: string }>(items: readonly Item[]) {
  const groups = new Map<string, { sourceId: string; title: string; items: Item[] }>();
  for (const item of items) {
    const group = groups.get(item.sourceId);
    if (group) group.items.push(item);
    else groups.set(item.sourceId, { sourceId: item.sourceId, title: item.title, items: [item] });
  }
  return [...groups.values()];
}
