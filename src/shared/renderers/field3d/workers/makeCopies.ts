// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import type { GraphicsMode } from "../../../Preferences";
import { FINE, ROUGH } from "../layers";
import thinOut, { DETAIL, ROUGH_DETAIL } from "../thinOut";

/** Flat things look the same with far fewer corners (m). */
const FLAT_DETAIL = 0.003;

/** The plate behind a sticker may have moved in front of it by that: puts the sticker a little farther out. */
export function pushOut(mesh: THREE.Mesh, mode: GraphicsMode): THREE.Mesh {
  const at = mesh.geometry.getAttribute("position");
  const out = mesh.geometry.getAttribute("normal");
  const by = DETAIL[mode] * 1.2;
  for (let i = 0; i < at.count; i++)
    at.setXYZ(i, at.getX(i) + out.getX(i) * by, at.getY(i) + out.getY(i) * by, at.getZ(i) + out.getZ(i) * by);
  return mesh;
}

/** A part of a CAD model the way it is drawn: as fine as the quality asks for, with a rough copy for its shadow (layers.ts). */
export function makeCopies(mesh: THREE.Mesh, mode: GraphicsMode): THREE.Mesh[] {
  const flat = mesh.name === "carpet";
  mesh.geometry = thinOut(mesh.geometry, flat ? Math.max(FLAT_DETAIL, DETAIL[mode]) : DETAIL[mode]);
  if (mode === "low-power") return [mesh];
  mesh.layers.set(FINE);
  // The floor is what the shadows fall on. Light goes through clear plastic, and its glare mirrored again would be a pale patch
  if (flat || mesh.name === "transparent") return [mesh];
  const rough = new THREE.Mesh(thinOut(mesh.geometry, ROUGH_DETAIL), mesh.material);
  rough.name = mesh.name;
  rough.layers.set(ROUGH);
  rough.castShadow = true;
  return [mesh, rough];
}
