// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Checks that an error leads to the team's own line (part of `npm run test:sim`). */

import { buildLine, crashLine, missingDevice, shortBuild, shortError } from "../../src/shared/codeErrors";
import { readRobotConfig, writeRobotConfig } from "../../src/shared/physics/robotsim/RobotSetup";
import { teamRobot } from "../../src/shared/physics/robotsim/TeamRobot";
import { cornerOf, linkWheels } from "../../src/shared/physics/robotsim/wheelNames";

export function codeErrorsTests(check: (name: string, ok: boolean, info?: string) => void) {
  const crash = `java.lang.NullPointerException: Cannot invoke "DcMotorEx.setPower(double)" because "this.arm" is null
	at com.qualcomm.robotcore.hardware.HardwareMap.get(HardwareMap.java:213)
	at java.base/java.util.Optional.orElseThrow(Optional.java:403)
	at org.firstinspires.ftc.teamcode.subsystems.Arm.set(Arm.java:41)
	at org.firstinspires.ftc.teamcode.Main.runOpMode(Main.java:88)
	at com.qualcomm.robotcore.eventloop.opmode.LinearOpMode.internalRunOpMode(LinearOpMode.java:199)`;
  const at = crashLine(crash);
  check(
    "a crash leads to the first line of the team's own code",
    at?.file === "Arm.java" && at.line === 41,
    JSON.stringify(at)
  );
  check("a crash inside the SDK alone leads nowhere", crashLine(crash.split("\n").slice(0, 3).join("\n")) === null);
  check(
    "an error is shown without its package",
    shortError(crash).startsWith("NullPointerException: Cannot invoke") &&
      shortError("Plain text. Here") === "Plain text. Here",
    shortError(crash)
  );
  const java = buildLine(
    "> Task :TeamCode:compileDebugJavaWithJavac FAILED\n/Users/x/My Robot/TeamCode/src/A.java:23: error: ';' expected\n"
  );
  const kotlin = buildLine("e: file:///Users/x/TeamCode/src/B.kt:7:12 Unresolved reference 'foo'.");
  const windows = buildLine("C:\\robot\\TeamCode\\src\\A.java:5: error: cannot find symbol");
  check(
    "a failed build leads to its first file and line",
    java?.file === "/Users/x/My Robot/TeamCode/src/A.java" &&
      java.line === 23 &&
      kotlin?.file === "/Users/x/TeamCode/src/B.kt" &&
      kotlin.line === 7 &&
      windows?.file === "C:\\robot\\TeamCode\\src\\A.java" &&
      windows.line === 5,
    JSON.stringify([java, kotlin, windows])
  );
  const short = shortBuild(
    "/Users/x/My Robot/TeamCode/src/A.java:23: error: ';' expected\n    int a = 1\n             ^\n1 error\n" +
      "C:\\robot\\src\\A.java:5: error: cannot find symbol\ne: file:///Users/x/src/B.kt:7:12 Unresolved reference 'foo'."
  );
  check(
    "a failed build is shown without the way to each file",
    short ===
      "A.java, line 23: ';' expected\n    int a = 1\n             ^\n1 error\n" +
        "A.java, line 5: cannot find symbol\nB.kt, line 7: Unresolved reference 'foo'.",
    short
  );
  check(
    "an error about missing hardware gives its name",
    missingDevice(
      'IllegalArgumentException: Unable to find a hardware device with name "leftFront" and type DcMotorEx'
    ) === "leftFront" && missingDevice("NullPointerException") === null
  );

  const corners = {
    "front left": ["FL", "leftFront", "front_left_drive", "frontleft", "motorFL", "FLMotor", "lf"],
    "front right": ["rightFrontDrive", "fr", "RF", "drive-front-right"],
    "back left": ["backLeft", "leftRear", "rl", "BLDrive", "leftBack"],
    "back right": ["rearRight", "br", "rr", "rightBackMotor"]
  };
  const wrong = Object.entries(corners).flatMap(([corner, names]) => names.filter((n) => cornerOf(n) !== corner));
  const silent = ["intake", "leftSlide", "armMotor", "launchMotor2", "par0", "frontIntake"].filter(
    (n) => cornerOf(n) !== null
  );
  check(
    "wheel motors are known by the names teams give them",
    wrong.length + silent.length === 0,
    [...wrong, ...silent].join()
  );

  // Another robot's configuration: its motors end up on the right wheels
  const other = teamRobot();
  const names: Record<string, string> = { FL: "leftFront", FR: "rightFront", BL: "leftBack", BR: "rightBack" };
  for (const device of other.devices) device.name = names[device.name] ?? device.name;
  const setup = teamRobot();
  Object.assign(setup, readRobotConfig(writeRobotConfig(other), setup));
  const linked = linkWheels(setup);
  const wheelOf = (name: string) => setup.mechanisms.find((m) => m.drives[0]?.device === name)?.wheels[0];
  check(
    "after taking over a configuration each wheel has its own motor",
    linked.length === 4 &&
      wheelOf("leftFront")!.x > 0 &&
      wheelOf("leftFront")!.y > 0 &&
      wheelOf("rightBack")!.x < 0 &&
      wheelOf("rightBack")!.y < 0,
    linked.join("; ")
  );
}
