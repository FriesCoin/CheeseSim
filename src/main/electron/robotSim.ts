// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Main-process side of the simulated robot: its process, its file dialogs, and splitting a CAD into moving parts. */

import { BrowserWindow, UtilityProcess, app, dialog, utilityProcess } from "electron";
import fs from "fs";
import path from "path";
import type { HostRequest } from "../../shared/WindowMessages";
import type { FromSim, ToSim } from "../../shared/physics/robotsim/messages";
import { RESOURCES } from "./ElectronConstants";
import { splitRobotCad } from "./cadParts";
import { send } from "./windowMessages";

let sim: UtilityProcess | null = null;
/** On its way out: when it has ended. */
let ending: Promise<void> | null = null;
/** What it was told that still holds: if it crashes, the next one has to know this too. */
const LASTING: ToSim["t"][] = ["project", "setup", "others", "run"];
const told = new Map<ToSim["t"], ToSim>();

function ensureSim(window: BrowserWindow): UtilityProcess {
  if (sim !== null) return sim;
  const runtime = path.join(RESOURCES, "simRuntime");
  const cache = path.join(app.getPath("userData"), "robotSim");
  const child = utilityProcess.fork(path.join(__dirname, "robotSimProcess.js"), [runtime, cache], {
    serviceName: "CheeseSim simulated robot"
  });
  sim = child;
  child.on("message", (message: FromSim) => send(window, "sim", message));
  child.on("exit", (code) => {
    if (sim !== child) return;
    sim = null;
    if (code !== 0) {
      send(window, "sim", {
        t: "status",
        s: "error",
        text: "The simulator stopped. Press Build to start it again."
      });
    }
  });
  for (const message of told.values()) child.postMessage(message);
  return child;
}

/**
 * Ends the robot (the window closed or reloaded). It first ends what it started: its Java process, and a build.
 * @returns When that is done (null = nothing is running).
 */
export function stopSim(): Promise<void> | null {
  const child = sim;
  if (child === null) return ending;
  sim = null;
  told.clear();
  const ended = new Promise<void>((done) => {
    child.once("exit", () => done());
    setTimeout(() => {
      child.kill();
      done();
    }, 1000);
  });
  child.postMessage({ t: "end" } satisfies ToSim);
  ending = ended.then(() => {
    ending = null;
  });
  return ending;
}

/** Folders on a Mac that apps have to ask before looking into. No robot project lives right in the home folder's others. */
const PRIVATE = [
  "Desktop",
  "Documents",
  "Downloads",
  "Library",
  "Movies",
  "Music",
  "Pictures",
  "Public",
  "Applications"
];

/** The FTC project worked on last, where Android Studio and GitHub Desktop keep projects. */
function findProject(): string | null {
  const home = app.getPath("home");
  const children = (parent: string) => {
    try {
      return fs.readdirSync(parent).map((name) => path.join(parent, name));
    } catch {
      return [];
    }
  };
  const folders = [
    ...children(home).filter((folder) => {
      const name = path.basename(folder);
      return !name.startsWith(".") && !PRIVATE.includes(name);
    }),
    ...["StudioProjects", "AndroidStudioProjects", "GitHub", "Documents/GitHub"].flatMap((name) =>
      children(path.join(home, name))
    )
  ];
  let newest: { folder: string; modified: number } | null = null;
  for (const folder of folders) {
    const source = path.join(folder, "TeamCode", "src", "main");
    if (!fs.existsSync(source) || !fs.existsSync(path.join(folder, "gradlew"))) continue;
    const git = path.join(folder, ".git", "index");
    const modified = fs.statSync(fs.existsSync(git) ? git : source).mtimeMs;
    if (newest === null || modified > newest.modified) newest = { folder, modified };
  }
  return newest?.folder ?? null;
}

export async function handleSimMessage(window: BrowserWindow, message: ToSim | HostRequest, newAssets: () => void) {
  const post = (m: ToSim) => {
    ensureSim(window).postMessage(m);
    if (LASTING.includes(m.t)) told.set(m.t, m);
  };
  const showError = (text: string, problem: unknown) =>
    dialog.showMessageBox(window, {
      type: "error",
      message: text,
      detail: problem instanceof Error ? problem.message : String(problem)
    });
  const choose = async (title: string, options: Electron.OpenDialogOptions) => {
    const pick = await dialog.showOpenDialog(window, { title, message: title, ...options });
    return pick.canceled ? undefined : pick.filePaths[0];
  };
  switch (message.t) {
    case "findProject": {
      const folder = findProject();
      if (folder !== null) post({ t: "project", folder });
      return;
    }
    case "pickProject": {
      const folder = await choose("Choose your robot project (the folder you open in Android Studio)", {
        properties: ["openDirectory"]
      });
      if (folder !== undefined) post({ t: "project", folder });
      return;
    }
    case "pickConfig": {
      const file = await choose("Choose a robot configuration file", {
        properties: ["openFile"],
        filters: [{ name: "Robot configuration", extensions: ["xml"] }]
      });
      if (file !== undefined) post({ t: "readConfig", path: file });
      return;
    }
    case "openSetup": {
      const file = await choose("Open a robot setup", {
        properties: ["openFile"],
        filters: [{ name: "Robot setup", extensions: ["json"] }]
      });
      if (file === undefined) return;
      try {
        send(window, "sim-setup", JSON.parse(fs.readFileSync(file, "utf-8")));
      } catch (error) {
        showError("Couldn't read that robot setup", error);
      }
      return;
    }
    case "saveFile": {
      const pick = await dialog.showSaveDialog(window, {
        defaultPath: message.name,
        filters: [{ name: message.kind.toUpperCase(), extensions: [message.kind] }]
      });
      if (pick.canceled || !pick.filePath) return;
      try {
        fs.writeFileSync(pick.filePath, message.text);
      } catch (error) {
        showError("Couldn't save the file", error);
      }
      return;
    }
    case "splitCad":
      try {
        const name = splitRobotCad(message.robot, message.path, message.parts);
        newAssets();
        send(window, "sim-cad", name);
      } catch (error) {
        showError("Couldn't make the moving parts", error);
      }
      return;
    default:
      post(message);
  }
}
