/** The system backup of Android is off: the folder that the person chooses carries the library and the settings. The Capacitor template turns the backup on, and the manifest of the player module cannot change a value of the application. @param {string} manifest */
export function withoutAndroidBackup(manifest) {
  if (!/android:allowBackup="(?:true|false)"/.test(manifest)) throw new Error('The Android manifest has no android:allowBackup="true" to turn off. Check android/app/src/main/AndroidManifest.xml after the Capacitor update.');
  return manifest.replace('android:allowBackup="true"', 'android:allowBackup="false"');
}
