// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Checks when a build may be skipped (part of `npm run test:sim`). */

import fs from "fs";
import os from "os";
import path from "path";
import BuildCache, { fingerprint } from "../../src/main/robotSim/buildCache";

export function buildCacheTests(check: (name: string, ok: boolean, info?: string) => void) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cheesescope-test-"));
  const write = (name: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  };
  write("init.gradle", "script");
  write("robot/TeamCode/src/A.java", "class A {}");
  write("robot/TeamCode/build.gradle", "apply from: '../build.common.gradle'\nimplementation 'a:b:1.2.3'");
  write("robot/TeamCode/build/classes/A.class", "x");
  const project = path.join(root, "robot");
  const now = () => fingerprint(project, path.join(root, "init.gradle"));
  const cache = new BuildCache(root, project);
  const classpath = [
    "CLASSES " + path.join(project, "TeamCode/build/classes"),
    "CLASSES " + path.join(project, "none")
  ];
  const key = now();
  cache.set(key, classpath);
  check("unchanged code isn't built again", key !== null && now() === key && cache.get(key)?.length === 2);
  write("robot/TeamCode/build/classes/B.class", "y");
  write("robot/.git/index", "z");
  check("what builds and git write doesn't count as a change", now() === key);
  write("robot/TeamCode/src/B.java", "class B {}");
  check("a new file is built", now() !== key && cache.get(now()) === null);
  fs.rmSync(path.join(project, "TeamCode/src/B.java"));
  fs.rmSync(path.join(project, "TeamCode/build/classes"), { recursive: true });
  check("a cleaned project is built", now() === key && cache.get(key) === null);
  write("robot/TeamCode/build.gradle", "implementation 'a:b:1.+'");
  check("a library that can change by itself: always built", now() === null && cache.get(null) === null);
  fs.rmSync(root, { recursive: true });
}
