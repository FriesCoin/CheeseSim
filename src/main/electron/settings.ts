// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** The settings file: read once, written on every change. */

import fs from "fs";
import Preferences, { GraphicsMode } from "../../shared/Preferences";
import { PREFS_FILENAME } from "./ElectronConstants";

const GRAPHICS: GraphicsMode[] = ["low-power", "standard", "cinematic"];
let preferences: Preferences | null = null;

function read(): Preferences {
  let saved: Record<string, unknown> = {};
  try {
    saved = JSON.parse(fs.readFileSync(PREFS_FILENAME, "utf-8")) ?? {};
  } catch {
    // First start
  }
  // Older versions called it field3dModeAc
  const graphics = (saved.graphics ?? saved.field3dModeAc) as GraphicsMode;
  return {
    theme: saved.theme === "light" ? "light" : "dark",
    graphics: GRAPHICS.includes(graphics) ? graphics : "standard",
    userAssetsFolder: typeof saved.userAssetsFolder === "string" ? saved.userAssetsFolder : null
  };
}

export function getPreferences(): Preferences {
  return (preferences ??= read());
}

export function changePreferences(change: Partial<Preferences>): Preferences {
  preferences = { ...getPreferences(), ...change };
  fs.writeFileSync(PREFS_FILENAME, JSON.stringify(preferences, null, 2));
  return preferences;
}
