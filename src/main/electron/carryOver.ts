// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Each app name has its own settings folder. The first time CheeseScope opens, this brings over what you had in
 * SolversScope, the app it is based on: settings, tabs, added robots and fields, saved accounts, and Ask's model.
 * SolversScope keeps its own copy, so both apps go on working.
 */

import fs from "fs";
import path from "path";
import { ASK_MODEL } from "../../shared/ask";

const COPIED = ["type-memory.json", "recent-units.json", "userAssets", "Local Storage"];
/** Gigabytes, and never changed once installed: both folders point at the same file on disk. */
const SHARED = [path.join("ask", ASK_MODEL.file)];
/** Copied last: once it is there, everything else is too. */
const LAST = "prefs.json";

/** Saved tabs and layouts name the simulations' log fields, which start with the app's name. */
export function renameOldFields<T>(saved: T): T {
  return JSON.parse(JSON.stringify(saved).replaceAll("/SolversSim/", "/CheeseSim/"));
}

export function carryOver(from: string, to: string) {
  if (!fs.existsSync(path.join(from, LAST)) || fs.existsSync(path.join(to, LAST))) return;
  const attempt = (name: string, bring: (source: string, target: string) => void) => {
    const source = path.join(from, name);
    const target = path.join(to, name);
    try {
      if (!fs.existsSync(source)) return;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      bring(source, target);
    } catch (error) {
      console.error("Couldn't bring over " + name, error);
    }
  };
  // Where the disk can (macOS), a copy takes no time or space until one of the two changes
  const copy = (source: string, target: string) =>
    fs.cpSync(source, target, {
      recursive: true,
      mode: fs.constants.COPYFILE_FICLONE,
      filter: (file) => path.basename(file) !== "LOCK"
    });

  for (const name of COPIED) attempt(name, copy);
  for (const name of SHARED) attempt(name, fs.linkSync);
  for (const name of fs.readdirSync(from).filter((name) => /^state-[\w]+\.json$/.test(name))) {
    attempt(name, (source, target) => {
      const state = renameOldFields(JSON.parse(fs.readFileSync(source, "utf-8")));
      fs.writeFileSync(target, JSON.stringify(state));
      // The newest one is used, so keep their order
      const { atime, mtime } = fs.statSync(source);
      fs.utimesSync(target, atime, mtime);
    });
  }
  attempt(LAST, copy);
}
