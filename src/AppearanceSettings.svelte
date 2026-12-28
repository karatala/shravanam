<script lang="ts">
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiThemeSelect from "@karatala/ui/UiThemeSelect.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import UiSwitch from "@karatala/ui-rachana/UiSwitch.svelte";
  import UiZoomSelect from "@karatala/ui-rachana/UiZoomSelect.svelte";
  import { TOOLTIP_DELAY_OPTIONS } from "@karatala/ui/tooltip-delay.ts";
  import DateFormatSetting from "./DateFormatSetting.svelte";
  import ErrorNotice from "./ErrorNotice.svelte";
  import SettingsGroup from "./SettingsGroup.svelte";
  import { appTheme, setAppTheme, themeEditorOpen } from "./app-theme";
  import { themeList, themeModes } from "./own-themes";
  import { localization, setAppLanguage } from "./localization";
  import { uiScale, setUiScale } from "./ui-scale";
  import { tooltipDelay, setTooltipDelay } from "./tooltip-delay";
  import { miniPlayerLook, setMiniPlayerLook } from "./mini-player-look";
  import PlayerButtonsSettings from "./PlayerButtonsSettings.svelte";

  /** Settings, Appearance: theme, scale, language, date format, tooltip delay and the library layout memory. */
  let { russian, separateViews, onseparateviews }: { russian: boolean; separateViews: boolean; onseparateviews: (enabled: boolean) => void } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let languageSaveFailed = $state(false);
</script>
<SettingsGroup title={text("Look", "Оформление")}>
<div class="setting-row"><span>{text("Theme", "Тема")}</span><UiThemeSelect label={text("Theme", "Тема")} selection={$appTheme} modes={themeModes(russian)} modeFor={palette => palette} list={themeList} {russian} onChange={setAppTheme} /></div>
<div class="setting-row"><span>{text("Theme colors", "Цвета темы")}</span><UiButton size="medium" label={text("Theme editor…", "Редактор тем…")} text={text("Theme editor…", "Редактор тем…")} onclick={() => themeEditorOpen.set(true)} /></div>
<div class="setting-row"><span>{text("Interface scale", "Масштаб интерфейса")}</span><UiZoomSelect label={text("Interface scale", "Масштаб интерфейса")} hover="color" value={$uiScale} values={[80, 100, 115, 125, 150, 175]} onchange={setUiScale} /></div>
<div class="setting-row"><span>{text("Mini player", "Мини-плеер")}</span><UiSelect label={text("Mini player", "Мини-плеер")} value={$miniPlayerLook} onchange={event => setMiniPlayerLook(event.currentTarget.value === "compact" ? "compact" : "detailed")}><option value="detailed">{text("Detailed", "Подробный")}</option><option value="compact">{text("Compact", "Компактный")}</option></UiSelect></div>
</SettingsGroup>
<PlayerButtonsSettings {russian} />
<SettingsGroup title={text("Language and texts", "Язык и тексты")}>
<div class="setting-row language-setting"><span>{text("App language", "Язык приложения")}</span><UiSelect label={text("App language", "Язык приложения")} value={$localization.preference} onchange={event => { languageSaveFailed = !setAppLanguage(event.currentTarget.value); if (languageSaveFailed) event.currentTarget.value = $localization.preference; }}><option value="auto">{text("Automatic", "Автоматически")}</option><option value="en" lang="en">English</option><option value="ru" lang="ru">Русский</option></UiSelect></div>
<DateFormatSetting {russian} />
<div class="setting-row tooltip-delay-setting"><span>{text("Tooltip delay", "Задержка подсказки")}</span><UiSelect label={text("Tooltip delay", "Задержка подсказки")} value={String($tooltipDelay)} onchange={event => setTooltipDelay(Number(event.currentTarget.value))}>{#each TOOLTIP_DELAY_OPTIONS as milliseconds}<option value={String(milliseconds)}>{milliseconds} {text("ms", "мс")}</option>{/each}</UiSelect></div>
</SettingsGroup>
{#if languageSaveFailed}<ErrorNotice message={text("Cannot save the app language. Allow local storage and try again.", "Не удалось сохранить язык приложения. Разрешите локальное хранилище и повторите попытку.")} />{/if}
<SettingsGroup title={text("Library", "Библиотека")}>
<div class="setting-row natural"><span>{text("Remember layout per library tab", "Запоминать вид для каждой вкладки библиотеки")}</span><UiSwitch text="" label={text("Remember layout per library tab", "Запоминать вид для каждой вкладки библиотеки")} checked={separateViews} onchange={onseparateviews} /></div>
</SettingsGroup>
