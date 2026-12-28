// Copyright (c) 2021-2026 Littleton Robotics
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import fs from "fs";
import path from "path";
import { CheeseScopeAssets } from "../../shared/CheeseScopeAssets";
import { parseField, parseRobot, sortAssets } from "../assetUtil";
import { BUNDLED_ASSETS, FIELD_ASSETS, USER_ASSETS } from "./ElectronConstants";
import { getPreferences } from "./settings";

/** The only models used from that folder: it can hold other seasons' fields and FRC robots too. */
const FIELD_MODELS = [
  "Field3d_BioBuzzSim",
  "Field3d_20262027FTCFieldV1",
  "Robot_BioBuzzHiveRed",
  "Robot_BioBuzzHiveBlue",
  "Robot_FTCDriveBaseV2"
];

/** The folder for your own robot CAD. */
export function getUserAssetsPath() {
  return getPreferences().userAssetsFolder ?? USER_ASSETS;
}

/** Finds every field and robot model: yours first, then the ones that come with the app. */
export function loadAssets(): CheeseScopeAssets {
  const assets: CheeseScopeAssets = { field3ds: [], robots: [] };
  for (const parent of [getUserAssetsPath(), BUNDLED_ASSETS, FIELD_ASSETS]) {
    if (!fs.existsSync(parent)) continue;
    for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
      const isField = entry.name.startsWith("Field3d_");
      if (!entry.isDirectory() || (!isField && !entry.name.startsWith("Robot_"))) continue;
      if (parent === FIELD_ASSETS && !FIELD_MODELS.includes(entry.name)) continue;
      const folder = path.join(parent, entry.name);
      let raw: unknown;
      try {
        raw = JSON.parse(fs.readFileSync(path.join(folder, "config.json"), "utf-8"));
      } catch {
        continue;
      }
      // model.glb, then model_0.glb, model_1.glb... for its game pieces or moving parts
      const complete = (extra: number) =>
        ["model.glb", ...Array.from({ length: extra }, (_, i) => "model_" + i + ".glb")].every((name) =>
          fs.existsSync(path.join(folder, name))
        );
      const model = encodePath(path.join(folder, "model.glb"));
      if (isField) {
        const field = parseField(raw);
        if (field !== null && complete(field.gamePieces.length)) assets.field3ds.push({ ...field, path: model });
      } else {
        const robot = parseRobot(raw);
        if (robot !== null && complete(robot.components.length)) assets.robots.push({ ...robot, path: model });
      }
    }
  }
  return sortAssets(assets);
}

/** A file path as part of a URL (the drive letter on Windows stays as it is). */
function encodePath(file: string): string {
  return file
    .split(path.sep)
    .map((part, i) => (i === 0 && part.endsWith(":") ? part : encodeURIComponent(part)))
    .join(path.sep);
}
