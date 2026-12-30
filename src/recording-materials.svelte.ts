import { fromStore } from "svelte/store";
import { recordLog } from "./app-log";
import type { Library } from "./data/model";
import { requestLibrary } from "./library-client";
import { localization } from "./localization";
import { allowMaterialAttempt, rememberMaterialAttempt } from "./material-attempts";
import type { PlaybackState } from "./playback";
import { shouldAutoLoadSiteMaterials } from "./sites/materials";
import { primarySubtitleLanguage, subtitlePreferences } from "./subtitle-preferences";
import { shouldAutoLoadYouTubeMaterials } from "./youtube-library";

/** What the loading of materials reads from the Player. The Player gives getters, so each value is the present one. */
export type RecordingMaterialsHost = {
  readonly nativePlayer: boolean;
  readonly android: boolean;
  readonly mediaId: string | null;
  readonly library: Library | undefined;
  readonly playback: PlaybackState;
  text(english: string, translation: string): string;
  refresh(): Promise<void>;
};

/** Loads the description, chapters, subtitles and cover of the current recording one time by itself, and again by a press. Create it while the component starts, because it follows the current recording. */
export function createRecordingMaterials(host: RecordingMaterialsHost) {
  const preferences = fromStore(subtitlePreferences), languages = fromStore(localization);
  let materialsLoading = $state(false), materialsError = $state("");
  let materialsTarget = $state<string | null>(null);
  let materialRequest = 0;
  const materialAttempts = new Set<string>();
  function materialStorage() { try { return localStorage; } catch { return null; } }
  let subtitlesFailedFor = $state<string | null>(null);
  $effect(() => {
    const mediaId = host.mediaId;
    const library = host.library;
    const language = primarySubtitleLanguage(preferences.current);
    if (!host.nativePlayer || !languages.current.ready || !library || !mediaId || host.playback.loading || !shouldAutoLoadYouTubeMaterials(library, mediaId, language)) return;
    const key = `${mediaId}:${language}`;
    if (materialAttempts.has(key) || !allowMaterialAttempt(mediaId, language, materialStorage())) return;
    materialAttempts.add(key);
    void loadMaterials(mediaId, language, true);
  });
  // Android reads the page of a site recording to open it; its description and transcript go to the library one time.
  $effect(() => {
    const mediaId = host.mediaId, library = host.library;
    if (!host.android || !library || !mediaId || host.playback.loading || !host.playback.audioAuditionReady || materialAttempts.has(`site:${mediaId}`) || !shouldAutoLoadSiteMaterials(library, mediaId)) return;
    materialAttempts.add(`site:${mediaId}`);
    void requestLibrary({ type: "command", command: { type: "import-site", mediaId } }).then(() => host.refresh()).catch(problem => recordLog("error", "site.materials", problem));
  });
  async function loadMaterials(mediaId: string, language: string, automatic = false) {
    const request = ++materialRequest;
    materialsTarget = mediaId;
    materialsLoading = true;
    materialsError = "";
    rememberMaterialAttempt(mediaId, language, materialStorage());
    try {
      const result = await requestLibrary({ type: "command", command: { type: "import-youtube", mediaId, language } }) as { materials?: { subtitles?: string } } | undefined;
      // Failed subtitles (for example HTTP 429) leave no materials marker, so the automatic import repeats later; until then the Text tab shows a short notice with Retry.
      if (request === materialRequest) subtitlesFailedFor = result?.materials?.subtitles === "failed" ? mediaId : subtitlesFailedFor === mediaId ? null : subtitlesFailedFor;
      await host.refresh();
    }
    catch (problem) { recordLog("error", "materials.acquire", problem); if (!automatic && request === materialRequest && mediaId === host.mediaId) materialsError = host.text("Cannot update materials.", "Не удалось обновить материалы."); }
    finally { if (request === materialRequest) materialsLoading = false; }
  }
  return { get loading() { return materialsLoading; }, get error() { return materialsError; }, get target() { return materialsTarget; }, get subtitlesFailedFor() { return subtitlesFailedFor; }, load: loadMaterials };
}
