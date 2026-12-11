import { setSiteProviders, type SiteProvider } from "./provider";
import { youtubeProvider } from "./youtube";

export * from "./provider";
export const builtinSiteProviders = (): SiteProvider[] => [youtubeProvider];
setSiteProviders(builtinSiteProviders());
