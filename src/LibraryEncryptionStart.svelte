<script lang="ts">
  import { get } from "svelte/store";
  import LibraryEncryptionDialog from "./LibraryEncryptionDialog.svelte";
  import type { LibraryEncryptionState } from "./library-encryption";
  import { libraryOpen } from "./library-encryption-client";
  import { localization } from "./localization";
  import { provideSharedUiHost } from "./ui-host";
  import { applyUiScale, uiScale } from "./ui-scale";

  /** The encryption question before the application: the choice of a new installation, or the password of a locked library. */
  let { initial, ondone }: { initial: LibraryEncryptionState; ondone: () => void } = $props();
  const russian = $derived($localization.language === "ru");
  provideSharedUiHost(() => russian);
  // This window opens before the application sets its scale. Set it now, before the window measures its text.
  applyUiScale(get(uiScale));
  $effect(() => applyUiScale($uiScale));
</script>

<svelte:window onresize={() => applyUiScale($uiScale)} />
<LibraryEncryptionDialog mode={libraryOpen(initial) ? "offer" : "unlock"} {initial} {russian} ondone={ondone} />
