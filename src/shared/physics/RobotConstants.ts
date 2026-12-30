// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The one place for numbers measured on the real robot and the real game pieces. Change one, run `npm run test:sim`, then
 * `npm run compile` and restart CheeseSim.
 *
 * Each group says where its numbers come from in `source`: "estimate" means nobody has measured it yet. When you do, put
 * the value in (the unit is in the name: `In` inches, `Grams`, `Sec`...) and say how, e.g. "measured 2026-12-05, 10 drops".
 *
 * What the robot is built from (motors, gears, weights, ports) is set in the app, on the Hardware page.
 */

/** Multiply inches by this to get metres: `14.5 * IN`. */
export const IN = 0.0254;

// ------------------------------------------------------------------------------------------------ Frame
/** From the robot repo's RobotGeometry (v1.5 CAD, 2026-11-28): the start of the Hardware page's frame size. */
export const FRAME = {
  source: "v1.5 CAD",
  /** Between the faces that touch a wall: back plate to the intake's beater bar, and side plate to side plate (in). */
  lengthIn: 17.27,
  widthIn: 14.66,
  /** How far the frame's middle sits ahead of the middle of the drive axles (in). */
  aheadIn: 17.27 / 2 - 6.986
};

// ------------------------------------------------------------------------------------------------ Game pieces
/**
 * BIOBUZZ pieces. Diameters are from the manual; the rest isn't, so weigh and film real pieces.
 * They set how a ball flies (PhysicsEngine) and what tips a HIVE (TeleopWorld).
 */
export const GAME_PIECES = {
  pollen: {
    source: "estimate (mass from the robot repo's BioBuzzField)",
    diameterIn: 2.8,
    /** Kitchen scale, average of 10 balls (g). */
    massGrams: 24.9,
    /** Air drag (smooth sphere ~0.47; perforated balls higher). Compare filmed shots with the sim. */
    dragCoefficient: 0.6,
    /** Spin curve strength (1 = textbook sphere). Tune until spinning shots match video. */
    magnusScale: 0.35,
    /** A shot ball's bounce on the tiles: sqrt(bounce height / drop height). */
    restitution: 0.45
  },
  nectar: {
    source: "estimate (1.6 x POLLEN, from the robot repo)",
    diameterIn: 3.6,
    massGrams: 39.84,
    dragCoefficient: 0.6,
    magnusScale: 0.35,
    restitution: 0.45
  }
};

// ------------------------------------------------------------------------------------------------ Loose balls on the field
/**
 * Balls rolling and bouncing on the tiles (PiecePhysics.ts), from the robot repo's sim field (BioBuzzField.world()): if you
 * measure new ones, change them there too. Once you've done a drop test, put the same number in GAME_PIECES.*.restitution.
 */
export const LOOSE_BALLS = {
  source: "estimate (robot repo BioBuzzField.world())",
  /** sqrt(bounce height / drop height) off the tiles, walls, field structures and the robot. */
  floorRestitution: 0.55,
  wallRestitution: 0.55,
  obstacleRestitution: 0.55,
  robotRestitution: 0.3,
  /** Off the HIVE's CELL trays, bar and frame (robot repo BioBuzzField TRAY_RESTITUTION, ESTIMATED). */
  trayRestitution: 0.3,
  /** Ball-ball bounce and grip. */
  ballBallRestitution: 0.68,
  ballBallFriction: 0.6,
  /** How fast a rolling ball slows on the tiles (in/s^2). Roll one at a known speed and measure where it stops: v^2 / (2 d). */
  rollingDecelInPerSec2: 28,
  /** Below this a ball counts as stopped (in/s). */
  restSpeedInPerSec: 2
};

// ------------------------------------------------------------------------------------------------ Balls on their way through the robot
/**
 * How balls get from the intake to the flywheel and around it (RobotSim.moveBalls). The robot's own numbers (rollers, path,
 * stoppers) are on the Hardware page; this is what holds for every robot. To make it exact, film a burst in slow motion and
 * count the pictures between two shots: that gives the balls a second, which the Hardware page has a field for.
 */
export const FEED = {
  source: "estimate: nobody has filmed a burst yet",
  /**
   * A full robot empties itself this fast, however fast its rollers spin: from there on they only slip on the balls. Only where the
   * Hardware page starts: a team types in its own, as high as it likes.
   */
  ballsPerSecond: 6,
  /** How quickly slipping rollers bring a ball up to speed (in/s^2), and in what way at the latest, however fast that is (in). */
  gripInPerSec2: 400,
  gripIn: 0.6,
  /** How quickly a ball stops where no roller touches it and no other ball pushes it (in/s^2). */
  coastInPerSec2: 150,
  /** Rollers that are fast enough bring the next ball this much sooner than it is due, so a burst is even. */
  headStart: 1.5,
  /** Ball to ball, one standard deviation of how well the rollers grip (%). */
  unevenPct: 2,
  /** What it takes a roller to move one ball or to slip on it (N at its surface). */
  dragNewtons: 1,
  /**
   * A row is fast when a ball comes more often than this (s): a stopper needs about as long to get between two balls. Code that
   * closes the stopper or stops the rollers then only stops the balls so much later (s), so a short pause doesn't split a row.
   */
  fastSec: 0.085,
  stopSec: 0.16,
  /** How far around the flywheel a ball goes, from the first touch until it leaves the hood (deg). */
  wrapDeg: 90
};

// ------------------------------------------------------------------------------------------------ Drive Sim (robot emulator)
/** Things the simulated robot can't read off a spec sheet. */
export const EMULATOR = {
  source: "estimate",
  /** Tire slip speed (m/s) at which a wheel on foam tiles reaches most of its grip. */
  slipSpeedMps: 0.04,
  /** Drag of mecanum / omni rollers turning under load, and of any wheel rolling on foam tiles (share of the weight on it). */
  rollerDrag: 0.06,
  rollingDrag: 0.02,
  /** Robot frame against a wall or the HIVE frame: bounce (0 to 1) and friction. */
  frameBounce: 0.1,
  frameFriction: 0.25,
  /** The hub's own draw (A). */
  hubAmps: 0.5,
  /** The battery voltage at which a Control Hub drops its motors, and at which they come back (V). */
  brownoutVolts: 6.5,
  recoverVolts: 7.5,
  /** Servos: error at which they push with full force (deg), and the error they ignore (deg). */
  servoFullErrorDeg: 5,
  servoDeadbandDeg: 0.25,
  /** Shot to shot, one standard deviation: exit speed (%) and direction (deg). Film a burst from one spot. */
  shotSpeedSpreadPct: 1,
  shotAngleSpreadDeg: 0.5,
  /** Ball surface speed below which the flywheel can't take a ball (m/s). */
  minLaunchSpeedMps: 1.5,
  /** Sensor noise, one standard deviation. */
  imuNoiseDeg: 0.02,
  analogNoiseVolts: 0.002,
  distanceNoiseMm: 3,
  /** Limelight 3A finding AprilTags: its picture (deg, pixels), and how long after a picture its answer is there (ms). */
  limelight: {
    fovDeg: [54.5, 42] as const,
    pixels: [640, 480] as const,
    framesPerSecond: 30,
    captureMs: 20,
    latencyMs: 35,
    /** A tag smaller than this across, or seen flatter than this from straight on, isn't recognized. */
    leastTagPixels: 14,
    steepestDeg: 72,
    /** One standard deviation: where a tag is in the picture (deg), and its distance (% of it). */
    angleNoiseDeg: 0.04,
    rangeNoisePct: 0.8
  }
};

/** How the intake takes a ball in (RobotSim.pickUp). Estimates, not measured: time it on the real robot. */
export const INTAKE = {
  /** A ball in the middle, rollers at full speed (s). */
  seconds: 0.1,
  /** Rollers that move balls at least this fast grip fully (in/s). */
  fullSpeedInPerSec: 30,
  /** How much of the grip is lost right at a side plate (0 to 1). */
  edgeLoss: 0.5,
  /** How fast a held ball comes in, as a share of the rollers' ball speed. */
  pull: 0.5
};
