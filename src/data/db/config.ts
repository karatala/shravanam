import { IniDocument } from "./ini";

type NumberField = { type: "number"; min: number; max: number; default: number; places?: number };
type FlagField = { type: "flag"; default: boolean };
type TextField = { type: "text"; default: string };
type ListField = { type: "list"; default: string[] };
type Field = NumberField | FlagField | TextField | ListField;

const number = (value: number, min: number, max: number, places?: number): NumberField => ({ type: "number", min, max, default: value, places });
/** Rounds a value to the decimal places of its field, so a float of Android (0.800000011920929) is read and written as 0.8. */
const rounded = (field: NumberField, value: number) => field.places === undefined ? value : Math.round(value * 10 ** field.places) / 10 ** field.places;
const flag = (value: boolean): FlagField => ({ type: "flag", default: value });
const text = (value = ""): TextField => ({ type: "text", default: value });
const list = (...value: string[]): ListField => ({ type: "list", default: value });

/** Every setting of config.ini. Only [Shared] travels to other devices. STORAGE_PLAN.md section 4 owns the names. */
export const configFields = {
  Shared: { Speed: number(1, 0.25, 3, 2), SeekBack: number(15, 1, 600), SeekForward: number(30, 1, 600) },
  Player: { Mode: text("listen"), Repeat: text("off"), Shuffle: flag(false), PreloadNext: flag(true), MpvPath: text(), VideoCaptionSize: number(18, 8, 96) },
  Window: { X: number(0, -1e6, 1e6), Y: number(0, -1e6, 1e6), Width: number(0, 0, 1e6), Height: number(0, 0, 1e6), Maximized: flag(false) },
  Sleep: { Enabled: flag(false), FirstDelayMin: number(15, 1, 240), Voice: text() },
  Hotkeys: { MediaKeys: flag(true), PlayPause: text(), Back: text(), Forward: text(), Open: text() },
  Transcription: { Whisper: text(), Model: text(), Ffmpeg: text(), Language: text("auto") },
  Browser: { PageMode: text("mobile"), DisabledScripts: list() },
  Sync: { Folder: text(), DeviceName: text(), EveryMin: number(60, 0, 10080), CopyMedia: text("manual"), Encrypt: flag(false), WebdavUrl: text(), WebdavUser: text(), Hold: flag(false) },
  Backup: { EveryMin: number(0, 0, 10080), Keep: number(7, 1, 100), MaxAgeDays: number(30, 1, 3650), MaxMb: number(48, 1, 100000) },
  Downloads: { AudioCache: flag(true) },
  Cache: { MaxMb: number(4096, 0, 262144), KeepDays: number(14, 0, 3650) },
  Trash: { KeepDays: number(0, 0, 3650) },
  Covers: { Quality: text("720"), CardQuality: text("720") },
} satisfies Record<string, Record<string, Field>>;

type Fields = typeof configFields;
type ValueOf<Item> = Item extends NumberField ? number : Item extends FlagField ? boolean : Item extends ListField ? string[] : string;
export type Config = { [Section in keyof Fields]: { [Key in keyof Fields[Section]]: ValueOf<Fields[Section][Key]> } };
/** Values to save: only the sections and keys that change. */
export type ConfigChanges = { [Section in keyof Config]?: Partial<Config[Section]> };
export type ConfigProblem = { section: string; key: string; value: string; expected: string };

function readField(field: Field, value: string): number | boolean | string | string[] | undefined {
  if (field.type === "text") return value;
  if (field.type === "list") return value.split(",").map(item => item.trim()).filter(Boolean);
  if (field.type === "flag") return value === "1" ? true : value === "0" ? false : undefined;
  const parsed = value === "" ? NaN : Number(value);
  return parsed >= field.min && parsed <= field.max ? rounded(field, parsed) : undefined;
}
const writeField = (value: number | boolean | string | string[]) => typeof value === "boolean" ? value ? "1" : "0" : Array.isArray(value) ? value.join(",") : String(value);
const sectionsOf = (): [string, Record<string, Field>][] => Object.entries(configFields);

/** Reads all settings. A missing value has its default. A wrong value also has its default and is listed in `problems`; the file is not changed. */
export function readConfig(document: IniDocument): { config: Config; problems: ConfigProblem[] } {
  const problems: ConfigProblem[] = [], config: Record<string, Record<string, unknown>> = {};
  for (const [section, fields] of sectionsOf()) {
    config[section] = {};
    for (const [key, field] of Object.entries(fields)) {
      const saved = document.get(section, key), value = saved === undefined ? undefined : readField(field, saved);
      if (saved !== undefined && value === undefined) problems.push({ section, key, value: saved, expected: field.type === "number" ? `${field.min}..${field.max}` : "0 / 1" });
      config[section][key] = value ?? structuredClone(field.default);
    }
  }
  return { config: config as Config, problems };
}

/** Writes the given values into the document. All other text of the file stays. */
export function changeConfig(document: IniDocument, changes: ConfigChanges) {
  for (const [section, values] of Object.entries(changes)) for (const [key, value] of Object.entries(values)) { const field = (configFields as Record<string, Record<string, Field>>)[section]?.[key]; document.set(section, key, writeField(field?.type === "number" && typeof value === "number" ? rounded(field, value) : value)); }
}

/** The section [Shared] as the text that goes to other devices. Equal settings always give the same text. */
export function sharedSettingsText(shared: Config["Shared"]) { const document = new IniDocument("config.ini", ""); changeConfig(document, { Shared: shared }); return document.render(); }
/** Reads this text from another device. Null: a value is not correct, so nothing is used. */
export function readSharedSettings(text: string): Config["Shared"] | null {
  try { const { config, problems } = readConfig(new IniDocument("config.ini", text)); return problems.length ? null : config.Shared; }
  catch { return null; }
}

/** The readable copy of the settings in the shared folder. The time is the last line, so an incomplete copy has no time and is not used. */
export const settingsCopyText = (settings: string, changed: number) => `${settings.trimEnd()}\n\n[Copy]\nChanged=${changed}\n`;
/** The section [Shared] of such a copy and the time of its change. Null: the copy is not complete or a value is not correct. */
export function readSettingsCopy(text: string): { shared: Config["Shared"]; changed: number } | null {
  const shared = readSharedSettings(text), changed = shared ? new IniDocument("config.ini", text).get("Copy", "Changed") : undefined;
  return shared && changed && /^\d{1,15}$/.test(changed) ? { shared, changed: Number(changed) } : null;
}

export function configProblemText({ section, key, value, expected }: ConfigProblem) {
  return `config.ini, [${section}] ${key}: the value "${value}" is not correct. Use ${expected}. The usual value is used now. / config.ini, [${section}] ${key}: значение «${value}» неверно. Укажите ${expected}. Сейчас используется обычное значение.`;
}
