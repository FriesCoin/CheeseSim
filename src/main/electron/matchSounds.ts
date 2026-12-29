// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The team's own recordings of the match sounds, if it has any. FIRST's are part of its scoring software and can't be shared with
 * the app, but a team that has them can put them in this folder.
 */

import { app, dialog, shell } from "electron";
import fs from "fs";
import path from "path";

const LARGEST = 60e6;
const SOUND = /\.(wav|mp3|ogg|m4a)$/i;

const READ_ME = `Put your own match sounds here and CheeseScope plays them instead of its own.

A recording of a whole match can have any name: CheeseScope finds the sounds in it. Dropping it on CheeseScope's window does
the same as putting it here.

Single sounds need these names (.wav, .mp3, .ogg or .m4a). Any you leave out keep CheeseScope's sound:

  3-2-1               the countdown
  charge              AUTO starts
  endauto             AUTO ends
  pickup              pick up your controllers
  firebell            TELEOP starts
  chime               one minute left
  factwhistle         20 seconds left
  endmatch            the end
  fogblast            the match was stopped

To go back to CheeseScope's own sounds, delete your files. They are read when CheeseScope starts, and when you come back to its window from this folder.
`;

const folder = () => path.join(app.getPath("userData"), "matchSounds");

export function readMatchSounds(): Record<string, Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  try {
    for (const name of fs.readdirSync(folder())) {
      const file = path.join(folder(), name);
      if (SOUND.test(name) && fs.statSync(file).size < LARGEST) files[name] = fs.readFileSync(file);
    }
  } catch {
    // No folder: the app's own sounds
  }
  return files;
}

/** Keeps a copy of a sound somebody dropped on the window, in place of the last one with that name. */
export function addMatchSound(file: string, name: string): boolean {
  const type = SOUND.exec(file)?.[0].toLowerCase();
  if (type === undefined || !/^[a-z0-9]+$/.test(name)) return false;
  try {
    const sound = fs.readFileSync(file); // First: it can be the one that is replaced
    fs.mkdirSync(folder(), { recursive: true });
    for (const old of fs.readdirSync(folder())) {
      if (SOUND.test(old) && path.parse(old).name.toLowerCase() === name) fs.rmSync(path.join(folder(), old));
    }
    fs.writeFileSync(path.join(folder(), name + type), sound);
    return true;
  } catch (error) {
    dialog.showErrorBox("This sound couldn't be saved", String(error));
    return false;
  }
}

export function showMatchSounds() {
  fs.mkdirSync(folder(), { recursive: true });
  fs.writeFileSync(path.join(folder(), "README.txt"), READ_ME);
  shell.openPath(folder());
}
