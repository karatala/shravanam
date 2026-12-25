/**
 * Keeps one small secret of this application in the protected storage of the operating system, for the current user of this device.
 * The library encryption uses it for "remember on this device": the secret is the data key, never the password.
 * An operating system without a safe storage gives `supported: false`; then nothing is stored and the application asks for the password at each start.
 */
export interface DeviceSecretStore {
  readonly supported: boolean;
  /** Gives the stored secret, or null when there is none or the operating system does not release it. */
  load(): Promise<Uint8Array | null>;
  store(secret: Uint8Array): Promise<void>;
  remove(): Promise<void>;
}

export const unsupportedDeviceSecrets: DeviceSecretStore = {
  supported: false,
  async load() { return null; },
  async store() { throw new Error("This device has no protected storage for the library key."); },
  async remove() {},
};
