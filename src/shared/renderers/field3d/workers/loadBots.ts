// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import type { GraphicsMode } from "../../../Preferences";
import { DESIGNS, WHEEL_RADIUS, signCorners } from "./botDesigns";
import Daylight, { Solid, Underneath } from "./daylight";
import { makeCopies } from "./makeCopies";
import { PackedMesh, packMesh } from "./pack";

type Place = [number, number, number];

/** One of the other robots, ready to draw. In its own frame, meters: x ahead, y left, z up. */
export type PackedBot = {
  body: PackedMesh[];
  /** Two kinds, around their own middle: front left and back right, then front right and back left. */
  wheels: [PackedMesh[], PackedMesh[]];
  /** The middle of the front left one. */
  wheelAt: Place;
  balls: Place[];
  /** The corners of its signs, from the top left one around to the right. */
  signs: Place[][];
  underneath: Underneath;
};

const IN = 0.0254;
/** From across the field they are small: even fewer details (m). */
const COARSER = [0.006];
/** They are made of a few large plates: that many corners more would be too many for the light on them. */
const LIGHT_DETAIL = 0.0075;

self.onmessage = (event) => {
  self.onmessage = null;
  const { id, payload } = event.data;
  const mode: GraphicsMode = payload.mode;
  const transfer: Transferable[] = [];
  const bots = DESIGNS.map((make): PackedBot => {
    const design = make();
    const mesh = (geometry: THREE.BufferGeometry, name: string) => {
      const made = new THREE.Mesh(geometry);
      made.name = name;
      return made;
    };
    const body = makeCopies([mesh(design.solid, "normal"), mesh(design.clear, "transparent")], mode, {
      hidden: true,
      coarser: COARSER
    });
    const wheels = design.wheels.map((wheel) => makeCopies([mesh(wheel, "normal")], mode, { hidden: true }));
    const [x, y] = design.wheelAt.map((v) => v * IN);
    const z = WHEEL_RADIUS * IN;
    const at = (ahead: 1 | -1, left: 1 | -1) => new THREE.Matrix4().makeTranslation(ahead * x, left * y, z);

    // What light gets where
    const light = ({ userData }: THREE.Mesh) => Math.max(LIGHT_DETAIL, userData.detail);
    const rough = (meshes: THREE.Mesh[], rest: THREE.Matrix4): Solid[] => {
      const shadow = meshes.filter(({ name }) => name === "shadow");
      const those = shadow.length > 0 ? shadow : meshes.filter(({ userData }) => userData.detail !== undefined);
      return those.map(({ geometry }) => ({ geometry, rest }));
    };
    const still = new THREE.Matrix4();
    const daylight = Daylight.in([
      ...rough(body, still),
      ...[at(1, 1), at(-1, -1)].flatMap((rest) => rough(wheels[0], rest)),
      ...[at(1, -1), at(-1, 1)].flatMap((rest) => rough(wheels[1], rest))
    ])!;
    for (const copy of body)
      if (copy.userData.detail !== undefined) copy.geometry = daylight.put(copy.geometry, still, null, light(copy));
    wheels.forEach((copies, i) => {
      const through = new THREE.Vector3(x, i === 0 ? y : -y, z);
      for (const copy of copies)
        if (copy.userData.detail !== undefined)
          copy.geometry = daylight.put(copy.geometry, at(1, i === 0 ? 1 : -1), { through, along: 1 }, light(copy));
    });
    const underneath = daylight.underneath();
    transfer.push(underneath.data.buffer);
    const pack = (meshes: THREE.Mesh[]) => meshes.map((one) => packMesh(one, transfer));
    return {
      body: pack(body),
      wheels: [pack(wheels[0]), pack(wheels[1])],
      wheelAt: [x, y, z],
      balls: design.balls.map((ball) => ball.map((v) => v * IN) as Place),
      signs: design.signs.map((sign) => signCorners(sign).map((corner) => corner.toArray())),
      underneath
    };
  });
  // @ts-expect-error
  self.postMessage({ id, payload: bots }, transfer);
};
