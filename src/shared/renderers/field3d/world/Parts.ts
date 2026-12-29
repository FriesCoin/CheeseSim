// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Many small things put together to one: the store (Shop.ts) and what the team left by the field (Pit.ts). */

import * as THREE from "three";

export type Range = [number, number];
export type Color = [number, number, number];
export type Place = [number, number, number];
/** A picture on the sheet that all of them share: x, y (from its top left), width, height (dots). */
export type Cell = readonly [number, number, number, number];

export const SHEET = { width: 2048, height: 1024 };
/** A white spot on the sheet, for what is only painted in one color. */
export const PLAIN: Cell = [1544, 8, 16, 16];

export const hex = (color: string | number): Color => new THREE.Color(color).toArray() as Color;

const UP = new THREE.Vector3(0, 1, 0);

/** Collects parts, each in one color or with a picture on it, and makes one mesh out of them. */
export class Parts {
  private list: { geometry: THREE.BufferGeometry; color: Color; cell: Cell | null }[] = [];
  /** What is added from now on is placed with this. */
  frame: THREE.Matrix4 | null = null;

  add(color: Color, geometry: THREE.BufferGeometry, cell: Cell | null = null): this {
    if (this.frame !== null) geometry.applyMatrix4(this.frame);
    this.list.push({ geometry, color, cell });
    return this;
  }

  box(color: Color, u: Range, v: Range, w: Range): this {
    const geometry = new THREE.BoxGeometry(u[1] - u[0], v[1] - v[0], w[1] - w[0]);
    return this.add(color, geometry.translate((u[0] + u[1]) / 2, (v[0] + v[1]) / 2, (w[0] + w[1]) / 2));
  }

  /** Standing up, unless `turn` lays it down first. */
  can(color: Color, at: Place, radius: number | Range, high: number, sides = 14, turn?: THREE.Euler): this {
    const [low, up] = typeof radius === "number" ? [radius, radius] : radius;
    const geometry = new THREE.CylinderGeometry(up, low, high, sides);
    if (turn !== undefined) geometry.applyQuaternion(new THREE.Quaternion().setFromEuler(turn));
    return this.add(color, geometry.translate(...at));
  }

  ball(color: Color, at: Place, size: Place, detail = 10): this {
    const geometry = new THREE.SphereGeometry(1, detail, Math.ceil(detail * 0.7));
    return this.add(color, geometry.scale(...size).translate(...at));
  }

  rod(color: Color, a: Place, b: Place, radius: number, sides = 6): this {
    const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const along = to.clone().sub(from);
    const geometry = new THREE.CylinderGeometry(radius, radius, along.length(), sides);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, along.normalize()));
    const middle = from.add(to).multiplyScalar(0.5);
    return this.add(color, geometry.translate(middle.x, middle.y, middle.z));
  }

  /** Flat, facing you, with a picture on it. `turn` turns it around its middle first. */
  sheet(cell: Cell | null, u: Range, v: Range, w: number, color: Color = [1, 1, 1], turn?: THREE.Euler): this {
    const geometry = new THREE.PlaneGeometry(u[1] - u[0], v[1] - v[0]);
    if (turn !== undefined) geometry.applyQuaternion(new THREE.Quaternion().setFromEuler(turn));
    return this.add(color, geometry.translate((u[0] + u[1]) / 2, (v[0] + v[1]) / 2, w), cell);
  }

  /** One flat piece from its corners, going around it. */
  flat(color: Color, corners: Place[]): this {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(corners.flat(), 3));
    geometry.setIndex(corners.slice(2).flatMap((_, i) => [0, i + 1, i + 2]));
    geometry.computeVertexNormals();
    return this.add(color, geometry);
  }

  /** @param shade How much of the light reaches a corner that looks this way (0 to 1). */
  mesh(material: THREE.Material, shade: (place: Place, facing: Place) => number = () => 1): THREE.Mesh {
    let [corners, steps] = [0, 0];
    for (const { geometry } of this.list) {
      const { count } = geometry.getAttribute("position");
      corners += count;
      steps += geometry.index?.count ?? count;
    }
    const position = new Float32Array(corners * 3);
    const normal = new Float32Array(corners * 3);
    const colors = new Float32Array(corners * 3);
    const uv = new Float32Array(corners * 2);
    const index = corners > 65535 ? new Uint32Array(steps) : new Uint16Array(steps);
    let [at, step] = [0, 0];
    for (const { geometry, color, cell } of this.list) {
      const places = geometry.getAttribute("position").array;
      const facing = geometry.getAttribute("normal").array;
      const own = geometry.getAttribute("uv")?.array;
      const count = places.length / 3;
      position.set(places, at * 3);
      normal.set(facing, at * 3);
      const [x, y, width, height] = cell ?? PLAIN;
      for (let i = 0; i < count; i++) {
        const k = i * 3;
        const light = shade([places[k], places[k + 1], places[k + 2]], [facing[k], facing[k + 1], facing[k + 2]]);
        colors.set([color[0] * light, color[1] * light, color[2] * light], (at + i) * 3);
        const [s, t] = cell === null || own === undefined ? [0.5, 0.5] : [own[i * 2], own[i * 2 + 1]];
        uv[(at + i) * 2] = (x + s * width) / SHEET.width;
        uv[(at + i) * 2 + 1] = 1 - (y + (1 - t) * height) / SHEET.height;
      }
      if (geometry.index === null) for (let i = 0; i < count; i++) index[step++] = at + i;
      else for (let i = 0; i < geometry.index.count; i++) index[step++] = at + geometry.index.getX(i);
      at += count;
      geometry.dispose();
    }
    this.list = [];
    const whole = new THREE.BufferGeometry();
    whole.setAttribute("position", new THREE.BufferAttribute(position, 3));
    whole.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
    whole.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    whole.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    whole.setIndex(new THREE.BufferAttribute(index, 1));
    return new THREE.Mesh(whole, material);
  }
}
