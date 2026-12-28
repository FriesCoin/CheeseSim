// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Live match score for a BioBuzz robot-code sim run, recomputed at the playhead and drawn over the 3D field.
 *
 * In AUTO only HIVE TIPs are made at once. LEAVE (no longer touching the perimeter wall) and PARK (touching your LOADING
 * ZONE) are judged from the robot's actual pose when AUTO ends, so before then they are pending: what they would be if AUTO
 * ended now. Balls in the CELL and the GARDEN stay pending: they only count at the end of the match.
 *
 * Tips count both HIVEs' counters, like the Multisim compare panel.
 */

import { grabPose3d, grabTranslation3dArray } from "../shared/geometry";
import LoggableType from "../shared/log/LoggableType";
import { applyKeyPrefix } from "../shared/log/LogKeyUtils";
import {
  AUTO_SECONDS,
  HivePose,
  LiveScore,
  NO_POINTS,
  POINTS,
  ScoreSide,
  ballPoints,
  countBalls
} from "../shared/physics/FieldScore";
import { Alliance, BIOBUZZ } from "../shared/physics/GamePresets";
import { TEAM } from "../shared/team";
import { getMultisimSummary } from "./multisimStats";

const IN = 0.0254;

/** Inner wall face from the field CAD (game.md): 70.674 in from center, not the nominal 72. */
const WALL_HALF = 70.674 * IN;
/** Closer to a wall than this counts as touching it. */
const WALL_TOUCH = 1.5 * IN;
/** The robot starts in an 18 in cube (R102). */
const ROBOT_HALF = 9 * IN;

const K = {
  robotX: "RealOutputs/Field/Robot/translation/x",
  robotY: "RealOutputs/Field/Robot/translation/y",
  robotRot: "RealOutputs/Field/Robot/rotation/value",
  redTips: "RealOutputs/Sim/Hive/redTips",
  blueTips: "RealOutputs/Sim/Hive/blueTips",
  hiveRed: "RealOutputs/Field/HiveRed",
  hiveBlue: "RealOutputs/Field/HiveBlue",
  pollen: "RealOutputs/Field/Pollen",
  nectarRed: "RealOutputs/Field/NectarRed",
  nectarBlue: "RealOutputs/Field/NectarBlue"
};

/** Times (absolute) each step of a counter happened. */
function stepTimes(key: string): number[] {
  const set = window.log.getNumber(key, -Infinity, Infinity);
  const times: number[] = [];
  if (set === undefined) return times;
  for (let i = 1; i < set.values.length; i++) {
    for (let k = set.values[i - 1]; k < set.values[i]; k++) times.push(set.timestamps[i]);
  }
  return times;
}

const tipCache = new Map<string, { keyCount: number; times: number[] }>();

function tipTimes(prefix: string): number[] {
  const keyCount = window.log.getFieldKeys().length;
  const cached = tipCache.get(prefix);
  if (cached !== undefined && cached.keyCount === keyCount) return cached.times;
  const times = [
    ...stepTimes(applyKeyPrefix(prefix, K.redTips)),
    ...stepTimes(applyKeyPrefix(prefix, K.blueTips))
  ].sort((a, b) => a - b);
  tipCache.set(prefix, { keyCount, times });
  return times;
}

type PoseState = { t: number; touchingWall: boolean; inLoadingZone: boolean };
type PoseSeries = { alliance: Alliance; states: PoseState[] };
const poseCache = new Map<string, { keyCount: number; sampleCount: number; series: PoseSeries }>();

/**
 * Per pose sample from AUTO's start: is the robot touching a perimeter wall, and is it in its LOADING ZONE.
 * LEAVE and PARK are judged from these states at the playhead (and at the end of AUTO once that has passed),
 * so they are earned only when the robot really is off the wall / in the zone then.
 */
function getPoseSeries(prefix: string, start: number): PoseSeries {
  const xs = window.log.getNumber(applyKeyPrefix(prefix, K.robotX), -Infinity, Infinity);
  const keyCount = window.log.getFieldKeys().length;
  const sampleCount = xs?.timestamps.length ?? 0;
  const cached = poseCache.get(prefix);
  if (cached !== undefined && cached.keyCount === keyCount && cached.sampleCount === sampleCount) return cached.series;

  const series: PoseSeries = { alliance: "blue", states: [] };
  const ys = window.log.getNumber(applyKeyPrefix(prefix, K.robotY), -Infinity, Infinity);
  const rots = window.log.getNumber(applyKeyPrefix(prefix, K.robotRot), -Infinity, Infinity);
  if (xs !== undefined && ys !== undefined && xs.timestamps.length > 0 && ys.values.length > 0) {
    // Alliance from where the robot starts: red is on the -X wall (log y < 0)
    const first = xs.timestamps.findIndex((t) => t >= start - 1e-6);
    const startIndex = first < 0 ? 0 : first;
    const startY = ys.values[Math.min(startIndex, ys.values.length - 1)];
    series.alliance = startY < 0 ? "red" : "blue";
    const lz = BIOBUZZ.zones.find((zone) => zone.kind === "loading" && zone.alliance === series.alliance);
    let yi = 0;
    let ri = 0;
    for (let i = startIndex; i < xs.timestamps.length; i++) {
      const t = xs.timestamps[i];
      // Latest y / rotation sample at or before this x sample
      while (yi + 1 < ys.timestamps.length && ys.timestamps[yi + 1] <= t + 1e-9) yi++;
      while (rots !== undefined && ri + 1 < rots.timestamps.length && rots.timestamps[ri + 1] <= t + 1e-9) ri++;
      const heading = rots !== undefined && rots.values.length > 0 ? rots.values[ri] : 0;
      // Log (x, y) -> sim (y, -x)
      const x = ys.values[yi];
      const y = -xs.values[i];
      const half = ROBOT_HALF * (Math.abs(Math.cos(heading)) + Math.abs(Math.sin(heading)));
      series.states.push({
        t,
        touchingWall:
          x - half <= -WALL_HALF + WALL_TOUCH ||
          x + half >= WALL_HALF - WALL_TOUCH ||
          y - half <= -WALL_HALF + WALL_TOUCH ||
          y + half >= WALL_HALF - WALL_TOUCH,
        inLoadingZone:
          lz !== undefined && x + half >= lz.minX && x - half <= lz.maxX && y + half >= lz.minY && y - half <= lz.maxY
      });
    }
  }
  poseCache.set(prefix, { keyCount, sampleCount, series });
  return series;
}

/** The robot's state at `time` (latest sample at or before it), or null when there is no pose yet. */
function stateAt(series: PoseSeries, time: number): PoseState | null {
  let lo = 0;
  let hi = series.states.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (series.states[mid].t <= time + 1e-9) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found < 0 ? null : series.states[found];
}

/** The balls in each CELL and GARDEN at `time`, or null when the log doesn't have the HIVEs' poses. */
function ballsAt(prefix: string, time: number) {
  const hive = (key: string): HivePose | null => {
    const full = applyKeyPrefix(prefix, key);
    if (window.log.getType(full + "/translation/x") !== LoggableType.Number) return null;
    const { translation, rotation } = grabPose3d(window.log, full, time)[0].pose;
    // All zeros: the log's first pose comes later
    return rotation.some((v) => v !== 0) ? { translation, quaternion: rotation } : null;
  };
  const balls = (key: string) =>
    grabTranslation3dArray(window.log, applyKeyPrefix(prefix, key), time).map((ball) => ball.pose.translation);
  const red = hive(K.hiveRed);
  const blue = hive(K.hiveBlue);
  if (red === null || blue === null) return null;
  return countBalls({ red, blue }, balls(K.pollen), [...balls(K.nectarRed), ...balls(K.nectarBlue)]);
}

/** Live score at `time` for the run under `prefix`, or null when it isn't a robot-code sim log. */
export function getLiveScore(prefix: string, time: number): LiveScore | null {
  const summary = getMultisimSummary(prefix);
  if (!summary.isSim) return null;
  if (window.log.getType(applyKeyPrefix(prefix, K.robotX)) !== LoggableType.Number) return null;

  const elapsed = time - summary.start;
  const series = getPoseSeries(prefix, summary.start);
  // Judged where the robot is now; after AUTO ends, where it was when AUTO ended
  const state = stateAt(series, Math.min(time, summary.start + AUTO_SECONDS));
  const leavePark =
    state === null ? 0 : (state.touchingWall ? 0 : POINTS.leave) + (state.inLoadingZone ? POINTS.park : 0);
  const judged = elapsed >= AUTO_SECONDS;
  const tips = tipTimes(prefix).filter((t) => t <= time + 1e-9 && t - summary.start <= AUTO_SECONDS + 1e-6).length;
  const balls = ballsAt(prefix, time);

  // One robot in a sim log: its alliance makes the points
  const side = (alliance: Alliance): ScoreSide => {
    const ours = alliance === series.alliance;
    const field = balls?.[alliance];
    return {
      made: { ...NO_POINTS, leavePark: ours && judged ? leavePark : 0, hive: ours ? tips * POINTS.tip : 0 },
      pending: { ...ballPoints(field), leavePark: ours && !judged ? leavePark : 0 },
      tips: ours ? tips : 0,
      toTip: field?.toTip ?? null,
      names: ours ? [TEAM.number] : []
    };
  };
  return {
    me: series.alliance,
    period: "AUTONOMOUS",
    clock: Math.max(0, Math.min(AUTO_SECONDS, AUTO_SECONDS - elapsed)),
    red: side("red"),
    blue: side("blue")
  };
}
