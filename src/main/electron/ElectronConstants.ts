// Copyright (c) 2021-2026 Littleton Robotics
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import { app } from "electron";
import path from "path";
import { carryOver } from "./carryOver";

// Running from source (`npm start`) uses the installed app's settings folder instead of a separate "Electron" one. This
// has to happen before anything reads userData, which is why it is up here.
// (--user-data-dir gives a dev run its own folder, so a test never touches your settings)
if (!app.commandLine.hasSwitch("user-data-dir")) {
  if (!app.isPackaged) app.setPath("userData", path.join(app.getPath("appData"), "CheeseSim"));
  carryOver(
    ["CheeseScope", "SolversScope"].map((name) => path.join(app.getPath("appData"), name)),
    app.getPath("userData")
  );
}

export const APP_ROOT = path.join(__dirname, "..");
/** Files Java has to read can't be in the installed app's archive, so those are beside it. */
export const RESOURCES = app.isPackaged ? process.resourcesPath : APP_ROOT;
export const PREFS_FILENAME = path.join(app.getPath("userData"), "prefs.json");
export const WINDOW_FILENAME = path.join(app.getPath("userData"), "window.json");
export const USER_ASSETS = path.join(app.getPath("userData"), "userAssets");
export const BUNDLED_ASSETS = path.join(APP_ROOT, "bundledAssets");
/**
 * The game's field and HIVE models. They come from FIRST's CAD, so they are never committed: each computer has its own copy
 * here (the folder is named after a web version this app once had).
 */
export const FIELD_ASSETS = path.join(APP_ROOT, "lite", "static", "bundledAssets");
/** macOS takes the window's icon from the app itself. */
export const WINDOW_ICON = process.platform === "darwin" ? undefined : path.join(APP_ROOT, "icons/window-icon.png");
