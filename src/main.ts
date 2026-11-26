import { mount, tick } from "svelte";
import { installHoverInput } from "@karatala/dom-input";
import App from "./App.svelte";
import "@karatala/ui-rachana/styles.css";
import "./theme.css";

document.documentElement.dataset.appearance = "rachana-dark";
document.documentElement.dataset.uiTheme = "dark";
installHoverInput(window);
mount(App, { target: document.getElementById("app")! });
await tick();
document.getElementById("startup")?.remove();
document.getElementById("startup-header")?.remove();
