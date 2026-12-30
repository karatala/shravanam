<script lang="ts">
  import { onMount } from "svelte";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import UiSwitch from "@karatala/ui-rachana/UiSwitch.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import { iconPaths } from "./icon-paths";

  /** Desktop application only: other programs open links here through the address type shravanam:. */
  let { russian }: { russian: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  /** The browser runs this bookmark on the open page and passes its address here. */
  const bookmark = "javascript:location.href='shravanam://open?url='+encodeURIComponent(location.href)";
  const request = window.shravanamDesktop?.appLinksRequest;
  let links = $state<{ supported: boolean; enabled: boolean; changeable: boolean } | null>(null);
  let failure = $state("");
  let retry = $state<() => Promise<void>>();
  let copied = $state(false);
  const message = (error: unknown) => { const value = error instanceof Error ? error.message : String(error); return value.split(" / ")[russian ? 1 : 0] ?? value; };
  async function toggle(enabled: boolean) {
    failure = "";
    try { links = await request!({ type: "set", enabled }); }
    catch (error) { failure = message(error); retry = () => toggle(enabled); links = await request!({ type: "state" }).catch(() => links); }
  }
  async function copy() {
    failure = "";
    try { await navigator.clipboard.writeText(bookmark); copied = true; setTimeout(() => copied = false, 1800); }
    catch { failure = text("Cannot copy the bookmark address. Try again.", "Не удалось скопировать адрес закладки. Повторите."); retry = copy; }
  }
  onMount(() => { void request?.({ type: "state" }).then(state => { links = state; }).catch(() => {}); });
</script>

{#if links?.supported}
  <SettingsGroup title={text("Links from other programs", "Ссылки из других программ")}>
  {#if links.changeable}<div class="setting-row natural">
    <span class="app-links-label">{text("Accept links", "Принимать ссылки")}
      <UiHelp label={text("Help", "Справка")} sections={[{ title: text("Links from other programs", "Ссылки из других программ"), text: text("Usual links still open in your browser. To send the open page here, copy the bookmark address, add a new bookmark in the browser and paste it as the address. Then press this bookmark on a page with a recording. Turn this off to remove the connection.", "Обычные ссылки по-прежнему открывает браузер. Чтобы отправить сюда открытую страницу, скопируйте адрес закладки, создайте в браузере новую закладку и вставьте его как адрес. Затем нажимайте эту закладку на странице с записью. Выключите, чтобы убрать эту связь.") }]} /></span>
    <UiSwitch text="" label={text("Accept links", "Принимать ссылки")} checked={links.enabled} onchange={toggle} />
  </div>{/if}
  <div class="setting-row wide">
    <small class="app-links-status">{links.enabled ? text("A browser bookmark sends the open page here", "Закладка в браузере отправляет сюда открытую страницу") : text("Off", "Выключено")}</small>
    <UiButton size="medium" label={text("Copy bookmark", "Скопировать закладку")} text={copied ? text("Copied", "Скопировано") : text("Copy bookmark", "Скопировать закладку")} path={iconPaths[copied ? "check" : "copy"]} disabled={!links.enabled} onclick={copy} />
  </div>
  </SettingsGroup>
{/if}
{#if failure}<ErrorNotice message={failure} action={retry ? { label: text("Retry", "Повторить"), run: retry } : undefined} />{/if}

<style>
  .app-links-label { display: inline-flex; align-items: center; gap: var(--app-space-1); min-width: 0; }
  .app-links-status { color: var(--karatala-color-muted); overflow-wrap: anywhere; }
</style>
