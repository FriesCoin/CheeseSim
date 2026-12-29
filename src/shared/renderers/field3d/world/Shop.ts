// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The corner store next to the field, open all night: where a chopped cheese comes from.
 *
 * Everything is placed as you see it from the street: u = to the right, v = up, w = toward you, meters. The front wall is at
 * w = 0 and the sidewalk at v = 0.
 */

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { GraphicsMode } from "../../../Preferences";
import { TEAM } from "../../../team";
import { uiFont } from "../../../themeColors";
import { SHOP, makeRandom } from "./layout";

type Range = [number, number];
type Color = [number, number, number];

const HALF = SHOP.width / 2;
const DEEP = SHOP.depth;
const TOP = SHOP.height;
/** The windows and the door, from left to right, and how high they are. */
const WINDOWS: Range[] = [
  [-2.38, 0.12],
  [1.36, 2.38]
];
const DOOR: Range = [0.26, 1.22];
const SILL = 0.5;
const LINTEL = 2.28;
const WALK = 0.12;

const DISPLAY = '"Bagel Fat One", ' + uiFont(10).split("px ")[1];

const hex = (color: string | number): Color => new THREE.Color(color).toArray() as Color;
const BRICK: Color = hex("#8a4534");
const STONE: Color = hex("#c9bda6");
const GREEN: Color = hex(TEAM.green);
const PURPLE: Color = hex(TEAM.purple);
const WHITE: Color = hex("#f2eee4");
const DARK: Color = hex("#23202b");
const WOODEN: Color = hex("#8b5a33");
const FRAME: Color = hex("#1f4a34");

/** Collects parts with a color each, and makes one mesh out of them. */
class Parts {
  private list: THREE.BufferGeometry[] = [];

  add(color: Color, geometry: THREE.BufferGeometry): this {
    const plain = geometry.index === null ? geometry : geometry.toNonIndexed();
    const count = plain.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) colors.set(color, i * 3);
    plain.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.list.push(plain);
    return this;
  }

  box(color: Color, u: Range, v: Range, w: Range): this {
    const geometry = new THREE.BoxGeometry(u[1] - u[0], v[1] - v[0], w[1] - w[0]);
    return this.add(color, geometry.translate((u[0] + u[1]) / 2, (v[0] + v[1]) / 2, (w[0] + w[1]) / 2));
  }

  /** Standing up, unless `turn` lays it down first. */
  can(
    color: Color,
    at: [number, number, number],
    radius: number | Range,
    high: number,
    sides = 14,
    turn?: THREE.Euler
  ) {
    const [low, up] = typeof radius === "number" ? [radius, radius] : radius;
    const geometry = new THREE.CylinderGeometry(up, low, high, sides);
    if (turn !== undefined) geometry.applyQuaternion(new THREE.Quaternion().setFromEuler(turn));
    return this.add(color, geometry.translate(...at));
  }

  ball(color: Color, at: [number, number, number], size: [number, number, number], detail = 10) {
    return this.add(
      color,
      new THREE.SphereGeometry(1, detail, Math.ceil(detail * 0.7)).scale(...size).translate(...at)
    );
  }

  rod(color: Color, a: [number, number, number], b: [number, number, number], radius: number, sides = 6) {
    const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const along = to.clone().sub(from);
    const geometry = new THREE.CylinderGeometry(radius, radius, along.length(), sides);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize()));
    const middle = from.add(to).multiplyScalar(0.5);
    return this.add(color, geometry.translate(middle.x, middle.y, middle.z));
  }

  mesh(material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(mergeGeometries(this.list), material);
    this.list.forEach((geometry) => geometry.dispose());
    return mesh;
  }
}

/** A picture drawn once the fonts are there. Its canvas is `size` dots. */
function picture(size: Range, draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void) {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = size;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const paint = () => {
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, ...size);
    draw(ctx, ...size);
    texture.needsUpdate = true;
  };
  paint();
  void Promise.all([document.fonts.load("40px " + DISPLAY), document.fonts.load(uiFont(40, 700))]).then(paint);
  return texture;
}

/** Flat, facing you. */
function sheet(u: Range, v: Range, w: number, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(u[1] - u[0], v[1] - v[0]), material);
  mesh.position.set((u[0] + u[1]) / 2, (v[0] + v[1]) / 2, w);
  return mesh;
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

export default class Shop {
  readonly group = new THREE.Group();
  private flicker: THREE.MeshBasicMaterial;
  private tail = new THREE.Group();
  private beacon = new THREE.MeshBasicMaterial({ color: 0xff2010 });
  private random = makeRandom(11997);

  constructor(private mode: GraphicsMode) {
    // u, v, w -> the field's frame
    const { x, y, turn } = SHOP;
    this.group.matrixAutoUpdate = false;
    this.group.matrix
      .makeTranslation(x, y, -0.03)
      .multiply(new THREE.Matrix4().makeRotationZ(turn))
      .multiply(
        new THREE.Matrix4().makeBasis(
          new THREE.Vector3(0, 1, 0),
          new THREE.Vector3(0, 0, 1),
          new THREE.Vector3(1, 0, 0)
        )
      )
      .multiply(new THREE.Matrix4().makeTranslation(0, 0, DEEP / 2));

    const painted = this.painted();
    this.group.add(this.walls(), this.front().mesh(painted), this.street().mesh(painted), this.roof().mesh(painted));
    this.inside();
    this.signs();
    this.flicker = this.neon();
    this.group.add(this.cat(painted));
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), this.beacon);
    lamp.position.set(-1.5, TOP + 2.36, -2.1);
    this.group.add(lamp);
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
  private painted(): THREE.Material {
    const material =
      this.mode === "low-power"
        ? new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
        : new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.62 });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vStreet;\nvarying vec3 vStreetNormal;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvStreet = position;\nvStreetNormal = normal;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vStreet;\nvarying vec3 vStreetNormal;")
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
          float shopFrom = max(vStreet.z, 0.0);
          vec3 shopWay = normalize(vec3(-vStreet.x * 0.3, 1.5 - vStreet.y, -0.25 - shopFrom));
          float shopFace = abs(dot(normalize(vStreetNormal), shopWay)) * 0.8 + 0.2;
          float shopOut = step(0.0, vStreet.z) * (1.0 - smoothstep(2.3, 3.2, vStreet.y)) * (1.0 - smoothstep(2.2, 3.4, abs(vStreet.x)));
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.70, 0.40) * 1.05 * shopFace * shopOut * exp(-shopFrom * 0.85);`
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
    brick.wrapS = brick.wrapT = THREE.RepeatWrapping;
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
    const mesh = parts.mesh(
      this.mode === "low-power"
        ? new THREE.MeshLambertMaterial({ map: brick })
        : new THREE.MeshStandardMaterial({ map: brick, bumpMap: brick, bumpScale: 1.5, roughness: 0.88 })
    );
    // Bricks of the same size on every side
    const [position, normal, uv] = ["position", "normal", "uv"].map((name) => mesh.geometry.getAttribute(name));
    for (let i = 0; i < position.count; i++) {
      const across = Math.abs(normal.getX(i)) > 0.5 ? position.getZ(i) : position.getX(i);
      uv.setXY(i, across / 1.32, position.getY(i) / 1.2);
    }
    return mesh;
  }

  /** The storefront: frames, sills, the awning and the cornice. */
  private front(): Parts {
    const parts = new Parts();
    for (const u of WINDOWS) {
      parts.box(FRAME, [u[0], u[1]], [WALK, SILL], [-0.14, 0.02]);
      parts.box(hex("#2b6246"), [u[0] + 0.1, u[1] - 0.1], [WALK + 0.09, SILL - 0.09], [0.02, 0.035]);
      parts.box(STONE, [u[0] - 0.05, u[1] + 0.05], [SILL, SILL + 0.06], [-0.14, 0.07]);
      const bars = u[1] - u[0] > 2 ? [u[0], (u[0] + u[1]) / 2, u[1]] : [u[0], u[1]];
      for (const bar of bars) parts.box(FRAME, [bar - 0.03, bar + 0.03], [SILL, LINTEL], [-0.1, -0.02]);
      for (const v of [SILL + 0.09, LINTEL - 0.03]) parts.box(FRAME, u, [v - 0.03, v + 0.03], [-0.1, -0.02]);
    }
    // The door
    const [a, b] = DOOR;
    for (const bar of [a + 0.035, b - 0.035])
      parts.box(FRAME, [bar - 0.035, bar + 0.035], [WALK, LINTEL], [-0.12, -0.02]);
    for (const v of [WALK + 0.12, 1.02, LINTEL - 0.04]) parts.box(FRAME, [a, b], [v - 0.05, v + 0.05], [-0.12, -0.02]);
    parts.rod(hex("#d8c27a"), [b - 0.14, 0.95, 0.03], [b - 0.14, 1.35, 0.03], 0.013);
    // Stone under the roof, with little blocks
    parts.box(STONE, [-HALF - 0.06, HALF + 0.06], [TOP - 0.02, TOP + 0.09], [-DEEP - 0.04, 0.2]);
    parts.box(STONE, [-HALF - 0.02, HALF + 0.02], [TOP - 0.13, TOP - 0.02], [-0.1, 0.12]);
    for (let u = -HALF + 0.12; u < HALF; u += 0.27)
      parts.box(STONE, [u - 0.05, u + 0.05], [TOP - 0.24, TOP - 0.13], [0, 0.11]);
    parts.box(BRICK, [-HALF + 0.05, HALF - 0.05], [TOP + 0.09, TOP + 0.3], [-0.18, -0.02]);
    parts.box(STONE, [-HALF, HALF], [TOP + 0.3, TOP + 0.36], [-0.22, 0.03]);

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
      const roof = new THREE.BufferGeometry();
      const corners = [
        [u, inner[0], inner[1]],
        [u + wide, inner[0], inner[1]],
        [u + wide, outer[0], outer[1]],
        [u, outer[0], outer[1]]
      ];
      roof.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(
          [0, 3, 2, 0, 2, 1].flatMap((k) => corners[k]),
          3
        )
      );
      roof.setAttribute("uv", new THREE.Float32BufferAttribute(new Array(12).fill(0), 2));
      roof.computeVertexNormals();
      parts.add(color, roof);
      const flap = new THREE.Shape();
      flap.moveTo(0, 0);
      flap.lineTo(wide, 0);
      flap.lineTo(wide, -0.07);
      flap.absarc(wide / 2, -0.07, wide / 2, 0, -Math.PI, true);
      flap.lineTo(0, 0);
      parts.add(color, new THREE.ShapeGeometry(flap, 10).translate(u, outer[0], outer[1]));
    }
    for (const u of [-HALF + 0.05, HALF - 0.05]) {
      parts.rod(DARK, [u, 1.72, 0.01], [u, outer[0], outer[1] - 0.02], 0.012);
      const cheek = new THREE.BufferGeometry();
      cheek.setAttribute(
        "position",
        new THREE.Float32BufferAttribute([u, inner[0], inner[1], u, outer[0], outer[1], u, outer[0], inner[1]], 3)
      );
      cheek.setAttribute("uv", new THREE.Float32BufferAttribute(new Array(6).fill(0), 2));
      cheek.computeVertexNormals();
      parts.add(GREEN, cheek);
    }
    return parts;
  }

  /** The sidewalk and what is on it. */
  private street(): Parts {
    const parts = new Parts();
    const { random } = this;
    // Slabs of concrete with a curb
    for (let i = 0; i < 6; i++)
      for (let k = 0; k < 2; k++) {
        const shade = 0.33 + 0.05 * random();
        const [u, w] = [-3.15 + i * 1.05, -0.05 + k * 0.98];
        parts.box([shade, shade * 0.97, shade * 0.95], [u + 0.008, u + 1.042], [-0.5, WALK], [w + 0.008, w + 0.972]);
      }
    parts.box([0.5, 0.48, 0.46], [-3.15, 3.15], [-0.5, WALK - 0.01], [1.92, 2.06]);

    // Fruit, in slanted crates in front of the big window
    const fruit: Color[] = [
      hex("#ff8a1c"),
      hex("#d7261e"),
      hex("#ffd21f"),
      hex("#7ccb3a"),
      hex("#ff5a2a"),
      hex("#8f3fb0")
    ];
    for (let i = 0; i < 6; i++) {
      const [col, row] = [i % 3, Math.floor(i / 3)];
      const u = -2.3 + col * 0.72;
      const [v, w] = [0.42 + row * 0.24, 0.72 - row * 0.4];
      parts.box(WOODEN, [u, u + 0.68], [v - 0.05, v - 0.02], [w - 0.18, w + 0.18]);
      for (const z of [w - 0.19, w + 0.17]) parts.box(WOODEN, [u, u + 0.68], [v - 0.05, v + 0.07], [z, z + 0.02]);
      for (const x of [u, u + 0.66]) parts.box(WOODEN, [x, x + 0.02], [v - 0.05, v + 0.07], [w - 0.18, w + 0.18]);
      for (let k = 0; k < 24; k++) {
        const r = 0.05 + 0.008 * random();
        const at: [number, number, number] = [
          u + 0.08 + (k % 6) * 0.104 + 0.02 * random(),
          v + 0.035 + 0.035 * random() + (k > 17 ? 0.05 : 0),
          w - 0.12 + Math.floor((k % 18) / 6) * 0.118 + 0.01 * random()
        ];
        const shade = 0.82 + 0.3 * random();
        parts.ball(fruit[i].map((c) => Math.min(1, c * shade)) as Color, at, [r, r * 0.95, r], 9);
      }
    }
    for (const u of [-2.28, -0.18]) {
      parts.box(DARK, [u - 0.02, u + 0.02], [WALK, 0.6], [0.16, 0.2]);
      parts.box(DARK, [u - 0.02, u + 0.02], [WALK, 0.38], [0.84, 0.88]);
    }

    // An ice chest, milk crates, a hydrant and a bin
    parts.box(WHITE, [1.62, 2.52], [WALK, 0.98], [0.1, 0.68]);
    parts.box(hex("#cfd6dd"), [1.6, 2.54], [0.98, 1.05], [0.08, 0.7]);
    const crate = (color: Color, u: number, v: number, w: number) => {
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
      parts.box(color, [u - s, u + s], [v, v + 0.012], [w - s, w + s]);
    };
    crate(PURPLE, 1.36, WALK, 0.42);
    crate(GREEN, 1.38, WALK + 0.31, 0.4);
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
    return parts;
  }

  /** The water tower that every old roof in the city has, a dish, a vent and an air conditioner. */
  private roof(): Parts {
    const parts = new Parts();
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
      const shade = 0.75 + 0.45 * this.random();
      const plank = new THREE.BoxGeometry(0.03, high - low, (2 * Math.PI * radius) / 26 + 0.004).rotateY(-a);
      parts.add(
        WOODEN.map((c) => c * shade) as Color,
        plank.translate(u + radius * Math.cos(a), (low + high) / 2, w + radius * Math.sin(a))
      );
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
    parts.can(hex("#a9acb5"), [0.35, TOP + 0.32, -2.4], 0.11, 0.55, 14);
    parts.can(hex("#a9acb5"), [0.35, TOP + 0.66, -2.4], [0.2, 0.05], 0.12, 14);
    // On the side that you see from the field
    parts.box(hex("#cfcbc0"), [-HALF - 0.32, -HALF], [1.75, 2.2], [-1.5, -0.8]);
    for (let i = 0; i < 6; i++)
      parts.box(DARK, [-HALF - 0.326, -HALF - 0.32], [1.81 + i * 0.06, 1.835 + i * 0.06], [-1.45, -0.85]);
    return parts;
  }

  /** Behind the glass: shelves up to the ceiling, tubes of light and a checkered floor. */
  private inside() {
    const { random } = this;
    const back = -1.7;
    const shelves = picture([1024, 512], (ctx, w, h) => {
      const own = makeRandom(31);
      const glow = ctx.createLinearGradient(0, 0, 0, h);
      glow.addColorStop(0, "#fff3d6");
      glow.addColorStop(1, "#b98d58");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      const colors = [
        "#e2362c",
        "#ffb71c",
        "#2f7de0",
        "#6cc24a",
        "#8a4fd0",
        "#f4f0e6",
        "#ff7a1f",
        "#1f9e93",
        "#f06aa6",
        "#30303a"
      ];
      const rows = 6;
      for (let row = 0; row < rows; row++) {
        const [top, bottom] = [(row * h) / rows + 12, ((row + 1) * h) / rows - 9];
        ctx.fillStyle = "rgba(40,20,10,0.35)";
        ctx.fillRect(0, top - 12, w, 20);
        for (let x = 4; x < w; ) {
          // A few of the same next to each other
          const width = 13 + own() * 22;
          const tall = (bottom - top) * (0.55 + 0.42 * own());
          const [body, label] = [colors[Math.floor(own() * 10)], colors[Math.floor(own() * 10)]];
          for (let k = 0; k < 2 + own() * 4 && x < w; k++, x += width + 1.5) {
            ctx.fillStyle = body;
            ctx.beginPath();
            ctx.roundRect(x, bottom - tall, width, tall, 3);
            ctx.fill();
            ctx.fillStyle = label;
            ctx.fillRect(x + 1.5, bottom - tall * 0.66, width - 3, tall * 0.3);
            ctx.fillStyle = "rgba(255,255,255,0.28)";
            ctx.fillRect(x + 2, bottom - tall + 2, 3, tall - 4);
          }
          x += own() * 6;
        }
        ctx.fillStyle = "#6d4a2c";
        ctx.fillRect(0, bottom, w, 9);
        ctx.fillStyle = "#ffe9b8";
        for (let x = 10; x < w; x += 46) ctx.fillRect(x, bottom + 2, 18, 5);
      }
    });
    const lit = (map: THREE.Texture | null, color: Color) =>
      new THREE.MeshBasicMaterial({ map, color: new THREE.Color(...color), side: THREE.DoubleSide });
    const wide: Range = [-HALF + 0.2, HALF - 0.2];
    this.group.add(sheet(wide, [WALK, LINTEL + 0.1], back, lit(shelves, [1.0, 0.88, 0.7])));
    for (const side of [-1, 1]) {
      const wall = sheet([back, 0], [WALK, LINTEL + 0.1], 0, lit(shelves, [0.75, 0.64, 0.5]));
      wall.position.set(side * (HALF - 0.21), wall.position.y, back / 2 - 0.1);
      wall.rotation.y = -side * (Math.PI / 2);
      this.group.add(wall);
    }

    // What stands in the room is lit by its tubes: brighter on top than on its sides
    const parts = new Parts();
    const thing = (color: Color, u: Range, v: Range, w: Range) => {
      parts.box(color.map((c) => c * 0.72) as Color, u, v, w);
      parts.box(color.map((c) => c * 1.25) as Color, u, [v[1], v[1] + 0.004], w);
    };
    for (let u = wide[0]; u < wide[1] - 0.01; u += 0.25)
      for (let w = back; w < -0.21; w += 0.25) {
        const light = Math.round((u - wide[0]) / 0.25 + (w - back) / 0.25) % 2 === 0;
        parts.box(
          light ? [0.72, 0.6, 0.45] : [0.16, 0.1, 0.09],
          [u, Math.min(u + 0.25, wide[1])],
          [WALK - 0.02, WALK],
          [w, Math.min(w + 0.25, -0.2)]
        );
      }
    parts.box([0.62, 0.52, 0.4], wide, [LINTEL + 0.09, LINTEL + 0.1], [back, -0.2]);
    // The counter with the grill behind it
    thing([0.55, 0.3, 0.16], [0.1, 2.3], [WALK, 1.0], [-1.25, -0.95]);
    thing([0.75, 0.75, 0.8], [1.5, 2.3], [1.0, 1.3], [-1.2, -1.0]);
    // Boxes and cans on show in the windows
    const colors = ["#e2362c", "#ffb71c", "#2f7de0", "#6cc24a", "#8a4fd0", "#f4f0e6", "#ff7a1f", "#f06aa6"].map(hex);
    for (const [from, to] of WINDOWS)
      for (let u = from + 0.12; u < to - 0.14; ) {
        const width = 0.09 + 0.08 * random();
        const color = colors[Math.floor(random() * colors.length)];
        const tall = 0.12 + 0.14 * random();
        for (let k = 0; k < 1 + Math.floor(random() * 2.4); k++)
          thing(
            color,
            [u, u + width],
            [SILL + 0.06 + k * (tall + 0.006), SILL + 0.06 + k * (tall + 0.006) + tall],
            [-0.42, -0.24]
          );
        u += width + 0.03 + 0.1 * random();
      }
    this.group.add(parts.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })));
    const lamps = new Parts();
    for (const w of [-0.55, -1.2])
      lamps.box([6.5, 5.9, 4.9], [-2.1, 2.1], [LINTEL + 0.03, LINTEL + 0.07], [w - 0.03, w + 0.03]);
    this.group.add(lamps.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })));

    // The glass: you see the room through it and the sky in it
    const glass = new THREE.MeshStandardMaterial({
      color: 0x0a0810,
      roughness: 0.05,
      metalness: 0,
      transparent: true,
      opacity: 0.16,
      depthWrite: false
    });
    for (const [a, b] of [...WINDOWS, DOOR]) this.group.add(sheet([a, b], [WALK, LINTEL], -0.06, glass));
  }

  private signs() {
    // Over the awning, lit from behind
    const sign = picture([1536, 224], (ctx, w, h) => {
      ctx.fillStyle = TEAM.ink;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = TEAM.green;
      ctx.lineWidth = 8;
      ctx.strokeRect(12, 12, w - 24, h - 24);
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      ctx.fillStyle = "#ffd348";
      ctx.font = "112px " + DISPLAY;
      ctx.fillText("Chopped Cheese", w * 0.5, h * 0.55);
      ctx.fillStyle = "#ffffff";
      ctx.font = uiFont(46, 800);
      ctx.fillText(TEAM.number, w * 0.115, h * 0.37);
      ctx.fillText("in Space", w * 0.885, h * 0.37);
      ctx.fillStyle = TEAM.green;
      ctx.font = uiFont(32, 700);
      ctx.fillText("Deli & grocery", w * 0.115, h * 0.66);
      ctx.fillText("Open 24 hours", w * 0.885, h * 0.66);
    });
    const bright = new THREE.MeshBasicMaterial({ map: sign, color: new THREE.Color(1.7, 1.7, 1.7) });
    this.group.add(sheet([-HALF + 0.25, HALF - 0.25], [2.4, 3.02], 0.105, bright));
    const box = new Parts().box(DARK, [-HALF + 0.22, HALF - 0.22], [2.37, 3.05], [-0.02, 0.1]);
    this.group.add(box.mesh(this.painted()));

    const board = picture([256, 416], (ctx, w, h) => {
      ctx.fillStyle = "#1d2623";
      ctx.fillRect(0, 0, w, h);
      ctx.textAlign = "center";
      const line = (text: string, y: number, font: string, color: string) => {
        ctx.font = font;
        ctx.fillStyle = color;
        ctx.fillText(text, w / 2, y);
      };
      line("Today", 62, "46px " + DISPLAY, "#ffffff");
      line("Chopped", 128, "50px " + DISPLAY, "#ffd348");
      line("cheese", 176, "50px " + DISPLAY, "#ffd348");
      line("Tomorrow", 262, "42px " + DISPLAY, "#ffffff");
      line("Chopped", 326, "50px " + DISPLAY, TEAM.green);
      line("cheese", 374, "50px " + DISPLAY, TEAM.green);
    });
    const chalk = sheet(
      [-0.18, 0.26],
      [WALK + 0.06, WALK + 0.8],
      1.527,
      new THREE.MeshBasicMaterial({ map: board, color: 0xb8b8b8 })
    );
    chalk.rotation.x = -0.2;
    const ice = picture([256, 192], (ctx, w, h) => {
      ctx.fillStyle = "#1c62c9";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "120px " + DISPLAY;
      ctx.fillText("ICE", w / 2, h * 0.56);
    });
    this.group.add(
      chalk,
      sheet([1.74, 2.4], [0.32, 0.82], 0.685, new THREE.MeshBasicMaterial({ map: ice, color: 0xc0c0c0 }))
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
    const flicker = neonMaterial(open, 3.1);
    this.group.add(sheet([-2.02, -1.1], [1.52, 1.98], -0.15, flicker));

    // On the roof: the sandwich itself, 2 m wide
    const hero = picture([1024, 640], (ctx, w, h) => {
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
    const big = sheet([-0.55, 1.45], [TOP + 0.62, TOP + 1.87], -0.32, neonMaterial(hero, 3.4));
    this.group.add(big);
    const rack = new Parts();
    for (const u of [-0.42, 0.45, 1.32]) {
      rack.rod(DARK, [u, TOP + 0.08, -0.4], [u, TOP + 1.8, -0.4], 0.018);
      rack.rod(DARK, [u, TOP + 0.08, -1.0], [u, TOP + 1.2, -0.41], 0.014);
    }
    for (const v of [TOP + 0.75, TOP + 1.25, TOP + 1.75]) rack.rod(DARK, [-0.5, v, -0.41], [1.4, v, -0.41], 0.014);
    this.group.add(rack.mesh(this.painted()));
    return flicker;
  }

  /** It lives here. */
  private cat(painted: THREE.Material): THREE.Group {
    const group = new THREE.Group();
    const [fur, dark, light, nose] = [hex("#e08a2c"), hex("#a85a16"), hex("#f6e3c4"), hex("#e58a8a")];
    const parts = new Parts();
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
    }
    // Stripes
    for (const [v, w, size] of [
      [0.14, -0.105, 0.05],
      [0.19, -0.075, 0.045],
      [0.09, -0.118, 0.05]
    ])
      parts.ball(dark, [0, v, w], [size, 0.009, 0.02], 10);
    for (const u of [-0.02, 0, 0.02]) parts.ball(dark, [u, 0.346, 0.082], [0.005, 0.016, 0.018], 6);
    group.add(parts.mesh(painted));
    const eyes = new Parts();
    for (const side of [-1, 1]) eyes.ball([0.5, 2.2, 0.35], [side * 0.026, 0.312, 0.108], [0.0105, 0.012, 0.008], 8);
    group.add(eyes.mesh(new THREE.MeshBasicMaterial({ vertexColors: true })));

    const curve = new THREE.CatmullRomCurve3(
      [
        [0, 0, 0],
        [0.05, -0.04, -0.06],
        [0.09, -0.12, -0.05],
        [0.1, -0.2, 0.01],
        [0.07, -0.25, 0.05]
      ].map((p) => new THREE.Vector3(...p))
    );
    this.tail.add(new Parts().add(fur, new THREE.TubeGeometry(curve, 18, 0.014, 8)).mesh(painted));
    this.tail.position.set(0.05, 0.03, -0.08);
    group.add(this.tail);
    // On the crates, looking at the field
    group.position.set(1.38, WALK + 0.31 + 0.305, 0.42);
    group.rotation.y = -0.25;
    return group;
  }
}
