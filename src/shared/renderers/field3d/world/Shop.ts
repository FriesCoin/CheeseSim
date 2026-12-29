// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The corner store next to the field, open all night: where a chopped cheese comes from.
 *
 * Everything is placed as you see it from the street: u = to the right, v = up, w = toward you, meters. The front wall is at
 * w = 0 and the sidewalk at v = 0.12. All of it is two meshes with one picture on both (sheet.ts): what the light of the world
 * falls on, and what shines by itself. Only the bricks, the glass and the neon are their own.
 */

import * as THREE from "three";
import type { GraphicsMode } from "../../../Preferences";
import { TEAM } from "../../../team";
import { Cell, Color, Parts, Place, Range, hex } from "./Parts";
import { FRONT, GROUND_Z, ROVER, SHOP, makeRandom } from "./layout";
import { CELLS, DISPLAY, fontsReady, letGo, paintSheet } from "./sheet";
import { STORE_LIGHT_GLSL } from "./storeLight";

const HALF = SHOP.width / 2;
const DEEP = SHOP.depth;
const TOP = SHOP.height;
const { windows: WINDOWS, door: DOOR, sill: SILL, lintel: LINTEL, walk: WALK } = FRONT;
/** The back of the room. */
const BACK = -2.9;

const BRICK: Color = hex("#8a4534");
const STONE: Color = hex("#c9bda6");
const GREEN: Color = hex(TEAM.green);
const PURPLE: Color = hex(TEAM.purple);
const WHITE: Color = hex("#f2eee4");
const DARK: Color = hex("#23202b");
const WOODEN: Color = hex("#8b5a33");
const FRAME: Color = hex("#1f4a34");
const STEEL: Color = hex("#a9acb5");
const CARDBOARD: Color = hex("#b98a55");

const dim = (color: Color, share: number) => color.map((c) => c * share) as Color;

/** Puts something that faces `turn` on the ground: to the right, up and toward you -> the field's frame. */
export function standing(at: { x: number; y: number; turn: number }): THREE.Matrix4 {
  const [right, up, toward] = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)];
  return new THREE.Matrix4()
    .makeTranslation(at.x, at.y, GROUND_Z)
    .multiply(new THREE.Matrix4().makeRotationZ(at.turn))
    .multiply(new THREE.Matrix4().makeBasis(right, up, toward));
}

/** A milk crate: strips with gaps between them. */
export function milkCrate(parts: Parts, color: Color, u: number, v: number, w: number) {
  const s = 0.165;
  for (const z of [-s, s])
    for (const h of [0.02, 0.12, 0.22, 0.29])
      parts.box(color, [u - s, u + s], [v + h - 0.018, v + h + 0.018], [w + z - 0.008, w + z + 0.008]);
  for (const x of [-s, s])
    for (const h of [0.02, 0.12, 0.22, 0.29])
      parts.box(color, [u + x - 0.008, u + x + 0.008], [v + h - 0.018, v + h + 0.018], [w - s, w + s]);
  for (const x of [-s, 0, s])
    for (const z of [-s, s])
      parts.box(color, [u + x - 0.014, u + x + 0.014], [v, v + 0.3], [w + z - 0.009, w + z + 0.009]);
  parts.box(dim(color, 0.6), [u - s, u + s], [v, v + 0.012], [w - s, w + s]);
}

/** A picture of its own, drawn once the fonts are there. */
function picture(size: Range, draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void) {
  const canvas = document.createElement("canvas");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  letGo(texture, canvas);
  const paint = () => {
    [canvas.width, canvas.height] = size;
    draw(canvas.getContext("2d")!, ...size);
    texture.needsUpdate = true;
  };
  return { texture, ready: fontsReady().then(paint, paint) };
}

/** Bent glass tubes: a colored glow with a white-hot middle. */
function tubes(ctx: CanvasRenderingContext2D, color: string, wide: number, trace: () => void) {
  ctx.lineCap = ctx.lineJoin = "round";
  for (const [style, width] of [
    [color, wide],
    ["rgba(255,255,255,0.75)", wide * 0.34]
  ] as const) {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    trace();
  }
}

const neonMaterial = (map: THREE.Texture, bright: number) =>
  new THREE.MeshBasicMaterial({
    map,
    color: new THREE.Color(bright, bright, bright),
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true
  });

/** Flat, facing you. */
function sheet(u: Range, v: Range, w: number, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(u[1] - u[0], v[1] - v[0]), material);
  mesh.position.set((u[0] + u[1]) / 2, (v[0] + v[1]) / 2, w);
  return mesh;
}

export default class Shop {
  readonly group = new THREE.Group();
  /** Done when the signs are painted. */
  readonly ready: Promise<unknown>;
  /** For what stands around elsewhere: things in any color, and things that shine by themselves. */
  readonly painted: THREE.Material;
  readonly lit: THREE.Material;
  private flicker: THREE.MeshBasicMaterial;
  private tail = new THREE.Group();
  private beacon = new THREE.MeshBasicMaterial({ color: 0xff2010 });
  private random = makeRandom(11997);
  private waiting: Promise<void>[] = [];

  constructor(private mode: GraphicsMode) {
    this.group.matrixAutoUpdate = false;
    this.group.matrix.copy(standing(SHOP)).multiply(new THREE.Matrix4().makeTranslation(0, 0, DEEP / 2));

    const signs = paintSheet();
    this.waiting.push(signs.ready);
    this.painted = this.paint(signs.texture);
    this.lit = new THREE.MeshBasicMaterial({ map: signs.texture, vertexColors: true });

    const things = new Parts();
    const lights = new Parts();
    this.front(things, lights);
    this.street(things, lights);
    this.side(things, lights);
    this.roof(things);
    this.inside(lights);
    this.sitting(things, lights);
    this.asleep(things, lights);
    const toStore = this.group.matrix.clone().invert().multiply(standing(ROVER));
    things.frame = lights.frame = toStore;
    this.rover(things, lights);

    const body = things.mesh(this.painted, ([, v, w], [, up]) => {
      // Less light under things, and close to the ground
      const under = up < -0.3 ? 0.5 : 1;
      return w > 0.05 && v < 0.5 && Math.abs(up) < 0.5 ? under * (0.6 + 0.8 * Math.max(0, v - WALK + 0.05)) : under;
    });
    this.group.add(this.walls(), body, lights.mesh(this.lit), this.glass());
    this.flicker = this.neon();
    this.group.add(this.tail);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), this.beacon);
    lamp.position.set(-1.5, TOP + 2.36, -2.1);
    this.group.add(lamp);
    this.ready = Promise.all(this.waiting);
  }

  update(seconds: number) {
    // The sign buzzes, and now and then a tube goes out for a moment
    const t = seconds % 11;
    const out = (t > 7.1 && t < 7.16) || (t > 7.24 && t < 7.4) || (t > 7.5 && t < 7.53);
    this.flicker.color.setScalar(out ? 0.35 : 3.1 + 0.12 * Math.sin(seconds * 47));
    this.beacon.color.setRGB(9 * Math.max(0.04, Math.sin(seconds * 2.4)) ** 3, 0.2, 0.1);
    this.tail.rotation.y = 0.35 * Math.sin(seconds * 1.1) + 0.18 * Math.sin(seconds * 2.7);
  }

  /** Paint of any color, in the light that falls out of the windows as well as the world's. */
  private paint(map: THREE.Texture): THREE.Material {
    const look = { map, vertexColors: true, side: THREE.DoubleSide };
    const material =
      this.mode === "low-power"
        ? new THREE.MeshLambertMaterial(look)
        : new THREE.MeshStandardMaterial({ ...look, roughness: 0.62 });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vStreet;\nvarying vec3 vStreetNormal;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvStreet = position;\nvStreetNormal = normal;");
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying vec3 vStreet;\nvarying vec3 vStreetNormal;" + STORE_LIGHT_GLSL
        )
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          if (vStreet.z > 0.0 && vStreet.z < 7.0) {
            vec3 shopWay = normalize(vec3(-vStreet.x * 0.3, 1.5 - vStreet.y, -0.25 - vStreet.z));
            float shopFace = abs(dot(normalize(vStreetNormal), shopWay)) * 0.8 + 0.2;
            float shopNear = (1.0 - smoothstep(2.2, 3.0, abs(vStreet.x))) * exp(-vStreet.z * 1.4) * 0.45;
            float shopOut = (storeLight(vStreet.xz) * (vStreet.y < ${(WALK + 0.02).toFixed(
              2
            )} ? 2.0 : 1.0) + shopNear) * (1.0 - smoothstep(2.3, 3.2, vStreet.y));
            totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.62, 0.30) * 2.1 * shopFace * shopOut;
          }`
        );
    };
    return material;
  }

  private walls(): THREE.Mesh {
    const brick = picture([512, 512], (ctx, size) => {
      const random = makeRandom(5);
      ctx.fillStyle = "#8f8375";
      ctx.fillRect(0, 0, size, size);
      const [rows, across] = [16, 6];
      const [w, h] = [size / across, size / rows];
      for (let row = 0; row < rows; row++)
        for (let i = -1; i <= across; i++) {
          const x = (i + (row % 2) / 2) * w;
          // The same one again where the picture repeats
          const own = Math.abs(Math.sin(((i + across) % across) * 12.9 + row * 78.2)) % 1;
          ctx.fillStyle = `hsl(${8 + own * 10}, ${36 + own * 16}%, ${27 + own * 13}%)`;
          ctx.fillRect(x + 2.2, row * h + 2.2, w - 4.4, h - 4.4);
          ctx.fillStyle = "rgba(255,220,190,0.12)";
          ctx.fillRect(x + 2.2, row * h + 2.2, w - 4.4, 3);
          ctx.fillStyle = "rgba(0,0,0,0.22)";
          ctx.fillRect(x + 2.2, row * h + h - 5.5, w - 4.4, 3.3);
        }
      for (let i = 0; i < 2600; i++) {
        ctx.fillStyle = random() < 0.5 ? "rgba(0,0,0,0.10)" : "rgba(255,230,200,0.07)";
        ctx.fillRect(random() * size, random() * size, 1 + random() * 3, 1 + random() * 3);
      }
    });
    this.waiting.push(brick.ready);
    brick.texture.wrapS = brick.texture.wrapT = THREE.RepeatWrapping;
    const parts = new Parts();
    const wall = (u: Range, v: Range, w: Range) => parts.box([1, 1, 1], u, v, w);
    wall([-HALF, HALF], [0, TOP], [-DEEP, -DEEP + 0.2]);
    for (const side of [-1, 1]) wall(side < 0 ? [-HALF, -HALF + 0.2] : [HALF - 0.2, HALF], [0, TOP], [-DEEP + 0.2, 0]);
    wall([-HALF + 0.2, HALF - 0.2], [LINTEL, TOP], [-0.2, 0]);
    // Piers between the windows and the door
    for (const [a, b] of [
      [-HALF + 0.2, WINDOWS[0][0]],
      [WINDOWS[0][1], DOOR[0]],
      [DOOR[1], WINDOWS[1][0]],
      [WINDOWS[1][1], HALF - 0.2]
    ] as Range[])
      wall([a, b], [0, LINTEL], [-0.2, 0]);
    const look = { map: brick.texture };
    const mesh = parts.mesh(
      this.mode === "low-power"
        ? new THREE.MeshLambertMaterial(look)
        : new THREE.MeshStandardMaterial({ ...look, bumpMap: brick.texture, bumpScale: 1.5, roughness: 0.88 })
    );
    // Bricks of the same size on every side
    const [position, normal, uv] = ["position", "normal", "uv"].map((name) => mesh.geometry.getAttribute(name));
    for (let i = 0; i < position.count; i++) {
      const across = Math.abs(normal.getX(i)) > 0.5 ? position.getZ(i) : position.getX(i);
      uv.setXY(i, across / 1.32, position.getY(i) / 1.2);
    }
    return mesh;
  }

  /** The storefront: frames, sills, the sign, the awning and the cornice. */
  private front(parts: Parts, lights: Parts) {
    for (const u of WINDOWS) {
      parts.box(FRAME, [u[0], u[1]], [WALK, SILL], [-0.14, 0.02]);
      parts.box(hex("#2b6246"), [u[0] + 0.1, u[1] - 0.1], [WALK + 0.09, SILL - 0.09], [0.02, 0.035]);
      parts.box(STONE, [u[0] - 0.05, u[1] + 0.05], [SILL, SILL + 0.06], [-0.14, 0.07]);
      const bars = u[1] - u[0] > 2 ? [u[0], (u[0] + u[1]) / 2, u[1]] : [u[0], u[1]];
      for (const bar of bars) parts.box(FRAME, [bar - 0.03, bar + 0.03], [SILL, LINTEL], [-0.1, -0.02]);
      for (const v of [SILL + 0.09, LINTEL - 0.03]) parts.box(FRAME, u, [v - 0.03, v + 0.03], [-0.1, -0.02]);
    }
    // The door, a step and a mat
    const [a, b] = DOOR;
    for (const bar of [a + 0.035, b - 0.035])
      parts.box(FRAME, [bar - 0.035, bar + 0.035], [WALK, LINTEL], [-0.12, -0.02]);
    for (const v of [WALK + 0.12, 1.02, LINTEL - 0.04]) parts.box(FRAME, [a, b], [v - 0.05, v + 0.05], [-0.12, -0.02]);
    parts.rod(hex("#d8c27a"), [b - 0.14, 0.95, 0.03], [b - 0.14, 1.35, 0.03], 0.013);
    parts.box(hex("#4d3a30"), [a + 0.08, b - 0.08], [WALK, WALK + 0.014], [0.12, 0.6]);
    parts.box(hex("#6b5140"), [a + 0.13, b - 0.13], [WALK + 0.014, WALK + 0.018], [0.17, 0.55]);
    // Stone under the roof, with little blocks
    parts.box(STONE, [-HALF - 0.06, HALF + 0.06], [TOP - 0.02, TOP + 0.09], [-DEEP - 0.04, 0.2]);
    parts.box(STONE, [-HALF - 0.02, HALF + 0.02], [TOP - 0.13, TOP - 0.02], [-0.1, 0.12]);
    for (let u = -HALF + 0.12; u < HALF; u += 0.27)
      parts.box(STONE, [u - 0.05, u + 0.05], [TOP - 0.24, TOP - 0.13], [0, 0.11]);
    parts.box(BRICK, [-HALF + 0.05, HALF - 0.05], [TOP + 0.09, TOP + 0.3], [-0.18, -0.02]);
    parts.box(STONE, [-HALF, HALF], [TOP + 0.3, TOP + 0.36], [-0.22, 0.03]);
    // The sign over the awning, lit from behind
    parts.box(DARK, [-HALF + 0.22, HALF - 0.22], [2.37, 3.05], [-0.02, 0.1]);
    lights.sheet(CELLS.sign, [-HALF + 0.25, HALF - 0.25], [2.4, 3.02], 0.105, [1.7, 1.7, 1.7]);

    // The awning, in the team's colors
    const stripes = 14;
    const wide = (2 * HALF - 0.1) / stripes;
    const [inner, outer] = [
      [2.36, 0.02],
      [2.08, 0.82]
    ];
    for (let i = 0; i < stripes; i++) {
      const color = i % 2 === 0 ? GREEN : PURPLE;
      const u = -HALF + 0.05 + i * wide;
      parts.flat(color, [
        [u, inner[0], inner[1]],
        [u, outer[0], outer[1]],
        [u + wide, outer[0], outer[1]],
        [u + wide, inner[0], inner[1]]
      ]);
      const flap = new THREE.Shape();
      flap.moveTo(0, 0);
      flap.lineTo(wide, 0);
      flap.lineTo(wide, -0.07);
      flap.absarc(wide / 2, -0.07, wide / 2, 0, -Math.PI, true);
      flap.lineTo(0, 0);
      parts.add(color, new THREE.ShapeGeometry(flap, 10).translate(u, outer[0], outer[1]));
      // Small bulbs under its edge
      if (i > 0) lights.ball([5.2, 3.0, 1.15], [u, outer[0] - 0.03, outer[1] - 0.05], [0.015, 0.018, 0.015], 6);
    }
    for (const u of [-HALF + 0.05, HALF - 0.05]) {
      parts.rod(DARK, [u, 1.72, 0.01], [u, outer[0], outer[1] - 0.02], 0.012);
      parts.flat(GREEN, [
        [u, inner[0], inner[1]],
        [u, outer[0], outer[1]],
        [u, outer[0], inner[1]]
      ]);
    }
  }

  /** The sidewalk and what is on it. */
  private street(parts: Parts, lights: Parts) {
    const { random } = this;
    // Slabs of concrete with a curb
    for (let i = 0; i < 6; i++)
      for (let k = 0; k < 2; k++) {
        const shade = 0.2 + 0.035 * random();
        const [u, w] = [-3.15 + i * 1.05, -0.05 + k * 0.98];
        parts.box([shade, shade * 0.97, shade * 0.95], [u + 0.008, u + 1.042], [-0.5, WALK], [w + 0.008, w + 0.972]);
      }
    parts.box([0.36, 0.34, 0.33], [-3.15, 3.15], [-0.5, WALK - 0.01], [1.92, 2.06]);

    // Fruit, in slanted crates in front of the big window
    const fruit: Color[] = ["#ff8a1c", "#d7261e", "#ffd21f", "#7ccb3a", "#ff5a2a", "#8f3fb0"].map(hex);
    for (let i = 0; i < 6; i++) {
      const [col, row] = [i % 3, Math.floor(i / 3)];
      const u = -2.3 + col * 0.72;
      const [v, w] = [0.42 + row * 0.24, 0.72 - row * 0.4];
      parts.box(WOODEN, [u, u + 0.68], [v - 0.05, v - 0.02], [w - 0.18, w + 0.18]);
      for (const z of [w - 0.19, w + 0.17]) parts.box(WOODEN, [u, u + 0.68], [v - 0.05, v + 0.07], [z, z + 0.02]);
      for (const x of [u, u + 0.66]) parts.box(WOODEN, [x, x + 0.02], [v - 0.05, v + 0.07], [w - 0.18, w + 0.18]);
      for (let k = 0; k < 24; k++) {
        const r = 0.05 + 0.008 * random();
        const at: Place = [
          u + 0.08 + (k % 6) * 0.104 + 0.02 * random(),
          v + 0.035 + 0.035 * random() + (k > 17 ? 0.05 : 0),
          w - 0.12 + Math.floor((k % 18) / 6) * 0.118 + 0.01 * random()
        ];
        const shade = 0.82 + 0.3 * random();
        parts.ball(fruit[i].map((c) => Math.min(1, c * shade)) as Color, at, [r, r * 0.95, r], 8);
      }
      // A price on a stick
      const [x, y, wide, high] = CELLS.prices;
      const card: Cell = [x + (col * wide) / 3, y + (row * high) / 2, wide / 3, high / 2];
      lights.sheet(card, [u + 0.24, u + 0.44], [v + 0.13, v + 0.211], w + 0.134, [0.95, 0.9, 0.8]);
      lights.box([0.5, 0.45, 0.36], [u + 0.24, u + 0.44], [v + 0.13, v + 0.211], [w + 0.13, w + 0.133]);
      parts.rod(WOODEN, [u + 0.34, v, w + 0.128], [u + 0.34, v + 0.14, w + 0.128], 0.005, 4);
    }
    for (const u of [-2.28, -0.18]) {
      parts.box(DARK, [u - 0.02, u + 0.02], [WALK, 0.6], [0.16, 0.2]);
      parts.box(DARK, [u - 0.02, u + 0.02], [WALK, 0.38], [0.84, 0.88]);
    }

    // An ice chest, and milk crates: two in a stack, and one to sit on
    parts.box(WHITE, [1.62, 2.52], [WALK, 0.98], [0.1, 0.68]);
    parts.box(hex("#cfd6dd"), [1.6, 2.54], [0.98, 1.05], [0.08, 0.7]);
    lights.sheet(CELLS.ice, [1.74, 2.4], [0.32, 0.82], 0.685, [0.55, 0.55, 0.55]);
    lights.sheet(CELLS.manager, [1.9, 2.24], [0.862, 0.96], 0.686, [0.8, 0.76, 0.68]);
    milkCrate(parts, PURPLE, 1.36, WALK, 0.42);
    milkCrate(parts, GREEN, 1.38, WALK + 0.31, 0.4);
    milkCrate(parts, PURPLE, -2.72, WALK, 0.62);
    parts.box(hex("#ffd348"), [-2.88, -2.56], [WALK + 0.31, WALK + 0.345], [0.46, 0.78]);

    const red = hex("#d32a1e");
    const [hu, hw] = [2.72, 1.5];
    parts.can(red, [hu, WALK + 0.03, hw], 0.14, 0.06, 16);
    parts.can(red, [hu, WALK + 0.27, hw], 0.095, 0.46, 16);
    parts.can(red, [hu, WALK + 0.51, hw], 0.12, 0.04, 16);
    parts.ball(red, [hu, WALK + 0.53, hw], [0.1, 0.1, 0.1], 14);
    parts.can(red, [hu, WALK + 0.65, hw], 0.028, 0.06, 6);
    for (const side of [-1, 1])
      parts.can(red, [hu + side * 0.12, WALK + 0.36, hw], 0.045, 0.1, 10, new THREE.Euler(0, 0, Math.PI / 2));
    parts.can(red, [hu, WALK + 0.33, hw + 0.12], 0.06, 0.1, 10, new THREE.Euler(Math.PI / 2, 0, 0));
    const bin = hex("#2c5140");
    parts.can(bin, [-2.72, WALK + 0.33, 1.5], [0.19, 0.24], 0.66, 18);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      parts.rod(
        hex("#3f7359"),
        [-2.72 + 0.198 * Math.cos(a), WALK, 1.5 + 0.198 * Math.sin(a)],
        [-2.72 + 0.25 * Math.cos(a), WALK + 0.68, 1.5 + 0.25 * Math.sin(a)],
        0.008,
        4
      );
    }
    parts.can(DARK, [-2.72, WALK + 0.67, 1.5], 0.215, 0.02, 18);

    // The board with today's special leans back a little
    for (const lean of [-1, 1]) {
      const board = new THREE.BoxGeometry(0.52, 0.86, 0.025).rotateX(-lean * 0.2);
      parts.add(WOODEN, board.translate(0.04, WALK + 0.42, 1.42 + lean * 0.09));
    }
    const chalk = new THREE.PlaneGeometry(0.74, 0.44).rotateZ(Math.PI / 2).rotateX(-0.2);
    lights.add([0.5, 0.5, 0.5], chalk.translate(0.04, WALK + 0.43, 1.527), CELLS.board);

    // Gum balls by the door, for later
    const gum = hex("#c23a86");
    parts.can(DARK, [0.19, WALK + 0.02, 0.24], 0.1, 0.04, 16);
    parts.can(STEEL, [0.19, WALK + 0.36, 0.24], 0.022, 0.66, 10);
    parts.can(gum, [0.19, WALK + 0.8, 0.24], [0.075, 0.088], 0.22, 16);
    parts.box(STEEL, [0.16, 0.22], [WALK + 0.76, WALK + 0.84], [0.31, 0.335]);
    parts.can(gum, [0.19, WALK + 1.17, 0.24], [0.075, 0.03], 0.05, 16);
    for (let k = 0; k < 34; k++) {
      const [up, a] = [random(), random() * Math.PI * 2];
      const out = 0.098 * Math.sqrt(1 - (up * 1.7 - 0.9) ** 2 * 0.9);
      const color = fruit[k % 6];
      const at: Place = [0.19 + out * Math.cos(a), WALK + 0.93 + up * 0.17, 0.24 + out * Math.sin(a)];
      parts.ball(color, at, [0.024, 0.024, 0.024], 5);
    }

    // It is a corner store, after all
    const [pu, pw] = [3.0, 1.82];
    parts.rod(hex("#5d6470"), [pu, WALK, pw], [pu, 2.72, pw], 0.026, 10);
    parts.ball(hex("#5d6470"), [pu, 2.73, pw], [0.036, 0.036, 0.036], 8);
    parts.box(STEEL, [pu - 0.385, pu + 0.385], [2.4, 2.595], [pw - 0.012, pw + 0.012]);
    for (const [turn, side] of [
      [0, 1],
      [Math.PI, -1]
    ])
      lights.sheet(
        CELLS.street,
        [pu - 0.375, pu + 0.375],
        [2.405, 2.59],
        pw + side * 0.0135,
        [0.75, 0.72, 0.66],
        new THREE.Euler(0, turn, 0)
      );
    parts.box(STEEL, [pu - 0.012, pu + 0.012], [2.18, 2.375], [pw - 0.385, pw + 0.385]);
    for (const side of [-1, 1]) {
      const plate = new THREE.PlaneGeometry(0.75, 0.185).rotateY((side * Math.PI) / 2);
      lights.add([0.75, 0.72, 0.66], plate.translate(pu + side * 0.0135, 2.2775, pw), CELLS.avenue);
    }

    // What came this morning
    const box = (u: number, v: number, w: number, size: Place, turn: number) => {
      const lid = [new THREE.BoxGeometry(...size), new THREE.BoxGeometry(size[0] + 0.004, size[1] + 0.004, 0.06)];
      lid.forEach((part, i) =>
        parts.add(i === 0 ? CARDBOARD : hex("#d8b27c"), part.rotateY(turn).translate(u, v + size[1] / 2, w))
      );
    };
    box(2.86, WALK, 0.42, [0.5, 0.36, 0.42], 0.08);
    box(2.84, WALK + 0.36, 0.4, [0.4, 0.28, 0.34], -0.16);
  }

  /** The side wall that you see from the field: a painted sign with its own lamps, and an air conditioner. */
  private side(parts: Parts, lights: Parts) {
    const [from, to, low, high] = [-2.8, -0.42, 1.0, 1.99];
    const out = -HALF - 0.05;
    parts.box(FRAME, [out, -HALF], [low - 0.05, high + 0.05], [from - 0.05, to + 0.05]);
    const painted = new THREE.PlaneGeometry(to - from, high - low).rotateY(-Math.PI / 2);
    lights.add([0.86, 0.76, 0.6], painted.translate(out - 0.004, (low + high) / 2, (from + to) / 2), CELLS.wall);
    for (const w of [from + 0.55, to - 0.55]) {
      parts.rod(DARK, [-HALF, high + 0.2, w], [out - 0.24, high + 0.3, w], 0.012);
      parts.rod(DARK, [out - 0.24, high + 0.3, w], [out - 0.27, high + 0.22, w], 0.012);
      const shade = new THREE.CylinderGeometry(0.03, 0.1, 0.1, 14, 1, true).rotateZ(-0.35);
      parts.add(FRAME, shade.translate(out - 0.27, high + 0.18, w));
      lights.ball([5.5, 4.2, 2.6], [out - 0.262, high + 0.155, w], [0.034, 0.034, 0.034], 8);
    }
    parts.box(hex("#cfcbc0"), [-HALF - 0.32, -HALF], [2.42, 2.87], [-3.1, -2.4]);
    for (let i = 0; i < 6; i++)
      parts.box(DARK, [-HALF - 0.326, -HALF - 0.32], [2.48 + i * 0.06, 2.505 + i * 0.06], [-3.05, -2.45]);
    // Around the other side: a pipe, a meter and the back door
    parts.rod(STEEL, [HALF + 0.05, 0, -0.5], [HALF + 0.05, TOP, -0.5], 0.035, 8);
    parts.box(STEEL, [HALF, HALF + 0.13], [1.1, 1.5], [-1.0, -0.72]);
    parts.box(FRAME, [HALF, HALF + 0.03], [0, 2.1], [-2.7, -1.75]);
    parts.box(hex("#6c7076"), [HALF + 0.01, HALF + 0.05], [0.04, 2.04], [-2.64, -1.81]);
    parts.box(hex("#d8c27a"), [HALF + 0.05, HALF + 0.09], [1.0, 1.06], [-1.98, -1.88]);
    lights.box([4.2, 3.0, 1.6], [HALF + 0.02, HALF + 0.09], [2.24, 2.32], [-2.34, -2.11]);
  }

  /** The water tower that every old roof in the city has, a dish and a vent (its steam: Air.ts). */
  private roof(parts: Parts) {
    const [u, w] = [-1.5, -2.1];
    const foot = TOP + 0.08;
    const [low, high, radius] = [TOP + 0.85, TOP + 1.75, 0.56];
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        parts.rod(DARK, [u + a * 0.42, foot, w + b * 0.42], [u + a * 0.34, low, w + b * 0.34], 0.026);
        parts.rod(
          DARK,
          [u + a * 0.4, foot + 0.1, w + b * 0.4],
          [u + a * b * 0.36, low - 0.05, w + a * b * -0.36],
          0.012
        );
      }
    parts.box(DARK, [u - 0.5, u + 0.5], [low - 0.05, low], [w - 0.5, w + 0.5]);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      const plank = new THREE.BoxGeometry(0.03, high - low, (2 * Math.PI * radius) / 26 + 0.004).rotateY(-a);
      const at: Place = [u + radius * Math.cos(a), (low + high) / 2, w + radius * Math.sin(a)];
      parts.add(dim(WOODEN, 0.75 + 0.45 * this.random()), plank.translate(...at));
    }
    for (const v of [low + 0.12, low + 0.42, high - 0.14]) {
      const hoop = new THREE.TorusGeometry(radius + 0.02, 0.012, 6, 40).rotateX(Math.PI / 2);
      parts.add(hex("#4a4650"), hoop.translate(u, v, w));
    }
    parts.can(hex("#5d4a44"), [u, high + 0.24, w], [radius + 0.1, 0.03], 0.48, 26);
    parts.rod(DARK, [u, high + 0.44, w], [u, high + 0.6, w], 0.012);

    // The dish listens to the planet
    const dish = new THREE.SphereGeometry(0.42, 22, 8, 0, Math.PI * 2, 0, 0.95).translate(0, -0.42, 0);
    dish.applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, -1, 0),
        new THREE.Vector3(0.75, 0.45, 0.3).normalize()
      )
    );
    parts.add(WHITE, dish.translate(1.5, TOP + 0.78, -1.3));
    parts.rod(DARK, [1.5, foot, -1.3], [1.5, TOP + 0.78, -1.3], 0.028);
    parts.rod(DARK, [1.5, TOP + 0.78, -1.3], [1.88, TOP + 1.0, -1.15], 0.012);
    parts.ball(DARK, [1.88, TOP + 1.0, -1.15], [0.035, 0.035, 0.035], 8);
    parts.can(STEEL, [0.35, TOP + 0.32, -2.4], 0.11, 0.55, 14);
    parts.can(STEEL, [0.35, TOP + 0.66, -2.4], [0.2, 0.05], 0.12, 14);
    // What holds up the neon sandwich
    for (const x of [-0.42, 0.45, 1.32]) {
      parts.rod(DARK, [x, TOP + 0.08, -0.4], [x, TOP + 1.8, -0.4], 0.018);
      parts.rod(DARK, [x, TOP + 0.08, -1.0], [x, TOP + 1.2, -0.41], 0.014);
    }
    for (const v of [TOP + 0.75, TOP + 1.25, TOP + 1.75]) parts.rod(DARK, [-0.5, v, -0.41], [1.4, v, -0.41], 0.014);
  }

  /** Behind the glass, a deep room: things in the windows, an aisle, the counter, and cold drinks along the back wall. */
  private inside(lights: Parts) {
    const { random } = this;
    const wide: Range = [-HALF + 0.2, HALF - 0.2];
    const ceiling = LINTEL + 0.1;
    lights.sheet(CELLS.shelves, wide, [WALK, ceiling], BACK, [0.5, 0.4, 0.29]);
    lights.box([0.2, 0.22, 0.25], [-1.95, 0.75], [WALK, 2.06], [BACK, BACK + 0.1]);
    lights.sheet(CELLS.fridge, [-1.92, 0.72], [WALK + 0.03, 2.03], BACK + 0.104, [0.78, 0.9, 1.02]);
    for (const side of [-1, 1]) {
      const wall = new THREE.PlaneGeometry(-BACK, ceiling - WALK).rotateY(-side * (Math.PI / 2));
      const at: Place = [side * (HALF - 0.21), (WALK + ceiling) / 2, BACK / 2];
      lights.add([0.75, 0.62, 0.47], wall.translate(...at), CELLS.shelves);
    }

    // What stands in the room is lit by its tubes: brighter on top than on its sides
    const thing = (color: Color, u: Range, v: Range, w: Range, glow = 1) => {
      lights.box(dim(color, 0.72 * glow), u, v, w);
      lights.box(dim(color, 1.25 * glow), u, [v[1], v[1] + 0.004], w);
    };
    for (let u = wide[0]; u < wide[1] - 0.01; u += 0.25)
      for (let w = BACK; w < -0.21; w += 0.25) {
        const light = Math.round((u - wide[0]) / 0.25 + (w - BACK) / 0.25) % 2 === 0;
        const [right, near] = [Math.min(u + 0.25, wide[1]), Math.min(w + 0.25, -0.2)];
        lights.flat(light ? [0.72, 0.6, 0.45] : [0.16, 0.1, 0.09], [
          [u, WALK, w],
          [u, WALK, near],
          [right, WALK, near],
          [right, WALK, w]
        ]);
      }
    lights.box([0.62, 0.52, 0.4], wide, [ceiling - 0.01, ceiling], [BACK, -0.2]);
    for (const w of [-0.55, -1.45, -2.35])
      lights.box([6.5, 5.9, 4.9], [-2.1, 2.1], [LINTEL + 0.03, LINTEL + 0.07], [w - 0.03, w + 0.03]);

    // An aisle down the middle, full on this side too
    const [left, right] = [-2.05, -0.42];
    const part: Cell = [120, 232 + 171, 640, 341];
    thing([0.42, 0.27, 0.16], [left, right], [WALK, 1.4], [-1.86, -1.4], 0.9);
    lights.sheet(part, [left + 0.03, right - 0.03], [WALK + 0.06, 1.38], -1.394, [0.98, 0.84, 0.64]);
    const colors = ["#e2362c", "#ffb71c", "#2f7de0", "#6cc24a", "#8a4fd0", "#f4f0e6", "#ff7a1f", "#f06aa6"].map(hex);
    const stack = (from: number, to: number, floor: number, w: Range, small: number, high: number) => {
      for (let u = from; u < to - 0.14; ) {
        const width = 0.09 + 0.08 * random();
        const color = colors[Math.floor(random() * colors.length)];
        const tall = small + 0.14 * random();
        const label = colors[Math.floor(random() * colors.length)];
        for (let k = 0; k < 1 + Math.floor(random() * high); k++) {
          const v = floor + k * (tall + 0.006);
          thing(color, [u, u + width], [v, v + tall], w);
          lights.sheet(
            null,
            [u + 0.01, u + width - 0.01],
            [v + tall * 0.32, v + tall * 0.7],
            w[1] + 0.002,
            dim(label, 0.85)
          );
        }
        u += width + 0.03 + 0.1 * random();
      }
    };
    stack(left + 0.05, right - 0.02, 1.404, [-1.7, -1.52], 0.1, 1.6);

    // The counter: the grill, a till, rolls and a lamp that keeps them warm
    thing([0.55, 0.3, 0.16], [0.62, 2.42], [WALK, 1.0], [-2.0, -1.62]);
    thing([0.75, 0.75, 0.8], [1.75, 2.4], [1.0, 1.24], [-1.98, -1.66]);
    thing([0.16, 0.16, 0.2], [0.82, 1.1], [1.0, 1.2], [-1.9, -1.66]);
    lights.box([0.5, 1.6, 0.7], [0.86, 1.06], [1.12, 1.17], [-1.66, -1.655]);
    for (let i = 0; i < 9; i++)
      lights.ball(
        [0.95, 0.6 + 0.06 * (i % 3), 0.25],
        [1.24 + (i % 4) * 0.105 + (i > 6 ? 0.1 : 0), 1.035 + (i > 3 ? 0.06 : 0), -1.76 - 0.02 * (i % 3)],
        [0.058, 0.04, 0.05],
        8
      );
    lights.can([0.8, 0.22, 0.12], [1.42, 1.62, -1.78], [0.12, 0.03], 0.12, 14);
    lights.can([6.0, 3.6, 1.4], [1.42, 1.555, -1.78], 0.09, 0.01, 14);

    // On show in the windows, and what there is to eat
    for (const [from, to] of WINDOWS) stack(from + 0.12, to, SILL + 0.06, [-0.42, -0.24], 0.12, 2.4);
    lights.sheet(CELLS.menu, [1.45, 2.29], [1.2, 1.877], -0.17, [0.92, 0.88, 0.8]);
    for (const u of [1.6, 2.14]) lights.rod([0.1, 0.08, 0.08], [u, 1.87, -0.17], [u, LINTEL, -0.17], 0.004, 4);
  }

  /** The glass: you see the room through it and the sky in it. */
  private glass(): THREE.Mesh {
    const panes = new Parts();
    for (const u of [...WINDOWS, DOOR]) panes.sheet(null, u, [WALK, LINTEL], -0.06);
    return panes.mesh(
      new THREE.MeshStandardMaterial({
        color: 0x0a0810,
        roughness: 0.05,
        metalness: 0,
        transparent: true,
        opacity: 0.16,
        depthWrite: false
      })
    );
  }

  private neon(): THREE.MeshBasicMaterial {
    const open = picture([512, 256], (ctx, w, h) => {
      tubes(ctx, "#2f6bff", 13, () => {
        ctx.beginPath();
        ctx.ellipse(w / 2, h / 2, w * 0.46, h * 0.43, 0, 0, Math.PI * 2);
        ctx.stroke();
      });
      ctx.font = "116px " + DISPLAY;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      tubes(ctx, "#ff3a24", 11, () => ctx.strokeText("OPEN", w / 2, h * 0.54));
    });
    const flicker = neonMaterial(open.texture, 3.1);
    this.group.add(sheet([-2.02, -1.1], [1.52, 1.98], -0.15, flicker));

    // On the roof: the sandwich itself, 2 m wide
    const hero = picture([1024, 640], (ctx) => {
      const wave = (y: number, high: number, times: number, from: number, to: number) => {
        ctx.beginPath();
        for (let i = 0; i <= 80; i++) {
          const x = from + ((to - from) * i) / 80;
          ctx.lineTo(x, y + high * Math.sin((i / 80) * times * Math.PI * 2));
        }
        ctx.stroke();
      };
      tubes(ctx, "#ff9a2e", 17, () => {
        ctx.beginPath();
        ctx.moveTo(130, 292);
        ctx.bezierCurveTo(120, 60, 904, 60, 894, 292);
        ctx.closePath();
        ctx.stroke();
      });
      for (const [x, y, turn] of [
        [330, 190, -0.5],
        [440, 152, 0.4],
        [560, 172, -0.2],
        [680, 156, 0.6],
        [500, 224, 0.2],
        [760, 218, -0.4]
      ])
        tubes(ctx, "#fff0c8", 8, () => {
          ctx.beginPath();
          ctx.ellipse(x, y, 17, 8, turn, 0, Math.PI * 2);
          ctx.stroke();
        });
      tubes(ctx, "#ffe02e", 16, () => {
        ctx.beginPath();
        ctx.moveTo(120, 336);
        ctx.lineTo(210, 336);
        for (let i = 0; i < 4; i++) {
          const x = 210 + i * 160;
          ctx.bezierCurveTo(x + 20, 336, x + 24, 398, x + 52, 398);
          ctx.bezierCurveTo(x + 82, 398, x + 78, 336, x + 160, 336);
        }
        ctx.lineTo(904, 336);
        ctx.stroke();
      });
      tubes(ctx, "#4dff4a", 15, () => wave(428, 13, 9, 116, 908));
      tubes(ctx, "#ff4b3a", 15, () => wave(474, 8, 5, 130, 894));
      tubes(ctx, "#ff9a2e", 17, () => {
        ctx.beginPath();
        ctx.moveTo(130, 516);
        ctx.lineTo(894, 516);
        ctx.bezierCurveTo(900, 610, 830, 612, 790, 612);
        ctx.lineTo(234, 612);
        ctx.bezierCurveTo(194, 612, 124, 610, 130, 516);
        ctx.stroke();
      });
    });
    this.group.add(sheet([-0.55, 1.45], [TOP + 0.62, TOP + 1.87], -0.32, neonMaterial(hero.texture, 3.4)));
    this.waiting.push(open.ready, hero.ready);
    return flicker;
  }

  /** It lives here, and sits on the crates looking at the field. */
  private sitting(parts: Parts, lights: Parts) {
    const frame = new THREE.Matrix4()
      .makeTranslation(1.38, WALK + 0.31 + 0.305, 0.42)
      .multiply(new THREE.Matrix4().makeRotationY(-0.25));
    parts.frame = lights.frame = frame;
    const [fur, dark, light, nose] = [hex("#e08a2c"), hex("#a85a16"), hex("#f6e3c4"), hex("#e58a8a")];
    parts.ball(fur, [0, 0.1, -0.02], [0.082, 0.105, 0.1], 16);
    parts.ball(fur, [0, 0.19, 0.03], [0.062, 0.08, 0.062], 14);
    parts.ball(light, [0, 0.16, 0.068], [0.04, 0.07, 0.034], 12);
    parts.ball(fur, [0, 0.3, 0.06], [0.064, 0.056, 0.057], 16);
    parts.ball(light, [0, 0.283, 0.106], [0.03, 0.021, 0.02], 10);
    parts.ball(nose, [0, 0.293, 0.126], [0.008, 0.006, 0.006], 6);
    for (const side of [-1, 1]) {
      parts.can(fur, [side * 0.038, 0.36, 0.05], [0.026, 0.002], 0.055, 8, new THREE.Euler(0, 0, -side * 0.2));
      parts.can(light, [side * 0.034, 0.08, 0.092], 0.02, 0.15, 10);
      parts.ball(light, [side * 0.034, 0.012, 0.108], [0.024, 0.016, 0.032], 10);
      parts.ball(fur, [side * 0.07, 0.045, 0.02], [0.034, 0.05, 0.07], 10);
      lights.ball([0.5, 2.2, 0.35], [side * 0.026, 0.312, 0.108], [0.0105, 0.012, 0.008], 8);
    }
    // Stripes
    for (const [v, w, size] of [
      [0.14, -0.105, 0.05],
      [0.19, -0.075, 0.045],
      [0.09, -0.118, 0.05]
    ])
      parts.ball(dark, [0, v, w], [size, 0.009, 0.02], 10);
    for (const u of [-0.02, 0, 0.02]) parts.ball(dark, [u, 0.346, 0.082], [0.005, 0.016, 0.018], 6);
    parts.frame = lights.frame = null;

    const curve = new THREE.CatmullRomCurve3(
      [
        [0, 0, 0],
        [0.05, -0.04, -0.06],
        [0.09, -0.12, -0.05],
        [0.1, -0.2, 0.01],
        [0.07, -0.25, 0.05]
      ].map((p) => new THREE.Vector3(...p))
    );
    this.tail.add(new Parts().add(fur, new THREE.TubeGeometry(curve, 18, 0.014, 8)).mesh(this.painted));
    this.tail.position.copy(new THREE.Vector3(0.05, 0.03, -0.08).applyMatrix4(frame));
  }

  /** The manager, curled up on the ice chest. */
  private asleep(parts: Parts, lights: Parts) {
    parts.frame = lights.frame = new THREE.Matrix4()
      .makeTranslation(2.12, 1.05, 0.4)
      .multiply(new THREE.Matrix4().makeRotationY(0.35));
    const [fur, dark, light, nose] = [hex("#8f8c98"), hex("#5a5764"), hex("#efeae2"), hex("#e58a8a")];
    // On a folded towel
    parts.box(PURPLE, [-0.27, 0.27], [0, 0.022], [-0.2, 0.2]);
    parts.box(GREEN, [-0.27, 0.27], [0.004, 0.024], [0.1, 0.14]);
    parts.ball(fur, [0.03, 0.085, -0.02], [0.175, 0.078, 0.13], 18);
    parts.ball(fur, [0.12, 0.09, 0.01], [0.095, 0.075, 0.105], 14);
    parts.ball(fur, [-0.09, 0.08, 0.0], [0.1, 0.066, 0.1], 14);
    for (const [u, w] of [
      [-0.03, 0],
      [0.03, 0.004],
      [0.09, 0.002]
    ])
      parts.ball(dark, [u, 0.1, w - 0.03], [0.011, 0.066, 0.105], 10);
    // Its chin on its paws
    parts.ball(fur, [-0.13, 0.075, 0.1], [0.062, 0.052, 0.056], 16);
    parts.ball(light, [-0.145, 0.06, 0.146], [0.028, 0.02, 0.02], 10);
    parts.ball(nose, [-0.15, 0.067, 0.164], [0.007, 0.005, 0.005], 6);
    for (const [u, w] of [
      [-0.165, 0.09],
      [-0.095, 0.085]
    ])
      parts.can(fur, [u, 0.128, w], [0.024, 0.002], 0.046, 8, new THREE.Euler(0, 0, u < -0.13 ? 0.2 : -0.2));
    for (const u of [-0.17, -0.118]) parts.ball(dark, [u, 0.082, 0.15], [0.012, 0.002, 0.005], 6);
    parts.ball(light, [-0.08, 0.035, 0.14], [0.05, 0.018, 0.026], 10);
    const curve = new THREE.CatmullRomCurve3(
      [
        [0.19, 0.05, 0.02],
        [0.18, 0.042, 0.11],
        [0.1, 0.04, 0.155],
        [0.0, 0.042, 0.165],
        [-0.06, 0.05, 0.16]
      ].map((p) => new THREE.Vector3(...p))
    );
    parts.add(fur, new THREE.TubeGeometry(curve, 16, 0.02, 8));
    parts.ball(dark, [-0.065, 0.05, 0.16], [0.024, 0.02, 0.02], 8);
    parts.frame = lights.frame = null;
  }

  /** It brings them to the field, still hot. */
  private rover(parts: Parts, lights: Parts) {
    for (const side of [-1, 1]) {
      for (const w of [-0.4, 0, 0.4]) {
        const at: Place = [side * 0.31, 0.15, w];
        parts.can(hex("#3a3742"), at, 0.142, 0.11, 18, new THREE.Euler(0, 0, Math.PI / 2));
        parts.can(STEEL, at, 0.07, 0.122, 12, new THREE.Euler(0, 0, Math.PI / 2));
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2;
          const cleat = new THREE.BoxGeometry(0.112, 0.012, 0.02).rotateX(a);
          parts.add(hex("#5b5766"), cleat.translate(at[0], at[1] + 0.146 * Math.cos(a), at[2] + 0.146 * Math.sin(a)));
        }
      }
      parts.rod(STEEL, [side * 0.24, 0.17, -0.4], [side * 0.24, 0.34, -0.16], 0.016);
      parts.rod(STEEL, [side * 0.24, 0.34, -0.16], [side * 0.24, 0.17, 0.0], 0.016);
      parts.rod(STEEL, [side * 0.24, 0.34, -0.16], [side * 0.24, 0.17, 0.4], 0.016);
    }
    parts.box(WHITE, [-0.23, 0.23], [0.25, 0.39], [-0.5, 0.5]);
    parts.box(PURPLE, [-0.234, 0.234], [0.3, 0.345], [-0.504, 0.504]);
    // The warm box, with the store's label on it
    parts.box(GREEN, [-0.22, 0.22], [0.39, 0.7], [-0.47, 0.02]);
    parts.box(dim(GREEN, 0.7), [-0.232, 0.232], [0.7, 0.745], [-0.482, 0.032]);
    for (const side of [-1, 1]) {
      const label = new THREE.PlaneGeometry(0.25, 0.25).rotateY((side * Math.PI) / 2);
      parts.add([1, 1, 1], label.translate(side * 0.2215, 0.545, -0.225), CELLS.label);
    }
    // A face
    parts.rod(STEEL, [0, 0.39, 0.32], [0, 0.7, 0.32], 0.018, 10);
    parts.box(WHITE, [-0.115, 0.115], [0.68, 0.79], [0.25, 0.37]);
    for (const side of [-1, 1]) {
      parts.can(DARK, [side * 0.055, 0.735, 0.375], 0.036, 0.02, 16, new THREE.Euler(Math.PI / 2, 0, 0));
      lights.can([0.6, 1.5, 2.2], [side * 0.055, 0.735, 0.387], 0.016, 0.004, 12, new THREE.Euler(Math.PI / 2, 0, 0));
      lights.can([5.0, 4.4, 3.2], [side * 0.16, 0.32, 0.506], 0.03, 0.01, 12, new THREE.Euler(Math.PI / 2, 0, 0));
    }
    parts.rod(DARK, [0.17, 0.745, -0.43], [0.17, 1.12, -0.46], 0.005, 5);
    lights.ball([3.0, 0.5, 0.25], [0.17, 1.12, -0.46], [0.014, 0.014, 0.014], 6);
  }
}
