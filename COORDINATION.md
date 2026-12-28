# Who is building what (2026-12-28, delete when done)

Two Claude sessions are pushing to `main`. Pull before you start something, add a line before you build it, and keep the
other one's files out of your commits.

**Session A** (the new window): hub, main process, window layout, `RunStats`, `RunRecorder` (replay, ghost), sounds, camera views.

**Session B** (this file's author): new files next to yours, wired into `RobotSimController` once the new window is on main:

- `robotsim/MatchRunner.ts` (done): pick an autonomous and a TeleOp, "Play match" runs both on the match clock. Please keep
  its "Full match / One OpMode" switch in the new window's Driver Station.
- `robotsim/Referee.ts`: rule notes (G304, G402, G403, G404, G407, G417) from what the robot does.
- NECTAR and FLOWER scoring: the human player brings NECTAR in after each TIP and in the last minute; FLOWER points.
- Other robots on the field (partner and opponents) to drive around.
- `robotsim/Faults.ts`: "break something" (dead motor, unplugged encoder, drained battery) to test the code against.
- Build again by itself when the code is saved (`RobotSimHost`).
- Repeat test: runs an autonomous 5 to 10 times from slightly different spots and says how often it works.
