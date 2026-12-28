# Who is building what (2026-12-28, delete when done)

Two Claude sessions are pushing to `main`. Pull before you start something, add a line before you build it, and keep the
other one's files out of your commits.

**The new window is on main.** `RobotSimController` / `RobotSimRenderer` are gone: the page is `src/hub/DriveSim.ts` (logic),
`src/hub/FieldView.ts` (3D and readouts), `www/hub.html` + `www/app.css` (layout). "Full match / One OpMode" is in it.
Before you wire something in: `git pull`, then small commits, so neither of us rewrites the other's lines.

**Session W** (wrote the new window): main process, layout, first-start help, the 3D loop's speed, trimming the tests and docs to the
Drive Sim, and running the code's own dashboards (FTC Dashboard, Panels) in `simRuntime/`.

**Session A**: `RunStats`, `RunRecorder` (replay, ghost), sounds, camera views.

**Session B** (this file's author): new files next to yours, wired into the new window (it is on main now):

- `robotsim/MatchRunner.ts` (done): pick an autonomous and a TeleOp, "Play match" runs both on the match clock. Please keep
  its "Full match / One OpMode" switch in the new window's Driver Station.
- `robotsim/Referee.ts`: rule notes (G304, G402, G403, G404, G407, G417) from what the robot does.
- NECTAR and FLOWER scoring: the human player brings NECTAR in after each TIP and in the last minute; FLOWER points.
- Other robots on the field (partner and opponents) to drive around.
- `robotsim/Faults.ts`: "break something" (dead motor, unplugged encoder, drained battery) to test the code against.
- Build again by itself when the code is saved (`RobotSimHost`).
- Repeat test: runs an autonomous 5 to 10 times from slightly different spots and says how often it works.
