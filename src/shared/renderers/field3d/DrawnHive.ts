// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The HIVEs for computers without FIRST's field model: the same measurements as the physics (GamePresets.HIVE_SHAPE), drawn the
 * way the real ones are built. Clear plastic in colored ribs, on an arm that turns on an axle. The small hardware is our own
 * idea of it.
 */

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { GraphicsMode } from "../../Preferences";
import { HIVE_SHAPE, HIVE_TAGS } from "../../physics/GamePresets";
import { IN } from "../../physics/RobotConstants";
import { Builder, Look, canvasTexture, coverWith } from "./Builder";

type Point = [number, number, number];
type Range = [number, number];

/** Fine scratches and smudges, darker = smoother. `along` = brushed one way, like aluminum. */
function wear(along: boolean): THREE.Texture {
  // Always the same marks, so two pictures of a match are the same
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const texture = canvasTexture([256, 256], (ctx) => {
    ctx.fillStyle = along ? "#c4c4c4" : "#8a8a8a";
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < (along ? 900 : 260); i++) {
      const light = random() > 0.45;
      ctx.strokeStyle = (light ? "rgba(255,255,255," : "rgba(40,40,40,") + (0.08 + random() * 0.22) + ")";
      ctx.lineWidth = 0.4 + random() * (along ? 0.8 : 0.6);
      const [x, y] = [random() * 256, random() * 256];
      const length = along ? 60 + random() * 200 : 10 + random() * 60;
      const turn = along ? 0 : random() * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + length * Math.cos(turn), y + length * Math.sin(turn));
      ctx.stroke();
    }
  });
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function looks() {
  const brushed = wear(true);
  const scratched = wear(false);
  return {
    aluminum: { color: 0xc9ccd2, metal: 1, rough: 0.5, wear: brushed } as Look,
    steel: { color: 0xdfe2e6, metal: 1, rough: 0.22 } as Look,
    /** Black anodized. */
    black: { color: 0x1c1c20, metal: 0.75, rough: 0.5, wear: brushed } as Look,
    bolt: { color: 0x2a2a2e, metal: 0.9, rough: 0.35 } as Look,
    white: { color: 0xf1f1ee, rough: 0.6, wear: scratched } as Look,
    scratched
  };
}

/** A box with slightly rounded edges: nothing real is perfectly sharp, and the edge is what catches the light. */
function block(b: Builder, look: Look, x: Range, y: Range, z: Range, round = 0.06 * IN) {
  const size = [x[1] - x[0], y[1] - y[0], z[1] - z[0]] as const;
  const geometry = new RoundedBoxGeometry(...size, 2, Math.min(round, Math.min(...size) * 0.45));
  geometry.translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2);
  b.add(look, coverWith(geometry, 0.12));
}

/** A square tube between two points. */
function squareTube(b: Builder, look: Look, from: Point, to: Point, width: number) {
  const [a, along] = [new THREE.Vector3(...from), new THREE.Vector3(...to).sub(new THREE.Vector3(...from))];
  const geometry = coverWith(new RoundedBoxGeometry(width, width, along.length(), 2, width * 0.1), 0.12);
  const middle = a.addScaledVector(along, 0.5);
  // Flat sides stay toward the ends of the field
  const turn = new THREE.Matrix4().lookAt(along, new THREE.Vector3(), new THREE.Vector3(1, 0, 0));
  b.add(look, geometry.applyMatrix4(turn).translate(middle.x, middle.y, middle.z));
}

/** A bolt's or rivet's head on a surface facing `out`. */
function head(b: Builder, look: Look, at: Point, out: Point, radius: number, hex = false) {
  const geometry: THREE.BufferGeometry = hex
    ? new THREE.CylinderGeometry(radius, radius, radius * 0.9, 6).translate(0, radius * 0.45, 0)
    : new THREE.SphereGeometry(radius, 10, 5, 0, 2 * Math.PI, 0, Math.PI / 2).scale(1, 0.55, 1);
  geometry.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...out).normalize())
  );
  b.add(look, coverWith(geometry.translate(...at), 0.12));
}

/** A plate cut to an outline in (y, z), between two x. */
function gusset(b: Builder, look: Look, x: Range, outline: Range[]) {
  const shape = new THREE.Shape(outline.map(([y, z]) => new THREE.Vector2(y, z)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: x[1] - x[0], bevelEnabled: false });
  // The outline's x, y, and the way it is extruded -> y, z, x
  geometry.applyMatrix4(
    new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0))
  );
  b.add(look, coverWith(geometry.translate(x[0], 0, 0), 0.12));
}

/** The frame both HIVEs hang from: two feet, four legs that lean in, and the crossbar. The signs are BiobuzzField's. */
export function addHiveFrame(b: Builder) {
  const { frame, pivotHeight, pivotX } = HIVE_SHAPE;
  const { aluminum, steel, black, bolt } = looks();
  const { foot, top, half: h } = frame.leg;
  const z = frame.crossbarZ;
  for (const side of [-1, 1]) {
    const bar: Range = side < 0 ? [-frame.barOut, -frame.barIn] : [frame.barIn, frame.barOut];
    block(b, aluminum, bar, [-frame.footY, frame.footY], [0, frame.barHeight]);
    for (const end of [-1, 1]) {
      const place = ([x, y, up]: Point): Point => [side * x, end * y, up];
      squareTube(b, aluminum, place(foot), place(top), 2 * h);
      // Its black corner on the floor
      const y = end * foot[1];
      block(
        b,
        black,
        [side * foot[0] - 0.8 * IN, side * foot[0] + 0.8 * IN],
        [y - 1.2 * IN, y + 1.2 * IN],
        [0, 2 * IN]
      );
      for (const dy of [-0.6, 0.6])
        head(b, bolt, [side * (foot[0] + 0.8 * IN), y + dy * IN, 1.2 * IN], [side, 0, 0], 0.17 * IN, true);
    }
    // The black corner on top, which also holds the HIVE's axle
    const outline: Range[] = [
      [-1.5 * IN, z - 1.9 * IN],
      [1.5 * IN, z - 1.9 * IN],
      [1.2 * IN, pivotHeight - 0.6 * IN],
      [0.5 * IN, pivotHeight + 0.6 * IN],
      [-0.5 * IN, pivotHeight + 0.6 * IN],
      [-1.2 * IN, pivotHeight - 0.6 * IN]
    ];
    for (const face of [-1, 1]) {
      const at = side * pivotX + face * 0.85 * IN;
      const plate: Range = [at - 0.12 * IN, at + 0.12 * IN];
      gusset(b, black, plate, outline);
      for (const [y, up] of [
        [-0.95 * IN, z - 1.3 * IN],
        [0.95 * IN, z - 1.3 * IN],
        [0, z]
      ])
        head(b, bolt, [at + face * 0.12 * IN, y, up], [face, 0, 0], 0.17 * IN, true);
    }
    b.tube(
      steel,
      [side * pivotX - 1.1 * IN, 0, pivotHeight],
      [side * pivotX + 1.1 * IN, 0, pivotHeight],
      0.25 * IN,
      20
    );
  }
  block(b, aluminum, [-top[0], top[0]], [-h, h], [z - h, z + h]);
}

/** One HIVE, level, its pivot at the origin: X across the bar, Y along it. */
export function makeBareHive(color: number, mode: GraphicsMode): THREE.Group {
  const { near, mouth, halfWidth: w, floor, ridge, ridgeHalfWidth: rh, wallTop, rods, arm } = HIVE_SHAPE;
  const { aluminum, steel, bolt, white, scratched } = looks();
  const b = new Builder();
  const skin: Look = { color: 0xe9ecf2, opacity: 0.2, shininess: 120, rough: 0.16, wear: scratched };
  const rib: Look = { color, shininess: 45, rough: 0.42 };
  const tie: Look = { color, shininess: 60, rough: 0.35 };

  /** A CELL's outline in (x, z), this much bigger all around. */
  const outline = (more: number): Range[] => [
    [-w - more, floor - more],
    [w + more, floor - more],
    [w + more, wallTop + more * 0.6],
    [rh + more * 0.4, ridge + more],
    [-rh - more * 0.4, ridge + more],
    [-w - more, wallTop + more * 0.6]
  ];
  /** A sheet cut to an outline in (x, z), with or without a hole, from one y to another. */
  const sheet = (edge: Range[], y: Range, hole?: Range[]) => {
    const points = (list: Range[]) => list.map(([px, pz]) => new THREE.Vector2(px, pz));
    const shape = new THREE.Shape(points(edge));
    if (hole !== undefined) shape.holes.push(new THREE.Path(points(hole)));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: y[1] - y[0], bevelEnabled: false });
    return coverWith(geometry.rotateX(Math.PI / 2).translate(0, y[1], 0), 0.2);
  };

  for (const side of [-1, 1]) {
    const range = (from: number, to: number): Range => (side > 0 ? [from, to] : [-to, -from]);
    // The arm that carries the CELL
    block(b, aluminum, [-0.5 * IN, 0.5 * IN], range(arm.start, mouth), [arm.bottom, arm.top]);

    // Clear plastic all around, and at the closed end
    const wall = 0.05 * IN;
    b.add(skin, sheet(outline(wall), range(near, mouth), outline(0)));
    b.add(skin, sheet(outline(0), range(near, near + wall)));

    // A colored rib around each end: a band along the CELL and a narrower lip facing out
    for (const [from, to, lip] of [
      [near - 0.2 * IN, near + 1.7 * IN, near - 0.2 * IN],
      [mouth - 1.8 * IN, mouth + 0.1 * IN, mouth]
    ]) {
      b.add(rib, sheet(outline(0.22 * IN), range(from, to), outline(wall)));
      b.add(rib, sheet(outline(0.42 * IN), range(lip, lip + 0.1 * IN), outline(-0.35 * IN)));
    }
    // Where the ribs sit on the arm
    for (const y of [near + 0.75 * IN, mouth - 0.85 * IN])
      gusset(
        b,
        rib,
        [-1.1 * IN, 1.1 * IN],
        [
          [side * y - 0.9 * IN, floor - 0.1 * IN],
          [side * y + 0.9 * IN, floor - 0.1 * IN],
          [side * y + 0.9 * IN, arm.bottom - 0.2 * IN],
          [side * y - 0.9 * IN, arm.bottom - 0.2 * IN]
        ]
      );

    for (const s of [-1, 1]) {
      // The rods that keep the ribs apart, with ties that hold the plastic to them
      b.tube(steel, [s * rods.x, side * near, rods.z], [s * rods.x, side * mouth, rods.z], rods.radius, 8);
      for (const share of [0.25, 0.42, 0.58, 0.75]) {
        const y = side * (near + share * (mouth - near));
        const ring = new THREE.TorusGeometry(0.42 * IN, 0.05 * IN, 6, 16).rotateX(Math.PI / 2);
        b.add(tie, coverWith(ring.translate(s * (rods.x + 0.1 * IN), y, rods.z), 0.1));
      }
      // The bracket from the axle down to the arm, one on each side of it
      const face: Range = s < 0 ? [-0.62 * IN, -0.5 * IN] : [0.5 * IN, 0.62 * IN];
      const profile: Range[] = [
        [0, 0.9],
        [0.7, 0.75],
        [1.5, 0],
        [3.2, -1],
        [4.6, -1.5],
        [6.9, -1.6],
        [6.9, -2.7],
        [4.2, -2.7],
        [2.6, -1.9],
        [1.2, -0.8],
        [0, -0.9]
      ];
      gusset(
        b,
        aluminum,
        face,
        profile.map(([y, z]) => [side * y * IN, z * IN])
      );
      for (const [y, z] of [
        [1.9, -0.7],
        [3.4, -1.6],
        [5.1, -2.15],
        [6.4, -2.15]
      ])
        head(b, bolt, [s * 0.62 * IN, side * y * IN, z * IN], [s, 0, 0], 0.17 * IN, true);
    }

    // The white plate with the AprilTags, between the floor and the arm
    const middle = side * HIVE_TAGS.along;
    const [length, height] = HIVE_TAGS.plate;
    b.box(white, [-length / 2, length / 2], [middle - height / 2, middle + height / 2], [HIVE_TAGS.face, floor - wall]);
  }
  return b.build(mode);
}
