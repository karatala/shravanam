import { join } from "node:path";
import { createThemeFolder } from "@karatala/karatala-ts/app-theme/node";
import { validThemeFileRequest } from "../src/theme-file-request.ts";

/** The own themes of the user, one file themes/<name>.ini in the profile. Every request returns the list of files after it. */
export function createThemeFiles(/** @type {string} */ profile) {
  const folder = createThemeFolder(join(profile, "themes"));
  return async (/** @type {unknown} */ request) => {
    if (!validThemeFileRequest(request)) throw new Error("Cannot change the theme files. Reload the page and try again. / Не удалось изменить файлы тем. Перезагрузите страницу и повторите.");
    if (request.type === "write") await folder.write(request.name, request.text);
    if (request.type === "remove") await folder.remove(request.name);
    return folder.list();
  };
}
