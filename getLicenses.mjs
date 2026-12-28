// Copyright (c) 2021-2026 Littleton Robotics
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Collects the licenses of what is inside the app into ThirdPartyLicenses.txt, for the installers. */

import fs from "fs";
import path from "path";

/** Packages whose code is in the bundles, or that the app runs on. The rest are only tools. */
const SHIPPED = ["camera-controls", "electron", "three"];

const licenses = SHIPPED.map((name) => {
  const folder = path.join("node_modules", name);
  const file = fs.readdirSync(folder).find((entry) => /^licen[sc]e/i.test(entry));
  if (file === undefined) throw new Error("No license file in " + folder);
  return { name, text: fs.readFileSync(path.join(folder, file), "utf-8") };
});
for (const file of fs.readdirSync("licenses")) {
  if (file.endsWith(".txt")) {
    licenses.push({ name: file.slice(0, -4), text: fs.readFileSync(path.join("licenses", file), "utf-8") });
  }
}
licenses.sort((a, b) => a.name.localeCompare(b.name));
fs.writeFileSync(
  "ThirdPartyLicenses.txt",
  licenses.map(({ name, text }) => "---------- " + name + " ----------\n\n" + text.trim() + "\n").join("\n")
);
console.log("Saved " + licenses.length + " licenses");
