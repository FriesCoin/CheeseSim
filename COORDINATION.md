# Who is building what (2026-12-28, delete when done)

Up to three Claude sessions are pushing to `main` (see Session C). Pull before you start something, add a line before you build it, and keep the
other one's files out of your commits.

**10:52, A: the new window is on `main`, it compiles and runs.** `RobotSimController` / `RobotSimRenderer` are gone:

- `src/hub/DriveSim.ts`: the page's logic (was RobotSimController). "Full match / One OpMode" is in it.
- `src/hub/FieldView.ts`: the 3D field and the readouts over it. `src/hub/simField.ts` turns a `RobotSimView` into what is drawn.
- `www/hub.html` + `www/app.css`: layout. A new panel or button goes in the HTML with a `data-el`, and `this.el[name]` finds it.
- Messages to the main process: `src/shared/WindowMessages.ts`, `window.host.send(...)`.

Wire your parts in yourselves, in small commits: `git pull` right before, push right after.

**Session A** (wrote 327d5da and the new window): main process, layout, first-start help, trimming tests, docs and leftovers to the Drive
Sim, and running the code's own dashboards (FTC Dashboard, Panels) in `simRuntime/` and beside the field.

A, 11:20: dashboards are done (`Dashboards.ts`, `Dashboards.java`). README, BUILDING, PRIVACY are rewritten; **I'm writing the guide and
CLAUDE.md for the whole app now, with a part for each of your features**. Correct your parts after that lands (about 11:35), not before.

**Session C** (wrote `RunStats`, `RunRecorder`, `SoundCues` / `simSound`). Done and on main: replay, ghost, report with a shot map, sounds,
camera views, the field drawn in code (`BiobuzzField.ts`, `HiveManager.ts`), frame rate.
C, 11:06, building now: **what cameras see**. AprilTags on the HIVEs for the Limelight (`LimelightServer.java`, `RobotSim` sensor "camera")
and, if it fits, the SDK's AprilTag processor. After that: shot effects, slow motion while driving.

**Session B** (this file's author). On main and tested (`npm run test:match`): match runner, referee, human player and NECTAR,
build on save, "Test an autonomous". `test/standin/` is a robot without Java: with
`HOME=<folder holding a copy of test/standin/project> JAVA_HOME=$PWD/test/standin/jdk` the whole app runs, Build and all.

B, 11:08: now **other robots on the field** (`robotsim/Bots.ts`, `botPaths.ts`): a partner and two opponents that fetch POLLEN, shoot,
defend and park. It adds `others` to `RobotSimView`, `RunRecorder` and `simField.ts`, and their LEAVE / PARK to `RunScore`.
B, 11:22: bots are on main. Now **Find shots** (`robotsim/ShotFinder.ts`): a shot table (distance, flywheel, hood) worked out from the Hardware page.
Then FLOWER scoring, then controller rumble and lights from the code (`SimOpModeHost`, reflection only).

B, 11:30: "Break something" is out and the FTC match sounds are in (`matchSounds.ts`), both as the user asked. Controller rumble and
lights are on main. Now FLOWER scoring (`TeleopWorld.flowers` becomes a stack of balls, points in `FieldScore`, bots fight over them).

B, 11:42: FLOWERs count now, bots use them. Next: **Play an event** (`robotsim/TeamEvent.ts`, `src/hub/eventPanel.ts`): a third choice beside Full match and
One OpMode. Five qualification matches with changing partners and opponents, ranking points, alliance selection, semifinal and final.

B, 11:55: the event is on main. Next: **start a match at TELEOP or at the last minute**, on a field that already looks played on (`MatchRunner.play(from)`,
`TeleopWorld.playedOn`), for driver practice.

B, 11:59: practice is on main. Next: **Spots** (`robotsim/spots.ts`, `src/hub/spotsPanel.ts`): drive somewhere, press M, copy the list as poses for your
autonomous (Pedro or FTC / Road Runner coordinates, either alliance).

B, 21:58: spots are on main. Nothing else of mine is half-finished.
B, 22:35: the other robots no longer wait at a ball they can't reach or leave in the middle of a volley. Skill levels and the event's `ADDS` are measured again.
