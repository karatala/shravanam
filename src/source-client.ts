import { readSourceIdRules, saveSourceIdRules } from "./source-file-id";
import { sourceFailure, type SourceBridge, type SourceCommand, type SourceState } from "./sources";
import { Capacitor } from "@capacitor/core";
import { androidPlayer } from "./android-player";
import { parseSourceScriptMetadata } from "./source-script-policy";
import { checkSiteConfig, siteConfigErrorText, SiteConfigError, type SiteConfig } from "./sites/config";
import { useSiteConfigs } from "./sites";
import { actionName, timed } from "./timing-log";

export function sourceErrorText(error: unknown): string {
  const messages = sourceFailure(error).split(" / ");
  return document.documentElement.lang === "ru" ? messages[1] ?? messages[0] : messages[0];
}

/** Checks a site config before import and returns the bilingual message the host would show. */
export function checkedSiteConfigSource(source: string): string {
  try { checkSiteConfig(source); return source; }
  catch (error) {
    if (error instanceof SiteConfigError) throw new Error(`${siteConfigErrorText(error, false)} / ${siteConfigErrorText(error, true)}`);
    throw error;
  }
}

let installedConfigs = "";
/** The interface uses the same user site configs as the host to recognize collection and item links. */
function withSiteConfigs(state: SourceState): SourceState {
  const sources = (state.siteConfigs ?? []).map(config => config.source);
  const key = JSON.stringify(sources);
  if (key !== installedConfigs) {
    installedConfigs = key;
    const configs: SiteConfig[] = [];
    for (const source of sources) { try { configs.push(checkSiteConfig(source)); } catch { /* The host shows invalid entries; they are not used. */ } }
    useSiteConfigs(configs);
  }
  return state;
}

export function sourceBridge(): SourceBridge | undefined {
  const bridge = selectedBridge();
  return bridge && { getState: async () => withSiteConfigs(await timed("sources.state", () => bridge.getState())), command: async command => {
    if (command.type === "import-site-config") checkedSiteConfigSource(command.source);
    return withSiteConfigs(await timed(actionName("sources", command), () => bridge.command(command)));
  } };
}

function selectedBridge(): SourceBridge | undefined {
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
