// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import type { GraphicsMode } from "../../../Preferences";
import { rotation3dToQuaternion } from "../../../geometry";
import type { Alliance } from "../../../physics/GamePresets";
import type { Field3dHive } from "../../Field3dRenderer";
import ObjectManager from "../ObjectManager";
import disposeObject from "../disposeObject";
import { LEVELS, Seen, chooseLevels } from "../levels";

/** A HIVE, from the field's own model or drawn in code (BiobuzzField.ts), tipped the way the sim has it. */
export default class HiveManager extends ObjectManager<Field3dHive> {
  private group: THREE.Group | null = null;
  private alliance = "";
  private bar: THREE.Object3D | null = null;

  /** @param getBar A HIVE, level and with its pivot at the origin (null = the field hasn't loaded, or has none to tip). */
  constructor(
    root: THREE.Object3D,
    mode: GraphicsMode,
    requestRender: () => void,
    private getBar: (alliance: Alliance) => THREE.Object3D | null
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

  look(seen: Seen): void {
    if (this.bar !== null) chooseLevels(this.bar.children, LEVELS[this.mode], seen);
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
  }
}
