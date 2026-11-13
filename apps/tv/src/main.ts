/**
 * Atlas TV — entry point.
 * `?film=1` turns on film mode for recording (tv-ui REQ-FILM-001…004).
 */
import { App } from "./app.js";
import { isFilmMode } from "./film.js";

const appEl = document.getElementById("app");
if (!appEl) {
  throw new Error("No #app element found");
}
const app = new App(appEl, { film: isFilmMode(window.location.search) });
app.start();
