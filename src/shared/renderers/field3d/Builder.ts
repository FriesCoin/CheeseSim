// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Puts the drawn field's parts together (BiobuzzField.ts, RealHive.ts): boxes, tubes and pictures, one mesh for each look. */

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { GraphicsMode } from "../../Preferences";

export type Look = {
  color: number;
  opacity?: number;
  shininess?: number;
  map?: THREE.Texture;
  /** Cinematic only. How metallic and how rough (0 to 1), and marks from use: a picture of where it is rougher. */
  metal?: number;
  rough?: number;
  wear?: THREE.Texture;
};

/** What a look is made of: physically based in Cinematic, which lights everything by its surroundings, plain otherwise. */
export function makeLook(look: Look, mode: GraphicsMode): THREE.Material {
  const clear = look.opacity !== undefined;
  const shared = {
    color: look.color,
    map: look.map ?? null,
    transparent: clear,
    opacity: look.opacity ?? 1,
    depthWrite: !clear,
    side: clear ? THREE.DoubleSide : THREE.FrontSide
  };
  if (mode !== "cinematic")
    return new THREE.MeshPhongMaterial({ ...shared, shininess: look.shininess ?? 30, specular: 0x333333 });
  return new THREE.MeshPhysicalMaterial({
    ...shared,
    metalness: look.metal ?? 0,
    roughness: look.rough ?? (clear ? 0.08 : 0.5),
    roughnessMap: look.wear ?? null,
    clearcoat: clear ? 1 : 0,
    clearcoatRoughness: 0.04,
    // See-through parts reflect as much as solid ones do, but are drawn that much fainter
    envMapIntensity: clear ? 0.9 : look.metal !== undefined ? 1.1 : 0.5
  });
}

/** Reflections as strong as the look asks for: a material only decides that itself once it has the surroundings' picture. */
export function reflectSurroundings(mesh: THREE.Mesh) {
  const material = mesh.material;
  if (!(material instanceof THREE.MeshPhysicalMaterial)) return;
  mesh.onBeforeRender = (_, scene) => {
    if (material.envMap === scene.environment) return;
    material.envMap = scene.environment;
    material.needsUpdate = true;
  };
}

/** Collects boxes and tubes, and makes one mesh for each look: far fewer things for the graphics card to draw. */
export class Builder {
  private parts = new Map<Look, THREE.BufferGeometry[]>();

  add(look: Look, geometry: THREE.BufferGeometry) {
    const plain = geometry.index === null ? geometry : geometry.toNonIndexed();
    if (!this.parts.has(look)) this.parts.set(look, []);
    this.parts.get(look)!.push(plain);
  }

  box(look: Look, x: [number, number], y: [number, number], z: [number, number]) {
    const geometry = new THREE.BoxGeometry(x[1] - x[0], y[1] - y[0], z[1] - z[0]);
    this.add(look, geometry.translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2));
  }

  /** A round bar from one point to another. */
  tube(look: Look, from: [number, number, number], to: [number, number, number], radius: number, sides = 12) {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const along = b.clone().sub(a);
    const geometry = new THREE.CylinderGeometry(radius, radius, along.length(), sides);
    geometry.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize())
    );
    const middle = a.add(b).multiplyScalar(0.5);
    this.add(look, geometry.translate(middle.x, middle.y, middle.z));
  }

  build(mode: GraphicsMode): THREE.Group {
    const group = new THREE.Group();
    for (const [look, geometries] of this.parts) {
      const clear = look.opacity !== undefined;
      const mesh = new THREE.Mesh(mergeGeometries(geometries), makeLook(look, mode));
      geometries.forEach((geometry) => geometry.dispose());
      reflectSurroundings(mesh);
      mesh.castShadow = !clear;
      mesh.receiveShadow = !clear;
      if (clear) mesh.name = "transparent";
      else if (look.metal === 1) mesh.name = "metal";
      // Glass goes on last, over what is behind it
      if (clear) mesh.renderOrder = 1;
      group.add(mesh);
    }
    return group;
  }
}

export const METAL: Look = { color: 0xd5d7db, shininess: 90, metal: 1, rough: 0.38 };
export const DARK: Look = { color: 0x34303d, shininess: 50, metal: 0.6, rough: 0.45 };
export const WHITE: Look = { color: 0xf3f0f7, rough: 0.55 };

export function canvasTexture(
  size: [number, number],
  draw: (ctx: CanvasRenderingContext2D) => void
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = size;
  draw(canvas.getContext("2d")!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A flat picture. Its normal is +Z and its top is +Y until it is turned. */
export function plate(
  size: readonly [number, number],
  canvas: HTMLCanvasElement | null,
  mode: GraphicsMode
): THREE.Mesh {
  const material = makeLook({ color: 0xffffff, rough: 0.55 }, mode) as THREE.MeshPhongMaterial;
  if (canvas !== null) {
    material.map = new THREE.CanvasTexture(canvas);
    material.map.colorSpace = THREE.SRGBColorSpace;
    material.map.anisotropy = 8;
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(...size), material);
  reflectSurroundings(mesh);
  return mesh;
}

/** Lays a repeating picture over a geometry at one size, whichever way each face points (meters per repeat). */
export function coverWith(geometry: THREE.BufferGeometry, repeat: number): THREE.BufferGeometry {
  const flat = geometry.index === null ? geometry : geometry.toNonIndexed();
  const position = flat.getAttribute("position");
  const normal = flat.getAttribute("normal");
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const [nx, ny, nz] = [normal.getX(i), normal.getY(i), normal.getZ(i)].map(Math.abs);
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const [u, v] = nx >= ny && nx >= nz ? [y, z] : ny >= nz ? [x, z] : [x, y];
    uv[i * 2] = u / repeat;
    uv[i * 2 + 1] = v / (repeat * Math.sqrt(3));
  }
  flat.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return flat;
}
