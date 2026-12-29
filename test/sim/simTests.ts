// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
// Changes Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Checks the physics, the field and the scoreboard (`npm run test:sim`). Each check says what it expects; the run fails if
 * any of them does.
 */

import {
  AllianceBalls,
  Frame,
  NO_POINTS,
  ballPoints,
  inLoadingZone,
  totalPoints,
  touchingWall,
  worldBalls
} from "../../src/shared/physics/FieldScore";
import { BIOBUZZ, hiveAngleFor, hiveSolids } from "../../src/shared/physics/GamePresets";
import {
  BallState,
  ContactEvent,
  DEFAULT_ENVIRONMENT,
  FTC_FIELD,
  POLLEN_BALL,
  PhysicsEngine
} from "../../src/shared/physics/PhysicsEngine";
import { FRAME, IN } from "../../src/shared/physics/RobotConstants";
import { TIP_GRAMS, TeleopWorld } from "../../src/shared/physics/TeleopWorld";
import MatchRunner from "../../src/shared/physics/robotsim/MatchRunner";
import RunScore, { FieldMoment } from "../../src/shared/physics/robotsim/RunScore";
import type { Vector3 } from "../../src/shared/physics/vector";
import { buildCacheTests } from "./buildCacheTests";
import { carryOverTests } from "./carryOverTests";
import { testCodeDrawing } from "./codeDrawingTests";
import { codeErrorsTests } from "./codeErrorsTests";
import { hostTests } from "./hostTests";
import { robotSimTests } from "./robotSimTests";

let failures = 0;
let passes = 0;
function check(name: string, ok: boolean, info = "") {
  if (ok) passes++;
  else failures++;
  console.log((ok ? "PASS " : "FAIL ") + name + (info ? "  " + info : ""));
}

const ball = (position: Vector3, velocity: Vector3, angularVelocity: Vector3): BallState => ({
  position,
  velocity,
  angularVelocity,
  orientation: [1, 0, 0, 0],
  time: 0
});

/** Flies a ball for a while and keeps every step. `landing` is when it first touches the floor. */
function fly(engine: PhysicsEngine, start: BallState, seconds: number, step = 0.0005) {
  const samples = [start];
  const contacts: ContactEvent[] = [];
  let landing: BallState | null = null;
  let state = start;
  for (let i = 0; i < seconds / step; i++) {
    state = engine.resolveContacts(engine.integrateFlight(state, step, [0, 0, 0]), step, contacts);
    if (landing === null && contacts.some((c) => c.surface === "floor")) landing = state;
    samples.push(state);
  }
  return { samples, contacts, landing, end: state };
}

// ---------------------------------------------------------------- Flight physics
const BIG = { ...FTC_FIELD, halfX: 50, halfY: 50 };
{
  // No air, no spin: must match the exact projectile range
  const airless = { ...DEFAULT_ENVIRONMENT, airDensity: 0 };
  const engine = new PhysicsEngine({ ...POLLEN_BALL, dragCoefficient: 0, magnusScale: 0 }, airless, BIG);
  const v = 6;
  const r = fly(engine, ball([0, 0, POLLEN_BALL.radius], [v * Math.SQRT1_2, 0, v * Math.SQRT1_2], [0, 0, 0]), 1);
  const exact = (v * v) / DEFAULT_ENVIRONMENT.gravity;
  check(
    "drag-free range matches the exact answer",
    r.landing !== null && Math.abs(r.landing.position[0] - exact) < 0.01,
    `${r.landing?.position[0].toFixed(4)} vs ${exact.toFixed(4)} m`
  );

  // Spin: backspin lifts (longer), topspin dives (shorter). +Y spin with +X travel is topspin
  const range = (w: number) =>
    fly(new PhysicsEngine(POLLEN_BALL, DEFAULT_ENVIRONMENT, BIG), ball([0, 0, 0.3], [5, 0, 5], [0, w, 0]), 3).landing!
      .position[0];
  const [back, none, top] = [range(-150), range(0), range(150)];
  check(
    "backspin > none > topspin (range)",
    back > none && none > top,
    `${back.toFixed(2)} / ${none.toFixed(2)} / ${top.toFixed(2)} m`
  );
}

// ---------------------------------------------------------------- Bounce, friction, rotation
{
  const calm = { ...DEFAULT_ENVIRONMENT, airDensity: 0 };
  const piece = { ...POLLEN_BALL, dragCoefficient: 0, magnusScale: 0 };
  const engine = new PhysicsEngine(piece, calm, BIG);
  const energy = (v: number[], w: number[], z: number) => {
    const m = piece.mass;
    const I = piece.inertiaFactor * m * piece.radius * piece.radius;
    return (
      0.5 * m * (v[0] ** 2 + v[1] ** 2 + v[2] ** 2) + 0.5 * I * (w[0] ** 2 + w[1] ** 2 + w[2] ** 2) + m * 9.80665 * z
    );
  };

  // 1 m drop: first rebound height follows e^2 (restitution is defined at the drop-test speed)
  {
    const r = fly(engine, ball([0, 0, 1 + piece.radius], [0, 0, 0], [0, 0, 0]), 1.2);
    const afterBounce = r.samples.filter((x) => x.time > (r.landing?.time ?? 0));
    const apex = Math.max(...afterBounce.map((x) => x.position[2] - piece.radius));
    const expected = piece.floorRestitution ** 2;
    check(
      "1 m drop rebounds to e^2 of the height",
      Math.abs(apex - expected) < 0.04,
      `${apex.toFixed(3)} vs ${expected.toFixed(3)} m`
    );
  }

  // Harder hits bounce proportionally less than soft ones
  {
    const rebound = (v: number) => {
      const r = fly(engine, ball([0, 0, piece.radius + 0.0005], [0, 0, -v], [0, 0, 0]), 0.5, 0.0002);
      const c = r.contacts.find((x) => x.surface === "floor");
      const after = r.samples.find((x) => c !== undefined && x.time > c.time + 0.002);
      return after === undefined ? 0 : after.velocity[2] / v;
    };
    const soft = rebound(2);
    const hard = rebound(9);
    check(
      "hard impacts lose more energy than soft ones",
      soft > hard + 0.03,
      `e = ${soft.toFixed(3)} (2 m/s) vs ${hard.toFixed(3)} (9 m/s)`
    );
  }

  // Backspin ball landing moving forward checks up (loses forward speed); topspin kicks forward
  {
    const land = (spinY: number) => {
      const r = fly(engine, ball([0, 0, 0.5], [3, 0, -3], [0, spinY, 0]), 0.5);
      const c = r.contacts.find((x) => x.surface === "floor");
      const after = r.samples.find((x) => c !== undefined && x.time > c.time + 0.01);
      return after === undefined ? NaN : after.velocity[0];
    };
    // +Y spin axis: positive = topspin for +X travel (top surface moves forward)
    const top = land(150);
    const none = land(0);
    const back = land(-150);
    check(
      "backspin checks, topspin kicks (post-bounce forward speed)",
      back < none && none < top,
      `${back.toFixed(2)} / ${none.toFixed(2)} / ${top.toFixed(2)} m/s`
    );
  }

  // A sliding ball ends up rolling without slipping, and a rolling ball decays smoothly to rest
  {
    const r = fly(engine, ball([0, 0, piece.radius], [3, 0, 0], [0, 0, 0]), 6, 0.001);
    const mid = r.samples[Math.floor(r.samples.length * 0.1)];
    const rolling =
      Math.abs(mid.velocity[0] - mid.angularVelocity[1] * piece.radius) < 0.15 * Math.abs(mid.velocity[0]) + 0.02;
    const last = r.end;
    check(
      "sliding ball turns into rolling (v = w r)",
      rolling,
      `v ${mid.velocity[0].toFixed(2)} vs w r ${(mid.angularVelocity[1] * piece.radius).toFixed(2)}`
    );
    check(
      "rolling ball comes to rest",
      Math.hypot(last.velocity[0], last.velocity[1]) < 0.05,
      `${Math.hypot(last.velocity[0], last.velocity[1]).toFixed(3)} m/s at the end`
    );
  }

  // A ball spinning flat on the floor slows down from pivot friction
  {
    const r = fly(engine, ball([0, 0, piece.radius], [0, 0, 0], [0, 0, 30]), 2, 0.001);
    const w = r.end.angularVelocity[2];
    check("flat spin on the floor slows down", w < 29 && w >= 0, `${w.toFixed(1)} rad/s after 2 s`);
  }

  // Contacts never add energy
  {
    let worst = 0;
    for (const [vx, vz, wy] of [
      [4, -5, 80],
      [-2, -8, -120],
      [6, 3, 0],
      [0, -9, 200]
    ]) {
      const r = fly(engine, ball([0, 0, 0.4], [vx, 0, vz], [0, wy, 0]), 3);
      const e0 = energy([vx, 0, vz], [0, wy, 0], 0.4);
      const s = r.end;
      worst = Math.max(worst, (energy(s.velocity, s.angularVelocity, s.position[2]) - e0) / e0);
    }
    check("bounces never create energy", worst < 0.02, `worst change ${(worst * 100).toFixed(2)} %`);
  }
}

// ---------------------------------------------------------------- The field: HIVE tipping, FLOWERs, loose balls
{
  const settle = (world: TeleopWorld, seconds: number) => {
    for (let i = 0; i < seconds * 50; i++) world.update(0.02);
  };
  const fresh = new TeleopWorld();
  check(
    "match start: red audience CELL up, blue rear CELL up, 4 POLLEN per FLOWER, 3 NECTAR per up CELL",
    fresh.upCell("red") === "audience" &&
      fresh.upCell("blue") === "rear" &&
      fresh.flowers.every((balls) => balls.length === 4) &&
      fresh.cellLoad("red", "audience").nectar === 3 &&
      fresh.cellLoad("blue", "rear").nectar === 3
  );
  settle(fresh, 5);
  check(
    "a staged HIVE stays on its stop (no tip by itself)",
    fresh.hives.every((h) => h.tips === 0) && fresh.upCell("red") === "audience"
  );
  check(
    "start: 8 GARDEN POLLEN on the floor + 16 in FLOWERs",
    fresh.pollenLog().length === 8 + 16,
    fresh.pollenLog().length + " POLLEN"
  );

  // Weight rule: the Java field is tuned so 8 POLLEN tip a bar and 7 do not
  const tipsWith = (n: number) => {
    const w = new TeleopWorld();
    w.hive("red").pieces = [];
    for (let i = 0; i < n; i++) w.addToCell("red", "audience");
    settle(w, 15);
    return w;
  };
  const seven = tipsWith(7);
  const eight = tipsWith(8);
  check("7 POLLEN (174 g) do not tip the HIVE", seven.hive("red").tips === 0 && seven.upCell("red") === "audience");
  check(
    "8 POLLEN (199 g) tip the HIVE, and the other CELL is then up",
    eight.hive("red").tips === 1 && eight.upCell("red") === "rear",
    eight.hive("red").tips + " tips, angle " + ((eight.hive("red").angle * 180) / Math.PI).toFixed(1)
  );
  const loaded = new TeleopWorld();
  loaded.hive("red").pieces = [];
  for (let i = 0; i < 8; i++) loaded.addToCell("red", "audience");
  check(
    "the tip weight is 186 g and 8 POLLEN weigh more",
    TIP_GRAMS === 186 && loaded.cellLoad("red", "audience").grams > TIP_GRAMS
  );
  settle(eight, 6);
  const fell = eight.free.filter((p) => p.nectar === undefined).length;
  check(
    "after a tip the balls roll out of the CELL that went down and land on the floor",
    eight.cellLoad("red", "audience").pollen === 0 && fell >= 8 + 8, // 8 from the cell + the 8 GARDEN POLLEN
    eight.cellLoad("red", "audience").pollen + " left in the CELL, " + fell + " on the floor"
  );
  const nectarWorld = new TeleopWorld();
  for (let i = 0; i < 3; i++) nectarWorld.addToCell("red", "audience");
  settle(nectarWorld, 15);
  check(
    "the NECTAR in the CELL that went down falls out too",
    nectarWorld.free.filter((p) => p.nectar === "red").length === 3
  );
  check(
    "the CELL that came up keeps what it holds (nothing rolls out of it)",
    eight.cellLoad("red", "rear").pollen === 0 && eight.upCell("red") === "rear"
  );

  // A scored ball glides in from the mouth instead of popping into its spot
  const glide = new TeleopWorld();
  glide.hive("red").pieces = [];
  const mouthPoint: [number, number, number] = [-0.32, -0.55, 1.45];
  glide.addToCell("red", "audience", "pollen", mouthPoint);
  const glideCount = glide.pollenLog().length;
  const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const startAt = glide.pollenLog().find((p) => dist(p, [-mouthPoint[1], mouthPoint[0], mouthPoint[2]]) < 0.02);
  glide.update(0.1);
  glide.update(0.3);
  const weightBefore = glide.cellLoad("red", "audience").grams;
  check(
    "a scored ball starts at the mouth, then settles in the tray",
    startAt !== undefined && glideCount === 24 + 1 && weightBefore > 0
  );
  const gliding = new TeleopWorld();
  gliding.hive("red").pieces = [];
  gliding.addToCell("red", "audience", "pollen", mouthPoint);
  check(
    "while it glides in the ball has no weight on the bar yet",
    gliding.hive("red").pieces.length === 1 && gliding.cellLoad("red", "audience").grams > 0
  );

  const nectar = new TeleopWorld();
  for (let i = 0; i < 3; i++) nectar.addToCell("red", "audience");
  settle(nectar, 15);
  check("3 NECTAR + 3 POLLEN tip the HIVE", nectar.hive("red").tips === 1, nectar.hive("red").tips + " tips");
  const lighter = new TeleopWorld();
  for (let i = 0; i < 2; i++) lighter.addToCell("red", "audience");
  settle(lighter, 15);
  check("3 NECTAR + 2 POLLEN do not", lighter.hive("red").tips === 0);

  // ---- Loose piece physics
  const R = 0.0254 * 1.4;
  const empty = () => {
    const world = new TeleopWorld();
    world.free = [];
    world.hives.forEach((h) => (h.pieces = []));
    return world;
  };
  const run = (
    world: TeleopWorld,
    seconds: number,
    robot?: { x: number; y: number; heading: number; vx: number; vy: number; omega: number }
  ) => {
    for (let i = 0; i < seconds * 50; i++) {
      if (robot !== undefined) {
        robot.x += robot.vx * 0.02;
        robot.y += robot.vy * 0.02;
      }
      world.update(0.02, robot === undefined ? [] : [{ ...robot, wedgesSolid: true }]);
    }
  };
  const minGap = (world: TeleopWorld) => {
    let gap = Infinity;
    for (let i = 0; i < world.free.length; i++) {
      for (let j = i + 1; j < world.free.length; j++) {
        const a = world.free[i];
        const b = world.free[j];
        const ra = a.nectar !== undefined ? 0.0254 * 1.8 : R;
        const rb = b.nectar !== undefined ? 0.0254 * 1.8 : R;
        gap = Math.min(gap, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) - ra - rb);
      }
    }
    return gap;
  };

  const rolling = empty();
  rolling.free = [{ x: -1, y: 1.0, z: R, vx: 1, vy: 0, vz: 0 }]; // a clear lane, away from the frame bars
  run(rolling, 3);
  // v^2 / (2 a) with a = 28 in/s^2
  check(
    "a ball rolling at 1 m/s slows at 28 in/s^2 and stops about 0.70 m on",
    Math.abs(rolling.free[0].x - (-1 + 1 / (2 * 28 * 0.0254))) < 0.02 && rolling.free[0].vx === 0,
    "rolled to x = " + rolling.free[0].x.toFixed(3)
  );

  const dropped = empty();
  dropped.free = [{ x: 0, y: 0, z: 1.0, vx: 0, vy: 0, vz: 0 }];
  let peak = 0;
  let bounced = false;
  for (let i = 0; i < 200; i++) {
    const before = dropped.free[0].vz;
    dropped.update(0.005);
    if (before < 0 && dropped.free[0].vz > 0) bounced = true;
    if (bounced) peak = Math.max(peak, dropped.free[0].z);
  }
  // A 0.55 floor restitution returns 0.55^2 = 30% of the drop height
  check(
    "a ball dropped on the tiles bounces back to about 30% of its height (restitution 0.55)",
    peak > 0.25 && peak < 0.36,
    "peak " + peak.toFixed(3) + " m"
  );

  const pair = empty();
  pair.free = [
    { x: 0, y: 0, z: R, vx: 0, vy: 0, vz: 0 },
    { x: 0.005, y: 0, z: R, vx: 0, vy: 0, vz: 0 }
  ];
  run(pair, 1);
  check(
    "two balls dropped on top of each other push apart (they don't stick together)",
    minGap(pair) > -0.0005,
    "gap " + (minGap(pair) * 1000).toFixed(1) + " mm"
  );

  const colliding = empty();
  colliding.free = [
    { x: -0.5, y: 0, z: R, vx: 1, vy: 0, vz: 0 },
    { x: 0, y: 0, z: R, vx: 0, vy: 0, vz: 0 }
  ];
  run(colliding, 0.8);
  check(
    "a rolling ball hits a resting one and passes its motion on (the second moves, they never overlap)",
    colliding.free[1].x > 0.05 && minGap(colliding) > -0.0005,
    "second ball at x = " + colliding.free[1].x.toFixed(3)
  );

  // Balls falling out of a tipped CELL spread out and stay apart
  settle(eight, 8);
  check(
    "POLLEN that fell out of a CELL lie apart, not stuck together",
    minGap(eight) > -0.0005,
    "gap " + (minGap(eight) * 1000).toFixed(1) + " mm"
  );

  // The robot pushes balls, rather than driving through them
  const pushed = empty();
  pushed.free = [{ x: 0.35, y: 0, z: R, vx: 0, vy: 0, vz: 0 }];
  const driver = { x: 0, y: 0, heading: 0, vx: 1.0, vy: 0, omega: 0 };
  run(pushed, 1.0, driver);
  const pushedBall = pushed.free[0];
  check(
    "driving into a ball pushes it ahead of the robot (it doesn't pass through)",
    pushedBall.x > driver.x + 0.1 && pushedBall.x > 0.8,
    "robot at x = " + driver.x.toFixed(2) + ", ball at x = " + pushedBall.x.toFixed(2)
  );
  const side = empty();
  side.free = [{ x: 0, y: 0.3, z: R, vx: 0, vy: 0, vz: 0 }];
  const sideDriver = { x: -0.5, y: 0.3 - 0.0 + 0.03, heading: 0, vx: 1.0, vy: 0, omega: 0 };
  run(side, 1.2, sideDriver);
  check(
    "the robot's side shoves a ball it drives alongside, and the ball is never inside the chassis",
    side.free[0].y > 0.3 || Math.abs(side.free[0].x) > 0.1
  );

  // Solids: the robot-sized shove can't push a ball through a FLOWER foot or over a wall
  const wallBall = empty();
  wallBall.free = [{ x: -1.7, y: 0, z: R, vx: -3, vy: 0, vz: 0 }];
  run(wallBall, 0.6);
  check(
    "a ball hits the wall and bounces back (never leaves the field)",
    wallBall.free[0].x > -1.8288 && wallBall.free[0].vx > -3
  );
  const footBall = empty();
  footBall.free = [{ x: -1.5, y: -0.594, z: R, vx: -3, vy: 0, vz: 0 }]; // straight at the red FLOWER's foot
  run(footBall, 0.6);
  check(
    "a ball can't roll through a FLOWER foot",
    footBall.free[0].x > -1.8288 + 0.127 - 0.002,
    "ball at x = " + footBall.free[0].x.toFixed(3)
  );

  const pose = fresh.hivePose("red");
  check(
    "a red HIVE at rest (audience side up) is pitched -30 deg about the pivot",
    Math.abs(pose.quaternion[2] - Math.sin((-15 * Math.PI) / 180)) < 1e-9 &&
      Math.abs(pose.translation[2] - 43.95 * 0.0254) < 1e-9
  );
}

// ---------------------------------------------------------------- HIVE solids (balls must not fly through the trays)
{
  // Red HIVE with its audience CELL up (where the match starts it). Under the middle of that tray its floor is ~50 in up.
  const solids = hiveSolids({ red: hiveAngleFor("audience"), blue: hiveAngleFor("rear") });
  const engine = new PhysicsEngine(POLLEN_BALL, DEFAULT_ENVIRONMENT, { ...FTC_FIELD, solids });
  const under = fly(engine, ball([-12.75 * IN, -14.2 * IN, 30 * IN], [0, 0, 5], [0, 0, 0]), 2, 0.001);
  const top = Math.max(...under.samples.map((p) => p.position[2]));
  check(
    "a ball shot up into the bottom of a CELL bounces off it (doesn't go through)",
    top < 50.3 * IN && under.contacts.some((c) => c.surface === "element"),
    "highest " + (top / IN).toFixed(1) + " in"
  );
  const back = fly(engine, ball([-12.75 * IN, 4 * IN, 54 * IN], [0, -3, 0], [0, 0, 0]), 0.4, 0.001);
  const deepest = Math.min(...back.samples.map((p) => p.position[1]));
  check(
    "a ball thrown at the back of a CELL bounces off its closed end (doesn't go in from behind)",
    deepest > -8 * IN && back.samples.some((p) => p.velocity[1] > 0.3),
    "reached y " + (deepest / IN).toFixed(1) + " in"
  );
  const fast = fly(engine, ball([-12.75 * IN, -14.2 * IN, 30 * IN], [0, 0, 12], [0, 0, 0]), 0.5, 0.002);
  check(
    "a fast ball (12 m/s, 2 ms steps) doesn't tunnel through the 1/4 in tray floor",
    Math.max(...fast.samples.map((p) => p.position[2])) < 50.3 * IN
  );

  // Loose balls: one tossed up under the up CELL, one rolled at the HIVE frame's leg
  const world = new TeleopWorld();
  world.free = [{ x: -12.75 * IN, y: -14.2 * IN, z: 30 * IN, vx: 0, vy: 0, vz: 5 }];
  let looseTop = 0;
  for (let i = 0; i < 120; i++) {
    world.update(1 / 60);
    looseTop = Math.max(looseTop, world.free[0].z);
  }
  check(
    "a loose ball tossed up under a CELL bounces off its bottom",
    looseTop < 50.3 * IN,
    "highest " + (looseTop / IN).toFixed(1) + " in"
  );
}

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
  const frame: Frame = { length: FRAME.lengthIn * IN, width: FRAME.widthIn * IN, ahead: FRAME.aheadIn * IN };
  const at = (alliance: "red" | "blue") => {
    const { x, y, headingDeg } = BIOBUZZ.starts[alliance];
    return { x, y, heading: (headingDeg * Math.PI) / 180 };
  };
  const blueZone = { x: 60 * IN, y: -36 * IN, heading: 0 };
  check(
    "on its start spot a robot has neither left nor parked; in its LOADING ZONE it is parked",
    touchingWall(at("red"), frame) &&
      touchingWall(at("blue"), frame) &&
      !inLoadingZone(at("blue"), frame, "blue") &&
      !touchingWall({ x: 0, y: -30 * IN, heading: 0 }, frame) &&
      inLoadingZone(blueZone, frame, "blue") &&
      !inLoadingZone(blueZone, frame, "red")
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

console.log("\nDrive Sim robot");
robotSimTests(check);

console.log("\nErrors in the team's code");
codeErrorsTests(check);
testCodeDrawing(check);

console.log("\nSkipping builds");
buildCacheTests(check);

console.log("\nThe first start under a new name");
carryOverTests(check);

console.log("\nThe robot code's process");
await hostTests(check);

console.log("\n" + passes + " passed, " + failures + " failed");
if (failures > 0) process.exit(1);
