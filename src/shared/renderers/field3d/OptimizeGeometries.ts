// Copyright (c) 2021-2026 Littleton Robotics
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import * as BufferGeometryUtils from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { GraphicsMode } from "../../Preferences";
import { getSpiralIndex } from "../../util";
import disposeObject from "./disposeObject";

const LOW_POWER_MAX_RADIUS = 0.02;
const STANDARD_MAX_RADIUS = 0.01;
const CINEMATIC_MAX_RADIUS = 0.005;

/**
 * The original (CAD) name of a mesh. GLTFLoader renames nodes ("am-5883: Panel Sticker" becomes "am-5883_Panel_Sticker",
 * spaces and colons are changed) and keeps the original in userData.name, so match on that.
 */
export function getMeshLabel(mesh: THREE.Object3D): string {
  const original = mesh.userData?.name;
  return typeof original === "string" ? original : mesh.name;
}

/**
 * First AprilTag ID of the four-tag cluster on each BIOBUZZ HIVE goal's tag plate (from the FTC SDK's
 * AprilTagGameDatabase.getBioBuzzTagLibrary(): RED SCORING 30-33, RED AUDIENCE 34-37, BLUE AUDIENCE 38-41,
 * BLUE SCORING 42-45). Null when the mesh is not one of the plates ("... Goal April Tag (Audience|Scoring)").
 */
export function getAprilTagPlateFirstId(label: string): number | null {
  const text = label.toLowerCase();
  if (!text.includes("goal april tag")) return null;
  const blue = text.includes("blue");
  const red = text.includes("red");
  const audience = text.includes("audience");
  const scoring = text.includes("scoring");
  if (red && scoring) return 30;
  if (red && audience) return 34;
  if (blue && audience) return 38;
  if (blue && scoring) return 42;
  return null;
}

/** Colors that are bare metal in FIRST's field model: every part there says it is metal, plastic too. */
const METAL_COLORS = new Set([0xe6e6e6, 0xb3b3b3, 0x9aa5af, 0x999999]);

/** What a material in a robot's CAD can be called to look like that (tools/robot/dress.ts). */
const METAL = "Metal";
const CARBON = "Carbon fiber";

/**
 * Only the outside of a part is drawn (surfaces.ts), and that is all one ever sees of a solid one. Anything else gets its other side
 * too: a single sheet, or a part whose surface faces in.
 */
export function closeUp(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const index = geometry.getIndex();
  const count = index?.count ?? position.count;
  const corner = (k: number) => (index === null ? k : index.getX(k));
  // Everything that faces one way is made up for by what faces the other way, all around a solid. And it has an inside
  let [x, y, z, all, volume] = [0, 0, 0, 0, 0];
  for (let k = 0; k + 2 < count; k += 3) {
    const a = corner(k);
    const b = corner(k + 1);
    const c = corner(k + 2);
    const px = position.getX(a);
    const py = position.getY(a);
    const pz = position.getZ(a);
    const ux = position.getX(b) - px;
    const uy = position.getY(b) - py;
    const uz = position.getZ(b) - pz;
    const vx = position.getX(c) - px;
    const vy = position.getY(c) - py;
    const vz = position.getZ(c) - pz;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    if (nx * normal.getX(a) + ny * normal.getY(a) + nz * normal.getZ(a) < 0) [nx, ny, nz] = [-nx, -ny, -nz];
    x += nx;
    y += ny;
    z += nz;
    all += Math.sqrt(nx * nx + ny * ny + nz * nz);
    volume += px * nx + py * ny + pz * nz;
  }
  if (volume > 0 && Math.sqrt(x * x + y * y + z * z) < 0.02 * all) return geometry;

  const corners = position.count;
  const both = new THREE.BufferGeometry();
  for (const [name, attribute, sign] of [
    ["position", position, 1],
    ["normal", normal, -1]
  ] as const) {
    const list = new Float32Array(corners * 6);
    for (let i = 0; i < corners * 3; i++) {
      list[i] = attribute.getComponent(Math.floor(i / 3), i % 3);
      list[corners * 3 + i] = sign * list[i];
    }
    both.setAttribute(name, new THREE.BufferAttribute(list, 3));
  }
  const color = geometry.getAttribute("color");
  if (color instanceof THREE.BufferAttribute) {
    const list = new Uint8Array(corners * 6);
    list.set(color.array);
    list.set(color.array, corners * 3);
    both.setAttribute("color", new THREE.BufferAttribute(list, 3, true));
  }
  // Which way around doesn't matter: thinOut puts that right
  if (index !== null) {
    const triangles = new Uint32Array(count * 2);
    for (let k = 0; k < count; k++) {
      triangles[k] = index.getX(k);
      triangles[count + k] = corners + triangles[k];
    }
    both.setIndex(new THREE.BufferAttribute(triangles, 1));
  }
  return both;
}

/** The page gives everything its real material (surfaces.ts), going by the mesh's name. */
const NO_MATERIAL = new THREE.MeshBasicMaterial();

export default function optimizeGeometries(
  object: THREE.Object3D,
  mode: GraphicsMode,
  enableSimplification = true,
  slicingSize?: number,
  /** Keep what FIRST's field model has in bare metal apart, so it can look like it (surfaces.ts). */
  splitMetal = false
): {
  normal: THREE.Mesh[];
  metal: THREE.Mesh[];
  carbon: THREE.Mesh[];
  /** With a picture on them, which is still in their material. */
  pictures: THREE.Mesh[];
  transparent: THREE.Mesh[];
  carpet: THREE.Mesh[];
  /** The HIVE frame's two sticker plates, kept apart so they can carry the BIOBUZZ sign (every render mode). */
  sign: THREE.Mesh[];
  /** The four HIVE goal tag plates, kept apart so they can carry real AprilTags. Named "aprilTag_<first id>". */
  aprilTags: THREE.Mesh[];
} {
  let geometries = getGeometries(object, mode, enableSimplification, slicingSize, splitMetal);

  let normalMeshes: THREE.Mesh[] = [];
  let metalMeshes: THREE.Mesh[] = [];
  let transparentMeshes: THREE.Mesh[] = [];
  let carpetMeshes: THREE.Mesh[] = [];
  geometries.normal.forEach((group) => {
    if (group.length > 0) {
      let geometry = BufferGeometryUtils.mergeGeometries(group, false);
      if (geometry !== null) {
        let mesh = new THREE.Mesh(geometry, NO_MATERIAL);
        normalMeshes.push(mesh);
        mesh.name = "normal";
      }
    }
  });
  const carbonMeshes: THREE.Mesh[] = [];
  for (const [name, groups, meshes] of [
    ["metal", geometries.metal, metalMeshes],
    ["carbon", geometries.carbon, carbonMeshes]
  ] as const)
    for (const group of groups) {
      const geometry = group.length > 0 ? BufferGeometryUtils.mergeGeometries(group, false) : null;
      if (geometry === null) continue;
      const mesh = new THREE.Mesh(geometry, NO_MATERIAL);
      mesh.name = name;
      meshes.push(mesh);
    }
  geometries.transparent.forEach((group) => {
    if (group.length > 0) {
      let geometry = BufferGeometryUtils.mergeGeometries(group, false);
      if (geometry !== null) {
        let mesh = new THREE.Mesh(geometry, NO_MATERIAL);
        transparentMeshes.push(mesh);
        mesh.name = "transparent";
      }
    }
  });
  geometries.carpet.forEach((group) => {
    if (group.length > 0) {
      let geometry = BufferGeometryUtils.mergeGeometries(group, false);
      if (geometry !== null) {
        let mesh = new THREE.Mesh(geometry, NO_MATERIAL);
        carpetMeshes.push(mesh);
        mesh.name = "carpet";
      }
    }
  });
  let signMeshes: THREE.Mesh[] = [];
  geometries.sign.forEach((geometry) => {
    let mesh = new THREE.Mesh(geometry, NO_MATERIAL);
    mesh.name = "sign";
    signMeshes.push(mesh);
  });
  let aprilTagMeshes: THREE.Mesh[] = [];
  geometries.aprilTags.forEach((plate) => {
    let mesh = new THREE.Mesh(plate.geometry, NO_MATERIAL);
    mesh.name = "aprilTag_" + plate.firstId.toString();
    aprilTagMeshes.push(mesh);
  });
  disposeObject(object);
  return {
    normal: normalMeshes,
    metal: metalMeshes,
    carbon: carbonMeshes,
    pictures: geometries.pictures,
    transparent: transparentMeshes,
    carpet: carpetMeshes,
    sign: signMeshes,
    aprilTags: aprilTagMeshes
  };
}

function getGeometries(
  object: THREE.Object3D,
  mode: GraphicsMode,
  enableSimplification: boolean,
  slicingSize: number | undefined,
  splitMetal: boolean
): {
  normal: THREE.BufferGeometry[][];
  metal: THREE.BufferGeometry[][];
  carbon: THREE.BufferGeometry[][];
  pictures: THREE.Mesh[];
  transparent: THREE.BufferGeometry[][];
  carpet: THREE.BufferGeometry[][];
  sign: THREE.BufferGeometry[];
  aprilTags: { geometry: THREE.BufferGeometry; firstId: number }[];
} {
  let sign: THREE.BufferGeometry[] = [];
  let aprilTags: { geometry: THREE.BufferGeometry; firstId: number }[] = [];
  let normal: THREE.BufferGeometry[][] = [];
  let metal: THREE.BufferGeometry[][] = [];
  const carbon: THREE.BufferGeometry[][] = [];
  const pictures: THREE.Mesh[] = [];
  let transparent: THREE.BufferGeometry[][] = [];
  let carpet: THREE.BufferGeometry[][] = [];

  let totalCount = 0;
  object.traverse((object) => {
    totalCount++;

    if (object.type === "Mesh") {
      let mesh = object as THREE.Mesh;
      let geometry = mesh.geometry.clone();
      mesh.updateWorldMatrix(true, false);
      geometry.applyMatrix4(mesh.matrixWorld);

      const picture = ([mesh.material].flat()[0] as THREE.MeshStandardMaterial).map;
      if (picture && geometry.hasAttribute("uv") && geometry.hasAttribute("normal")) {
        const pictured = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: picture }));
        pictured.name = "picture";
        pictures.push(pictured);
        return;
      }

      // Remove unused attributes (interferes with merge)
      let attributeNames = Object.keys(geometry.attributes);
      if (!attributeNames.includes("normal") || !attributeNames.includes("position")) {
        // Doesn't include required attributes, remove
        return;
      }
      attributeNames.forEach((name) => {
        if (name !== "normal" && name !== "position") {
          geometry.deleteAttribute(name);
        }
      });

      // Apply color from material as attribute
      let isTransparent = false;
      let isMetal = false;
      if (!Array.isArray(mesh.material)) {
        isTransparent = mesh.material.transparent && mesh.material.opacity < 0.75;
        if ("color" in mesh.material) {
          isMetal = splitMetal
            ? METAL_COLORS.has((mesh.material.color as THREE.Color).getHex())
            : mesh.material.name === METAL;
          let rgb = (mesh.material.color as THREE.Color).toArray().map((v) => v * 255);

          const numVerts = geometry.getAttribute("position").count;
          const itemSize = 3; // r, g, b
          const colors = new Uint8Array(itemSize * numVerts);

          colors.forEach((_, ndx) => {
            colors[ndx] = rgb[ndx % 3];
          });

          const normalized = true;
          const colorAttrib = new THREE.BufferAttribute(colors, itemSize, normalized);
          geometry.setAttribute("color", colorAttrib);
        }
      }

      // Apply simplification
      let include = true;
      let vertices: THREE.Vector3[] = [];
      let center = new THREE.Vector3();
      for (let i = 0; i < geometry.attributes.position.count; i++) {
        let vertex = new THREE.Vector3(
          geometry.attributes.position.getX(i),
          geometry.attributes.position.getY(i),
          geometry.attributes.position.getZ(i)
        );
        vertices.push(vertex);
        center.add(vertex);
      }
      center.divideScalar(vertices.length);
      let maxRadius = vertices.reduce((prev, vertex) => {
        let dist = vertex.distanceTo(center);
        return dist > prev ? dist : prev;
      }, 0);
      if (enableSimplification && !mesh.name.includes("NOSIMPLIFY")) {
        switch (mode) {
          case "low-power":
            if (maxRadius < LOW_POWER_MAX_RADIUS) include = false;
            break;
          case "standard":
            if (maxRadius < STANDARD_MAX_RADIUS) include = false;
            break;
          case "cinematic":
            if (maxRadius < CINEMATIC_MAX_RADIUS) include = false;
            break;
        }
      }

      // The HIVE sticker plates and tag plates stay separate meshes in every mode (FtcFieldDetail gives them the
      // BIOBUZZ sign and the real AprilTags)
      const label = getMeshLabel(mesh);
      if (label.includes("Panel Sticker")) {
        sign.push(geometry);
        return;
      }
      const plateFirstId = getAprilTagPlateFirstId(label);
      if (plateFirstId !== null) {
        aprilTags.push({ geometry: geometry, firstId: plateFirstId });
        return;
      }

      // Save final geometry
      if (include) {
        // (The ready-made robot has only sides that show: tools/robot/dress.ts)
        if (!isTransparent && mesh.userData.onlySeen !== true) geometry = closeUp(geometry);
        let outputIndex = 0;
        if (slicingSize !== undefined && maxRadius * 2 < slicingSize) {
          outputIndex = 1 + getSpiralIndex(Math.floor(center.x / slicingSize), Math.floor(center.y / slicingSize));
        }
        if (mesh.name.toLowerCase().includes("carpet")) {
          while (carpet.length < outputIndex + 1) {
            carpet.push([]);
          }
          carpet[outputIndex].push(geometry);
        } else if (isTransparent) {
          while (transparent.length < outputIndex + 1) {
            transparent.push([]);
          }
          transparent[outputIndex].push(geometry);
        } else if (!Array.isArray(mesh.material) && mesh.material.name === CARBON) {
          while (carbon.length < outputIndex + 1) {
            carbon.push([]);
          }
          carbon[outputIndex].push(geometry);
        } else if (isMetal) {
          while (metal.length < outputIndex + 1) {
            metal.push([]);
          }
          metal[outputIndex].push(geometry);
        } else {
          while (normal.length < outputIndex + 1) {
            normal.push([]);
          }
          normal[outputIndex].push(geometry);
        }
      }
    }
  });

  return {
    normal: normal,
    metal: metal,
    carbon,
    pictures,
    transparent: transparent,
    carpet: carpet,
    sign: sign,
    aprilTags: aprilTags
  };
}
