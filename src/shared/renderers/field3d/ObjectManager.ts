// Copyright (c) 2021-2026 Littleton Robotics
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import type { GraphicsMode } from "../../Preferences";
import type { Field3dObject } from "../Field3dRenderer";

export default abstract class ObjectManager<ObjectType extends Field3dObject> {
  protected root: THREE.Object3D;
  protected mode: GraphicsMode;
  protected requestRender: () => void;
  protected resolution = new THREE.Vector2();

  constructor(root: THREE.Object3D, mode: GraphicsMode, requestRender: () => void) {
    this.root = root;
    this.mode = mode;
    this.requestRender = requestRender;
  }

  /** Removes the objects from the scene and disposes of all resources. */
  abstract dispose(): void;

  /** Updates the canvas resolution. */
  setResolution(resolution: THREE.Vector2): void {
    this.resolution = resolution;
  }

  /** Updates the state of the objects based on a command. */
  abstract setObjectData(object: ObjectType): void;
}
