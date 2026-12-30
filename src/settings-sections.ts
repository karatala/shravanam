/** The sections of Settings, their blocks in the section list and the index that the settings search uses. */
export type SettingsSectionId = "view" | "playback" | "controls" | "sleep" | "speech" | "notifications" | "subtitles" | "library" | "backups" | "storage" | "more" | "logs" | "timings" | "scripts";
export type SettingsBlockId = "app" | "listening" | "data" | "more";
/** Where a setting is: on every host, only in the desktop program, only on Android, or only in a native player (desktop or Android). */
export type SettingsPlace = "all" | "desktop" | "android" | "native";
export type SettingsEntry = { section: SettingsSectionId; en: string; ru: string; place: SettingsPlace };

export const settingsBlocks: readonly { id: SettingsBlockId; en: string; ru: string; sections: readonly SettingsSectionId[] }[] = [
  { id: "app", en: "App", ru: "Приложение", sections: ["view", "playback", "controls"] },
  { id: "listening", en: "Listening", ru: "Слушание", sections: ["sleep", "speech", "notifications", "subtitles"] },
  { id: "data", en: "Data", ru: "Данные", sections: ["library", "backups", "storage"] },
  // The last block has one section with the same name, so the list shows no heading for it.
  { id: "more", en: "", ru: "", sections: ["more"] },
];

export const settingsTitles: Record<SettingsSectionId, { en: string; ru: string; icon: "eye" | "play" | "dashboard" | "moon" | "clock" | "volume" | "subtitles" | "library" | "history" | "save" | "more" | "description" | "code" }> = {
  view: { en: "Appearance", ru: "Вид", icon: "eye" },
  playback: { en: "Playback", ru: "Воспроизведение", icon: "play" },
  controls: { en: "Controls", ru: "Управление", icon: "dashboard" },
  sleep: { en: "Sleep", ru: "Сон", icon: "moon" },
  speech: { en: "Voice and time", ru: "Голос и время", icon: "clock" },
  notifications: { en: "Alerts", ru: "Оповещения", icon: "volume" },
  // The comment switch has no materials section to go to, so this section carries both names.
  subtitles: { en: "Subtitles and comments", ru: "Субтитры и комментарии", icon: "subtitles" },
  library: { en: "Library and sync", ru: "Библиотека и обмен", icon: "library" },
  backups: { en: "Backups", ru: "Резервные копии", icon: "history" },
  storage: { en: "Storage", ru: "Место", icon: "save" },
  more: { en: "More", ru: "Дополнительно", icon: "more" },
  logs: { en: "Log", ru: "Журнал", icon: "description" },
  timings: { en: "Action timers", ru: "Таймеры действий", icon: "clock" },
  scripts: { en: "Site scripts and parsers", ru: "Скрипты и парсеры сайтов", icon: "code" },
};

/** The section that a page opened from inside another one returns to; the sections of the list return to the list (""). */
export function settingsParent(section: SettingsSectionId | ""): SettingsSectionId | "" {
  return section === "logs" || section === "timings" || section === "scripts" ? "more" : "";
}

/** Reads a saved or requested section name. Earlier versions saved "player" (General) and "data". An unknown name opens the list. */
export function settingsSection(value: string | undefined): SettingsSectionId | "" {
  if (value === "player") return "view";
  if (value === "data") return "library";
  return value && value in settingsTitles ? value as SettingsSectionId : "";
}

const entry = (section: SettingsSectionId, en: string, ru: string, place: SettingsPlace = "all"): SettingsEntry => ({ section, en, ru, place });
/** Every setting that the search finds. The captions are the same as on the screen, so a found setting can be shown in its section. */
export const settingsEntries: readonly SettingsEntry[] = [
  entry("view", "App language", "Язык приложения"), entry("view", "Theme", "Тема"), entry("view", "Theme colors", "Цвета темы"), entry("view", "Interface scale", "Масштаб интерфейса"),
  entry("view", "Remember layout per library tab", "Запоминать вид для каждой вкладки библиотеки"), entry("view", "Date and time format", "Формат даты и времени"), entry("view", "Tooltip delay", "Задержка подсказки"),
  entry("view", "Hide pictures and covers at night", "Ночью скрывать картинки и обложки"),
  entry("playback", "Back", "Назад"), entry("playback", "Forward", "Вперёд"), entry("playback", "Preload the next recording", "Предзагрузка следующей записи", "native"),
  entry("playback", "Save a return point after continuous playback of", "Точка возврата после непрерывного прослушивания"), entry("playback", "Group timeline activity within", "Группировать активность на шкале за"), entry("playback", "Path to mpv", "Путь к mpv", "desktop"),
  entry("controls", "Swipe right", "Свайп вправо"), entry("controls", "Swipe left", "Свайп влево"), entry("controls", "Extra buttons on a short swipe", "Дополнительные кнопки при коротком свайпе"),
  entry("controls", "Notification buttons", "Кнопки в уведомлении", "android"), entry("controls", "Far left", "Крайняя слева", "android"), entry("controls", "Left of Play", "Слева от паузы", "android"), entry("controls", "Right of Play", "Справа от паузы", "android"), entry("controls", "Far right", "Крайняя справа", "android"),
  entry("controls", "Volume keys", "Кнопки громкости", "android"), entry("controls", "Volume up key", "Кнопка «Громче»", "android"), entry("controls", "Volume down key", "Кнопка «Тише»", "android"), entry("controls", "Also with the screen off", "И при погашенном экране", "android"),
  entry("controls", "Open YouTube links in Shravanam", "Открывать ссылки YouTube в Shravanam", "android"), entry("controls", "Open by default", "Открывать по умолчанию", "android"),
  entry("controls", "OS media keys", "Системные медиаклавиши", "desktop"), entry("controls", "Global shortcuts", "Глобальные сочетания", "desktop"), entry("controls", "Play/Pause", "Пауза", "desktop"), entry("controls", "Open window", "Открыть окно", "desktop"),
  entry("sleep", "Sleep timer", "Таймер сна", "native"), entry("sleep", "First signal after", "Первый сигнал через", "native"), entry("sleep", "Signal length", "Длительность", "native"), entry("sleep", "Signal volume", "Громкость", "native"),
  entry("sleep", "Wait between signals", "Интервал между сигналами", "native"), entry("sleep", "Extra signals", "Число повторов", "native"), entry("sleep", "Lower playback by", "Тише запись на", "native"), entry("sleep", "Wait after automatic pause", "Ожидание после автопаузы", "native"),
  entry("sleep", "Start on schedule", "Запуск по расписанию", "native"), entry("sleep", "Sleep start", "Начало сна", "native"),
  entry("speech", "Spoken time", "Озвучивание времени", "native"), entry("speech", "Announce every", "Озвучивать каждые", "native"), entry("speech", "Only while paused", "Только на паузе", "native"), entry("speech", "Limit to schedule", "Только по расписанию", "native"),
  entry("speech", "Language", "Язык", "native"), entry("speech", "Time format", "Формат времени", "native"), entry("speech", "Voice", "Голос", "native"), entry("speech", "Test voice", "Проверить голос", "native"),
  entry("notifications", "Timer reset", "Сброс таймера", "native"), entry("notifications", "Sleep signal", "Проверка сна", "native"), entry("notifications", "Auto pause", "Автопауза", "native"), entry("notifications", "Minutes left", "Минут осталось", "native"),
  entry("notifications", "Time of day", "Текущее время", "native"), entry("notifications", "Bookmark", "Закладка", "native"), entry("notifications", "Pause", "Пауза", "native"), entry("notifications", "Rewind", "Шаг назад", "native"),
  entry("notifications", "Sound pattern", "Звуковой паттерн", "native"), entry("notifications", "Phrase", "Фраза", "native"),
  entry("subtitles", "Subtitle languages", "Языки субтитров"), entry("subtitles", "Automatic order", "Автопорядок"), entry("subtitles", "Add language", "Добавить язык"), entry("subtitles", "Load comments by themselves", "Загружать комментарии сами"),
  entry("library", "Library folder", "Папка библиотеки"), entry("library", "Choose folder", "Выбрать папку"), entry("library", "Earlier library", "Прежняя библиотека", "android"), entry("library", "WebDAV", "WebDAV", "native"), entry("library", "Disconnect folder", "Отключить папку"),
  entry("library", "Exchange with devices", "Обмен с устройствами"), entry("library", "Exchange on pause", "Обмен на паузе"), entry("library", "Name of this device", "Имя этого устройства"), entry("library", "Exchange every (0 = by button)", "Обмен каждые (0 = кнопкой)"),
  entry("library", "Server password", "Пароль сервера", "native"), entry("library", "Encrypt the library file", "Шифровать файл библиотеки"), entry("library", "Folder password", "Пароль папки"), entry("library", "Remember on this device", "Запомнить на этом устройстве"),
  entry("library", "Audio and video copies", "Копии аудио и видео"), entry("library", "Choose a version", "Выберите версию", "native"),
  entry("backups", "Library file", "Файл библиотеки"), entry("backups", "Restore from file", "Восстановить из файла"), entry("backups", "Local backups", "Локальные копии", "native"), entry("backups", "Automatic backup", "Автокопирование", "native"),
  entry("backups", "Max copies", "Лимит копий", "native"), entry("backups", "Keep copies for", "Хранить копии", "native"), entry("backups", "Restore pre-change copy", "Восстановить копию до изменений"), entry("backups", "Portable archive", "Переносимый архив"),
  entry("storage", "Used space", "Занятое место"), entry("storage", "Free on the device", "Свободно на устройстве", "native"), entry("storage", "Library", "Библиотека"),
  entry("storage", "Downloads", "Загрузки", "android"), entry("storage", "Save opened audio", "Сохранять аудио", "android"), entry("storage", "Wi-Fi only", "Только Wi-Fi", "android"), entry("storage", "Offline storage", "Офлайн на устройстве", "android"), entry("storage", "Per file", "На файл", "android"), entry("storage", "Metered network per day", "Платная сеть в день", "android"), entry("storage", "Automatic retries", "Автоматические повторы", "android"),
  entry("storage", "Cache size", "Размер кэша", "native"), entry("storage", "Delete unused cache after", "Удалять старый кэш через", "native"), entry("storage", "Clear cache", "Очистить кэш", "native"), entry("storage", "Delete from Trash after", "Удалять из корзины через"), entry("storage", "App data folder", "Папка данных приложения", "desktop"),
  entry("more", "Log", "Журнал"), entry("more", "Action timers", "Таймеры действий"), entry("more", "Playback diagnostics", "Диагностика плеера", "android"), entry("more", "Playback help", "Справка о воспроизведении", "android"), entry("more", "Site scripts and parsers", "Скрипты и парсеры сайтов", "native"), entry("more", "Filename source IDs", "ID источника в имени файла", "native"),
  entry("logs", "Log level", "Уровень журнала"), entry("logs", "Clear log", "Очистить журнал"), entry("logs", "Copy log", "Копировать журнал"),
  entry("scripts", "Import .user.js", "Импорт .user.js", "native"), entry("scripts", "New script", "Новый скрипт", "native"), entry("scripts", "Site parsers", "Парсеры сайтов", "native"),
];

/** Settings whose caption has the words of the query, in the language of the interface and in the other one. */
export function findSettings(query: string, places: ReadonlySet<SettingsPlace>, russian: boolean, limit = 30): SettingsEntry[] {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const matches = (value: string) => { const text = value.toLocaleLowerCase(); return words.every(word => text.includes(word)); };
  const found = settingsEntries.filter(item => places.has(item.place) && (matches(russian ? item.ru : item.en) || matches(russian ? item.en : item.ru)));
  return found.slice(0, limit);
}

/** Scrolls to the row of a found setting in its section and marks it for a moment. */
export function revealSetting(section: SettingsSectionId, label: string) {
  const host = document.querySelector<HTMLElement>(`[data-settings-section="${section}"]`);
  const wanted = label.toLowerCase();
  const target = [...(host?.querySelectorAll<HTMLElement>(".setting-row > span:first-child, .settings-group-head h3, .event-name, button, [aria-label]") ?? [])].find(element => element.textContent?.trim().toLowerCase().startsWith(wanted) || element.getAttribute("aria-label")?.toLowerCase().startsWith(wanted));
  if (!target) return;
  const row = target.closest<HTMLElement>(".setting-row, .settings-group, li") ?? target;
  row.scrollIntoView({ block: "center" });
  row.classList.add("setting-found");
  setTimeout(() => row.classList.remove("setting-found"), 1600);
}

/** A keyboard opening moves the focus into the section, because the list row is hidden on a narrow screen. */
export function focusSettingsSection(section: SettingsSectionId) { document.querySelector<HTMLElement>(`[data-settings-section="${section}"] :is(button, input, select, [tabindex="0"]):not([disabled])`)?.focus(); }

/** A keyboard Back returns the focus to the row of the closed section in the list. */
export function focusSettingsRow(section: SettingsSectionId | "") { if (section) document.querySelector<HTMLElement>(`[data-settings-open="${section}"]`)?.focus(); }