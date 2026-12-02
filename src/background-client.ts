import { Capacitor, registerPlugin } from "@capacitor/core";
import type { TransferQueue, TransferUserCommand } from "./transfer-queue";
import type { LogEntry } from "./local-log";

export type BackgroundWorkState = { supported: boolean; enabled: boolean; autoMedia: boolean; intervalMinutes: number; lastRun: number | null; lastSuccess: number | null; lastError: string | null; reviewRequired?: boolean; running: boolean; queue: TransferQueue };
export type BackgroundWorkCommand = { type: "queue"; command: TransferUserCommand } | { type: "configure"; enabled?: boolean; autoMedia?: boolean; intervalMinutes?: number } | { type: "run" };
interface BackgroundPlugin { getState(): Promise<BackgroundWorkState>; command(options: { command: BackgroundWorkCommand }): Promise<BackgroundWorkState>; transferLog(options: { action: "read" | "clear" }): Promise<{ entries: LogEntry[] }> }
const plugin = registerPlugin<BackgroundPlugin>("ShravanamBackground");
const changed = new Set<() => void>();
export function onBackgroundWorkChanged(listener: () => void) { changed.add(listener); return () => { changed.delete(listener); }; }
export const backgroundWork = { state: () => plugin.getState(), log: (action: "read" | "clear") => plugin.transferLog({ action }), async command(command: BackgroundWorkCommand) { const result = await plugin.command({ command }); for (const listener of changed) listener(); return result; } };
export async function backgroundWorkAvailable() {
  if (Capacitor.getPlatform() !== "android") return false;
  if (Capacitor.isPluginAvailable("ShravanamBackground")) return true;
  const { androidPlayer } = await import("./android-player");
  return (await androidPlayer.getPlaybackState()).backgroundWorkSupported === true;
}
export function backgroundFailure(error: unknown, russian: boolean) {
  if (error instanceof Error && error.message.includes(" / ")) return error.message.split(" / ")[russian ? 1 : 0];
  return russian ? "Не удалось обновить фоновую работу. Проверьте доступ к папке и свободное место, затем повторите." : "Cannot update background work. Check folder access and free space, then retry.";
}
