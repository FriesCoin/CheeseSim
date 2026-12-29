// Copyright (c) 2021-2026 Littleton Robotics
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

const banner =
  "// Copyright (c) 2021-2026 Littleton Robotics, FTC Team 23511 Seattle Solvers & FTC Team 11997 Chopped Cheese in Space\n" +
  "//\n// Use of this source code is governed by a BSD\n// license that can be found in the LICENSE file\n" +
  "// at the resources directory of this application.\n";

/** @returns {import("rolldown").RolldownOptions} */
const bundle = (input, node) => ({
  input: input.map((file) => "src/" + file),
  platform: node ? "node" : "browser",
  external: node ? ["electron"] : [],
  output: {
    dir: "bundles/",
    chunkFileNames: "chunk/[name].js",
    format: node ? "cjs" : "es",
    banner,
    minify: "dce-only"
  }
});

export default [
  bundle(["main/electron/main.ts"], true),
  bundle(["preload.ts"], true),
  bundle(["main/robotSim/robotSimProcess.ts"], true),
  bundle(
    [
      "hub/hub.ts",
      "shared/renderers/field3d/workers/loadBots.ts",
      "shared/renderers/field3d/workers/loadField.ts",
      "shared/renderers/field3d/workers/loadRobot.ts"
    ],
    false
  )
];
