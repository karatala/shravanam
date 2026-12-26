import type { PlaybackState } from "./playback";
import type { SettingsSectionId } from "./settings-sections";
import { swipeActionLabel, type SwipeActionId, type SwipeDirection } from "./card-swipes";
import { notificationEvents, notificationPreferences } from "./notifications";
import { formatMegabytes } from "./recording-card";

/** The values that the one-line states of the Settings list come from. */
export type SettingsSummaryInput = { russian: boolean; playback: PlaybackState; swipes: Record<SwipeDirection, readonly SwipeActionId[]>; language: string; scale: number; subtitles: string[]; automaticSubtitles: boolean; library: string; backups: string; scripts: boolean };

/** One short line with the current state of each section, from the real values. */
export function settingsSummaries(input: SettingsSummaryInput): Partial<Record<SettingsSectionId, string>> {
  const { russian, playback, swipes } = input;
  const text = (english: string, russianText: string) => russian ? russianText : english;
  const sleep = playback.sleep, cache = playback.streamCache;
  const onlyApp = text("In the desktop and Android app", "В приложении для компьютера и Android");
  const alerts = sleep ? notificationPreferences(sleep.settings, sleep.speech, russian) : null;
  const swipe = (id: SwipeActionId | undefined, arrow: string) => id ? `${arrow} ${swipeActionLabel(id, russian)}` : "";
  const alertsOn = alerts ? notificationEvents.filter(event => alerts[event].sound || alerts[event].speech).length : 0;
  return {
    view: `${input.language === "auto" ? text("Language: auto", "Язык: авто") : input.language === "ru" ? "Русский" : "English"} · ${input.scale} %`,
    playback: text(`Back ${playback.backward} s · Forward ${playback.forward} s`, `Назад ${playback.backward} с · Вперёд ${playback.forward} с`),
    controls: [swipe(swipes.right[0], "→"), swipe(swipes.left[0], "←")].filter(Boolean).join(" · ") || text("Swipes off", "Свайпы выключены"),
    sleep: sleep ? `${["idle", "expired"].includes(sleep.phase) ? text("Off", "Выкл.") : text("On", "Вкл.")} · ${text(`signal in ${sleep.settings.firstMinutes} min`, `сигнал через ${sleep.settings.firstMinutes} мин`)}` : onlyApp,
    speech: alerts && sleep ? alerts.clock.speech ? text(`Every ${sleep.speech.intervalMinutes} min`, `Каждые ${sleep.speech.intervalMinutes} мин`) : text("Off", "Выкл.") : onlyApp,
    notifications: alerts ? text(`${alertsOn} of ${notificationEvents.length} on`, `Включено ${alertsOn} из ${notificationEvents.length}`) : onlyApp,
    subtitles: `${input.subtitles.map(language => language.toUpperCase()).join(", ")}${input.automaticSubtitles ? text(" · auto", " · авто") : ""}`,
    library: input.library,
    backups: input.backups || text("Library file and archive", "Файл библиотеки и архив"),
    storage: [cache ? text(`Cache ${formatMegabytes(cache.usedBytes, false)}`, `Кэш ${formatMegabytes(cache.usedBytes, true)}`) : "", playback.trashDays ? text(`Trash ${playback.trashDays} days`, `Корзина ${playback.trashDays} дн.`) : playback.trashDays === 0 ? text("Trash without auto delete", "Корзина без автоочистки") : ""].filter(Boolean).join(" · "),
    more: input.scripts ? text("Log, site scripts, file names", "Журнал, скрипты сайтов, имена файлов") : text("Log", "Журнал"),
  };
}
