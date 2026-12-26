<script lang="ts">
  // Development gallery of every card state (open /?demo=gallery in a development build). It uses the real card components with fake data; nothing is saved and nothing plays. main.ts does not load it in a production build.
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiTooltip from "@karatala/ui-rachana/UiTooltip.svelte";
  import RecordingCard from "./RecordingCard.svelte";
  import CollectionStack from "./CollectionStack.svelte";
  import TransferIcon from "./TransferIcon.svelte";
  import MiniPlayer from "./MiniPlayer.svelte";
  import PlaybackQueueSheet from "./PlaybackQueueSheet.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { iconPaths } from "./icon-paths";
  import { localization, setAppLanguage } from "./localization";
  import { provideSharedUiHost } from "./ui-host";
  import { tooltipDelay } from "./tooltip-delay";
  import { clearRecordingSelection, recordingSelection, selectRecordings, setRecordingCardContext } from "./recording-selection";
  import { transferLabel, type RecordingTransfer } from "./recording-transfer";
  import type { LibraryView, RecordingCardAction, RecordingCardData } from "./recording-card";
  import type { PlaybackState } from "./playback";
  import type { DownloadAvailability } from "./offline-downloads";

  provideSharedUiHost(() => $localization.language === "ru");
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  let view = $state<LibraryView>("compact");
  let lastAction = $state("");
  const note = (name: string) => () => { lastAction = name; };

  /** Fake web addresses: the card context gives each one its transfer state, so the cards take it the same way as in the app. */
  const transfers = new Map<string, RecordingTransfer>([
    ["https://example.org/downloading", { state: "downloading", percent: 37 }], ["https://example.org/downloading-unknown", { state: "downloading" }], ["https://example.org/queued", { state: "queued" }],
    ["https://example.org/caching", { state: "caching", percent: 45 }], ["https://example.org/failed", { state: "failed" }], ["https://example.org/saved", { state: "saved" }],
    ["https://example.org/cached", { state: "cached", percent: 100 }], ["https://example.org/stopped", { state: "stopped" }], ["https://example.org/online", { state: "online" }],
  ]);
  const openingId = "gallery-opening";
  setRecordingCardContext({ trash: id => note(`trash ${id}`)(), browse: url => note(`browser ${url}`)(), download: url => note(`download ${url}`)(), edit: id => note(`edit ${id}`)(),
    transfer: url => transfers.get(url), opening: id => id === openingId, markListened: (id, value) => note(`listened ${id} ${value}`)() });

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

  const iconStates: { transfer: RecordingTransfer; caption: [string, string]; onCard: boolean }[] = [
    { transfer: { state: "downloading", percent: 0 }, caption: ["Downloading, 0%", "Качается, 0%"], onCard: true },
    { transfer: { state: "downloading", percent: 37 }, caption: ["Downloading, 37%", "Качается, 37%"], onCard: true },
    { transfer: { state: "downloading", percent: 99 }, caption: ["Downloading, 99%", "Качается, 99%"], onCard: true },
    { transfer: { state: "downloading" }, caption: ["Downloading, percent not known (turning ring)", "Качается, процент неизвестен (кольцо крутится)"], onCard: true },
    { transfer: { state: "queued" }, caption: ["In the queue, waiting or paused (one look)", "В очереди, ждёт или на паузе (вид один)"], onCard: true },
    { transfer: { state: "caching", percent: 45 }, caption: ["Saving to the cache while it plays, 45%", "Сохраняется в кеш во время игры, 45%"], onCard: true },
    { transfer: { state: "cached", percent: 60 }, caption: ["Partly in the cache, 60%", "Частично в кеше, 60%"], onCard: false },
    { transfer: { state: "cached", percent: 100 }, caption: ["Fully in the cache", "Полностью в кеше"], onCard: false },
    { transfer: { state: "saved" }, caption: ["Saved in Downloads", "Скачано"], onCard: false },
    { transfer: { state: "failed" }, caption: ["Download failed", "Ошибка загрузки"], onCard: true },
    { transfer: { state: "stopped" }, caption: ["Download stopped (interrupted)", "Загрузка остановлена (прервана)"], onCard: false },
    { transfer: { state: "online" }, caption: ["Online only", "Только онлайн"], onCard: false },
  ];
  const transferCells: Cell[] = [
    { caption: ["Downloading 37%: ring with an arrow beside Play", "Качается 37%: кольцо со стрелкой у кнопки Play"], data: card("Лекция о терпении", { sourceUrl: "https://example.org/downloading" }) },
    { caption: ["Downloading, percent not known", "Качается, процент неизвестен"], data: card("Лекция о смирении", { sourceUrl: "https://example.org/downloading-unknown" }) },
    { caption: ["In the download queue (also paused)", "В очереди загрузок (и на паузе)"], data: card("Лекция о вере", { sourceUrl: "https://example.org/queued" }) },
    { caption: ["Saving to the cache, 45%", "Сохраняется в кеш, 45%"], data: card("Лекция о служении", { sourceUrl: "https://example.org/caching" }) },
    { caption: ["Download failed: red button downloads again", "Ошибка загрузки: красная кнопка качает снова"], data: card("Лекция о долге", { sourceUrl: "https://example.org/failed" }) },
    { caption: ["Saved: only the size, no icon", "Скачано: только размер, значка нет"], data: card("Лекция о знании", { sourceUrl: "https://example.org/saved", size: 41_200_000 }) },
    { caption: ["In the cache: no icon", "В кеше: значка нет"], data: card("Лекция о памяти", { sourceUrl: "https://example.org/cached" }) },
    { caption: ["Download stopped: no icon", "Загрузка остановлена: значка нет"], data: card("Лекция о покое", { sourceUrl: "https://example.org/stopped" }) },
    { caption: ["Online only: no icon", "Только онлайн: значка нет"], data: card("Лекция о дружбе", { sourceUrl: "https://example.org/online" }) },
    { caption: ["Local file: size, no icon", "Локальный файл: размер, значка нет"], data: card("Глава 1.m4a", { size: 300_000 }) },
    { caption: ["Opens now: spinner on Play", "Открывается: крутилка на Play"], data: { ...card("Лекция о пути"), mediaId: openingId } },
  ];
  const listenCells: Cell[] = [
    { caption: ["Not started", "Не начато"], data: card("Глава 2. Начало", { listenedSeconds: 0 }) },
    { caption: ["Under one minute heard: looks as not started", "Меньше минуты: выглядит как не начато"], data: card("Глава 3", { listenedSeconds: 40 }) },
    { caption: ["Started, 5 min", "Начато, 5 мин"], data: card("Глава 4", { listenedSeconds: 300 }) },
    { caption: ["Middle, 15 of 30 min", "Середина, 15 из 30 мин"], data: card("Глава 5", { listenedSeconds: 900 }) },
    { caption: ["Almost the end, 85%", "Почти конец, 85%"], data: card("Глава 6", { listenedSeconds: 1530 }) },
    { caption: ["Listened: 90% heard (check in the chip)", "Прослушано: 90% (галочка в плашке)"], data: card("Глава 7", { listenedSeconds: 1630 }) },
    { caption: ["Listened: played to the end on a device", "Прослушано: доиграно до конца"], data: card("Глава 8", { listenedSeconds: 200, completed: true }) },
    { caption: ["Marked as listened by hand", "Отмечено прослушанным вручную"], data: card("Глава 9", { listenedSeconds: 120, listenedMark: true }) },
    { caption: ["Marked as not listened by hand, though played to the end", "Отмечено непрослушанным, хотя доиграно"], data: card("Глава 10", { listenedSeconds: 1700, completed: true, listenedMark: false }) },
    { caption: ["Plays now: Pause button", "Играет сейчас: кнопка Пауза"], data: card("Глава 11", { listenedSeconds: 600 }), pause: true },
    { caption: ["Current, paused: the same Play as other cards", "Текущая на паузе: та же кнопка Play, как у других"], data: card("Глава 12", { listenedSeconds: 600 }) },
    { caption: ["Duration not known: no chip", "Длительность неизвестна: плашки нет"], data: card("Глава 13", { duration: undefined, listenedSeconds: 120 }) },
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
  const trashCard = card("Удалённая лекция", { listenedSeconds: 120 });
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
  const queueIds = ["q-1", "q-2", "q-3", "q-4", "q-5"];
  const queueData = new Map(queueIds.map((id, idx) => [id, card(`Очередь, глава ${idx + 1}`, { mediaId: id, cover: idx === 3 ? undefined : art[idx % art.length] })]));
  let queuePaused = $state(false);
  let miniState = $state<DownloadAvailability | "loading">("ready");
  let miniHeight = $state(0);
  const miniPlayback = $derived({ paused: true, loading: miniState === "loading", opening: false, duration: 1800, backward: 15, forward: 30 } as unknown as PlaybackState);
  const views: { value: LibraryView; label: [string, string] }[] = [{ value: "compact", label: ["Cards", "Карточки"] }, { value: "covers", label: ["Large covers", "Обложки"] }, { value: "text", label: ["Compact rows", "Строки"] }];
  const layoutCards = views.map(item => ({ caption: item.label, view: item.value, data: card("Лекция с материалами", { resources, listenedSeconds: 700, size: 52_000_000, sourceUrl: "https://example.org/downloading" }) }));
</script>

{#snippet cell(item: Cell, cardView: LibraryView = view)}
  <div class="cell"><p class="caption">{text(...item.caption)}</p>
    <RecordingCard data={item.data} view={cardView} {russian} query={item.query} primary={play(item.data.title, item.pause)} onqueue={queue(item.data.title)} />
  </div>
{/snippet}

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
      <span class="hint" role="status">{lastAction ? text("Action: ", "Действие: ") + lastAction : ""}</span>
    </div>
  </header>

  <section>
    <h2>{text("Transfer icon (Player status line)", "Значок передачи (строка статуса в плеере)")}</h2>
    <p class="hint">{text("The Player shows every state. A card shows only running work and an error; the others have no icon on a card.", "Плеер показывает все состояния. Карточка показывает только идущую работу и ошибку; у остальных на карточке значка нет.")}</p>
    <div class="icons">
      {#each iconStates as item}
        <div class="icon-cell"><TransferIcon transfer={item.transfer} {russian} size={28} /><span><b>{text(...item.caption)}</b><small>{transferLabel(item.transfer, russian)} · {item.onCard ? text("on a card too", "есть и на карточке") : text("not on a card", "на карточке нет")}</small></span></div>
      {/each}
    </div>
  </section>

  <section>
    <h2>{text("Recording and file state on a card", "Состояние записи и файла на карточке")}</h2>
    <div class="cells">{#each transferCells as item}{@render cell(item)}{/each}</div>
  </section>

  <section>
    <h2>{text("Listening progress", "Прогресс прослушивания")}</h2>
    <p class="hint">{text("A card has no progress bar: from one minute it shows \"~N min\", from 90% (or after the end, or by hand) a check in the duration chip.", "Полосы прогресса на карточке нет: с одной минуты видно «~N мин», с 90% (или после конца, или вручную) галочка в плашке длительности.")}</p>
    <div class="cells">{#each listenCells as item}{@render cell(item)}{/each}</div>
  </section>

  <section>
    <h2>{text("One card in the three layouts", "Одна карточка в трёх видах")}</h2>
    <div class="cells">{#each layoutCards as item}{@render cell(item, item.view)}{/each}</div>
  </section>

  <section>
    <h2>{text("Card looks", "Виды карточек")}</h2>
    <div class="cells">{#each lookCells as item}{@render cell(item)}{/each}</div>
  </section>

  <section>
    <h2>{text("Selection", "Выделение")}</h2>
    <p class="hint">{text("Selection dims the cards that are not selected on the whole page.", "Выбор затемняет невыбранные карточки на всей странице.")}</p>
    <div class="row">
      {#if $recordingSelection.active}<UiButton label={text("End selection", "Завершить выбор")} text={text("End selection", "Завершить выбор")} path={iconPaths.close} onclick={clearRecordingSelection} />
      {:else}<UiButton label={text("Show selection", "Показать выбор")} text={text("Show selection", "Показать выбор")} path={iconPaths.select} onclick={() => selectRecordings([selectIds[0], selectIds[2]])} />{/if}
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
          {#if openStack}<div class="members">{#each stackMembers as data}<RecordingCard {data} {view} {russian} primary={play(data.title)} onqueue={queue(data.title)} />{/each}</div>{/if}
        </div></div>
    </div>
  </section>

  <section>
    <h2>{text("Queue and mini player", "Очередь и мини-плеер")}</h2>
    <p class="hint">{text("Queue rows have no transfer icons: a check for earlier entries, \"Now\" and the position. The mini player is at the bottom of the page; its saved-state icon shows only from 720 px of width.", "В строках очереди нет значков передачи: галочка у прошлых, «Сейчас» и номер. Мини-плеер внизу страницы; значок сохранения в нём виден только от 720 px ширины.")}</p>
    <div class="row">
      <SegmentedControl label={text("Current queue entry", "Текущая запись очереди")} value={queuePaused ? "paused" : "playing"} onchange={value => queuePaused = value === "paused"} options={[{ value: "playing", label: text("Plays", "Играет") }, { value: "paused", label: text("Paused", "Пауза") }]} />
      <SegmentedControl label={text("Mini player state", "Состояние мини-плеера")} value={miniState} onchange={value => miniState = value} options={[{ value: "ready", label: text("Saved", "Скачано") }, { value: "pending", label: text("Downloads", "Качается") }, { value: "none", label: text("Online", "Онлайн") }, { value: "unknown", label: text("Not checked", "Не проверено") }, { value: "loading", label: text("Loading", "Загрузка") }]} />
    </div>
    <div class="queue-box">
      <PlaybackQueueSheet docked queue={{ id: "gallery", mediaIds: queueIds, idx: 1 }} current={queueData.get("q-2")} paused={queuePaused} {russian} editing={false} disabled={false}
        describe={id => queueData.get(id) ?? card(id)} onplay={id => note(`queue play ${id ?? "current"}`)()} onedit={async () => { note("queue edit")(); return false; }} onclose={note("queue close")} />
    </div>
  </section>
</main>
<MiniPlayer bind:height={miniHeight} bannerSpace={0} {russian} playback={miniPlayback} cover={art[1]} title="Очередь, глава 2" trackTitle="Очередь, глава 2" hasRecording opening={false}
  status={text("Loading…", "Загрузка…")} canSeek time={125} seekPending={false} queue={{ active: true, open: false }} availability={miniState === "loading" ? "unknown" : miniState}
  onseek={seconds => note(`seek ${seconds}`)()} ontoggle={note("mini toggle")} onopen={note("mini open")} onqueue={note("mini queue")} />

<style>
  .gallery { box-sizing: border-box; max-width: 1400px; margin: 0 auto; padding: 12px 12px 40px; color: var(--karatala-color-text); font-size: 13px; }
  .gallery-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px 16px; align-items: end; margin-bottom: 12px; }
  .gallery-head h1 { margin: 0 0 4px; font-size: 18px; }
  .tools { display: grid; justify-items: end; gap: 6px; }
  .hint { margin: 0 0 8px; color: var(--karatala-color-muted); max-width: 80ch; }
  section { margin-block: 24px; }
  h2 { margin: 0 0 6px; font-size: 15px; }
  .cells { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 16px 12px; align-items: start; }
  .cell { min-width: 0; }
  .cell.wide { grid-column: 1 / -1; max-width: 640px; }
  .caption { margin: 0 0 6px; color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .icons { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 8px; }
  .icon-cell { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 12px; background: var(--karatala-color-surface); }
  .icon-cell span { display: grid; gap: 2px; min-width: 0; }
  .icon-cell small { color: var(--karatala-color-muted); }
  .row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
  .open-group.open { padding: 8px; border-radius: 14px; background: color-mix(in srgb, var(--karatala-color-background) 60%, var(--karatala-color-surface)); }
  .members { display: grid; gap: 8px; margin-top: 8px; }
  .queue-box { display: flex; height: 380px; max-width: 480px; }
  .queue-box > :global(*) { flex: 1; }
</style>
