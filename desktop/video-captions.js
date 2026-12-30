import { selectVideoCaptionTrack, videoCaptionLanguages, videoCaptionTracks } from "../src/video-captions.ts";
import { transcriptVtt } from "../src/sites/materials.ts";
import { errorFacts } from "./error-facts.js";

/**
 * Shows the saved subtitles of the recording over the mpv video. The player tick calls refresh(); it does nothing until the recording, its texts, the languages or Watch change.
 * @param {{ player: any, mediaId: () => string | undefined, library: { revision(): number, snapshot(): any } }} owner
 */
export function createVideoCaptions({ player, mediaId, library }) {
  /** @type {string[]} */
  let languages = [];
  let seen = "", busy = false, failures = 0;
  return {
    /** @param {unknown} value */
    setLanguages(value) { languages = videoCaptionLanguages(value); },
    async refresh() {
      const watching = player.loaded && !player.audioOnly, id = watching ? mediaId() : undefined;
      const key = JSON.stringify([player.mediaGeneration, id ?? null, id ? library.revision() : 0, languages]);
      if (busy || key === seen) return;
      busy = true;
      let shown = true;
      try {
        const track = id ? selectVideoCaptionTrack(videoCaptionTracks(library.snapshot(), id), null, languages) : null;
        if (watching && (track || typeof player.captionText === "string")) await player.setCaptions(track ? transcriptVtt(track.cues) : null);
        failures = 0;
      } catch (error) {
        // A new video window can hold mpv for some seconds, so the next ticks try again.
        shown = ++failures > 3;
        if (shown) { failures = 0; console.warn("Cannot show subtitles over the video", errorFacts(error).code ?? errorFacts(error).name); }
      } finally { if (shown) seen = key; busy = false; }
    },
  };
}
