// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Each app name has its own settings folder. The first time CheeseSim opens, this brings over what you had in CheeseScope (what it was
 * called until December 29, 2026) or else in SolversScope, the app it is based on: settings, your robot and its CAD, best runs, and what
 * was compiled already. The old app keeps its own copy.
 */

import fs from "fs";
import path from "path";

/** The page's own memory (your robot is in it) comes last: once it is there, everything else is too. */
const COPIED = ["userAssets", "matchSounds", "robotSim", "window.json", "prefs.json", "Local Storage"];
/** An app that was ever opened has it. */
const USED = "Local Storage";

/** @param from Where to look, the best first. */
export function carryOver(from: string[], to: string) {
  if (fs.existsSync(path.join(to, USED))) return;
  const old = from.find((folder) => fs.existsSync(path.join(folder, USED)));
  if (old === undefined) return;
  fs.mkdirSync(to, { recursive: true });
  for (const name of COPIED) {
    if (!fs.existsSync(path.join(old, name))) continue;
    try {
      fs.cpSync(path.join(old, name), path.join(to, name), {
        recursive: true,
        // Where the disk can (macOS), a copy takes no time or space until one of the two changes
        mode: fs.constants.COPYFILE_FICLONE,
        filter: (file) => path.basename(file) !== "LOCK"
      });
    } catch (error) {
      console.error("Couldn't bring over " + name, error);
    }
  }
}
