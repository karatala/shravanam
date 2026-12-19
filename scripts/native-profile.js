// Shravanam values for the shared app data folder code. Changing names here changes the saved format.
export const nativeProfileOptions = {
  appName: "Shravanam",
  appId: "shravanam",
  packageName: "org.karatala.shravanam.player",
  settingPrefix: "shravanam",
  transferRoots: ["library.json", "webdav.json", "backup.json", "schedule.json", "device.json", "player"],
  metadataPattern: "library\\.json",
  // Google Drive and other cloud applications are allowed, and each device has its own subfolder there.
  localOnly: false,
  perDevice: true,
  keepAllOldCopies: false,
};
