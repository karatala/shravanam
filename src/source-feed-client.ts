import { Capacitor, registerPlugin } from "@capacitor/core";
import { requestLibrary } from "./library-client";
import { get } from "svelte/store";
import { timedMethods } from "./timing-log";
import { subtitlePreferences } from "./subtitle-preferences";
import { feedTitleLanguage, validFeedCommand, type FeedCommand } from "./source-feeds";
import type { FeedState } from "./source-feed-engine";

const nativeFeeds = timedMethods("feeds", registerPlugin<{ command(options: { command: FeedCommand }): Promise<{ state: FeedState }> }>("ShravanamFeeds"));
export const sourceFeedsAvailable = () => Boolean(window.shravanamDesktopHost || window.shravanamBunHost || Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("ShravanamFeeds"));
export async function androidFeedCommand(command: FeedCommand): Promise<FeedState> {
  if (!validFeedCommand(command)) throw new Error("format");
  return (await nativeFeeds.command({ command })).state;
}
export async function requestFeeds(command: FeedCommand): Promise<FeedState> {
  if (!validFeedCommand(command)) throw new Error("format");
  if (command.type === "import" || command.type === "refresh" || command.type === "more") {
    const titleLanguage = get(subtitlePreferences).preferred.map(feedTitleLanguage).find(Boolean);
    if (titleLanguage) command = { ...command, titleLanguage };
  }
  return requestLibrary({ type: "feeds", command });
}
export function sourceFeedFailure(error: unknown, russian: boolean) {
  if (error instanceof Error && error.message.includes(" / ")) return error.message.split(" / ")[russian ? 1 : 0];
  const code = typeof error === "string" ? error : error && typeof error === "object" && "code" in error ? String(error.code) : error instanceof Error ? error.message : "network";
  if (code === "format" || code === "identity") return russian ? "Не удалось прочитать источник. Вставьте ссылку на публичный канал или плейлист YouTube, например https://www.youtube.com/@YouTube/videos, и повторите импорт." : "Cannot read this source. Paste a public YouTube channel or playlist link, for example https://www.youtube.com/@YouTube/videos, and retry the import.";
  if (code === "changed") return russian ? "Источник изменился. Обновите список и повторите действие. Записи и заметки сохранены." : "The source changed. Refresh the list and retry. Your recordings and notes are kept.";
  if (code === "storage") return russian ? "Не удалось сохранить источник. Проверьте свободное место и повторите импорт." : "Cannot save this source. Check free storage and retry the import.";
  if (code === "interrupted") return russian ? "Импорт был прерван. Выберите обновление источника или вставьте ссылку снова." : "The import was interrupted. Refresh the source or paste its link again.";
  return russian ? "Не удалось обновить источник. Проверьте соединение и доступность канала или плейлиста без входа в аккаунт, затем повторите." : "Cannot update this source. Check the connection and that the channel or playlist is public, then retry.";
}
