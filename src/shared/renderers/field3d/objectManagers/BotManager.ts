// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import WorkerManager from "../../../../hub/WorkerManager";
import type { GraphicsMode } from "../../../Preferences";
import { Pose3d, quaternionToRotation3d, rotation3dToQuaternion } from "../../../geometry";
import { uiFont } from "../../../themeColors";
import type { Field3dBot } from "../../Field3dRenderer";
import ObjectManager from "../ObjectManager";
import ResizableInstancedMesh from "../ResizableInstancedMesh";
import type { Seen } from "../levels";
import { dressSurfaces } from "../surfaces";
import { ALLIANCE_PAINT, DESIGNS } from "../workers/botDesigns";
import type { PackedBot } from "../workers/loadBots";
import { PackedMesh, unpackMesh } from "../workers/pack";
import { makeUnderneath } from "./underneath";

const ALLIANCE = { red: 0xd32020, blue: 0x1f70e0 };
/** Its name floats this high over the floor (m). */
const NAME_HEIGHT = 0.56;
/** Farther than this between two pictures and it didn't drive there (m). */
const JUMP = 0.4;

/** The robots of botDesigns.ts, made once for each quality. */
const made = new Map<GraphicsMode, Promise<PackedBot[]>>();
/** Which design each robot on a field has: no two the same, as long as there are enough. */
const taken = new WeakMap<THREE.Object3D, Map<BotManager, number>>();

/** Another robot on the field. Its name is over it, and a number in its alliance's color on its sides. */
export default class BotManager extends ObjectManager<Field3dBot> {
  /** Null while it is being made. */
  private design: PackedBot | null = null;
  private body: ResizableInstancedMesh | null = null;
  private wheels: ResizableInstancedMesh[] = [];
  /** By what they are called on the field. */
  private balls = new Map<string, ResizableInstancedMesh>();
  private ballsFrom: { [name: string]: THREE.Mesh[] } | null = null;
  private label: THREE.Sprite | null = null;
  private identity = "";
  /** Where it was, and how far each wheel has turned since (rad): front left, back right, front right, back left. */
  private last: { x: number; y: number; heading: number } | null = null;
  private turned = [0, 0, 0, 0];

  constructor(
    root: THREE.Object3D,
    mode: GraphicsMode,
    requestRender: () => void,
    /** The balls the field has now, by name. */
    private pieces: () => { [name: string]: THREE.Mesh[] }
  ) {
    super(root, mode, requestRender);
  }

  dispose(): void {
    taken.get(this.root)?.delete(this);
    this.identity = "";
    this.design = null;
    this.body?.dispose();
    this.body = null;
    this.wheels.forEach((wheel) => wheel.dispose());
    this.wheels = [];
    this.dropBalls();
    if (this.label === null) return;
    this.root.remove(this.label);
    this.label.material.map?.dispose();
    this.label.material.dispose();
    this.label = null;
  }

  private dropBalls() {
    // (They belong to the field)
    this.balls.forEach((balls) => balls.dispose(false, false));
    this.balls.clear();
  }

  look(seen: Seen): void {
    this.body?.look(seen);
    for (const wheel of this.wheels) wheel.look(seen);
    this.balls.forEach((balls) => balls.look(seen));
  }

  setObjectData({ name, alliance, pose, holding, nectar }: Field3dBot): void {
    const identity = alliance + name;
    if (identity !== this.identity) {
      this.dispose();
      this.identity = identity;
      this.label = makeLabel(name, alliance);
      this.root.add(this.label);
      void this.build(name, alliance, identity);
    }
    const turn = rotation3dToQuaternion(pose.rotation);
    const middle = new THREE.Vector3(...pose.translation);
    this.label!.position.set(middle.x, middle.y, NAME_HEIGHT);
    if (this.design === null) return;

    const { wheelAt, balls } = this.design;
    const on = (place: [number, number, number], also?: THREE.Quaternion): Pose3d => ({
      translation: new THREE.Vector3(...place).applyQuaternion(turn).add(middle).toArray(),
      rotation: quaternionToRotation3d(also === undefined ? turn : turn.clone().multiply(also))
    });
    this.body!.setPoses([pose]);
    this.roll(middle, 2 * Math.atan2(turn.z, turn.w));
    const [x, y, z] = wheelAt;
    const spun = this.turned.map((angle) => new THREE.Quaternion(0, Math.sin(angle / 2), 0, Math.cos(angle / 2)));
    this.wheels[0].setPoses([on([x, y, z], spun[0]), on([-x, -y, z], spun[1])]);
    this.wheels[1].setPoses([on([x, -y, z], spun[2]), on([-x, y, z], spun[3])]);

    const pieces = this.pieces();
    if (pieces !== this.ballsFrom) {
      this.dropBalls();
      this.ballsFrom = pieces;
    }
    const own = alliance === "red" ? "Nectar (Red)" : "Nectar (Blue)";
    for (const [kind, first, end] of [
      [own, 0, nectar],
      ["Pollen", nectar, holding]
    ] as const) {
      if (!this.balls.has(kind) && end > first && kind in pieces)
        this.balls.set(kind, new ResizableInstancedMesh(this.root, pieces[kind]));
      this.balls.get(kind)?.setPoses(balls.slice(first, end).map((place) => on(place)));
    }
  }

  /** Turns the wheels by as much as it drove: ahead, sideways and around. */
  private roll({ x, y }: THREE.Vector3, heading: number) {
    const { last, design } = this;
    this.last = { x, y, heading };
    if (last === null) return;
    const [dx, dy] = [x - last.x, y - last.y];
    if (Math.hypot(dx, dy) > JUMP) return;
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const ahead = dx * c + dy * s;
    const left = dy * c - dx * s;
    const [wx, wy, radius] = design!.wheelAt;
    const around = Math.atan2(Math.sin(heading - last.heading), Math.cos(heading - last.heading)) * (wx + wy);
    [ahead - left - around, ahead - left + around, ahead + left + around, ahead + left - around].forEach((far, i) => {
      this.turned[i] = (this.turned[i] + far / radius) % (2 * Math.PI);
    });
  }

  private async build(name: string, alliance: "red" | "blue", identity: string) {
    const { mode } = this;
    let number = 0;
    for (const letter of name) number = (number * 31 + letter.charCodeAt(0)) % 9973;
    const here = taken.get(this.root) ?? new Map<BotManager, number>();
    taken.set(this.root, here);
    const used = new Set(here.values());
    let which = number % DESIGNS.length;
    for (let i = 0; i < DESIGNS.length && used.has(which); i++) which = (which + 1) % DESIGNS.length;
    here.set(this, which);

    if (!made.has(mode)) made.set(mode, WorkerManager.request("../bundles/loadBots.js", { mode }));
    const design = (await made.get(mode)!)[which];
    if (this.identity !== identity) return; // Another robot by now
    const dress = (meshes: PackedMesh[], more: THREE.Mesh[] = []) => {
      const model = new THREE.Group().add(...meshes.map((packed) => unpackMesh(inColor(packed, alliance))), ...more);
      dressSurfaces(model, mode, "robot");
      return new ResizableInstancedMesh(this.root, [...model.children] as THREE.Mesh[]);
    };
    // (No team has a number that high)
    this.body = dress(design.body, [
      makeSigns(design.signs, 90000 + number, alliance),
      makeUnderneath(design.underneath)
    ]);
    this.wheels = design.wheels.map((wheel) => dress(wheel));
    this.last = null;
    this.design = design;
    this.requestRender();
  }
}

/** The same mesh, with the alliance's color where that belongs. */
function inColor(packed: PackedMesh, alliance: "red" | "blue"): PackedMesh {
  const { color } = packed.corners;
  if (color === undefined) return packed;
  const paint = new THREE.Color(ALLIANCE[alliance]).toArray().map((v) => Math.round(v * 255));
  const list = color.list.slice();
  const [r, g, b] = ALLIANCE_PAINT;
  for (let i = 0; i < list.length; i += color.size)
    if (list[i] === r && list[i + 1] === g && list[i + 2] === b) list.set(paint, i);
  return { ...packed, corners: { ...packed.corners, color: { ...color, list } } };
}

const css = (color: number) => "#" + color.toString(16).padStart(6, "0");

/** Its number, on all of its signs. */
function makeSigns(signs: [number, number, number][][], number: number, alliance: "red" | "blue"): THREE.Mesh {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [256, 104];
  const context = canvas.getContext("2d")!;
  context.fillStyle = css(ALLIANCE[alliance]);
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#ffffff";
  context.font = uiFont(84, 700);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(number.toString(), canvas.width / 2, canvas.height / 2 + 6, canvas.width - 14);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const at: number[] = [];
  const out: number[] = [];
  const uv: number[] = [];
  for (const corners of signs) {
    const [a, b, , d] = corners.map((corner) => new THREE.Vector3(...corner));
    const normal = b.sub(a).cross(d.sub(a)).normalize().negate();
    for (const i of [0, 2, 1, 0, 3, 2]) {
      at.push(...corners[i].map((v, k) => v + normal.getComponent(k) * 0.0008));
      out.push(...normal.toArray());
      uv.push(i === 1 || i === 2 ? 1 : 0, i < 2 ? 1 : 0);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(out, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map }));
  mesh.name = "picture";
  return mesh;
}

/** Its name on a plate that always faces the camera. */
function makeLabel(name: string, alliance: "red" | "blue"): THREE.Sprite {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  const font = uiFont(44, 600);
  context.font = font;
  canvas.width = Math.ceil(context.measureText(name).width) + 56;
  canvas.height = 72;
  context.fillStyle = css(ALLIANCE[alliance]);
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
