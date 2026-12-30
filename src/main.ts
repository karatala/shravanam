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
import { watchKeyboardRoom } from "./keyboard-room";
import { watchBottomStack } from "./bottom-stack";

document.documentElement.dataset.appearance = "rachana-dark";
document.documentElement.dataset.karatalaTheme = "rachana";
startAppTheme();
installHoverInput(window);
suppressNativeContextMenu(document);
watchTouchTargets(document.documentElement);
// On a narrow screen a shared popup with a text field opens at the top, under the safe area, so the keyboard never covers it (owner note of 2026-12-29).
document.documentElement.setAttribute("data-ui-field-popups-top", "");
// The line with the text cursor stays visible above the screen keyboard; the sticky Player part and the navigation cover the top.
// The bottom stack keeps --app-bottom-stack current for the space at the end of every page (bottom-stack.ts).
watchBottomStack();
watchKeyboardRoom(() => Math.max(0, ...[...document.querySelectorAll<HTMLElement>(".page-nav, .player-dock")].map(element => element.getBoundingClientRect()).filter(box => box.height > 0 && box.top < 120).map(box => box.bottom)));
observeBlockedInterface();
// Development demo of card looks: /?demo=cards. It uses fake data and is loaded only on request.
// The gallery of all card states (/?demo=gallery) exists only in a development build: the production build replaces NODE_ENV, so the condition is false and the import is left out.
declare const process: { env: { NODE_ENV?: string } };
const demoName = new URLSearchParams(location.search).get("demo");
const gallery = process.env.NODE_ENV !== "production" && demoName === "gallery";
const demo = demoName === "cards" || gallery;
// The real interface with a sample library in memory (/?demo=app), also only in a development build: see demo-app-host.ts.
if (process.env.NODE_ENV !== "production" && demoName === "app") (await import("./demo-app-host")).installDemoHost();
if (!demo) await timed("start.data", openAppDataFolder);
// On desktop an encrypted library of an earlier version asks for its password here, and a library that another Shravanam uses shows the reason.
if (!demo) await openLibraryEncryption();
const { default: App } = process.env.NODE_ENV !== "production" && demoName === "gallery" ? await import("./CardsGallery.svelte") : demo ? await import("./CardsDemo.svelte") : await import("./App.svelte");
mount(App, { target: document.getElementById("app")! });
await tick();
window.completeStartup();
