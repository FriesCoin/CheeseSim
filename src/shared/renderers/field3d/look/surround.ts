// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Strings of warm bulbs on posts around the field, planted in the moon (MoonArena). Z up, field center at the origin.
 */

import * as THREE from "three";
import { TEAM } from "../../../team";
import { SURROUND_SIDE } from "./FloorMirror";

/** Where the posts stand (m from the field's center). */
const POST_X = 4.9;
const POST_Y = 3.7;
const POST_HEIGHT = 2.5;
const GROUND_Z = -0.03;
/** How far the middle of a string hangs, per meter of its length. */
const SAG = 0.055;
const BULBS_PER_METER = 1.9;

function sagPoint(a: THREE.Vector3, b: THREE.Vector3, t: number): THREE.Vector3 {
  const p = new THREE.Vector3().lerpVectors(a, b, t);
  p.z -= SAG * a.distanceTo(b) * 4 * t * (1 - t);
  return p;
}

/** A soft round glow for the bulbs. */
function makeGlow(size = 64): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,240,205,1)");
  g.addColorStop(0.18, "rgba(255,206,120,0.65)");
  g.addColorStop(0.5, "rgba(255,150,60,0.16)");
  g.addColorStop(1, "rgba(255,120,30,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

type Lit = (options: THREE.MeshPhongMaterialParameters) => THREE.Material;

/** One side: its posts and strings, hidden while the camera is out past it so they never block the view. */
type Edge = { group: THREE.Group; normal: THREE.Vector2; reach: number };

export default class Surround {
  readonly group = new THREE.Group();
  private edges: Edge[] = [];
  private camera = new THREE.Vector3();

  constructor(private lit: Lit) {
    const materials = this.makeMaterials();
    const [x, y] = [POST_X, POST_Y];
    this.addEdge(new THREE.Vector2(0, -1), [-x, -y], [x, -y], materials);
    this.addEdge(new THREE.Vector2(1, 0), [x, -y], [x, y], materials);
    this.addEdge(new THREE.Vector2(0, 1), [x, y], [-x, y], materials);
    this.addEdge(new THREE.Vector2(-1, 0), [-x, y], [-x, -y], materials);
  }

  /** Hides the sides between the camera and the field. */
  update(camera: THREE.Camera) {
    camera.getWorldPosition(this.camera);
    this.group.worldToLocal(this.camera);
    for (const { group, normal, reach } of this.edges) {
      group.visible = this.camera.x * normal.x + this.camera.y * normal.y < reach - 1;
    }
  }

  private makeMaterials() {
    return {
      post: this.lit({ color: 0x4a3a6b }),
      cap: this.lit({ color: TEAM.green }),
      wire: new THREE.LineBasicMaterial({ color: 0x1a1228 }),
      bulb: new THREE.MeshBasicMaterial({ color: 0xffe2a8 }),
      glow: new THREE.PointsMaterial({
        map: makeGlow(),
        size: 0.34,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      })
    };
  }

  /** Two posts with a string between them: a wire with bulbs along it. */
  private addEdge(
    normal: THREE.Vector2,
    from: [number, number],
    to: [number, number],
    materials: ReturnType<Surround["makeMaterials"]>
  ) {
    const group = new THREE.Group();
    for (const [px, py] of [from, to]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.045, POST_HEIGHT, 10).rotateX(Math.PI / 2),
        materials.post
      );
      post.position.set(px, py, POST_HEIGHT / 2 + GROUND_Z);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 10), materials.cap);
      cap.position.set(px, py, POST_HEIGHT + GROUND_Z);
      group.add(post, cap);
    }

    const wire: THREE.Vector3[] = [];
    const bulbs: THREE.Vector3[] = [];
    const a = new THREE.Vector3(...from, POST_HEIGHT + GROUND_Z);
    const b = new THREE.Vector3(...to, POST_HEIGHT + GROUND_Z);
    const count = Math.round(a.distanceTo(b) * BULBS_PER_METER);
    for (let k = 0; k < count; k++) {
      const p = sagPoint(a, b, k / count);
      wire.push(p, sagPoint(a, b, (k + 1) / count));
      if (k > 0) bulbs.push(p.clone().setZ(p.z - 0.045));
    }
    group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wire), materials.wire));
    const bulbMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.026, 10, 8), materials.bulb, bulbs.length);
    bulbs.forEach((p, i) => bulbMesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)));
    group.add(bulbMesh, new THREE.Points(new THREE.BufferGeometry().setFromPoints(bulbs), materials.glow));

    group.name = SURROUND_SIDE;
    this.group.add(group);
    this.edges.push({ group, normal, reach: Math.abs(normal.x) > 0 ? POST_X : POST_Y });
  }
}
