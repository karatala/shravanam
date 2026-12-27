<script lang="ts">
  import { onMount } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiSwitch from "@karatala/ui-rachana/UiSwitch.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import { androidPlayer, type YouTubeLinksState } from "./android-player";
  import { iconPaths } from "./icon-paths";

  /** Android only: whether YouTube video links open in Shravanam. Older APKs reject the native methods, and then this block stays hidden. */
  let { russian }: { russian: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let links = $state<YouTubeLinksState | null>(null);
  let failure = $state("");
  const message = (error: unknown) => { const value = error instanceof Error ? error.message : String(error); return value.split(" / ")[russian ? 1 : 0] ?? value; };
  async function refresh() { try { links = await androidPlayer.youtubeLinks(); } catch { links = null; } }
  async function toggle(enabled: boolean) {
    failure = "";
    try { links = await androidPlayer.setYoutubeLinks({ enabled }); } catch (error) { failure = message(error); }
  }
  async function openSettings() {
    failure = "";
    try { await androidPlayer.openLinkSettings(); } catch (error) { failure = message(error); }
  }
  // The user returns from the system page with a new choice.
  onMount(() => {
    void refresh();
    const visible = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  });
  const status = $derived(!links?.enabled ? text("Off: YouTube links open in other apps", "Выключено: ссылки YouTube открывают другие приложения")
    : links.selected === true ? text("Shravanam is selected for YouTube links", "Shravanam выбран для ссылок YouTube")
    : links.selected === false ? text("Not selected yet: add the links in Open by default", "Ещё не выбрано: добавьте ссылки в «Открывать по умолчанию»")
    : text("Android asks which app to use", "Android спросит, каким приложением открыть"));
</script>

{#if links?.supported}
  <SettingsGroup title={text("YouTube links", "Ссылки YouTube")}>
  <div class="setting-row natural">
    <span class="youtube-links-label">{text("Open YouTube links in Shravanam", "Открывать ссылки YouTube в Shravanam")}
      <UiHelp label={text("Help", "Справка")} sections={[{ title: text("YouTube links", "Ссылки YouTube"), text: text("Android lets only YouTube itself claim youtube.com links. To open them here without a question, press Open by default, then Add link and select all YouTube addresses. Shared links and the ReVanced download button (external downloader org.karatala.shravanam) always work. Turn this off to give the links back to other apps; a recording menu still has Open in YouTube app.", "Android разрешает автоматически забирать ссылки youtube.com только самому YouTube. Чтобы они открывались здесь без вопроса, нажмите «Открывать по умолчанию», затем «Добавить ссылку» и отметьте все адреса YouTube. «Поделиться» и кнопка загрузки ReVanced (внешний загрузчик org.karatala.shravanam) работают всегда. Выключите, чтобы вернуть ссылки другим приложениям; в меню записи остаётся «Открыть в приложении YouTube».") }]} /></span>
    <UiSwitch text="" label={text("Open YouTube links in Shravanam", "Открывать ссылки YouTube в Shravanam")} checked={links.enabled} onchange={toggle} />
  </div>
  <div class="setting-row wide">
    <small class="youtube-links-status">{status}</small>
    <UiButton size="medium" label={text("Open by default", "Открывать по умолчанию")} text={text("Open by default", "Открывать по умолчанию")} path={iconPaths.link} disabled={!links.enabled} onclick={openSettings} />
  </div>
  </SettingsGroup>
  {#if failure}<ErrorNotice message={failure} />{/if}
{/if}

<style>
  .youtube-links-label { display: inline-flex; align-items: center; gap: var(--app-space-1); min-width: 0; }
  .youtube-links-status { color: var(--karatala-color-muted); overflow-wrap: anywhere; }
</style>
