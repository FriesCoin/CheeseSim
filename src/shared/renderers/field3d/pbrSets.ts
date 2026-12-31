// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * PBR texture sets for the drawn field's parts: color, normal, and occlusion with roughness, painted here so there are no
 * picture files. Molded plastic has pebbles, anodized aluminum a fine grain. Bare metal and CAD models have theirs in
 * surfaces.ts.
 */

import * as THREE from "three";

type PbrSet = { color: THREE.DataTexture; normal: THREE.DataTexture; orm: THREE.DataTexture };
type Kind = "molded" | "anodized";

const SIZE = 256;

/** Smooth noise that repeats, with `cells` x `cells` random values. The same every time. */
function noise(cells: number, seed: number) {
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const values = Array.from({ length: cells * cells }, random);
  const at = (x: number, y: number) => values[(y % cells) * cells + (x % cells)];
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (u: number, v: number) => {
    const x = Math.floor(u * cells);
    const y = Math.floor(v * cells);
    const f = ease(u * cells - x);
    const top = at(x, y) + (at(x + 1, y) - at(x, y)) * f;
    const low = at(x, y + 1) + (at(x + 1, y + 1) - at(x, y + 1)) * f;
    return top + (low - top) * ease(v * cells - y);
  };
}

function texture(data: Uint8Array): THREE.DataTexture {
  const map = new THREE.DataTexture(data, SIZE, SIZE);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  // coverWith squeezes v by the square root of 3
  map.repeat.set(1, Math.sqrt(3));
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}

function paintSet(kind: Kind): PbrSet {
  const molded = kind === "molded";
  const coarse = noise(molded ? 36 : 96, 11);
  const fine = noise(128, 23);
  const marks = noise(5, 37); // Smudges from handling
  const height = (u: number, v: number) => 0.65 * coarse(u, v) + 0.35 * fine(u, v);
  const relief = molded ? 1.6 : 0.7;
  const color = new Uint8Array(SIZE * SIZE * 4);
  const normal = new Uint8Array(SIZE * SIZE * 4);
  const orm = new Uint8Array(SIZE * SIZE * 4);
  const lean = new THREE.Vector3();
  for (let i = 0; i < SIZE * SIZE; i++) {
    const u = (i % SIZE) / SIZE;
    const v = Math.floor(i / SIZE) / SIZE;
    const h = height(u, v);
    const smudge = marks(u, v);
    const shade = 255 * Math.min(1, 0.95 + 0.06 * h + 0.03 * (smudge - 0.5));
    color.set([shade, shade, shade, 255], i * 4);
    lean.set(relief * (h - height(u + 1 / SIZE, v)), relief * (h - height(u, v + 1 / SIZE)), 1).normalize();
    normal.set([127.5 + 127.5 * lean.x, 127.5 + 127.5 * lean.y, 127.5 + 127.5 * lean.z, 255], i * 4);
    // Red = occlusion (hollows are darker), green = roughness
    const occlusion = 255 * Math.min(1, 0.82 + 0.3 * h);
    const roughness = 255 * Math.min(1, Math.max(0, 0.92 + 0.3 * (smudge - 0.5) - 0.1 * (h - 0.5)));
    orm.set([occlusion, roughness, 0, 255], i * 4);
  }
  return { color: texture(color), normal: texture(normal), orm: texture(orm) };
}

const sets: { [kind in Kind]?: PbrSet } = {};

/** Puts a set on a material without a picture of its own. Each set is painted once, when first needed. */
export function addPbrSet(material: THREE.MeshStandardMaterial) {
  const kind: Kind = material.metalness > 0 ? "anodized" : "molded";
  const set = (sets[kind] ??= paintSet(kind));
  material.map = set.color;
  material.normalMap = set.normal;
  material.normalScale.setScalar(0.6);
  material.aoMap = set.orm;
  // Marks from use that are already there stay
  material.roughnessMap ??= set.orm;
}
