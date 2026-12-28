// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import { rotation3dToQuaternion } from "../../../geometry";
import type { Field3dHive } from "../../Field3dRenderer";
import { makeHiveBar } from "../BiobuzzField";
import ObjectManager from "../ObjectManager";
import disposeObject from "../disposeObject";

/** A HIVE bar of the drawn field (BiobuzzField.ts), tipped the way the sim has it. */
export default class HiveManager extends ObjectManager<Field3dHive> {
  private group: THREE.Group | null = null;
  private alliance = "";

  dispose(): void {
    if (this.group === null) return;
    this.root.remove(this.group);
    disposeObject(this.group);
    this.group = null;
  }

  setObjectData({ alliance, pose }: Field3dHive): void {
    if (this.group === null || alliance !== this.alliance) {
      this.dispose();
      this.alliance = alliance;
      const bar = makeHiveBar(alliance);
      // Field frame -> the frame poses are given in (GamePresets.simToLogTranslation)
      bar.rotation.z = Math.PI / 2;
      this.group = new THREE.Group().add(bar);
      this.root.add(this.group);
    }
    this.group.position.set(...pose.translation);
    this.group.quaternion.copy(rotation3dToQuaternion(pose.rotation));
  }
}
