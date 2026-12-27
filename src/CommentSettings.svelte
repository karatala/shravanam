<script lang="ts">
  import SettingsGroup from "./SettingsGroup.svelte";
  import UiSwitch from "@karatala/ui-rachana/UiSwitch.svelte";
  import { commentAutoload, setCommentAutoload } from "./comment-cache";
  let { russian = false }: { russian?: boolean } = $props();
  const text = (english: string, translation: string) => russian ? translation : english;
  let enabled = $state(commentAutoload());
  function toggle(value: boolean) { enabled = value; setCommentAutoload(value); }
</script>

<SettingsGroup title={text("Comments", "Комментарии")}>
  <div class="setting-row natural">
    <span>{text("Load comments by themselves", "Загружать комментарии сами")}<br /><small>{text("50 popular ones in the background, kept on this device for 30 days; not on a mobile network", "50 популярных в фоне, хранятся на этом устройстве 30 дней; не в мобильной сети")}</small></span>
    <UiSwitch text="" label={text("Load comments by themselves", "Загружать комментарии сами")} checked={enabled} onchange={toggle} />
  </div>
</SettingsGroup>

<style>
  small { color: var(--karatala-color-muted); font-size: var(--ui-font-small); }
</style>
