import { Capacitor } from "@capacitor/core";
import { recordException } from "./app-log";
import { timed } from "./timing-log";
import { validFeedCommand, type FeedCommand } from "./source-feeds";
import { DataError, MAX_BYTES, type Library } from "./data/model";
import { validLibraryCommand, type LibraryCommand } from "./library";
import { validMaintenance, type MaintenanceCommand } from "./data/library-maintenance";
import { validJoinFileOptions, type JoinFileOptions } from "./data/db/join-file";
import { commentLimits } from "./youtube-library";
import { validTranscriptionCommand, type TranscriptionCommand } from "./transcription";

export type LocalChapterRequest = { type: "local-chapters"; mediaId: string; requestId: string } | { type: "cancel-local-chapters"; requestId: string };
export type LibraryRequest = { type: "register-offline-recordings" } | { type: "log"; command: "read" | "clear" } | { type: "feeds"; command: FeedCommand } | LocalChapterRequest | {type:"relink";command:{type:"choose";mediaId:string}|{type:"apply";token:string}} | {type:"transcription"; command:TranscriptionCommand} | {type:"resolve-conflict"; id:string; index:number; expected:string} | {type:"acknowledge"; changes:string[]} | { type: "state" | "export" | "copy" | "storage-usage" | "import" | "restore"; preferIncoming?: boolean; expected?: string; token?: string } | { type: "preview-import"; archive: string } | { type: "command"; command: LibraryCommand } | { type: "maintenance"; command: MaintenanceCommand } | { type: "restore-archive"; token: string } | ({ type: "join-file"; file: string } & JoinFileOptions) | { type: "youtube-comments"; mediaId: string; limit: number } | { type: "youtube-cover"; mediaId: string };
export type NativeLibraryState = { sync?: {deviceId:string;pending:number}; library: Library; mediaId: string | null; recovery: { createdAt: number; library: Library } | null; playlistId: string | null; };
export function validLibraryRequest(input: unknown): input is LibraryRequest {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const request = input as LibraryRequest;
  const fields = (...allowed: string[]) => Object.keys(request).every(key => ["type", ...allowed].includes(key));
  if (request.type === "register-offline-recordings") return fields();
  if (request.type === "log") return fields("command") && ["read", "clear"].includes(request.command);
  if (request.type === "feeds") return fields("command") && validFeedCommand(request.command);
  if (request.type === "local-chapters") return fields("mediaId", "requestId") && /^[a-z][a-z0-9_-]{0,95}$/.test(request.mediaId) && /^chapters-[1-9][0-9]{0,15}$/.test(request.requestId);
  if (request.type === "cancel-local-chapters") return fields("requestId") && /^chapters-[1-9][0-9]{0,15}$/.test(request.requestId);
  if (request.type === "relink") return fields("command") && request.command !== null && typeof request.command === "object" && (request.command.type === "choose" ? Object.keys(request.command).sort().join(",") === "mediaId,type" && /^[a-z][a-z0-9_-]{0,95}$/.test(request.command.mediaId) : request.command.type === "apply" && Object.keys(request.command).sort().join(",") === "token,type" && /^relink-[0-9]+$/.test(request.command.token));
  if (request.type === "resolve-conflict") return fields("id", "index", "expected") && /^[a-z][a-z0-9_-]{0,95}$/.test(request.id) && Number.isInteger(request.index) && request.index >= 0 && request.index < 20000 && typeof request.expected === "string" && request.expected.length <= MAX_BYTES;
  if (request.type === "acknowledge") return fields("changes") && Array.isArray(request.changes) && request.changes.length <= 40000 && request.changes.every(change => typeof change === "string" && /^[bd][a-f0-9]{32}-[1-9][0-9]*$/.test(change));
  if (request.type === "transcription") return fields("command") && validTranscriptionCommand(request.command);
  if (request.type === "youtube-comments") return fields("mediaId", "limit") && /^[a-z][a-z0-9_-]{0,95}$/.test(request.mediaId) && (commentLimits as readonly number[]).includes(request.limit);
  if (request.type === "youtube-cover") return fields("mediaId") && /^[a-z][a-z0-9_-]{0,95}$/.test(request.mediaId);
  if (request.type === "maintenance") return fields("command") && validMaintenance(request.command);
  if (request.type === "restore-archive") return fields("token") && typeof request.token === "string" && /^[a-f0-9]{64}$/.test(request.token);
  // The file is a database in base64 that the page made from a library file of at most 512 MiB (maxLibraryFileBytes).
  if (request.type === "join-file") return fields("file", "revive", "check", "replace") && typeof request.file === "string" && request.file.length > 0 && request.file.length <= 4 * Math.ceil(512 * 1024 * 1024 / 3) && /^[A-Za-z0-9+/]+=*$/.test(request.file.slice(-8)) && validJoinFileOptions(request);
  if (request.type === "preview-import") return fields("archive") && typeof request.archive === "string" && new TextEncoder().encode(request.archive).length <= MAX_BYTES;
  if (request.type === "command") return fields("command") && validLibraryCommand(request.command);
  if (request.type === "restore") return fields("expected") && typeof request.expected === "string" && new TextEncoder().encode(request.expected).length <= MAX_BYTES;
  if (request.type === "import") return fields("preferIncoming", "token") && typeof request.token === "string" && /^[a-f0-9]{64}$/.test(request.token) && (request.preferIncoming === undefined || typeof request.preferIncoming === "boolean");
  return ["state", "export", "copy", "storage-usage"].includes(request.type) && fields();
}
export function libraryFailure(error: unknown): string {
  if (error instanceof DataError) {
    if (error.code === "size") return "Use a Shravanam archive below 16 MiB and 20,000 records. / Выберите архив Shravanam размером до 16 МиБ и 20 000 записей.";
    if (error.code === "integrity") return "This archive is damaged. Export it again from the source device. / Архив повреждён. Экспортируйте его снова на исходном устройстве.";
    if (error.code === "storage") return "Cannot save library data. Check free space and folder permissions, then retry. / Не удалось сохранить библиотеку. Проверьте свободное место и права на папку, затем повторите попытку.";
    if (error.code === "changed") return "Library data changed. Refresh the preview and retry. / Библиотека изменилась. Обновите предпросмотр и повторите попытку.";
    return "Cannot read these library records. Use an unmodified Shravanam .json archive from a compatible app version. / Не удалось прочитать записи библиотеки. Выберите неизменённый архив Shravanam .json из совместимой версии приложения.";
  }
  return error instanceof Error && error.message.includes(" / ") ? error.message : "Cannot read or save library data. Check the connection and free space, then retry. / Не удалось прочитать или сохранить библиотеку. Проверьте соединение и свободное место, затем повторите попытку.";
}
export async function requestLibrary(request: LibraryRequest): Promise<any> {
  const name = timingName(request);
  try { return await (name ? timed(name, () => sendLibraryRequest(request)) : sendLibraryRequest(request)); }
  catch (problem) { if (request.type !== "log") recordException(`library.${request.type}`, problem); throw problem; }
}
/** The kind of the action without its values. Null: the interface repeats this request by itself, so its times would hide the actions of the person. */
function timingName(request: LibraryRequest) {
  if (request.type === "log" || request.type === "transcription" && request.command.type === "state") return null;
  if (request.type === "command" && request.command.type === "save") return `library.save.${request.command.kind}`;
  return "command" in request && typeof request.command === "object" ? `library.${request.type === "command" ? "" : `${request.type}.`}${request.command.type}` : `library.${request.type}`;
}
async function sendLibraryRequest(request: LibraryRequest): Promise<any> {
  if (request.type === "log" && Capacitor.getPlatform() === "android") return {entries: []};
  if (Capacitor.getPlatform() === "android" && request.type === "feeds") return (await import("./source-feed-client")).androidFeedCommand(request.command);
  if (Capacitor.getPlatform() === "android") return (await import("./android-library")).androidLibraryRequest(request);
  if (window.shravanamDesktopHost && window.shravanamDesktop) return window.shravanamDesktop.libraryRequest(request);
  const token = window.shravanamBunHost?.token;
  if (!token) throw new Error("Native library is unavailable. / Native-библиотека недоступна.");
  let response: Response;
  try { response = await fetch("/__player", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ method: "library", request }), cache: "no-store" }); }
  catch { throw new Error("Cannot connect to the library. Start bun run dev and reload. / Нет связи с библиотекой. Запустите bun run dev и обновите страницу."); }
  const result = await response.json();
  // A host that was restarted has a new bridge token, so an older page gets 403 "host" for every request.
  if (response.status === 403 && result.error === "host") throw Object.assign(new Error("The player was restarted. Reload the page. / Плеер перезапущен. Обновите страницу."), { code: "HTTP_403", cause: new Error(`library.${request.type}: HTTP 403 host`) });
  if (!response.ok) throw Object.assign(new Error(result.error || "Library request failed"), { code: `HTTP_${response.status}`, cause: new Error(`library.${request.type}: HTTP ${response.status}`) });
  return result;
}
