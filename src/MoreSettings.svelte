<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiHelp from "@karatala/ui-rachana/UiHelp.svelte";
  import FilenameIdsSettings from "./FilenameIdsSettings.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import { iconPaths } from "./icon-paths";

  /** Settings, More: the log, Android diagnostics and help, site scripts and filename IDs. Diagnostics have this one place. */
  let { russian, android, diagnostics, scripts, active, onopen, ondiagnostics }: { russian: boolean; android: boolean; diagnostics: boolean; scripts: boolean; active: boolean; onopen: (section: "logs" | "timings" | "scripts") => void; ondiagnostics: () => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
</script>
<SettingsGroup title={text("Diagnostics", "Диагностика")}>
<div class="setting-row natural"><span>{text("Log", "Журнал")}</span><UiButton size="medium" label={text("Open the log", "Открыть журнал")} text={text("Open", "Открыть")} path={iconPaths.description} onclick={() => onopen("logs")} /></div>
<div class="setting-row natural"><span>{text("Action timers", "Таймеры действий")}</span><UiButton size="medium" label={text("Open the action timers", "Открыть таймеры действий")} text={text("Open", "Открыть")} path={iconPaths.clock} onclick={() => onopen("timings")} /></div>
{#if android && diagnostics}<div class="setting-row natural"><span>{text("Playback diagnostics", "Диагностика плеера")}</span><UiButton size="medium" label={text("Playback diagnostics", "Диагностика плеера")} text={text("Open", "Открыть")} path={iconPaths.code} onclick={ondiagnostics} /></div>{/if}
{#if android}<div class="setting-row natural"><span>{text("Playback help", "Справка о воспроизведении")}</span><UiHelp label={text("Playback help", "Справка о воспроизведении")} sections={[{ title: text("Files and playback", "Файлы и воспроизведение"), text: text("For temporary file access, select the file again with Open files. Downloaded copies share their position with YouTube. Native features require an updated APK; a page reload changes only the interface.", "При временном доступе выберите файл снова через «Открыть файлы». Скачанная копия и YouTube используют общую позицию. Для новых нативных функций нужен обновлённый APK; перезагрузка страницы меняет только интерфейс.") }]} /></div>{/if}
</SettingsGroup>
{#if scripts}
<SettingsGroup title={text("Sites", "Сайты")}>
<div class="setting-row natural"><span>{text("Site scripts and parsers", "Скрипты и парсеры сайтов")}</span><UiButton size="medium" label={text("Open site scripts and parsers", "Открыть скрипты и парсеры сайтов")} text={text("Open", "Открыть")} path={iconPaths.code} onclick={() => onopen("scripts")} /></div>
</SettingsGroup>
{/if}
{#if scripts}<FilenameIdsSettings {active} />{/if}
