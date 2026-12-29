// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * How much of the light from all around gets to each corner of a robot: little between its plates and deep inside. That is most of
 * what makes a machine look solid instead of drawn. Worked out once, when a robot loads. The number goes along as the fourth one of
 * the corner's color (film.ts dims the lamps and the sky by it), so it costs a picture next to nothing.
 *
 * The robot becomes a block of small cubes, full or empty. From places all over it one looks around in many directions, to see how
 * soon something is in the way. A corner asks the places in front of it. Where the light changes along an edge, the edge gets more
 * corners: a large plate would be lit by its ends alone.
 *
 * Pure, so `npm run test:extras` can check it. Frame: the robot's, the way its CAD has it, Z up, the floor at zero (m).
 */

import * as THREE from "three";

/** The robot's cubes, and how far apart one looks around (m). */
const CUBE = 0.008;
const PLACE = 0.016;
/** What is farther away than this takes no light (m). */
const REACH = 0.22;
/** No robot is larger than this (m): a model in the wrong unit would take forever. */
const MOST = 1.4;
const WAYS = 72;
/** The floor beside a robot sends back this share of the light. Under it there is none to send. */
const FLOOR = 0.6;
/** An edge gets another corner where the light is off by more than this, unless it is shorter than that (m), or than so many details. */
const OFF = 0.09;
const SHORT = 0.016;
const DETAILS = 8;
/** How far around a robot the floor gets darker, and how fine the picture of it is (m). */
const AROUND = 0.16;
const DOT = 0.012;

/** Something solid, and where it is at rest. */
export type Solid = { geometry: THREE.BufferGeometry; rest: THREE.Matrix4; moves?: boolean };

/** The floor under and around a robot: a picture of how much light there is, from the corner with the smallest x and y. */
export type Underneath = {
  data: Uint8Array;
  size: [number, number];
  /** x and y, how wide and how long (m). */
  at: [number, number, number, number];
};

/** What a wheel turns around: a point on it, and which way it goes. */
type Axle = { through: THREE.Vector3; along: 0 | 1 | 2 };

const smooth = (from: number, to: number, value: number) => {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** The light on a corner, 0 to 1, by how much of what is around it is open. Never none: it bounces around in there. */
const lightFor = (open: number) => 0.08 + 0.92 * smooth(0.02, 0.68, open);
/** A part that moves can come out of the robot: its own shape keeps the light off it, the rest of the robot only this much of it. */
const MOVES = 0.82;

export default class Daylight {
  /** 1 = something that stays there, 2 = something that moves. */
  private full: Uint8Array;
  private nx: number;
  private ny: number;
  private nz: number;
  /** Where the first cube is, and the first place (m). */
  private low: THREE.Vector3;
  private from: THREE.Vector3;
  private size: [number, number, number];
  /** For each place: how open it is all in all, and to which side more than to the other (x, y, z). Less than 0 = in something solid. */
  private places: Float32Array;

  /**
   * @param solids Everything a robot is made of (not clear plastic), where it is at rest.
   * @param onFloor Whether it stands on the floor, which is dark under it.
   * @returns Null if that isn't a robot's size.
   */
  static in(solids: Solid[], onFloor = true): Daylight | null {
    const all = new THREE.Box3();
    const bounds = new THREE.Box3();
    for (const { geometry, rest, moves } of solids) {
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!.clone().applyMatrix4(rest);
      all.union(box);
      if (moves !== true) bounds.union(box);
    }
    if (bounds.isEmpty()) bounds.copy(all);
    const wide = all.getSize(new THREE.Vector3());
    if (all.isEmpty() || Math.max(wide.x, wide.y, wide.z) > MOST) return null;
    // What sticks out of the robot and moves could be anywhere: it only counts over the rest of it
    bounds.min.z = all.min.z;
    bounds.max.z = all.max.z;
    return new Daylight(solids, bounds, onFloor);
  }

  private constructor(
    solids: Solid[],
    private bounds: THREE.Box3,
    private onFloor: boolean
  ) {
    const wide = bounds.getSize(new THREE.Vector3());
    this.low = bounds.min.clone().subScalar(CUBE);
    this.nx = Math.ceil(wide.x / CUBE) + 3;
    this.ny = Math.ceil(wide.y / CUBE) + 3;
    this.nz = Math.ceil(wide.z / CUBE) + 3;
    this.full = new Uint8Array(this.nx * this.ny * this.nz);
    // What stays comes last: it counts where there is both
    for (const solid of [...solids].sort((a, b) => Number(b.moves ?? false) - Number(a.moves ?? false)))
      this.fill(solid);

    this.from = bounds.min.clone().subScalar(PLACE * 1.5);
    this.size = [wide.x, wide.y, wide.z].map((v) => Math.ceil(v / PLACE) + 4) as [number, number, number];
    this.places = this.lookAround();
  }

  private fill({ geometry, rest, moves }: Solid) {
    const { full, nx, ny, nz, low } = this;
    const what = moves === true ? 2 : 1;
    const position = geometry.getAttribute("position");
    const index = geometry.getIndex();
    const at = new Float32Array(position.count * 3);
    const corner = new THREE.Vector3();
    for (let i = 0; i < position.count; i++)
      corner
        .fromBufferAttribute(position, i)
        .applyMatrix4(rest)
        .sub(low)
        .divideScalar(CUBE)
        .toArray(at, i * 3);
    const count = index?.count ?? position.count;
    for (let k = 0; k + 2 < count; k += 3) {
      const a = 3 * (index === null ? k : index.getX(k));
      const b = 3 * (index === null ? k + 1 : index.getX(k + 1));
      const c = 3 * (index === null ? k + 2 : index.getX(k + 2));
      const ux = at[b] - at[a];
      const uy = at[b + 1] - at[a + 1];
      const uz = at[b + 2] - at[a + 2];
      const vx = at[c] - at[a];
      const vy = at[c + 1] - at[a + 1];
      const vz = at[c + 2] - at[a + 2];
      // Spots all over the triangle, closer together than the cubes
      const steps = Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz)) * 1.5) + 1;
      for (let i = 0; i <= steps; i++) {
        const s = i / steps;
        for (let j = 0; j <= steps - i; j++) {
          const t = j / steps;
          const x = (at[a] + ux * s + vx * t) | 0;
          const y = (at[a + 1] + uy * s + vy * t) | 0;
          const z = (at[a + 2] + uz * s + vz * t) | 0;
          if (x >= 0 && y >= 0 && z >= 0 && x < nx && y < ny && z < nz) full[x + nx * (y + ny * z)] = what;
        }
      }
    }
  }

  /**
   * How far one sees from here (m), looking that way, as a share of all that counts. Down to the floor at most.
   *
   * @param most What is in the way: 2 = everything, 1 = only what stays where it is.
   */
  private free(x: number, y: number, z: number, dx: number, dy: number, dz: number, most = 2): number {
    const { full, nx, ny, nz, low, bounds } = this;
    let far = REACH;
    let behind = dz < 0 && !this.onFloor ? 1 + (1 - FLOOR) * dz : 1;
    if (dz < 0 && this.onFloor && z < -dz * REACH) {
      far = Math.max(0, z / -dz);
      const fx = x + dx * far;
      const fy = y + dy * far;
      behind = fx > bounds.min.x && fx < bounds.max.x && fy > bounds.min.y && fy < bounds.max.y ? 0.04 : FLOOR;
    }
    const last = far / CUBE;
    let px = (x - low.x) / CUBE + dx;
    let py = (y - low.y) / CUBE + dy;
    let pz = (z - low.z) / CUBE + dz;
    for (let step = 1; step <= last; step++) {
      if (px >= 0 && py >= 0 && pz >= 0 && px < nx && py < ny && pz < nz) {
        const there = full[(px | 0) + nx * ((py | 0) + ny * (pz | 0))];
        if (there !== 0 && there <= most) return Math.min(behind, (step * CUBE) / REACH);
      } else if (
        (px < 0 && dx <= 0) ||
        (py < 0 && dy <= 0) ||
        (px >= nx && dx >= 0) ||
        (py >= ny && dy >= 0) ||
        (pz >= nz && dz >= 0)
      )
        break; // Out of it, and on the way farther out
      px += dx;
      py += dy;
      pz += dz;
    }
    return behind;
  }

  private lookAround(): Float32Array {
    const { full, from, size, low, nx, ny, nz } = this;
    const ways = new Float64Array(WAYS * 3);
    for (let i = 0; i < WAYS; i++) {
      const z = 1 - (2 * i + 1) / WAYS;
      const r = Math.sqrt(1 - z * z);
      ways.set([r * Math.cos(i * 2.399963), r * Math.sin(i * 2.399963), z], i * 3);
    }
    const places = new Float32Array(size[0] * size[1] * size[2] * 4);
    let out = 0;
    for (let k = 0; k < size[2]; k++) {
      const z = from.z + k * PLACE;
      const cz = Math.floor((z - low.z) / CUBE);
      for (let j = 0; j < size[1]; j++) {
        const y = from.y + j * PLACE;
        const cy = Math.floor((y - low.y) / CUBE);
        for (let i = 0; i < size[0]; i++, out += 4) {
          const x = from.x + i * PLACE;
          const cx = Math.floor((x - low.x) / CUBE);
          const inIt = cx >= 0 && cy >= 0 && cz >= 0 && cx < nx && cy < ny && cz < nz;
          if ((z < 0.001 && this.onFloor) || (inIt && full[cx + nx * (cy + ny * cz)] !== 0)) {
            places[out] = -1;
            continue;
          }
          let all = 0;
          let ox = 0;
          let oy = 0;
          let oz = 0;
          for (let way = 0; way < ways.length; way += 3) {
            const free = this.free(x, y, z, ways[way], ways[way + 1], ways[way + 2]);
            all += free;
            ox += ways[way] * free;
            oy += ways[way + 1] * free;
            oz += ways[way + 2] * free;
          }
          places[out] = all / WAYS;
          // Of what is open to one side, half counts for a surface that faces there
          places[out + 1] = (2 * ox) / WAYS;
          places[out + 2] = (2 * oy) / WAYS;
          places[out + 3] = (2 * oz) / WAYS;
        }
      }
    }
    return places;
  }

  /** How much of what is in front of a surface here is open (0 to 1). The second three = which way it faces. */
  open(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
    const { places, size, from } = this;
    // In places, a little in front of it
    const gx = (x - from.x) / PLACE;
    const gy = (y - from.y) / PLACE;
    const gz = (z - from.z) / PLACE;
    const px = Math.max(0, Math.min(size[0] - 1.001, gx + nx * 0.9));
    const py = Math.max(0, Math.min(size[1] - 1.001, gy + ny * 0.9));
    const pz = Math.max(0, Math.min(size[2] - 1.001, gz + nz * 0.9));
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    const iz = Math.floor(pz);
    let sum = 0;
    let weights = 0;
    for (let k = 0; k < 8; k++) {
      const cx = ix + (k & 1);
      const cy = iy + ((k >> 1) & 1);
      const cz = iz + (k >> 2);
      const at = 4 * (cx + size[0] * (cy + size[1] * cz));
      if (places[at] < 0) continue;
      // What is behind the surface sees the other side of it
      const front = (cx - gx) * nx + (cy - gy) * ny + (cz - gz) * nz;
      const weight =
        (1 - Math.abs(cx - px)) *
        (1 - Math.abs(cy - py)) *
        (1 - Math.abs(cz - pz)) *
        Math.max(0.01, Math.min(1, 0.25 + front));
      sum += weight * (places[at] + places[at + 1] * nx + places[at + 2] * ny + places[at + 3] * nz);
      weights += weight;
    }
    return weights < 1e-4 ? 0 : sum / weights;
  }

  /**
   * Gives a part's corners their light.
   *
   * @param rest Where the part is at rest.
   * @param moves For one that moves: what it spins around, if it is a wheel (then every side of it gets the light there is on average, or
   * the dark side would turn along), or the light it has on its own.
   * @param detail The smallest there is in this copy of it (m, levels.ts).
   */
  put(
    source: THREE.BufferGeometry,
    rest: THREE.Matrix4,
    moves: Axle | Daylight | null,
    detail = 0
  ): THREE.BufferGeometry {
    const short = Math.max(SHORT, detail * DETAILS);
    const index = source.getIndex()!;
    const count = source.getAttribute("position").count;
    const color = source.getAttribute("color") as THREE.BufferAttribute;
    // Room for more corners
    let room = count + 4096;
    const grown = (list: Float32Array, size: number) => {
      const larger = new Float32Array(room * size);
      larger.set(list);
      return larger;
    };
    let at = grown(source.getAttribute("position").array as Float32Array, 3);
    let out = grown(source.getAttribute("normal").array as Float32Array, 3);
    let look = new Float32Array(room * 4);
    let corners = count;

    const turn = new THREE.Matrix3().setFromMatrix4(rest);
    const place = new THREE.Vector3();
    const facing = new THREE.Vector3();
    const lightAt = (i: number): number => {
      place.fromArray(at, i * 3).applyMatrix4(rest);
      facing.fromArray(out, i * 3).applyMatrix3(turn);
      if (moves !== null && "through" in moves) return this.allAround(place, facing, moves);
      const light = lightFor(this.open(place.x, place.y, place.z, facing.x, facing.y, facing.z));
      if (moves === null) return light;
      return Math.max(light, MOVES * lightFor(moves.open(place.x, place.y, place.z, facing.x, facing.y, facing.z)));
    };
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 3; k++) look[i * 4 + k] = color.array[i * 3 + k];
      look[i * 4 + 3] = lightAt(i);
    }

    /** The corner between two others, once it is there. */
    const halves = new Map<number, number>();
    const half = (a: number, b: number): number => {
      const key = Math.min(a, b) * 0x4000000 + Math.max(a, b);
      const known = halves.get(key);
      if (known !== undefined) return known;
      if (corners === room) {
        room *= 2;
        at = grown(at, 3);
        out = grown(out, 3);
        look = grown(look, 4) as typeof look;
      }
      const made = corners++;
      let long = 0;
      for (let k = 0; k < 3; k++) {
        at[made * 3 + k] = (at[a * 3 + k] + at[b * 3 + k]) / 2;
        out[made * 3 + k] = out[a * 3 + k] + out[b * 3 + k];
        long += out[made * 3 + k] ** 2;
        look[made * 4 + k] = (look[a * 4 + k] + look[b * 4 + k]) / 2;
      }
      long = Math.sqrt(long) || 1;
      for (let k = 0; k < 3; k++) out[made * 3 + k] /= long;
      look[made * 4 + 3] = lightAt(made);
      halves.set(key, made);
      return made;
    };
    /** The same number for an edge from both of its sides, even if they don't share corners. */
    const edgeOf = (a: number, b: number): number => {
      let hash = [0, 0];
      for (const i of [a, b]) {
        const x = Math.round(at[i * 3] * 2e5);
        const y = Math.round(at[i * 3 + 1] * 2e5);
        const z = Math.round(at[i * 3 + 2] * 2e5);
        hash[0] +=
          Math.imul(Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791), 0x2c1b3c6d) >>> 6;
        hash[1] +=
          Math.imul(Math.imul(x, 50331653) ^ Math.imul(y, 12582917) ^ Math.imul(z, 25165843), 0x297a2d39) >>> 6;
      }
      return hash[0] * 0x8000000 + hash[1];
    };
    const isLong = (a: number, b: number) =>
      (at[a * 3] - at[b * 3]) ** 2 + (at[a * 3 + 1] - at[b * 3 + 1]) ** 2 + (at[a * 3 + 2] - at[b * 3 + 2]) ** 2 >
      short * short;

    // Most triangles are small: they stay as they are
    const triangles: number[] = [];
    const whole = new Uint32Array(index.count);
    let wholes = 0;
    let open: number[] = [];
    for (let k = 0; k + 2 < index.count; k += 3) {
      const a = index.array[k];
      const b = index.array[k + 1];
      const c = index.array[k + 2];
      if (isLong(a, b) || isLong(b, c) || isLong(c, a)) {
        open.push(a, b, c);
        continue;
      }
      whole[wholes++] = a;
      whole[wholes++] = b;
      whole[wholes++] = c;
    }
    for (let round = 0; round < 5 && open.length > 0; round++) {
      const few: number[] = [];
      const wanted = new Set<number>();
      for (let k = 0; k < open.length; k += 3) {
        let long = false;
        for (let e = 0; e < 3; e++) {
          const a = open[k + e];
          const b = open[k + ((e + 1) % 3)];
          if (!isLong(a, b)) continue;
          long = true;
          const middle = look[half(a, b) * 4 + 3];
          if (Math.abs(middle - (look[a * 4 + 3] + look[b * 4 + 3]) / 2) > OFF) wanted.add(edgeOf(a, b));
        }
        (long ? few : triangles).push(open[k], open[k + 1], open[k + 2]);
      }
      open = [];
      for (let k = 0; k < few.length; k += 3) {
        const at3 = [few[k], few[k + 1], few[k + 2]];
        const cut = at3.map((a, e) => isLong(a, at3[(e + 1) % 3]) && wanted.has(edgeOf(a, at3[(e + 1) % 3])));
        const cuts = cut.filter(Boolean).length;
        if (cuts === 0) {
          triangles.push(...at3);
          continue;
        }
        // Turned so that the first edge is cut, and with two of them the third isn't
        const first = cuts === 2 ? (cut.indexOf(false) + 1) % 3 : cut.indexOf(true);
        const [a, b, c] = [at3[first], at3[(first + 1) % 3], at3[(first + 2) % 3]];
        const ab = half(a, b);
        if (cuts === 1) open.push(a, ab, c, ab, b, c);
        else {
          const bc = half(b, c);
          if (cuts === 2) open.push(ab, b, bc, a, ab, bc, a, bc, c);
          else {
            const ca = half(c, a);
            open.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
          }
        }
      }
    }
    for (const corner of open) triangles.push(corner);

    // Without the corners that were only tried
    const name = new Int32Array(corners).fill(-1);
    let kept = 0;
    const list = new Uint32Array(wholes + triangles.length);
    for (let k = 0; k < list.length; k++) {
      const corner = k < wholes ? whole[k] : triangles[k - wholes];
      if (name[corner] < 0) name[corner] = kept++;
      list[k] = name[corner];
    }
    const newAt = new Float32Array(kept * 3);
    const newOut = new Float32Array(kept * 3);
    const newLook = new Uint8Array(kept * 4);
    for (let i = 0; i < corners; i++) {
      const to = name[i];
      if (to < 0) continue;
      for (let k = 0; k < 3; k++) {
        newAt[to * 3 + k] = at[i * 3 + k];
        newOut[to * 3 + k] = out[i * 3 + k];
        newLook[to * 4 + k] = look[i * 4 + k];
      }
      newLook[to * 4 + 3] = 255 * look[i * 4 + 3];
    }
    const lit = new THREE.BufferGeometry();
    lit.setAttribute("position", new THREE.BufferAttribute(newAt, 3));
    lit.setAttribute("normal", new THREE.BufferAttribute(newOut, 3));
    lit.setAttribute("color", new THREE.BufferAttribute(newLook, 4, true));
    lit.setIndex(new THREE.BufferAttribute(list, 1));
    lit.boundingSphere = source.boundingSphere;
    return lit;
  }

  /** The light on something that spins, all the way around on average. */
  private allAround(at: THREE.Vector3, facing: THREE.Vector3, { through, along }: Axle): number {
    const [u, v] = [(along + 1) % 3, (along + 2) % 3];
    const [a, b, n] = [at.toArray(), through.toArray(), facing.toArray()];
    const [ru, rv] = [a[u] - b[u], a[v] - b[v]];
    const spot = [...a];
    const out = [...n];
    let sum = 0;
    const turns = 8;
    for (let i = 0; i < turns; i++) {
      const c = Math.cos((2 * Math.PI * i) / turns);
      const s = Math.sin((2 * Math.PI * i) / turns);
      spot[u] = b[u] + ru * c - rv * s;
      spot[v] = b[v] + ru * s + rv * c;
      out[u] = n[u] * c - n[v] * s;
      out[v] = n[u] * s + n[v] * c;
      sum += lightFor(this.open(spot[0], spot[1], spot[2], out[0], out[1], out[2]));
    }
    return sum / turns;
  }

  /** How dark the floor is under the robot and next to it. */
  underneath(): Underneath {
    const { bounds } = this;
    const x0 = bounds.min.x - AROUND;
    const y0 = bounds.min.y - AROUND;
    const wide = Math.ceil((bounds.max.x + AROUND - x0) / DOT);
    const long = Math.ceil((bounds.max.y + AROUND - y0) / DOT);
    // Straight up counts the most
    const ways = Array.from({ length: 56 }, (_, i) => {
      const r = Math.sqrt((i + 0.5) / 56);
      return [r * Math.cos(i * 2.399963), r * Math.sin(i * 2.399963), Math.sqrt(1 - r * r)];
    });
    const raw = new Float32Array(wide * long);
    for (let j = 0; j < long; j++)
      for (let i = 0; i < wide; i++) {
        let all = 0;
        for (const [dx, dy, dz] of ways)
          all += this.free(x0 + (i + 0.5) * DOT, y0 + (j + 0.5) * DOT, 0.002, dx, dy, dz, 1);
        raw[i + wide * j] = all / ways.length;
      }
    const data = new Uint8Array(wide * long);
    for (let j = 0; j < long; j++)
      for (let i = 0; i < wide; i++) {
        let sum = 0;
        let weights = 0;
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const [ni, nj] = [i + di, j + dj];
            if (ni < 0 || nj < 0 || ni >= wide || nj >= long) continue;
            const weight = (2 - Math.abs(di)) * (2 - Math.abs(dj));
            sum += raw[ni + wide * nj] * weight;
            weights += weight;
          }
        // None at the picture's edge
        const edge = Math.min(i, j, wide - 1 - i, long - 1 - j) / (AROUND / DOT);
        const light = 0.2 + 0.8 * smooth(0, 0.85, sum / weights);
        data[i + wide * j] = 255 * (1 - (1 - light) * smooth(0, 0.7, edge));
      }
    return { data, size: [wide, long], at: [x0, y0, wide * DOT, long * DOT] };
  }
}

/** Whether a part is as round as a wheel, and what it turns around then (in the robot's frame). */
export function findAxle(parts: Solid[]): Axle | null {
  const box = new THREE.Box3();
  for (const { geometry, rest } of parts) {
    geometry.computeBoundingBox();
    box.union(geometry.boundingBox!.clone().applyMatrix4(rest));
  }
  if (box.isEmpty()) return null;
  const through = box.getCenter(new THREE.Vector3());
  const wide = box.getSize(new THREE.Vector3()).toArray();
  for (const along of [0, 1, 2] as const) {
    const [u, v] = [(along + 1) % 3, (along + 2) % 3];
    if (Math.abs(wide[u] - wide[v]) > 0.04 * wide[u]) continue;
    // A square's corners stick out
    let far = 0;
    const corner = new THREE.Vector3();
    for (const { geometry, rest } of parts) {
      const position = geometry.getAttribute("position");
      for (let i = 0; i < position.count; i++) {
        const spot = corner.fromBufferAttribute(position, i).applyMatrix4(rest).sub(through).toArray();
        far = Math.max(far, Math.hypot(spot[u], spot[v]));
      }
    }
    if (far < 0.54 * wide[u]) return { through, along };
  }
  return null;
}
