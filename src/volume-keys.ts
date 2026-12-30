/** What the volume keys of an Android phone do (owner request of 2026-12-30). "volume" keeps the usual change of the sound volume. */
export const volumeKeyActions = ["volume", "seek-back", "seek-forward", "previous", "next", "bookmark", "play-pause"] as const;
export type VolumeKeyAction = (typeof volumeKeyActions)[number];
/** screenOff: the actions also work while a recording plays with the screen off. */
export type VolumeKeys = { up: VolumeKeyAction; down: VolumeKeyAction; screenOff: boolean };

export const defaultVolumeKeys: VolumeKeys = { up: "volume", down: "volume", screenOff: true };

export function validVolumeKeys(value: unknown): value is VolumeKeys {
  if (!value || typeof value !== "object" || Object.keys(value).length !== 3) return false;
  const { up, down, screenOff } = value as Record<string, unknown>;
  return volumeKeyActions.includes(up as VolumeKeyAction) && volumeKeyActions.includes(down as VolumeKeyAction) && typeof screenOff === "boolean";
}

export const volumeKeysChanged = (keys: VolumeKeys) => keys.up !== "volume" || keys.down !== "volume";
