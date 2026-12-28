// Copyright (c) 2021-2026 Littleton Robotics
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** The 3D models the app can draw: fields and robots (assetLoader.ts finds them, each with a config.json). */
export interface CheeseScopeAssets {
  field3ds: Config3dField[];
  robots: Config3dRobot[];
}

export interface Config3dField {
  name: string;
  path: string;
  id: string;
  /** Draw the lines between the tiles (for models without them). */
  useGrid: boolean;
  rotations: Config3d_Rotation[];
  position: [number, number, number];
  widthInches: number;
  heightInches: number;
  /** Where the drivers stand: blue left, blue right, red left, red right (m). */
  driverStations: [number, number][];
  gamePieces: Config3dField_GamePiece[];
}

export interface Config3dField_GamePiece {
  name: string;
  rotations: Config3d_Rotation[];
  position: [number, number, number];
  stagedObjects: string[];
}

export interface Config3dRobot {
  name: string;
  path: string;
  disableSimplification: boolean;
  rotations: Config3d_Rotation[];
  position: [number, number, number];
  cameras: Config3dRobot_Camera[];
  components: Config3dRobot_Component[];
  /** Robots split into moving parts (cadParts.ts): what each one is, its nodes in the original CAD, and that CAD's name. */
  split?: { from: string; names: string[]; nodes: number[][] };
}

export interface Config3dRobot_Camera {
  name: string;
  rotations: Config3d_Rotation[];
  position: [number, number, number];
  resolution: [number, number];
  fov: number;
}

export interface Config3dRobot_Component {
  zeroedRotations: Config3d_Rotation[];
  zeroedPosition: [number, number, number];
}

export interface Config3d_Rotation {
  axis: "x" | "y" | "z";
  degrees: number;
}

const IN = 0.0254;
export const DEFAULT_DRIVER_STATIONS: [number, number][] = [
  [111 * IN, -24 * IN],
  [111 * IN, 24 * IN],
  [-111 * IN, 24 * IN],
  [-111 * IN, -24 * IN]
];

/** Drawn in code (BiobuzzField.ts) when FIRST's own field model isn't installed. */
export const DRAWN_FIELD: Config3dField = {
  name: "BIOBUZZ",
  path: "",
  id: "FTC:Drawn BIOBUZZ",
  useGrid: false,
  rotations: [],
  position: [0, 0, 0],
  widthInches: 144,
  heightInches: 144,
  driverStations: DEFAULT_DRIVER_STATIONS,
  gamePieces: []
};
