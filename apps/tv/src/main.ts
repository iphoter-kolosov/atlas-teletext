/**
 * Atlas TV — entry point.
 */
import { App } from "./app.js";

const appEl = document.getElementById("app");
if (!appEl) {
  throw new Error("No #app element found");
}
const app = new App(appEl);
app.start();
