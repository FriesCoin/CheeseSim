// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Adds FIRST's field model from files the person has (config.json, model.glb, model_0.glb...), as made for AdvantageScope. It is
 * copied to their own assets folder and stays on this computer: FIRST's CAD may not be passed on.
 */

import { BrowserWindow, dialog } from "electron";
import fs from "fs";
import path from "path";
import { sortFieldFiles } from "../assetUtil";
import { getUserAssetsPath } from "./assetLoader";

function install(files: string[]) {
  // One file or the folder is enough: the others are beside it
  let chosen = files.flatMap((file) =>
    fs.statSync(file).isDirectory() ? fs.readdirSync(file).map((name) => path.join(file, name)) : [file]
  );
  if (chosen.length === 1) {
    const folder = path.dirname(chosen[0]);
    chosen = fs.readdirSync(folder).map((name) => path.join(folder, name));
  }
  const config = chosen.find((file) => /(^|-)config\.json$/i.test(path.basename(file)));
  const text = config === undefined ? null : fs.readFileSync(config, "utf-8");
  const sorted = sortFieldFiles(
    chosen.map((file) => path.basename(file)),
    text
  );
  if (typeof sorted === "string") throw new Error(sorted);
  const target = path.join(getUserAssetsPath(), "Field3d_" + sorted.name.replace(/[^A-Za-z0-9_-]+/g, "_"));
  fs.mkdirSync(target, { recursive: true });
  for (const [as, name] of Object.entries(sorted.files)) {
    const from = chosen.find((file) => path.basename(file) === name)!;
    const to = path.join(target, as);
    if (path.resolve(from) === path.resolve(to)) continue;
    // A copy of a read-only file is read-only too, and couldn't be replaced
    fs.rmSync(to, { force: true });
    fs.copyFileSync(from, to);
  }
}

/** Adds a field from these files, or from ones chosen in a dialog. False = nothing was added (an error is shown). */
export async function importFieldCad(window: BrowserWindow, files: string[] | null): Promise<boolean> {
  let chosen = files;
  if (chosen === null) {
    const pick = await dialog.showOpenDialog(window, {
      title: "Choose the field's files: config.json and every model file",
      buttonLabel: "Add field",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "Field model", extensions: ["glb", "json"] }]
    });
    if (pick.canceled || pick.filePaths.length === 0) return false;
    chosen = pick.filePaths;
  }
  try {
    install(chosen);
    return true;
  } catch (error) {
    dialog.showMessageBox(window, {
      type: "error",
      title: "Error",
      message: "Could not add the field",
      detail: error instanceof Error ? error.message : String(error)
    });
    return false;
  }
}
