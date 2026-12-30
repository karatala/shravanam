import type { ContextMenuAction } from "@karatala/ui-rachana/UiContextMenu.svelte";
import { iconPaths } from "./icon-paths";

/** The menu of an upcoming queue row, also in the download queue. An action without a callback cannot run now, so the menu does not show it. */
export function queueRowActions({ play, up, down, remove }: { play?: () => void; up?: () => void; down?: () => void; remove?: () => void }, russian: boolean): ContextMenuAction[] {
  const text = (english: string, translation: string) => russian ? translation : english;
  return [
    ...(play ? [{ label: text("Play", "Играть"), path: iconPaths.play, run: play }] : []),
    ...(up ? [{ label: text("Move up", "Выше"), path: iconPaths.arrowUp, run: up }] : []),
    ...(down ? [{ label: text("Move down", "Ниже"), path: iconPaths.arrowDown, run: down }] : []),
    ...(remove ? [{ label: text("Remove from queue", "Убрать из очереди"), path: iconPaths.delete, run: remove }] : []),
  ];
}