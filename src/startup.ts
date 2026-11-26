import { connectStartup } from "@karatala/ui-bootstrap";
import { startupMessages } from "./startup-config";

// This connection is inlined before the application module. Keep its graph independent of Svelte.
const language = navigator.language.toLowerCase().startsWith("ru") ? "ru" : "en";
document.documentElement.lang = language;
const messages = startupMessages[language];
const startup = connectStartup(document.getElementById("startup")!, { labels: messages.labels, actions: {
  copy: text => navigator.clipboard.writeText(text),
  reload: () => location.reload(),
  window: window.shravanamDesktopHost ? {
    minimize: () => window.shravanamDesktop?.minimizeWindow(),
    maximize: () => window.shravanamDesktop?.toggleMaximized(),
    close: () => window.shravanamDesktop?.requestWindowClose(),
  } : undefined,
} });
window.completeStartup = () => startup.complete();
window.showStartupError = error => {
  if (error !== undefined) console.error("Shravanam application failure", error);
  startup.showError(messages.failure);
};
// Uncaught application failures use the same recovery UI before and after mount.
window.addEventListener("error", event => { if (event.error || event.message) window.showStartupError(event.error ?? event.message); });
window.addEventListener("unhandledrejection", event => window.showStartupError(event.reason));
