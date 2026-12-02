import { browserDownloadUrl } from "./download-choice";
import { playlistAddress } from "./sources";

export function sourceTabEmbedUrl(address: string): string | undefined {
  const video = browserDownloadUrl(address);
  const playlist = playlistAddress(address);
  if (!video && !playlist) return undefined;
  const videoId = video && new URL(video).searchParams.get("v");
  const url = new URL(videoId ? `https://www.youtube.com/embed/${videoId}` : "https://www.youtube.com/embed");
  if (playlist) {
    const playlistId = new URL(playlist).searchParams.get("list");
    if (playlistId) {
      url.searchParams.set("listType", "playlist");
      url.searchParams.set("list", playlistId);
    }
  }
  return url.href;
}
