<script lang="ts">
  // Development demo of card looks (open /?demo=cards). Fake data only; nothing is saved and no action plays media.
  import UiButton from "@karatala/ui/UiButton.svelte";
  import UiTooltip from "@karatala/ui-rachana/UiTooltip.svelte";
  import RecordingCard from "./RecordingCard.svelte";
  import Icon from "./Icon.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { iconPaths } from "./icon-paths";
  import { localization } from "./localization";
  import { provideSharedUiHost } from "./ui-host";
  import { tooltipDelay } from "./tooltip-delay";
  import { clearRecordingSelection, recordingSelection, selectRecordings, setRecordingCardContext } from "./recording-selection";
  import type { LibraryView, RecordingCardData } from "./recording-card";

  provideSharedUiHost(() => $localization.language === "ru");
  const russian = $derived($localization.language === "ru");
  const text = (english: string, translation: string) => russian ? translation : english;
  let view = $state<LibraryView>("compact");
  let lastAction = $state("");
  const note = (name: string) => () => { lastAction = name; };
  setRecordingCardContext({ trash: id => note(`trash ${id}`)(), browse: url => note(`browser ${url}`)(), download: url => note(`download ${url}`)(), edit: id => note(`edit ${id}`)() });

  /** Simple generated artwork, so the page needs no network. */
  function cover(first: string, second: string, label: string) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${first}"/><stop offset="1" stop-color="${second}"/></linearGradient></defs><rect width="320" height="180" fill="url(#g)"/><text x="18" y="160" font-family="sans-serif" font-size="34" font-weight="700" fill="#fff" fill-opacity=".85">${label}</text></svg>`;
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  }
  const variants = [
    { id: "a", name: "A", title: ["Chosen (in the app)", "Выбрано (в приложении)"] },
    { id: "b", name: "B", title: ["Flat", "Плоская"] },
    { id: "c", name: "C", title: ["Raised", "Приподнятая"] },
    { id: "d", name: "D", title: ["Accent strip", "Цветная полоса"] },
  ] as const;
  const library: RecordingCardData = { mediaId: "demo-library", title: "Источник Вечного Наслаждения: Глава 3. Рождение Господа Кришны", cover: cover("#7a3b1d", "#d79a3c", "Глава 3"), listenedSeconds: 1460, duration: 2591, size: 41_200_000,
    resources: [{ kind: "bookmark", count: 3, recordId: "b1" }, { kind: "note", count: 1, recordId: "n1" }, { kind: "description", count: 1, recordId: "d1" }] };
  const visit: RecordingCardData = { mediaId: "demo-visit", title: "КАК ПРАВИЛЬНО РЕЗАТЬ БОЛГАРКОЙ ТАК, ЧТОБЫ НИКОГДА НЕ ЗАКУСИЛО?!", cover: cover("#1d4f7a", "#58b0d7", "YouTube"), video: true, listenedSeconds: 454, duration: 454, sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", resources: [] };
  const download: RecordingCardData = { mediaId: "demo-download", title: "СТРАХ И ТРУСОСТЬ - ОСНОВА БЕЗНРАВСТВЕННОСТИ | Лакшми Нараяна Дас | ВЕДЫ", cover: cover("#3d1d7a", "#a36be0", "Audio"), listenedSeconds: 0, duration: 3720, size: 59_800_000, resources: [{ kind: "subtitle", count: 2, recordId: "s1" }] };
  const trashed: RecordingCardData = { mediaId: "demo-trash", title: "На кухне: Mega Man | Top 'n Drop", cover: cover("#4a4a4a", "#8c8c8c", "Trash"), video: true, listenedSeconds: 120, duration: 655, resources: [] };
  const playlist: RecordingCardData = { title: "«Источник Вечного Наслаждения»", cover: cover("#7a1d3b", "#e06b8c", "12 глав"), listenedSeconds: 9800, resources: [] };
  const queueRows = [
    { title: "Предисловие.", cover: cover("#7a3b1d", "#d79a3c", "1"), position: "Now", now: true },
    { title: "Глава 1. Пришествие Господа Кришны", cover: cover("#1d7a4f", "#5fd7a0", "2"), position: "2", now: false },
    { title: "Глава 2. Молитвы полубогов Господу Кришне, пребывающему во чреве матери", cover: cover("#1d4f7a", "#58b0d7", "3"), position: "3", now: false },
  ];
  const authors = [{ name: "Бхакти Судхир Госвами", count: 24, duration: "31:04:12" }, { name: "Лакшми Нараяна Дас", count: 7, duration: "6:12:40" }, { name: "", count: 112, duration: "88:41:05" }];
  const selectionIds = ["demo-select-1", "demo-select-2", "demo-select-3"];
  const selectionCards: RecordingCardData[] = selectionIds.map((mediaId, idx) => ({ mediaId, title: [`Лекция ${idx + 1}. О природе души`, `Лекция ${idx + 4}. Карма и дхарма`, `Лекция ${idx + 7}. Преданное служение`][idx], cover: cover(["#7a3b1d", "#1d7a4f", "#3d1d7a"][idx], ["#d79a3c", "#5fd7a0", "#a36be0"][idx], `#${idx + 1}`), listenedSeconds: 600, duration: 3100 + idx * 400, resources: [] }));
  const play = (name: string) => ({ label: text("Play recording", "Слушать запись"), path: iconPaths.play, run: note(`play ${name}`) });
  const queue = (name: string) => (afterCurrent: boolean) => note(`${afterCurrent ? "play next" : "add to queue"} ${name}`)();
</script>

<UiTooltip delayMs={$tooltipDelay} touchButtonHints />
<main class="demo">
  <header class="demo-head">
    <div>
      <h1>{text("Card variants", "Варианты карточек")}</h1>
      <p>{text("Pick one letter per row and tell me, for example: “recording C, playlist B”. Hold a card (or right click) to enter selection mode. Drag a card left or right to see its swipe actions.", "Выберите букву в каждой строке и напишите, например: «запись C, плейлист B». Удерживайте карточку (или правый клик), чтобы войти в режим выбора. Потяните карточку влево или вправо, чтобы увидеть действия свайпа.")}</p>
    </div>
    <div class="demo-tools">
      <SegmentedControl label={text("Card layout", "Вид карточек")} value={view} onchange={value => view = value} options={[{ value: "compact", label: text("Cards", "Карточки") }, { value: "covers", label: text("Large covers", "Обложки") }, { value: "text", label: text("Compact rows", "Строки") }]} />
      <span class="last-action" role="status">{lastAction ? text("Action: ", "Действие: ") + lastAction : ""}</span>
    </div>
  </header>

  {#snippet variantHeads()}
    {#each variants as variant}<div class="variant-head"><b>{variant.name}</b> {text(variant.title[0], variant.title[1])}</div>{/each}
  {/snippet}

  <section class="kind">
    <h2>{text("Library recording (downloaded, with materials)", "Запись библиотеки (скачана, с материалами)")}</h2>
    <p class="hint">{text("Swipe left: Trash · Swipe right: add to queue", "Свайп влево: в корзину · вправо: в очередь")}</p>
    <div class="variants">{@render variantHeads()}
      {#each variants as variant}<div class="variant v-{variant.id}"><RecordingCard data={library} {view} {russian} primary={play("library")} onqueue={queue("library")} ontrash={note("trash library")} share={{ label: text("Share", "Поделиться"), path: iconPaths.share, run: note("share") }} /></div>{/each}
    </div>
  </section>

  <section class="kind">
    <h2>{text("History: Browser visit, not downloaded", "История: просмотр в браузере, не скачано")}</h2>
    <p class="hint">{text("The menu offers Download, Edit and Open in Browser like a normal recording.", "Меню предлагает Скачать, Редактировать и Открыть в браузере, как у обычной записи.")}</p>
    <div class="variants">{@render variantHeads()}
      {#each variants as variant}<div class="variant v-{variant.id}"><RecordingCard data={visit} {view} {russian} primary={play("visit")} onqueue={queue("visit")} ontrash={note("hide visit")}>{#snippet subtitle()}<small class="sub"><Icon name="globe" size={12} /> {text("Browser · 2 days ago · not downloaded", "Браузер · 2 дня назад · не скачано")}</small>{/snippet}</RecordingCard></div>{/each}
    </div>
  </section>

  <section class="kind">
    <h2>{text("Downloads", "Загрузки")}</h2>
    <div class="variants">{@render variantHeads()}
      {#each variants as variant}<div class="variant v-{variant.id}"><RecordingCard data={download} {view} {russian} primary={play("download")} onqueue={queue("download")} ontrash={note("trash download")} fileFacts={text("105 MB · 128 kbps", "105 МБ · 128 кбит/с")} /></div>{/each}
    </div>
  </section>

  <section class="kind">
    <h2>{text("Trash", "Корзина")}</h2>
    <p class="hint">{text("Swipe left: delete permanently (asks first) · Swipe right: restore", "Свайп влево: удалить навсегда (с подтверждением) · вправо: восстановить")}</p>
    <div class="variants">{@render variantHeads()}
      {#each variants as variant}<div class="variant v-{variant.id} trash"><RecordingCard data={trashed} {view} {russian} trashable={false}
        swipeRight={[{ label: text("Restore recording", "Восстановить запись"), path: iconPaths.restore, tone: "primary", fullSwipe: true, run: note("restore") }]}
        swipeLeft={[{ label: text("Delete permanently", "Удалить навсегда"), path: iconPaths.deleteForever, tone: "danger", fullSwipe: true, run: note("delete permanently") }]}
        menuActions={[{ label: text("Restore", "Восстановить"), path: iconPaths.restore, run: note("restore") }, { label: text("Delete permanently", "Удалить навсегда"), path: iconPaths.deleteForever, run: note("delete permanently") }]}>{#snippet footer()}{text("In Trash since Dec 14", "В корзине с 14 дек")}{/snippet}</RecordingCard></div>{/each}
    </div>
  </section>

  <section class="kind">
    <h2>{text("Playlist / album (stack)", "Плейлист / альбом (стопка)")}</h2>
    <p class="hint">{text("A is the Count style, C is the Fan style. Choose one in Settings, General, Collection cards.", "A - вид «Счётчик», C - вид «Веер». Выбор: Настройки, Общие, Карточки коллекций.")}</p>
    <div class="variants">{@render variantHeads()}
      {#each variants as variant}<div class="variant stack-{variant.id}"><div class="stack"><RecordingCard data={playlist} {view} {russian} primary={{ label: text("Resume playlist", "Продолжить плейлист"), path: iconPaths.play, run: note("resume playlist") }} onqueue={queue("playlist")} menuActions={[{ label: text("Open playlist", "Открыть плейлист"), path: iconPaths.playlist, run: note("open playlist") }]}>{#snippet subtitle()}<small class="sub">{text("12 recordings · last played: Chapter 3", "12 записей · последняя: Глава 3")}</small>{/snippet}</RecordingCard>{#if variant.id === "d" || variant.id === "a"}<span class="stack-count">12</span>{/if}</div></div>{/each}
    </div>
  </section>

  <section class="kind">
    <h2>{text("Author", "Автор")}</h2>
    <div class="variants">{@render variantHeads()}
      {#each variants as variant}
        <ul class="variant authors author-{variant.id}">
          {#each authors as author}
            <li><button type="button" class="author-row" class:unknown={!author.name} onclick={note(`open author ${author.name || "-"}`)}>
              <span class="avatar">{#if (variant.id === "c" || variant.id === "a") && author.name}{author.name.split(" ").map(part => part[0]).slice(0, 2).join("")}{:else}<Icon name="account" size={20} />{/if}</span>
              <span class="author-copy"><span class="name">{author.name || text("Without author", "Без автора")}</span><small>{variant.id === "a" ? "" : `${author.count} ${text("recordings", "записей")} · `}{author.duration}</small></span>
              {#if variant.id === "d" || variant.id === "a"}<span class="author-count">{author.count}</span>{/if}
            </button></li>
          {/each}
        </ul>
      {/each}
    </div>
  </section>

  <section class="kind">
    <h2>{text("Playback queue row", "Строка очереди")}</h2>
    <div class="variants">{@render variantHeads()}
      {#each variants as variant}
        <div class="variant queue queue-{variant.id}">
          {#each queueRows as row}
            <div class="queue-row" class:now={row.now}>
              <img class="queue-cover" src={row.cover} alt="" />
              <span class="queue-title">{row.title}</span>
              <span class="queue-position">{row.now ? text("Now", "Сейчас") : row.position}</span>
            </div>
          {/each}
        </div>
      {/each}
    </div>
  </section>

  <section class="kind">
    <h2>{text("Selection mode", "Режим выбора")}</h2>
    <p class="hint">{text("Hold a card or use the button. The second card is not selected.", "Удерживайте карточку или нажмите кнопку. Вторая карточка не выбрана.")}</p>
    <div class="selection-tools">
      {#if $recordingSelection.active}<UiButton size="medium" label={text("End selection", "Завершить выбор")} text={text("End selection", "Завершить выбор")} path={iconPaths.close} onclick={clearRecordingSelection} />
      {:else}<UiButton size="medium" label={text("Show selection", "Показать выбор")} text={text("Show selection", "Показать выбор")} path={iconPaths.select} onclick={() => selectRecordings([selectionIds[0], selectionIds[2]])} />{/if}
    </div>
    <div class="variants">{@render variantHeads()}
      {#each variants as variant}
        <div class="variant select-{variant.id} column">
          {#each selectionCards as data (data.mediaId)}<RecordingCard {data} {view} {russian} primary={play(data.mediaId ?? "")} onqueue={queue(data.mediaId ?? "")} />{/each}
        </div>
      {/each}
    </div>
  </section>
</main>

<style>
  .demo { box-sizing: border-box; max-width: 1400px; margin: 0 auto; padding: var(--app-space-3) var(--app-space-3) var(--app-space-4); color: var(--karatala-color-text); font-size: var(--ui-font-normal); }
  .demo-head { display: flex; flex-wrap: wrap; justify-content: space-between; gap: var(--app-space-2) var(--app-space-4); align-items: end; margin-bottom: var(--app-space-3); }
  .demo-head h1 { margin: 0 0 var(--app-space-1); font-size: var(--ui-font-title); }
  .demo-head p, .hint { margin: 0; color: var(--karatala-color-muted); max-width: 70ch; }
  .demo-tools { display: grid; justify-items: end; gap: var(--app-space-1); }
  .last-action { min-height: 1.4em; color: var(--karatala-color-focus); font-size: var(--ui-font-normal); }
  .kind { display: grid; gap: var(--app-space-2); margin-block: var(--app-space-4); }
  .kind h2 { margin: 0; font-size: var(--ui-font-heading); text-transform: uppercase; letter-spacing: .04em; color: var(--karatala-color-focus); }
  .variants { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--app-space-2) var(--app-space-3); align-items: start; }
  @media (max-width: 1100px) { .variants { grid-template-columns: repeat(2, minmax(0, 1fr)); } .variant-head { display: none; } }
  @media (max-width: 560px) { .variants { grid-template-columns: minmax(0, 1fr); } }
  .variant-head { color: var(--karatala-color-muted); font-size: var(--ui-font-normal); }
  .variant-head b { color: var(--karatala-color-text); font-size: var(--ui-font-heading); }
  .variant { min-width: 0; }
  .column { display: grid; gap: var(--app-space-2); }
  .sub { display: inline-flex; align-items: center; gap: var(--app-space-1); color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .selection-tools { display: flex; gap: var(--app-space-2); }

  /* B: flat, no card surface, rounded artwork, accent facts. */
  .v-b :global(.recording-card), .select-b :global(.recording-card) { background: transparent; padding: 4px 0; }
  .v-b :global(.artwork .recording-cover), .select-b :global(.artwork .recording-cover) { border-radius: 8px; overflow: hidden; }
  .v-b :global(.facts) { color: var(--karatala-color-focus); font-size: var(--ui-font-small); }
  .v-b :global(h3) { font-size: var(--ui-font-heading); }

  /* C: raised card with a soft outer shadow and fact chips. */
  .v-c :global(.recording-card), .select-c :global(.recording-card) { padding: var(--app-space-2); border-radius: var(--app-radius-panel); background: color-mix(in srgb, var(--karatala-color-text) 7%, var(--karatala-color-surface)); box-shadow: 0 6px 18px #000a; }
  .v-c :global(.artwork .recording-cover) { border-radius: 8px; overflow: hidden; }
  .v-c :global(.facts) { justify-self: start; padding: 1px var(--app-space-2); border-radius: var(--app-radius-panel); background: color-mix(in srgb, var(--karatala-color-focus) 22%, transparent); color: var(--karatala-color-text); font-size: var(--ui-font-small); }
  .v-c :global(h3) { font-size: var(--ui-font-heading); }

  /* D: a colored strip at the start, square artwork, strong facts. */
  .v-d :global(.recording-card), .select-d :global(.recording-card) { padding-inline-start: 10px; background: linear-gradient(to right, var(--karatala-color-focus) 4px, var(--karatala-color-surface) 4px); }
  .v-d :global(.card-overview:not(.title-beside-cover)) { grid-template-columns: 56px minmax(0, 1fr) auto; }
  .v-d :global(.artwork::before) { aspect-ratio: 1; }
  .v-d :global(.artwork .recording-cover) { border-radius: 50%; overflow: hidden; }
  .v-d :global(.facts) { color: var(--karatala-color-text); font-size: var(--ui-font-normal); font-weight: 600; }
  .v-d.trash :global(.recording-card) { background: linear-gradient(to right, var(--ui-danger, #d05050) 4px, var(--karatala-color-surface) 4px); opacity: .8; }
  .v-b.trash :global(.recording-card), .v-c.trash :global(.recording-card) { opacity: .7; }

  /* Playlist stacks. */
  .stack { position: relative; isolation: isolate; }
  .stack::before, .stack::after { content: ""; position: absolute; z-index: -1; border-radius: var(--app-radius-control); pointer-events: none; }
  .stack-a .stack { padding: 0 var(--app-space-2) var(--app-space-2) 0; }
  .stack-a .stack::before { inset: 6px 0 0 6px; border-radius: var(--app-radius-panel); background: color-mix(in srgb, var(--karatala-color-focus) 30%, var(--karatala-color-background)); }
  .stack-a .stack::after { display: none; }
  .stack-b .stack { padding-inline-end: var(--app-space-2); }
  .stack-b .stack::before { inset: 10px 0 10px auto; width: 30px; background: color-mix(in srgb, var(--karatala-color-surface) 45%, var(--karatala-color-background)); }
  .stack-b .stack::after { inset: 5px 5px 5px auto; width: 30px; background: color-mix(in srgb, var(--karatala-color-surface) 72%, var(--karatala-color-background)); }
  .stack-c .stack { padding: var(--app-space-2); container-type: inline-size; }
  .stack-c .stack::before { inset: 6px; border-radius: var(--app-radius-panel); rotate: atan2(-10px, 100cqi); translate: -2px 2px; background: color-mix(in srgb, var(--karatala-color-focus) 28%, var(--karatala-color-background)); }
  .stack-c .stack::after { inset: 6px; border-radius: var(--app-radius-panel); rotate: atan2(7px, 100cqi); translate: 2px 3px; background: color-mix(in srgb, var(--karatala-color-focus) 55%, var(--karatala-color-background)); }
  .stack-d .stack { padding: 0 var(--app-space-3) var(--app-space-3) 0; }
  .stack-d .stack::before { inset: 12px 0 0 12px; background: color-mix(in srgb, var(--karatala-color-focus) 30%, var(--karatala-color-background)); }
  .stack-d .stack::after { inset: 6px; background: color-mix(in srgb, var(--karatala-color-focus) 55%, var(--karatala-color-background)); }
  .stack-count { position: absolute; inset-block-start: -6px; inset-inline-start: -6px; display: grid; place-items: center; min-width: 22px; height: 22px; padding: 0 var(--app-space-1); border-radius: var(--app-radius-panel); background: var(--karatala-color-focus); color: var(--karatala-color-background); font-size: var(--ui-font-small); font-weight: 600; }

  /* Authors. */
  .authors { display: grid; gap: var(--app-space-1); margin: 0; padding: 0; list-style: none; }
  .author-row { display: flex; align-items: center; gap: var(--app-space-2); width: 100%; min-height: 44px; padding: var(--app-space-2) var(--app-space-2); border: 0; border-radius: var(--app-radius-control); background: var(--karatala-color-surface); color: inherit; font: inherit; text-align: start; cursor: pointer; }
  .author-row.unknown .name { color: var(--karatala-color-muted); font-style: italic; }
  .avatar { display: grid; place-items: center; flex: 0 0 32px; height: 32px; border-radius: 50%; color: var(--karatala-color-focus); background: color-mix(in srgb, var(--karatala-color-focus) 14%, transparent); font-weight: 600; font-size: var(--ui-font-normal); }
  .author-copy { display: grid; gap: var(--app-space-half); min-width: 0; flex: 1; }
  .name { font-weight: 600; overflow-wrap: anywhere; }
  .authors small { font-size: var(--ui-font-small); color: var(--karatala-color-muted); font-variant-numeric: tabular-nums; }
  .author-a .author-row { min-height: 54px; padding: var(--app-space-2) var(--app-space-2); border-radius: var(--app-radius-panel); }
  .author-a .avatar { flex-basis: 38px; height: 38px; color: var(--karatala-color-background); background: var(--karatala-color-focus); }
  .author-a .unknown .avatar { color: var(--karatala-color-focus); background: color-mix(in srgb, var(--karatala-color-focus) 14%, transparent); }
  .author-b .author-row { background: transparent; padding-inline: var(--app-space-half); }
  .author-b .avatar { border-radius: var(--app-radius-control); }
  .author-c .author-row { padding: var(--app-space-2) var(--app-space-2); border-radius: var(--app-radius-panel); background: color-mix(in srgb, var(--karatala-color-text) 7%, var(--karatala-color-surface)); box-shadow: 0 4px 14px #0009; }
  .author-c .avatar { flex-basis: 38px; height: 38px; color: var(--karatala-color-background); background: var(--karatala-color-focus); }
  .author-d .author-row { background: linear-gradient(to right, var(--karatala-color-focus) 4px, var(--karatala-color-surface) 4px); padding-inline-start: var(--app-space-3); }
  .author-count { display: grid; place-items: center; min-width: 28px; height: 22px; padding: 0 var(--app-space-2); border-radius: var(--app-radius-panel); background: color-mix(in srgb, var(--karatala-color-focus) 24%, transparent); font-size: var(--ui-font-normal); font-weight: 600; }

  /* Queue rows. */
  .queue { display: grid; gap: var(--app-space-1); }
  .queue-row { display: flex; align-items: center; gap: var(--app-space-2); min-height: 40px; padding: var(--app-space-1); border-radius: var(--app-radius-control); background: var(--karatala-color-surface); }
  .queue-row.now { background: color-mix(in srgb, var(--karatala-color-focus) 25%, var(--karatala-color-surface)); }
  .queue-cover { flex: none; width: 56px; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 3px; }
  .queue-title { flex: 1; min-width: 0; font-size: var(--ui-font-normal); line-height: 1.3; overflow-wrap: anywhere; }
  .queue-position { flex: 0 0 44px; text-align: center; color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .queue-row.now .queue-position { color: var(--karatala-color-text); font-weight: 600; }
  .queue-a .queue-row { padding: var(--app-space-2); border-radius: var(--app-radius-panel); }
  .queue-a .queue-row.now { background: color-mix(in srgb, var(--karatala-color-focus) 35%, var(--karatala-color-surface)); box-shadow: 0 4px 14px #000a; }
  .queue-a .queue-cover { border-radius: 6px; }
  .queue-b .queue-row { background: transparent; }
  .queue-b .queue-row.now { background: transparent; color: var(--karatala-color-focus); }
  .queue-b .queue-cover { width: 40px; aspect-ratio: 1; border-radius: 6px; }
  .queue-c .queue-row { border-radius: var(--app-radius-panel); padding: var(--app-space-2); }
  .queue-c .queue-row.now { box-shadow: 0 4px 14px #000a; background: color-mix(in srgb, var(--karatala-color-focus) 35%, var(--karatala-color-surface)); }
  .queue-c .queue-position { order: -1; flex-basis: 22px; }
  .queue-d .queue-row { padding-inline-start: var(--app-space-2); background: linear-gradient(to right, transparent 4px, var(--karatala-color-surface) 4px); }
  .queue-d .queue-row.now { background: linear-gradient(to right, var(--karatala-color-focus) 4px, var(--karatala-color-surface) 4px); }
  .queue-d .queue-cover { width: 36px; aspect-ratio: 1; border-radius: 50%; }

  /* Selection looks. A is the current ring and check mark. */
  .select-b :global(.recording-card.selected) { background: color-mix(in srgb, var(--karatala-color-focus) 30%, transparent); outline-color: transparent; }
  .select-b :global(.selection-mark) { inset-inline: auto 6px; }
  .select-c :global(.recording-card.selecting:not(.selected)) { opacity: .45; }
  .select-c :global(.recording-card.selected) { outline-color: transparent; box-shadow: 0 0 0 2px var(--karatala-color-focus), 0 6px 18px #000a; }
  .select-d :global(.recording-card.selected) { outline-color: transparent; background: linear-gradient(to right, var(--karatala-color-focus) 8px, color-mix(in srgb, var(--karatala-color-focus) 12%, var(--karatala-color-surface)) 8px); }
  .select-d :global(.recording-card.selecting:not(.selected)) { background: linear-gradient(to right, color-mix(in srgb, var(--karatala-color-text) 20%, transparent) 4px, var(--karatala-color-surface) 4px); }
  .select-d :global(.selection-mark) { display: none; }
</style>
