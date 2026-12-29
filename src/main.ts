import { mount, tick } from "svelte";
import { installHoverInput, suppressNativeContextMenu } from "@karatala/karatala-ts/dom-input";
import "@karatala/ui-rachana/styles.css";
import "@karatala/ui-theme/rachana.css";
import "@karatala/ui-theme/tokens.css";
import "./theme.css";
import { openAppDataFolder } from "./app-data-folder";
import { startAppTheme } from "./app-theme";
import { openLibraryEncryption } from "./library-encryption-client";
import { observeBlockedInterface, timed } from "./timing-log";
import { watchTouchTargets } from "./touch-targets";

document.documentElement.dataset.appearance = "rachana-dark";
document.documentElement.dataset.karatalaTheme = "rachana";
startAppTheme();
installHoverInput(window);
suppressNativeContextMenu(document);
watchTouchTargets(document.documentElement);
observeBlockedInterface();
// Development demo of card looks: /?demo=cards. It uses fake data and is loaded only on request.
// The gallery of all card states (/?demo=gallery) exists only in a development build: the production build replaces NODE_ENV, so the condition is false and the import is left out.
declare const process: { env: { NODE_ENV?: string } };
const demoName = new URLSearchParams(location.search).get("demo");
const gallery = process.env.NODE_ENV !== "production" && demoName === "gallery";
const demo = demoName === "cards" || gallery;
if (!demo) await timed("start.data", openAppDataFolder);
// On desktop an encrypted library of an earlier version asks for its password here, and a library that another Shravanam uses shows the reason.
if (!demo) await openLibraryEncryption();
const { default: App } = process.env.NODE_ENV !== "production" && demoName === "gallery" ? await import("./CardsGallery.svelte") : demo ? await import("./CardsDemo.svelte") : await import("./App.svelte");
mount(App, { target: document.getElementById("app")! });
await tick();
window.completeStartup();
