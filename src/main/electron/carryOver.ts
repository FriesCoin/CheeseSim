// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Each app name has its own settings folder. The first time CheeseScope opens, this brings over what you had in
 * SolversScope, the app it is based on: settings, your robot setup and your robot CAD. SolversScope keeps its own copy.
 */

import fs from "fs";
import path from "path";

/** prefs.json comes last: once it is there, everything else is too. */
const COPIED = ["userAssets", "Local Storage", "prefs.json"];

export function carryOver(from: string, to: string) {
  if (!fs.existsSync(path.join(from, "prefs.json")) || fs.existsSync(path.join(to, "prefs.json"))) return;
  fs.mkdirSync(to, { recursive: true });
  for (const name of COPIED) {
    if (!fs.existsSync(path.join(from, name))) continue;
    try {
      fs.cpSync(path.join(from, name), path.join(to, name), {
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
