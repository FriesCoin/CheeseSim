// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Checks that an error leads to the team's own line (part of `npm run test:sim`). */

import { buildLine, crashLine, shortError } from "../../src/shared/codeErrors";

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
}
