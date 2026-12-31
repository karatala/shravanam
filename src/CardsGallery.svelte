<script lang="ts">
  // Development gallery of every card state (open /?demo=gallery in a development build). It uses the real card components with fake data; nothing is saved and nothing plays. main.ts does not load it in a production build.
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiTooltip from "@karatala/ui-rachana/UiTooltip.svelte";
  import AppTextMenu from "./AppTextMenu.svelte";
  import RecordingCard from "./RecordingCard.svelte";
  import CollectionStack from "./CollectionStack.svelte";
  import TransferIcon from "./TransferIcon.svelte";
  import MiniPlayer from "./MiniPlayer.svelte";
  import PlaybackQueueSheet from "./PlaybackQueueSheet.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import InlineSpinner from "./InlineSpinner.svelte";
  import BusyButton from "./BusyButton.svelte";
  import GalleryDetailsSample from "./GalleryDetailsSample.svelte";
  import GalleryListSample from "./GalleryListSample.svelte";
  import GalleryDownloadsSample from "./GalleryDownloadsSample.svelte";
  import GalleryTranscriptionSample from "./GalleryTranscriptionSample.svelte";
  import UiLoading from "@karatala/ui-rachana/UiLoading.svelte";
  import { iconPaths } from "./icon-paths";
  import { localization, setAppLanguage } from "./localization";
  import { provideSharedUiHost } from "./ui-host";
  import { tooltipDelay } from "./tooltip-delay";
  import { clearRecordingSelection, recordingSelection, selectRecordings, setRecordingCardContext } from "./recording-selection";
  import { transferLabel, type RecordingTransfer } from "./recording-transfer";
  import type { LibraryView, RecordingCardAction, RecordingCardData } from "./recording-card";
  import type { PlaybackState } from "./playback";
  import { appTheme, appThemePreview } from "./app-theme";
  import { expand } from "./expand-motion";
  import { get } from "svelte/store";
  import { onDestroy, untrack } from "svelte";
  import { editPlaybackQueue } from "./playback-queue";

  provideSharedUiHost(() => $localization.language === "ru");
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  /** ?view=, ?theme=light and ?lang= open the page in a chosen state, so snapshots need no clicks. */
  const query = new URLSearchParams(location.search);
  let view = $state<LibraryView>((["compact", "covers", "text"] as const).find(item => item === query.get("view")) ?? "compact");
  if (query.get("lang") === "en" || query.get("lang") === "ru") setAppLanguage(query.get("lang") as "en" | "ru");
  let lastAction = $state("");
  const note = (name: string) => () => { lastAction = name; };

  /** Fake web addresses: the card context gives each one its transfer state, so the cards take it the same way as in the app. */
  const transfers = new Map<string, RecordingTransfer>([
    ["https://example.org/downloading", { state: "downloading", percent: 37 }], ["https://example.org/downloading-unknown", { state: "downloading" }], ["https://example.org/queued", { state: "queued" }], ["https://example.org/paused", { state: "paused", percent: 45 }],
    ["https://example.org/caching", { state: "caching", percent: 45 }], ["https://example.org/failed", { state: "failed" }], ["https://example.org/saved", { state: "saved" }],
    ["https://example.org/cached", { state: "cached", percent: 100 }], ["https://example.org/cached-part", { state: "cached", percent: 60 }], ["https://example.org/stopped", { state: "stopped", percent: 40 }], ["https://example.org/online", { state: "online" }],
  ]);
  const openingId = "gallery-opening", playingId = "gallery-playing", pausedId = "gallery-paused";
  setRecordingCardContext({ trash: id => note(`trash ${id}`)(), browse: url => note(`browser ${url}`)(), download: url => note(`download ${url}`)(), edit: id => note(`edit ${id}`)(),
    transfer: url => transfers.get(url), opening: id => id === openingId, markListened: (id, value) => note(`listened ${id} ${value}`)(),
    current: id => id === playingId ? { paused: false, position: 660 } : id === pausedId ? { paused: true, position: 660 } : undefined });
  /** Light and dark theme preview for this page only; leaving the page restores the saved theme. */
  let busyDemo = $state(false);
  let light = $state(query.get("theme") === "light");
  $effect(() => { appThemePreview.set(light ? { ...get(appTheme), mode: "light" } : null); });
  onDestroy(() => appThemePreview.set(null));

  /** Simple generated artwork, so the page needs no network. */
  function cover(first: string, second: string, label: string) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${first}"/><stop offset="1" stop-color="${second}"/></linearGradient></defs><rect width="320" height="180" fill="url(#g)"/><text x="18" y="160" font-family="sans-serif" font-size="34" font-weight="700" fill="#fff" fill-opacity=".85">${label}</text></svg>`;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }
  const art = [cover("#7a3b1d", "#d79a3c", "1"), cover("#1d7a4f", "#5fd7a0", "2"), cover("#3d1d7a", "#a36be0", "3"), cover("#1d4f7a", "#58b0d7", "4")];
  let counter = 0;
  /** One fake recording; every call gets its own id, so selection and swipes stay separate. */
  function card(title: string, extra: Partial<RecordingCardData> = {}): RecordingCardData {
    counter += 1;
    return { mediaId: `gallery-${counter}`, title, cover: art[counter % art.length], listenedSeconds: 0, duration: 1800, resources: [], ...extra };
  }
  const play = (name: string, pause = false): RecordingCardAction => ({ label: pause ? text("Pause", "Пауза") : text("Play", "Воспроизвести"), path: pause ? iconPaths.pause : iconPaths.play, run: note(`${pause ? "pause" : "play"} ${name}`) });
  const queue = (name: string) => (afterCurrent: boolean) => note(`${afterCurrent ? "play next" : "add to queue"} ${name}`)();
  type Cell = { caption: [string, string]; hint?: [string, string]; data: RecordingCardData; pause?: boolean; query?: string };

  const iconStates: { transfer: RecordingTransfer; caption: [string, string] }[] = [
    { transfer: { state: "online" }, caption: ["Online only: cloud", "Только онлайн: облако"] },
    { transfer: { state: "cached", percent: 60 }, caption: ["Partly in the cache: ring by the share", "Частично в кеше: кольцо по доле"] },
    { transfer: { state: "cached", percent: 100 }, caption: ["Fully in the cache: still stacked discs", "Целиком в кеше: неподвижные диски"] },
    { transfer: { state: "caching" }, caption: ["Saving to the cache, share not known: blinking discs", "Сохраняется в кеш, доля неизвестна: мигающие диски"] },
    { transfer: { state: "caching", percent: 45 }, caption: ["Saving to the cache while it plays, 45%", "Сохраняется в кеш во время игры, 45%"] },
    { transfer: { state: "queued" }, caption: ["Waiting in the download queue: clock", "Ждёт в очереди загрузок: часы"] },
    { transfer: { state: "downloading", percent: 0 }, caption: ["Downloading, 0%", "Качается, 0%"] },
    { transfer: { state: "downloading", percent: 37 }, caption: ["Downloading, 37%: ring with a still arrow", "Качается, 37%: кольцо с неподвижной стрелкой"] },
    { transfer: { state: "downloading" }, caption: ["Downloading, percent not known (turning ring)", "Качается, процент неизвестен (кольцо крутится)"] },
    { transfer: { state: "paused", percent: 45 }, caption: ["Download paused: ring with a pause", "Загрузка на паузе: кольцо с паузой"] },
    { transfer: { state: "failed" }, caption: ["Download failed: red triangle (on a card it downloads again)", "Ошибка: красный треугольник (на карточке качает снова)"] },
    { transfer: { state: "stopped", percent: 40 }, caption: ["Download stopped, 40%: ring with a square", "Загрузка остановлена, 40%: кольцо с квадратом"] },
      { transfer: { state: "stopped" }, caption: ["Download stopped, share not known: empty ring with a square", "Загрузка остановлена, доля неизвестна: пустое кольцо с квадратом"] },
    { transfer: { state: "saved" }, caption: ["Downloaded, size not known: arrow into a tray (cards with a known size show only the size)", "Скачано, размер неизвестен: стрелка в лоток (карточки с известным размером показывают только размер)"] },
  ];
  const transferCells: Cell[] = [
    { caption: ["Online only", "Только онлайн"], data: card("Лекция о дружбе", { sourceUrl: "https://example.org/online" }) },
    { caption: ["Partly in the cache, 60%", "Частично в кеше, 60%"], data: card("Лекция о памяти", { sourceUrl: "https://example.org/cached-part" }) },
    { caption: ["Fully in the cache", "Целиком в кеше"], data: card("Лекция о покое", { sourceUrl: "https://example.org/cached" }) },
    { caption: ["Saving to the cache, 45%", "Сохраняется в кеш, 45%"], data: card("Лекция о служении", { sourceUrl: "https://example.org/caching" }) },
    { caption: ["Waiting in the download queue", "В очереди на загрузку"], data: card("Лекция о вере", { sourceUrl: "https://example.org/queued" }) },
    { caption: ["Downloading 37%", "Скачивается, 37%"], data: card("Лекция о терпении", { sourceUrl: "https://example.org/downloading" }) },
    { caption: ["Downloading, percent not known", "Скачивается, процент неизвестен"], data: card("Лекция о смирении", { sourceUrl: "https://example.org/downloading-unknown" }) },
    { caption: ["Download paused, 45%", "Загрузка на паузе, 45%"], data: card("Лекция о мире", { sourceUrl: "https://example.org/paused" }) },
    { caption: ["Download failed: the triangle downloads again", "Ошибка загрузки: треугольник качает снова"], data: card("Лекция о долге", { sourceUrl: "https://example.org/failed" }) },
    { caption: ["Download stopped, 40%", "Загрузка остановлена, 40%"], data: card("Лекция о тишине", { sourceUrl: "https://example.org/stopped" }) },
    { caption: ["Downloaded: the size in place of an icon", "Скачано: размер вместо значка"], data: card("Лекция о знании", { sourceUrl: "https://example.org/saved", size: 41_200_000 }) },
    { caption: ["File of this device: size, no file icon", "Файл этого устройства: размер, значка нет"], data: card("Глава 1.m4a", { size: 300_000 }) },
    { caption: ["Opens now: spinner on Play", "Открывается: крутилка на Play"], data: { ...card("Лекция о пути"), mediaId: openingId } },
  ];
  const listenCells: Cell[] = [
    { caption: ["Not started: no ring", "Не начато: без кольца"], data: card("Глава 2. Начало", { listenedSeconds: 0 }) },
    { caption: ["Under one minute and one percent: a small arc", "Меньше минуты и процента: маленькая дуга"], data: card("Глава 3", { listenedSeconds: 20, duration: 3600 }) },
    { caption: ["Started, 5 of 30 min", "Начато, 5 из 30 мин"], data: card("Глава 4", { listenedSeconds: 300, position: 300 }) },
    { caption: ["Middle, 15 of 30 min", "Середина, 15 из 30 мин"], data: card("Глава 5", { listenedSeconds: 900, position: 900 }) },
    { caption: ["Almost the end, 85%", "Почти конец, 85%"], data: card("Глава 6", { listenedSeconds: 1530, position: 1530 }) },
    { caption: ["Listened: 90% heard", "Прослушано: 90%"], data: card("Глава 7", { listenedSeconds: 1630 }) },
    { caption: ["Listened: played to the end on a device", "Прослушано: доиграно до конца"], data: card("Глава 8", { listenedSeconds: 200, completed: true }) },
    { caption: ["Marked as listened by hand", "Отмечено прослушанным вручную"], data: card("Глава 9", { listenedSeconds: 120, listenedMark: true }) },
    { caption: ["Marked as not listened by hand, though played to the end", "Отмечено непрослушанным, хотя доиграно"], data: card("Глава 10", { listenedSeconds: 1700, completed: true, listenedMark: false }) },
    { caption: ["Plays now: accent card, bars on the cover, Pause", "Играет сейчас: фиолетовая карточка, столбики, Пауза"], data: { ...card("Глава 11", { listenedSeconds: 600, position: 600 }), mediaId: playingId }, pause: true },
    { caption: ["Current, paused: accent card, pause on the cover, Play", "Текущая на паузе: фиолетовая карточка, пауза на обложке, Play"], data: { ...card("Глава 12", { listenedSeconds: 600, position: 600 }), mediaId: pausedId } },
    { caption: ["Duration not known: a small arc and the heard total", "Длительность неизвестна: маленькая дуга и сколько слушали"], data: card("Глава 13", { duration: undefined, listenedSeconds: 120 }) },
  ];
  const longTitle = "Источник Вечного Наслаждения: Глава 3. Рождение Господа Кришны в темнице царя Камсы, с подробным комментарием и вопросами слушателей после лекции";
  const resources: RecordingCardData["resources"] = [{ kind: "bookmark", count: 3, recordId: "b1" }, { kind: "note", count: 1, recordId: "n1" }, { kind: "subtitle", count: 2, recordId: "s1" }, { kind: "description", count: 1, recordId: "d1" }];
  const lookCells: Cell[] = [
    { caption: ["Audio with a cover", "Аудио с обложкой"], data: card("Беседа о преданности", { size: 37_000_000 }) },
    { caption: ["No cover", "Без обложки"], data: card("Беседа без обложки", { cover: undefined }) },
    { caption: ["Video", "Видео"], data: card("Видео с фестиваля", { video: true, sourceUrl: "https://example.org/online" }) },
    { caption: ["Long title", "Длинное название"], data: card(longTitle, { listenedSeconds: 400 }) },
    { caption: ["With materials: bookmarks, notes, subtitles, description", "С материалами: закладки, заметки, субтитры, описание"], data: card("Лекция с материалами", { resources, listenedSeconds: 700, size: 52_000_000 }) },
    { caption: ["Album from the playlist title", "Альбом из названия плейлиста"], data: card("Пробный плейлист - Глава 4", { album: "Пробный плейлист" }) },
    { caption: ["Search match is marked", "Совпадение поиска выделено"], data: card("Лекция о терпении и смирении"), query: "терп" },
  ];
  const selectIds = ["gallery-select-1", "gallery-select-2", "gallery-select-3"];
  const selectCards = selectIds.map((mediaId, idx) => ({ ...card(`Выбор ${idx + 1}`), mediaId }));
  const trashCard = card("Удалённая лекция", { listenedSeconds: 600, position: 600 });
  const trashFile = card("Скачанный файл в корзине", { mediaId: undefined, size: 12_400_000 });
  const stackMembers = [card("Пробный плейлист - Глава 1", { listenedSeconds: 1700, completed: true }), card("Пробный плейлист - Глава 2", { listenedSeconds: 300 }), card("Пробный плейлист - Глава 3")];
  let openStack = $state(false);
  const stackCells: { caption: [string, string]; count: number; data: RecordingCardData; toggle?: boolean; members?: boolean }[] = [
    { caption: ["Collapsed, 2 recordings, the count opens them", "Свёрнута, 2 записи, счётчик раскрывает"], count: 2, toggle: true, data: card("Пробный плейлист", { duration: 3600, listenedSeconds: 180 }) },
    { caption: ["One recording", "Одна запись"], count: 1, toggle: true, data: card("Плейлист из одной записи", { duration: 1800 }) },
    { caption: ["Many recordings, all listened", "Много записей, все прослушаны"], count: 128, toggle: true, data: card("Большой плейлист", { duration: 360000, listenedMark: true, listenedSeconds: 300000 }) },
    { caption: ["Without a cover", "Без обложки"], count: 12, toggle: true, data: card("Плейлист без обложки", { cover: undefined, duration: 21600 }) },
    { caption: ["Count without a button (no recordings to show)", "Счётчик без кнопки (нечего раскрывать)"], count: 5, data: card("Канал", { duration: 9000 }) },
    { caption: ["One part downloads: ring on the stack", "Часть качается: кольцо на стопке"], count: 3, toggle: true, data: card("Плейлист с загрузкой", { duration: 5400, sourceUrl: "https://example.org/downloading" }) },
  ];
  // 40 entries with the current one at 12, so the list scrolls. A new queue object every 500 ms acts as playback updates: the list must keep the place that the person scrolled to.
  let queueIds = $state.raw(Array.from({ length: 40 }, (_, idx) => `q-${idx + 1}`));
  let queueCurrent = $state(12), queueClock = $state(0);
  const queueTimer = setInterval(() => queueClock++, 500);
  onDestroy(() => clearInterval(queueTimer));
  const galleryQueue = $derived({ id: "gallery", mediaIds: queueIds, idx: queueCurrent - 1 + queueClock * 0 });
  const queueData = new Map(untrack(() => queueIds).map((id, idx) => [id, card(`Очередь, глава ${idx + 1}`, { mediaId: id, cover: idx === 3 ? undefined : art[idx % art.length] })]));
  let queuePaused = $state(false);
  let miniState = $state<"ready" | "loading">("ready");
  let miniHeight = $state(0);
  const miniPlayback = $derived({ paused: true, loading: miniState === "loading", opening: false, duration: 1800, backward: 15, forward: 30 } as unknown as PlaybackState);
  const views: { value: LibraryView; label: [string, string] }[] = [{ value: "compact", label: ["Cards", "Карточки"] }, { value: "covers", label: ["Large covers", "Обложки"] }, { value: "text", label: ["Compact rows", "Строки"] }];
  /** Every card layout in use: each list view with a new, a started and a listened recording. Numbers match the report to the owner. */
  const layoutUses: Record<LibraryView, [string, string]> = {
    compact: ["Library, History, Authors, Downloads, Trash, open playlists and groups with the covers switch on. The reference card: cover at the left, title beside it, one line with the file icon, duration and time left; Play with its ring and the menu at the right", "Библиотека, История, Авторы, Загрузки, Корзина, открытые плейлисты и группы с включёнными обложками. Эталон: обложка слева, рядом название, под ним одна строка со значком файла, длительностью и остатком; справа Play с кольцом и меню"],
    covers: ["The same lists after the Large covers choice: the cover fills the left part, actions, materials and the listening text at its right, the title under it", "Те же списки после выбора «Обложки»: обложка занимает левую часть, справа действия, материалы и остаток, название под ней"],
    text: ["The Playlists tab by default and open playlists and groups with the covers switch off: one row with Play, title, file icon, duration and the menu", "Вкладка «Плейлисты» по умолчанию и открытые плейлисты и группы с выключенными обложками: одна строка с Play, названием, значком файла, длительностью и меню"],
  };
  const layoutStates: { caption: [string, string]; extra: Partial<RecordingCardData> }[] = [
    { caption: ["new", "новая"], extra: {} },
    { caption: ["started, 1 h 12 min left", "начата, осталось 1 ч 12 мин"], extra: { duration: 5400, listenedSeconds: 1080, position: 1080 } },
    { caption: ["listened", "прослушана"], extra: { listenedSeconds: 1800, completed: true } },
  ];
  const layoutCards = views.flatMap((item, viewIdx) => layoutStates.map((state, stateIdx) => ({ number: `${viewIdx + 1}.${stateIdx + 1}`, caption: [`${item.label[0]}, ${state.caption[0]}`, `${item.label[1]}, ${state.caption[1]}`] as [string, string], view: item.value, data: card("Лекция с материалами", { resources, size: 52_000_000, sourceUrl: "https://example.org/online", ...state.extra }) })));
</script>

{#snippet cell(item: Cell, cardView: LibraryView = view)}
  <div class="cell"><p class="caption">{text(...item.caption)}</p>
    <RecordingCard data={item.data} view={cardView} {russian} query={item.query} primary={play(item.data.title, item.pause)} onqueue={queue(item.data.title)} />
  </div>
{/snippet}

<AppTextMenu />
<UiTooltip delayMs={$tooltipDelay} touchButtonHints />
<main class="gallery">
  <header class="gallery-head">
    <div>
      <h1>{text("All card states", "Все состояния карточек")}</h1>
      <p class="hint">{text("Real card components with fake data. Nothing is saved and nothing plays. Drag a card left or right to see its swipe actions; hold it to start selection.", "Настоящие компоненты карточек с выдуманными данными. Ничего не сохраняется и не играет. Потяните карточку влево или вправо, чтобы увидеть действия свайпа; удерживайте, чтобы начать выбор.")}</p>
    </div>
    <div class="tools">
      <SegmentedControl label={text("Language", "Язык")} value={russian ? "ru" : "en"} onchange={value => setAppLanguage(value)} options={[{ value: "ru", label: "RU" }, { value: "en", label: "EN" }]} />
      <SegmentedControl label={text("Card layout", "Вид карточек")} value={view} onchange={value => view = value} options={views.map(item => ({ value: item.value, label: text(...item.label) }))} />
      <SegmentedControl label={text("Theme", "Тема")} value={light ? "light" : "dark"} onchange={value => light = value === "light"} options={[{ value: "dark", label: text("Dark", "Тёмная") }, { value: "light", label: text("Light", "Светлая") }]} />
      <span class="hint" role="status">{lastAction ? text("Action: ", "Действие: ") + lastAction : ""}</span>
    </div>
  </header>

  <section>
    <h2>{text("Under the player: one page", "Под плеером: одна страница")}</h2>
    <p class="hint">{text("Option 3: the tabs Markers, Text, Description, Note and FX with the common More button under the real markers list. More turns the edit mode on and off: Delete and Edit buttons on marker rows, fields in Description. The Note tab has one plain note; its times go to that place. Left: a filled recording. Right: a new recording without materials.", "Вариант 3: вкладки «Метки», «Текст», «Описание», «Заметка» и FX с общей кнопкой «⋮» над настоящим списком меток. «⋮» включает и выключает правку: кнопки удаления и правки у меток, поля в «Описании». На вкладке «Заметка» одна простая заметка; время в ней переходит к этому месту. Слева: заполненная запись. Справа: новая запись без материалов.")}</p>
    <div class="details-samples"><GalleryDetailsSample {russian} full /><GalleryDetailsSample {russian} full={false} /></div>
  </section>

  <section>
    <h2>{text("Playlist and channel: Recordings, Description, Note", "Плейлист и канал: Записи, Описание, Заметка")}</h2>
    <p class="hint">{text("An open playlist or channel has a simple tab group with a line. The pencil edits the description or the note in place. More appears only when the exchange kept another version; it opens the list with \"Use this version\". Left: a playlist. Right: a channel with another version of its note.", "У открытого плейлиста и канала простая группа вкладок с линией. Карандаш правит описание или заметку на месте. «⋮» есть только тогда, когда обмен сохранил другую версию; он открывает список с «Взять эту версию». Слева: плейлист. Справа: канал с другой версией заметки.")}</p>
    <div class="details-samples"><GalleryListSample {russian} channel={false} /><GalleryListSample {russian} channel /></div>
  </section>

  <section>
    <h2>{text("Downloads", "Загрузки")}</h2>
    <p class="hint">{text("The real queue panel with a fake queue. Downloading: what transfers now. In queue: waiting and paused downloads; the bin at its heading cancels them after a confirmation and keeps downloaded files. Downloaded: ready files with their size. Right: the page without downloads.", "Настоящая панель очереди с выдуманной очередью. «Скачивается»: что передаётся сейчас. «В очереди»: ожидающие и приостановленные; корзина у заголовка отменяет их после подтверждения, скачанные файлы остаются. «Загружено»: готовые файлы с размером. Справа: страница без загрузок.")}</p>
    <div class="details-samples"><GalleryDownloadsSample {russian} {view} cover={label => art[Number(label) % art.length]} /><GalleryDownloadsSample {russian} {view} empty /></div>
  </section>

  <section>
    <h2>{text("Speech recognition: banner and popup", "Распознавание речи: баннер и попап")}</h2>
    <p class="hint">{text("The banner shows the work on every page above the mini player; a click opens the Text tab of the recording. The popup keeps its choices when it closes; after a start it closes by itself.", "Баннер показывает работу на всех страницах над мини-плеером; нажатие открывает вкладку «Текст» записи. Попап сохраняет выбор при закрытии; после запуска закрывается сам.")}</p>
    <GalleryTranscriptionSample {russian} />
  </section>

  <section class="size-scale">
    <h2>{text("Sizes", "Размеры")}</h2>
    <p class="hint">{text("The one size scale of src/theme.css. Shared controls take size=\"small\", \"medium\" or \"large\"; the icon follows the control. tests/size-scale.test.ts refuses other raw sizes.", "Одна шкала размеров из src/theme.css. Общие элементы берут size=\"small\", \"medium\" или \"large\"; значок следует за размером. tests/size-scale.test.ts не пропускает другие «сырые» размеры.")}</p>
    <div class="scale-rows">
      <div class="scale-row"><span class="scale-name">{text("Text", "Текст")}</span><span class="text-caption">11 {text("caption", "подпись")}</span><span class="text-main">12 {text("main", "основной")}</span><span class="text-heading">14 {text("section", "раздел")}</span><span class="text-title">18 {text("title", "название")}</span><span class="text-strong">600 {text("strong", "жирный")}</span></div>
      <div class="scale-row"><span class="scale-name">{text("Buttons", "Кнопки")}</span>
        {#each ["small", "medium", "large"] as const as size}<UiButton {size} text={size} path={iconPaths.playlist} /><UiButton {size} variant="icon" label={size} path={iconPaths.more} />{/each}
      </div>
      <div class="scale-row"><span class="scale-name">Play</span><UiButton size={42} iconSize={20} shape="circle" tone="primary" variant="icon" label="Play 42" path={iconPaths.play} /><UiButton size="large" shape="circle" tone="primary" variant="icon" label="Play 32" path={iconPaths.play} /><span class="text-caption">{text("42 in the player, 32 in the mini player and cards", "42 в плеере, 32 в мини-плеере и карточках")}</span></div>
      <div class="scale-row"><span class="scale-name">{text("Rows", "Строки")}</span><UiButton variant="row" size="medium" class="scale-list-row">{text("One line · 28", "Одна строка · 28")}</UiButton><UiButton variant="row" size="large" class="scale-list-row"><span>{text("Two lines · 44", "Две строки · 44")}<small>{text("second line", "вторая строка")}</small></span></UiButton></div>
      <div class="scale-row"><span class="scale-name">{text("Spacing", "Отступы")}</span>{#each [["half", 2], ["1", 4], ["2", 8], ["3", 12], ["4", 16]] as [step, value]}<span class="space-sample"><i style:width={`var(--app-space-${step})`}></i>{value}</span>{/each}</div>
      <div class="scale-row"><span class="scale-name">{text("Corners", "Углы")}</span><span class="corner-sample control">6</span><span class="corner-sample panel">12</span><span class="corner-sample round">50%</span></div>
    </div>
  </section>

  <section>
    <h2>{text("File icon (cards, Player, mini player, Downloads)", "Значок файла (карточки, плеер, мини-плеер, загрузки)")}</h2>
    <p class="hint">{text("One shared icon for each file state; each state has its own shape, so color is not the only sign. A check means only \"listened\".", "Один общий значок для каждого состояния файла; у каждого своя форма, поэтому цвет не единственный признак. Галочка значит только «прослушано».")}</p>
    <div class="icons">
      {#each iconStates as item}
        <div class="icon-cell"><TransferIcon transfer={item.transfer} {russian} size={20} /><span><b>{text(...item.caption)}</b><small>{transferLabel(item.transfer, russian)}</small></span></div>
      {/each}
    </div>
  </section>

  <section>
    <h2>{text("Recording and file state on a card", "Состояние записи и файла на карточке")}</h2>
    <div class="cells">{#each transferCells as item}{@render cell(item)}{/each}</div>
  </section>

  <section>
    <h2>{text("Listening progress", "Прогресс прослушивания")}</h2>
    <p class="hint">{text("A ring around Play shows the heard share and the text the minutes left. Listened: a full ring, a check on the cover and a quieter title. A card without Play (Restore in Trash) shows a small ring beside the text.", "Кольцо вокруг Play показывает долю прослушанного, текст - сколько осталось. Прослушано: полное кольцо, галочка на обложке и приглушённое название. Карточка без Play (Восстановить в корзине) показывает маленькое кольцо рядом с текстом.")}</p>
    <div class="cells">{#each listenCells as item}{@render cell(item)}{/each}</div>
  </section>

  <section>
    <h2>{text("Card layouts", "Раскладки карточек")}</h2>
    <p class="hint">{text("All layouts that the lists use. One card component draws them; the view choice of the list selects the layout.", "Все раскладки, которые используют списки. Их рисует одна карточка; вид списка выбирает раскладку.")}</p>
    <ol class="layout-uses">{#each views as item, idx}<li><b>{idx + 1}. {text(...item.label)}</b>: {text(...layoutUses[item.value])}</li>{/each}</ol>
    <div class="cells">{#each layoutCards as item}{@render cell({ ...item, caption: [`${item.number} ${item.caption[0]}`, `${item.number} ${item.caption[1]}`] }, item.view)}{/each}</div>
  </section>

  <section>
    <h2>{text("Card looks", "Виды карточек")}</h2>
    <div class="cells">{#each lookCells as item}{@render cell(item)}{/each}</div>
  </section>

  <section>
    <h2>{text("Selection", "Выделение")}</h2>
    <p class="hint">{text("Selection dims the cards that are not selected on the whole page.", "Выбор затемняет невыбранные карточки на всей странице.")}</p>
    <div class="row">
      {#if $recordingSelection.active}<UiButton size="medium" label={text("End selection", "Завершить выбор")} text={text("End selection", "Завершить выбор")} path={iconPaths.close} onclick={clearRecordingSelection} />
      {:else}<UiButton size="medium" label={text("Show selection", "Показать выбор")} text={text("Show selection", "Показать выбор")} path={iconPaths.select} onclick={() => selectRecordings([selectIds[0], selectIds[2]])} />{/if}
    </div>
    <div class="cells">{#each selectCards as data, idx}{@render cell({ caption: idx === 1 ? ["Not selected", "Не выбрана"] : ["Selected", "Выбрана"], data })}{/each}</div>
  </section>

  <section>
    <h2>{text("Trash", "Корзина")}</h2>
    <p class="hint">{text("Swipe right: restore. Swipe left: delete permanently (asks first).", "Свайп вправо: восстановить. Свайп влево: удалить навсегда (с вопросом).")}</p>
    <div class="cells">
      <div class="cell"><p class="caption">{text("Recording in Trash", "Запись в корзине")}</p>
        <RecordingCard data={trashCard} {view} {russian} trashable={false} primary={{ label: text("Restore recording", "Восстановить запись"), path: iconPaths.undo, run: note("restore") }}
          swipeRight={[{ label: text("Restore recording", "Восстановить запись"), path: iconPaths.restore, tone: "primary", fullSwipe: true, run: note("restore") }]}
          swipeLeft={[{ label: text("Delete permanently", "Удалить навсегда"), path: iconPaths.deleteForever, tone: "danger", fullSwipe: true, run: note("delete") }]} /></div>
      <div class="cell"><p class="caption">{text("Downloaded file in Trash", "Скачанный файл в корзине")}</p>
        <RecordingCard data={trashFile} fileFacts="12 МБ · 128 kbps" {view} {russian} trashable={false} primary={{ label: text("Restore file", "Восстановить файл"), path: iconPaths.undo, run: note("restore file") }}
          swipeRight={[{ label: text("Restore file", "Восстановить файл"), path: iconPaths.restore, tone: "primary", fullSwipe: true, run: note("restore file") }]}
          swipeLeft={[{ label: text("Delete permanently", "Удалить навсегда"), path: iconPaths.deleteForever, tone: "danger", fullSwipe: true, run: note("delete file") }]}>
          {#snippet footer()}<span>{text("Downloaded audio", "Скачанное аудио")}</span>{/snippet}
        </RecordingCard></div>
    </div>
  </section>

  <section>
    <h2>{text("Stacks (playlists, authors, channels)", "Стопки (плейлисты, авторы, каналы)")}</h2>
    <div class="cells">
      {#each stackCells as item}
        <div class="cell"><p class="caption">{text(...item.caption)}</p>
          <CollectionStack count={item.count} countLabel={text(`${item.count} recordings`, `Записей: ${item.count}`)} ontoggle={item.toggle ? note(`toggle ${item.data.title}`) : undefined}>
            <RecordingCard data={item.data} {view} {russian} primary={play(item.data.title)} transfer={item.data.sourceUrl ? transfers.get(item.data.sourceUrl) : undefined} />
          </CollectionStack></div>
      {/each}
      <div class="cell wide"><p class="caption">{text("Open: flat, its recordings follow on one panel (press the count)", "Развёрнута: плоская, записи идут ниже на одной панели (нажмите счётчик)")}</p>
        <div class="open-group" class:open={openStack}>
          <CollectionStack count={stackMembers.length} open={openStack} countLabel={openStack ? text("Collapse", "Свернуть") : text("Show", "Показать")} ontoggle={() => openStack = !openStack}>
            <RecordingCard data={card("Открываемый плейлист", { duration: 5400, listenedSeconds: 2000 })} {view} {russian} primary={play("open")} />
          </CollectionStack>
          {#if openStack}<div class="members" transition:expand>{#each stackMembers as data}<RecordingCard {data} {view} {russian} primary={play(data.title)} onqueue={queue(data.title)} />{/each}</div>{/if}
        </div></div>
    </div>
  </section>

  <section>
    <h2>{text("Loading and waiting", "Загрузка и ожидание")}</h2>
    <p class="hint">{text("The real indicators of the application. One spinner style (the accent ring) in two sizes: 16 px in a line or a button, 28 px in an empty area. A status line shows its spinner after 300 ms, so a fast operation does not blink; its place is kept, so nothing moves. With reduced motion the ring stands still.", "Настоящие индикаторы приложения. Один стиль (кольцо цвета акцента) двух размеров: 16 px в строке или кнопке, 28 px на пустом месте. Строка статуса показывает крутилку через 300 мс, поэтому быстрая операция не мигает; место под неё оставлено, поэтому ничего не сдвигается. При «уменьшить движение» кольцо стоит.")}</p>
    <div class="row">
      <SegmentedControl label={text("Busy button", "Кнопка с ожиданием")} value={busyDemo ? "busy" : "idle"} onchange={value => busyDemo = value === "busy"} options={[{ value: "idle", label: text("Idle", "Ждёт") }, { value: "busy", label: text("Busy", "Работает") }]} />
    </div>
    <div class="icons">
      <div class="icon-cell"><span class="status-line"><InlineSpinner label={text("Loading materials…", "Загрузка материалов…")} /><span>{text("Loading materials…", "Загрузка материалов…")}</span></span><span><b>{text("In progress: status line", "Идёт: строка статуса")}</b><small>{text("Player, Editor, queue, exchange", "Плеер, редактор, очередь, обмен")}</small></span></div>
      <div class="icon-cell"><BusyButton busy={busyDemo} label={text("Finding comments…", "Поиск комментариев…")}><UiButton size="medium" label={text("Find comments", "Найти комментарии")} text={text("Find comments", "Найти комментарии")} path={iconPaths.search} disabled={busyDemo} onclick={() => busyDemo = true} /></BusyButton><span><b>{text("In progress: button", "Идёт: кнопка")}</b><small>{text("Keeps its size; the label is hidden", "Размер тот же, подпись скрыта")}</small></span></div>
      <div class="icon-cell"><span class="loading-area"><UiLoading label={text("Loading cover", "Загрузка обложки")} /></span><span><b>{text("In progress: empty area", "Идёт: пустое место")}</b><small>{text("Cover, player start, lists", "Обложка, запуск плеера, списки")}</small></span></div>
      <div class="icon-cell"><TransferIcon transfer={{ state: "downloading", percent: 37 }} {russian} size={20} /><span><b>{text("With a percent", "С процентом")}</b><small>{transferLabel({ state: "downloading", percent: 37 }, russian)}</small></span></div>
      <div class="icon-cell"><TransferIcon transfer={{ state: "downloading" }} {russian} size={20} /><span><b>{text("Percent not known", "Процент неизвестен")}</b><small>{transferLabel({ state: "downloading" }, russian)}</small></span></div>
      <div class="icon-cell"><span class="progress-sample"><progress max="100" value="37"></progress><progress></progress></span><span><b>{text("Progress bar", "Полоса прогресса")}</b><small>{text("Downloads and playlists: 4 px; an unknown share moves", "Загрузки и плейлисты: 4 px; неизвестная доля движется")}</small></span></div>
<div class="icon-cell"><span class="empty-line">{text("No saved comments", "Нет сохранённых комментариев")}</span><span><b>{text("Empty", "Пусто")}</b><small>{text("Plain muted text inside the tab", "Простой приглушённый текст во вкладке")}</small></span></div>
      <div class="icon-cell"><TransferIcon transfer={{ state: "failed" }} {russian} size={20} /><span><b>{text("Stopped, with Retry", "Сбой, с повтором")}</b><small>{text("Floating notice with Retry; on a card the red triangle downloads again", "Всплывающее уведомление с «Повторить»; на карточке красный треугольник качает снова")}</small></span></div>
    </div>
    <p class="hint">{text("After 8 seconds the Player status line adds \"Taking longer than usual\" and, where possible, Retry or Cancel; without a network it says \"No network\" and repeats the action when the network returns. While a recording opens, the cover place shows a calm placeholder and only the status line spins.", "Через 8 секунд строка статуса плеера добавляет «Дольше обычного» и, где можно, «Повторить» или «Отмена»; без сети пишет «Нет сети» и повторяет действие, когда сеть появится. Пока запись открывается, на месте обложки спокойная заглушка, крутится только строка статуса.")}</p>
  </section>

  <section>
    <h2>{text("Queue and mini player", "Очередь и мини-плеер")}</h2>
    <p class="hint">{text("Queue rows: a history icon for earlier entries (not a check), \"Now\" and the position. The mini player is at the bottom of the page; its tools show only when the panel is 560 px or wider.", "Строки очереди: значок истории у прошлых (не галочка), «Сейчас» и номер. Мини-плеер внизу страницы; его инструменты видны, только когда панель шире 560 px.")}</p>
    <div class="row">
      <SegmentedControl label={text("Current queue entry", "Текущая запись очереди")} value={queuePaused ? "paused" : "playing"} onchange={value => queuePaused = value === "paused"} options={[{ value: "playing", label: text("Plays", "Играет") }, { value: "paused", label: text("Paused", "Пауза") }]} />
      <UiButton size="medium" label={text("Next recording", "Следующая запись")} text={text("Next recording", "Следующая запись")} path={iconPaths.next} onclick={() => queueCurrent = queueCurrent % queueIds.length + 1} />
      <SegmentedControl label={text("Mini player state", "Состояние мини-плеера")} value={miniState} onchange={value => miniState = value} options={[{ value: "ready", label: text("Ready", "Готов") }, { value: "loading", label: text("Loading", "Загрузка") }]} />
    </div>
    <div class="queue-box">
      <PlaybackQueueSheet docked queue={galleryQueue} current={queueData.get(`q-${queueCurrent}`)} paused={queuePaused} {russian} editing disabled={false}
        describe={id => queueData.get(id) ?? card(id)} onplay={id => note(`queue play ${id ?? "current"}`)()} onedit={async edit => { queueIds = editPlaybackQueue(galleryQueue, edit)?.mediaIds ?? []; return true; }} onclose={note("queue close")} />
    </div>
  </section>
</main>
<MiniPlayer bind:height={miniHeight} {russian} playback={miniPlayback} title="Очередь, глава 2" trackTitle="Очередь, глава 2" hasRecording opening={false}
  status={text("Loading…", "Загрузка…")} canSeek time={125} seekPending={false}
  shown={["bookmark", "chapter"]} onseekto={seconds => note(`seek to ${seconds}`)()} onseek={seconds => note(`seek ${seconds}`)()} ontoggle={note("mini toggle")} onopen={note("mini open")} />

<style>
  .gallery { box-sizing: border-box; max-width: 1400px; margin: 0 auto; padding: var(--app-space-3) var(--app-space-3) var(--app-space-4); color: var(--karatala-color-text); font-size: var(--ui-font-normal); }
  .gallery-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--app-space-2) var(--app-space-4); align-items: end; margin-bottom: var(--app-space-3); }
  .gallery-head h1 { margin: 0 0 var(--app-space-1); font-size: var(--ui-font-title); }
  .tools { display: grid; justify-items: end; gap: var(--app-space-2); }
  .hint { margin: 0 0 var(--app-space-2); color: var(--karatala-color-muted); max-width: 80ch; }
  section { margin-block: var(--app-space-4); }
  h2 { margin: 0 0 var(--app-space-2); font-size: var(--ui-font-heading); }
  .cells { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: var(--app-space-4) var(--app-space-3); align-items: start; }
  .cell { min-width: 0; }
  .cell.wide { grid-column: 1 / -1; max-width: 640px; }
  .caption { margin: 0 0 var(--app-space-2); color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .icons { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: var(--app-space-2); }
  .icon-cell { display: flex; align-items: center; gap: var(--app-space-2); padding: var(--app-space-2) var(--app-space-2); border-radius: var(--app-radius-panel); background: var(--karatala-color-surface); }
  .icon-cell span { display: grid; gap: var(--app-space-half); min-width: 0; }
  .icon-cell small { color: var(--karatala-color-muted); }
  .row { display: flex; flex-wrap: wrap; gap: var(--app-space-2); margin-bottom: var(--app-space-2); }
  .open-group.open { padding: var(--app-space-2); border-radius: var(--app-radius-panel); background: color-mix(in srgb, var(--karatala-color-background) 60%, var(--karatala-color-surface)); }
  .members { display: grid; gap: var(--app-space-2); margin-top: var(--app-space-2); }
  .details-samples { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 420px)); gap: var(--app-space-3); }
  .queue-box { display: flex; height: 380px; max-width: 480px; }
  .icon-cell .status-line { display: inline-flex; align-items: center; gap: var(--app-space-1); min-width: 150px; color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .scale-rows { display: grid; gap: var(--app-space-3); }
  .scale-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--app-space-2); }
  .scale-name { min-width: 80px; color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .text-caption { font-size: var(--ui-font-small); }
  .text-main { font-size: var(--ui-font-normal); }
  .text-heading { font-size: var(--ui-font-heading); }
  .text-title { font-size: var(--ui-font-title); }
  .text-strong { font-size: var(--ui-font-normal); font-weight: 600; }
  .scale-row :global(.scale-list-row) { min-width: 200px; padding-inline: var(--app-space-2); background: var(--karatala-color-surface); }
  .scale-row :global(.scale-list-row:hover:where([data-ui-hover="true"] *)) { background: color-mix(in srgb, var(--karatala-color-text) 7%, var(--karatala-color-surface)); }
  .scale-row :global(.scale-list-row small) { display: block; color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .space-sample { display: inline-flex; align-items: center; gap: var(--app-space-1); font-size: var(--ui-font-small); }
  .space-sample i { display: block; height: var(--karatala-icon-medium); background: var(--karatala-color-accent); }
  .corner-sample { display: grid; place-items: center; width: var(--karatala-row-double); height: var(--karatala-row-double); font-size: var(--ui-font-small); background: var(--karatala-color-surface); }
  .corner-sample.control { border-radius: var(--app-radius-control); }
  .corner-sample.panel { border-radius: var(--app-radius-panel); }
  .corner-sample.round { border-radius: 50%; }
  .icon-cell .progress-sample { display: flex; flex-direction: column; gap: var(--app-space-2); width: 64px; flex: none; }
  .progress-sample progress { width: 100%; }
  .loading-area { display: block; width: 64px; height: var(--karatala-control-large); border-radius: var(--app-radius-control); background: var(--karatala-color-background); }
  .loading-area :global(.ui-loading) { min-height: 0; }
  .empty-line { min-width: 150px; color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .queue-box > :global(*) { flex: 1; }
  .layout-uses { margin: 0; padding-inline-start: var(--app-space-4); display: grid; gap: var(--app-space-1); color: var(--karatala-color-muted); font-size: var(--ui-font-normal); }
  .layout-uses b { color: var(--karatala-color-text); font-weight: 600; }
</style>
