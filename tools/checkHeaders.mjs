// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Every source file says whose it is: the license asks for it, and it is easily lost when files are split or moved. */

import { execSync } from "child_process";
import fs from "fs";

const files = execSync("git ls-files src www simRuntime test tools *.mjs", { encoding: "utf-8" }).split("\n");
const missing = files.filter(
  (file) =>
    /\.(ts|js|mjs|cjs|java|css|html)$/.test(file) &&
    !file.includes("/examples/") && // Code for teams to copy
    fs.existsSync(file) &&
    !fs.readFileSync(file, "utf-8").slice(0, 400).includes("Copyright (c)")
);
if (missing.length > 0) {
  console.log("No copyright notice at the top of:\n  " + missing.join("\n  "));
  process.exit(1);
}
console.log("Copyright notices: all there");
