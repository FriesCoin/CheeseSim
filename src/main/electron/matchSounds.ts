// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The team's own recordings of the match sounds, if it has any. FIRST's are part of its scoring software and can't be shared with
 * the app, but a team that has them can put them in this folder.
 */

import { app, shell } from "electron";
import fs from "fs";
import path from "path";

const LARGEST = 20e6;

const READ_ME = `Put your own match sounds here and CheeseScope plays them instead of its own.

Use these names (.wav, .mp3, .ogg or .m4a). Any you leave out keep CheeseScope's sound:

  3-2-1               the countdown
  charge              AUTO starts
  endauto             AUTO ends
  pickup              pick up your controllers
  firebell            TELEOP starts
  chime               one minute left
  factwhistle         20 seconds left
  endmatch            the end
  fogblast            the match was stopped

They are read when CheeseScope starts, and when you come back to its window from this folder.
`;

const folder = () => path.join(app.getPath("userData"), "matchSounds");

export function readMatchSounds(): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  try {
    for (const name of fs.readdirSync(folder())) {
      const file = path.join(folder(), name);
      if (/\.(wav|mp3|ogg|m4a)$/i.test(name) && fs.statSync(file).size < LARGEST) files[name] = fs.readFileSync(file);
    }
  } catch {
    // No folder: the app's own sounds
  }
  return files;
}

export function showMatchSounds() {
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(path.join(folder(), "README.txt"), READ_ME);
  shell.openPath(folder());
}
