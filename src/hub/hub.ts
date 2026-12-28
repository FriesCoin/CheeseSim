// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Starts the page: connects the Drive Sim to the main process and draws every frame. */

import type { CheeseScopeAssets } from "../shared/CheeseScopeAssets";
import type Preferences from "../shared/Preferences";
import type { Envelope, ToMain, ToWindow } from "../shared/WindowMessages";
import CodeDrawing from "./CodeDrawing";
import Dashboards from "./Dashboards";
import DriveSim from "./DriveSim";
import FieldView from "./FieldView";

declare global {
  interface Window {
    host: {
      platform: NodeJS.Platform;
      send<K extends keyof ToMain>(name: K, data: ToMain[K]): void;
      receive(handler: (message: Envelope<ToWindow>) => void): void;
      filePath(file: File): string;
    };
    assets: CheeseScopeAssets | null;
    preferences: Preferences | null;
  }
}

window.assets = null;
window.preferences = null;
document.body.classList.add("on-" + window.host.platform);

const drawing = new CodeDrawing(document.querySelector<HTMLButtonElement>('[data-tool="drawing"]')!);
const field = new FieldView(document.getElementById("field")!, drawing);
const dashboards = new Dashboards();
const sim = new DriveSim(document.getElementById("side")!, field);

window.host.receive((message) => {
  switch (message.name) {
    case "preferences":
      window.preferences = message.data;
      break;
    case "assets":
      window.assets = message.data;
      sim.newAssets();
      break;
    case "fullscreen":
      document.body.classList.toggle("fullscreen", message.data);
      break;
    case "sim":
      if (message.data.t === "dash") {
        dashboards.set(message.data.list);
        drawing.listen(message.data.list);
      } else {
        if (message.data.t === "state" && message.data.s === "init") drawing.clear();
        sim.receive(message.data);
      }
      break;
    case "match-sounds":
      sim.useSounds(message.data);
      break;
    case "sim-setup":
      sim.openSetup(message.data);
      break;
    case "sim-cad":
      sim.useCad(message.data);
      break;
    case "hidden":
      field.setHidden(message.data);
      break;
    case "camera":
      field.setCamera(message.data);
      break;
    case "fov":
      field.setFov(message.data);
      break;
  }
});

const PANEL_KEY = "cheesescope.panelHidden";
const togglePanel = (hidden = !document.body.classList.contains("no-panel")) => {
  document.body.classList.toggle("no-panel", hidden);
  localStorage.setItem(PANEL_KEY, String(hidden));
};
togglePanel(localStorage.getItem(PANEL_KEY) === "true");
document.getElementById("panel")!.addEventListener("click", () => togglePanel());
document.addEventListener("keydown", (event) => {
  if (event.code === "KeyB" && (event.ctrlKey || event.metaKey)) togglePanel();
});

const settings = document.getElementById("settings")!;
settings.addEventListener("click", () => {
  const { left, bottom } = settings.getBoundingClientRect();
  window.host.send("settings-menu", { x: Math.round(left), y: Math.round(bottom + 4) });
});

const welcome = (action: string, run: () => void) =>
  document.querySelector(`#welcome [data-do="${action}"]`)!.addEventListener("click", run);
welcome("pick", () => sim.chooseProject());
welcome("guide", () => window.host.send("guide", null));

// A robot CAD (.glb) or a robot project's folder, dropped anywhere on the window
document.addEventListener("dragover", (event) => event.preventDefault());
document.addEventListener("drop", (event) => {
  event.preventDefault();
  const file = event.dataTransfer?.files[0];
  if (file === undefined) return;
  const path = window.host.filePath(file);
  if (/\.\w+$/.test(file.name)) window.host.send("import-cad", path);
  else sim.openProject(path);
});

function frame() {
  sim.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
