// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Game piece flight + contact physics for FTC fields.
 *
 * Model summary (all SI units, field frame: +X/+Y on the floor, +Z up, origin at field center):
 *  - Gravity
 *  - Quadratic air drag on the velocity relative to the air
 *  - Magnus lift from spin, using a saturating lift-coefficient curve in the spin parameter S = r|w|/|v|
 *  - Exponential spin decay from air torque
 *  - Impulse-based contacts with the floor tiles and perimeter walls: coefficient of restitution,
 *    Coulomb friction that couples spin <-> tangential velocity (backspin "checks", topspin "kicks"),
 *    and rolling resistance once the piece is rolling on the tiles
 *  - Fixed-step RK4 integration for the free-flight phase
 */

import { Rotation3d } from "../geometry";
import { FieldSolid, solidContact } from "./FieldSolids";
import { GAME_PIECES, IN } from "./RobotConstants";
import { Vector3, add, addScaled, cross, dot, length, normalize, scale, sub } from "./vector";

export type { Vector3 } from "./vector";

// ---------------------------------------------------------------------------------------------
// Configuration types
// ---------------------------------------------------------------------------------------------

export interface GamePieceProperties {
  /** kg */
  mass: number;
  /** m */
  radius: number;
  /** Drag coefficient Cd (smooth sphere ~0.47, foam/dimpled balls often 0.3-0.6). */
  dragCoefficient: number;
  /** Multiplier on the Magnus lift curve. 1 = textbook sphere; tune to match measured shots. */
  magnusScale: number;
  /** Upper bound on the lift coefficient. */
  maxLiftCoefficient: number;
  /** Moment of inertia factor k in I = k*m*r^2 (2/3 thin hollow shell, 2/5 solid sphere). */
  inertiaFactor: number;
  /** Seconds for spin to decay to 1/e in free flight. */
  spinDecayTimeConstant: number;
  /** Coefficient of restitution against the floor tiles. */
  floorRestitution: number;
  /** Coefficient of restitution against the perimeter walls. */
  wallRestitution: number;
  /** Sliding friction coefficient against field surfaces. */
  frictionCoefficient: number;
  /** Rolling resistance coefficient on the tiles (deceleration = Crr * g). */
  rollingResistance: number;
  /**
   * Fraction of tangential contact velocity returned on impact while gripping (Walton-Braun style
   * spin rebound: a ball landing with backspin "kicks" back a bit instead of dead-stopping the slip).
   * Default 0.2.
   */
  tangentialRestitution?: number;
  /**
   * How fast restitution falls with impact speed, per m/s above the 1 m drop-test speed (4.4 m/s).
   * Plastic shells soften on hard hits and bounce livelier on soft ones. 0 = constant. Default 0.03.
   */
  restitutionSoftening?: number;
  /** Static friction = this x the sliding coefficient (grip before slip). Default 1.2. */
  staticFrictionRatio?: number;
  /** Resistance to spin about the contact normal (a ball spinning flat on the floor slows). Default 0.1. */
  pivotFriction?: number;
}

export interface EnvironmentProperties {
  /** m/s^2 */
  gravity: number;
  /** kg/m^3 */
  airDensity: number;
  /** Steady air velocity, m/s (HVAC drafts etc). */
  wind: Vector3;
}

export interface FieldGeometry {
  /** Half the field length along X, m. */
  halfX: number;
  /** Half the field width along Y, m. */
  halfY: number;
  /** Height of the perimeter wall, m. Pieces above this fly out of the field. */
  wallHeight: number;
  /** Field structures the piece bounces off (the HIVE trays, bar and frame: GamePresets.hiveSolids). None by default. */
  solids?: FieldSolid[];
}

/** A flat rectangular opening: center, outward unit normal, and its two in-face axes + half sizes. */
export interface TargetMouth {
  center: Vector3;
  normal: Vector3;
  u: Vector3;
  v: Vector3;
  halfU: number;
  halfV: number;
}

/**
 * Where the segment a -> b crosses the mouth plane going inward (outside -> inside), as in-face
 * coordinates relative to the mouth center, or null if it does not cross inward.
 */
export function mouthCrossing(
  a: Vector3,
  b: Vector3,
  mouth: TargetMouth
): { u: number; v: number; point: Vector3 } | null {
  const sa = dot(sub(a, mouth.center), mouth.normal);
  const sb = dot(sub(b, mouth.center), mouth.normal);
  if (!(sa > 0 && sb <= 0)) return null;
  const f = sa / (sa - sb);
  const point: Vector3 = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  const d = sub(point, mouth.center);
  return { u: dot(d, mouth.u), v: dot(d, mouth.v), point };
}

// ---------------------------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------------------------

/** Standard FTC field: 12 ft x 12 ft inside the perimeter, origin at center. */
export const FTC_FIELD: FieldGeometry = {
  halfX: 72 * IN,
  halfY: 72 * IN,
  // Verify against the current game manual / your field; perimeter height is configurable.
  wallHeight: 12 * IN
};

/** A POLLEN in flight. Its measured numbers are in RobotConstants.ts (GAME_PIECES); the rest is a thin plastic shell's. */
export const POLLEN_BALL: GamePieceProperties = {
  mass: GAME_PIECES.pollen.massGrams / 1000,
  radius: (GAME_PIECES.pollen.diameterIn / 2) * IN,
  dragCoefficient: GAME_PIECES.pollen.dragCoefficient,
  magnusScale: GAME_PIECES.pollen.magnusScale,
  maxLiftCoefficient: 0.4,
  inertiaFactor: 2 / 3,
  spinDecayTimeConstant: 1.5,
  floorRestitution: GAME_PIECES.pollen.restitution,
  wallRestitution: Math.max(0, GAME_PIECES.pollen.restitution - 0.1),
  frictionCoefficient: 0.4,
  rollingResistance: 0.03
};

/** A NECTAR in flight: the same shell, bigger and heavier. */
export const NECTAR_BALL: GamePieceProperties = {
  ...POLLEN_BALL,
  mass: GAME_PIECES.nectar.massGrams / 1000,
  radius: (GAME_PIECES.nectar.diameterIn / 2) * IN,
  dragCoefficient: GAME_PIECES.nectar.dragCoefficient,
  magnusScale: GAME_PIECES.nectar.magnusScale,
  floorRestitution: GAME_PIECES.nectar.restitution,
  wallRestitution: Math.max(0, GAME_PIECES.nectar.restitution - 0.1)
};

export const DEFAULT_ENVIRONMENT: EnvironmentProperties = {
  gravity: 9.80665,
  airDensity: 1.2,
  wind: [0, 0, 0]
};

// ---------------------------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------------------------

export interface BallState {
  position: Vector3;
  velocity: Vector3;
  /** World-frame angular velocity, rad/s. */
  angularVelocity: Vector3;
  /** Quaternion (w, x, y, z). */
  orientation: Rotation3d;
  time: number;
}

export type ContactSurface = "floor" | "wall+x" | "wall-x" | "wall+y" | "wall-y" | "element";

export interface ContactEvent {
  time: number;
  position: Vector3;
  surface: ContactSurface;
  /** Speed into the surface just before impact, m/s. */
  impactSpeed: number;
  /** True if friction could not stop slip (piece skidded). */
  slipping: boolean;
}

// ---------------------------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------------------------

/** Derivative of the free-flight state (position, velocity, angular velocity). */
interface Derivative {
  dp: Vector3;
  dv: Vector3;
  dw: Vector3;
}

/** Impact speed of a 1 m drop test, the reference for the restitution values (m/s). */
const DROP_TEST_SPEED = Math.sqrt(2 * 9.80665 * 1);

/** Lift coefficient vs spin parameter S = r|w|/|v| (saturating fit to published sphere data). */
export function liftCoefficient(spinParameter: number, magnusScale: number, maxCl: number): number {
  if (spinParameter <= 0) return 0;
  const cl = spinParameter / (2.022 * spinParameter + 0.981);
  return Math.min(maxCl, magnusScale * cl);
}

export class PhysicsEngine {
  constructor(
    public piece: GamePieceProperties = POLLEN_BALL,
    public environment: EnvironmentProperties = DEFAULT_ENVIRONMENT,
    public field: FieldGeometry = FTC_FIELD
  ) {}

  private get area(): number {
    return Math.PI * this.piece.radius * this.piece.radius;
  }

  private get inertia(): number {
    return this.piece.inertiaFactor * this.piece.mass * this.piece.radius * this.piece.radius;
  }

  /** Aerodynamic forces (N) for a given velocity / spin / air velocity. */
  aeroForces(velocity: Vector3, angularVelocity: Vector3, air: Vector3): { drag: Vector3; magnus: Vector3 } {
    const { radius, dragCoefficient, magnusScale, maxLiftCoefficient } = this.piece;
    const rho = this.environment.airDensity;
    const vRel = sub(velocity, air);
    const speed = length(vRel);
    if (speed < 1e-9) return { drag: [0, 0, 0], magnus: [0, 0, 0] };

    const q = 0.5 * rho * this.area * speed * speed; // dynamic pressure * area
    const drag = scale(vRel, (-q * dragCoefficient) / speed);

    let magnus: Vector3 = [0, 0, 0];
    const spin = length(angularVelocity);
    if (spin > 1e-6) {
      const cl = liftCoefficient((radius * spin) / speed, magnusScale, maxLiftCoefficient);
      const dir = normalize(cross(angularVelocity, vRel));
      magnus = scale(dir, q * cl);
    }
    return { drag, magnus };
  }

  private derivative(v: Vector3, w: Vector3, air: Vector3): Derivative {
    const { drag, magnus } = this.aeroForces(v, w, air);
    const invMass = 1 / this.piece.mass;
    const dv: Vector3 = [
      (drag[0] + magnus[0]) * invMass,
      (drag[1] + magnus[1]) * invMass,
      (drag[2] + magnus[2]) * invMass - this.environment.gravity
    ];
    const tau = this.piece.spinDecayTimeConstant;
    const dw = tau > 0 ? scale(w, -1 / tau) : ([0, 0, 0] as Vector3);
    return { dp: v, dv, dw };
  }

  /** One RK4 free-flight step (no contacts). */
  integrateFlight(state: BallState, dt: number, air: Vector3): BallState {
    const { position: p, velocity: v, angularVelocity: w } = state;

    const k1 = this.derivative(v, w, air);
    const v2 = addScaled(v, k1.dv, dt / 2);
    const w2 = addScaled(w, k1.dw, dt / 2);
    const k2 = this.derivative(v2, w2, air);
    const v3 = addScaled(v, k2.dv, dt / 2);
    const w3 = addScaled(w, k2.dw, dt / 2);
    const k3 = this.derivative(v3, w3, air);
    const v4 = addScaled(v, k3.dv, dt);
    const w4 = addScaled(w, k3.dw, dt);
    const k4 = this.derivative(v4, w4, air);

    const combine = (a: Vector3, b: Vector3, c: Vector3, d: Vector3): Vector3 => [
      ((a[0] + 2 * b[0] + 2 * c[0] + d[0]) * dt) / 6,
      ((a[1] + 2 * b[1] + 2 * c[1] + d[1]) * dt) / 6,
      ((a[2] + 2 * b[2] + 2 * c[2] + d[2]) * dt) / 6
    ];

    const newW = add(w, combine(k1.dw, k2.dw, k3.dw, k4.dw));
    return {
      position: add(p, combine(k1.dp, k2.dp, k3.dp, k4.dp)),
      velocity: add(v, combine(k1.dv, k2.dv, k3.dv, k4.dv)),
      angularVelocity: newW,
      orientation: integrateOrientation(state.orientation, w, newW, dt),
      time: state.time + dt
    };
  }

  /**
   * Resolves penetration with the floor and walls using impulses. Mutates and returns the state.
   * Friction couples spin and tangential velocity: with enough friction the contact point stops
   * slipping (rolling), otherwise the piece skids with Coulomb-limited impulse.
   */
  resolveContacts(state: BallState, dt: number, events: ContactEvent[] | null): BallState {
    const r = this.piece.radius;
    const m = this.piece.mass;
    const I = this.inertia;
    const k = this.piece.inertiaFactor;
    const mu = this.piece.frictionCoefficient;
    const g = this.environment.gravity;
    const { halfX, halfY, wallHeight } = this.field;

    const planes: { surface: ContactSurface; normal: Vector3; distance: number; restitution: number }[] = [
      { surface: "floor", normal: [0, 0, 1], distance: state.position[2], restitution: this.piece.floorRestitution }
    ];
    // Walls only exist below the wall top
    if (state.position[2] - r < wallHeight) {
      const e = this.piece.wallRestitution;
      planes.push(
        { surface: "wall+x", normal: [-1, 0, 0], distance: halfX - state.position[0], restitution: e },
        { surface: "wall-x", normal: [1, 0, 0], distance: state.position[0] + halfX, restitution: e },
        { surface: "wall+y", normal: [0, -1, 0], distance: halfY - state.position[1], restitution: e },
        { surface: "wall-y", normal: [0, 1, 0], distance: state.position[1] + halfY, restitution: e }
      );
    }

    // Field structures (HIVE trays, bar, frame): the touching face of each acts as one more plane
    for (const solid of this.field.solids ?? []) {
      const contact = solidContact(solid, state.position, r);
      if (contact === null) continue;
      planes.push({
        surface: "element",
        normal: contact.normal,
        distance: contact.distance,
        restitution: solid.restitution
      });
    }

    const betaT = this.piece.tangentialRestitution ?? 0.2;
    const softening = this.piece.restitutionSoftening ?? 0.03;
    const staticRatio = this.piece.staticFrictionRatio ?? 1.2;
    const pivot = this.piece.pivotFriction ?? 0.1;

    for (const plane of planes) {
      const penetration = r - plane.distance;
      if (penetration <= 0) continue;
      // Ignore walls the piece is already fully past (it left the field over the top)
      if (plane.surface !== "floor" && plane.surface !== "element" && plane.distance < -r) continue;

      const n = plane.normal;
      state.position = addScaled(state.position, n, penetration);

      const vn = dot(state.velocity, n);
      // Velocity-dependent restitution: slow impacts don't bounce (prevents endless micro-bounces),
      // and harder hits lose a little more energy than the drop-test value.
      const restThreshold = 2 * g * dt + 0.05;
      const impactSpeed = -vn;
      const isImpact = impactSpeed > restThreshold;
      const speedFactor = Math.min(1.15, Math.max(0.5, 1 - softening * (impactSpeed - DROP_TEST_SPEED)));
      const e = isImpact ? Math.min(0.98, Math.max(0, plane.restitution * speedFactor)) : 0;
      let normalImpulse = vn < 0 ? -(1 + e) * m * vn : 0;
      // Resting on the floor: gravity's support impulse still provides friction
      if (plane.surface === "floor") normalImpulse = Math.max(normalImpulse, m * g * dt);

      // Tangential slip of the contact point
      const rc = scale(n, -r);
      const vContact = add(state.velocity, cross(state.angularVelocity, rc));
      const vSlip = addScaled(vContact, n, -dot(vContact, n));
      const slipSpeed = length(vSlip);

      // Impulse that would stop the slip (rolling without slipping). On a real impact the grip also
      // returns a share of the tangential velocity (spin rebound); at rest it must not, or it jitters.
      const stickGain = isImpact ? 1 + betaT : 1;
      let tangentImpulse = scale(vSlip, (-stickGain * m) / (1 + 1 / k));
      const stickLimit = mu * staticRatio * normalImpulse;
      const slipping = length(tangentImpulse) > stickLimit;
      if (slipping && slipSpeed > 1e-9) {
        // Skidding: kinetic friction (a little below the static limit)
        tangentImpulse = scale(vSlip, (-mu * normalImpulse) / slipSpeed);
      }

      state.velocity = add(state.velocity, scale(n, vn < 0 ? -(1 + e) * vn : 0));
      state.velocity = addScaled(state.velocity, tangentImpulse, 1 / m);
      state.angularVelocity = addScaled(state.angularVelocity, cross(rc, tangentImpulse), 1 / I);

      // Pivot (spin-about-the-normal) friction: a ball spinning flat on the floor / against a wall slows.
      const spinAlongNormal = dot(state.angularVelocity, n);
      if (Math.abs(spinAlongNormal) > 1e-9) {
        const maxDelta = (pivot * mu * r * normalImpulse) / I;
        const delta = Math.sign(spinAlongNormal) * Math.min(Math.abs(spinAlongNormal), maxDelta);
        state.angularVelocity = addScaled(state.angularVelocity, n, -delta);
      }

      // Rolling resistance on the tiles (only while actually rolling; skids are handled by friction)
      if (plane.surface === "floor" && !isImpact && !slipping) {
        const horiz: Vector3 = [state.velocity[0], state.velocity[1], 0];
        const speed = length(horiz);
        const decel = this.piece.rollingResistance * g * dt;
        if (speed > 1e-9) {
          const newSpeed = Math.max(0, speed - decel);
          const ratio = newSpeed / speed;
          state.velocity = [state.velocity[0] * ratio, state.velocity[1] * ratio, state.velocity[2]];
          // Keep spin consistent with rolling
          state.angularVelocity = [
            state.angularVelocity[0] * ratio,
            state.angularVelocity[1] * ratio,
            state.angularVelocity[2]
          ];
        }
      }

      if (events !== null && isImpact) {
        events.push({
          time: state.time,
          position: [...state.position] as Vector3,
          surface: plane.surface,
          impactSpeed: impactSpeed,
          slipping
        });
      }
    }
    return state;
  }
}

/** Integrates a quaternion with the average angular velocity over the step (exact for constant w). */
function integrateOrientation(q: Rotation3d, w0: Vector3, w1: Vector3, dt: number): Rotation3d {
  const w: Vector3 = [(w0[0] + w1[0]) / 2, (w0[1] + w1[1]) / 2, (w0[2] + w1[2]) / 2];
  const angle = length(w) * dt;
  if (angle < 1e-12) return q;
  const axis = normalize(w);
  const s = Math.sin(angle / 2);
  const dq: Rotation3d = [Math.cos(angle / 2), axis[0] * s, axis[1] * s, axis[2] * s];
  // dq * q (world-frame rotation)
  const [w1q, x1, y1, z1] = dq;
  const [w2, x2, y2, z2] = q;
  const out: Rotation3d = [
    w1q * w2 - x1 * x2 - y1 * y2 - z1 * z2,
    w1q * x2 + x1 * w2 + y1 * z2 - z1 * y2,
    w1q * y2 - x1 * z2 + y1 * w2 + z1 * x2,
    w1q * z2 + x1 * y2 - y1 * x2 + z1 * w2
  ];
  const n = Math.hypot(out[0], out[1], out[2], out[3]);
  return [out[0] / n, out[1] / n, out[2] / n, out[3] / n];
}

/** Convenience: fresh state at rest orientation. */
export function makeBallState(position: Vector3, velocity: Vector3, angularVelocity: Vector3): BallState {
  return { position, velocity, angularVelocity, orientation: [1, 0, 0, 0], time: 0 };
}
