import { decodeArchive, hashText } from "./archive";
import { canonical, DataError } from "./model";
import { folderFilePattern, validFolderName, type FolderBridge, type FolderFile } from "./folder-sync";

export type FolderCleanup = { deviceId: string; names: string[]; bytes: number; token: string };
export function ownPublications(files: FolderFile[], deviceId: string) {
  if (!/^[db][a-f0-9]{32}$/.test(deviceId) || files.length > 16384) throw new DataError("size");
  return files.filter(file => validFolderName(file.name) && folderFilePattern.exec(file.name)![1] === deviceId).sort((first, second) => Number(folderFilePattern.exec(second.name)![2]) - Number(folderFilePattern.exec(first.name)![2]));
}
export function validCleanupNames(files: FolderFile[], deviceId: string, names: string[]) {
  const own = ownPublications(files, deviceId);
  const removable = new Set(own.slice(3).map(file => file.name));
  return names.length > 0 && names.length <= 500 && new Set(names).size === names.length && names.every(name => removable.has(name));
}
export async function inspectFolderCleanup(bridge: FolderBridge, deviceId: string): Promise<FolderCleanup> {
  const own = ownPublications((await bridge.list()).files, deviceId);
  const verified: { name: string; hash: string }[] = [];
  let threshold = -1;
  for (const [idx, file] of own.slice(0, 10).entries()) {
    try { const archive = await decodeArchive((await bridge.read({ name: file.name })).text); verified.push({ name: file.name, hash: archive.sha256 }); }
    catch (error) { if (!(error instanceof DataError)) throw error; }
    if (verified.length === 3) { threshold = Math.max(2, idx); break; }
  }
  const selected = threshold < 0 ? [] : own.slice(threshold + 1).slice(0, 500);
  return { deviceId, names: selected.map(file => file.name), bytes: selected.reduce((total, file) => total + file.size, 0), token: await hashText(canonical({ own, verified, threshold, selected })) };
}
export async function applyFolderCleanup(bridge: FolderBridge, preview: FolderCleanup) {
  const checked = await inspectFolderCleanup(bridge, preview.deviceId);
  if (checked.token !== preview.token || canonical(checked.names) !== canonical(preview.names) || !checked.names.length) throw new DataError("changed");
  await bridge.remove({ deviceId: checked.deviceId, names: checked.names });
  return checked.names.length;
}
