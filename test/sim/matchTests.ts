// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Checks a match in the Drive Sim: the score, the match clock, the referee and what happens on the field (`npm run test:match`). */

import {
  AllianceBalls,
  NO_POINTS,
  ballPoints,
  inLoadingZone,
  totalPoints,
  touchingWall,
  worldBalls
} from "../../src/shared/physics/FieldScore";
import { BIOBUZZ, cellMouth } from "../../src/shared/physics/GamePresets";
import { POLLEN_RADIUS } from "../../src/shared/physics/PiecePhysics";
import { FRAME, IN } from "../../src/shared/physics/RobotConstants";
import { FLOWER_SITES, TeleopWorld } from "../../src/shared/physics/TeleopWorld";
import HumanPlayer from "../../src/shared/physics/robotsim/HumanPlayer";
import MatchRunner from "../../src/shared/physics/robotsim/MatchRunner";
import Referee from "../../src/shared/physics/robotsim/Referee";
import RepeatTest, { RepeatRun, summarize } from "../../src/shared/physics/robotsim/RepeatTest";
import { emptySetup } from "../../src/shared/physics/robotsim/RobotSetup";
import { RobotSim, RobotSimView } from "../../src/shared/physics/robotsim/RobotSim";
import RunScore, { FieldMoment } from "../../src/shared/physics/robotsim/RunScore";
import ShotFinder, { shooterProblem, shotTableJava } from "../../src/shared/physics/robotsim/ShotFinder";
import TeamEvent, { MatchResult, YOU, rankingPoints, savedEvent } from "../../src/shared/physics/robotsim/TeamEvent";
import { teamRobot } from "../../src/shared/physics/robotsim/TeamRobot";
import { fieldNow } from "../../src/shared/physics/robotsim/fieldNow";
import { spotIn, spotsJava, turned } from "../../src/shared/physics/robotsim/spots";

let passes = 0;
let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passes++;
  else failures++;
  console.log((ok ? "PASS " : "FAIL ") + name + (detail === "" ? "" : "  " + detail));
}
const TEAM_FRAME = { length: FRAME.lengthIn * IN, width: FRAME.widthIn * IN, ahead: FRAME.aheadIn * IN };

// ---------------------------------------------------------------- Scoreboard: points made, points pending
console.log("\nScoreboard");
{
  // The start of a match: 3 NECTAR in each raised CELL (2 each) and 4 POLLEN in each GARDEN (1 each)
  const world = new TeleopWorld();
  const start = worldBalls(world);
  check(
    "a fresh field: 3 more to tip and +10 pending on both sides",
    (["red", "blue"] as const).every((a) => start[a].toTip === 3 && totalPoints(ballPoints(start[a])) === 10),
    JSON.stringify(start)
  );
  world.addToCell("red", world.upCell("red"));
  world.update(1); // it glides in
  const one = worldBalls(world);
  check("a POLLEN in the red CELL: 2 more to tip, for red only", one.red.toTip === 2 && one.blue.toTip === 3);

  // Two more tip it. What was in the CELL rolls out, so the raised one is empty and needs all 8
  world.addToCell("red", world.upCell("red"));
  world.addToCell("red", world.upCell("red"));
  let swung = false;
  for (let i = 0; i < 600; i++) {
    world.update(1 / 60);
    swung = swung || worldBalls(world).red.swinging;
  }
  const after = worldBalls(world);
  check(
    "a tipped HIVE: one TIP, seen swinging, then at rest with 8 more to tip",
    world.hive("red").tips === 1 && swung && !after.red.swinging && after.red.cell === 0 && after.red.toTip === 8,
    JSON.stringify(after.red)
  );
}
{
  // LEAVE and PARK for the team robot on its start spot, out on the field and in its LOADING ZONE
  const at = (alliance: "red" | "blue") => {
    const { x, y, headingDeg } = BIOBUZZ.starts[alliance];
    return { x, y, heading: (headingDeg * Math.PI) / 180 };
  };
  const blueZone = { x: 60 * IN, y: -36 * IN, heading: 0 };
  check(
    "on its start spot a robot has neither left nor parked; in its LOADING ZONE it is parked",
    touchingWall(at("red"), TEAM_FRAME) &&
      touchingWall(at("blue"), TEAM_FRAME) &&
      !inLoadingZone(at("blue"), TEAM_FRAME, "blue") &&
      !touchingWall({ x: 0, y: -30 * IN, heading: 0 }, TEAM_FRAME) &&
      inLoadingZone(blueZone, TEAM_FRAME, "blue") &&
      !inLoadingZone(blueZone, TEAM_FRAME, "red")
  );
}
{
  // Drive Sim: the match the OpModes play
  const balls = (change: Partial<AllianceBalls> = {}): Record<"red" | "blue", AllianceBalls> => ({
    red: { cell: 3, garden: 4, flower: 0, toTip: 3, swinging: false, ...change },
    blue: { cell: 3, garden: 4, flower: 0, toTip: 3, swinging: false }
  });
  const run = new RunScore();
  let now: FieldMoment = {
    time: 0,
    me: "red",
    tips: { red: 0, blue: 0 },
    balls: balls(),
    offWall: false,
    parked: false,
    still: true
  };
  const see = (change: Partial<FieldMoment>) => run.update((now = { ...now, ...change }));
  const show = (nextAuto: boolean | null = null) => {
    const { period, clock, red } = run.toLiveScore(nextAuto)!;
    return `${period} ${clock} ${totalPoints(red.made)}+${totalPoints(red.pending)}`;
  };
  const expect = (what: string, wanted: string, nextAuto: boolean | null = null) =>
    check(what, show(nextAuto) === wanted, show(nextAuto));

  check("no scoreboard before the field is seen", run.toLiveScore(null) === null);
  see({});
  expect("before START the clock shows the chosen OpMode's time", "PRE-MATCH 30 0+10", true);
  run.init(true);
  run.start(true);
  see({ time: 9 });
  expect("9 s into an autonomous: 0:21 left, 0 points, +10 pending", "AUTONOMOUS 21 0+10");
  see({ time: 12, offWall: true, still: false });
  expect("off the wall: LEAVE is pending", "AUTONOMOUS 18 0+13");
  see({ time: 20, tips: { red: 1, blue: 0 }, balls: balls({ cell: 0, toTip: 8 }), parked: true });
  expect("a TIP is made at once, PARK is pending", "AUTONOMOUS 10 20+12");
  run.stop();
  see({ time: 21 });
  expect("the clock holds when the OpMode ends; the robot is still rolling", "AUTONOMOUS 10 20+12");
  see({ time: 22, still: true });
  expect("once it stands still LEAVE and PARK are made", "AUTONOMOUS 10 28+4");
  run.init(false);
  expect("INIT on a TeleOp keeps the autonomous' points", "TRANSITION 120 28+4");
  run.start(false);
  see({ time: 82 });
  expect("PARK shows only near the end of TELEOP", "TELEOP 60 28+4");
  see({ time: 132 });
  expect("PARK pending in the last 20 s", "TELEOP 10 28+9");
  see({ time: 143, balls: balls({ cell: 8, toTip: 0, swinging: true }) });
  expect("time is up but the HIVE is on its way over: not final yet", "TELEOP 0 28+25");
  see({ time: 144, tips: { red: 2, blue: 0 }, balls: balls({ cell: 1, toTip: 7 }) });
  expect("the late TIP counts, then the score is final", "FINAL 0 59+0");
  see({ time: 150, tips: { red: 3, blue: 0 }, parked: false });
  expect("a final score doesn't change", "FINAL 0 59+0");
  run.newMatch();
  see({ time: 151, tips: { red: 0, blue: 0 }, balls: balls() });
  expect("New match while the TeleOp still runs: points and clock start over", "TELEOP 119 0+10");
  run.stop();
  run.init(false);
  run.start(false);
  see({ time: 155, tips: { red: 1, blue: 0 } });
  run.stop();
  run.init(false);
  expect("a TeleOp after a TeleOp is a new match", "PRE-MATCH 120 0+10", false);
  check("the other alliance gets none of your LEAVE and PARK", totalPoints(run.toLiveScore(null)!.blue.made) === 0);
  check("points add up", totalPoints({ ...NO_POINTS, hive: 40, foul: 5 }) === 45);
}

{
  // Your last shot is in the air at 0:00, your robot rolls out of its LOADING ZONE, and the shot tips the HIVE (manual, section 10.5)
  const field = (cell: number, toTip: number, swinging = false): FieldMoment["balls"] => ({
    red: { cell: 0, garden: 0, flower: 0, toTip: 8, swinging: false },
    blue: { cell, garden: 0, flower: 0, toTip, swinging }
  });
  const run = new RunScore();
  const see = (time: number, change: Partial<FieldMoment> = {}) => {
    const usual = { tips: { red: 0, blue: 0 }, balls: field(7, 1), offWall: true, parked: true, still: true };
    run.update({ time, me: "blue", ...usual, ...change });
    const { period, blue } = run.toLiveScore(null)!;
    return `${period} ${totalPoints(blue.made)}+${totalPoints(blue.pending)}`;
  };
  see(0);
  run.start(false);
  see(119, { moving: true });
  const atZero = see(120, { moving: true });
  run.stop();
  const said = [
    atZero,
    see(120.4, { moving: true, parked: false }),
    see(120.8, { balls: field(8, 0), parked: false }),
    see(121.2, { balls: field(3, 0, true), moving: true, parked: false }),
    see(122, { tips: { red: 0, blue: 1 }, balls: field(0, 8), moving: true, parked: false }),
    see(123, { tips: { red: 0, blue: 1 }, balls: field(0, 8), parked: false })
  ];
  check(
    "a shot in the air at 0:00 still counts, and PARK as it was then",
    said.join(", ") === "TELEOP 0+19, TELEOP 0+19, TELEOP 0+21, TELEOP 0+11, TELEOP 20+5, FINAL 25+0" &&
      run.matchEnd()?.parked === true,
    said.join(", ")
  );
  run.newMatch();
  run.start(false);
  see(300, { moving: true });
  check("code that runs on doesn't score after 0:00", see(300.6, { moving: true }).startsWith("FINAL"));
}

// ---------------------------------------------------------------- Full match: two OpModes on the match clock
console.log("\nFull match (Drive Sim)");
{
  /** Plays a match in 15 ms steps, as the tab does. `code` is what the robot code does at a time (s) of its own accord. */
  const play = (code: (time: number, runner: MatchRunner) => void = () => {}, seconds = 170) => {
    const score = new RunScore();
    const orders: string[] = [];
    let time = 100; // the tab has been open for a while
    const order = (text: string) => orders.push((time - 100).toFixed(1) + " " + text);
    const runner = new MatchRunner({
      init: (auto) => (score.init(auto), order("INIT " + (auto ? "auto" : "teleop"))),
      start: (auto) => (score.start(auto), order("START " + (auto ? "auto" : "teleop"))),
      stop: () => (score.stop(), order("STOP"))
    });
    const clocks: Record<string, string> = {};
    const see = () => {
      score.update({
        time,
        me: "blue",
        tips: { red: 0, blue: time > 110 ? 1 : 0 },
        balls: {
          red: { cell: 3, garden: 4, flower: 0, toTip: 3, swinging: false },
          blue: { cell: 0, garden: 4, flower: 0, toTip: 8, swinging: false }
        },
        offWall: time > 110,
        parked: false,
        still: true
      });
      runner.update(time);
      const { period, clock, blue } = score.toLiveScore(null, runner.secondsLeft())!;
      const text = Math.ceil(clock - 1e-9) + " s, " + totalPoints(blue.made) + "+" + totalPoints(blue.pending);
      clocks[period] = (clocks[period] ?? text) + (clocks[period]?.endsWith(text) ? "" : " > " + text);
    };
    see();
    runner.play();
    for (let i = 1; i * 0.015 < seconds; i++) {
      time = 100 + i * 0.015;
      if (i === 40) runner.onOpMode("init", true);
      code(time - 100, runner);
      see();
    }
    const ends = Object.fromEntries(
      Object.entries(clocks).map(([period, text]) => [period, text.split(" > ")[0] + " > " + text.split(" > ").at(-1)])
    );
    return { orders: orders.join(", "), clocks: ends, step: runner.getStep() };
  };

  const whole = play();
  check(
    "INIT, 3 s, AUTO 30 s, transition 8 s, TELEOP 2:00, each OpMode started and stopped once",
    whole.orders === "0.0 INIT auto, 3.6 START auto, 33.6 STOP, 33.6 INIT teleop, 41.6 START teleop, 161.6 STOP" &&
      whole.step === "over",
    whole.orders
  );
  check(
    "the scoreboard counts down to each period and keeps the autonomous' points",
    whole.clocks["PRE-MATCH"].endsWith("1 s, 0+4") &&
      whole.clocks.AUTONOMOUS === "30 s, 0+4 > 1 s, 20+7" &&
      whole.clocks.TRANSITION === "8 s, 23+4 > 1 s, 23+4" &&
      whole.clocks.TELEOP.startsWith("120 s, 23+4") &&
      whole.clocks.FINAL.endsWith("0 s, 27+0"),
    JSON.stringify(whole.clocks)
  );

  const early = play((time, runner) => {
    if (Math.abs(time - 20) < 0.01) runner.onOpMode("stopped", true); // finished, or crashed
    if (Math.abs(time - 60) < 0.01) runner.onOpMode("stopped", false);
  });
  check("an OpMode that ends early doesn't stop the clock", early.orders === whole.orders, early.orders);

  const broken = play((time, runner) => {
    if (Math.abs(time - 2) < 0.01) runner.onOpMode("stopped", true);
  });
  check(
    "an autonomous that crashes in INIT: no match",
    broken.orders === "0.0 INIT auto" && broken.step === "off",
    broken.orders
  );

  const cancelled = play((time, runner) => {
    if (Math.abs(time - 35) < 0.01) runner.cancel();
  });
  check(
    "STOP in the transition: the TeleOp never starts",
    cancelled.orders === "0.0 INIT auto, 3.6 START auto, 33.6 STOP, 33.6 INIT teleop" && cancelled.step === "off",
    cancelled.orders
  );
}

// ---------------------------------------------------------------- Practice from TELEOP on
console.log("\nPractice");
{
  const orders: string[] = [];
  let time = 0;
  const runner = new MatchRunner({
    init: (auto) => orders.push("INIT " + auto),
    start: (auto, seconds) => orders.push("START " + auto + " " + seconds),
    stop: () => orders.push("STOP " + time.toFixed(0))
  });
  const run = (from: "teleop" | "minute") => {
    orders.length = 0;
    time = 0;
    runner.update(0);
    runner.play(from);
    for (; time < 140 && (time < 1 || runner.isOn()); time += 0.02) {
      if (Math.abs(time - 0.5) < 0.01) runner.onOpMode("init", false);
      runner.update(time);
    }
    return orders.join(", ") + ", " + runner.getStep();
  };
  const long = run("teleop");
  const short = run("minute");
  check(
    "from TELEOP on, or only its last minute",
    long === "INIT false, START false 120, STOP 123, over" && short === "INIT false, START false 60, STOP 63, over",
    long + " | " + short
  );
  check("that is practice, not a match for the best score", runner.isPractice());

  const score = new RunScore();
  const world = new TeleopWorld();
  const at = (t: number) =>
    score.update({
      time: t,
      me: "red",
      tips: { red: 0, blue: 0 },
      balls: worldBalls(world),
      offWall: true,
      parked: true,
      still: true
    });
  at(0);
  score.init(false);
  score.start(false, 60);
  at(1);
  const { clock, period } = score.toLiveScore(null)!;
  at(61);
  check(
    "the clock begins at 1:00",
    clock === 59 && period === "TELEOP" && score.toLiveScore(null)!.period === "FINAL",
    clock + " " + period
  );

  const pollen = (w: TeleopWorld) => w.pollenLog().length;
  const nectar = (w: TeleopWorld) => w.nectarLog("red").length + w.nectarLog("blue").length;
  let kept = true;
  let still = true;
  const loose: number[] = [];
  for (let seed = 1; seed <= 20; seed++) {
    const w = new TeleopWorld();
    const before = [pollen(w), nectar(w)].join();
    w.playedOn(seed % 2 === 0 ? 0.3 : 0.8, seed);
    kept &&= [pollen(w), nectar(w)].join() === before;
    loose.push(w.free.length);
    for (let i = 0; i < 300; i++) w.update(0.01);
    still &&= w.hives.every((h) => h.tips === 0) && w.free.every((p) => Math.hypot(p.vx, p.vy) < 0.1);
  }
  check("a field that looks played on has all its balls", kept);
  check("they lie still, and no HIVE tips by itself", still);
  check(
    "more of them lie around in the last minute, and never the same way",
    loose[0] > loose[1] && new Set(loose).size > 4,
    loose.join(" ")
  );
}

// ---------------------------------------------------------------- Referee
console.log("\nReferee");
{
  type Period = Parameters<Referee["update"]>[1];
  const setup = teamRobot();
  const wheels = setup.mechanisms.filter((m) => m.kind === "wheel").flatMap((m) => m.drives);
  /** The team robot on a spot, watched by a referee. */
  const game = (start: { x: number; y: number; headingDeg: number }, me: "red" | "blue" = "blue") => {
    const sim = new RobotSim(setup, start, 3);
    const referee = new Referee(setup);
    const drive = (power: number) => wheels.forEach((w) => sim.jog(w.device, w.flip ? -power : power));
    const go = (period: Period, seconds: number, change: Partial<RobotSimView> = {}, touched = false, left = 120) => {
      for (let t = 0; t < seconds; t += 0.015) {
        sim.advance(0.015);
        const v = { ...sim.view(), ...change };
        referee.update(sim.time, period, fieldNow(v, setup, me), v, touched, left);
      }
      return referee.getNotes();
    };
    const said = () =>
      referee
        .getNotes()
        .map((n) => n.rule + " " + n.level + " x" + n.count)
        .join(", ");
    return { sim, referee, drive, go, said };
  };

  const clean = game(BIOBUZZ.starts.blue);
  clean.go("PRE-MATCH", 0.5);
  clean.go("AUTONOMOUS", 1);
  check("a legal start on either side gets no notes", clean.said() === "", clean.said());

  const quick = game(BIOBUZZ.starts.blue);
  quick.go("PRE-MATCH", 0.5);
  quick.drive(1);
  quick.sim.advance(0.05);
  quick.go("AUTONOMOUS", 0.2);
  check("code that moves right after START didn't move in INIT", quick.said() === "", quick.said());
  const twitch = game(BIOBUZZ.starts.blue);
  twitch.go("PRE-MATCH", 0.2);
  twitch.drive(0.3);
  twitch.go("PRE-MATCH", 0.5);
  twitch.go("AUTONOMOUS", 0.1);
  check("wheels turning before START are noted (G304)", twitch.said().includes("G304"), twitch.said());

  const wrong = game({ x: 0.1, y: 0.9, headingDeg: 0 });
  wrong.go("PRE-MATCH", 0.2);
  wrong.go("AUTONOMOUS", 0.1);
  check(
    "a start away from the wall and over the middle line is noted",
    wrong.referee.getNotes().some((n) => n.id === "start-wall") &&
      wrong.referee.getNotes().some((n) => n.id === "start-side"),
    wrong.said()
  );

  // Straight across the field, clear of the HIVE frame
  const across = game({ ...BIOBUZZ.starts.blue, y: 0.95 });
  across.go("PRE-MATCH", 0.1);
  across.go("AUTONOMOUS", 0.1);
  across.drive(1);
  across.go("AUTONOMOUS", 2.5);
  check("crossing the middle in AUTO is noted (G402)", across.said().startsWith("G402 warning x1"), across.said());
  across.drive(0);
  across.go("AUTONOMOUS", 1);
  across.referee.newMatch();
  check("New match clears the notes", across.said() === "");

  // The TeleOp's INIT moves a servo
  const servo = setup.mechanisms.find((m) => m.kind === "gate" && m.drives.length > 0)!;
  const early = game(BIOBUZZ.starts.blue);
  early.go("AUTONOMOUS", 0.5);
  early.go("TRANSITION", 1);
  const quiet = early.said();
  early.sim.jog(servo.drives[0].device, 900);
  early.go("TRANSITION", 0.5);
  early.sim.jog(servo.drives[0].device, 1900);
  early.go("TRANSITION", 1);
  const g403 = early.referee.getNotes().find((n) => n.rule === "G403");
  check(
    "a servo that moves between AUTO and TELEOP is noted by name (G403)",
    !quiet.includes("G403") && g403 !== undefined && g403.text.includes(servo.name),
    g403?.text
  );

  const five = game(BIOBUZZ.starts.blue);
  five.go("TELEOP", 0.1);
  five.go("TELEOP", 1, { holding: 5 });
  const first = five.said();
  five.go("TELEOP", 3, { holding: 5 });
  check(
    "a fifth POLLEN is a warning, and more than that if it stays (G407)",
    first === "G407 warning x1" && five.said() === "G407 foul x1",
    first + " -> " + five.said()
  );

  // Head-on into the frame's bar
  const ram = game({ x: 1.4, y: 0, headingDeg: 180 });
  ram.go("TELEOP", 0.1);
  ram.drive(1);
  ram.go("TELEOP", 1.5);
  check("ramming the HIVE frame is noted (G417)", ram.said().startsWith("G417 warning"), ram.said());

  const flowers = game(BIOBUZZ.starts.blue);
  const dropped = (id: number, nectar?: "blue"): Partial<RobotSimView> => ({
    shots: [{ id, t: 0, end: 1, from: [0, 0], yaw: 0, speed: 1, nectar, result: "flower" }]
  });
  flowers.go("TELEOP", 1, dropped(1));
  const pollenOnly = flowers.said();
  flowers.go("TELEOP", 1, dropped(2, "blue"));
  flowers.go("TELEOP", 1, dropped(3, "blue"), false, 59.9);
  check(
    "NECTAR in a FLOWER before the last minute is a foul, after that it isn't (G410)",
    pollenOnly === "" && flowers.said() === "G410 foul x1",
    flowers.said()
  );

  const hands = game(BIOBUZZ.starts.blue);
  hands.go("AUTONOMOUS", 2, {}, true);
  check("a stick moved in AUTO is noted once (G401)", hands.said() === "G401 warning x1", hands.said());
  check(
    "the newest note can be shown for a few seconds",
    hands.referee.latest(hands.sim.time)?.rule === "G401" && hands.referee.latest(hands.sim.time + 60) === null
  );
}

// ---------------------------------------------------------------- NECTAR and the human player
console.log("\nNECTAR");
{
  const run = new RunScore();
  const came: number[] = [];
  const human = new HumanPlayer("blue", (spot) => came.push(spot));
  const at: number[] = [];
  let tips = 0;
  const go = (from: number, to: number, blocked = false) => {
    for (let time = from; time < to; time += 0.05) {
      run.update({
        time,
        me: "blue",
        tips: { red: 3, blue: tips },
        balls: {
          red: { cell: 3, garden: 4, flower: 0, toTip: 3, swinging: false },
          blue: { cell: 3, garden: 4, flower: 0, toTip: 3, swinging: false }
        },
        offWall: false,
        parked: false,
        still: true
      });
      const before = came.length;
      human.update(time, run.toLiveScore(null), blocked);
      if (came.length > before) at.push(time);
    }
  };
  go(0, 1);
  run.start(false);
  go(1, 20);
  check("no NECTAR comes in before your first TIP, whatever the other side does", came.length === 0);
  tips = 1;
  go(20, 30);
  check("one comes in after a TIP, once the human player has seen it", came.length === 1 && at[0] > 21 && at[0] < 22);
  tips = 2;
  go(30, 40, true);
  const waited = came.length === 1;
  go(40, 41);
  check("nobody reaches in while the robot is in the LOADING ZONE", waited && came.length === 2);
  go(41, 60.9);
  const early = came.length;
  go(60.9, 75);
  check(
    "in the last minute the rest come in one after the other: 5 in all",
    early === 2 && came.join() === "0,1,2,3,4" && at[4] - at[3] >= 0.95,
    at.map((t) => t.toFixed(1)).join(" ")
  );
  human.newMatch();
  check("a new match starts with all five waiting", human.getEntered() === 0);
}
{
  // A robot that takes NECTAR drives over one, carries it and shoots it into its CELL
  const setup = teamRobot();
  setup.balls.nectar = true;
  setup.balls.preload = 0;
  const jog = (sim: RobotSim, kind: string, power: number) =>
    setup.mechanisms
      .filter((m) => m.kind === kind)
      .flatMap((m) => m.drives)
      .forEach((d) => sim.jog(d.device, d.flip ? -power : power));
  const fetch = (nectar: boolean) => {
    setup.balls.nectar = nectar;
    const sim = new RobotSim(setup, { x: 0.9, y: -0.9, headingDeg: 0 }, 2);
    sim.world.free = [];
    sim.world.enterNectar("blue", 0);
    sim.advance(1.5);
    const [ball] = sim.world.free;
    sim.placeRobot({ x: ball.x - 0.5, y: ball.y, headingDeg: 0 });
    jog(sim, "roller", 1);
    jog(sim, "wheel", 0.5);
    for (let i = 0; i < 100 && sim.path.length === 0; i++) sim.advance(0.01);
    jog(sim, "wheel", 0);
    sim.advance(0.4);
    return sim;
  };
  const sim = fetch(true);
  const v = sim.view();
  check(
    "it is picked up and carried as a blue NECTAR",
    v.holding === 1 && v.nectarHeld.join() === "0,1" && v.held.length === 0 && v.nectarBlue.length === 4,
    `holding ${v.holding}, blue NECTAR drawn ${v.nectarBlue.length}`
  );
  check("a robot that only takes POLLEN pushes it along instead", fetch(false).view().holding === 0);

  // Shot from a spot measured on the real robot, 52.7 in out
  const mouth = cellMouth("blue", "rear").center;
  sim.placeRobot({
    x: mouth[0] + 0.763,
    y: mouth[1] + 1.1,
    headingDeg: (Math.atan2(-1.1, -0.763) * 180) / Math.PI
  });
  const inside = sim as any;
  const g = setup.balls.shooter;
  inside.byId.get(g.turret).q = 0;
  inside.byId.get(g.hood).q = ((12 + (0.61 - 0.452) * 85) * Math.PI) / 180;
  let scored = 0;
  let drawn = true;
  for (let shot = 0; shot < 5; shot++) {
    inside.byId.get(g.flywheel).w = ((1975 / 28) * 2 * Math.PI) / 0.769;
    const before = sim.view().nectarBlue.length;
    inside.launch("blue");
    drawn = drawn && sim.view().nectarBlue.length === before + 1;
    for (let i = 0; i < 2500 && inside.flights.length > 0; i++) inside.fly(0.001);
    scored = inside.scored;
  }
  sim.world.update(1);
  const load = sim.world.cellLoad("blue", "rear");
  check(
    "a NECTAR shot in the air is drawn blue, and lands in the CELL as NECTAR",
    drawn && scored >= 2 && load.nectar === 3 + scored && load.pollen === 0,
    `${scored} of 5 in, ${load.nectar} NECTAR and ${load.pollen} POLLEN in the CELL`
  );
  const spots = sim.world.hive("blue").pieces.map((p) => p.layer + " " + p.row + " " + p.col);
  check("no two of them share a spot", new Set(spots).size === spots.length, spots.join(" | "));
}

// ---------------------------------------------------------------- An autonomous, many times
console.log("\nRepeat test");
{
  const said: string[] = [];
  const spots: { x: number; y: number; headingDeg: number; used: number }[] = [];
  let time = 0;
  let rolls = 0;
  const test = new RepeatTest(
    {
      place: (start, used) => spots.push({ ...start, used }),
      init: () => said.push("init"),
      start: () => said.push("start " + time.toFixed(1)),
      stop: () => said.push("stop " + time.toFixed(1))
    },
    () => ((rolls++ * 37) % 100) / 100
  );
  const side = (made: number, tips: number) => ({
    made: { ...NO_POINTS, hive: made },
    pending: NO_POINTS,
    tips,
    toTip: 3,
    names: []
  });
  /** `end` = seconds into a run at which the code finishes (null = it never does). */
  const watch = (seconds: number, end: number | null, points: number, error: string | null = null) => {
    let began = -1;
    let handled = said.length;
    for (const until = time + seconds; time < until && test.isOn(); time += 0.015) {
      for (; handled < said.length; handled++) {
        if (said[handled] === "init") test.onOpMode("init");
        else if (said[handled].startsWith("start")) began = time;
        else test.onOpMode("stopped");
      }
      if (began >= 0 && end !== null && time - began >= end) {
        began = -1;
        test.onOpMode("stopped", error);
      }
      const score = {
        me: "blue" as const,
        period: "AUTONOMOUS" as const,
        clock: 0,
        red: side(0, 0),
        blue: side(points, 1)
      };
      test.update(time, score, { scored: 3, fired: 4 }, true);
    }
  };
  test.begin(3, BIOBUZZ.starts.blue);
  said.length = 0;
  test.onOpMode("init");
  watch(200, 8, 28);
  const runs = test.getRuns();
  check(
    "an autonomous that finishes early isn't waited for",
    runs.length === 3 &&
      !test.isOn() &&
      runs.every((r) => r.points === 28 && Math.abs(r.ended! - 8) < 0.1) &&
      time < 45,
    `${time.toFixed(0)} s for 3 runs`
  );
  const { x, y, headingDeg } = BIOBUZZ.starts.blue;
  check(
    "the first run is on the exact spot, the others are a little off, and still at the wall",
    spots[0].x === x &&
      spots[0].y === y &&
      spots.slice(1).every((s) => Math.abs(s.x - x) < 0.012 && Math.abs(s.y - y) < 0.03 && s.y !== y && s.used > 0) &&
      spots.slice(1).every((s) => Math.abs(s.headingDeg - headingDeg) <= 1.5),
    JSON.stringify(spots[1])
  );
  test.begin(1, BIOBUZZ.starts.blue);
  said.length = 0;
  test.onOpMode("init");
  const before = time;
  watch(60, null, 3);
  check(
    "one that never ends is stopped after 30 s",
    said.length === 2 && Number(said[1].split(" ")[1]) - Number(said[0].split(" ")[1]) >= 30 && time - before < 34,
    said.join(", ")
  );
  test.begin(5, BIOBUZZ.starts.blue);
  said.length = 0;
  test.onOpMode("init");
  watch(4, null, 0);
  test.cancel();
  check("STOP ends the test and keeps what it had", !test.isOn() && test.getRuns().length === 0);

  const make = (points: number, tips = 1, leavePark = 8, error: string | null = null): RepeatRun => ({
    points,
    tips,
    leavePark,
    scored: 4,
    fired: 4,
    ended: 8,
    error
  });
  const words = (list: RepeatRun[]) => summarize(list)?.words ?? "";
  check(
    "it says in words how steady an autonomous is",
    words([make(28), make(28), make(28)]).startsWith("The same 28 points every time") &&
      words([make(28), make(8, 0), make(8, 0), make(28)]).includes("HIVE TIPs") &&
      words([make(28), make(28), make(3, 0, 3, "NullPointerException")]).startsWith(
        "1 of 3 runs ended with an error"
      ) &&
      summarize([]) === null,
    words([make(28), make(8, 0), make(8, 0), make(28)])
  );
}

// ---------------------------------------------------------------- FLOWERs
console.log("\nFLOWERs");
{
  const world = new TeleopWorld();
  const worth = () => {
    const balls = worldBalls(world);
    return balls.red.flower + " " + balls.blue.flower;
  };
  check("a FLOWER without NECTAR belongs to nobody", worth() === "0 0");
  // Four POLLEN stand in it, the lowest one under the middle ring. The rest is Figure 10-5's examples
  world.addToFlower(0, "blue");
  check("one blue NECTAR on top owns it and is the lowest one too", worth() === "0 13", worth());
  world.addToFlower(0, "red");
  check("a red one above takes it over; blue keeps the bottom bonus", worth() === "10 5", worth());
  world.addToFlower(0, "pollen");
  check("POLLEN on top changes the count, not the owner", worth() === "12 5", worth());
  let more = 0;
  while (world.addToFlower(0, "pollen") && more < 20) more++;
  check(
    "it is full when the next ball would rest on the top ring",
    world.flowers[0].length >= 6 && world.flowers[0].length <= 9,
    world.flowers[0].join(" ")
  );
  const took = [0, 1, 2, 3, 4].map(() => world.takeFromFlower(0));
  check(
    "from below only POLLEN come out: a NECTAR blocks the opening",
    took.join() === "true,true,true,true,false" && world.flowers[0][0] === "blue",
    took.join()
  );
  check("what is left has dropped down, and all three still reach into the FLOWER", worth() === "6 5", worth());

  // A ball that comes down on the top ring goes in; beside it, it bounces off somewhere
  const setup = teamRobot();
  const drop = (off: number, nectar?: "red" | "blue") => {
    const sim = new RobotSim(setup, BIOBUZZ.starts.blue, 1) as any;
    const site = FLOWER_SITES[1];
    const shot = { id: 1, t: 0, end: 0, from: [0, 0], yaw: 0, speed: 1, nectar, result: "air" };
    sim.shots.push(shot);
    sim.flights.push({
      shot,
      nectar,
      state: {
        position: [site.x + off * IN, site.y, 1],
        velocity: [0, 0, 0],
        angularVelocity: [0, 0, 0],
        orientation: [1, 0, 0, 0],
        time: 0
      }
    });
    for (let i = 0; i < 2000 && sim.flights.length > 0; i++) sim.fly(0.001);
    return { result: sim.view().shots[0].result, stack: sim.world.flowers[1].join(" ") };
  };
  const into = drop(0.4, "blue");
  const beside = drop(3.5, "blue");
  check(
    "your shot counts when it drops in through the top",
    into.result === "flower" && into.stack === "pollen pollen pollen pollen blue" && beside.result === "floor",
    into.stack + "; beside it: " + beside.result
  );

  // The end of a match: whatever the FLOWERs are worth becomes points
  const run = new RunScore();
  const sim = new RobotSim(setup, BIOBUZZ.starts.blue, 1);
  sim.world.addToFlower(2, "blue");
  const at = (time: number) =>
    run.update({
      time,
      me: "blue",
      tips: { red: 0, blue: 0 },
      balls: worldBalls(sim.world),
      offWall: false,
      parked: false,
      still: true
    });
  at(0);
  run.start(false);
  at(5);
  const during = run.toLiveScore(null)!.blue;
  at(121);
  const after = run.toLiveScore(null)!.blue;
  check(
    "FLOWER points are pending until the end, then made",
    during.pending.flower === 13 && during.made.flower === 0 && after.made.flower === 13 && after.pending.flower === 0
  );
}

// ---------------------------------------------------------------- Find shots
console.log("\nFind shots");
{
  const setup = teamRobot();
  const finder = new ShotFinder(setup);
  const g = setup.balls.shooter;
  /** Shoots a found shot 12 times in the Drive Sim, scatter and all, from straight in front of the CELL. */
  const tryIt = (shot: { distance: number; hood: number | null; ticksPerSecond: number }, faster = 1) => {
    const mouth = cellMouth("red", "audience").center;
    let made = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const sim = new RobotSim(
        setup,
        { x: mouth[0], y: mouth[1] - (shot.distance + g.turretX) * IN, headingDeg: 90 },
        seed
      ) as any;
      sim.byId.get(g.hood).q = (shot.hood! * Math.PI) / 180;
      sim.byId.get(g.flywheel).w = ((shot.ticksPerSecond * faster) / 28 / 0.769) * 2 * Math.PI;
      sim.launch();
      for (let i = 0; i < 2500 && sim.flights.length > 0; i++) sim.fly(0.001);
      made += sim.scored;
    }
    return made;
  };
  const shots = [26, 38, 50].map((d) => finder.find(d)!);
  const made = shots.map((s) => tryIt(s));
  check(
    "the shots it finds go in",
    made.every((n) => n >= 11),
    made.join(", ") + " of 12"
  );
  const wild = shots.map((s) => tryIt(s, 1 + 3 * s.room));
  check(
    "and the room it gives them is real: well outside it they miss",
    wild.every((n) => n <= 3),
    wild.join(", ") + " of 12"
  );
  // Measured on the robot at 50.2 in: 1925 to 2125 ticks/s, hood servo 0.437 to 0.477
  const near = finder.find(50.2)!;
  check(
    "close to what was measured on the robot",
    near.ticksPerSecond > 1850 && near.ticksPerSecond < 2200 && near.servo! > 0.37 && near.servo! < 0.5,
    `${near.ticksPerSecond.toFixed(0)} ticks/s, servo ${near.servo!.toFixed(3)}`
  );
  check("too far for the flywheel: no shot", finder.find(400) === null);
  const java = shotTableJava({ shots, ...finder.about() });
  check(
    "it writes Java",
    java.includes("double[][] SHOTS") && (java.match(/\{\d+, \d+, 0\.\d{3}\}/g) ?? []).length === 3,
    java.split("\n")[4]
  );
  check(
    "a robot without a shooter is told what is missing",
    shooterProblem(emptySetup()) !== null && shooterProblem(setup) === null
  );
}

// ---------------------------------------------------------------- Spots
console.log("\nSpots");
{
  const start = BIOBUZZ.starts.blue;
  const spot = { name: "Start", ...start, alliance: "blue" as const };
  const red = turned(spot);
  check(
    "the blue start turned around is the red one",
    Math.hypot(red.x - BIOBUZZ.starts.red.x, red.y - BIOBUZZ.starts.red.y) < 1e-9 && Math.abs(red.headingDeg) < 1e-9,
    [red.x.toFixed(2), red.y.toFixed(2), red.headingDeg].join(", ")
  );
  // Beside the audience's wall, on the blue side, facing the blue wall
  const corner = { x: 60 * IN, y: -60 * IN, headingDeg: 0 };
  check(
    "Pedro's corner is on the audience's left, FTC's x points at the audience",
    spotIn("pedro", corner).join() === "132,12,0" && spotIn("ftc", corner).join() === "60,60,90",
    spotIn("pedro", corner).join() + " | " + spotIn("ftc", corner).join()
  );
  check("359.96 degrees is 0", spotIn("pedro", { x: 0, y: 0, headingDeg: 359.96 })[2] === 0);
  const names = ["Pick up #2", "pick-up 2", "", "3 balls"].map((name) => ({ ...spot, name }));
  const java = spotsJava(names, "pedro", "red");
  check(
    "names become Java constants, each only once",
    ["PICK_UP_2 =", "PICK_UP_2_2 =", "SPOT_3 =", "SPOT_3_BALLS ="].every((n) => java.includes("Pose " + n)) &&
      java.includes("Math.toRadians(0)"),
    java.split("\n")[1]
  );
}

// ---------------------------------------------------------------- An event
console.log("\nAn event");
{
  const win = (side: "red" | "blue", by = 40): MatchResult => ({
    red: { points: side === "red" ? 100 + by : 100, tips: 4, leavePark: 16 },
    blue: { points: side === "blue" ? 100 + by : 100, tips: 3, leavePark: 11 }
  });
  const tie = { ...win("red", 0) };
  check(
    "ranking points: 3 for a win, 1 for a tie, 1 each for LEAVE + PARK, 4 TIPs and 7 TIPs",
    rankingPoints(win("red"), "red") === 5 &&
      rankingPoints(win("red"), "blue") === 0 &&
      rankingPoints(tie, "blue") === 1 &&
      rankingPoints({ ...tie, blue: { points: 101, tips: 7, leavePark: 16 } }, "blue") === 6
  );

  const dice = (seed: number) => {
    let a = seed;
    return () => {
      a = (a * 1664525 + 1013904223) % 4294967296;
      return a / 4294967296;
    };
  };
  let fair = true;
  let best = 0;
  let repeats = 0;
  let oneSided = 0;
  const ends = new Map<string, number>();
  let ties = true;
  for (let seed = 1; seed <= 30; seed++) {
    const event = TeamEvent.begin(seed % 2 === 0 ? "medium" : "easy", dice(seed));
    for (const round of event.state.rounds) {
      const names = round.flatMap((m) => [...m.red, ...m.blue]);
      fair &&= names.length === 12 && new Set(names).size === 12;
    }
    const mine = event.state.rounds.flat().filter((m) => m.red.includes(YOU) || m.blue.includes(YOU));
    const partners = mine.map((m) => (m.red.includes(YOU) ? m.red : m.blue).find((n) => n !== YOU));
    if (new Set(partners).size < 5) repeats++;
    if (Math.abs(mine.filter((m) => m.red.includes(YOU)).length - 2.5) > 1) oneSided++;
    // Every third event you lose everything, otherwise you win everything
    const good = seed % 3 !== 0;
    for (let k = 0; k < 20 && event.state.stage !== "over"; k++) {
      if (event.state.stage === "pick") {
        const [first] = event.free();
        event.invite("Nobody");
        event.invite(first.name);
        continue;
      }
      const side = event.side();
      const other = side === "red" ? "blue" : "red";
      const crew = event.crew();
      fair &&= crew.length === 3 && crew.filter((c) => c.alliance === side).length === 1;
      if (event.state.stage !== "quals") {
        event.record(tie);
        ties &&= event.next() !== null && event.next()!.result === null;
      }
      event.record(win(good ? side : other));
    }
    const { end, alliances, semis, final } = event.state;
    ends.set((good ? "good " : "bad ") + end, (ends.get((good ? "good " : "bad ") + end) ?? 0) + 1);
    fair &&= new Set(alliances.flat()).size === 8 && semis.length === 2 && final!.result !== null;
    fair &&= event.ranking().every((r) => r.played === 5);
    if (good) best = Math.max(best, event.rank());
  }
  check("everybody plays once in every round, 8 teams reach the playoffs", fair);
  check("winning all five puts you in the upper half", best <= 6, "rank " + best + " at worst");
  check("five different partners, and both sides", repeats === 0 && oneSided === 0, repeats + ", " + oneSided);
  check("a tie in the playoffs is played again", ties);
  check(
    "who wins everything wins the event; who loses everything is hardly ever picked",
    ends.get("good winner") === 20 && (ends.get("bad unpicked") ?? 0) >= 7,
    [...ends].join(" ")
  );
  const half = TeamEvent.begin("hard", dice(5));
  half.record(win(half.side()));
  const again = savedEvent(JSON.parse(JSON.stringify(half.state)))!;
  check(
    "it is still there after the app closes",
    again.title() === "Qualification 2 of 5" && again.rank() === half.rank() && savedEvent({ teams: [] }) === null,
    again.title()
  );
}

// ---------------------------------------------------------------- Other robots
console.log("\nOther robots");
{
  const setup = teamRobot();
  type Side = "red" | "blue";
  /** Every POLLEN there is: on the tiles, in FLOWERs, HIVEs and robots, and in the air. */
  const pollen = (sim: RobotSim) => {
    const { world } = sim;
    const inside = (sim as any).flights.length + sim.path.length;
    const carried = sim.view().others.reduce((sum, o) => sum + o.holding - o.nectar, 0);
    const hives = world.hives.flatMap((h) => h.pieces).filter((p) => p.kind === "pollen").length;
    const free = world.free.filter((p) => p.nectar === undefined).length;
    return inside + carried + hives + free + world.flowers.flat().filter((b) => b === "pollen").length;
  };
  const outside = (o: { pose: [number, number, number] }) =>
    Math.max(Math.abs(o.pose[0]), Math.abs(o.pose[1])) > 72 * IN - 7.5 * IN;
  const play = (skill: "easy" | "medium" | "hard", seed: number) => {
    const sim = new RobotSim(setup, BIOBUZZ.starts.blue, seed);
    sim.setOthers("blue", { count: "all", skill });
    const start = pollen(sim);
    const seen = { crossed: false, out: false, moved: 0, least: start, most: start };
    let entered = 0;
    const go = (phase: "auto" | "idle" | "teleop", seconds: number) => {
      sim.setPhase(phase, seconds);
      const before = sim.view().others.map((o) => o.pose);
      for (let t = 0; t < seconds; t += 0.1) {
        // The human players bring in what is left when a minute is left
        if (phase === "teleop" && seconds - t < 60 && entered < 5 && t * 10 - Math.floor(t) * 10 < 1) {
          sim.world.enterNectar("red", entered);
          sim.world.enterNectar("blue", entered++);
        }
        sim.advance(0.1);
        const { others } = sim.view();
        seen.out ||= others.some(outside);
        // Across the middle in AUTO: the drawing frame's y is the field's x
        if (phase === "auto") seen.crossed ||= others.some((o) => o.pose[1] * (o.alliance === "red" ? 1 : -1) > 0.05);
        const n = pollen(sim);
        seen.least = Math.min(seen.least, n);
        seen.most = Math.max(seen.most, n);
      }
      const after = sim.view().others.map((o) => o.pose);
      return Math.max(...after.map((p, k) => Math.hypot(p[0] - before[k][0], p[1] - before[k][1])));
    };
    go("auto", 30);
    const auto = sim.world.hives.map((h) => h.tips);
    seen.moved = go("idle", 8);
    go("teleop", 120);
    go("idle", 3);
    const parked = sim
      .view()
      .others.map((o) =>
        inLoadingZone(
          { x: o.pose[1], y: -o.pose[0], heading: o.pose[2] - Math.PI / 2 },
          { length: 16 * IN, width: 16 * IN, ahead: 0 },
          o.alliance as Side
        )
      );
    return { sim, start, seen, auto, tips: sim.world.hive("red").tips, parked };
  };
  // A ball against the wall beside a FLOWER, where no robot gets to, and one further off that is easy to take
  const oneBot = (skill: "easy" | "hard", seed: number) => {
    const sim = new RobotSim(setup, BIOBUZZ.starts.blue, seed);
    sim.setOthers("blue", { count: "none", skill, crew: [{ name: "A", alliance: "blue", skill }] });
    sim.world.flowers = sim.world.flowers.map(() => []);
    sim.world.free = [];
    return { sim, bot: (sim as any).bots.list[0] };
  };
  const waits: number[] = [];
  for (let seed = 1; seed <= 6; seed++) {
    const { sim, bot } = oneBot("hard", seed);
    const lying = (x: number, y: number) => ({ x: x * IN, y: y * IN, z: POLLEN_RADIUS, vx: 0, vy: 0, vz: 0 });
    Object.assign(bot, { x: 24 * IN, y: -45 * IN, held: 1 });
    sim.world.free = [lying(19, -69), lying(-20, 50)];
    sim.setPhase("teleop", 120);
    let t = 0;
    for (; t < 60 && sim.world.free.some((b) => b.y > 0.5); t += 0.1) sim.advance(0.1);
    waits.push(t);
  }
  check(
    "a ball it can't get to doesn't hold a robot up",
    waits.every((t) => t < 15),
    waits.map((t) => t.toFixed(0)).join(", ") + " s until it has the other one"
  );
  const left: number[] = [];
  for (let seed = 1; seed <= 6; seed++) {
    const { sim, bot } = oneBot("easy", seed);
    sim.setPhase("teleop", 120);
    // From its first shot on it stays where it is until it is empty
    let from: [number, number] | null = null;
    let far = 0;
    for (let t = 0; t < 40 && bot.held > 0; t += 0.1) {
      sim.advance(0.1);
      if (bot.job.kind === "shoot" && bot.readyAt !== null) from ??= [bot.x, bot.y];
      if (from !== null) far = Math.max(far, Math.hypot(bot.x - from[0], bot.y - from[1]));
    }
    left.push(bot.held > 0 ? 9 : far);
  }
  check(
    "a slow robot shoots all it has before it drives off",
    left.every((far) => far < 0.1),
    left.map((far) => far.toFixed(2)).join(", ") + " m"
  );

  const crew = new RobotSim(setup, BIOBUZZ.starts.red, 1);
  crew.setOthers("red", {
    count: "none",
    skill: "easy",
    crew: [
      { name: "A", alliance: "red", skill: "easy" },
      { name: "B", alliance: "blue", skill: "hard" }
    ]
  });
  const there = crew.view().others.map((o) => o.name + " " + o.alliance);
  check("an event's own robots are there without picking Other robots", there.join() === "A red,B blue", there.join());
  const games = [[play("easy", 1)], [play("medium", 1), play("medium", 2)], [play("hard", 1)]];
  const all = games.flat();
  const tips = games.map((same) => same.reduce((sum, g) => sum + g.tips, 0) / same.length);
  check(
    "two of them tip their HIVE a few times at the easy level, and more at each level above",
    tips[0] >= 1 && tips[0] <= 4 && tips[1] >= 4 && tips[1] <= 8 && tips[2] > tips[1] && tips[2] <= 13,
    tips.join(", ")
  );
  check(
    "they stay on the field and on their own side in AUTO",
    all.every((g) => !g.seen.out && !g.seen.crossed),
    all.map((g) => [g.seen.out, g.seen.crossed].join("/")).join(" ")
  );
  check(
    "they stand still between AUTO and TELEOP",
    all.every((g) => g.seen.moved < 0.25),
    all.map((g) => g.seen.moved.toFixed(2)).join(" ")
  );
  check(
    "no POLLEN appears out of nowhere, and next to none is lost",
    all.every((g) => g.start === 40 && g.seen.most === 40 && g.seen.least >= 34),
    all.map((g) => g.seen.least).join(" ") + " of 40 left"
  );
  const nectar = all.map((g) => g.sim.world.flowers.flat().filter((b) => b !== "pollen").length);
  check(
    "in the last minute they fight over the FLOWERs",
    nectar.slice(1).every((n) => n >= 1) && nectar[3] >= 3,
    nectar.join(", ") + " NECTAR in FLOWERs"
  );
  const home = all.flatMap((g) => g.parked);
  check(
    "most of them make it home at the end",
    home.filter(Boolean).length >= home.length * 0.75,
    `${home.filter(Boolean).length} of ${home.length}`
  );
  check(
    "your own shots, hits and misses are only yours",
    all.every((g) => g.sim.view().fired === 0 && g.sim.view().scored === 0)
  );

  // Driving into one that stands still: it gives way, and slows you down
  const wheels = setup.mechanisms.filter((m) => m.kind === "wheel").flatMap((m) => m.drives);
  const ram = (count: "none" | "opponents") => {
    const sim = new RobotSim(setup, { x: -0.6, y: 1.3, headingDeg: 0 }, 5);
    sim.setOthers("blue", { count, skill: "easy" });
    const bot = (sim as any).bots?.list[0];
    if (bot !== undefined) Object.assign(bot, { x: 0.3, y: 1.3, heading: 0 });
    for (const w of wheels) sim.jog(w.device, w.flip ? -0.6 : 0.6);
    let touched = false;
    for (let i = 0; i < 24; i++) {
      sim.advance(0.05);
      touched ||= sim.view().against !== null;
    }
    return { x: sim.x, bot: bot?.x as number, touched };
  };
  const alone = ram("none");
  const pushing = ram("opponents");
  check(
    "a robot in the way is pushed along, and holds you up",
    pushing.touched &&
      !alone.touched &&
      pushing.bot > 0.4 &&
      pushing.x < alone.x - 0.1 &&
      pushing.bot - pushing.x > 0.35,
    `you got to ${pushing.x.toFixed(2)} m, ${alone.x.toFixed(2)} m without it; it was pushed to ${pushing.bot.toFixed(
      2
    )} m`
  );

  // The referee counts a pin
  const referee = new Referee(setup);
  const sim = new RobotSim(setup, { x: 0, y: 1, headingDeg: 0 }, 1);
  const v = sim.view();
  const pinned = {
    ...v,
    against: "Feta Late",
    others: [
      {
        name: "Feta Late",
        alliance: "red" as const,
        pose: [0, 0.5, 0] as [number, number, number],
        holding: 0,
        nectar: 0
      }
    ]
  };
  const hold = (from: number, to: number, view: RobotSimView) => {
    for (let t = from; t < to; t += 0.02) referee.update(t, "TELEOP", fieldNow(view, setup, "blue"), view, false);
    return referee.getNotes().find((n) => n.rule === "G421")?.count ?? 0;
  };
  const counts = [hold(0, 2.5, pinned), hold(2.5, 4, pinned), hold(4, 6.7, pinned)];
  referee.newMatch();
  hold(0, 2, pinned);
  hold(2, 6, v);
  counts.push(hold(6, 8, pinned));
  check(
    "holding an opponent for over 3 s is a PIN, and again every 3 s; letting go ends it",
    counts.join() === "0,1,2,0",
    counts.join()
  );
}

console.log("\n" + passes + " passed, " + failures + " failed");
if (failures > 0) process.exit(1);
