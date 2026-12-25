import { decodeArchive, type Archive } from "./archive";
import { canonical, DataError } from "./model";

export const backupMinutes = [0, 60, 1440, 10080];
export const backupCounts = [1, 3, 7, 14];
export const backupDays = [7, 30, 90];
export type Schedule = { backup: number; count: number; days: number };
export const defaultSchedule: Schedule = { backup: 0, count: 7, days: 30 };
export type BackupInfo = { id: string; createdAt: number; records: number };
export type MaintenanceState = { settings: Schedule; checkedAt: number; backups: BackupInfo[] };
export type MaintenanceCommand = { type: "state" | "schedule" | "create" } | { type: "read"; id: string } | { type: "settings"; key: keyof Schedule; value: number };
export type MaintenanceStorage = {
  read(name: "backup" | "schedule"): Promise<{ version: number; data: string | null }>;
  write(name: "backup" | "schedule", version: number, data: string): Promise<number>;
};
const bytes = (text: string) => new TextEncoder().encode(text).length;
const maxHistoryBytes = 48 * 1024 * 1024;

function validSettings(value: unknown): value is Schedule {
  const input = value as Schedule | null;
  return !!input && Object.keys(input).sort().join(",") === "backup,count,days" && backupMinutes.includes(input.backup) && backupCounts.includes(input.count) && backupDays.includes(input.days);
}
export function validMaintenance(input: unknown): input is MaintenanceCommand {
  if (!input || typeof input !== "object") return false;
  const command = input as MaintenanceCommand;
  if (command.type === "settings") return Object.keys(command).length === 3 && Object.hasOwn(defaultSchedule, command.key) && validSettings({ ...defaultSchedule, [command.key]: command.value });
  if (command.type === "read") return Object.keys(command).length === 2 && typeof command.id === "string" && /^[a-f0-9]{64}$/.test(command.id);
  return Object.keys(command).length === 1 && ["state", "schedule", "create"].includes(command.type);
}
export function due(minutes: number, last: number | null, now: number) {
  return minutes > 0 && (!last || now - last >= minutes * 60000);
}

export async function maintainLibrary(storage: MaintenanceStorage, command: MaintenanceCommand, exportArchive: () => Promise<string>) {
  if (!validMaintenance(command)) throw new DataError("format");
  const config = await storage.read("schedule");
  // An earlier version also saved the interval of its WebDAV synchronization here.
  const { sync: _earlier, ...saved } = config.data === null ? defaultSchedule as Schedule & { sync?: number } : JSON.parse(config.data);
  let settings: Schedule = saved;
  if (!validSettings(settings)) throw new DataError("format");
  if (command.type === "schedule") return { settings };
  if (command.type === "settings") {
    settings = { ...settings, [command.key]: command.value };
    await storage.write("schedule", config.version, JSON.stringify(settings));
  }
  const history = await storage.read("backup");
  const vault: { checkedAt: number; archives: Archive[] } = history.data === null ? { checkedAt: 0, archives: [] } : JSON.parse(history.data);
  if (!vault || !Number.isSafeInteger(vault.checkedAt) || vault.checkedAt < 0 || !Array.isArray(vault.archives) || vault.archives.length > 14) throw new DataError("format");
  if (command.type === "read") {
    const archive = vault.archives.find(entry => entry.sha256 === command.id);
    if (!archive) throw new DataError("changed");
    const encoded = JSON.stringify(archive);
    await decodeArchive(encoded);
    return { archive: encoded };
  }
  if (command.type === "create") {
    const latest = await decodeArchive(await exportArchive());
    // Verify retained copies before replacing the history file. A failed export or write leaves the old file intact.
    for (const archive of vault.archives) await decodeArchive(JSON.stringify(archive));
    const now = Date.now();
    if (!vault.archives[0] || canonical(vault.archives[0].payload) !== canonical(latest.payload)) {
      vault.archives.unshift(latest);
    }
    vault.checkedAt = now;
    let size = 256;
    vault.archives = vault.archives.filter((entry, index) => {
      size += bytes(JSON.stringify(entry)) + 1;
      return index === 0 || index < settings.count && now - entry.createdAt <= settings.days * 86400000 && size <= maxHistoryBytes;
    });
    await storage.write("backup", history.version, JSON.stringify(vault));
  }
  const backups = vault.archives.map(entry => ({ id: entry.sha256, createdAt: entry.createdAt, records: entry.payload.records.length }));
  return { settings, checkedAt: vault.checkedAt, backups };
}
