// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Checks the Drive Sim's extras: shot records, run statistics, replay and ghost (`npm run test:extras`). */

import * as THREE from "three";
import { sortFieldFiles } from "../../src/main/assetUtil";
import { POINTS } from "../../src/shared/physics/FieldScore";
import {
  BIOBUZZ,
  HIVE_SHAPE,
  cellMouth,
  hiveAngleFor,
  hiveSolids,
  simToLogTranslation
} from "../../src/shared/physics/GamePresets";
import BallCues from "../../src/shared/physics/robotsim/BallCues";
import MatchCues from "../../src/shared/physics/robotsim/MatchCues";
import { cutMatch } from "../../src/shared/physics/robotsim/matchRecording";
import { makeSensor } from "../../src/shared/physics/robotsim/RobotSetup";
import { RobotSim, RobotSimView } from "../../src/shared/physics/robotsim/RobotSim";
import RunRecorder, { GhostWriter, ghostPose, readGhost } from "../../src/shared/physics/robotsim/RunRecorder";
import RunStats, { advice, findings } from "../../src/shared/physics/robotsim/RunStats";
import SmoothView from "../../src/shared/physics/robotsim/SmoothView";
import { blocks, fieldTags, looking, poseNumbers, seenTags } from "../../src/shared/physics/robotsim/TagVision";
import { teamRobot } from "../../src/shared/physics/robotsim/TeamRobot";
import Pace from "../../src/shared/renderers/field3d/look/Pace";
import MenuCamera, { SHOT_SECONDS } from "../../src/shared/renderers/field3d/MenuCamera";
import thinOut from "../../src/shared/renderers/field3d/thinOut";
import { DESIGNS, signCorners } from "../../src/shared/renderers/field3d/workers/botDesigns";
import Daylight, { findAxle } from "../../src/shared/renderers/field3d/workers/daylight";
import onlySeen from "../../src/shared/renderers/field3d/workers/onlySeen";
import { packMesh, unpackMesh } from "../../src/shared/renderers/field3d/workers/pack";
import takeOutHives from "../../src/shared/renderers/field3d/workers/takeOutHives";
import { POOLS, RIVER, SHOP, toPool } from "../../src/shared/renderers/field3d/world/layout";

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failed++;
  console.log((ok ? "PASS " : "FAIL ") + name + (detail === "" ? "" : "  " + detail));
}
const near = (a: number, b: number, slack: number) => Math.abs(a - b) <= slack;

// A robot that drives a while, then shoots its preloads
const setup = teamRobot();
const sim = new RobotSim(setup, BIOBUZZ.starts.blue, 7);
const views: RobotSimView[] = [];
const devices = (kind: string) =>
  setup.mechanisms.filter((m) => m.kind === kind).flatMap((m) => m.drives.map((d) => d.device));
const run = (seconds: number) => {
  for (let t = 0; t < seconds; t += 0.015) {
    sim.advance(0.015);
    views.push(sim.view());
  }
};
run(0.2);
const wheels = setup.mechanisms.filter((m) => m.kind === "wheel").flatMap((m) => m.drives);
for (const w of wheels) sim.jog(w.device, w.flip ? -0.6 : 0.6);
run(1.2);
for (const w of wheels) sim.jog(w.device, 0);
run(0.8);
for (const d of devices("flywheel")) sim.jog(d, 0);
const flywheel = setup.mechanisms.find((m) => m.kind === "flywheel")!;
for (const d of flywheel.drives) sim.jog(d.device, d.flip ? -0.9 : 0.9);
run(2.5);
const wheelSpeed = views[views.length - 1].mech[flywheel.id][1];
if (wheelSpeed < 0) for (const d of flywheel.drives) sim.jog(d.device, d.flip ? 0.9 : -0.9);
run(2.5);
const gate = setup.mechanisms.find((m) => m.kind === "gate");
const gateRule = setup.balls.gates[0];
if (gate !== undefined && gateRule !== undefined) {
  const middle = (gateRule.openFrom + gateRule.openTo) / 2;
  for (const d of gate.drives)
    sim.jog(d.device, d.atUs + (((middle - d.atPos) * (d.flip ? -1 : 1) * d.ratio) / 300) * 2000);
}
const roller = setup.mechanisms.find((m) => m.kind === "roller")!;
for (const d of roller.drives) sim.jog(d.device, d.flip ? -1 : 1);
run(1.5);
if (views[views.length - 1].fired === 0) {
  for (const d of roller.drives) sim.jog(d.device, d.flip ? 1 : -1);
  run(1.5);
}
// Off again, or it takes a ball that missed back in and shoots that too
for (const d of roller.drives) sim.jog(d.device, 0);
run(3);
const end = views[views.length - 1];

check("the robot shot its preloads", end.fired > 0, end.fired + " fired");
check("every shot has a record", end.shots.length === Math.min(16, end.fired));
check(
  "every shot's record says how it ended",
  end.shots.every((s) => s.result !== "air" && s.end > s.t),
  end.shots.map((s) => s.result).join(" ")
);
const scoredShots = end.shots.filter((s) => s.result === "red" || s.result === "blue").length;
check("records agree with the scored counter", scoredShots === end.scored, scoredShots + " / " + end.scored);
check(
  "a view's records don't change afterwards",
  views.some((v) => v.shots.some((s) => s.result === "air"))
);

// A shot measured on the real robot (robotSimTests.ts has them all): it scores, and its record says for whom
{
  const mouth = cellMouth("blue", "rear").center;
  const spot = { x: mouth[0] + 0.763, y: mouth[1] + 1.1, headingDeg: (Math.atan2(-1.1, -0.763) * 180) / Math.PI };
  const good = new RobotSim(setup, spot, 3);
  const inside = good as any;
  inside.byId.get(setup.balls.shooter.turret).q = 0;
  inside.byId.get(setup.balls.shooter.hood).q = ((12 + (0.61 - 0.452) * 85) * Math.PI) / 180;
  inside.byId.get(setup.balls.shooter.flywheel).w = ((1975 / 28) * 2 * Math.PI) / 0.769;
  inside.launch();
  for (let i = 0; i < 2500 && inside.flights.length > 0; i++) inside.fly(0.001);
  const [shot] = good.view().shots;
  check("a shot into blue's CELL is blue's", good.view().scored === 1 && shot.result === "blue", shot.result);
  const [x, y] = simToLogTranslation([spot.x, spot.y]);
  check("it says where it was taken from", near(shot.from[0], x, 1e-9) && near(shot.from[1], y, 1e-9));
  good.newMatch();
  inside.byId.get(setup.balls.shooter.flywheel).w = 400;
  inside.launch();
  check("shot numbers carry on after a restock", good.view().shots.length === 1 && good.view().shots[0].id === 2);
}

// Statistics
{
  const stats = new RunStats("blue");
  for (const v of views) stats.update(v);
  const s = stats.summary();
  const first = views[0].pose;
  check("time adds up", near(s.seconds, end.t - views[0].t, 0.03), s.seconds.toFixed(2) + " s");
  check(
    "it drove",
    s.distance > 0.1 && s.topSpeed > 0.2,
    s.distance.toFixed(2) + " m, " + s.topSpeed.toFixed(2) + " m/s"
  );
  check(
    "the distance is at least the straight line",
    s.distance >= Math.hypot(end.pose[0] - first[0], end.pose[1] - first[1]) - 0.01
  );
  check("shots are all counted", s.made + s.gifted + s.missed === end.fired);
  check("one volley", s.cycle === null && near(s.volley ?? 0, end.fired, 0));
  check("the battery sagged", s.lowestVolts < setup.battery.volts && s.peakAmps > 5, s.lowestVolts.toFixed(1) + " V");
  const moved = { ...end, t: end.t + 0.015, pose: [0, 0, 0] as [number, number, number] };
  const picked = new RunStats("blue");
  for (const v of [...views, moved]) picked.update(v);
  check(
    "being picked up isn't driving",
    near(picked.summary().distance, s.distance, 1e-9) && picked.summary().track.length === 2
  );
  // The same views twice, as after a restart of the page's own clock: nothing counts double
  for (const v of views.slice(-20)) stats.update({ ...v });
  check("going back in time adds nothing", near(stats.summary().seconds, s.seconds, 0.31));
}
{
  // A made-up run with every problem in it
  const stats = new RunStats("red");
  const base = views[0];
  const shot = (id: number, t: number, result: "red" | "blue" | "floor") => ({
    id,
    t,
    end: t + 0.8,
    from: [id * 0.1, 0] as [number, number],
    yaw: 0,
    speed: 8,
    result
  });
  const shots = [
    shot(101, 2, "red"),
    shot(102, 2.2, "floor"),
    shot(103, 20, "floor"),
    shot(104, 20.3, "floor"),
    shot(105, 20.5, "blue")
  ];
  for (let i = 0; i <= 3000; i++) {
    const t = i / 100;
    stats.update({
      ...base,
      t,
      speed: [0, 0, 0],
      volts: t > 10 && t < 11 ? 6.4 : 12.5,
      brownout: t > 10 && t < 11,
      motors: { intake: [1, 9, t < 5 ? 0 : 300] },
      tips: [t >= 21 ? base.tips[0] + 1 : base.tips[0], base.tips[1]],
      shots: shots.filter((s) => s.t <= t)
    });
  }
  const s = stats.summary();
  check("hits, misses and gifts are told apart", s.made === 1 && s.missed === 3 && s.gifted === 1);
  check("the cycle is from the end of a volley to the next", near(s.cycle ?? 0, 17.8, 0.01), String(s.cycle));
  check("the TIP's time is known", s.tips === 1 && near(s.tipTimes[0], 21, 0.02));
  check("stalls are found", s.stalls.length === 1 && s.stalls[0][0] === "intake" && near(s.stalls[0][1], 5, 0.05));
  const said = advice(s, "red", 10);
  check("advice starts with the brownout", said[0].includes("6.4 V") && said[0].includes("1.0 s"), said[0]);
  check(
    "advice names the wrong HIVE",
    said.some((a) => a.includes("blue HIVE"))
  );
  check(
    "advice names the stalled motor",
    said.some((a) => a.startsWith("intake"))
  );
  check("advice keeps to its limit", advice(s, "red").length === 3);
  const end = { left: false, autoParked: true, parked: false, cellPoints: 9, toTip: 2 };
  const costly = findings(s, "red", end);
  const gain = (word: string) => costly.find((f) => f.text.includes(word))?.points ?? null;
  check(
    "what the end of a match cost is there, with its points",
    gain("LEAVE") === POINTS.leave && gain("end the match") === POINTS.park && gain("tipped") === POINTS.tip - 9,
    [gain("LEAVE"), gain("end the match"), gain("tipped")].join(", ")
  );
  check("nothing is said about an AUTO that ended well", !costly.some((f) => f.text.includes("PARK counts in AUTO")));
  const worth = costly.map((f) => f.points).filter((v): v is number => v !== null);
  check(
    "the most costly comes first",
    worth.every((v, i) => i === 0 || v <= worth[i - 1]),
    worth.join(", ")
  );
  check("no advice about a run that hardly started", advice({ ...s, seconds: 3 }, "red").length === 0);
}

// Replay
{
  const recorder = new RunRecorder(200);
  check("an empty recorder has nothing to show", recorder.isEmpty() && recorder.at(1) === null);
  views.forEach((v) => recorder.add(v.t, v));
  let worst = 0;
  let same = true;
  for (const v of views) {
    const back = recorder.at(v.t)!;
    for (const key of ["pollen", "held", "nectarRed", "nectarBlue"] as const) {
      same &&= back[key].length === v[key].length;
      v[key].forEach((p, i) => p.forEach((n, k) => (worst = Math.max(worst, Math.abs(n - back[key][i][k])))));
    }
    same &&= back.fired === v.fired && back.tips[0] === v.tips[0] && back.parts.length === v.parts.length;
    worst = Math.max(worst, Math.abs(back.pose[0] - v.pose[0]), Math.abs(back.pose[1] - v.pose[1]));
  }
  check("a replay shows the same field", same && worst < 1e-4, (worst * 1000).toFixed(3) + " mm off at most");
  check(
    "a moment is small",
    recorder.bytes() / views.length < 1500,
    (recorder.bytes() / views.length).toFixed(0) + " bytes"
  );
  const middle = recorder.at((views[40].t + views[41].t) / 2)!;
  const x = (views[40].pose[0] + views[41].pose[0]) / 2;
  check("slow motion glides between moments", near(middle.pose[0], x, 2e-4));
  check("before the start is the start", near(recorder.at(-5)!.t, views[0].t, 1e-9));
  check("after the end is the end", near(recorder.at(1e6)!.t, end.t, 1e-9));
  const short = new RunRecorder(2);
  views.forEach((v) => short.add(v.t, v));
  check("old moments are dropped", near(short.end() - short.start(), 2, 0.05));
}

// The robot moves evenly on the screen, though the reports about it come unevenly
for (const [hertz, name] of [
  [60, "a 60 Hz screen"],
  [120, "a 120 Hz screen"]
] as const) {
  const smooth = new SmoothView();
  const speed = 1.6;
  const still: RobotSimView = { ...views[0], others: [] };
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // About every 16 ms, and a little late, sometimes very
  const reports: { t: number; came: number }[] = [];
  for (let t = 3; t < 9; t += 0.015 + 0.002 * random())
    reports.push({ t, came: t + 40 + 0.0004 + 0.0025 * random() + (random() < 0.02 ? 0.012 : 0) });
  let next = 0;
  let last: number | null = null;
  let uneven = 0;
  let steps = 0;
  let latest = 0;
  const behind: number[] = [];
  for (let now = 43; now < 48.9; now += 1 / hertz) {
    for (; reports[next].came <= now; next++) {
      const { t, came } = reports[next];
      latest = t;
      smooth.add({ ...still, t, pose: [(t - 6) * speed, 0, 0] }, came);
    }
    const shown = smooth.at(now);
    if (shown === null || now < 44) continue;
    const x = shown.pose[0];
    if (last !== null) {
      steps++;
      if (Math.abs((x - last) * hertz - speed) > 0.1 * speed) uneven++;
    }
    last = x;
    behind.push(latest - (x / speed + 6));
  }
  check("the robot moves evenly on " + name, uneven / steps < 0.02, uneven + " of " + steps + " steps are off");
  behind.sort((a, b) => a - b);
  const typical = behind[Math.floor(behind.length / 2)];
  check(
    "and what you see is hardly late",
    typical < 0.014,
    (typical * 1000).toFixed(1) + " ms behind the newest report"
  );
}
{
  const smooth = new SmoothView();
  const parked: RobotSimView = views[0];
  const seen = new Set<RobotSimView | null>();
  for (let i = 0; i < 40; i++) {
    smooth.add({ ...parked, t: 1 + i * 0.016 }, 5 + i * 0.016);
    if (i > 5) seen.add(smooth.at(5 + i * 0.016 + 0.004));
  }
  check("a field where nothing moves isn't drawn again", seen.size === 1);
  smooth.add({ ...parked, t: 0.016, pose: [1, 1, 0] }, 6);
  check("a new robot shows up at once", smooth.at(6)!.pose[0] === 1);
}

// Ghost
{
  const writer = new GhostWriter();
  // Turning through half a turn, where the heading's sign flips
  for (let t = 0; t <= 10; t += 0.015) writer.add(t, [t / 10, -t / 10, 3 + t * 0.1]);
  const ghost = readGhost(JSON.parse(JSON.stringify(writer.finish(120, "2026-12-28"))));
  check("a ghost survives being saved", ghost !== null && ghost.score === 120);
  const at = ghostPose(ghost!, 5)!;
  check("the ghost is where the robot was", near(at[0], 0.5, 0.005) && near(at[1], -0.5, 0.005));
  let smooth = true;
  let last = ghostPose(ghost!, 0)!;
  for (let t = 0.01; t < 9.8; t += 0.01) {
    const now = ghostPose(ghost!, t)!;
    const turn = now[2] - last[2];
    smooth &&= Math.abs(turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI))) < 0.05;
    last = now;
  }
  check("the ghost doesn't spin when its heading wraps", smooth);
  check(
    "there is no ghost before START or after the end",
    ghostPose(ghost!, -1) === null && ghostPose(ghost!, 60) === null
  );
  check("junk isn't a ghost", readGhost({ score: 1, xyh: [1, 2] }) === null && readGhost("x") === null);
}

// Refilling the robot to tune its shooter
{
  const tuned = new RobotSim(setup, BIOBUZZ.starts.blue, 7);
  const loaded = tuned.view().holding;
  tuned.path = [];
  tuned.refill();
  check(
    "a refill gives the robot as much as it starts with",
    loaded > 0 && tuned.view().holding === loaded,
    "" + loaded
  );
  tuned.refill();
  check("a full robot doesn't get more", tuned.view().holding === loaded);
  const { enterNectar, free } = tuned.world;
  enterNectar.call(tuned.world, "blue", 2);
  const old = free.filter((ball) => ball.nectar === undefined);
  for (let i = 0; i < 100; i++) free.push({ x: 0, y: 0, z: 1, vx: 0, vy: 0, vz: 0 });
  tuned.refill();
  const left = tuned.world.free;
  check(
    "the oldest POLLEN goes when the floor is full, NECTAR stays",
    left.length === 60 && !left.some((ball) => old.includes(ball)) && left.some((ball) => ball.nectar === "blue"),
    left.length + " left"
  );
  const empty = teamRobot();
  empty.balls.preload = 0;
  const own = new RobotSim(empty, BIOBUZZ.starts.blue, 7);
  own.refill();
  check("a robot that starts without balls gets four", own.view().holding === 4);
}

// Shots and pickups
{
  const balls = new BallCues();
  const heard = views.flatMap((v) => balls.update(v));
  const shots = heard.filter((cue) => cue === "shot").length;
  check("each ball the robot shoots is heard", shots > 0 && shots === end.fired, shots + " of " + end.fired);
  const pickups = heard.length - shots;
  const loaded = views[0].holding;
  const held = views[views.length - 1].holding;
  check(
    "each ball it picks up is heard, but not the ones it starts with",
    pickups === end.fired + held - loaded && heard[0] === "shot",
    heard.join(" ")
  );
  const next = (t: number, fired: number, holding: number) => balls.update({ t, fired, holding }).join(" ");
  const last = views[views.length - 1].t;
  check(
    "a pickup is heard, also while shooting, and a new match is quiet",
    [
      next(last + 1, end.fired, held + 1),
      next(last + 2, end.fired, held + 1),
      next(last + 3, end.fired + 1, held + 1),
      next(0, 0, 4),
      next(1, 0, 4)
    ].join() === "pickup,,shot pickup,,"
  );
}

// The match clock
{
  const clock = new MatchCues();
  const during: string[] = [];
  const say = (step: "off" | "countdown" | "auto" | "transition" | "teleop" | "over", length: number) => {
    for (let left = length; left >= -0.001; left -= 0.05)
      during.push(...clock.update(step, length === 0 ? null : Math.max(0, left)));
  };
  say("countdown", 3);
  say("auto", 30);
  say("transition", 8);
  say("teleop", 120);
  say("over", 0);
  say("off", 0);
  const whole = during.splice(0).join(" ");
  say("countdown", 3);
  say("auto", 5);
  say("off", 0);
  check(
    "a match is called out as at an event",
    whole === "three two one charge autoEnd pickUp three two one teleop lastMinute whistle matchEnd",
    whole
  );
  check("a match that is stopped falls silent", during.join(" ") === "three two one charge stopped", during.join(" "));

  // A recording of a whole match that starts 7 s in, a bit off center and with some hiss: [when it starts, how long]
  const rate = 8000;
  const sounds: [number, number][] = [
    ...[0, 0.3, 0.6].map((at): [number, number] => [at, 0.25]),
    ...[30, 30.7, 31.4].map((at): [number, number] => [at, 0.6]),
    [32.05, 0.55],
    [32.95, 1.1],
    ...[34.95, 35.95, 36.95].map((at): [number, number] => [at, 0.3]),
    [38, 2],
    [98, 2.2],
    [138, 2.1],
    [158, 3]
  ];
  const record = (list: [number, number][], intro: number) => {
    const out = new Float32Array(172 * rate);
    for (let i = 0; i < out.length; i++) out[i] = 0.02 + 0.0005 * Math.sin(i * i);
    for (const [at, length] of list)
      for (let i = 0; i < length * rate; i++) out[Math.round((intro + at) * rate) + i] += 0.4 * Math.sin(i * 0.5);
    return out;
  };
  const cuts = cutMatch([record(sounds, 7), record(sounds, 7)], rate);
  const where = [...(cuts ?? [])].map(([cue, { from, to }]) => [cue, from / rate - 7, to / rate - 7] as const);
  const expected: Record<string, [number, number]> = {
    charge: [0, 0.85],
    autoEnd: [30, 32],
    pickUp: [32.05, 34.05],
    three: [34.95, 35.25],
    two: [35.95, 36.25],
    one: [36.95, 37.25],
    teleop: [38, 40],
    lastMinute: [98, 100.2],
    whistle: [138, 140.1],
    matchEnd: [158, 161]
  };
  check(
    "a recording of a match is cut into the clock's sounds",
    where.length === 10 &&
      where.every(([cue, from, to]) => {
        const [start, stop] = expected[cue];
        return Math.abs(from - start) < 0.03 && to >= stop - 0.02 && to < stop + 0.3;
      }),
    where.map(([cue, from, to]) => cue + " " + from.toFixed(2) + "-" + to.toFixed(2)).join(", ")
  );
  const beats = Array.from({ length: 23 }, (_, i): [number, number] => [i * 7.3, 0.5]);
  check(
    "a song or a short sound isn't a match",
    cutMatch([record(beats, 1)], rate) === null && cutMatch([new Float32Array(3 * rate)], rate) === null
  );
}

// What a Limelight sees
{
  const DEG = Math.PI / 180;
  const up = { red: 30 * DEG, blue: 30 * DEG };
  const tags = fieldTags(up);
  check(
    "there are 16 tags, 30 to 45",
    tags
      .map((t) => t.id)
      .sort()
      .join() === Array.from({ length: 16 }, (_, i) => 30 + i).join()
  );
  const square = tags.every(({ axes: [x, y, z] }) => {
    const cross = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    return cross.every((v, i) => near(v, z[i], 1e-9));
  });
  check("each tag's directions make a right-handed frame", square);
  const straight = poseNumbers(looking([1, 2, 3], -Math.PI / 2));
  check("a pose has its place first", straight.slice(0, 3).join() === "1,2,3");

  // From behind the field's middle, looking up at blue's raised CELL
  const from = (x: number, y: number, yaw: number, pitch = 25) => looking([x, y, 0.3], yaw * DEG, pitch * DEG);
  const x = 0.32;
  const seen = seenTags(from(x, 1.6, -90), up);
  const ids = seen.map((t) => t.id);
  check(
    "in front of blue's rear CELL it sees blue's rear tags",
    [42, 43, 44, 45].every((id) => ids.includes(id)),
    ids.join()
  );
  const blue = seen.filter((t) => t.id >= 42).sort((a, b) => a.id - b.id);
  check(
    "their numbers go up from left to right",
    blue.every((t, i) => i === 0 || t.tx > blue[i - 1].tx)
  );
  check("facing away it sees nothing", seenTags(from(x, 1.6, 90), up).length === 0);
  check("above the HIVE it sees nothing", seenTags(looking([x, 0.6, 2.4], -90 * DEG, -60 * DEG), up).length === 0);
  check("from the other side it doesn't see them", !seenTags(from(x, -1.6, 90), up).some((t) => t.id >= 42));
  // Turning left moves everything to the right
  const turned = seenTags(from(x, 1.6, -85), up).find((t) => t.id === 43)!;
  const was = blue.find((t) => t.id === 43)!;
  check(
    "turning left moves a tag right",
    turned.tx - was.tx > 4 && turned.tx - was.tx < 7,
    (turned.tx - was.tx).toFixed(2)
  );
  // Its place, worked out again from the field
  const tag = tags.find((t) => t.id === 43)!;
  const distance = Math.hypot(tag.at[0] - x, tag.at[1] - 1.6, tag.at[2] - 0.3);
  check("its distance is right", near(Math.hypot(...was.inCamera.at), distance, 1e-9), distance.toFixed(2) + " m");

  // The exact line-of-sight test against small steps along the line
  const solids = hiveSolids(up);
  let wrong = 0;
  let through = 0;
  for (let i = 0; i < 1500; i++) {
    const r = (n: number) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1) * 1.5;
    const a: [number, number, number] = [r(1), r(2), Math.abs(r(3))];
    const b: [number, number, number] = [r(4), r(5), Math.abs(r(6)) + 0.4];
    for (const solid of solids) {
      const exact = blocks(solid, a, b);
      let found = false;
      const [c, d] = [Math.cos(solid.angle), Math.sin(solid.angle)];
      for (let k = 0; k <= 1000 && !found; k++) {
        const [px, py, pz] = a.map((v, j) => v + ((b[j] - v) * k) / 1000 - solid.origin[j]);
        const [y, z] = [py * c + pz * d, -py * d + pz * c];
        const [u, v, e] = solid.axis === "y" ? [px, z, y] : [y, z, px];
        found =
          e >= solid.e0 &&
          e <= solid.e1 &&
          solid.edgeNormals.every(([m, n], j) => m * u + n * v <= solid.edgeOffsets[j]);
      }
      if (found) through++;
      // Steps can miss a corner that is only just cut, never the other way around
      if (found && !exact) wrong++;
    }
  }
  check("a solid in the way is never missed", wrong === 0 && through > 100, through + " lines went through one");

  // On a robot: the answer a Limelight's web server gives
  const withCamera = (onTurret = false) => {
    const robot = teamRobot();
    const mechanism = onTurret ? robot.mechanisms.find((m) => m.kind === "turret")!.id : "";
    robot.devices.push({
      name: "limelight",
      tag: "EthernetDevice",
      hub: -1,
      port: 0,
      bus: 0,
      model: "",
      extra: {},
      spec: null
    });
    robot.sensors.push(makeSensor("camera", "limelight", { x: 5, y: 2, z: 11, pitchDeg: 25, mechanism }));
    return robot;
  };
  const spot = { x, y: 1.6, headingDeg: -80 };
  const robot = new RobotSim(withCamera(), spot, 4);
  robot.advance(0.03);
  check("a picture takes time", robot.limelightAnswer() === null);
  robot.advance(0.2);
  const answer = JSON.parse(robot.limelightAnswer()!);
  check("each answer comes once", robot.limelightAnswer() === null);
  check("it has targets", answer.v === 1 && answer.Fiducial.length >= 4 && answer.Fiducial[0].fam === "36H11C");
  check(
    "the biggest tag is the main one",
    near(answer.tx, answer.Fiducial[0].tx, 1e-9) && answer.ta < 5 && answer.ta > 0.05
  );
  check("the readouts have the same tags", robot.view().tags!.length >= 4);
  // Where the robot's code thinks the tag is, against where it is
  const target = answer.Fiducial[0];
  const [right, , ahead] = target.t6t_rs;
  const h = robot.heading;
  const real = fieldTags(robot.world.hiveAngles()).find((t) => t.id === target.fID)!;
  const tx = robot.x + ahead * Math.cos(h) + right * Math.sin(h);
  const ty = robot.y + ahead * Math.sin(h) - right * Math.cos(h);
  const off = Math.hypot(tx - real.at[0], ty - real.at[1]);
  check("t6t_rs leads to the tag", off < 0.04, (off * 100).toFixed(1) + " cm off");
  // Turning the way tx says
  const aimed = new RobotSim(withCamera(), { ...spot, headingDeg: spot.headingDeg - target.tx }, 4);
  aimed.advance(0.2);
  const after = JSON.parse(aimed.limelightAnswer()!).Fiducial.find((f: { fID: number }) => f.fID === target.fID);
  check(
    "turning by tx centers the tag",
    // Not exactly: the camera isn't in the middle of the robot, so it moves too
    Math.abs(after.tx) < 2.5 && Math.abs(target.tx) > 10,
    target.tx.toFixed(1) + " -> " + after.tx.toFixed(1)
  );

  const turning = withCamera(true);
  const turret = turning.mechanisms.find((m) => m.kind === "turret")!;
  const onTurret = new RobotSim(turning, { ...spot, headingDeg: spot.headingDeg - 90 }, 4);
  (onTurret as any).byId.get(turret.id).q = 90 * DEG;
  onTurret.advance(0.06);
  check("a camera on the turret looks where the turret does", onTurret.view().tags!.includes(target.fID));
  check("a robot without a camera has no answer", sim.limelightAnswer() === null && end.tags === null);
}
check("log frame helper is a quarter turn", simToLogTranslation([1, 0])[1] === 1);

{
  const config = JSON.stringify({
    name: "2026-2027 Field",
    isFTC: true,
    widthInches: 143,
    heightInches: 143,
    gamePieces: [{ name: "Pollen" }, { name: "Nectar (Blue)" }]
  });
  const all = ["1a2b-config.json", "model.glb", "3c4d-model_0.glb", "model_1.glb", "notes.txt"];
  const sorted = sortFieldFiles(all, config);
  check(
    "each file gets its name",
    typeof sorted === "object" && sorted.files["model_0.glb"] === all[2] && Object.keys(sorted.files).length === 4
  );
  check("a missing one is named", String(sortFieldFiles(all.slice(0, 3), config)).includes("model_1.glb"));
  check("config.json is asked for", String(sortFieldFiles(["model.glb"], null)).includes("config.json"));
  check("another json is refused", typeof sortFieldFiles(all, "{}") === "string");

  // FIRST's model has the HIVEs tipped, turned Y-up. Out of it they are level, with the pivot at the origin.
  const { pivotX, pivotHeight } = HIVE_SHAPE;
  const turn = new THREE.Matrix4().makeRotationX(Math.PI / 2);
  const scene = new THREE.Group();
  const hive = new THREE.Group();
  hive.userData.name = "am-5853-Red Hive <1>";
  scene.add(hive);
  const placed = turn
    .clone()
    .invert()
    .multiply(new THREE.Matrix4().makeTranslation(-pivotX, 0, pivotHeight))
    .multiply(new THREE.Matrix4().makeRotationX(hiveAngleFor("audience")));
  for (const [name, y] of [
    ["Red Cell (Scoring) <1>", 0.4],
    ["Red Cell (Audience) <1>", -0.4]
  ] as const) {
    const cell = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1));
    cell.userData.name = name;
    cell.applyMatrix4(placed.clone().multiply(new THREE.Matrix4().makeTranslation(0, y, 0)));
    hive.add(cell);
  }
  const { red, blue } = takeOutHives(scene, turn);
  const at = new THREE.Vector3();
  red!.updateMatrixWorld(true);
  red!.children[0].children[0].getWorldPosition(at);
  check("a HIVE comes out level", near(at.x, 0, 1e-6) && near(at.y, 0.4, 1e-6) && near(at.z, 0, 1e-6));
  check("and is gone from the field", scene.children.length === 0 && blue === undefined);
}

// -------------------------------------------------------------------------------------------- The look keeps up with the computer
{
  /** Draws for this long (s). `cost` = how long a frame takes (ms), given how much smaller the picture is. */
  const run = (
    pace: Pace,
    from: number,
    seconds: number,
    cost: (share: number, second: number) => number,
    hertz = 60
  ) => {
    const seen: number[] = [];
    for (let now = from; now < from + seconds * 1000; ) {
      now += Math.max(1000 / hertz, cost(pace.share, (now - from) / 1000));
      pace.drew(now, true);
      if (seen[seen.length - 1] !== pace.share) seen.push(pace.share);
    }
    return seen;
  };
  check("a fast computer gives nothing up", run(new Pace(), 0, 300, () => 9).join() === "1");
  check(
    "...nor for what is slow to load",
    run(new Pace(), 0, 60, (_, t) => (t < 4 ? 700 : t > 20 && t < 22 ? 900 : 12)).join() === "1"
  );
  const slow = run(new Pace(), 0, 60, (share) => 6 + 20 * share * share);
  check("a slow one gives up just enough", slow[slow.length - 1] === 0.88, slow.join(" "));
  const slowest = run(new Pace(), 0, 60, (share) => 20 + 80 * share * share);
  check("the slowest ends at the last step", slowest[slowest.length - 1] === 0.77, slowest.join(" "));
  check("and is still sharp enough far away", Math.min(...slowest) > 0.75);
  let kept = 0;
  run(new Pace(0, (step) => (kept = step)), 0, 60, (share) => 20 + 80 * share * share);
  check("...and starts there the next time", new Pace(kept).share === 0.77, "step " + kept);
  const fine = new Pace(99);
  fine.setFine(true);
  const least = fine.share;
  fine.setFine(false);
  check(
    "only a Retina screen gets fewer dots than that",
    least < 0.7 && fine.share === 0.77,
    least + " and " + fine.share
  );
  const other = run(new Pace(0, (step) => (kept = step)), 0, 200, () => 60);
  check(
    "it stays sharp when that isn't what makes it slow",
    other[other.length - 1] === 1 && other.length < 6 && kept === 0,
    other.join(" ")
  );
  let frame = 0;
  const jerky = run(new Pace(), 0, 60, () => (frame++ % 7 === 0 ? 120 : 12));
  check("nor for a frame that waits now and then", jerky.join() === "1", jerky.join(" "));
  // Near the limit it must not keep switching: that is worse to look at than a soft picture
  const edge = run(new Pace(), 0, 1200, (share) => 6 + 20 * share * share);
  check("it doesn't keep switching", edge.length < 14, edge.length + " changes in 20 min");
  const busy = run(new Pace(), 0, 240, (share, t) => (t < 30 ? 60 * share * share : 10));
  check("after a build it gets sharp again", busy.includes(0.77) && busy[busy.length - 1] === 1, busy.join(" "));
  const still = new Pace();
  for (let i = 1; i < 3000; i++) still.drew(i * 33, false);
  check("the idling world doesn't count as slow", still.share === 1);

  const inMatch = new Pace();
  inMatch.hold(true);
  const steady = run(inMatch, 0, 60, () => 45);
  check("in a match the picture doesn't change, however slow it is", steady.join() === "1", steady.join(" "));
  inMatch.hold(false);
  check("the next one gets a step less", inMatch.share < 1, String(inMatch.share));

  const goal = new Pace();
  goal.setGoal(120);
  const eager = run(goal, 0, 60, (share) => 6 + 8 * share * share, 120);
  check("on a fast screen it aims for 90 frames a second", eager[eager.length - 1] < 1, eager.join(" "));

  /** A 120 Hz screen: how many frames a second it gets after a while. `cost` = how long one takes (ms). */
  const fast = (pace: Pace, cost: (second: number) => number, from: number, seconds: number) => {
    let last = from;
    let frames = 0;
    for (let now = from; now < from + seconds * 1000; now += 1000 / 120) {
      if (now - last < Math.max(pace.shortestMs, cost((now - from) / 1000))) continue;
      last = now;
      pace.drew(now, true);
      if (now > from + (seconds - 1) * 1000) frames++;
    }
    return frames;
  };
  const all = fast(new Pace(), () => 7, 0, 10);
  check("a fast screen gets all of its frames", all > 115, all + " a second");
  const uneven = new Pace(3); // Nothing left to give up
  const half = fast(uneven, (t) => (Math.floor(t * 120) % 3 === 0 ? 14 : 7), 0, 10);
  check("or every other one, if some would come late", Math.abs(half - 60) < 3, half + " a second");
  const again = fast(uneven, () => 7, 10000, 30);
  check("and all again when there is time for them", again > 115, again + " a second");
}

// -------------------------------------------------------------------------------------------- Lighter models
{
  const paint = (geometry: THREE.BufferGeometry, color: number[]) => {
    const colors = new Uint8Array(geometry.getAttribute("position").count * 3).map((_, i) => color[i % 3]);
    return geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3, true));
  };
  const box = paint(new THREE.BoxGeometry(0.2, 0.1, 0.3).toNonIndexed(), [10, 20, 200]);
  const thin = thinOut(box, 0.002);
  check("a box keeps its 12 triangles", thin.getIndex()!.count === 36);
  check(
    "...and its size and color",
    (() => {
      thin.computeBoundingBox();
      const size = thin.boundingBox!.getSize(new THREE.Vector3());
      return near(size.x, 0.2, 1e-6) && near(size.z, 0.3, 1e-6) && thin.getAttribute("color").array[2] === 200;
    })()
  );
  const screw = paint(new THREE.CylinderGeometry(0.0008, 0.0008, 0.002, 24), [0, 0, 0]);
  check("a screw too small to see goes", thinOut(screw, 0.005).getIndex()!.count === 0);
  const ball = paint(new THREE.SphereGeometry(0.05, 64, 48), [250, 200, 20]);
  const rough = thinOut(ball, 0.008).getIndex()!.count / ball.getIndex()!.count;
  check("a rough copy has far fewer", rough < 0.25, (rough * 100).toFixed(0) + "%");

  // A closed box with a small one in it, and an open one next to it
  const triangles = (g: THREE.BufferGeometry) => g.getIndex()!.count / 3;
  const indexed = (g: THREE.BufferGeometry) =>
    g.setIndex(Array.from({ length: g.getAttribute("position").count }, (_, i) => i));
  const outer = indexed(new THREE.BoxGeometry(0.2, 0.2, 0.2).toNonIndexed());
  const inner = indexed(new THREE.BoxGeometry(0.05, 0.05, 0.05).toNonIndexed());
  onlySeen([outer, inner]);
  check("what is in a closed box goes", triangles(inner) === 0 && triangles(outer) === 12, triangles(inner) + " left");
  const tray = indexed(new THREE.BoxGeometry(0.2, 0.2, 0.2).toNonIndexed());
  tray.setIndex([...tray.getIndex()!.array].filter((_, i) => Math.floor(i / 6) !== 2)); // Without its lid
  const thing = indexed(new THREE.BoxGeometry(0.05, 0.05, 0.05).toNonIndexed());
  onlySeen([tray, thing]);
  check("what is in an open one stays", triangles(thing) >= 10 && triangles(tray) === 10, triangles(thing) + " of 12");

  // Light: a deep open box just over the floor
  const rest = new THREE.Matrix4().makeTranslation(0, 0, 0.12);
  const crate = paint(new THREE.BoxGeometry(0.1, 0.1, 0.2).toNonIndexed(), [200, 200, 200]);
  crate.setIndex(Array.from({ length: 36 }, (_, i) => i).filter((i) => Math.floor(i / 6) !== 4));
  const day = Daylight.in([{ geometry: crate, rest }])!;
  const [floor, side] = [day.open(0, 0, 0.022, 0, 0, 1), day.open(0.05, 0, 0.12, 1, 0, 0)];
  check(
    "it is dark in a box and light beside it",
    floor < 0.45 && side > 0.75,
    floor.toFixed(2) + ", " + side.toFixed(2)
  );
  const lit = day.put(crate, rest, null);
  check(
    "where the light changes, there are more corners",
    triangles(lit) > 10 && triangles(lit) < 600,
    triangles(lit) + " triangles"
  );
  check(
    "...and the box is as large as before",
    (() => {
      lit.computeBoundingBox();
      return near(lit.boundingBox!.getSize(new THREE.Vector3()).length(), Math.hypot(0.1, 0.1, 0.2), 1e-6);
    })()
  );
  const under = day.underneath();
  const [across, deep] = under.size;
  const dark = under.data[(across >> 1) + across * (deep >> 1)];
  check("the floor is dark under a robot, and not far from it", dark < 120 && under.data[0] > 250, String(dark));
  const wheel = new THREE.CylinderGeometry(0.05, 0.05, 0.04, 32);
  check(
    "a wheel is told from a box",
    findAxle([{ geometry: wheel, rest }])?.along === 1 && findAxle([{ geometry: crate, rest }]) === null
  );

  // The other robots' looks, in the 16 in square they drive around with (Bots.ts)
  for (const [i, make] of DESIGNS.entries()) {
    const { solid, wheels, wheelAt, balls, signs } = make();
    solid.computeBoundingBox();
    const { min, max } = solid.boundingBox!;
    const most = Math.max(-min.x, -min.y, max.x, max.y) / 0.0254;
    const count = (solid.getAttribute("position").count + 4 * wheels[0].getAttribute("position").count) / 3;
    check(
      "robot design " + (i + 1) + " fits, holds 4 balls and shows its number",
      most < 8.4 && max.z < 0.42 && wheelAt[1] + 0.95 < 8.3 && balls.length === 4 && signs.length >= 2,
      most.toFixed(1) + " in"
    );
    check("...and it is light", count < 13000, count + " triangles");
    const [a, b, , d] = signCorners(signs[0]);
    check("...its digits the right way around", a.z > d.z && Math.abs(a.z - b.z) < 1e-6);
  }

  const mesh = new THREE.Mesh(thin);
  mesh.name = "metal";
  mesh.layers.set(2);
  mesh.castShadow = true;
  const transfer: Transferable[] = [];
  const back = unpackMesh(structuredClone(packMesh(mesh, transfer), { transfer: [...transfer] as ArrayBuffer[] }));
  check(
    "a model arrives from the worker as it left",
    back.name === "metal" &&
      back.layers.mask === 4 &&
      back.castShadow &&
      back.geometry.getIndex()!.count === 36 &&
      back.geometry.getAttribute("color").normalized &&
      new Set(transfer).size === transfer.length
  );
}

// -------------------------------------------------------------------------------------------- The moon around the field
{
  const away = (x: number, y: number) => Math.hypot(Math.max(Math.abs(x) - 1.83, 0), Math.max(Math.abs(y) - 1.83, 0));
  check(
    "no molten cheese near the field",
    POOLS.every(([x, y, r]) => away(x, y) - r > 4)
  );
  check("nor in the store", toPool(SHOP.x, SHOP.y) > SHOP.width);
  check("the store leaves room for the lamps", away(SHOP.x, SHOP.y) > 6);
  check("the river ends in a pool", toPool(RIVER[0][0], RIVER[0][1]) < -1);
}

// -------------------------------------------------------------------------------------------- Behind the main menu
{
  (globalThis as any).window = { matchMedia: () => ({ matches: false }) };
  const camera = new THREE.PerspectiveCamera(50, 1.6);
  const robot = new THREE.Object3D();
  robot.position.set(-0.6, 0, -1.4);
  robot.updateMatrixWorld();
  // Your camera, as the game puts it there before every picture
  const yours: Record<string, [THREE.Vector3, THREE.Vector3, THREE.Vector3]> = {
    field: [new THREE.Vector3(0, 1.85, -4.55), new THREE.Vector3(0, 0.85, 0), new THREE.Vector3(0, 1, 0)],
    driver: [new THREE.Vector3(-3.1, 1.75, 0.6), new THREE.Vector3(0, 0.4, 0), new THREE.Vector3(0, 1, 0)],
    above: [new THREE.Vector3(0, 5.2, 0), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 1)]
  };
  const picture = (menu: MenuCamera, view: string) => {
    const [eye, at, up] = yours[view];
    camera.position.copy(eye);
    camera.up.copy(up);
    camera.lookAt(at);
    const own = camera.quaternion.clone();
    camera.up.set(0, 1, 0);
    if (menu.isActive()) menu.update(camera, robot, 1 / 60);
    return {
      eye: camera.position.clone(),
      turn: camera.quaternion.angleTo(own),
      away: camera.position.distanceTo(eye)
    };
  };
  /** Into what stands in the middle of the field, or down into the ground. */
  const hits = ({ x, y, z }: THREE.Vector3) => y < 0.3 || (Math.hypot(x, z) < 0.7 && y < 1.8);
  let clear = true;
  let even = true;
  let home = true;
  for (const view of Object.keys(yours)) {
    const menu = new MenuCamera();
    menu.open(false);
    for (let look = 0; look < 4; look++) {
      for (let i = 0; i < SHOT_SECONDS * 60 && !menu.isOver(); i++) clear &&= !hits(picture(menu, view).eye);
      menu.next(true);
      // Off to your camera, and back to the menu
      const fly = (open: boolean) => {
        if (open) menu.open(true);
        else menu.close();
        let last = picture(menu, view).eye;
        for (let i = 0; i < 100; i++) {
          const { eye } = picture(menu, view);
          clear &&= !hits(eye);
          even &&= eye.distanceTo(last) < 0.35 && eye.toArray().every(isFinite);
          last = eye;
        }
      };
      fly(false);
      const { turn, away } = picture(menu, view);
      home &&= turn < 1e-3 && away < 1e-6 && !menu.isActive();
      fly(true);
      for (let i = 0; i < look + 1; i++) menu.next(true);
    }
  }
  check("the menu's camera flies into nothing", clear);
  check("and without a jump", even);
  check("closing the menu ends exactly at your own camera", home);
  const alone = new MenuCamera();
  alone.open(false);
  alone.next(false);
  picture(alone, "field");
  check("without a robot there is no look at it", camera.position.length() > 3);
}

console.log(failed === 0 ? "\nAll passed" : "\n" + failed + " FAILED");
if (failed > 0) process.exit(1);
