import { activeSiteConfigs } from "../../sites";
import { builtinSiteConfigs } from "../../sites/builtin";
import { youtubeProvider } from "../../sites/youtube";
import { youtubeAddress } from "../../youtube-address";
import { DataError } from "../model";
import { builtinProviders, providerIds, providerRules, sourceKinds } from "./schema";

/** Identity of an address: the provider code with its address template, and the id that the provider uses. */
export type Identity = { provider: string; template: string | null; rules: number; ext: string };

const builtin = (id: number, ext: string): Identity => { const provider = builtinProviders.find(item => item.id === id)!; return { provider: provider.code, template: provider.template, rules: providerRules.builtin, ext }; };
/** An address without a rule keeps its complete text. */
const webAddress = (url: string) => builtin(providerIds.web, url);

/** Finds the id that the path rule of a site marks with its first group, and makes the address template from the rest. */
function siteAddress(url: string, part: "item" | "collection" | "author", suffix: string): Identity | null {
  for (const config of activeSiteConfigs()) {
    const rule = config[part], origin = `https://${config.hosts[0]}`;
    if (!rule || !url.startsWith(origin + "/")) continue;
    const path = url.slice(origin.length), ext = new RegExp(rule.path).exec(path)?.[1];
    if (!ext || path.split(ext).length !== 2) continue;
    return { provider: config.id + suffix, template: origin + path.replace(ext, () => "{ext}"), rules: builtinSiteConfigs().includes(config) ? providerRules.builtin : providerRules.user, ext };
  }
  return null;
}

export function recordingIdentity(url: string): Identity {
  const video = youtubeAddress(url);
  return video ? builtin(providerIds.yt, video.videoId) : siteAddress(url, "item", "") ?? webAddress(url);
}

/** A channel, playlist or page. Lists of a site have their own provider, as YouTube has ytpl and ytch, because their addresses have another form. */
export function collectionIdentity(url: string, kind: number): Identity {
  let youtube: ReturnType<typeof youtubeProvider.feedAddress> = null;
  try { youtube = youtubeProvider.feedAddress(url); } catch (error) { if (!(error instanceof DataError)) throw error; }
  if (youtube?.kind === "playlist") return builtin(providerIds.ytpl, youtube.externalId);
  if (youtube && /^UC[\w-]{22}$/.test(youtube.externalId)) return builtin(providerIds.ytch, youtube.externalId);
  // A channel known only by its @name has no channel id yet, so the address stays complete.
  if (youtube) return webAddress(youtube.url);
  return (kind === sourceKinds.channel ? siteAddress(url, "author", "ch") : kind === sourceKinds.playlist ? siteAddress(url, "collection", "pl") : null) ?? webAddress(url);
}
