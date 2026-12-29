// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Checks of the Drive Sim's robot (src/shared/physics/robotsim) against hand-worked numbers. Run by simTests.ts. */

import { partNow, shotNow } from "../../src/hub/anglesPanel";
import { cellMouth } from "../../src/shared/physics/GamePresets";
import { POLLEN_RADIUS } from "../../src/shared/physics/PiecePhysics";
import { EMULATOR, IN } from "../../src/shared/physics/RobotConstants";
import { MOTORS, SERVOS } from "../../src/shared/physics/robotsim/MotorCatalog";
import {
  RobotSetup,
  emptySetup,
  makeDrive,
  makeMechanism,
  makeSensor,
  mergeSetup,
  motorSpec,
  readRobotConfig,
  setupProblems,
  writeRobotConfig,
  type Mechanism
} from "../../src/shared/physics/robotsim/RobotSetup";
import { HubOutput, RobotSim } from "../../src/shared/physics/robotsim/RobotSim";
import { teamRobot } from "../../src/shared/physics/robotsim/TeamRobot";
import {
  addSensors,
  removeMissing,
  setupQuestions,
  unusedDevices
} from "../../src/shared/physics/robotsim/setupQuestions";

type Check = (name: string, ok: boolean, detail: string) => void;

const START = { x: -0.6, y: -1.3, headingDeg: 0 };

/** Hub outputs with everything off; `set` fills in [hub, port, power] motors and [hub, port, pulse] servos. */
export /** The same thing with its keys in order, to compare setups that were put together differently. */
function sorted(v: any): any {
  if (Array.isArray(v)) return v.map(sorted);
  if (typeof v !== "object" || v === null) return v;
  return Object.fromEntries(
    Object.keys(v)
      .sort()
      .filter((k) => !["id", "hood", "turret", "flywheel", "mechanism", "on", "intakeRoller", "steeredBy"].includes(k))
      .map((k) => [k, sorted(v[k])])
  );
}

function outputs(
  hubs: number,
  motors: [number, number, number][] = [],
  servos: [number, number, number][] = [],
  brake = true
): HubOutput[] {
  const out = Array.from({ length: hubs }, () => ({
    m: Array.from({ length: 4 }, () => [
      0,
      brake ? 1 : 0,
      1,
      0,
      0,
      0,
      9200,
      0,
      655360,
      196608,
      0,
      0,
      655360,
      3277,
      0,
      0
    ]),
    s: Array(6).fill(-1),
    o: 0,
    ov: 0
  }));
  for (const [h, p, power] of motors) out[h].m[p][3] = Math.round(power * 32767);
  for (const [h, p, us] of servos) out[h].s[p] = us;
  return out;
}

function bench(
  kind: Parameters<typeof makeMechanism>[0],
  more: object,
  tag = "goBILDA5202SeriesMotor",
  model = "gobilda-312"
): RobotSetup {
  const setup = emptySetup();
  setup.devices = [{ name: "a", tag, hub: 173, port: 0, bus: 0, model, extra: {}, spec: null }];
  setup.mechanisms = [makeMechanism(kind, "part", { drives: [makeDrive("a")], frictionNm: 0, ...more })];
  setup.battery = { volts: 12, ohms: 0.0001, ampHours: 1000 };
  return setup;
}

/** The numbers a team really typed in: rollers that spin at 6000 RPM and push "twice as fast" as they turn, and a heavy flywheel. */
function fastFeed(): RobotSetup {
  const setup = teamRobot();
  const part = (kind: string) => setup.mechanisms.find((m) => m.kind === kind)!;
  for (const { device } of part("roller").drives) {
    const motor = setup.devices.find((d) => d.name === device)!;
    motor.spec = { ...motorSpec(motor)!, id: "custom", freeRpm: 6000 };
    motor.model = "custom";
  }
  Object.assign(part("flywheel"), { inertiaKgCm2: 14, diameterIn: 2.8 });
  for (const drive of part("flywheel").drives) drive.ratio = 1;
  Object.assign(setup.balls, {
    points: [
      [7.8, 1.6],
      [6.49, 1.9],
      [1.2, 2.9],
      [-0.11, 6],
      [-0.33, 9.89]
    ],
    rollers: [14, 10, 6].map((to) => ({ mechanism: part("roller").id, from: 0, to, grip: 2 }))
  });
  setup.balls.gates[0].at = 11;
  setup.balls.shooter.efficiency = 0.9;
  return setup;
}

/**
 * Spins the flywheel up behind a closed stopper, then opens it with the feed running, as a robot's code would.
 * @param blink The code closes the stopper for so long (s) right after the first ball, like code that is strict about the wheel's speed.
 * @param pause It stops the rollers instead.
 */
function burst(setup: RobotSetup, rpm: number, { feed = 1, used = 0, seed = 3, blink = 0, pause = false } = {}) {
  const sim = new RobotSim(setup, { x: 0, y: -1.2, headingDeg: 90 }, seed);
  sim.setBatteryUsed(used);
  const [wheel, gate, roller] = ["flywheel", "gate", "roller"].map(
    (kind) => setup.mechanisms.find((m) => m.kind === kind)!
  );
  const port = ({ device }: Mechanism["drives"][0]) => {
    const { hub, port } = setup.devices.find((d) => d.name === device)!;
    return [setup.hubs.findIndex((h) => h.address === hub), port] as const;
  };
  const run = (seconds: number, feed: number, gateUs: number, each = () => {}) => {
    for (let i = 0; i < seconds * 1000; i++) {
      if (i % 10 === 0) {
        const turns = sim.mechanismSpeed(wheel.id) / 6;
        const power = Math.max(0, Math.min(1, (rpm * wheel.drives[0].ratio) / 5800 + (rpm - turns) * 0.003));
        const motors = [
          ...wheel.drives.map((d) => [d, power] as const),
          ...roller.drives.map((d) => [d, feed] as const)
        ];
        sim.setOutputs(
          outputs(
            2,
            motors.map(([d, v]) => [...port(d), d.flip ? -v : v]),
            gate.drives.map((d) => [...port(d), gateUs])
          )
        );
      }
      sim.advance(0.001);
      each();
    }
  };
  run(3, 0, 1860);
  const start = { t: sim.time, rpm: sim.mechanismSpeed(wheel.id) / 6, held: sim.view().holding };
  let least = Infinity;
  const look = () => (least = Math.min(least, sim.mechanismSpeed(wheel.id) / 6));
  if (blink > 0) {
    const past = () => (sim.path[0]?.s ?? 0) > setup.balls.gates[0].at - POLLEN_RADIUS / IN;
    for (let i = 0; i < 1000 && !past(); i++) run(0.001, feed, 1536, look);
    run(blink, pause ? 0 : feed, pause ? 1536 : 1860, look);
  }
  run(2.5, feed, 1536, look);
  const note = sim.burstNote();
  const shots = sim.view().shots.slice(0, start.held);
  const between = shots.slice(1).map((shot, i) => shot.t - shots[i].t);
  return { held: start.held, shots, between, dip: 1 - least / start.rpm, note };
}

export function robotSimTests(check: Check) {
  const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;

  // A 312 RPM motor with nothing on it: spec free speed, and spec free current
  {
    const setup = bench("roller", { inertiaKgCm2: 1 });
    const sim = new RobotSim(setup, START);
    sim.setOutputs(outputs(1, [[0, 0, 1]]));
    sim.advance(1);
    const [, rpm] = sim.view().mech[setup.mechanisms[0].id];
    const amps = sim.view().motors.a[1];
    check(
      "312 RPM motor reaches its spec free speed and current at 12 V",
      near(rpm, 312, 3) && near(amps, 0.25, 0.03),
      rpm + " RPM, " + amps + " A"
    );
    // The hub reports encoder counts at 537.7 per turn
    const cps = sim.sensors().hv[0][0];
    check("its encoder speed is 537.7 ticks a turn", near(cps, (312 / 60) * 537.7, 60), cps + " ticks/s");
  }
  // Held still it draws stall current
  {
    const setup = bench("arm", { min: 0, max: 0.001, loadLb: 0 });
    const sim = new RobotSim(setup, START);
    sim.setOutputs(outputs(1, [[0, 0, 1]]));
    sim.advance(0.3);
    check(
      "stalled, it draws its 9.2 A stall current",
      near(sim.view().motors.a[1], 9.2, 0.1),
      sim.view().motors.a[1] + " A"
    );
  }
  // A 3:1 reduction turns three times slower
  {
    const setup = bench("roller", { inertiaKgCm2: 1, drives: [makeDrive("a", false, 3)] });
    const sim = new RobotSim(setup, START);
    sim.setOutputs(outputs(1, [[0, 0, 1]]));
    sim.advance(1);
    const rpm = sim.view().mech[setup.mechanisms[0].id][1];
    check("geared 3:1 it turns a third as fast", near(rpm, 104, 1.5), rpm + " RPM");
  }
  // The CAD's big disc turns with the flywheel. From one picture to the next it goes less than half way to the next of its six openings
  // (30 deg), or it would seem to turn back
  {
    const setup = teamRobot();
    const { id, cad, drives } = setup.mechanisms.find((m) => m.kind === "flywheel")!;
    const sim = new RobotSim(setup, START);
    const angle = () => {
      const [w, , y] = sim.view().parts.find((p) => p.part === cad.part)!.quaternion;
      return (2 * Math.atan2(y, w) * 180) / Math.PI;
    };
    const turns = (pictures: number) =>
      Array.from({ length: pictures }, () => {
        const before = angle();
        sim.advance(0.016); // (whole steps, so that every picture is as long as the one before)
        return ((((angle() - before) % 360) + 540) % 360) - 180;
      });
    const still = turns(5);
    sim.setOutputs(
      outputs(2, [2, 3].map((port, i) => [1, port, drives[i].flip ? -1 : 1]) as [number, number, number][])
    );
    const up = turns(180);
    const rpm = sim.view().mech[id][1];
    const steps = up.map((step, i) => step - (up[i - 1] ?? 0));
    check(
      "the CAD's disc turns with the flywheel: faster and faster, forward, and slow enough to follow",
      still.every((step) => step === 0) && rpm > 2000 && steps.every((d) => d > -0.05) && up[179] > 12 && up[179] < 25,
      rpm + " RPM, " + up[179].toFixed(1) + " deg a picture"
    );
  }
  // BRAKE stops a spinning mass quicker than FLOAT
  {
    const spin = (brake: boolean) => {
      const setup = bench("flywheel", { inertiaKgCm2: 50 });
      const sim = new RobotSim(setup, START);
      sim.setOutputs(outputs(1, [[0, 0, 1]]));
      sim.advance(2);
      sim.setOutputs(outputs(1, [], [], brake));
      sim.advance(0.15);
      return sim.view().mech[setup.mechanisms[0].id][1];
    };
    const braked = spin(true);
    const floated = spin(false);
    check(
      "BRAKE stops a wheel sooner than FLOAT",
      braked < floated * 0.6 && floated > 50,
      braked + " vs " + floated + " RPM after 0.15 s"
    );
  }
  // An arm too heavy for the motor stays down; a lighter one goes up
  {
    const lift = (loadLb: number) => {
      const setup = bench("arm", { min: 0, max: 90, loadLb, loadArmIn: 12, inertiaKgCm2: 1 });
      const sim = new RobotSim(setup, START);
      const id = setup.mechanisms[0].id;
      sim.setOutputs(outputs(1, [[0, 0, 1]]));
      sim.advance(2);
      return sim.mechanismPosition(id);
    };
    // Stall 2.38 Nm holds 1.75 lb at 12 in level: 1.2 lb goes up, 2.5 lb doesn't
    check(
      "a 312 lifts 1.2 lb on a 12 in arm but not 2.5 lb",
      lift(1.2) > 80 && lift(2.5) < 5,
      lift(1.2).toFixed(0) + " and " + lift(2.5).toFixed(0) + " deg"
    );
  }
  // Servo: pulse to angle, held against its limits, and limp with no pulse
  {
    const setup = bench("hood", { min: -200, max: 200, start: 0, inertiaKgCm2: 1 }, "Servo", "gobilda-speed");
    const id = setup.mechanisms[0].id;
    const sim = new RobotSim(setup, START);
    sim.setOutputs(outputs(1, [], [[0, 0, 2000]]));
    sim.advance(0.05);
    const early = sim.mechanismPosition(id);
    sim.advance(1);
    const late = sim.mechanismPosition(id);
    check(
      "a 300 deg servo goes 75 deg for 500 us, at its own speed",
      near(late, 75, 1) && early > 5 && early < 35,
      early.toFixed(0) + " deg after 50 ms, then " + late.toFixed(1)
    );
  }
  // Robots saved when a hood's position was counted in other ways (hoodAngles.ts) are the same robots now
  {
    const now = teamRobot();
    const hoodOf = (s: any) => s.mechanisms.find((m: any) => m.kind === "hood");
    const saved = (change: (s: any) => void) => {
      const s = JSON.parse(JSON.stringify(now));
      delete s.format;
      change(s);
      return s;
    };
    const first = saved((s) => {
      delete s.balls.shooter.fixedDeg;
      s.balls.shooter.launchDeg = 78;
      Object.assign(hoodOf(s), { min: -1, max: 18, start: 0, loadAngleDeg: 0 });
      Object.assign(hoodOf(s).cad, { reverse: false, restDeg: 2 }); // The CAD shows it at a tilt of 10
      for (const d of hoodOf(s).drives) d.atPos = 0;
    });
    const second = saved((s) => {
      Object.assign(hoodOf(s), { min: 60, max: 79, start: 78, loadAngleDeg: 12 });
      hoodOf(s).cad.restDeg = 80;
      hoodOf(s).cad.reverse = true;
      for (const d of hoodOf(s).drives) Object.assign(d, { flip: !d.flip, atPos: 78 });
    });
    const same = (s: any) => JSON.stringify(sorted(mergeSetup(s))) === JSON.stringify(sorted(now));
    const before = JSON.stringify(first);
    check("a robot saved with a launch angle of its own is the same robot", same(first), "");
    check("and so is one whose hood was the launch angle", same(second), "");
    check("they are only changed once", same(mergeSetup(first)) && JSON.stringify(first) === before, "");
    const typed = mergeSetup(
      saved((s) => {
        Object.assign(hoodOf(s), { min: -25, max: 79, start: 78 });
        for (const d of hoodOf(s).drives) d.atPos = -25;
      })
    );
    const { min, max, drives } = hoodOf(typed);
    check("a tilt somebody typed in meanwhile stays", min === -25 && max === -11 && drives[0].atPos === -25, "");

    const sim = new RobotSim(now, START);
    const at = (right: number) => {
      const us = 600 + 1800 * right;
      sim.jog("rightHoodServo", us);
      sim.jog("leftHoodServo", 3000 - us);
      sim.advance(1);
      const v = sim.view();
      return { ...partNow(hoodOf(now), v), shot: shotNow(now, v)! };
    };
    const [high, low] = [at(0.61), at(0.41)];
    check(
      "the Angles page shows the hood's tilt and the angle the ball leaves at",
      near(parseFloat(high.angle), 12, 0.3) &&
        near(parseFloat(low.angle), 29, 0.3) &&
        /^6[01]\.\d°$/.test(low.shot.angle) &&
        low.shot.toward === "front",
      high.angle + " and " + low.angle + ": " + low.shot.angle + ", " + low.drives
    );
    const shown = (m: Mechanism, at: number, speed: number) => {
      const { angle, speed: moves } = partNow(m, { mech: { [m.id]: [at, speed] }, motors: {}, servos: {} });
      return angle + " " + moves;
    };
    const free = makeMechanism("turret", "Turret", { min: null, max: null });
    const angles = [shown(free, -25, 0), shown(free, 540, -2), shown(now.mechanisms[0], -385, -120)].join(", ");
    check(
      "angles don't wrap: -25 is -25, only a wheel starts over each turn",
      angles === "-25.0° 0°/s, 540.0° -12°/s, -25.0° -120 RPM",
      angles
    );
  }
  // A flat hood shoots straight up, and tilted 25 deg at 90 - 25 = 65, to the side its sign says
  {
    const setup = teamRobot();
    const hood = setup.mechanisms.find((m) => m.kind === "hood")!;
    const roller = setup.mechanisms.find((m) => m.kind === "roller")!;
    const shoot = (tilt: number, intake = 0) => {
      Object.assign(hood, { min: -400, max: 400, start: tilt, drives: [] });
      const sim = new RobotSim(setup, { x: 0, y: -1.2, headingDeg: 0 }, 3) as any;
      sim.world.free = [];
      sim.path = [];
      for (const d of roller.drives) sim.jog(d.device, d.flip ? -intake : intake);
      sim.advance(0.5);
      sim.byId.get(setup.balls.shooter.flywheel).w = 230;
      sim.launch();
      const [vx, vy, vz] = sim.flights[0].state.velocity;
      sim.advance(1.2);
      const ball = sim.world.free[0];
      const up = (Math.atan2(vz, vx) * 180) / Math.PI;
      return { up, vy, x: ball?.x ?? 0, y: ball?.y ?? 0, holds: sim.path.length };
    };
    const [flat, plus, minus, around] = [shoot(0), shoot(25), shoot(-25), shoot(335)];
    check(
      "a hood at 25 deg shoots 65 deg up to the front, at -25 (or 335) to the back, and a flat one straight up",
      near(plus.up, 65, 2) && near(minus.up, 115, 2) && near(around.up, 115, 2) && near(flat.up, 90, 2),
      [flat, plus, minus, around].map((s) => s.up.toFixed(1)).join(", ") + " from the front"
    );
    const says = () => shotNow(setup, { mech: { [hood.id]: [-25, 0] }, motors: {}, servos: {} })!;
    const before = says();
    setup.balls.shooter.back = true;
    const [other, after] = [shoot(-25), says()];
    setup.balls.shooter.back = false;
    check(
      "the other way round -25 shoots to the front, and the Angles page says so",
      near(other.up, 65, 2) && before.toward === "back" && after.toward === "front" && after.angle === "65.0°",
      other.up.toFixed(1) + ", from " + before.toward + " to " + after.toward
    );
    // Tilted past level it shoots down, and the ball comes down under the robot's own front
    const down = [shoot(115), shoot(115, 1)];
    check(
      "a ball shot down goes on in front of the robot: its own frame and intake don't take it",
      down.every((s) => near(s.up, -25, 2) && s.x > 1 && near(s.y, -1.2, 0.2) && s.holds === 0),
      down.map((s) => s.x.toFixed(2)).join(" and ") + " m ahead"
    );
  }
  // Two servos told opposite things fight: the part stops between them
  {
    const setup = bench("turret", { drives: [makeDrive("a"), makeDrive("b")] }, "Servo", "gobilda-torque");
    setup.devices.push({
      name: "b",
      tag: "Servo",
      hub: 173,
      port: 1,
      bus: 0,
      model: "gobilda-torque",
      extra: {},
      spec: null
    });
    const sim = new RobotSim(setup, START);
    sim.setOutputs(
      outputs(
        1,
        [],
        [
          [0, 0, 1900],
          [0, 1, 1100]
        ]
      )
    );
    sim.advance(1);
    const at = sim.mechanismPosition(setup.mechanisms[0].id);
    check("two servos told opposite angles fight to a standstill", Math.abs(at) < 10, at.toFixed(1) + " deg");
  }

  // ------------------------------------------------------------------ The team's robot
  const team = teamRobot();
  const straight: [number, number, number][] = [
    [0, 0, -1],
    [0, 3, -1],
    [0, 1, 1],
    [0, 2, 1]
  ];
  {
    const sim = new RobotSim(team, { x: -1.3, y: -1.3, headingDeg: 0 });
    sim.setOutputs(outputs(2, straight));
    let low = 99;
    let top = 0;
    let slip = false;
    for (let i = 0; i < 100; i++) {
      sim.advance(0.01);
      const v = sim.view();
      low = Math.min(low, v.volts);
      top = Math.max(top, v.speed[0]);
      slip = slip || v.slipping;
    }
    const v = sim.view();
    check(
      "full power drives it straight, near its geared top speed",
      top > 1.5 && top < 1.8 && Math.abs(v.pose[2] - Math.PI / 2) < 0.02,
      top.toFixed(2) + " m/s"
    );
    check("launching sags the battery", low < team.battery.volts - 1 && low > 7, low.toFixed(1) + " V");
    sim.setOutputs(outputs(2));
    sim.advance(1);
    check(
      "and BRAKE stops it",
      Math.hypot(...sim.view().speed.slice(0, 2)) < 0.01,
      sim
        .view()
        .speed.map((s) => s.toFixed(3))
        .join(", ")
    );
  }
  {
    const strafe = new RobotSim(team, { x: 0.3, y: -1.35, headingDeg: 90 });
    strafe.setOutputs(
      outputs(2, [
        [0, 2, -1],
        [0, 1, 1],
        [0, 3, -1],
        [0, 0, 1]
      ])
    );
    strafe.advance(0.5);
    const v = strafe.view().speed;
    check(
      "mecanum wheels strafe left without turning much",
      v[1] > 1 && Math.abs(v[0]) < 0.3,
      v.map((s) => s.toFixed(2)).join(", ")
    );
  }
  {
    // Into the wall at an angle: it squares up and stays inside
    const sim = new RobotSim(team, { x: 1.2, y: -1.2, headingDeg: 20 });
    sim.setOutputs(outputs(2, straight));
    sim.advance(2);
    const b = team.body;
    const heading = sim.heading / (Math.PI / 180);
    const front = sim.x + (b.aheadIn + b.lengthIn / 2) * 0.0254;
    check(
      "driving into a wall squares the robot up against it",
      Math.abs(heading) < 4 && front < 1.8288 + 0.02 && front > 1.75,
      heading.toFixed(1) + " deg, front at " + front.toFixed(3) + " m"
    );
  }
  {
    // Odometry pods count what the robot really did
    const sim = new RobotSim(team, { x: -1.3, y: -1.3, headingDeg: 0 });
    const x0 = sim.x;
    sim.setOutputs(
      outputs(
        2,
        straight.map(([h, p, v]) => [h, p, v * 0.4])
      )
    );
    sim.advance(1);
    const counts = -sim.sensors().dev.octoquad[7] / 505.316944406;
    check(
      "the forward pod reads the distance driven",
      near(counts, (sim.x - x0) / 0.0254, 0.6),
      counts.toFixed(2) + " in vs " + ((sim.x - x0) / 0.0254).toFixed(2)
    );
  }
  {
    // Spinning against a wall: the wall pushes the robot, and the pods roll with it
    const sim = new RobotSim(team, { x: 0.3, y: -1.6, headingDeg: 90 });
    const pod = team.sensors.find((s) => s.kind === "odometry")!;
    let [x, y, h] = [0, 0, 0];
    let last: number[] | null = null;
    const from = [sim.x, sim.y];
    for (let i = 0; i < 400; i++) {
      const spin = i < 250 ? 0.4 : 0;
      sim.setOutputs(
        outputs(2, [
          [0, 0, spin],
          [0, 3, spin],
          [0, 1, spin],
          [0, 2, spin]
        ])
      );
      sim.advance(0.004);
      const d = sim.sensors().dev.octoquad;
      const now = [-d[pod.xPort] / pod.ticksPerInch, -d[pod.yPort] / pod.ticksPerInch, sim.heading];
      if (last !== null) {
        const dh = now[2] - last[2];
        const dx = now[0] - last[0] + pod.podLeft * dh;
        const dy = now[1] - last[1] - pod.podAhead * dh;
        x += dx * Math.cos(h + dh / 2) - dy * Math.sin(h + dh / 2);
        y += dx * Math.sin(h + dh / 2) + dy * Math.cos(h + dh / 2);
        h += dh;
      } else h = now[2];
      last = now;
    }
    const off = Math.hypot(x - (sim.x - from[0]) / 0.0254, y - (sim.y - from[1]) / 0.0254);
    const moved = Math.hypot(sim.x - from[0], sim.y - from[1]) / 0.0254;
    check(
      "odometry keeps its place while a wall pushes the robot",
      moved > 1 && off < 0.1,
      moved.toFixed(1) + " in moved, " + off.toFixed(3) + " in off"
    );
  }
  {
    // Top speeds measured on the real robot: 65.3 in/s forward (Pedro's tuner, 2026-11-29), flywheel 2700 ticks/s
    const sim = new RobotSim(team, { x: -1.4, y: -1.3, headingDeg: 0 });
    const flywheel = team.mechanisms.find((m) => m.kind === "flywheel")!.id;
    let top = 0;
    for (let i = 0; i < 140; i++) {
      sim.setOutputs(
        outputs(2, [
          [0, 0, -1],
          [0, 3, -1],
          [0, 1, 1],
          [0, 2, 1]
        ])
      );
      const from = sim.x;
      sim.advance(0.01);
      top = Math.max(top, (sim.x - from) / 0.01 / 0.0254);
    }
    check(
      "top speed is within 6% of the real robot's 65.3 in/s",
      Math.abs(top / 65.3 - 1) < 0.06,
      top.toFixed(1) + " in/s"
    );
    for (let i = 0; i < 500; i++) {
      sim.setOutputs(
        outputs(2, [
          [1, 2, -1],
          [1, 3, 1]
        ])
      );
      sim.advance(0.01);
    }
    const ticks = (Math.abs(sim.mechanismSpeed(flywheel)) / 360) * 0.769 * 28;
    check(
      "flywheel tops out within 6% of the real robot's 2700 ticks/s",
      Math.abs(ticks / 2700 - 1) < 0.06,
      ticks.toFixed(0) + " ticks/s"
    );
  }
  {
    // The shots measured on the real robot (robot code: SHOT_MAP and PRESET_HOOD_TABLE, 2026-12): inches from the turret
    // to the CELL's mouth, flywheel ticks/s, hood servo position. Every one scored there
    const measured = [
      [28.25, 1750, 0.562],
      [34.01, 1750, 0.562],
      [44, 1932, 0.489],
      [47.3, 1950, 0.452],
      [52.7, 1975, 0.452],
      [63.4, 2025, 0.462],
      [71.2, 2075, 0.492],
      [50.2, 1925, 0.437],
      [50.2, 1950, 0.4431],
      [50.2, 1975, 0.4504],
      [50.2, 2000, 0.4569],
      [50.2, 2125, 0.437],
      [50.2, 1925, 0.477]
    ];
    const mouth = cellMouth("red", "audience").center;
    const spread = [EMULATOR.shotSpeedSpreadPct, EMULATOR.shotAngleSpreadDeg];
    EMULATOR.shotSpeedSpreadPct = EMULATOR.shotAngleSpreadDeg = 0;
    const missed = measured.filter(([inches, ticks, hood]) => {
      const back = Math.min(inches, 43); // As far out as the wall allows, then to the side
      const side = Math.sqrt(inches * inches - back * back);
      const aim = Math.atan2(back, side);
      const g = team.balls.shooter;
      const x = mouth[0] - (side + g.turretX * Math.cos(aim)) * 0.0254;
      const y = mouth[1] - (back + g.turretX * Math.sin(aim)) * 0.0254;
      const sim = new RobotSim(team, { x, y, headingDeg: (aim * 180) / Math.PI }) as any;
      sim.byId.get(g.turret).q = 0;
      sim.byId.get(g.hood).q = ((12 + (0.61 - hood) * 85) * Math.PI) / 180;
      sim.byId.get(g.flywheel).w = ((ticks / 28) * 2 * Math.PI) / 0.769;
      sim.launch();
      for (let i = 0; i < 2500 && sim.flights.length > 0; i++) sim.fly(0.001);
      return sim.scored !== 1;
    });
    [EMULATOR.shotSpeedSpreadPct, EMULATOR.shotAngleSpreadDeg] = spread;
    check("the shots measured on the real robot go in here too", missed.length <= 1, 13 - missed.length + " of 13");
  }
  {
    // Every preload goes out, and the wheel slows down for each
    // From in front of blue's up CELL, 52.7 in out (a SHOT_MAP spot), the turret straight ahead
    const mouth = cellMouth("blue", "rear").center;
    const sim = new RobotSim(team, {
      x: mouth[0] + 0.763,
      y: mouth[1] + 1.1,
      headingDeg: (Math.atan2(-1.1, -0.763) * 180) / Math.PI
    });
    const hoodUs = 1698 - 13.43 / (300 / 2000 / 3.176);
    const run = (feed: number): HubOutput[] => {
      const o = outputs(
        2,
        [
          [1, 0, feed],
          [1, 1, -feed]
        ],
        [
          [0, 1, hoodUs],
          [0, 2, 3000 - hoodUs],
          [0, 0, feed > 0 ? 1536 : 1860],
          [0, 3, 1535],
          [0, 4, 1535]
        ]
      );
      for (const [p, sign] of [
        [2, -1],
        [3, 1]
      ]) {
        const speed = Math.abs(sim.mechanismSpeed(flywheel)) / 360;
        o[1].m[p][3] = sign * Math.round(Math.max(0, Math.min(1, 0.73 + (91.8 - speed) * 0.1)) * 32767);
      }
      return o;
    };
    const flywheel = team.mechanisms.find((m) => m.kind === "flywheel")!.id;
    for (let i = 0; i < 300; i++) {
      sim.setOutputs(run(0));
      sim.advance(0.01);
    }
    const before = sim.mechanismSpeed(flywheel);
    let least = before;
    for (let i = 0; i < 350; i++) {
      sim.setOutputs(run(0.7));
      sim.advance(0.01);
      least = Math.min(least, sim.mechanismSpeed(flywheel));
    }
    const v = sim.view();
    check(
      "the stopper holds the preloads until it opens, then all 4 go out",
      v.fired === 4 && v.held.length === 0,
      v.fired + " fired"
    );
    const drop = (1 - least / before) * 100;
    check("each ball slows the flywheel a few percent", drop > 2 && drop < 15, drop.toFixed(1) + "%");
    check(
      "a shot at the code's own speed and hood angle goes in the CELL",
      v.scored >= 3,
      v.scored + " of 4 at " + v.exitSpeed.toFixed(2) + " m/s"
    );
  }
  {
    // Emptying the robot: one ball after the other, evenly, at a pace the mechanics allow
    const ms = (times: number[]) => times.map((t) => (t * 1000).toFixed(0)).join(", ") + " ms";
    const within = (times: number[], low: number, high: number) => times.every((t) => t > low && t < high);
    const fast = burst(fastFeed(), 3200);
    check(
      "rollers at 6000 RPM don't shoot all the balls at once: they come 0.1 to 0.2 s apart",
      fast.held === 4 && fast.shots.length === 4 && within(fast.between, 0.1, 0.2),
      ms(fast.between)
    );
    // A team's own number has no limit
    for (const pace of [15, 40]) {
      const setup = fastFeed();
      setup.balls.pace = pace;
      const { held, between, dip } = burst(setup, 3200);
      check(
        "a robot that shoots up to " + pace + " balls a second does",
        held === 4 && between.length === 3 && within(between, 0.95 / pace, 1.1 / pace),
        ms(between)
      );
      // (Else code that waits for the wheel stops feeding after two balls)
      check("and its wheel keeps up", dip < 0.5 * fast.dip, (dip * 100).toFixed(1) + "%");
      const close = structuredClone(setup);
      close.balls.gates[0].at = 14.3;
      for (const [what, { held, between }] of [
        ["a stopper that closes for a moment doesn't cut such a fast row", burst(setup, 3200, { blink: 0.1 })],
        ["nor does one right in front of the flywheel", burst(close, 3200, { blink: 0.1 })],
        ["nor do rollers that stop for a moment", burst(setup, 3200, { blink: 0.1, pause: true })]
      ] as const)
        check(what, held === 4 && between.length === 3 && within(between, 0.95 / pace, 1.15 / pace), ms(between));
    }
    const ready = burst(team, 5500);
    check(
      "the ready-made robot's come 0.2 to 0.3 s apart",
      ready.held === 4 && ready.shots.length === 4 && within(ready.between, 0.2, 0.3),
      ms(ready.between)
    );
    for (const { between } of [fast, ready])
      check("always at the same rate", Math.max(...between) - Math.min(...between) < 0.012, ms(between));
    const lying = fastFeed();
    lying.balls.gates = [];
    const { held, shots } = burst(lying, 3200);
    check(
      "a ball that lies against the turning flywheel waits for the rollers",
      held === 4 && shots.length === 4,
      held + " held, " + shots.length + " shot"
    );
    const short = fastFeed();
    short.balls.points[3][1] = short.balls.points[4][1] = 4;
    short.balls.gates[0].at = 9;
    const four = burst(short, 3200).held;
    check("four balls start in a robot whose stopper leaves room for three", four === 4, four + "");
    const said = setupProblems(short).join(" ");
    check(
      "the app says so, and that the ball path ends too far from the flywheel",
      /only 3 of the 4 preloaded balls fit behind the stopper/.test(said) &&
        /ends 5\.\d in from the flywheel/.test(said),
      said
    );
    // The log says what a late ball waited for. (At 6 balls a second a stopper can cut the row)
    const cut = burst(fastFeed(), 3200, { blink: 0.5 }).note ?? "";
    check(
      "the log says that the code closed the stopper",
      /^4 balls, .*The 2nd one waited for the stopper/.test(cut),
      cut
    );
    check("and nothing is late in an even burst", fast.note === "4 balls, 167, 167 and 167 ms apart.", fast.note ?? "");
    const slow = burst(team, 5500, { feed: 0.6 });
    const empty = burst(team, 5500, { used: 0.9 });
    const total = (times: number[]) => times.reduce((sum, t) => sum + t, 0);
    check(
      "slower with less power on the rollers, or with an empty battery",
      total(slow.between) > 1.4 * total(ready.between) && total(empty.between) > 1.1 * total(ready.between),
      ms(slow.between) + " and " + ms(empty.between)
    );
    check(
      "each takes some of the wheel's speed",
      ready.dip > 0.015 && ready.dip < 0.1,
      (ready.dip * 100).toFixed(1) + "%"
    );
  }
  {
    // Rollers turning in pick a ball up; turning out, they spit it back
    const sim = new RobotSim(team, { x: -1.0, y: -1.2, headingDeg: 0 });
    sim.path = [];
    sim.world.free = [];
    sim.world.addFloorPiece(-1.0 + 0.4, -1.2);
    const intake: [number, number, number][] = [
      [1, 0, 1],
      [1, 1, -1]
    ];
    sim.setOutputs(
      outputs(2, [...straight.map(([h, p, v]) => [h, p, v * 0.3] as [number, number, number]), ...intake])
    );
    sim.advance(0.8);
    const took = sim.path.length;
    sim.setOutputs(
      outputs(2, [
        [1, 0, -1],
        [1, 1, 1]
      ])
    );
    sim.advance(2.5);
    check(
      "the intake takes a ball in and reverse puts it back on the floor",
      took === 1 && sim.path.length === 0 && sim.world.free.length === 1,
      took + " in, then " + sim.path.length
    );
    sim.setOutputs(
      outputs(
        2,
        straight.map(([h, p, v]) => [h, p, v * 0.3])
      )
    );
    sim.advance(0.8);
    check("with the rollers off it only pushes the ball", sim.path.length === 0, sim.path.length + " held");
  }
  {
    const xml = writeRobotConfig(team);
    const back = readRobotConfig(xml, team);
    check(
      "the configuration file survives a round trip",
      JSON.stringify(back.devices) ===
        JSON.stringify(team.devices.slice().sort((a, b) => Number(b.hub === 173) - Number(a.hub === 173))) &&
        back.hubs.length === 2,
      back.devices.length + " devices"
    );
    const fresh = { ...emptySetup(), ...readRobotConfig(xml) };
    check(
      "an imported file asks which motors and servos they are instead of guessing",
      fresh.devices.every((d) => motorSpec(d) === null) && setupProblems(fresh)[0].includes("BR, BL, FL, FR"),
      setupProblems(fresh)[0]
    );
    {
      // Typed-in numbers belong to that one motor, and survive saving
      const setup = bench("roller", { inertiaKgCm2: 1 });
      const own = { ...MOTORS.find((m) => m.id === "gobilda-435")!, id: "custom", name: "Ours", freeRpm: 500 };
      setup.devices[0] = { ...setup.devices[0], model: "custom", spec: own };
      const sim = new RobotSim(mergeSetup(JSON.parse(JSON.stringify(setup))), START);
      sim.setOutputs(outputs(1, [[0, 0, 1]]));
      sim.advance(1);
      const [, rpm] = sim.view().mech[setup.mechanisms[0].id];
      check("a custom motor turns at the RPM typed in", near(rpm, 500, 5), rpm + " RPM");
      setup.devices[0] = { ...setup.devices[0], model: "", spec: null };
      const off = new RobotSim(setup, START);
      off.setOutputs(outputs(1, [[0, 0, 1]]));
      off.advance(0.5);
      check("a motor nobody chose doesn't turn", off.view().mech[setup.mechanisms[0].id][1] === 0, "");
      const old: any = JSON.parse(JSON.stringify(setup));
      old.devices[0] = { ...old.devices[0], model: "custom", spec: undefined };
      delete old.devices[0].spec;
      old.customMotor = own;
      check(
        "custom motors in older saved setups still load",
        motorSpec(mergeSetup(old).devices[0])?.freeRpm === 500,
        ""
      );
    }
    {
      // A team's own configuration on top of the ready-made robot, answered question by question
      const mine = teamRobot();
      Object.assign(mine, readRobotConfig(writeRobotConfig(mine)));
      const rename: Record<string, string> = { launchMotor: "shooter", launchMotor2: "shooter2" };
      for (const d of mine.devices) d.name = rename[d.name] ?? d.name;
      mine.devices = mine.devices.filter((d) => !/turret|hood|stopper|pollinator|intake/i.test(d.name));
      mine.sensors = [];
      const before = setupQuestions(mine);
      check(
        "the drive wheels' motors are one question",
        before.models[0].devices.length === 4 && before.models[0].label === "Drive motors",
        before.models.map((q) => q.label).join()
      );
      const [first, second] = before.turnedBy.filter((q) => q.part.kind === "flywheel");
      first.drive.device = "shooter";
      second.drive.device = "shooter2";
      check(
        "motors that turn something aren't offered again",
        unusedDevices(mine).every((d) => !d.name.startsWith("shooter")),
        unusedDevices(mine)
          .map((d) => d.name)
          .join()
      );
      removeMissing(mine);
      addSensors(mine);
      for (const { devices, kind } of setupQuestions(mine).models)
        for (const d of devices) d.model = kind === "motor" ? "gobilda-312" : SERVOS[0].id;
      const after = setupQuestions(mine);
      const ids = new Set(mine.mechanisms.map((m) => m.id));
      const { balls } = mine;
      const mentions = [...balls.rollers, ...balls.gates, balls.flower].map((r) => r.mechanism);
      mentions.push(
        balls.intakeRoller,
        ...Object.values(balls.shooter)
          .filter((v) => typeof v === "string" && ids.has(v))
          .map(String)
      );
      check(
        "after the last answer nothing is left to ask, and removed parts are gone everywhere",
        after.turnedBy.length + after.models.length + after.sensors.length === 0 &&
          mine.mechanisms.length === 5 &&
          mentions.every((id) => id === "" || ids.has(id)) &&
          balls.shooter.turret === "" &&
          balls.shooter.flywheel !== "",
        mine.mechanisms.map((m) => m.name).join() + "; " + setupProblems(mine).join(" | ")
      );
      const sim = new RobotSim(mergeSetup(JSON.parse(JSON.stringify(mine))), START);
      sim.setOutputs(
        outputs(
          4,
          [0, 1, 2, 3].map((port) => [0, port, 1])
        )
      );
      sim.advance(1);
      check("and that robot runs", Number.isFinite(sim.view().pose[0]), "");
    }
    check(
      "the team robot has nothing left to set up",
      setupProblems(team).length === 0,
      setupProblems(team).join(" | ")
    );
    check(
      "a saved setup loads back the same",
      JSON.stringify(mergeSetup(JSON.parse(JSON.stringify(team)))) === JSON.stringify(team),
      ""
    );
    check(
      "an empty robot sits still and says what is missing",
      setupProblems(emptySetup()).length > 0,
      setupProblems(emptySetup()).join(" | ")
    );
  }
  {
    // Same robot, twice: sensors and physics stay finite for a full match of flat-out driving
    const setup = teamRobot();
    setup.sensors.push(makeSensor("distance", "octoquad"));
    const sim = new RobotSim(setup, START);
    const begin = Date.now();
    for (let i = 0; i < 1200; i++) {
      const w = (k: number) => Math.sin(i / (17 + k * 5));
      sim.setOutputs(
        outputs(
          2,
          [
            [0, 0, w(0)],
            [0, 1, w(1)],
            [0, 2, w(2)],
            [0, 3, w(3)],
            [1, 0, w(4)],
            [1, 1, -w(4)],
            [1, 2, -1],
            [1, 3, 1]
          ],
          [
            [0, 0, 1536],
            [0, 3, 1500 + 900 * w(5)],
            [0, 4, 1500 + 900 * w(5)]
          ]
        )
      );
      sim.advance(0.01);
    }
    const v = sim.view();
    const took = (Date.now() - begin) / 12000;
    const inside = Math.abs(sim.x) < 1.83 && Math.abs(sim.y) < 1.83;
    check(
      "12 s of wild driving stays on the field and finite",
      inside && [...v.pose, v.volts, ...v.speed].every(isFinite),
      v.pose.map((p) => p.toFixed(2)).join(",")
    );
    check("and runs well faster than real time", took < 0.35, (took * 100).toFixed(0) + "% of real time");
  }
  {
    // From an older version, or a file somebody changed
    const saved = JSON.parse(JSON.stringify(teamRobot()));
    saved.balls.pace = null;
    for (const roller of saved.balls.rollers) delete roller.grip;
    const sim = new RobotSim(mergeSetup(saved), START);
    sim.advance(0.05);
    const { held } = sim.view();
    check(
      "a saved robot without the newer numbers keeps its balls",
      held.length === 4 && held.flat().every(isFinite),
      ""
    );
  }
  {
    // A timer never comes after a whole number of steps
    const sim = new RobotSim(teamRobot(), START);
    for (let i = 0; i < 1000; i++) sim.advance(0.0021);
    check(
      "the simulation doesn't fall behind the clock",
      Math.abs(sim.time - 2.1) < 0.0005,
      sim.time.toFixed(4) + " s"
    );
  }
  check(
    "every motor's numbers make sense",
    MOTORS.every((m) => m.stallAmps > m.freeAmps && m.stallNm > 0 && m.ticksPerRev >= 28),
    ""
  );
}
