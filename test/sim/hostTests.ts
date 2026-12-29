// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Checks what happens to the robot code's process when things go wrong (part of `npm run test:sim`): a small script plays the team's
 * code, and another one its Gradle. Not on Windows, which can't run them.
 */

import fs from "fs";
import os from "os";
import path from "path";
import { RobotSimHost, androidStudios } from "../../src/main/robotSim/RobotSimHost";
import type { FromSim } from "../../src/shared/physics/robotsim/messages";

/** "Crash" ends with an error in a file of the team's, "Stuck" never stops. */
const ROBOT = `
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
let op = "";
require("readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.t === "init") send({ t: "state", s: "init", name: (op = m.name) });
  if (m.t === "start" && op === "Crash")
    send({ t: "state", s: "stopped", name: op, err: "Oops", stack: "Oops\\n\\tat org.firstinspires.ftc.teamcode.Main.runOpMode(Main.java:88)" });
  if (m.t === "stop" && op === "Stuck") {
    send({ t: "fatal", s: "It didn't stop" });
    process.exit(3);
  }
}).on("close", () => process.exit(0));
send({ t: "hello" });
send({ t: "ready", ops: [], devices: [] });
`;

export async function hostTests(check: (name: string, ok: boolean, info?: string) => void) {
  if (process.platform === "win32") return;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cheesesim host é-"));
  const at = (name: string) => path.join(root, name);
  const write = (name: string, text: string) => {
    fs.mkdirSync(path.dirname(at(name)), { recursive: true });
    fs.writeFileSync(at(name), text, { mode: 0o755 });
  };
  write("jdk/release", 'JAVA_VERSION="21.0.0"');
  write("jdk/bin/javac", "#!/bin/sh\nexit 0\n");
  write("jdk/bin/java", `#!/bin/sh\nexec "${process.execPath}" "${at("robot.cjs")}"\n`);
  write("robot.cjs", ROBOT);
  write("robot/gradlew", 'echo "SSCP DONE"\n');
  write("robot/TeamCode/build.gradle", "apply from: '../build.common.gradle'");
  write("robot/TeamCode/src/main/java/Main.java", "class Main {}");

  new RobotSimHost(path.resolve("simRuntime"), at("cache"), () => {}).dispose(); // As the app does it

  for (const app of ["Android Studio Preview.app", "Android Studio.app", "Notes.app"]) write("apps/" + app + "/x", "");
  const studios = androidStudios(at("apps")).map((app) => path.basename(app));
  check(
    "Android Studio is found under its other names too, the plain one first",
    studios.join() === "Android Studio.app,Android Studio Preview.app",
    studios.join(", ")
  );

  const said: FromSim[] = [];
  const host = new RobotSimHost(
    path.resolve("simRuntime"),
    at("cache"),
    (m) => m.t !== "view" && said.push(m),
    () => at("jdk")
  );
  /** Waits for a message that wasn't there before. */
  const next = async (fits: (m: FromSim) => boolean, what: () => void, seconds = 15): Promise<FromSim | null> => {
    const from = said.length;
    what();
    for (const end = Date.now() + seconds * 1000; Date.now() < end; ) {
      const found = said.slice(from).find(fits);
      if (found !== undefined) return found;
      await new Promise((done) => setTimeout(done, 10));
    }
    return null;
  };
  const ready = (m: FromSim) => m.t === "status" && m.s === "ready";
  const error = (m: FromSim) => m.t === "status" && m.s === "error";
  const stopped = (m: FromSim) => m.t === "state" && m.s === "stopped";
  const begin = (name: string) => {
    host.handle({ t: "init", cls: name, name });
    host.handle({ t: "start" });
  };
  const build = () => host.handle({ t: "build" });

  host.handle({ t: "project", folder: at("robot") });
  check("code in a folder with a space and an accent loads", (await next(ready, build)) !== null);
  const crash = await next(stopped, () => begin("Crash"));
  check(
    "a crash leads to the file in the project",
    crash?.t === "state" && crash.err === "Oops" && crash.at?.file === at("robot/TeamCode/src/main/java/Main.java"),
    JSON.stringify(crash)
  );
  begin("Stuck");
  const from = said.length;
  const again = await next(ready, () => host.handle({ t: "stop" }));
  const last = said.slice(from).find(stopped);
  const why = said.find(error);
  check(
    "code that doesn't stop is started again, and its OpMode says why",
    again !== null && why?.t === "status" && last?.t === "state" && last.err === why.text,
    JSON.stringify(last)
  );

  fs.renameSync(at("robot"), at("moved"));
  const lost = await next(stopped, () => begin("Crash"));
  check("a crash after the project was moved still says so", lost?.t === "state" && lost.at?.line === 88);
  const gone = await next(error, build);
  check("a project that was moved is asked for again", gone?.t === "status" && gone.text.includes("anymore"));

  write("moved/gradlew", `echo $$ > "${at("pid")}"\nexec sleep 30\n`);
  host.handle({ t: "project", folder: at("moved") });
  build();
  while (!fs.existsSync(at("pid")) || fs.readFileSync(at("pid"), "utf-8") === "")
    await new Promise((done) => setTimeout(done, 10));
  const pid = Number(fs.readFileSync(at("pid"), "utf-8"));
  host.dispose();
  let running = true;
  for (let i = 0; i < 200 && running; i++) {
    await new Promise((done) => setTimeout(done, 10));
    try {
      process.kill(pid, 0);
    } catch {
      running = false;
    }
  }
  check("a build ends with the app", !running);
  fs.rmSync(root, { recursive: true, force: true });
}
