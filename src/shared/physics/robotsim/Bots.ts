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

import { POINTS } from "../FieldScore";
import { Alliance, BIOBUZZ, HiveCell, cellMouth, simToLogHeading, simToLogTranslation } from "../GamePresets";
import { DEFAULT_ENVIRONMENT, FTC_FIELD, POLLEN_BALL, PhysicsEngine, Vector3 } from "../PhysicsEngine";
import { FieldPiece, PhysicsRobot, pieceRadius } from "../PiecePhysics";
import { IN } from "../RobotConstants";
import { FLOWER_SITES, TeleopWorld } from "../TeleopWorld";
import type { Random } from "../vector";
import { Spot, wayTo } from "./botPaths";

export type BotCount = "none" | "partner" | "opponents" | "all";
export type BotSkill = "easy" | "medium" | "hard";
/** One other robot: whose side it is on and how well it plays. */
export type BotPlayer = { name: string; alliance: Alliance; skill: BotSkill };
/** @param crew Exactly these robots (an event's match), instead of `count` usual ones. */
export type BotPlan = { count: BotCount; skill: BotSkill; crew?: BotPlayer[] };
export const NO_BOTS: BotPlan = { count: "none", skill: "medium" };
/** idle = nobody moves: before START, between AUTO and TELEOP, and after the end. */
export type BotPhase = "idle" | "auto" | "teleop";

/** What the tab shows of another robot. Its pose is in the FTC log frame, like RobotSimView's. */
export interface OtherRobot {
  name: string;
  alliance: Alliance;
  pose: [number, number, number];
  /** Balls in it, and how many of them are its own NECTAR. */
  holding: number;
  nectar: number;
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
  /** How much it wants a NECTAR in the last minute, in POLLEN. */
  nectar: number;
  /** How often an opponent comes over to block you after emptying its robot. */
  defends: number;
};
/** Tuned so two of them together TIP their HIVE about 3, 5 and 9 times in a match (npm run test:match). */
const SKILLS: Record<BotSkill, Skill> = {
  easy: {
    speed: 0.62,
    accel: 1.1,
    speedError: 0.065,
    aimError: 4.5 * DEG,
    think: 2.8,
    ready: 2.6,
    gap: 1.4,
    take: 0.7,
    nectar: 1,
    defends: 0
  },
  medium: {
    speed: 0.95,
    accel: 1.8,
    speedError: 0.042,
    aimError: 2.8 * DEG,
    think: 1.6,
    ready: 1.5,
    gap: 0.9,
    take: 0.4,
    nectar: 3,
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
    nectar: 6,
    defends: 0.25
  }
};

const NAMES = { partner: "Brie Mode", opponents: ["Gouda Grief", "Feta Late"] };

/** The other robots a plan puts on the field. `me` is your alliance. */
export function crewOf(me: Alliance, { count, skill, crew }: BotPlan): BotPlayer[] {
  if (crew !== undefined) return crew;
  const other: Alliance = me === "red" ? "blue" : "red";
  const partner = { name: NAMES.partner, alliance: me, skill };
  const opponents = NAMES.opponents.map((name) => ({ name, alliance: other, skill }));
  return [
    ...(count === "partner" || count === "all" ? [partner] : []),
    ...(count === "opponents" || count === "all" ? opponents : [])
  ];
}

type Job =
  | { kind: "wait" }
  | { kind: "ball"; ball: FieldPiece }
  | { kind: "flower"; site: number }
  /** Drops its NECTAR into a FLOWER, from the top. */
  | { kind: "place"; site: number }
  | { kind: "shoot"; cell: HiveCell; mouth: Vector3 }
  | { kind: "block" }
  | { kind: "park" };

export interface Bot {
  name: string;
  alliance: Alliance;
  /** 0 = stands where your robot would, 1 = beside it. */
  slot: number;
  skill: Skill;
  x: number;
  y: number;
  heading: number;
  vx: number;
  vy: number;
  omega: number;
  /** POLLEN and NECTAR in it. */
  held: number;
  nectar: number;
  job: Job;
  way: Spot[];
  face: number;
  /** Times (s): when it thinks again, may shoot or take a ball again, and has had enough of a job. */
  thinkAt: number;
  busyUntil: number;
  giveUpAt: number;
  /** At its shooting spot: when it is ready to fire (null = not there yet). */
  readyAt: number | null;
  /** The nearest it has come to where its job is (m), and when: no nearer for a while means stuck. */
  mark: { job: Job; far: number; t: number };
  /** What didn't work out: leave it alone until then. */
  avoid: { x: number; y: number; until: number }[];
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

  constructor(
    me: Alliance,
    plan: BotPlan,
    private world: TeleopWorld,
    private random: Random,
    private shoot: (alliance: Alliance, position: Vector3, velocity: Vector3) => void
  ) {
    for (const { name, alliance, skill } of crewOf(me, plan)) {
      // Your robot has the first spot on your side
      const slot = this.list.filter((b) => b.alliance === alliance).length + (alliance === me ? 1 : 0);
      this.list.push({ name, alliance, slot, skill: SKILLS[skill], ...this.fresh(alliance, slot) });
    }
    if (this.list.length > 0) aimSpeed(1);
  }

  /** On its start spot, loaded: against its own wall, clear of the FLOWER and the LOADING ZONE. */
  private fresh(alliance: Alliance, slot: number): Omit<Bot, "name" | "alliance" | "slot" | "skill"> {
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
      nectar: 0,
      job: { kind: "wait" },
      way: [],
      face: side < 0 ? 0 : Math.PI,
      thinkAt: 0,
      busyUntil: 0,
      giveUpAt: Infinity,
      readyAt: null,
      mark: { job: { kind: "wait" }, far: 0, t: this.now },
      avoid: []
    };
  }

  newMatch() {
    for (const bot of this.list) Object.assign(bot, this.fresh(bot.alliance, bot.slot));
  }

  setPhase(phase: BotPhase, left: number) {
    if (phase !== this.phase)
      for (const bot of this.list) {
        // Nobody reacts in the same instant
        bot.thinkAt = this.now + this.random.next() * (phase === "auto" ? 0.2 : bot.skill.think);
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
      holding: b.held + b.nectar,
      nectar: b.nectar
    }));
  }

  /** Their frames, for the balls to bounce off. With room for more, the front lets balls in. */
  bodies(): PhysicsRobot[] {
    return this.list.map((b) => {
      const front = b.held + b.nectar < CARRIES && this.phase !== "idle" ? 5.5 : 8;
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
    if (this.isStuck(bot)) {
      this.giveUp(bot);
      const turn = this.random.next() * 2 * Math.PI;
      const back = 0.4;
      bot.way = [[clamp(bot.x + back * Math.cos(turn), NEAREST), clamp(bot.y + back * Math.sin(turn), NEAREST)]];
      bot.thinkAt = this.now + 0.7;
      return;
    }
    const zone = this.parkSpot(bot);
    const home = Math.hypot(zone[0] - bot.x, zone[1] - bot.y) / bot.skill.speed + 2.2;
    if (this.left() < home) this.set(bot, { kind: "park" });
    else {
      if (this.now > bot.giveUpAt) this.giveUp(bot);
      if (bot.job.kind === "wait" || !this.stillGood(bot)) this.choose(bot, driver);
    }
    this.plan(bot, driver);
  }

  /** Against somebody, or on the way to something that can't be reached. Standing where the job is done isn't stuck. */
  private isStuck(bot: Bot): boolean {
    const end = bot.way[bot.way.length - 1];
    const far = end === undefined ? 0 : Math.hypot(end[0] - bot.x, end[1] - bot.y);
    // A new spot for the same job (the CELL's other side, a block that moves along) may be further away
    const moved = far > bot.mark.far + 0.3;
    if (bot.job !== bot.mark.job || moved || far < bot.mark.far - 0.03 || far < 0.06) {
      bot.mark = { job: bot.job, far, t: this.now };
      return false;
    }
    return this.now - bot.mark.t > 1.8 && bot.job.kind !== "park";
  }

  /** Leaves the job, and a ball or FLOWER it couldn't get to for a good while. */
  private giveUp(bot: Bot) {
    const { job } = bot;
    bot.avoid = bot.avoid.filter((a) => a.until > this.now);
    if (job.kind === "ball") bot.avoid.push({ x: job.ball.x, y: job.ball.y, until: this.now + 25 });
    if (job.kind === "flower") {
      const { x, y } = FLOWER_SITES[job.site];
      bot.avoid.push({ x, y, until: this.now + 8 });
    }
    bot.job = { kind: "wait" };
  }

  private set(bot: Bot, job: Job, seconds = 12) {
    if (job.kind === "park" && bot.job.kind === "park") return;
    bot.job = job;
    bot.giveUpAt = this.now + seconds;
  }

  private stillGood(bot: Bot): boolean {
    const { job } = bot;
    const room = bot.held + bot.nectar < CARRIES;
    if (job.kind === "ball") return room && this.world.free.includes(job.ball) && this.lies(job.ball, bot);
    if (job.kind === "flower") return room && this.world.flowers[job.site][0] === "pollen";
    if (job.kind === "place") return bot.nectar > 0;
    if (job.kind === "shoot") return bot.held > 0 && this.world.upCell(bot.alliance) === job.cell;
    return true;
  }

  /** On the tiles and nearly still, and a robot's to take: POLLEN always, its own NECTAR once FLOWERs are open. */
  private lies(ball: FieldPiece, bot: Bot): boolean {
    if (ball.nectar !== undefined && (ball.nectar !== bot.alliance || !this.flowersOpen())) return false;
    return ball.z < pieceRadius(ball) + 0.05 && Math.hypot(ball.vx, ball.vy) < 0.6;
  }

  /** NECTAR may go into FLOWERs in the last minute (G410). */
  private flowersOpen(): boolean {
    return this.phase === "teleop" && this.left() < 60;
  }

  /** What a NECTAR on top of this FLOWER would change in the score, for both sides together. */
  private worth(site: number, alliance: Alliance): number {
    const stack = this.world.flowers[site];
    // A POLLEN at the bottom sits under the middle ring: it doesn't count
    const inside = stack.length - (stack[0] === "pollen" ? 1 : 0);
    const nectar = stack.filter((b): b is Alliance => b !== "pollen");
    const owner = nectar[nectar.length - 1];
    const take = owner === alliance ? POINTS.flower : (inside + 1) * POINTS.flower;
    const deny = owner !== undefined && owner !== alliance ? inside * POINTS.flower : 0;
    return take + deny + (nectar.length === 0 ? POINTS.bottomNectar : 0);
  }

  /** The best FLOWER to put a NECTAR in, near enough to be worth it. */
  private goPlace(bot: Bot) {
    let best = -Infinity;
    let site = 0;
    FLOWER_SITES.forEach((spot, i) => {
      const full = this.world.flowers[i].length >= 6;
      const far = Math.hypot(spot.x - bot.x, spot.y - bot.y);
      const value = full ? -100 : this.worth(i, bot.alliance) - 3 * far;
      if (value > best) [best, site] = [value, i];
    });
    this.set(bot, { kind: "place", site }, 12);
  }

  private choose(bot: Bot, driver: Driver) {
    // Opponents come over to block you now and then, for less than a pin's 3 seconds
    if (
      this.phase === "teleop" &&
      bot.alliance !== driver.alliance &&
      bot.job.kind === "shoot" &&
      bot.held === 0 &&
      this.random.next() < bot.skill.defends
    ) {
      this.set(bot, { kind: "block" }, 5);
      return;
    }
    if (bot.nectar > 0) return this.goPlace(bot);
    if (bot.held >= CARRIES || (bot.held > 0 && this.left() < 16)) return this.goShoot(bot);
    const side = bot.alliance === "red" ? -1 : 1;
    const allowed = (x: number, y: number) =>
      (this.phase !== "auto" || x * side > 0.25) &&
      !bot.avoid.some((a) => this.now < a.until && Math.hypot(x - a.x, y - a.y) < 0.15);
    let best: { cost: number; job: Job } | null = null;
    const offer = (cost: number, job: Job) => {
      const c = cost * (0.85 + 0.3 * this.random.next());
      if (best === null || c < best.cost) best = { cost: c, job };
    };
    const need = CARRIES - bot.held;
    const claimed = this.list.filter((b) => b !== bot).map((b) => b.job);
    for (const ball of this.world.free) {
      if (!this.lies(ball, bot) || !allowed(ball.x, ball.y)) continue;
      if (claimed.some((job) => job.kind === "ball" && job.ball === ball)) continue;
      const near = this.world.free.filter(
        (b) => b !== ball && this.lies(b, bot) && Math.hypot(b.x - ball.x, b.y - ball.y) < 0.35
      );
      // One NECTAR in the right FLOWER is worth more than a load of POLLEN
      const gain = ball.nectar !== undefined ? bot.skill.nectar : Math.min(need, 1 + near.length);
      offer((Math.hypot(ball.x - bot.x, ball.y - bot.y) + 0.35) / gain, { kind: "ball", ball });
    }
    FLOWER_SITES.forEach((spot, site) => {
      // As many as come out before a NECTAR blocks the opening
      const stack = this.world.flowers[site];
      const stop = stack.findIndex((b) => b !== "pollen");
      const balls = stop < 0 ? stack.length : stop;
      const [x, y] = [spot.x + spot.outward[0] * 0.35, spot.y + spot.outward[1] * 0.35];
      if (
        balls === 0 ||
        !allowed(x, y) ||
        !allowed(spot.x, spot.y) ||
        claimed.some((job) => job.kind === "flower" && job.site === site)
      )
        return;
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
    } else if (job.kind === "flower" || job.kind === "place") {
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
    if (job.kind !== "shoot" && job.kind !== "place") bot.readyAt = null;
    if (this.now < bot.busyUntil) return;
    const end = bot.way[bot.way.length - 1];
    const there = end !== undefined && Math.hypot(end[0] - bot.x, end[1] - bot.y) < 0.06;
    const facing = Math.abs(wrap(bot.face - bot.heading)) < 3 * DEG;
    if (job.kind === "place" && there && facing && bot.nectar > 0) {
      bot.readyAt ??= this.now + 0.5 + bot.skill.ready;
      if (this.now < bot.readyAt) return;
      bot.readyAt = null;
      if (this.world.addToFlower(job.site, bot.alliance)) bot.nectar--;
      else this.goPlace(bot);
      if (bot.nectar === 0) bot.job = { kind: "wait" };
    } else if (
      job.kind === "flower" &&
      there &&
      facing &&
      bot.held + bot.nectar < CARRIES &&
      this.world.takeFromFlower(job.site)
    ) {
      bot.held++;
      bot.busyUntil = this.now + Math.max(0.3, bot.skill.take);
    } else if (job.kind === "shoot" && there && facing && bot.held > 0) {
      const swinging = Math.abs(this.world.hive(bot.alliance).angle) < 28 * DEG;
      if (swinging || Math.hypot(bot.vx, bot.vy) > 0.15) return;
      bot.readyAt ??= this.now + bot.skill.ready * (0.7 + 0.6 * this.random.next());
      if (this.now < bot.readyAt) return;
      this.launch(bot, job.mouth);
      bot.busyUntil = this.now + bot.skill.gap * (0.8 + 0.4 * this.random.next());
      // Off to the next thing once it is empty
      if (bot.held === 0) {
        bot.readyAt = null;
        bot.thinkAt = this.now + bot.skill.think * (0.5 + this.random.next());
        this.choose(bot, driver);
      }
    }
  }

  private launch(bot: Bot, mouth: Vector3) {
    bot.held--;
    const aim = Math.atan2(mouth[1] - bot.y, mouth[0] - bot.x) + this.random.gaussian(0, bot.skill.aimError);
    const from: Vector3 = [bot.x + 0.08 * Math.cos(aim), bot.y + 0.08 * Math.sin(aim), SHOT_HEIGHT];
    const far = Math.hypot(mouth[0] - from[0], mouth[1] - from[1]);
    const speed = aimSpeed(far) * (1 + this.random.gaussian(0, bot.skill.speedError));
    const level = speed * Math.cos(SHOT_ANGLE);
    this.shoot(bot.alliance, from, [level * Math.cos(aim), level * Math.sin(aim), speed * Math.sin(SHOT_ANGLE)]);
  }

  private takeBalls(bot: Bot) {
    const full = bot.held + bot.nectar >= CARRIES;
    if (this.phase === "idle" || full || this.now < bot.busyUntil) return;
    if (bot.job.kind === "shoot" || bot.job.kind === "place") return;
    const c = Math.cos(bot.heading);
    const s = Math.sin(bot.heading);
    const at = this.world.free.findIndex((p) => {
      if (p.z > pieceRadius(p) + 0.05) return false;
      if (p.nectar !== undefined && (p.nectar !== bot.alliance || !this.flowersOpen())) return false;
      const ahead = (p.x - bot.x) * c + (p.y - bot.y) * s;
      const left = -(p.x - bot.x) * s + (p.y - bot.y) * c;
      return ahead > 5 * IN && ahead < 9.6 * IN && Math.abs(left) < 7 * IN;
    });
    if (at < 0) return;
    const [ball] = this.world.free.splice(at, 1);
    if (ball.nectar === undefined) bot.held++;
    else {
      bot.nectar++;
      bot.job = { kind: "wait" };
      bot.thinkAt = this.now;
    }
    bot.busyUntil = this.now + bot.skill.take;
  }

  private drive(bot: Bot, dt: number) {
    const { speed, accel } = bot.skill;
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
