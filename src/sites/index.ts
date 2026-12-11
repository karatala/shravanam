import { builtinSiteConfigs } from "./builtin";
import { configProvider, type SiteConfig } from "./config";
import { setSiteProviders, type SiteProvider } from "./provider";
import { youtubeProvider } from "./youtube";
import { genericProvider } from "./generic";

export * from "./provider";
let userConfigs: SiteConfig[] = [];
/** Every config in use. A user config replaces a built-in config with the same id. */
export function activeSiteConfigs(): SiteConfig[] {
  const ids = new Set(userConfigs.map(config => config.id));
  return [...userConfigs, ...builtinSiteConfigs().filter(config => !ids.has(config.id))];
}
export const siteConfigById = (id: string) => activeSiteConfigs().find(config => config.id === id) ?? null;
function install() {
  // The generic fallback stays last so configured sites win for their own hosts.
  const list: SiteProvider[] = [youtubeProvider, ...activeSiteConfigs().map(configProvider), genericProvider];
  setSiteProviders(list);
}
/** Hosts pass the checked private user configs here at startup and after each change. */
export function useSiteConfigs(configs: SiteConfig[]) { userConfigs = configs.slice(); install(); }
install();
