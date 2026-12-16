import { mount, tick } from "svelte";
import { installHoverInput, suppressNativeContextMenu } from "@karatala/karatala-ts/dom-input";
import { initializeApplicationUpdates, applicationUpdateReady } from "./application-updates";
import "@karatala/ui-rachana/styles.css";
import "@karatala/ui-theme/rachana.css";
import "./theme.css";

document.documentElement.dataset.appearance = "rachana-dark";
document.documentElement.dataset.uiTheme = "dark";
document.documentElement.dataset.karatalaTheme = "rachana";
installHoverInput(window);
suppressNativeContextMenu(document);
await initializeApplicationUpdates();
// Development demo of card looks: /?demo=cards. It uses fake data and is loaded only on request.
const demo = new URLSearchParams(location.search).get("demo") === "cards";
const { default: App } = demo ? await import("./CardsDemo.svelte") : await import("./App.svelte");
mount(App, { target: document.getElementById("app")! });
await tick();
await applicationUpdateReady();
window.completeStartup();
