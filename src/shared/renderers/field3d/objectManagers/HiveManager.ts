// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import type { GraphicsMode } from "../../../Preferences";
import { rotation3dToQuaternion } from "../../../geometry";
import { Alliance, HIVE_SHAPE } from "../../../physics/GamePresets";
import type { Field3dHive } from "../../Field3dRenderer";
import ObjectManager from "../ObjectManager";
import disposeObject from "../disposeObject";

/** It rests tipped 30 deg to one side. Flatter than this (the sine of it), it is on its way over. */
const RESTING = Math.sin((28 * Math.PI) / 180);

/** A HIVE, from the field's own model or drawn in code (BiobuzzField.ts), tipped the way the sim has it. */
export default class HiveManager extends ObjectManager<Field3dHive> {
  private group: THREE.Group | null = null;
  private alliance = "";
  private bar: THREE.Object3D | null = null;
  /** Which end is up (1 = away from the audience), and whether it is on its way over. */
  private upEnd = 0;
  private swinging = false;

  /**
   * @param getBar A HIVE, level and with its pivot at the origin (null = the field hasn't loaded, or has none to tip).
   * @param onTip It came down on the other side: where the mouth of the CELL that came down is, and which way that faces (world).
   */
  constructor(
    root: THREE.Object3D,
    mode: GraphicsMode,
    requestRender: () => void,
    private getBar: (alliance: Alliance) => THREE.Object3D | null,
    private onTip: (alliance: Alliance, at: THREE.Vector3, out: THREE.Vector3) => void
  ) {
    super(root, mode, requestRender);
  }

  dispose(): void {
    if (this.group === null) return;
    this.root.remove(this.group);
    this.group.clear();
    // The field's own belongs to the field
    if (this.bar !== null && this.getBar(this.alliance as Alliance) !== this.bar) disposeObject(this.bar);
    this.group = this.bar = null;
  }

  setObjectData({ alliance, pose }: Field3dHive): void {
    if (alliance !== this.alliance) this.dispose();
    this.alliance = alliance;
    if (this.group === null) {
      this.bar = this.getBar(alliance);
      if (this.bar === null) return;
      // Field frame -> the frame poses are given in (GamePresets.simToLogTranslation)
      this.bar.rotation.z = Math.PI / 2;
      this.group = new THREE.Group().add(this.bar);
      this.root.add(this.group);
    }
    this.group.position.set(...pose.translation);
    this.group.quaternion.copy(rotation3dToQuaternion(pose.rotation));
    this.watch(alliance);
  }

  private watch(alliance: Alliance) {
    /** From the pivot to that end's CELL mouth, in the field's frame. (The bar runs along -X here: see above.) */
    const toMouth = (end: number) =>
      new THREE.Vector3(-end * HIVE_SHAPE.mouth, 0, (HIVE_SHAPE.floor + HIVE_SHAPE.ridge) / 2).applyQuaternion(
        this.group!.quaternion
      );
    const high = new THREE.Vector3(-1, 0, 0).applyQuaternion(this.group!.quaternion).z;
    if (Math.abs(high) < RESTING) {
      this.swinging = true;
      return;
    }
    const end = Math.sign(high);
    // One that is just put back in its place didn't tip
    if (this.swinging && end === -this.upEnd) {
      this.group!.updateWorldMatrix(true, false);
      const frame = this.root.matrixWorld;
      const down = toMouth(-end);
      const at = down.clone().add(this.group!.position).applyMatrix4(frame);
      this.onTip(alliance, at, down.setZ(0).transformDirection(frame));
    }
    this.upEnd = end;
    this.swinging = false;
  }
}
