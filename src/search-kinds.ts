import type { IconName } from "./icon-paths";
import type { SearchKind } from "./search-results";
import { timelineMarkerColors } from "./timeline-colors";

/** Icons, colors and names of the search kinds. Kinds that the timeline shows keep their marker color, so a filter and a result row match the timeline. */
export const searchKindIcons: Record<SearchKind, IconName> = { recording: "library", author: "account", playlist: "playlist", chapter: "chapter", bookmark: "bookmark", note: "note", description: "description", subtitle: "subtitles", comment: "comment" };
export const searchKindColors: Partial<Record<SearchKind, string>> = { chapter: timelineMarkerColors.chapter, bookmark: timelineMarkerColors.bookmark, note: timelineMarkerColors.note, subtitle: timelineMarkerColors.subtitle };
const labels: Record<SearchKind, [string, string]> = { recording: ["Recordings", "Записи"], author: ["Authors", "Авторы"], playlist: ["Playlists", "Плейлисты"], chapter: ["Chapters", "Главы"], bookmark: ["Bookmarks", "Закладки"], note: ["Notes", "Заметки"], description: ["Descriptions", "Описания"], subtitle: ["Subtitles", "Субтитры"], comment: ["Comments", "Комментарии"] };
export function searchKindLabel(kind: SearchKind, russian: boolean) { return labels[kind][russian ? 1 : 0]; }
