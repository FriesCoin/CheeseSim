// Copyright (c) 2021-2026 Littleton Robotics
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

export type GraphicsMode = "low-power" | "standard" | "cinematic";
export type Theme = "dark" | "light";

/** The settings, saved in prefs.json (src/main/electron/settings.ts). */
export default interface Preferences {
  theme: Theme;
  graphics: GraphicsMode;
  /** Where your own robot CAD is kept (null = the usual folder). */
  userAssetsFolder: string | null;
}
