// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The BIOBUZZ field's moving parts: the same world the robot repo's auto sim runs
 * (BioBuzz-2026 `sim/BioBuzzField` + `BioBuzzSim`), in the CheeseSim sim frame (see GamePresets).
 *
 * - Two HIVE bars that tip about their pivots. The torque model is a straight port: each bar has its own weight,
 *   damping and a hard stop at 30 deg, and the POLLEN / NECTAR resting in its CELLs weigh it down. A tip finishes
 *   when the bar settles on the other stop.
 * - Four POLLEN in each FLOWER, four along each GARDEN, three NECTAR in each alliance's up CELL.
 *
 * Everything here is pure (no DOM, no log), so `npm run test:sim` can check it. Lengths are metres in the sim frame;
 * the bar's own physics runs in inches and pounds like the Java it comes from.
 */

import { Alliance, BIOBUZZ, HiveCell, hiveSolids, simToLogTranslation } from "./GamePresets";
import { FieldPiece, NECTAR_RADIUS, POLLEN_RADIUS, PhysicsRobot, SolidBox, stepPieces } from "./PiecePhysics";
import { GAME_PIECES } from "./RobotConstants";

const IN = 0.0254;
const DEG = Math.PI / 180;

// HIVE bar (BioBuzzField): inches, pounds, seconds
const HIVE_TILT = 30 * DEG;
const HIVE_PIVOT_HEIGHT_IN = 43.95;
const HIVE_PIVOT_X_IN = 12.75;
const BAR_MASS = 3.0;
const BAR_COM_ABOVE_PIVOT = 2.7;
const BAR_INERTIA = 2600.0;
const BAR_DAMPING_PER_SECOND = 1.2;
const STOP_RESTITUTION = 0.1;
const INTEGRATION_STEP = 0.002;
const GRAVITY_IN = 386.09;
const GRAMS_PER_POUND = 453.592;
/** Piece masses come from RobotConstants.ts (GAME_PIECES): weigh real pieces and put the numbers there. */
const POLLEN_GRAMS = GAME_PIECES.pollen.massGrams;
const NECTAR_GRAMS = GAME_PIECES.nectar.massGrams;
const POLLEN_LB = POLLEN_GRAMS / GRAMS_PER_POUND;
const NECTAR_LB = NECTAR_GRAMS / GRAMS_PER_POUND;
const CELL_NEAR_IN = 9.644;
const CELL_MOUTH_IN = 21.394;
/** A ball rolling down the tray: (5/7) g sin(tilt) for a solid ball, a little rolling drag, and it only starts past this tilt. */
const ROLL_FACTOR = 5 / 7;
const ROLL_DRAG_PER_SECOND = 0.6;
const SLIDE_MIN_TILT = 2 * DEG;
/** A scored ball glides from the mouth to its spot in the tray in this long (s). */
const ARRIVE_TIME = 0.35;
/** The fixed solids pieces collide with (the frame's base bars, the FLOWER feet), from the robot repo's BioBuzzField.world(). */
const SOLIDS: SolidBox[] = BIOBUZZ.obstacles.map((o) => ({
  minX: o.minX,
  maxX: o.maxX,
  minY: o.minY,
  maxY: o.maxY,
  height: o.height ?? 22 * IN
}));
const CELL_FLOOR_OFFSET_IN = -1.47;
const CELL_HALF_WIDTH_IN = 10.07;
/** The competition rule: a CELL holding at least this much tips its HIVE (G-rule, 186 g). */
export const TIP_GRAMS = 186;

// FLOWERs (BioBuzzField)
const FIELD_HALF_IN = 72;
const FLOWER_ALONG_IN = 23.392;
export const FLOWER_FROM_WALL_IN = 2.629;
export const FLOWER_FOOT_ALONG_IN = 5.951;
export const FLOWER_FOOT_DEEP_IN = 5.013;
/** How far in front of a FLOWER's axis (toward the field) its balls are drawn, to sit right in the tubes. */
const FLOWER_DRAWN_OUT_IN = 1.5;

export type PieceKind = "pollen" | "nectar";

interface CellPiece {
  kind: PieceKind;
  cell: HiveCell;
  col: number;
  row: number;
  layer: number;
  /** Sideways offset in the tray (inches), for the staged NECTAR whose spacing is wider than the grid's. */
  xIn?: number;
  /** How far it has rolled from its spot toward the mouth (inches) and how fast (in/s). */
  slide: number;
  slideV: number;
  /** A ball that was just scored is still gliding in from where it crossed the mouth (sim frame, m). */
  from?: [number, number, number];
  age: number;
}

export interface Hive {
  alliance: Alliance;
  /** Pivot x in the sim frame (m). */
  pivotX: number;
  /** Radians, positive with the far (rear) side up. */
  angle: number;
  omega: number;
  /** Which stop it last settled on: 1 far side up, -1 audience side up. */
  side: number;
  /** Finished tips. */
  tips: number;
  pieces: CellPiece[];
}

/** A POLLEN, or a NECTAR of this alliance. */
export type FlowerBall = "pollen" | Alliance;
const fullFlowers = (): FlowerBall[][] => FLOWER_SITES.map(() => Array<FlowerBall>(4).fill("pollen"));
/** A FLOWER's lower ring, and its top ring (in above the tiles, manual Figure 9-12). */
const FLOWER_BOTTOM_IN = 0.43;
export const FLOWER_TOP_IN = 21.5;
const flowerRadiusIn = (ball: FlowerBall) =>
  (ball === "pollen" ? GAME_PIECES.pollen.diameterIn : GAME_PIECES.nectar.diameterIn) / 2;

export interface FlowerSite {
  x: number;
  y: number;
  /** Unit vector from the FLOWER out into the field. */
  outward: [number, number];
}

/** The four FLOWER axes in the sim frame (same order as the robot repo's FLOWER_NAMES), with their outward directions. */
export const FLOWER_SITES: FlowerSite[] = [
  [-(FIELD_HALF_IN - FLOWER_FROM_WALL_IN), -FLOWER_ALONG_IN],
  [-FLOWER_ALONG_IN, FIELD_HALF_IN - FLOWER_FROM_WALL_IN],
  [FIELD_HALF_IN - FLOWER_FROM_WALL_IN, FLOWER_ALONG_IN],
  [FLOWER_ALONG_IN, -(FIELD_HALF_IN - FLOWER_FROM_WALL_IN)]
].map(([x, y]) => ({
  x: x * IN,
  y: y * IN,
  outward: (Math.abs(x) > Math.abs(y) ? [-Math.sign(x), 0] : [0, -Math.sign(y)]) as [number, number]
}));

/** POLLEN pile up against the closed inner end of the tray, one ball diameter (plus a little) apart. */
const SLOT_PITCH_IN = 3.0;
const NECTAR_PITCH_IN = 3.8;
const SLOT_COLS = Math.floor((CELL_HALF_WIDTH_IN * 2) / SLOT_PITCH_IN);
const SLOT_ROWS = Math.floor((21.394 - CELL_NEAR_IN) / SLOT_PITCH_IN);
/** Columns in the order a CELL fills: the middle first. */
const COL_ORDER = [2, 3, 1, 4, 0, 5].filter((c) => c < SLOT_COLS);
/** The same for NECTAR, which are further apart (0 to 2 are the staged ones). */
const NECTAR_COLS = [1, 0, 2, -1, 3];

function makeHive(alliance: Alliance): Hive {
  // Red starts with its audience CELL up (angle < 0), blue with its far CELL up (angle > 0): the match's start
  const angle = alliance === "red" ? -HIVE_TILT : HIVE_TILT;
  return {
    alliance,
    pivotX: (alliance === "red" ? -HIVE_PIVOT_X_IN : HIVE_PIVOT_X_IN) * IN,
    angle,
    omega: 0,
    side: angle > 0 ? 1 : -1,
    tips: 0,
    pieces: []
  };
}

/** Position of a piece resting in a CELL, in the bar frame (inches): along the bar from the pivot, and above its floor. */
function slotInches(piece: CellPiece): { x: number; along: number; across: number } {
  const radius = piece.kind === "nectar" ? 1.8 : 1.4;
  const side = piece.cell === "rear" ? 1 : -1;
  return {
    x: piece.xIn ?? (piece.col - (SLOT_COLS - 1) / 2) * SLOT_PITCH_IN,
    along: side * (CELL_NEAR_IN + radius + 0.2 + piece.row * SLOT_PITCH_IN + piece.slide),
    across: CELL_FLOOR_OFFSET_IN + radius + 0.2 + piece.layer * SLOT_PITCH_IN
  };
}

/** True once a scored ball has finished gliding into the tray (its weight counts on the bar from then). */
function settled(piece: CellPiece): boolean {
  return piece.from === undefined || piece.age >= ARRIVE_TIME;
}

/** A piece's centre in the sim frame (m) given the bar's angle. */
function pieceField(hive: Hive, piece: CellPiece): [number, number, number] {
  const slot = slotInches(piece);
  const c = Math.cos(hive.angle);
  const s = Math.sin(hive.angle);
  const at: [number, number, number] = [
    hive.pivotX + slot.x * IN,
    (slot.along * c - slot.across * s) * IN,
    (HIVE_PIVOT_HEIGHT_IN + slot.along * s + slot.across * c) * IN
  ];
  if (settled(piece)) return at;
  // Still gliding in from the mouth: speeding up as it goes, like a ball dropping down the slope
  const u = Math.pow(piece.age / ARRIVE_TIME, 1.6);
  const from = piece.from as [number, number, number];
  return [from[0] + (at[0] - from[0]) * u, from[1] + (at[1] - from[1]) * u, from[2] + (at[2] - from[2]) * u];
}

export class TeleopWorld {
  hives: Hive[] = [makeHive("red"), makeHive("blue")];
  /** Every loose piece on the field (resting, rolling or in the air): the GARDEN's POLLEN, missed shots, what fell out of a CELL. */
  free: FieldPiece[] = [];
  /** What is in each FLOWER, bottom to top (index into FLOWER_SITES). */
  flowers: FlowerBall[][] = fullFlowers();
  /** How far above its resting place each FLOWER's stack still is (in) after losing a ball, and how fast it falls (in/s). */
  private falling = FLOWER_SITES.map(() => ({ drop: 0, v: 0 }));
  /** Small deterministic scatter for balls tumbling out of a CELL (so a run is repeatable). */
  private seed = 12345;

  private random(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  constructor() {
    this.reset();
  }

  /** Stages the match: bars at their starting tilt, FLOWERs and GARDENs full, three NECTAR in each up CELL. */
  reset() {
    this.hives = [makeHive("red"), makeHive("blue")];
    this.flowers = fullFlowers();
    this.falling = FLOWER_SITES.map(() => ({ drop: 0, v: 0 }));
    this.seed = 12345;
    this.free = [];
    // Four POLLEN along each alliance's GARDEN, in the corner (red audience-left, blue rear-right)
    for (let i = 0; i < 4; i++) {
      const x = (-FIELD_HALF_IN + 1.4 + i * 2.8) * IN;
      const y = (-FIELD_HALF_IN + 1.4) * IN;
      this.addFloorPiece(x, y);
      this.addFloorPiece(-x, -y);
    }
    for (const hive of this.hives) {
      const cell = this.upCellOf(hive);
      // Three NECTAR side by side against the closed end; POLLEN then pile up behind them
      for (let i = 0; i < 3; i++) {
        hive.pieces.push({
          kind: "nectar",
          cell,
          col: i,
          row: 0,
          layer: 0,
          xIn: (i - 1) * NECTAR_PITCH_IN,
          slide: 0,
          slideV: 0,
          age: 0
        });
      }
    }
  }

  /**
   * Makes a freshly staged field look played on: FLOWERs partly picked, POLLEN in the raised CELLs and all over the tiles, the
   * staged NECTAR on the floor once a HIVE has tipped. No ball is added or lost.
   */
  playedOn(share: number, seed: number) {
    this.seed = (seed * 2654435761) >>> 0;
    this.random();
    let loose = 0;
    this.flowers = this.flowers.map((stack) => stack.filter(() => this.random() > share || (loose++, false)));
    this.free = this.free.filter(() => this.random() > share || (loose++, false));
    const nectar: Alliance[] = [];
    for (const hive of this.hives) {
      if (share > 0.5) {
        nectar.push(...hive.pieces.map(() => hive.alliance));
        hive.pieces = [];
      }
      // Not enough to tip it: 5 POLLEN do that beside the 3 NECTAR, 8 without
      const most = Math.min(loose, Math.floor(this.random() * (share > 0.5 ? 7 : 3)));
      for (let i = 0; i < most; i++) if (this.addToCell(hive.alliance, this.upCellOf(hive))) loose--;
    }
    for (let i = 0; i < loose; i++) this.free.push({ ...this.openSpot(), z: POLLEN_RADIUS, vx: 0, vy: 0, vz: 0 });
    for (const alliance of nectar)
      this.free.push({ ...this.openSpot(), z: NECTAR_RADIUS, vx: 0, vy: 0, vz: 0, nectar: alliance });
  }

  /** Somewhere on the tiles, clear of the HIVE frame, the FLOWERs, other balls, and the walls where robots start. */
  private openSpot(): { x: number; y: number } {
    for (let tries = 0; ; tries++) {
      const x = (this.random() - 0.5) * 2 * (FIELD_HALF_IN - 4) * IN;
      const y = (this.random() - 0.5) * 2 * (FIELD_HALF_IN - 4) * IN;
      const clear =
        !BIOBUZZ.obstacles.some((o) => x > o.minX - 0.1 && x < o.maxX + 0.1 && y > o.minY - 0.1 && y < o.maxY + 0.1) &&
        !FLOWER_SITES.some((s) => Math.hypot(s.x - x, s.y - y) < 0.2) &&
        !(Math.abs(x) > (FIELD_HALF_IN - 24) * IN && Math.abs(y) < 26 * IN) &&
        !this.free.some((p) => Math.hypot(p.x - x, p.y - y) < 0.1);
      if (clear || tries > 200) return { x, y };
    }
  }

  /** Puts a POLLEN at rest on the tiles. */
  addFloorPiece(x: number, y: number) {
    this.free.push({ x, y, z: POLLEN_RADIUS, vx: 0, vy: 0, vz: 0 });
  }

  /** Height of each ball's middle in a FLOWER (in): they rest on each other. */
  private flowerHeights(site: number): number[] {
    let bottom = FLOWER_BOTTOM_IN;
    return this.flowers[site].map((ball) => {
      const r = flowerRadiusIn(ball);
      bottom += 2 * r;
      return bottom - r;
    });
  }

  /** Takes the lowest ball out of a FLOWER. Only a POLLEN fits through the opening (G418), so a NECTAR there blocks it. */
  takeFromFlower(site: number): boolean {
    if (this.flowers[site][0] !== "pollen") return false;
    this.flowers[site].shift();
    this.falling[site].drop += GAME_PIECES.pollen.diameterIn;
    return true;
  }

  /** Where the lowest ball of a FLOWER is drawn (sim frame, m). */
  flowerMouth(site: number): [number, number, number] {
    const { x, y, outward } = FLOWER_SITES[site];
    const out = FLOWER_DRAWN_OUT_IN * IN;
    const up = (FLOWER_BOTTOM_IN + GAME_PIECES.pollen.diameterIn / 2) * IN;
    return [x + outward[0] * out, y + outward[1] * out, up];
  }

  /** Drops a ball in at the top. False if the FLOWER is full: it would rest above the top ring. */
  addToFlower(site: number, ball: FlowerBall): boolean {
    const heights = this.flowerHeights(site);
    const last = this.flowers[site].length - 1;
    const top = last < 0 ? FLOWER_BOTTOM_IN : heights[last] + flowerRadiusIn(this.flowers[site][last]);
    if (top >= FLOWER_TOP_IN) return false;
    this.flowers[site].push(ball);
    return true;
  }

  private flowerLog(kind: FlowerBall): [number, number, number][] {
    return FLOWER_SITES.flatMap((at, site) => {
      const heights = this.flowerHeights(site);
      const x = at.x + at.outward[0] * FLOWER_DRAWN_OUT_IN * IN;
      const y = at.y + at.outward[1] * FLOWER_DRAWN_OUT_IN * IN;
      return this.flowers[site].flatMap((ball, k) =>
        ball === kind
          ? [simToLogTranslation<[number, number, number]>([x, y, (heights[k] + this.falling[site].drop) * IN])]
          : []
      );
    });
  }

  /** Takes the oldest POLLEN off the floor until at most this many balls are left on it. */
  tidy(most: number) {
    let extra = this.free.length - most;
    if (extra > 0) this.free = this.free.filter((ball) => ball.nectar !== undefined || extra-- <= 0);
  }

  /** The human player puts a NECTAR down in the LOADING ZONE and rolls it out a little (`spot` 0 to 4: where along it). */
  enterNectar(alliance: Alliance, spot: number) {
    const side = alliance === "red" ? -1 : 1;
    this.free.push({
      x: side * (FIELD_HALF_IN - 6) * IN,
      y: -side * (28 + 4 * (((spot % 5) * 2) % 5)) * IN,
      z: NECTAR_RADIUS + 0.12,
      vx: -side * (0.35 + 0.15 * this.random()),
      vy: 0.15 * (this.random() - 0.5),
      vz: 0,
      nectar: alliance
    });
  }

  /** Loose balls that roll or fly, and scored ones that aren't in their place yet. */
  movingBalls(): number {
    const loose = this.free.filter((p) => p.vx !== 0 || p.vy !== 0 || p.vz !== 0).length;
    return loose + this.hives.reduce((n, hive) => n + hive.pieces.filter((p) => !settled(p)).length, 0);
  }

  hive(alliance: Alliance): Hive {
    return this.hives[alliance === "red" ? 0 : 1];
  }

  private upCellOf(hive: Hive): HiveCell {
    return hive.angle > 0 ? "rear" : "audience";
  }

  /** Both bars' angles right now (rad, + raises the rear CELL): a shot flies against the HIVEs where they really are. */
  hiveAngles(): { red: number; blue: number } {
    return { red: this.hive("red").angle, blue: this.hive("blue").angle };
  }

  /** The CELL of an alliance's HIVE that faces up (the one to shoot at). */
  upCell(alliance: Alliance): HiveCell {
    return this.upCellOf(this.hive(alliance));
  }

  /** What rests in one CELL (grams, POLLEN count, NECTAR count). */
  cellLoad(alliance: Alliance, cell: HiveCell): { grams: number; pollen: number; nectar: number } {
    let pollen = 0;
    let nectar = 0;
    for (const piece of this.hive(alliance).pieces) {
      if (piece.cell !== cell) continue;
      if (piece.kind === "pollen") pollen++;
      else nectar++;
    }
    return { grams: pollen * POLLEN_GRAMS + nectar * NECTAR_GRAMS, pollen, nectar };
  }

  /**
   * Drops a scored piece into a CELL (the next free spot, middle first). Returns false if the CELL is full.
   * With `from` (where it crossed the mouth, sim frame m) the ball glides in instead of appearing in place.
   */
  addToCell(alliance: Alliance, cell: HiveCell, kind: PieceKind = "pollen", from?: [number, number, number]): boolean {
    const hive = this.hive(alliance);
    const inCell = hive.pieces.filter((p) => p.cell === cell);
    const taken = new Set(inCell.map((p) => p.layer * 1000 + p.row * 10 + p.col));
    // A row holding NECTAR (wider than the grid) is not shared with POLLEN, and the other way around
    const otherRows = new Set(inCell.filter((p) => p.kind !== kind).map((p) => p.layer * 100 + p.row));
    for (let layer = 0; layer < 3; layer++) {
      for (let row = 0; row < SLOT_ROWS; row++) {
        if (otherRows.has(layer * 100 + row)) continue;
        for (const col of kind === "nectar" ? NECTAR_COLS : COL_ORDER) {
          if (taken.has(layer * 1000 + row * 10 + col)) continue;
          const xIn = kind === "nectar" ? (col - 1) * NECTAR_PITCH_IN : undefined;
          hive.pieces.push({ kind, cell, col, row, layer, xIn, slide: 0, slideV: 0, from, age: 0 });
          return true;
        }
      }
    }
    return false;
  }

  /** Advances both HIVE bars and every loose piece by `dt` seconds. The robot's body pushes pieces around. */
  update(dt: number, bodies: PhysicsRobot[] = []) {
    if (dt <= 0) return;
    for (const stack of this.falling) {
      if (stack.drop === 0) continue;
      stack.v += GRAVITY_IN * dt;
      stack.drop = Math.max(0, stack.drop - stack.v * dt);
      if (stack.drop === 0) stack.v = 0;
    }
    for (const hive of this.hives) {
      this.updateHive(hive, dt);
      this.rollPieces(hive, dt);
    }
    stepPieces(
      this.free,
      dt,
      { x: FIELD_HALF_IN * IN, y: FIELD_HALF_IN * IN },
      SOLIDS,
      bodies,
      hiveSolids(this.hiveAngles())
    );
  }

  /**
   * Pieces in the CELL that tipped down roll toward its open mouth and fall out onto the tiles; in the CELL that is up they
   * stay against the closed end (and roll back there if the bar swings the other way before they get out).
   */
  private rollPieces(hive: Hive, dt: number) {
    const tilt = Math.abs(hive.angle);
    const c = Math.cos(hive.angle);
    const s = Math.sin(hive.angle);
    const keep: CellPiece[] = [];
    for (const piece of hive.pieces) {
      if (!settled(piece)) {
        piece.age += dt;
        keep.push(piece);
        continue;
      }
      const side = piece.cell === "rear" ? 1 : -1;
      // Positive = downhill toward the mouth
      const downhill = -side * hive.angle;
      if (tilt > SLIDE_MIN_TILT || piece.slide > 0) {
        const accel = ROLL_FACTOR * GRAVITY_IN * Math.sin(downhill);
        if (tilt > SLIDE_MIN_TILT) piece.slideV += accel * dt;
        piece.slideV *= Math.max(0, 1 - ROLL_DRAG_PER_SECOND * dt);
        piece.slide += piece.slideV * dt;
        if (piece.slide <= 0) {
          piece.slide = 0;
          piece.slideV = Math.max(0, piece.slideV);
        }
      }
      const radius = piece.kind === "nectar" ? 1.8 : 1.4;
      const slot = slotInches(piece);
      if (Math.abs(slot.along) - radius > CELL_MOUTH_IN) {
        // Out of the mouth: it leaves along the bar, downhill, with the speed it rolled up
        const at = pieceField(hive, piece);
        const speed = piece.slideV * IN;
        this.free.push({
          x: at[0],
          y: at[1],
          z: at[2],
          // Balls don't leave in perfect lanes: they tumble over the tray's edge, so each gets some sideways drift and speed
          vx: (this.random() - 0.5) * 0.6,
          vy: side * c * speed * (0.85 + 0.3 * this.random()),
          vz: side * s * speed,
          nectar: piece.kind === "nectar" ? hive.alliance : undefined
        });
        continue;
      }
      keep.push(piece);
    }
    hive.pieces = keep;
  }

  private updateHive(hive: Hive, dt: number) {
    const steps = Math.max(1, Math.ceil(dt / INTEGRATION_STEP));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      // Sum what rests in the bar's CELLs: mass * y (gravity torque arm) and mass * r^2 (inertia), inches / pounds
      let moment = 0;
      let inertia = 0;
      const c = Math.cos(hive.angle);
      const s = Math.sin(hive.angle);
      for (const piece of hive.pieces) {
        if (!settled(piece)) continue;
        const slot = slotInches(piece);
        const mass = piece.kind === "pollen" ? POLLEN_LB : NECTAR_LB;
        const y = slot.along * c - slot.across * s;
        const z = slot.along * s + slot.across * c;
        moment += mass * y;
        inertia += mass * (y * y + z * z);
      }
      const barTorque = BAR_MASS * GRAVITY_IN * BAR_COM_ABOVE_PIVOT * Math.sin(hive.angle);
      const torque = barTorque - GRAVITY_IN * moment;
      hive.omega += (torque / (BAR_INERTIA + inertia)) * h;
      hive.omega *= Math.max(0, 1 - BAR_DAMPING_PER_SECOND * h);
      hive.angle += hive.omega * h;
      if (Math.abs(hive.angle) > HIVE_TILT) {
        hive.angle = Math.sign(hive.angle) * HIVE_TILT;
        // The stop: bounce back a little (never off it while the torque holds it there)
        hive.omega = Math.sign(hive.angle) * hive.omega > 0 ? -STOP_RESTITUTION * hive.omega : hive.omega;
      }
    }
    const side = hive.angle > 0 ? 1 : -1;
    if (Math.abs(hive.angle) >= HIVE_TILT - 1e-6 && side !== hive.side && Math.abs(hive.omega) < 0.05) {
      hive.side = side;
      hive.tips++;
    }
  }

  // -------------------------------------------------------------------------------------------
  // What the 3D views draw (all in the sim frame unless named "log")
  // -------------------------------------------------------------------------------------------

  /** Every POLLEN on the field: floor, FLOWER stacks, resting in CELLs. In the FTC log frame. */
  pollenLog(): [number, number, number][] {
    const out: [number, number, number][] = [];
    for (const piece of this.free)
      if (piece.nectar === undefined) out.push(simToLogTranslation([piece.x, piece.y, piece.z]));
    out.push(...this.flowerLog("pollen"));
    for (const hive of this.hives) {
      for (const piece of hive.pieces) {
        if (piece.kind === "pollen") out.push(simToLogTranslation(pieceField(hive, piece)));
      }
    }
    return out;
  }

  /** NECTAR in an alliance's CELLs, in the FTC log frame. */
  nectarLog(alliance: Alliance): [number, number, number][] {
    const hive = this.hive(alliance);
    const out = hive.pieces.filter((p) => p.kind === "nectar").map((p) => simToLogTranslation(pieceField(hive, p)));
    for (const piece of this.free)
      if (piece.nectar === alliance) out.push(simToLogTranslation([piece.x, piece.y, piece.z]));
    out.push(...this.flowerLog(alliance));
    return out;
  }

  /** A HIVE bar's pose for the 3D field: translation and quaternion (w, x, y, z), in the FTC log frame. */
  hivePose(alliance: Alliance): {
    translation: [number, number, number];
    quaternion: [number, number, number, number];
  } {
    const hive = this.hive(alliance);
    const translation = simToLogTranslation<[number, number, number]>([hive.pivotX, 0, HIVE_PIVOT_HEIGHT_IN * IN]);
    // Pitch about the log y axis (= the sim x axis) tips the bar; positive angle raises the far side
    const half = hive.angle / 2;
    return { translation, quaternion: [Math.cos(half), 0, Math.sin(half), 0] };
  }
}
