import { mount, tick } from "svelte";
import { installHoverInput } from "@karatala/dom-input";
import App from "./App.svelte";
import "./theme.css";

installHoverInput(window);
mount(App, { target: document.getElementById("app")! });
await tick();
document.getElementById("startup")?.remove();
document.getElementById("startup-header")?.remove();
