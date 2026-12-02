import { readSourceIdRules, saveSourceIdRules } from "./source-file-id";
import { sourceFailure, type SourceBridge, type SourceCommand, type SourceState } from "./sources";
import { Capacitor } from "@capacitor/core";
import { androidPlayer } from "./android-player";
import { parseSourceScriptMetadata } from "./source-script-policy";

export function sourceErrorText(error: unknown): string {
  const messages = sourceFailure(error).split(" / ");
  return document.documentElement.lang === "ru" ? messages[1] ?? messages[0] : messages[0];
}

export function sourceBridge(): SourceBridge | undefined {
  if (window.shravanamSources) return window.shravanamSources;
  if (Capacitor.getPlatform() === "android") return {
    getState: async () => ({ ...await androidPlayer.sourceScripts({}), idRules: readSourceIdRules(localStorage) }),
    command: async command => {
      if (command.type === "source-id-rules") {
        saveSourceIdRules(localStorage, command.rules);
        return { ...await androidPlayer.sourceScripts({}), idRules: command.rules };
      }
      if (command.type === "import-script") parseSourceScriptMetadata(command.source, command.name);
      return { ...await androidPlayer.sourceScripts({ command }), idRules: readSourceIdRules(localStorage) };
    },
  };
  const token = window.shravanamBunHost?.token;
  if (!token) return undefined;
  async function request(command?: SourceCommand): Promise<SourceState> {
    let response: Response;
    try { response = await fetch("/__sources", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(command ? { method: "command", command } : { method: "state" }), cache: "no-store" }); }
    catch { throw new Error("Cannot connect to sources. Restart bun run dev and reload the page. / Нет связи с источниками. Перезапустите bun run dev и обновите страницу."); }
    const body = await response.json().catch(() => ({ error: "Cannot import this script. Use a UTF-8 .js file under 128 KiB, for example cleanup.user.js. / Не удалось импортировать скрипт. Используйте UTF-8 файл .js размером до 128 КиБ, например cleanup.user.js." }));
    if (!response.ok) throw new Error(body.error ?? "Cannot open sources. Restart Shravanam and retry. / Не удалось открыть источники. Перезапустите Shravanam и повторите попытку.");
    return body;
  }
  return { getState: () => request(), command: command => request(command) };
}
