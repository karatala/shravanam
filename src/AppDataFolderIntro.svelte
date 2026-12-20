<script lang="ts">
  import UiDataFolderIntro from "@karatala/ui-rachana/UiDataFolderIntro.svelte";
  import type { ProfileLocation, ProfileQuestion } from "@karatala/karatala-ts/app-data-folder";
  import { dataFolderError, dataFolderText } from "./app-data-folder";
  import { localization } from "./localization";
  import { provideSharedUiHost } from "./ui-host";
  import ErrorNotice from "./ErrorNotice.svelte";
  import { get } from "svelte/store";
  import { applyUiScale, uiScale } from "./ui-scale";

  let { question, onchoose }: { question: ProfileQuestion; onchoose: (location: ProfileLocation) => void } = $props();
  const russian = $derived($localization.language === "ru");
  provideSharedUiHost(() => russian);
  // This window opens before the application sets its scale. Set it now, before the window measures its text: a scale set after that measure left the text too tall for the window, so it scrolled.
  applyUiScale(get(uiScale));
  $effect(() => applyUiScale($uiScale));
  const reason = $derived(russian ? "Внешняя папка сохранит библиотеку, позиции и настройки, если приложение удалить. Можно выбрать папку Google Drive. После новой установки выберите ту же папку." : "An external folder keeps your library, positions and settings if the app is removed. You can choose a Google Drive folder. After a new installation, select the same folder.");
</script>

<svelte:window onresize={() => applyUiScale($uiScale)} />
<UiDataFolderIntro configured={question.configured} error={question.error ? dataFolderError(russian, question.error) : ""} profiles={question.profiles} {reason} translate={text => dataFolderText(russian, text)} formatTime={value => new Intl.DateTimeFormat(russian ? "ru" : "en", { dateStyle: "medium", timeStyle: "short" }).format(value)} {onchoose}>
  {#snippet notice(message)}<ErrorNotice {message} />{/snippet}
</UiDataFolderIntro>
