// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * A stand-in for a team's robot code, to try the whole app where there is no Android Studio, FTC SDK or robot project:
 * it speaks the same lines on stdin and stdout as simRuntime's Java side, for the team robot (TeamRobot.ts).
 *
 *   HOME=<folder with a copy of test/standin/project in it> JAVA_HOME=$PWD/test/standin/jdk npm start
 *
 * Then press Build. Its OpModes: "Auto Blue" / "Auto Red" (shoots its preloads, tips the HIVE, parks), "Drive" (gamepad1:
 * sticks drive, RB shoots, A takes POLLEN in, LB lowers the FLOWER arm) and "Drive itself" (plays TELEOP on its own).
 */

import readline from "readline";

const send = (message) => process.stdout.write(JSON.stringify(message) + "\n");

// ---------------------------------------------------------------- Hardware (TeamRobot.ts: hub 0 = Control Hub)
const MOTORS = {
  BR: [0, 0, -1],
  BL: [0, 1, 1],
  FL: [0, 2, 1],
  FR: [0, 3, -1],
  leftIntake: [1, 0, 1],
  rightIntake: [1, 1, -1],
  launch: [1, 2, -1],
  launch2: [1, 3, 1]
};
const SERVOS = {
  stopper: [0, 0],
  hoodRight: [0, 1],
  hoodLeft: [0, 2],
  turretLeft: [0, 3],
  turretRight: [0, 4],
  arm: [1, 5],
  armRight: [1, 3]
};
const power = Object.fromEntries(Object.keys(MOTORS).map((name) => [name, 0]));
const pulse = Object.fromEntries(Object.keys(SERVOS).map((name) => [name, -1]));

function output() {
  const hubs = [0, 1].map(() => ({
    m: [0, 1, 2, 3].map(() => [0, 1, 1, 0, 0, 0, 9200, 0, 655360, 196608, 0, 0, 655360, 3277, 0, 0]),
    s: [-1, -1, -1, -1, -1, -1],
    o: 0,
    ov: 0
  }));
  for (const [name, [hub, port, sign]] of Object.entries(MOTORS)) {
    hubs[hub].m[port][3] = Math.round(Math.max(-1, Math.min(1, power[name])) * sign * 32767);
  }
  for (const [name, [hub, port]] of Object.entries(SERVOS)) hubs[hub].s[port] = Math.round(pulse[name]);
  send({ t: "out", h: hubs });
}

function allOff() {
  for (const name in power) power[name] = 0;
  for (const name in pulse) pulse[name] = -1;
  output();
}

// ---------------------------------------------------------------- Odometry: inches, field frame (+x blue wall, +y away)
const TICKS_PER_INCH = 2000 / ((Math.PI * 32) / 25.4);
const POD_LEFT = 3.4449;
const POD_AHEAD = -5.7264;
const GYRO = 1 / 1.0359770043013585;
const pose = { x: 64.86, y: 12, h: Math.PI };
let sensors = null;
let lastPods = null;

function onSensors(m) {
  sensors = m;
  const values = m.dev?.octoquad;
  if (!values) return;
  const now = [-values[7] / TICKS_PER_INCH, -values[6] / TICKS_PER_INCH, values[16] / GYRO];
  if (lastPods !== null) {
    const turn = now[2] - lastPods[2];
    const ahead = now[0] - lastPods[0] + turn * POD_LEFT;
    const left = now[1] - lastPods[1] - turn * POD_AHEAD;
    if (Math.abs(ahead) < 6 && Math.abs(left) < 6) {
      const h = pose.h + turn / 2;
      pose.x += ahead * Math.cos(h) - left * Math.sin(h);
      pose.y += ahead * Math.sin(h) + left * Math.cos(h);
      pose.h += turn;
    }
  }
  lastPods = now;
}

// ---------------------------------------------------------------- What the robot can do
const HOOD = 600 + 0.452 * 1800;
const WHEEL = 1975;
const wrap = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

function drive(ahead, left, turn) {
  const wheels = {
    FL: ahead - left - turn,
    FR: ahead + left + turn,
    BL: ahead + left - turn,
    BR: ahead - left + turn
  };
  const most = Math.max(1, ...Object.values(wheels).map(Math.abs));
  for (const name in wheels) power[name] = wheels[name] / most;
}

/** One step toward a spot. True once it is there. */
function goTo(x, y, degrees, close = 1.5) {
  const dx = x - pose.x;
  const dy = y - pose.y;
  const turn = wrap((degrees * Math.PI) / 180 - pose.h);
  const far = Math.hypot(dx, dy);
  const speed = Math.min(1, 0.06 * far + 0.08) / Math.max(far, 1e-6);
  const fx = far < 0.4 ? 0 : dx * speed;
  const fy = far < 0.4 ? 0 : dy * speed;
  const c = Math.cos(pose.h);
  const s = Math.sin(pose.h);
  drive(fx * c + fy * s, -fx * s + fy * c, Math.max(-0.8, Math.min(0.8, 1.6 * turn)));
  return far < close && Math.abs(turn) < 0.05;
}

function spin(on) {
  const speed = Math.abs(sensors?.v?.[1]?.[0] ?? 0);
  power.launch = power.launch2 = on ? Math.max(0, Math.min(1, 0.73 + (WHEEL - speed) * 0.004)) : 0;
  return on && Math.abs(speed - WHEEL) < 60;
}

function feed(value) {
  power.leftIntake = power.rightIntake = value;
}

/** The arm that takes POLLEN out of a FLOWER: 0 deg = down. */
function arm(degrees) {
  const us = (degrees / 355) * 2000;
  pulse.arm = 751 + us;
  pulse.armRight = 2249 - us;
}

function ready() {
  pulse.hoodRight = HOOD;
  pulse.hoodLeft = 3000 - HOOD;
  pulse.turretLeft = pulse.turretRight = 1520;
  pulse.stopper = 1860;
  arm(130);
}

const wait = (seconds) => {
  const end = Date.now() + seconds * 1000;
  return () => Date.now() >= end;
};

/** Steps of a run, one after the other: each is called every loop until it returns true. */
function* move(...spots) {
  for (const spot of spots) yield () => goTo(...spot);
  yield () => (drive(0, 0, 0), true);
}
function* shoot(seconds = 2.4) {
  yield () => spin(true);
  const done = wait(seconds);
  yield () => {
    spin(true);
    pulse.stopper = 1536;
    feed(0.6);
    drive(0, 0, 0);
    return done();
  };
  yield () => ((pulse.stopper = 1860), feed(0), true);
}
function* flower(x, y, degrees) {
  const c = Math.cos((degrees * Math.PI) / 180);
  const s = Math.sin((degrees * Math.PI) / 180);
  yield* move([x - 28 * c, y - 28 * s, degrees]);
  yield () => (arm(0), feed(1), true);
  const lowered = wait(0.35);
  yield lowered;
  yield* move([x - 15 * c, y - 15 * s, degrees, 1]);
  const done = wait(1.4);
  yield () => (drive(0.05, 0, 0), done());
  yield () => (drive(0, 0, 0), arm(130), true);
  yield* move([x - 28 * c, y - 28 * s, degrees, 4]);
  yield () => (feed(0), true);
}

/** Spots for blue; red's are the same turned half way around the field. */
const side = (red) => (red ? (x, y, d, close) => [-x, -y, d + 180, close] : (x, y, d, close) => [x, y, d, close]);

function* autonomous(red) {
  const at = side(red);
  yield () => (spin(true), true);
  yield* move(at(48, 14, 180, 6), at(42.8, 59.1, -124.7));
  yield* shoot();
  yield () => (spin(false), true);
  yield* move(at(48, 40, -90, 8), at(48, -34, -90, 5), at(59, -36, -90));
}
function* itself(red) {
  const at = side(red);
  yield () => {
    // What gamepad1.rumble(500) and setLedColor(0, 1, 0, ...) send
    send({ t: "rumble", user: 1, steps: [[255, 255, 500]] });
    send({ t: "led", user: 1, steps: [[60, 255, 90, -1]] });
    return true;
  };
  const rear = at(42.8, 59.1, -124.7);
  const front = at(42.8, -59.1, 124.7);
  const pick = function* (x, y, degrees) {
    const [fx, fy, fd] = at(x, y, degrees);
    yield* flower(fx, fy, fd);
  };
  yield* pick(23.392, -69.371, -90);
  yield* move(front);
  yield* shoot();
  yield* move(at(46, -20, 0, 8));
  yield* pick(69.371, 23.392, 0);
  yield* move(at(46, -20, 90, 8), front);
  yield* shoot();
  yield* move(at(46, 0, 90, 8), at(20, 52, 90, 6));
  yield* pick(-23.392, 69.371, 90);
  yield* move(rear);
  yield* shoot();
  yield* move(at(48, 40, -90, 8), at(48, -34, -90, 5), at(59, -36, -90));
}

let pad = Array(23).fill(0);
function byHand() {
  drive(-pad[1], -pad[0], -pad[2] * 0.7);
  spin(true);
  const shooting = pad[9] > 0.5;
  pulse.stopper = shooting ? 1536 : 1860;
  feed(shooting ? 0.6 : pad[4] > 0.5 ? 1 : 0);
  arm(pad[8] > 0.5 ? 0 : 130);
  return false;
}

const OPMODES = {
  "Auto Blue": { auto: true, steps: () => autonomous(false), start: { x: 64.86, y: 12, h: Math.PI } },
  "Auto Red": { auto: true, steps: () => autonomous(true), start: { x: -64.86, y: -12, h: 0 } },
  Drive: {
    auto: false,
    steps: function* () {
      yield byHand;
    }
  },
  "Drive itself": { auto: false, steps: () => itself(pose.x < 0) },
  "Crash after 3 s": {
    auto: true,
    steps: function* () {
      yield wait(3);
      throw new Error("java.lang.NullPointerException: a stand-in crash");
    }
  }
};

// ---------------------------------------------------------------- The OpMode loop
let active = null;

function stop(error) {
  if (active === null) return;
  const { name } = active;
  active = null;
  allOff();
  send({ t: "state", s: "stopped", name, ...(error ? { err: error.message, stack: error.stack } : {}) });
}

setInterval(() => {
  if (active === null || !active.running) return;
  try {
    active.step ??= active.steps.next();
    if (active.step.done) return stop();
    if (active.step.value()) active.step = active.steps.next();
  } catch (error) {
    return stop(error);
  }
  output();
}, 10);
setInterval(() => {
  if (active === null) return;
  const lines = [
    active.name + (active.running ? "" : " (init)"),
    `Pose ${pose.x.toFixed(1)}, ${pose.y.toFixed(1)}, ${((pose.h * 180) / Math.PI).toFixed(0)}°`,
    `Flywheel ${Math.abs(sensors?.v?.[1]?.[0] ?? 0)} ticks/s`
  ];
  send({ t: "tel", lines });
}, 100);

readline.createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.t === "s") onSensors(m);
  else if (m.t === "pad") pad = m.a;
  else if (m.t === "init") {
    stop();
    const op = OPMODES[m.name];
    if (op.start !== undefined) Object.assign(pose, op.start);
    active = { name: m.name, steps: op.steps(), running: false };
    ready();
    output();
    send({ t: "state", s: "init", name: m.name });
  } else if (m.t === "start" && active !== null) {
    active.running = true;
    send({ t: "state", s: "running", name: active.name });
  } else if (m.t === "stop") stop();
});
process.stdin.on("end", () => process.exit(0));

send({ t: "hello" });
setTimeout(() => {
  const ops = Object.entries(OPMODES).map(([name, { auto }]) => ({ name, group: "", auto, cls: "standin." + name }));
  send({ t: "ready", ops, devices: [] });
  send({ t: "log", lv: 4, tag: "Stand-in", s: "Robot code loaded" });
}, 300);
