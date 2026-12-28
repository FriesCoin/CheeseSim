// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * What stands around the field: a painted wooden deck on the sand, corner posts, and strings of warm bulbs with the
 * team's pennants. Z up, field center at the origin.
 */

import * as THREE from "three";
import { TEAM } from "../../../team";
import {
  BOARD_TILE,
  DECK_X,
  DECK_Y,
  makeBoardCanvas,
  makeGlowCanvas,
  makePaintCanvas,
  toTexture
} from "./deckTextures";

/** Above the sand (-0.03 m) and below the field's own tape (-0.015 m). */
const DECK_Z = -0.025;
const POST_HEIGHT = 2.5;
const SAG = 0.42;
const BULBS_PER_METER = 1.9;

function sagPoint(a: THREE.Vector3, b: THREE.Vector3, t: number): THREE.Vector3 {
  const p = new THREE.Vector3().lerpVectors(a, b, t);
  p.z -= SAG * 4 * t * (1 - t);
  return p;
}

type Lit = (options: THREE.MeshPhongMaterialParameters) => THREE.Material;

/** One edge of the deck: its posts and strings, hidden while the camera is out past it so they never block the view. */
type Edge = { group: THREE.Group; normal: THREE.Vector2; reach: number };

export default class Surround {
  readonly group = new THREE.Group();
  private edges: Edge[] = [];
  private camera = new THREE.Vector3();

  constructor(
    private lit: Lit,
    anisotropy: number
  ) {
    this.buildDeck(anisotropy);
    const x = DECK_X / 2 - 0.12;
    const y = DECK_Y / 2 - 0.12;
    const materials = this.makeMaterials();
    this.addEdge(new THREE.Vector2(0, -1), [[-x, -y], [0, -y], [x, -y]], materials); // prettier-ignore
    this.addEdge(new THREE.Vector2(1, 0), [[x, -y], [x, y]], materials); // prettier-ignore
    this.addEdge(new THREE.Vector2(0, 1), [[x, y], [0, y], [-x, y]], materials); // prettier-ignore
    this.addEdge(new THREE.Vector2(-1, 0), [[-x, y], [-x, -y]], materials); // prettier-ignore
  }

  /** Hides the edges between the camera and the field. */
  update(camera: THREE.Camera) {
    camera.getWorldPosition(this.camera);
    this.group.worldToLocal(this.camera);
    for (const { group, normal, reach } of this.edges) {
      group.visible = this.camera.x * normal.x + this.camera.y * normal.y < reach - 1;
    }
  }

  private buildDeck(anisotropy: number) {
    const boards = toTexture(makeBoardCanvas(), anisotropy, [DECK_X / BOARD_TILE, DECK_Y / BOARD_TILE]);
    const deck = new THREE.Mesh(new THREE.PlaneGeometry(DECK_X, DECK_Y), this.lit({ map: boards }));
    deck.position.z = DECK_Z;
    // The paint lies a hair above the boards. It is redone once the team's font has loaded.
    const markings = toTexture(makePaintCanvas(), anisotropy);
    void document.fonts.load('900 40px "Orbitron Variable"').then(() => {
      markings.image = makePaintCanvas();
      markings.needsUpdate = true;
    });
    const paint = new THREE.Mesh(
      new THREE.PlaneGeometry(DECK_X, DECK_Y),
      this.lit({ map: markings, transparent: true, opacity: 0.86, depthWrite: false })
    );
    paint.position.z = DECK_Z + 0.002;
    deck.receiveShadow = paint.receiveShadow = true;
    this.group.add(deck, paint);
  }

  private makeMaterials() {
    return {
      post: this.lit({ color: 0x5a3c26 }),
      cap: this.lit({ color: TEAM.color }),
      flag: this.lit({ vertexColors: true, side: THREE.DoubleSide }),
      wire: new THREE.LineBasicMaterial({ color: 0x1b130d }),
      bulb: new THREE.MeshBasicMaterial({ color: 0xffe2a8 }),
      glow: new THREE.PointsMaterial({
        map: toTexture(makeGlowCanvas(), 1),
        size: 0.34,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      })
    };
  }

  /** Posts at the given spots with strings between them: a wire, bulbs along it, and a pennant between bulbs. */
  private addEdge(normal: THREE.Vector2, spots: number[][], materials: ReturnType<Surround["makeMaterials"]>) {
    const group = new THREE.Group();
    const add = (mesh: THREE.Object3D, casts = false) => {
      mesh.castShadow = casts;
      group.add(mesh);
    };
    for (const [px, py] of spots) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.05, POST_HEIGHT, 10).rotateX(Math.PI / 2),
        materials.post
      );
      post.position.set(px, py, POST_HEIGHT / 2 + DECK_Z);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 10), materials.cap);
      cap.position.set(px, py, POST_HEIGHT + DECK_Z);
      add(post, true);
      add(cap, true);
    }

    const wire: THREE.Vector3[] = [];
    const bulbs: THREE.Vector3[] = [];
    const flags: THREE.Vector3[] = [];
    const flagColors: number[] = [];
    const colors = [TEAM.color, "#fcf6df", TEAM.ink].map((c) => new THREE.Color(c));
    for (let s = 0; s + 1 < spots.length; s++) {
      const a = new THREE.Vector3(spots[s][0], spots[s][1], POST_HEIGHT - 0.02);
      const b = new THREE.Vector3(spots[s + 1][0], spots[s + 1][1], POST_HEIGHT - 0.02);
      const count = Math.round(a.distanceTo(b) * BULBS_PER_METER);
      for (let k = 0; k < count; k++) {
        const p = sagPoint(a, b, k / count);
        const q = sagPoint(a, b, (k + 1) / count);
        const at = (t: number) => p.clone().lerp(q, t);
        wire.push(p, q);
        if (k > 0) bulbs.push(p.clone().setZ(p.z - 0.045));
        flags.push(at(0.24), at(0.76), at(0.5).setZ(Math.min(p.z, q.z) - 0.24));
        const color = colors[k % colors.length];
        for (let v = 0; v < 3; v++) flagColors.push(color.r, color.g, color.b);
      }
    }
    add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wire), materials.wire));
    const flagGeometry = new THREE.BufferGeometry().setFromPoints(flags);
    flagGeometry.setAttribute("color", new THREE.Float32BufferAttribute(flagColors, 3));
    flagGeometry.computeVertexNormals();
    add(new THREE.Mesh(flagGeometry, materials.flag));
    const bulbMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.026, 10, 8), materials.bulb, bulbs.length);
    bulbs.forEach((p, i) => bulbMesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z)));
    add(bulbMesh);
    add(new THREE.Points(new THREE.BufferGeometry().setFromPoints(bulbs), materials.glow));

    this.group.add(group);
    this.edges.push({ group, normal, reach: Math.abs(normal.x) > 0 ? DECK_X / 2 : DECK_Y / 2 });
  }
}
