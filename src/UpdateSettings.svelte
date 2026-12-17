<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import InlineSpinner from "./InlineSpinner.svelte";
  import { iconPaths } from "./icon-paths";
  import { applicationUpdatesSupported, prepareApplicationUpdate, applyApplicationUpdate } from "./application-updates";
  import type { UpdateCheck } from "@karatala/karatala-ts/web-updater";
  let { playing, beforeActivate, russian }: { playing: boolean; beforeActivate: () => Promise<void>; russian: boolean } = $props();
  const supported = applicationUpdatesSupported();
  const text = (english: string, translation: string) => russian ? translation : english;
  let busy = $state(false), failure = $state("");
  let check = $state<UpdateCheck | null>(null);
  async function action(apply = false) {
    busy = true; failure = "";
    try { check = apply ? await applyApplicationUpdate(beforeActivate) : await prepareApplicationUpdate(); }
    catch (error) { const message = error instanceof Error ? error.message : ""; failure = message.includes(" / ") ? message.split(" / ")[russian ? 1 : 0] : !russian && /^(This update |The update |A saved update |Cannot (?:check application updates|download the update|read the update|verify the saved update)|Download and verify|Check and download)/.test(message) ? message : message.includes("failed to start before") ? "Эта версия уже не смогла запуститься. Оставьте рабочую версию и дождитесь следующего обновления." : text("Cannot update the interface. Check the connection, free space and saved edits, then retry. The installed version stays available.", "Не удалось обновить интерфейс. Проверьте соединение, свободное место и сохранение правок, затем повторите. Установленная версия остаётся доступна."); }
    finally { busy = false; }
  }
  async function copyRelease() { const selected = check; if (selected?.kind !== "native-required") return; try { await navigator.clipboard.writeText(selected.releaseUrl); } catch { failure = text("Cannot copy the release link. Open the project releases on GitHub.", "Не удалось скопировать ссылку. Откройте версии проекта на GitHub."); } }
</script>
{#if supported}<section aria-label={text("Interface updates", "Обновления интерфейса")}>
  <div class="actions"><UiButton label={text("Check and download update", "Проверить и скачать обновление")} text={text("Check update", "Проверить обновление")} path={iconPaths.refresh} disabled={busy} onclick={() => action()} />
  {#if check?.kind === "available"}<UiButton label={text("Apply update now", "Применить обновление сейчас")} text={text("Apply", "Применить")} path={iconPaths.check} disabled={busy || playing} onclick={() => action(true)} />{/if}</div>
  <p role="status">{#if busy}<InlineSpinner label={text("Checking…", "Проверка…")} /> {/if}{busy ? text("Checking…", "Проверка…") : check?.kind === "available" ? playing ? text("Downloaded. Pause playback to apply, or leave it for the next launch.", "Скачано. Поставьте на паузу для применения или оставьте до следующего запуска.") : text("Downloaded. Apply now or on the next launch.", "Скачано. Можно применить сейчас или при следующем запуске.") : check?.kind === "native-required" ? text("Install a new APK/application package for this update.", "Для этого обновления установите новый APK или полную версию приложения.") : check?.kind === "current" ? text("No newer interface is available.", "Нового интерфейса пока нет.") : ""}</p>
  {#if check?.kind === "native-required"}<UiButton label={text("Copy release link", "Скопировать ссылку на версию")} text={text("Release link", "Ссылка на версию")} path={iconPaths.copy} onclick={copyRelease} />{/if}
  <ErrorNotice message={failure} action={{label: text("Retry", "Повторить"), run: () => action()}} />
</section>{/if}
<style>section { margin-top: 8px; } .actions { display: flex; flex-wrap: wrap; gap: 6px; } p { min-height: 16px; color: var(--ui-text-muted); font-size: var(--ui-font-small); margin: 4px 0; line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }</style>
