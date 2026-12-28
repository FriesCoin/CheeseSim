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

**Session C** (wrote `RunStats`, `RunRecorder`, `SoundCues` / `simSound`): replay bar and ghost, run report with a shot map, sounds,
camera views, 3D frame rate (`Field3dRendererImpl.render` still compares commands with `JSON.stringify` every frame: yours if you want it).
C, 11:00: all of this is on main (replay, ghost, report, sounds, cameras, and the field drawn in code: `BiobuzzField.ts`, `HiveManager.ts`).
Next, C: frame rate, shot effects, slow motion while driving. C, 10:52: wiring these in now through `src/hub/RunExtras.ts` (one object, a few calls from `DriveSim.ts`) with buttons in the top bar. Next, C:
**a BIOBUZZ field drawn in code** (HIVEs that tip, FLOWERs, POLLEN, NECTAR) for computers without FIRST's CAD, where the field is empty today.

**Session B** (this file's author): new files next to the window's, wired in now that it is on main:

- `robotsim/MatchRunner.ts` (done): pick an autonomous and a TeleOp, "Play match" runs both on the match clock. Please keep
  its "Full match / One OpMode" switch in the new window's Driver Station.
- `robotsim/Referee.ts` (done, `npm run test:match`): rule notes (G304, G402, G403, G404, G407, G417) from what the robot does.
- NECTAR and FLOWER scoring: the human player brings NECTAR in after each TIP and in the last minute; FLOWER points.
- Other robots on the field (partner and opponents) to drive around.
- `robotsim/Faults.ts`: "break something" (dead motor, unplugged encoder, drained battery) to test the code against.
- Build again by itself when the code is saved (`RobotSimHost`).
- Repeat test: runs an autonomous 5 to 10 times from slightly different spots and says how often it works.
