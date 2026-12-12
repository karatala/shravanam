import { desktopViewportScript, readerModeScript } from "./source-page-modes";

export const browserPlaybackProbe = `JSON.stringify([...document.querySelectorAll("video,audio")].find(el => !el.paused && !el.ended && el.readyState >= 2 && el.currentTime > 0) ? {kind: [...document.querySelectorAll("video")].some(el => !el.paused && !el.ended && el.readyState >= 2 && el.currentTime > 0) ? "video" : "audio", title: document.title.slice(0,300), url: location.href.slice(0,2048), thumbnail: document.querySelector('meta[property="og:image"]')?.content?.slice(0,2048)} : null)`;

export const sourceToolbar = {
  playbackProbe: browserPlaybackProbe, readerMode: readerModeScript, desktopViewport: desktopViewportScript,
  height: 48, addressInlineAt: 720, controlCount: 8, downloadWidth: 84, reservedWidth: 104, actionHeight: 32, actionIcon: 20,
  defaultAudioOnly: true, defaultQuality: 720, qualities: [480, 720, 1080],
  sizes: [{ below: 360, button: 40, icon: 28 }, { below: 500, button: 40, icon: 28 }, { below: 100000, button: 40, icon: 28 }]
} as const;

export function sourceControlSize(width: number) {
  const preset = sourceToolbar.sizes.find(size => width < size.below) ?? sourceToolbar.sizes[2];
  const button = Math.max(1, Math.min(preset.button, Math.floor((width - sourceToolbar.reservedWidth) / sourceToolbar.controlCount)));
  return { button, icon: Math.max(1, Math.min(preset.icon, button - 6)), action: Math.min(sourceToolbar.actionHeight, button) };
}
