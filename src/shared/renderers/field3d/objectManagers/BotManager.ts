// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { rotation3dToQuaternion } from "../../../geometry";
import { TEAM } from "../../../team";
import { uiFont } from "../../../themeColors";
import type { Field3dBot } from "../../Field3dRenderer";
import ObjectManager from "../ObjectManager";
import disposeObject from "../disposeObject";

const IN = 0.0254;
const ALLIANCE = { red: 0xd32020, blue: 0x1f70e0 };

/** Another robot on the field, drawn in code: a square mecanum robot in its alliance's color, with its name over it. */
export default class BotManager extends ObjectManager<Field3dBot> {
  private group: THREE.Group | null = null;
  private balls: THREE.Mesh[] = [];
  private pollen: THREE.Material | null = null;
  private nectar: THREE.Material | null = null;
  private made = "";

  dispose(): void {
    if (this.group === null) return;
    this.root.remove(this.group);
    disposeObject(this.group);
    this.pollen?.dispose();
    this.nectar?.dispose();
    this.group = null;
    this.balls = [];
  }

  setObjectData({ name, alliance, pose, holding, nectar }: Field3dBot): void {
    const key = alliance + name;
    if (this.group === null || key !== this.made) {
      this.dispose();
      this.made = key;
      this.group = this.build(name, alliance);
      this.root.add(this.group);
    }
    this.group.position.set(...pose.translation);
    this.group.quaternion.copy(rotation3dToQuaternion(pose.rotation));
    this.balls.forEach((ball, i) => {
      ball.visible = i < holding;
      ball.material = i < nectar ? this.nectar! : this.pollen!;
    });
  }

  private build(name: string, alliance: "red" | "blue"): THREE.Group {
    const group = new THREE.Group();
    const material = (color: THREE.ColorRepresentation, more: THREE.MeshStandardMaterialParameters = {}) =>
      new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.1, ...more });
    const add = (geometry: THREE.BufferGeometry, look: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geometry, look);
      mesh.position.set(x * IN, y * IN, z * IN);
      mesh.castShadow = mesh.receiveShadow = !look.transparent;
      group.add(mesh);
      return mesh;
    };
    const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x * IN, y * IN, z * IN);
    const metal = material(0x4a4d57, { metalness: 0.5 });
    const dark = material(0x23242b);
    const bright = material(0x9a9daa);
    const green = material(TEAM.green);
    const color = material(ALLIANCE[alliance]);

    add(box(15, 11.4, 0.4), metal, 0, 0, 2.6);
    for (const side of [-1, 1]) {
      add(box(15.6, 0.3, 3), metal, 0, side * 5.8, 3.4);
      // The alliance's color, all the way round where bumpers would be
      add(box(16, 0.5, 1.6), color, 0, side * 7.8, 4.9);
      for (const end of [-1, 1]) {
        const wheel = add(
          new THREE.CylinderGeometry(2.05 * IN, 2.05 * IN, 1.5 * IN, 20),
          dark,
          end * 5,
          side * 6.9,
          2.05
        );
        // Mecanum rollers: a few bright ribs, slanted the way that wheel's are
        for (let i = 0; i < 8; i++) {
          const rib = new THREE.Mesh(box(0.35, 1.7, 0.35), bright);
          const angle = (i / 8) * 2 * Math.PI;
          rib.position.set(2 * IN * Math.cos(angle), 0, 2 * IN * Math.sin(angle));
          rib.rotation.set(0, -angle, side * end * 0.7);
          wheel.add(rib);
        }
      }
    }
    add(box(0.5, 16, 1.6), color, -7.8, 0, 4.9);
    // Intake across the front
    const roller = new THREE.CylinderGeometry(0.75 * IN, 0.75 * IN, 11 * IN, 14);
    add(roller, green, 7.1, 0, 3.4);
    add(roller, green, 5.4, 0, 5.2);

    // Hopper: see-through, so you can count what it carries
    add(box(8.4, 8.4, 8), material(0xffffff, { transparent: true, opacity: 0.16, depthWrite: false }), -2, 0, 9);
    for (const [x, y] of [
      [-6.2, -4.2],
      [-6.2, 4.2],
      [2.2, -4.2],
      [2.2, 4.2]
    ])
      add(box(0.6, 0.6, 9), metal, x, y, 8.6);
    this.pollen = material(0xf2ce1e, { roughness: 0.4 });
    this.nectar = material(ALLIANCE[alliance], { roughness: 0.4 });
    const ball = new THREE.SphereGeometry(1.4 * IN, 18, 12);
    this.balls = [
      [-3.8, -1.8, 6.6],
      [-0.2, 1.7, 6.6],
      [-3.7, 1.9, 9],
      [-0.4, -1.6, 9.2]
    ].map(([x, y, z]) => add(ball, this.pollen!, x, y, z));

    // Shooter: a flywheel between two plates, tipped up
    const shooter = new THREE.Group();
    shooter.position.set(3.4 * IN, 0, 12.6 * IN);
    shooter.rotation.y = -0.45;
    for (const side of [-1, 1]) {
      const plate = new THREE.Mesh(box(5, 0.3, 4.4), color);
      plate.position.y = side * 2.2 * IN;
      shooter.add(plate);
    }
    shooter.add(new THREE.Mesh(new THREE.CylinderGeometry(1.7 * IN, 1.7 * IN, 3.6 * IN, 22), dark));
    group.add(shooter);
    this.joinUp(group);

    const label = this.label(name, alliance);
    label.position.z = 22 * IN;
    group.add(label);
    return group;
  }

  /** One mesh for all that looks the same: 6 things to draw instead of 70. Not the balls, they come and go. */
  private joinUp(group: THREE.Group) {
    group.updateMatrixWorld(true);
    const looks = new Map<THREE.Material, THREE.BufferGeometry[]>();
    group.traverse((mesh) => {
      if (!(mesh instanceof THREE.Mesh) || this.balls.includes(mesh)) return;
      if (!looks.has(mesh.material)) looks.set(mesh.material, []);
      looks.get(mesh.material)!.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
    });
    for (const child of [...group.children]) if (!this.balls.includes(child as THREE.Mesh)) group.remove(child);
    for (const [look, parts] of looks) {
      const mesh = new THREE.Mesh(mergeGeometries(parts)!, look);
      mesh.castShadow = mesh.receiveShadow = !look.transparent;
      group.add(mesh);
    }
  }

  /** Its name on a plate that always faces the camera. */
  private label(name: string, alliance: "red" | "blue"): THREE.Sprite {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d")!;
    const font = uiFont(44, 600);
    context.font = font;
    canvas.width = Math.ceil(context.measureText(name).width) + 56;
    canvas.height = 72;
    context.fillStyle = "#" + ALLIANCE[alliance].toString(16).padStart(6, "0");
    context.beginPath();
    context.roundRect(2, 2, canvas.width - 4, canvas.height - 4, 34);
    context.fill();
    context.font = font;
    context.fillStyle = "#ffffff";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(name, canvas.width / 2, canvas.height / 2 + 2);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
    const height = 0.1;
    sprite.scale.set((height * canvas.width) / canvas.height, height, 1);
    return sprite;
  }
}
