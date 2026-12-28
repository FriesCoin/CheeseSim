// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The other robots on the Drive Sim's field: a partner and two opponents that play the game while you drive. They fetch POLLEN
 * from the tiles and the FLOWERs, shoot it into their HIVE, now and then get in your way, and park at the end. They push balls
 * and you, and are pushed back.
 *
 * They are simpler than your robot: a square frame that drives any way it likes, up to a speed and an acceleration, and a
 * shooter that aims well but not perfectly. Pure (npm run test:match). Sim frame, metres; RobotSim steps them with the field.
 */

import { Alliance, BIOBUZZ, HiveCell, cellMouth, simToLogHeading, simToLogTranslation } from "../GamePresets";
import { DEFAULT_ENVIRONMENT, FTC_FIELD, POLLEN_BALL, PhysicsEngine, Vector3 } from "../PhysicsEngine";
import { FieldPiece, POLLEN_RADIUS, PhysicsRobot } from "../PiecePhysics";
import { IN } from "../RobotConstants";
import { FLOWER_SITES, TeleopWorld } from "../TeleopWorld";
import type { Random } from "../vector";
import { Spot, wayTo } from "./botPaths";

export type BotCount = "none" | "partner" | "opponents" | "all";
export type BotSkill = "easy" | "medium" | "hard";
export type BotPlan = { count: BotCount; skill: BotSkill };
export const NO_BOTS: BotPlan = { count: "none", skill: "medium" };
/** idle = nobody moves: before START, between AUTO and TELEOP, and after the end. */
export type BotPhase = "idle" | "auto" | "teleop";

/** What the tab shows of another robot. Its pose is in the FTC log frame, like RobotSimView's. */
export interface OtherRobot {
  name: string;
  alliance: Alliance;
  pose: [number, number, number];
  holding: number;
}

/** Half of a bot's square frame (m), and what it weighs (kg). */
export const BOT_HALF = 8 * IN;
export const BOT_MASS = 12;
const HALF = 72 * IN;
/** As close as its middle gets to a wall. */
const NEAREST = HALF - BOT_HALF - 0.3 * IN;
const CARRIES = 4;
/** Where its shots leave from, and how steeply (rad). */
const SHOT_HEIGHT = 14 * IN;
const SHOT_ANGLE = (66 * Math.PI) / 180;
const TURN_SPEED = 5;
const DEG = Math.PI / 180;

type Skill = {
  /** m/s and m/s^2 */
  speed: number;
  accel: number;
  /** One standard deviation of the exit speed (share) and of the aim (rad). */
  speedError: number;
  aimError: number;
  /** Seconds to decide what to do next, to get ready to shoot, between shots, and to take one ball in. */
  think: number;
  ready: number;
  gap: number;
  take: number;
  /** How often an opponent comes over to block you after emptying its robot. */
  defends: number;
};
/** Tuned so two of them together TIP their HIVE about 3, 6 and 10 times in a match (npm run test:match). */
const SKILLS: Record<BotSkill, Skill> = {
  easy: {
    speed: 0.75,
    accel: 1.2,
    speedError: 0.055,
    aimError: 4 * DEG,
    think: 2,
    ready: 1.8,
    gap: 1.1,
    take: 0.5,
    defends: 0
  },
  medium: {
    speed: 1.1,
    accel: 2,
    speedError: 0.035,
    aimError: 2.5 * DEG,
    think: 1.1,
    ready: 1,
    gap: 0.7,
    take: 0.3,
    defends: 0.15
  },
  hard: {
    speed: 1.6,
    accel: 3,
    speedError: 0.02,
    aimError: 1.3 * DEG,
    think: 0.4,
    ready: 0.4,
    gap: 0.4,
    take: 0.15,
    defends: 0.25
  }
};

const NAMES = { partner: "Brie Mode", opponents: ["Gouda Grief", "Feta Late"] };

type Job =
  | { kind: "wait" }
  | { kind: "ball"; ball: FieldPiece }
  | { kind: "flower"; site: number }
  | { kind: "shoot"; cell: HiveCell; mouth: Vector3 }
  | { kind: "block" }
  | { kind: "park" };

export interface Bot {
  name: string;
  alliance: Alliance;
  /** 0 = stands where your robot would, 1 = beside it. */
  slot: number;
  x: number;
  y: number;
  heading: number;
  vx: number;
  vy: number;
  omega: number;
  held: number;
  job: Job;
  way: Spot[];
  face: number;
  /** Times (s): when it thinks again, may shoot or take a ball again, and has had enough of a job. */
  thinkAt: number;
  busyUntil: number;
  giveUpAt: number;
  /** At its shooting spot: when it is ready to fire (null = not there yet). */
  readyAt: number | null;
  /** Where it was a moment ago, to notice being stuck. */
  mark: { x: number; y: number; t: number };
  /** What didn't work out: leave it alone until then. */
  avoid: { x: number; y: number; until: number } | null;
}

/** What the bots know of your robot. */
export type Driver = { x: number; y: number; alliance: Alliance };

const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const clamp = (v: number, most: number) => Math.max(-most, Math.min(most, v));

// ---------------------------------------------------------------- Aiming: exit speed by distance, found by flying the shot

let aimTable: number[] | null = null;
const AIM_FROM = 0.7;
const AIM_STEP = 0.1;
const AIM_STEPS = 14;

function flyTo(engine: PhysicsEngine, speed: number, distance: number): number {
  let state = {
    position: [0, 0, SHOT_HEIGHT] as Vector3,
    velocity: [speed * Math.cos(SHOT_ANGLE), 0, speed * Math.sin(SHOT_ANGLE)] as Vector3,
    angularVelocity: [0, 0, 0] as Vector3,
    orientation: [1, 0, 0, 0] as [number, number, number, number],
    time: 0
  };
  for (let i = 0; i < 600 && state.position[0] < distance && state.position[2] > 0; i++)
    state = engine.integrateFlight(state, 0.004, [0, 0, 0]);
  return state.position[0] < distance ? -1 : state.position[2];
}

/** Exit speed (m/s) that puts a POLLEN through a CELL's mouth this far away (m, level). */
export function aimSpeed(distance: number): number {
  if (aimTable === null) {
    const engine = new PhysicsEngine(POLLEN_BALL, DEFAULT_ENVIRONMENT, FTC_FIELD);
    const height = cellMouth("red", "rear").center[2];
    aimTable = Array.from({ length: AIM_STEPS }, (_, i) => {
      let [low, high] = [3, 11];
      for (let k = 0; k < 14; k++) {
        const speed = (low + high) / 2;
        if (flyTo(engine, speed, AIM_FROM + i * AIM_STEP) < height) low = speed;
        else high = speed;
      }
      return (low + high) / 2;
    });
  }
  const at = Math.max(0, Math.min(AIM_STEPS - 1.001, (distance - AIM_FROM) / AIM_STEP));
  const i = Math.floor(at);
  return aimTable[i] + (aimTable[i + 1] - aimTable[i]) * (at - i);
}

// ---------------------------------------------------------------- Bumpers

export function squareCorners(x: number, y: number, heading: number, half = BOT_HALF): Spot[] {
  const c = Math.cos(heading) * half;
  const s = Math.sin(heading) * half;
  return [
    [x + c - s, y + s + c],
    [x - c - s, y - s + c],
    [x - c + s, y - s - c],
    [x + c + s, y + s - c]
  ];
}

/** Two convex shapes that overlap: which way to push the first one out, how far, and where they touch. */
export function touch(a: Spot[], b: Spot[]): { normal: Spot; depth: number; at: Spot } | null {
  let depth = Infinity;
  let normal: Spot = [0, 0];
  for (const shape of [a, b]) {
    for (let i = 0; i < shape.length; i++) {
      const p = shape[i];
      const q = shape[(i + 1) % shape.length];
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const nx = (q[1] - p[1]) / length;
      const ny = -(q[0] - p[0]) / length;
      const of = (s: Spot[]) => s.map((v) => v[0] * nx + v[1] * ny);
      const [pa, pb] = [of(a), of(b)];
      const plus = Math.max(...pb) - Math.min(...pa);
      const minus = Math.max(...pa) - Math.min(...pb);
      if (plus <= 0 || minus <= 0) return null;
      if (plus < depth) [depth, normal] = [plus, [nx, ny]];
      if (minus < depth) [depth, normal] = [minus, [-nx, -ny]];
    }
  }
  // They touch between the first one's deepest corner and the second one's
  const deepest = (s: Spot[], sign: number) =>
    s.reduce((best, v) =>
      sign * (v[0] * normal[0] + v[1] * normal[1]) < sign * (best[0] * normal[0] + best[1] * normal[1]) ? v : best
    );
  const [p, q] = [deepest(a, 1), deepest(b, -1)];
  return { normal, depth, at: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] };
}

const OBSTACLES: Spot[][] = BIOBUZZ.obstacles.map((o) => [
  [o.minX, o.minY],
  [o.maxX, o.minY],
  [o.maxX, o.maxY],
  [o.minX, o.maxY]
]);

// ---------------------------------------------------------------- The robots

export default class Bots {
  readonly list: Bot[] = [];
  private phase: BotPhase = "idle";
  /** Sim clock at which this phase ends (s). */
  private endsAt = Infinity;
  private now = 0;
  private skill: (typeof SKILLS)[BotSkill];

  constructor(
    me: Alliance,
    plan: BotPlan,
    private world: TeleopWorld,
    private random: Random,
    private shoot: (alliance: Alliance, position: Vector3, velocity: Vector3) => void
  ) {
    this.skill = SKILLS[plan.skill];
    const other: Alliance = me === "red" ? "blue" : "red";
    const add = (name: string, alliance: Alliance, slot: number) =>
      this.list.push({ name, alliance, slot, ...this.fresh(alliance, slot) });
    if (plan.count === "partner" || plan.count === "all") add(NAMES.partner, me, 1);
    if (plan.count === "opponents" || plan.count === "all") NAMES.opponents.forEach((name, i) => add(name, other, i));
    if (this.list.length > 0) aimSpeed(1);
  }

  /** On its start spot, loaded: against its own wall, clear of the FLOWER and the LOADING ZONE. */
  private fresh(alliance: Alliance, slot: number): Omit<Bot, "name" | "alliance" | "slot"> {
    const side = alliance === "red" ? -1 : 1;
    const x = side * NEAREST;
    const y = side * (slot === 0 ? 12 : -8) * IN;
    return {
      x,
      y,
      heading: side < 0 ? 0 : Math.PI,
      vx: 0,
      vy: 0,
      omega: 0,
      held: CARRIES,
      job: { kind: "wait" },
      way: [],
      face: side < 0 ? 0 : Math.PI,
      thinkAt: 0,
      busyUntil: 0,
      giveUpAt: Infinity,
      readyAt: null,
      mark: { x, y, t: this.now },
      avoid: null
    };
  }

  newMatch() {
    for (const bot of this.list) Object.assign(bot, this.fresh(bot.alliance, bot.slot));
  }

  setPhase(phase: BotPhase, left: number) {
    if (phase !== this.phase)
      for (const bot of this.list) {
        // Nobody reacts in the same instant
        bot.thinkAt = this.now + this.random.next() * (phase === "auto" ? 0.2 : this.skill.think);
        bot.job = { kind: "wait" };
        bot.way = [];
      }
    this.phase = phase;
    this.endsAt = this.now + left;
  }

  view(): OtherRobot[] {
    return this.list.map((b) => ({
      name: b.name,
      alliance: b.alliance,
      pose: [...simToLogTranslation<[number, number]>([b.x, b.y]), simToLogHeading(b.heading)],
      holding: b.held
    }));
  }

  /** Their frames, for the balls to bounce off. With room for more, the front lets balls in. */
  bodies(): PhysicsRobot[] {
    return this.list.map((b) => {
      const front = b.held < CARRIES && this.phase !== "idle" ? 5.5 : 8;
      return {
        x: b.x,
        y: b.y,
        heading: b.heading,
        vx: b.vx,
        vy: b.vy,
        omega: b.omega,
        wedgesSolid: true,
        boxes: [{ name: "frame", cx: (front - 8) / 2, cy: 0, hx: (front + 8) / 2, hy: 8, z0: 0, z1: 8, wedge: false }]
      };
    });
  }

  step(dt: number, driver: Driver) {
    this.now += dt;
    for (const bot of this.list) {
      if (this.phase !== "idle") {
        if (this.now >= bot.thinkAt) this.think(bot, driver);
        this.work(bot, driver);
      }
      this.drive(bot, dt);
      this.takeBalls(bot);
    }
    this.bumpers();
  }

  // -------------------------------------------------------------------------------------------- What to do

  private left(): number {
    return this.endsAt - this.now;
  }

  /** Every robot but this one, as circles its own middle has to stay out of. */
  private around(bot: Bot, driver: Driver) {
    return [...this.list.filter((b) => b !== bot), driver].map((o) => ({ x: o.x, y: o.y, r: 0.47 }));
  }

  private think(bot: Bot, driver: Driver) {
    bot.thinkAt = this.now + 0.4;
    // Stuck: against somebody, or on the way to something that can't be reached
    if (Math.hypot(bot.x - bot.mark.x, bot.y - bot.mark.y) > 0.05 || bot.way.length === 0) {
      bot.mark = { x: bot.x, y: bot.y, t: this.now };
    } else if (this.now - bot.mark.t > 1.6 && bot.job.kind !== "park") {
      const [x, y] = bot.way[bot.way.length - 1];
      bot.avoid = { x, y, until: this.now + 6 };
      bot.job = { kind: "wait" };
      const turn = this.random.next() * 2 * Math.PI;
      const back = 0.4;
      bot.way = [[clamp(bot.x + back * Math.cos(turn), NEAREST), clamp(bot.y + back * Math.sin(turn), NEAREST)]];
      bot.mark = { x: bot.x, y: bot.y, t: this.now };
      bot.thinkAt = this.now + 0.7;
      return;
    }
    const zone = this.parkSpot(bot);
    const home = Math.hypot(zone[0] - bot.x, zone[1] - bot.y) / this.skill.speed + 2.2;
    if (this.left() < home) this.set(bot, { kind: "park" });
    else if (bot.job.kind === "wait" || this.now > bot.giveUpAt || !this.stillGood(bot)) this.choose(bot, driver);
    this.plan(bot, driver);
  }

  private set(bot: Bot, job: Job, seconds = 12) {
    if (job.kind === "park" && bot.job.kind === "park") return;
    bot.job = job;
    bot.giveUpAt = this.now + seconds;
  }

  private stillGood(bot: Bot): boolean {
    const { job } = bot;
    if (job.kind === "ball") return bot.held < CARRIES && this.world.free.includes(job.ball) && this.lies(job.ball);
    if (job.kind === "flower") return bot.held < CARRIES && this.world.flowers[job.site] > 0;
    if (job.kind === "shoot") return bot.held > 0 && this.world.upCell(bot.alliance) === job.cell;
    return true;
  }

  private lies(ball: FieldPiece): boolean {
    return ball.nectar === undefined && ball.z < POLLEN_RADIUS + 0.05 && Math.hypot(ball.vx, ball.vy) < 0.6;
  }

  private choose(bot: Bot, driver: Driver) {
    // Opponents come over to block you now and then, for less than a pin's 3 seconds
    if (
      this.phase === "teleop" &&
      bot.alliance !== driver.alliance &&
      bot.job.kind === "shoot" &&
      bot.held === 0 &&
      this.random.next() < this.skill.defends
    ) {
      this.set(bot, { kind: "block" }, 5);
      return;
    }
    if (bot.held >= CARRIES || (bot.held > 0 && this.left() < 16)) return this.goShoot(bot);
    const side = bot.alliance === "red" ? -1 : 1;
    const allowed = (x: number, y: number) =>
      (this.phase !== "auto" || x * side > 0.25) &&
      (bot.avoid === null || this.now > bot.avoid.until || Math.hypot(x - bot.avoid.x, y - bot.avoid.y) > 0.5);
    let best: { cost: number; job: Job } | null = null;
    const offer = (cost: number, job: Job) => {
      const c = cost * (0.85 + 0.3 * this.random.next());
      if (best === null || c < best.cost) best = { cost: c, job };
    };
    const need = CARRIES - bot.held;
    const claimed = this.list.filter((b) => b !== bot).map((b) => b.job);
    for (const ball of this.world.free) {
      if (!this.lies(ball) || !allowed(ball.x, ball.y)) continue;
      if (claimed.some((job) => job.kind === "ball" && job.ball === ball)) continue;
      const near = this.world.free.filter(
        (b) => b !== ball && this.lies(b) && Math.hypot(b.x - ball.x, b.y - ball.y) < 0.35
      );
      offer((Math.hypot(ball.x - bot.x, ball.y - bot.y) + 0.35) / Math.min(need, 1 + near.length), {
        kind: "ball",
        ball
      });
    }
    FLOWER_SITES.forEach((spot, site) => {
      const balls = this.world.flowers[site];
      const [x, y] = [spot.x + spot.outward[0] * 0.35, spot.y + spot.outward[1] * 0.35];
      if (balls === 0 || !allowed(x, y) || claimed.some((job) => job.kind === "flower" && job.site === site)) return;
      if (Math.hypot(driver.x - x, driver.y - y) < 0.5) return;
      offer((Math.hypot(x - bot.x, y - bot.y) + 0.9) / Math.min(need, balls), { kind: "flower", site });
    });
    const found = best as { cost: number; job: Job } | null;
    // The last ball is far off: shoot what there is
    if (found === null || (bot.held >= 2 && found.cost > 1.8)) {
      if (bot.held > 0) return this.goShoot(bot);
      if (this.phase === "auto") return this.set(bot, { kind: "park" });
    }
    if (found !== null) this.set(bot, found.job, 9);
  }

  private goShoot(bot: Bot) {
    const cell = this.world.upCell(bot.alliance);
    this.set(bot, { kind: "shoot", cell, mouth: cellMouth(bot.alliance, cell).center }, 14);
  }

  private parkSpot(bot: Bot): Spot {
    const side = bot.alliance === "red" ? -1 : 1;
    // In the zone, but off the wall: that keeps the points for LEAVE as well
    return [side * (NEAREST - 2.5 * IN), -side * (bot.slot === 0 ? 28 : 45) * IN];
  }

  /** Works out where the job is, which way to face there, and how to get there. */
  private plan(bot: Bot, driver: Driver) {
    const { job } = bot;
    const others = this.around(bot, driver);
    let to: Spot | null = null;
    if (job.kind === "park") {
      to = this.parkSpot(bot);
      bot.face = bot.alliance === "red" ? Math.PI : 0;
    } else if (job.kind === "ball") {
      const { x, y } = job.ball;
      const nearX = HALF - Math.abs(x) < 11 * IN;
      const nearY = HALF - Math.abs(y) < 11 * IN;
      // Beside a wall it has to come straight at it
      if (nearX && (!nearY || Math.abs(x) > Math.abs(y))) bot.face = x > 0 ? 0 : Math.PI;
      else if (nearY) bot.face = (Math.sign(y) * Math.PI) / 2;
      else if (Math.hypot(x - bot.x, y - bot.y) > 0.3) bot.face = Math.atan2(y - bot.y, x - bot.x);
      const back = 7 * IN;
      to = [clamp(x - back * Math.cos(bot.face), NEAREST), clamp(y - back * Math.sin(bot.face), NEAREST)];
    } else if (job.kind === "flower") {
      const site = FLOWER_SITES[job.site];
      bot.face = Math.atan2(-site.outward[1], -site.outward[0]);
      to = [site.x + site.outward[0] * 13 * IN, site.y + site.outward[1] * 13 * IN];
    } else if (job.kind === "shoot") {
      const out = Math.sign(job.mouth[1]);
      const side = bot.alliance === "red" ? -1 : 1;
      let least = Infinity;
      for (const angle of [0, 20, -20, 40, -40]) {
        for (const far of [1.05, 1.25]) {
          const x = job.mouth[0] + side * far * Math.sin(angle * DEG);
          const y = job.mouth[1] + out * far * Math.cos(angle * DEG);
          if (Math.abs(y) > NEAREST || (this.phase === "auto" && x * side < 0.1)) continue;
          const crowd = others.some((o) => Math.hypot(o.x - x, o.y - y) < 0.5) ? 2 : 0;
          const cost = Math.hypot(x - bot.x, y - bot.y) + crowd;
          if (cost < least) [least, to] = [cost, [x, y]];
        }
      }
      if (to !== null) bot.face = Math.atan2(job.mouth[1] - to[1], job.mouth[0] - to[0]);
    } else if (job.kind === "block") {
      const mouth = cellMouth(driver.alliance, this.world.upCell(driver.alliance)).center;
      const away = Math.hypot(mouth[0] - driver.x, mouth[1] - driver.y) || 1;
      to = [
        clamp(driver.x + ((mouth[0] - driver.x) / away) * 0.55, NEAREST),
        clamp(driver.y + ((mouth[1] - driver.y) / away) * 0.55, NEAREST)
      ];
      bot.face = Math.atan2(driver.y - bot.y, driver.x - bot.x);
    }
    if (to === null) return;
    const ignore = job.kind === "block" ? others.filter((o) => o.x !== driver.x || o.y !== driver.y) : others;
    // Somebody standing on the spot can't be driven around
    const [x, y] = to;
    const blocking = ignore.filter(
      (o) => Math.hypot(o.x - x, o.y - y) > o.r && Math.hypot(o.x - bot.x, o.y - bot.y) > o.r
    );
    // In AUTO the other half belongs to the other alliance (G402)
    const side = bot.alliance === "red" ? -1 : 1;
    const allowed = this.phase === "auto" ? (at: number) => at * side > 0.06 : undefined;
    bot.way = wayTo([bot.x, bot.y], to, blocking, allowed);
  }

  // -------------------------------------------------------------------------------------------- Doing it

  private work(bot: Bot, driver: Driver) {
    const { job } = bot;
    if (job.kind !== "shoot") bot.readyAt = null;
    if (this.now < bot.busyUntil) return;
    const end = bot.way[bot.way.length - 1];
    const there = end !== undefined && Math.hypot(end[0] - bot.x, end[1] - bot.y) < 0.06;
    const facing = Math.abs(wrap(bot.face - bot.heading)) < 3 * DEG;
    if (job.kind === "flower" && there && facing && bot.held < CARRIES && this.world.flowers[job.site] > 0) {
      this.world.flowers[job.site]--;
      bot.held++;
      bot.busyUntil = this.now + Math.max(0.3, this.skill.take);
    } else if (job.kind === "shoot" && there && facing && bot.held > 0) {
      const swinging = Math.abs(this.world.hive(bot.alliance).angle) < 28 * DEG;
      if (swinging || Math.hypot(bot.vx, bot.vy) > 0.15) return;
      bot.readyAt ??= this.now + this.skill.ready * (0.7 + 0.6 * this.random.next());
      if (this.now < bot.readyAt) return;
      this.launch(bot, job.mouth);
      bot.busyUntil = this.now + this.skill.gap * (0.8 + 0.4 * this.random.next());
      // Off to the next thing once it is empty
      if (bot.held === 0) {
        bot.readyAt = null;
        bot.thinkAt = this.now + this.skill.think * (0.5 + this.random.next());
        this.choose(bot, driver);
      }
    }
  }

  private launch(bot: Bot, mouth: Vector3) {
    bot.held--;
    const aim = Math.atan2(mouth[1] - bot.y, mouth[0] - bot.x) + this.random.gaussian(0, this.skill.aimError);
    const from: Vector3 = [bot.x + 0.08 * Math.cos(aim), bot.y + 0.08 * Math.sin(aim), SHOT_HEIGHT];
    const far = Math.hypot(mouth[0] - from[0], mouth[1] - from[1]);
    const speed = aimSpeed(far) * (1 + this.random.gaussian(0, this.skill.speedError));
    const level = speed * Math.cos(SHOT_ANGLE);
    this.shoot(bot.alliance, from, [level * Math.cos(aim), level * Math.sin(aim), speed * Math.sin(SHOT_ANGLE)]);
  }

  private takeBalls(bot: Bot) {
    if (this.phase === "idle" || bot.held >= CARRIES || this.now < bot.busyUntil || bot.job.kind === "shoot") return;
    const c = Math.cos(bot.heading);
    const s = Math.sin(bot.heading);
    const at = this.world.free.findIndex((p) => {
      if (!this.lies(p) && !(p.nectar === undefined && p.z < POLLEN_RADIUS + 0.05)) return false;
      const ahead = (p.x - bot.x) * c + (p.y - bot.y) * s;
      const left = -(p.x - bot.x) * s + (p.y - bot.y) * c;
      return ahead > 5 * IN && ahead < 9.6 * IN && Math.abs(left) < 7 * IN;
    });
    if (at < 0) return;
    this.world.free.splice(at, 1);
    bot.held++;
    bot.busyUntil = this.now + this.skill.take;
  }

  private drive(bot: Bot, dt: number) {
    const { speed, accel } = this.skill;
    let wantX = 0;
    let wantY = 0;
    if (this.phase !== "idle" && bot.way.length > 0) {
      const [x, y] = bot.way[0];
      const far = Math.hypot(x - bot.x, y - bot.y);
      let rest = far;
      for (let i = 1; i < bot.way.length; i++)
        rest += Math.hypot(bot.way[i][0] - bot.way[i - 1][0], bot.way[i][1] - bot.way[i - 1][1]);
      if (bot.way.length > 1 && far < 0.12) bot.way.shift();
      else if (far > 0.012) {
        const v = Math.min(speed, Math.sqrt(1.4 * accel * rest), rest * 5);
        wantX = ((x - bot.x) / far) * v;
        wantY = ((y - bot.y) / far) * v;
      }
    }
    const dx = wantX - bot.vx;
    const dy = wantY - bot.vy;
    // Stopping (brakes) is quicker than speeding up
    const most = (Math.hypot(wantX, wantY) < Math.hypot(bot.vx, bot.vy) ? 2.2 : 1) * accel * dt;
    const f = Math.min(1, most / Math.max(1e-9, Math.hypot(dx, dy)));
    bot.vx += dx * f;
    bot.vy += dy * f;
    const turn = this.phase === "idle" ? 0 : clamp(5 * wrap(bot.face - bot.heading), TURN_SPEED);
    bot.omega += clamp(turn - bot.omega, 25 * dt);
    bot.x += bot.vx * dt;
    bot.y += bot.vy * dt;
    bot.heading += bot.omega * dt;
  }

  /** Off the walls, the HIVE frame, the FLOWERs and each other. */
  private bumpers() {
    for (const bot of this.list) {
      const corners = squareCorners(bot.x, bot.y, bot.heading);
      const over = (k: 0 | 1) => {
        const high = Math.max(...corners.map((p) => p[k])) - HALF;
        const low = Math.min(...corners.map((p) => p[k])) + HALF;
        return high > 0 ? -high : low < 0 ? -low : 0;
      };
      const [ox, oy] = [over(0), over(1)];
      bot.x += ox;
      bot.y += oy;
      if (ox * bot.vx < 0) bot.vx = 0;
      if (oy * bot.vy < 0) bot.vy = 0;
      for (const box of OBSTACLES) {
        const hit = touch(squareCorners(bot.x, bot.y, bot.heading), box);
        if (hit !== null) this.shove(bot, hit.normal, hit.depth);
      }
    }
    for (let i = 0; i < this.list.length; i++) {
      for (let j = i + 1; j < this.list.length; j++) {
        const [a, b] = [this.list[i], this.list[j]];
        const hit = touch(squareCorners(a.x, a.y, a.heading), squareCorners(b.x, b.y, b.heading));
        if (hit === null) continue;
        this.shove(a, hit.normal, hit.depth / 2);
        this.shove(b, [-hit.normal[0], -hit.normal[1]], hit.depth / 2);
      }
    }
  }

  /** Moves a bot out of something, and takes away its speed into it. */
  shove(bot: Bot, [nx, ny]: Spot, depth: number) {
    bot.x += nx * depth;
    bot.y += ny * depth;
    const into = bot.vx * nx + bot.vy * ny;
    if (into < 0) {
      bot.vx -= into * nx;
      bot.vy -= into * ny;
    }
  }
}
