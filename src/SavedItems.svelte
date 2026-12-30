<script lang="ts">
  import { sortLibraryItems, type LibrarySort } from "./library-sort";
  import { loadMoreOnView } from "./load-more-on-view";
  import ErrorNotice from "./ErrorNotice.svelte";
  import BusyButton from "./BusyButton.svelte";
  import RecordingCard from "./RecordingCard.svelte";
  import { groupCovers, memberView } from "./group-covers";
  import PlaylistSummaryCard from "./PlaylistSummaryCard.svelte";
  import { recordingCards, recordingCardData, type LibraryView } from "./recording-card";
  import { groupPlaylistRows, libraryPlaylistIndex } from "./library-playlists";
  import { iconPaths } from "./icon-paths";
  import UiModalDialog from "@karatala/ui-rachana/UiModalDialog.svelte";
  import TextEditor from "./TextEditor.svelte";
  import UiCheckboxButton from "@karatala/ui-rachana/UiCheckboxButton.svelte";
  import UiSelect from "@karatala/ui-rachana/UiSelect.svelte";
  import { Capacitor } from "@capacitor/core";
  import { androidData } from "./android-data";
  import { exportSelected, selectionFormats, type SelectedExport, type SelectionFormat } from "./selected-export";
  import { recordingShare } from "./recording-share";
  import { copySourceLink } from "./source-clipboard";
  import UiButton from "@karatala/ui/UiButton.svelte";
  import Icon from "./Icon.svelte";
  import SegmentedFilter from "./SegmentedFilter.svelte";
  import type { Library } from "./data/model";
  import { formatTime } from "./playback";
  import { highlightedExcerpt, savedItemGroups, savedKinds, savedResourceCounts, type SavedKind, type SavedGroup } from "./saved-items";
  import type { PlaybackState } from "./playback";
  import { playbackCardAction } from "./playback-target";

  let { sort = "default", library, currentMediaId, onopen, onread, onedit, ontrash, onqueue, onopenplaylist, onplayplaylist, playback, query = "", searching = false, view = "compact", russian }: {
    library: Library; currentMediaId: string | null; onopen: (mediaId: string, time?: number) => void | Promise<void>; onread?: (mediaId: string, recordId?: string) => void | Promise<void>;
    onedit?: (mediaId: string) => void | Promise<void>; ontrash?: (mediaId: string) => void | Promise<void>; onqueue?: (mediaIds: string[], afterCurrent: boolean) => Promise<unknown>;
    onopenplaylist: (id: string) => void | Promise<void>; onplayplaylist: (playlistId: string, mediaId: string) => void | Promise<void>;
    playback?: PlaybackState; sort?: LibrarySort; query?: string; searching?: boolean; view?: LibraryView; russian: boolean;
  } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let shareDraft = $state.raw<ReturnType<typeof recordingShare> | null>(null);
  let shareFailure = $state("");
  let sharing = $state(false);
  const canSystemShare = typeof navigator.share === "function";
  let selected = $state<SavedKind[]>([...savedKinds]);
  let itemLimits = $state<Record<string, number>>({});
  let groupLimit = $state(40);
  let busy = $state("");
  let failure = $state("");
  let failedTrashId = $state("");
  let selecting = $state(false), toolbarWidth = $state(0);
  // Filter tabs are medium (26 px) and small (22 px) only when the row has no room for medium tabs.
  const filterSize = $derived(toolbarWidth > 0 && Math.floor((toolbarWidth - 66) / 9) < 26 ? "small" : "medium");
  let selectedIds = $state<string[]>([]);
  let exportDraft = $state.raw<{ library: Library; ids: string[]; format: SelectionFormat; file: SelectedExport } | null>(null);
  const exportIds = $derived(selectedIds.filter(id => library.records.some(record => record.id === id)));
  const labels = $derived({ bookmark: text("Bookmarks", "Закладки"), note: text("Notes", "Заметки"), description: text("Descriptions", "Описания"), subtitle: text("Subtitles", "Субтитры"), comment: text("Comments", "Комментарии"), chapter: text("Chapters", "Главы") });
  const icons = { bookmark: "bookmark", note: "note", description: "description", subtitle: "subtitles", comment: "comment", chapter: "chapter" } as const;
  const { memberships, played } = $derived(libraryPlaylistIndex(library));
  const groups = $derived(savedItemGroups(library, selected, query).map(group => ({
    kind: "recording" as const, key: `media:${group.mediaId}`, group, title: group.title, updatedAt: group.updatedAt, listenedSeconds: group.listenedSeconds,
    playedAt: played.get(group.mediaId), materialCount: Object.values(savedResourceCounts(group.items)).reduce((count, amount) => count + amount, 0)
  })));
  const grouped = $derived(!selecting && !query.trim() && selected.length === savedKinds.length
    ? groupPlaylistRows(groups, memberships, row => row.group.mediaId) : groups);
  const rows = $derived(sortLibraryItems(grouped, sort, row => row.title, russian, row => ({ updated: row.updatedAt, played: row.playedAt, listened: row.listenedSeconds, materials: row.materialCount })));
  const cards = $derived(recordingCards(library));
  const itemCount = $derived(groups.reduce((total, group) => total + group.materialCount, 0));
  const visibleItems = (mediaId: string) => itemLimits[mediaId] ?? (query.trim() || selecting ? 20 : 2);
  const matchedItems = (group: SavedGroup) => {
    if (selecting) return group.items;
    if (query.trim()) return group.items.filter(item => item.matches?.length);
    return selected.length < savedKinds.length ? group.items : [];
  };
  const trashRetry = $derived.by(() => { const target = failedTrashId; return target ? { label: text("Retry", "Повторить"), run: () => trash(target, true) } : undefined; });
  let previousQuery = "";
  $effect(() => { if (query !== previousQuery) { previousQuery = query; itemLimits = {}; groupLimit = 40; } });
  $effect(() => {
    if (!searching) {
      selected = [...savedKinds];
      selecting = false;
      selectedIds = [];
    }
  });

  async function action(id: string, operation: () => void | Promise<void>) {
    if (busy) return;
    busy = id; failure = ""; failedTrashId = "";
    try { await operation(); }
    catch (error) { failure = error instanceof Error && error.message.includes(" / ") ? error.message.split(" / ")[russian ? 1 : 0] : id === "export" ? text("Cannot save or copy the export. Check free space and file access, or copy the preview text manually. Text-file saving on Android requires the updated APK.", "Не удалось сохранить или скопировать экспорт. Проверьте свободное место и доступ к файлам либо скопируйте текст предпросмотра вручную. Для сохранения текстовых файлов на Android нужен обновлённый APK.") : text("Cannot open this recording. Open its file or link in the player, then try again.", "Не удалось открыть запись. Откройте её файл или ссылку в плеере и повторите попытку."); }
    finally { busy = ""; }
  }
  async function trash(mediaId: string, retry = false) {
    if (busy || !ontrash) return;
    busy = mediaId; failure = "";
    try { await ontrash(mediaId); failedTrashId = ""; }
    catch (error) { failedTrashId = mediaId; failure = text("Cannot move this recording to Trash.", "Не удалось переместить запись в корзину."); if (retry) throw error; }
    finally { busy = ""; }
  }
  function share(mediaId: string) {
    shareFailure = "";
    shareDraft = recordingShare(library, mediaId);
  }
  export async function shareRecording(mediaId: string) { await action(mediaId, () => share(mediaId)); }
  function closeShare() { shareDraft = null; shareFailure = ""; }
  async function copyShare(linkOnly: boolean) {
    const draft = shareDraft;
    const contents = linkOnly ? draft?.videoUrl : draft?.text;
    if (!draft || !contents || sharing) return;
    shareFailure = ""; sharing = true;
    try {
      if (linkOnly) await copySourceLink(contents);
      else await navigator.clipboard.writeText(contents);
      if (shareDraft === draft) closeShare();
    } catch { if (shareDraft === draft) shareFailure = text("Cannot copy. Select what you need in the preview and copy it manually.", "Не удалось скопировать. Выделите нужное в предпросмотре и скопируйте вручную."); }
    finally { sharing = false; }
  }
  async function systemShare() {
    const draft = shareDraft;
    if (!draft || sharing) return;
    shareFailure = ""; sharing = true;
    try {
      await navigator.share({ title: draft.title, text: draft.text });
      if (shareDraft === draft) closeShare();
    } catch (error) {
      if (shareDraft === draft && !(error instanceof Error && error.name === "AbortError")) shareFailure = text("Cannot open system sharing.", "Не удалось открыть системное меню доступа.");
    } finally { sharing = false; }
  }
  const read = (mediaId: string, recordId?: string) => onread ? onread(mediaId, recordId) : onopen(mediaId);
  async function prepareExport() {
    const snapshot = $state.snapshot(library);
    const ids = [...exportIds];
    exportDraft = { library: snapshot, ids, format: "json", file: await exportSelected(snapshot, ids, "json") };
  }
  async function exportFormat(format: SelectionFormat) {
    const draft = exportDraft;
    if (!draft) return;
    const file = await exportSelected(draft.library, draft.ids, format);
    if (exportDraft === draft) exportDraft = { ...draft, format, file };
  }
  async function saveExport() {
    const file = exportDraft!.file;
    if (Capacitor.getPlatform() === "android") {
      if (file.mime === "application/json") await androidData.saveArchive({ archive: file.text, filename: file.filename });
      else await androidData.saveDocument({ text: file.text, filename: file.filename, mime: file.mime as "text/markdown" | "text/vtt" | "application/x-subrip" });
      return;
    }
    const url = URL.createObjectURL(new Blob([file.text], { type: file.mime }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = file.filename;
    document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
</script>

<section data-ui-owner="SavedItems" class="saved-items" aria-label={text("Saved materials", "Сохранённые материалы")}>
  {#if searching}<div class="saved-toolbar" class:selecting bind:clientWidth={toolbarWidth}>
    <div class="selection-actions">
      <UiButton size={filterSize} variant="icon" label={text("Select materials", "Выбрать материалы")} path={iconPaths.check} active={selecting} onclick={() => { selecting = !selecting; if (!selecting) selectedIds = []; }} />
      {#if selecting}<BusyButton busy={busy === "export"} label={text("Preparing export…", "Подготовка экспорта…")}><UiButton size={filterSize} variant="icon" label={text(`Export selected · ${exportIds.length}`, `Экспорт выбранного · ${exportIds.length}`)} path={iconPaths.download} disabled={!exportIds.length || !!busy} onclick={() => action("export", prepareExport)} /></BusyButton>{/if}
    </div>
    <span class="count" title={text(`${rows.length} items · ${itemCount} saved materials`, `${rows.length} элементов · ${itemCount} сохранённых материалов`)}>{rows.length}<span>{text(" items", " элементов")}</span> · {itemCount}</span>
    <SegmentedFilter size={filterSize} label={text("Material types", "Виды материалов")} value={selected} options={savedKinds.map(kind => ({ value: kind, label: labels[kind], icon: icons[kind] }))} allLabel={text("All", "Все")} iconOnly onchange={value => { selected = value; itemLimits = {}; groupLimit = 40; }} />
  </div>{/if}
  {#if failure}<ErrorNotice message={failure} action={trashRetry} />{/if}
  {#if !rows.length}
    <p class="empty">{query || selected.length !== savedKinds.length ? text("No matching materials", "Подходящих материалов нет") : text("Saved bookmarks, notes and texts will appear here", "Здесь будут сохранённые закладки, заметки и тексты")}</p>
  {:else}
    <div class="saved-groups" class:covers={view === "covers"}>
      {#each rows.slice(0, groupLimit) as row (row.key)}
        {#if row.kind === "playlist"}
          <PlaylistSummaryCard {row} {cards} {library} {view} {russian} {playback} disabled={!!busy} onopen={onopenplaylist}
            onplay={(playlistId, mediaId) => action(mediaId, () => onplayplaylist(playlistId, mediaId))} {onqueue}>
            {#snippet members()}{#each row.members as member (member.key)}{@render savedCard(member, true)}{/each}{/snippet}
          </PlaylistSummaryCard>
        {:else}{@render savedCard(row)}{/if}
      {/each}
    </div>
    {#if rows.length > groupLimit}{#key groupLimit}<div aria-hidden="true" use:loadMoreOnView={() => { groupLimit += 40; }}></div>{/key}{/if}
  {/if}
{#snippet savedCard(row: (typeof groups)[number], member = false)}
        {@const group = row.group}
        {@const matches = matchedItems(group)}
        {@const playing = playbackCardAction(playback, { mediaId: group.mediaId }, library) === "pause"}
        <RecordingCard data={recordingCardData(cards, library, { mediaId: group.mediaId, title: group.title })} view={member ? memberView(view, $groupCovers) : view} {russian} {query}
          primary={{ label: playing ? text("Pause recording", "Приостановить запись") : text("Play recording", "Слушать запись"), path: playing ? iconPaths.pause : iconPaths.play, disabled: !!busy, run: () => action(group.mediaId, () => onopen(group.mediaId)) }}
          edit={{ label: text("Edit recording", "Редактировать запись"), path: iconPaths.edit, disabled: !!busy, run: () => action(group.mediaId, () => onedit ? onedit(group.mediaId) : read(group.mediaId)) }}
          share={{ label: text("Share texts and links", "Поделиться текстами и ссылками"), path: iconPaths.share, disabled: !!busy, run: () => action(group.mediaId, () => share(group.mediaId)) }}
          ontrash={ontrash ? () => trash(group.mediaId) : undefined} trashDisabled={!!busy}
          onqueue={onqueue ? afterCurrent => onqueue!([group.mediaId], afterCurrent) : undefined} queueDisabled={!!busy}
          onread={(mediaId, recordId) => action(mediaId, () => read(mediaId, recordId))}>
          {#if matches.length}
          <div class="material-list" class:browsing={!selecting && !query.trim()}>
            {#each matches.slice(0, visibleItems(group.mediaId)) as item (item.id)}
              <div class="material-row">
                {#if selecting}<UiCheckboxButton compact appearance="mark" label={text(`Select ${item.preview || labels[item.kind]}`, `Выбрать ${item.preview || labels[item.kind]}`)} text="" checked={selectedIds.includes(item.id)} onchange={checked => { selectedIds = checked ? [...selectedIds, item.id] : selectedIds.filter(id => id !== item.id); }} />{/if}
                <Icon name={icons[item.kind]} size={17} />
                <div class="material-copy">{#if item.language}<span class="kind">{item.language}</span>{/if}
                  {#each item.matches?.length ? item.matches : [{preview:item.preview,time:item.time}] as match}
                    <div class="match">
                      {#if match.time !== undefined}<UiButton size="small" class="preview-time" variant="text" filled={false} label={text(`Play from ${formatTime(match.time)}`, `Слушать с ${formatTime(match.time)}`)} text={formatTime(match.time)} path={iconPaths.play} disabled={!!busy} onclick={() => action(item.id, () => onopen(group.mediaId, match.time))} />{/if}
                      <UiButton class="preview-action" variant="text" filled={false} label={match.preview || labels[item.kind]} title={text("Read material", "Читать материал")} disabled={!!busy} onclick={() => action(item.id, () => read(group.mediaId, item.id))}>
                        <span class="preview">{#each highlightedExcerpt(match.preview || text("Untitled", "Без названия"), query) as part}{#if part.matched}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}</span>
                      </UiButton>
                    </div>
                  {/each}
                </div>
              </div>
            {/each}
          </div>
          {#if matches.length > visibleItems(group.mediaId)}<UiButton size="medium" label={text("Show more materials", "Показать ещё материалы")} text={text(`More · ${matches.length - visibleItems(group.mediaId)}`, `Ещё · ${matches.length - visibleItems(group.mediaId)}`)} class="more" onclick={() => { itemLimits = { ...itemLimits, [group.mediaId]: visibleItems(group.mediaId) + 20 }; }} />{/if}
          {/if}
        </RecordingCard>
{/snippet}
</section>
{#if shareDraft}
  <UiModalDialog title={text("Share texts and links", "Поделиться текстами и ссылками")} layoutKey="share-recording" onclose={closeShare}>
    <ErrorNotice message={shareFailure} />
    <TextEditor label={text("Texts and links", "Тексты и ссылки")} value={shareDraft.text} readOnly rows={16} />
    {#snippet actions()}
      {#if shareDraft?.videoUrl}<UiButton size="medium" label={text("Copy video link", "Копировать ссылку на видео")} text={text("Link", "Ссылка")} path={iconPaths.link} disabled={sharing} onclick={() => copyShare(true)} />{/if}
      <UiButton size="medium" label={text("Copy all text", "Копировать весь текст")} text={text("Text", "Текст")} path={iconPaths.copy} disabled={sharing} onclick={() => copyShare(false)} />
      {#if canSystemShare}<UiButton size="medium" label={text("System share", "Системное меню «Поделиться»")} path={iconPaths.share} variant="icon" disabled={sharing} onclick={systemShare} />{/if}
    {/snippet}
  </UiModalDialog>
{/if}
{#if exportDraft}<UiModalDialog title={text("Export selected materials", "Экспорт выбранных материалов")} layoutKey="export-materials" onclose={() => exportDraft = null}><ErrorNotice message={failure} /><UiSelect label={text("Export format", "Формат экспорта")} value={exportDraft.format} onchange={event => action("export", () => exportFormat(event.currentTarget.value as SelectionFormat))}>{#each selectionFormats(exportDraft.library, exportDraft.ids) as format}<option value={format}>{format === "json" ? text("Portable archive · no media", "Архив данных · без медиа") : format.toUpperCase()}</option>{/each}</UiSelect><TextEditor label={text("Export preview", "Предпросмотр экспорта")} value={exportDraft.file.text} readOnly rows={12} />{#snippet actions()}<UiButton size="medium" label={text("Copy export", "Копировать экспорт")} text={text("Copy", "Копировать")} path={iconPaths.copy} onclick={() => action("export", () => navigator.clipboard.writeText(exportDraft!.file.text))} /><UiButton size="medium" label={text("Save export", "Сохранить экспорт")} text={text("Save", "Сохранить")} path={iconPaths.download} disabled={!!busy} onclick={() => action("export", saveExport)} />{/snippet}</UiModalDialog>{/if}

<style>
  .saved-items { display: grid; gap: var(--app-space-2); container-type: inline-size; }
  .saved-toolbar { position: sticky; top: calc(var(--library-sticky-top, 0px) + var(--library-controls-height, 0px)); z-index: 22; display: grid; grid-template-columns: auto minmax(0, 1fr) max-content; align-items: center; gap: var(--app-space-1); padding-block-end: var(--app-space-1); background: var(--karatala-color-background); }
  .count { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--ui-font-small); color: var(--karatala-color-muted); }
  .selection-actions { display: flex; align-items: center; }
  .saved-groups { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: var(--app-space-2); align-items: start; }
  .material-list { display: grid; gap: var(--app-space-2); }
  .material-row { display: flex; align-items: start; gap: var(--app-space-1); min-width: 0; color: var(--karatala-color-muted); }
  .material-copy { flex: 1; min-width: 0; text-align: left; }
  .match { display: flex; align-items: baseline; gap: var(--app-space-2); min-width: 0; }
  .match > :global(.preview-time) { flex: none; width: auto; height: auto; min-height: 0; padding: 0; gap: var(--app-space-1); white-space: nowrap; font-size: var(--ui-font-small); font-variant-numeric: tabular-nums; }
  .match > :global(.preview-action) { display: block; flex: 1; min-width: 0; height: auto; min-height: 0; padding: 0; text-align: start; white-space: normal; }
  .match + .match { margin-top: var(--app-space-1); }
  .kind { color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
  .preview { overflow-wrap: anywhere; font-size: var(--ui-font-small); line-height: 1.45; }
  .browsing .preview { display: -webkit-box; line-clamp: 2; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  mark { color: var(--karatala-color-text); background: color-mix(in srgb, var(--karatala-color-focus) 32%, transparent); }
  :global([data-ui-owner="SavedItems"]) :global(.more) { margin-top: var(--app-space-1); }
  .empty { padding: var(--app-space-4) var(--app-space-1); color: var(--karatala-color-muted); }
  @container (max-width: 300px) { .count span { display: none; } }
  @container (max-width: 216px) {
    .saved-toolbar.selecting { column-gap: var(--app-space-half); }
    .selecting .count { opacity: 0; }
  }
  @media (max-width: 540px) {
    .saved-items { gap: var(--app-space-1); }
    .material-list { gap: var(--app-space-1); }
  }
</style>
