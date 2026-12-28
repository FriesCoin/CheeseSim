// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

// electron-builder's beforePack hook: stops an installer that would be missing the field or its HIVEs. FIRST's CAD lives
// only in lite/static/bundledAssets (gitignored), so a fresh clone can't ship it.
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const MODELS = ["Field3d_20262027FTCFieldV1", "Field3d_BioBuzzSim", "Robot_BioBuzzHiveRed", "Robot_BioBuzzHiveBlue"];
const REQUIRED = [
  ...MODELS.map((name) => "lite/static/bundledAssets/" + name),
  "bundledAssets/Robot_BioBuzzCad",
  "www/textures/biobuzz-sign.webp",
  "ThirdPartyLicenses.txt"
];

exports.default = async function () {
  const missing = REQUIRED.filter((name) => !fs.existsSync(path.join(root, name)));
  if (missing.length > 0) throw new Error("Missing for the installer (see BUILDING.md): " + missing.join(", "));
};
