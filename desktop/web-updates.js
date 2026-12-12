import { createBunUpdateHost } from "@karatala/karatala-ts/web-updater/bun";
import { createWebUpdater, readWebBuild } from "@karatala/karatala-ts/web-updater";
import configuration from "../application-updates.json";

export async function createDesktopWebUpdates(cache, builtin, enabled, beforeActivate) {
  if (!enabled || !builtin.revision) return null;
  const storage = await createBunUpdateHost(cache, readWebBuild(builtin), configuration.repository);
  const updater = createWebUpdater(configuration, storage.getBuild, storage.host);
  let prepared = false;
  return {
    files: storage.getFiles,
    async request(action) {
      if (action === "ready") { await updater.ready(); return { kind: "current" }; }
      if (action === "prepare") { const result = await updater.update(false); prepared = result.kind === "available"; return result; }
      if (action === "apply" && prepared) { await beforeActivate(); return updater.applyPrepared(); }
      throw new Error("Download the update before applying it. / Сначала скачайте обновление.");
    },
    rollback: storage.rollbackUnconfirmed,
  };
}
