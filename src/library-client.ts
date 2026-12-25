import { Capacitor } from "@capacitor/core";
import { recordException } from "./app-log";
import { validFeedCommand, type FeedCommand } from "./source-feeds";
import { DataError, MAX_BYTES, validFile, type FileIdentity, type Library } from "./data/model";
import { validLibraryCommand, type LibraryCommand } from "./library";
import { validMaintenance, type MaintenanceCommand } from "./data/library-maintenance";
import { commentLimits } from "./youtube-library";
import { validTranscriptionCommand, type TranscriptionCommand } from "./transcription";

export type LocalChapterRequest = { type: "local-chapters"; mediaId: string; requestId: string } | { type: "cancel-local-chapters"; requestId: string };
export type LibraryRequest = { type: "register-offline-recordings" } | { type: "log"; command: "read" | "clear" } | { type: "feeds"; command: FeedCommand } | LocalChapterRequest | {type:"media-bind";mediaId:string;key:string;kind:"audio"|"video";file:FileIdentity;expected:string}| {type:"relink";command:{type:"choose";mediaId:string}|{type:"apply";token:string}} | {type:"folder-merge"; archive:string; expected:string} | {type:"transcription"; command:TranscriptionCommand} | {type:"resolve-conflict"; id:string; index:number; expected:string} | {type:"acknowledge"; changes:string[]} | { type: "state" | "export" | "import" | "restore" | "sync-preview" | "sync-apply" | "sync-disconnect"; preferIncoming?: boolean; expected?: string; token?: string } | { type: "preview-import"; archive: string } | { type: "sync-configure"; url: string; username: string; password: string } | { type: "command"; command: LibraryCommand } | { type: "maintenance"; command: MaintenanceCommand } | { type: "restore-archive" | "sync-apply-idle"; token: string } | { type: "youtube-comments"; mediaId: string; limit: number };
export type NativeLibraryState = { sync?: {deviceId:string;pending:number;disabled?:boolean}; library: Library; mediaId: string | null; recovery: { createdAt: number; library: Library } | null; playlistId: string | null; webdav: { url: string; username: string; lastSync: number | null; connected: boolean; busy: boolean; preview: { added: number; conflicts: number; autoConflicts: number; duplicates: number; devices: number; token: string } | null } };
export function validLibraryRequest(input: unknown): input is LibraryRequest {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const request = input as LibraryRequest;
  const fields = (...allowed: string[]) => Object.keys(request).every(key => ["type", ...allowed].includes(key));
  if (request.type === "register-offline-recordings") return fields();
  if (request.type === "log") return fields("command") && ["read", "clear"].includes(request.command);
  if (request.type === "feeds") return fields("command") && validFeedCommand(request.command);
  if (request.type === "local-chapters") return fields("mediaId", "requestId") && /^[a-z][a-z0-9_-]{0,95}$/.test(request.mediaId) && /^chapters-[1-9][0-9]{0,15}$/.test(request.requestId);
  if (request.type === "cancel-local-chapters") return fields("requestId") && /^chapters-[1-9][0-9]{0,15}$/.test(request.requestId);
  if(request.type === "media-bind") return fields("mediaId","key","kind","file","expected") && /^[a-z][a-z0-9_-]{0,95}$/.test(request.mediaId) && /^[a-f0-9]{64}$/.test(request.key) && ["audio","video"].includes(request.kind) && validFile(request.file) && Boolean(request.file.sha256) && typeof request.expected==="string" && request.expected.length<=MAX_BYTES;
  if (request.type === "relink") return fields("command") && request.command !== null && typeof request.command === "object" && (request.command.type === "choose" ? Object.keys(request.command).sort().join(",") === "mediaId,type" && /^[a-z][a-z0-9_-]{0,95}$/.test(request.command.mediaId) : request.command.type === "apply" && Object.keys(request.command).sort().join(",") === "token,type" && /^relink-[0-9]+$/.test(request.command.token));
  if (request.type === "folder-merge") return fields("archive", "expected") && typeof request.archive === "string" && new TextEncoder().encode(request.archive).length <= MAX_BYTES && typeof request.expected === "string" && /^[a-f0-9]{64}$/.test(request.expected);
  if (request.type === "resolve-conflict") return fields("id", "index", "expected") && /^[a-z][a-z0-9_-]{0,95}$/.test(request.id) && Number.isInteger(request.index) && request.index >= 0 && request.index < 20000 && typeof request.expected === "string" && request.expected.length <= MAX_BYTES;
  if (request.type === "acknowledge") return fields("changes") && Array.isArray(request.changes) && request.changes.length <= 40000 && request.changes.every(change => typeof change === "string" && /^[bd][a-f0-9]{32}-[1-9][0-9]*$/.test(change));
  if (request.type === "transcription") return fields("command") && validTranscriptionCommand(request.command);
  if (request.type === "youtube-comments") return fields("mediaId", "limit") && /^[a-z][a-z0-9_-]{0,95}$/.test(request.mediaId) && (commentLimits as readonly number[]).includes(request.limit);
  if (request.type === "maintenance") return fields("command") && validMaintenance(request.command);
  if (request.type === "restore-archive" || request.type === "sync-apply-idle") return fields("token") && typeof request.token === "string" && /^[a-f0-9]{64}$/.test(request.token);
  if (request.type === "preview-import") return fields("archive") && typeof request.archive === "string" && new TextEncoder().encode(request.archive).length <= MAX_BYTES;
  if (request.type === "sync-configure") return fields("url", "username", "password") && typeof request.url === "string" && request.url.length <= 8192 && typeof request.username === "string" && request.username.length <= 1024 && typeof request.password === "string" && request.password.length <= 4096;
  if (request.type === "command") return fields("command") && validLibraryCommand(request.command);
  if (request.type === "restore") return fields("expected") && typeof request.expected === "string" && new TextEncoder().encode(request.expected).length <= MAX_BYTES;
  if (request.type === "import" || request.type === "sync-apply") return fields("preferIncoming", "token") && typeof request.token === "string" && /^[a-f0-9]{64}$/.test(request.token) && (request.preferIncoming === undefined || typeof request.preferIncoming === "boolean");
  return ["state", "export", "sync-preview", "sync-disconnect"].includes(request.type) && fields();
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
  try { return await sendLibraryRequest(request); }
  catch (problem) { if (request.type !== "log") recordException(`library.${request.type}`, problem); throw problem; }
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
  if (!response.ok) throw Object.assign(new Error(result.error || "Library request failed"), { code: `HTTP_${response.status}`, cause: new Error(`library.${request.type}: HTTP ${response.status}`) });
  return result;
}
