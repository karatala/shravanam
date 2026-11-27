import { mount, tick } from "svelte";
import { installHoverInput } from "@karatala/dom-input";
import { initializeApplicationUpdates, applicationUpdateReady } from "./application-updates";
import "@karatala/ui-rachana/styles.css";
import "./theme.css";

document.documentElement.dataset.appearance = "rachana-dark";
document.documentElement.dataset.uiTheme = "dark";
installHoverInput(window);
await initializeApplicationUpdates();
const { default: App } = await import("./App.svelte");
mount(App, { target: document.getElementById("app")! });
await tick();
await applicationUpdateReady();
window.completeStartup();
