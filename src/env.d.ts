interface Window {
  shravanamDesktopHost?: boolean;
  shravanamBunHost?: { token: string };
  /** Called by the Android system Back button. It returns true when the page handled Back itself. */
  shravanamBack?: () => boolean;
  shravanamOfflineEnabled?: boolean;
  shravanamSourceTools?: boolean;
  shravanamSources?: import("./sources").SourceBridge;
  showStartupError: (error?: unknown) => void;
  completeStartup: () => void;
  shravanamDesktop?: {
    minimizeWindow: () => Promise<null>;
    toggleMaximized: () => Promise<null>;
    requestWindowClose: () => Promise<null>;
    backgroundWindow: (language?: "en" | "ru") => Promise<null>;
    chooseMedia: () => Promise<import("./playback").PlaybackState>;
    chooseMpv: () => Promise<{ path: string | null }>;
    themeRequest?: (request: import("./theme-file-request").ThemeFileRequest) => Promise<import("@karatala/karatala-ts/app-theme").ThemeFile[]>;
    appLinksRequest?: (request: { type: "state" } | { type: "set"; enabled: boolean }) => Promise<{ supported: boolean; enabled: boolean; changeable: boolean }>;
    encryptionRequest?: (request: import("./library-encryption").LibraryEncryptionRequest) => Promise<import("./library-encryption").LibraryEncryptionState>;
    getPlaybackState: () => Promise<import("./playback").PlaybackState>;
    playbackCommand: (command: import("./playback").PlaybackCommand) => Promise<import("./playback").PlaybackState>;
    libraryRequest: (request: import("./library-client").LibraryRequest) => Promise<any>;
    dataFolderRequest: (request: import("./data/folder-sync").FolderRequest) => Promise<any>;
    sleepCommand: (command: import("./sleep").SleepCommand) => Promise<import("./playback").PlaybackState>;
  };
}
declare module "*.css";
declare module "*.wasm" { const file: string; export default file; }
