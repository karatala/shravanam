import { connectStartup } from "@karatala/ui-bootstrap";
import { startupMessages } from "./startup-config";
import { browserLanguages, readAppLanguagePreference, resolveAppLanguage } from "./app-language";

// This connection is inlined before the application module. Keep its graph independent of Svelte.
const language = resolveAppLanguage(readAppLanguagePreference(), browserLanguages());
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
  startup.showError(startupMessages[document.documentElement.lang === "ru" ? "ru" : "en"].failure);
};
// Uncaught application failures use the same recovery UI before and after mount.
window.addEventListener("error", event => {
  // Browser layout notices defer observations to the next frame, without an application exception.
  if ((!event.error || typeof event.error === "string") && ["ResizeObserver loop completed with undelivered notifications.", "ResizeObserver loop limit exceeded"].includes(event.message)) { console.warn("Deferred layout notification", event.message); return; }
  if (event.error || event.message) window.showStartupError(event.error ?? event.message);
});
window.addEventListener("unhandledrejection", event => window.showStartupError(event.reason));
