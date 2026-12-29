// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Checks that people keep their robot and settings when the app gets another name (part of `npm run test:sim`). */

import fs from "fs";
import os from "os";
import path from "path";
import { carryOver } from "../../src/main/electron/carryOver";

export function carryOverTests(check: (name: string, ok: boolean, info?: string) => void) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cheesesim carry é-"));
  const at = (name: string) => path.join(root, name);
  const write = (name: string, text: string) => {
    fs.mkdirSync(path.dirname(at(name)), { recursive: true });
    fs.writeFileSync(at(name), text);
  };
  const read = (name: string) => (fs.existsSync(at(name)) ? fs.readFileSync(at(name), "utf-8") : null);
  const start = (name: string) => carryOver([at("CheeseScope"), at("SolversScope")], at(name));

  start("First");
  check("the first start on a new computer makes nothing up", !fs.existsSync(at("First")));
  write("SolversScope/Local Storage/leveldb/1.log", "older robot");
  start("FromOldest");
  write("CheeseScope/Local Storage/leveldb/1.log", "robot");
  write("CheeseScope/Local Storage/leveldb/LOCK", "");
  write("CheeseScope/prefs.json", "{}");
  write("CheeseScope/userAssets/Robot_Ours/model.glb", "cad");
  write("CheeseScope/Cache/big", "not this");
  start("CheeseSim");
  check(
    "the robot, its CAD and the settings come along from the newest app there was, and nothing else",
    read("FromOldest/Local Storage/leveldb/1.log") === "older robot" &&
      read("CheeseSim/Local Storage/leveldb/1.log") === "robot" &&
      read("CheeseSim/prefs.json") === "{}" &&
      read("CheeseSim/userAssets/Robot_Ours/model.glb") === "cad" &&
      read("CheeseSim/Local Storage/leveldb/LOCK") === null &&
      read("CheeseSim/Cache/big") === null
  );
  write("CheeseSim/Local Storage/leveldb/1.log", "changed since");
  start("CheeseSim");
  check("it happens only once", read("CheeseSim/Local Storage/leveldb/1.log") === "changed since");
  fs.rmSync(root, { recursive: true, force: true });
}
