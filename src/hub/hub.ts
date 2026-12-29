// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Starts the page: connects the Drive Sim to the main process and draws every frame. */

import type { CheeseSimAssets } from "../shared/CheeseSimAssets";
import { MATCH_CUES } from "../shared/physics/robotsim/MatchCues";
import type Preferences from "../shared/Preferences";
import type { Envelope, ToMain, ToWindow } from "../shared/WindowMessages";
import CodeDrawing from "./CodeDrawing";
import Dashboards from "./Dashboards";
import DriveSim from "./DriveSim";
import FieldView from "./FieldView";
import MainMenu from "./MainMenu";
import { readRecording } from "./sounds";

declare global {
  interface Window {
    host: {
      platform: NodeJS.Platform;
      send<K extends keyof ToMain>(name: K, data: ToMain[K]): void;
      receive(handler: (message: Envelope<ToWindow>) => void): void;
      filePath(file: File): string;
    };
    assets: CheeseSimAssets | null;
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
const menu = new MainMenu(sim, field);

window.host.receive((message) => {
  switch (message.name) {
    case "preferences":
      window.preferences = message.data;
      menu.showSettings();
      break;
    case "version":
      menu.showVersion(message.data);
      break;
    case "assets":
      window.assets = message.data;
      sim.newAssets();
      break;
    case "fullscreen":
      document.body.classList.toggle("fullscreen", message.data);
      menu.showSettings();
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
    case "screen":
      field.setScreen(message.data);
      break;
    case "frame-rate":
      field.toggleSpeed();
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

const home = document.getElementById("home") as HTMLButtonElement;
home.addEventListener("click", () => menu.open());
if (MainMenu.atStart()) menu.open();

/** A recording of a match, or one of its sounds: the match clock plays it from now on. */
async function useSound(file: File, path: string) {
  const sound = await readRecording(file.name, new Uint8Array(await file.arrayBuffer()));
  if (sound === null) {
    window.host.send("alert", {
      title: "There is no FTC match in this recording",
      text:
        "It has to be a whole match, from the start of AUTO to the final buzzer, with quiet between the sounds. For a single " +
        "sound, name the file as the README in gear → Match Sounds Folder says."
    });
    return;
  }
  window.host.send("add-match-sound", { path, name: sound.name });
  const all = MATCH_CUES.length - 1; // Nobody stops the match in a recording
  window.host.send("alert", {
    title: "The match clock has a new sound",
    text:
      (sound.name === "match"
        ? sound.cues.length < all
          ? "CheeseSim found " +
            sound.cues.length +
            " of a match's " +
            all +
            " sounds in it. The rest stay as they were. "
          : "CheeseSim found all " + all + " sounds of a match in it. "
        : "") + "Play a match to hear it. To go back, delete the file in gear → Match Sounds Folder."
  });
}

/** A config.json and models, or a Field3d_ folder. */
const isFieldModel = (names: string[]) =>
  names.some((name) => name.startsWith("Field3d_") || /config\.json$/i.test(name));

// A robot CAD (.glb), a field's files, a sound for the match clock, or a robot project's folder, dropped anywhere on the window
document.addEventListener("dragover", (event) => event.preventDefault());
document.addEventListener("drop", (event) => {
  event.preventDefault();
  const files = [...(event.dataTransfer?.files ?? [])];
  if (files.length === 0) return;
  if (isFieldModel(files.map((f) => f.name))) {
    window.host.send("import-field", files.map(window.host.filePath));
    return;
  }
  const [file] = files;
  const path = window.host.filePath(file);
  if (/\.(wav|mp3|ogg|m4a)$/i.test(file.name)) void useSound(file, path);
  else if (/\.\w+$/.test(file.name)) window.host.send("import-cad", path);
  else sim.openProject(path);
});

function frame(time: number) {
  const start = performance.now();
  menu.update(start);
  if (home.disabled !== sim.isBusy()) {
    home.disabled = sim.isBusy();
    home.title = home.disabled ? "Press STOP first" : "Main menu (Esc)";
  }
  sim.render(time);
  field.took(performance.now() - start);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
