// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** What the window and the main process say to each other, over one message port. */

import type { CheeseSimAssets } from "./CheeseSimAssets";
import type { FromSim, ToSim } from "./physics/robotsim/messages";
import type { RobotSetup } from "./physics/robotsim/RobotSetup";
import type Preferences from "./Preferences";

/** What the page asks of the main process itself. Everything else goes on to the robot's process. */
export type HostRequest =
  | { t: "findProject" }
  | { t: "pickProject" }
  | { t: "pickConfig" }
  | { t: "openSetup" }
  | { t: "saveFile"; name: string; text: string; kind: "xml" | "json" }
  | { t: "splitCad"; robot: string; path: string; parts: { name: string; nodes: number[] }[] };

export type ToMain = {
  sim: ToSim | HostRequest;
  /** A dropped .glb file (null = ask for one). */
  "import-cad": string | null;
  /** Keep a sound file for the match clock, under this name. */
  "add-match-sound": { path: string; name: string };
  /** Dropped files of a field model (null = ask for them). */
  "import-field": string[] | null;
  guide: null;
  /** Changed on the main menu's Settings page. (The gear's menu changes them by itself) */
  "set-preferences": Partial<Pick<Preferences, "theme" | "graphics">>;
  "full-screen": boolean;
  /** The main menu was opened or closed. */
  "at-menu": boolean;
  quit: null;
  /** Shows one of the team's own files in the program they edit code in. */
  "open-code": string;
  "settings-menu": { x: number; y: number };
  "camera-menu": { cameras: string[]; position: [number, number]; selected: number; fov: number };
  alert: { title: string; text: string };
};

export type ToWindow = {
  assets: CheeseSimAssets;
  preferences: Preferences;
  fullscreen: boolean;
  version: string;
  /** Minimized or hidden: the robot runs on, but nothing needs drawing. */
  hidden: boolean;
  /** The team's own recordings of the match sounds, by file name. */
  "match-sounds": Record<string, Uint8Array>;
  sim: FromSim;
  "sim-setup": RobotSetup;
  /** A robot CAD was added: use it. */
  "sim-cad": string;
  camera: number;
  fov: number;
  /** How many pictures a second the screen shows (Hz). */
  screen: number;
  /** Shows or hides how many frames a second it draws. */
  "frame-rate": null;
};

export type Envelope<Messages> = { [K in keyof Messages]: { name: K; data: Messages[K] } }[keyof Messages];
