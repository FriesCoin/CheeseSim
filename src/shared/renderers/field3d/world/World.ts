// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * CheeseScope's world: the field stands on a moon made of cheese, under a violet night sky. A chopped cheese the size of a planet
 * rises behind it, with a ring of lettuce and one of red onion.
 *
 *  - far away: pictures on a dome (heaven.ts, Sky.ts), painted ahead of time by tools/world
 *  - up to 66 m: real ground, with holes and pools of molten cheese (Ground.ts), and what lies on it (Stones.ts, Shop.ts)
 *  - in the air: steam, dust, shooting stars (Air.ts)
 *  - around the field: lamps (Lamps.ts)
 *
 * Built in the field's frame (Z up, field center at the origin). Nothing here is part of the game: no ball or robot touches it.
 */

import * as THREE from "three";
import type { GraphicsMode } from "../../../Preferences";
import Air from "./Air";
import Ground, { GroundQuality } from "./Ground";
import Lamps from "./Lamps";
import Shop from "./Shop";
import Sky from "./Sky";
import Stones from "./Stones";
import { loadHeaven } from "./heaven";

type Alliance = "red" | "blue";
/** How long the lamps go on when a HIVE tips, and after a match (s). */
const TIP_SECONDS = 2;
const WIN_SECONDS = 6;
const COLOR = { red: new THREE.Color(3.2, 0.12, 0.07), blue: new THREE.Color(0.05, 0.42, 3.6) };

type Quality = {
  stars: number;
  ground: GroundQuality;
  crumbs: number;
  drifting: number;
  /** Specks of dust and puffs of steam (null = clear air, and no lamps). */
  air: [number, number] | null;
};

const QUALITY: Record<GraphicsMode, Quality> = {
  "low-power": {
    stars: 1100,
    ground: { near: 768, far: 512, around: 224, rings: 90 },
    crumbs: 90,
    drifting: 8,
    air: null
  },
  standard: {
    stars: 3200,
    ground: { near: 1280, far: 1024, around: 352, rings: 150 },
    crumbs: 380,
    drifting: 16,
    air: [240, 36]
  },
  cinematic: {
    stars: 5200,
    ground: { near: 2048, far: 1536, around: 480, rings: 200 },
    crumbs: 620,
    drifting: 24,
    air: [420, 56]
  }
};

export default class World {
  readonly group = new THREE.Group();
  /** The sky, the ground and what is in the air: the floor's reflection does without these (Tiles.ts knows the sky). */
  readonly backdrop = new THREE.Group();
  readonly lamps: Lamps | null = null;
  /** What a shader needs to see the sky (heaven.ts). */
  readonly uniforms: Record<string, THREE.IUniform>;
  /** Done when the painted pictures are there. */
  readonly ready: Promise<void>;
  private sky: Sky;
  private ground: Ground;
  private air: Air | null = null;
  private shop: Shop;
  private heaven;
  private now = 0;
  /** When each alliance's last show started, and how long it takes. */
  private shows = { red: { start: -100, long: 1 }, blue: { start: -100, long: 1 } };
  /** The wave of light over the floor: where from (x, y), how far, how bright (Tiles.ts). */
  private pulse = { value: new THREE.Vector4(0, 0, 0, 0) };
  private pulseColor = { value: new THREE.Color() };
  private pulseStart = -100;

  constructor(renderer: THREE.WebGLRenderer, mode: GraphicsMode) {
    const quality = QUALITY[mode];
    this.heaven = loadHeaven(renderer);
    this.uniforms = { ...this.heaven.uniforms, pulse: this.pulse, pulseColor: this.pulseColor };
    this.ready = this.heaven.ready;
    this.sky = new Sky(this.heaven, quality.stars);
    this.ground = new Ground(renderer, this.heaven, quality.ground, Stones.shadows);
    const stones = new Stones(this.ground.uniforms, quality.crumbs, quality.drifting);
    this.shop = new Shop(mode);
    this.backdrop.add(this.sky.group, this.ground.mesh, stones.group);
    this.group.add(this.backdrop, this.shop.group);
    if (quality.air !== null) {
      this.air = new Air(this.ground.uniforms, ...quality.air);
      this.backdrop.add(this.air.group);
      this.lamps = new Lamps();
      this.group.add(this.lamps.group);
    }
  }

  /**
   * Call before each frame.
   * @param height The picture's height (dots).
   * @param sun The light over the field, whose shadows reach past its walls.
   */
  update(seconds: number, camera: THREE.PerspectiveCamera, height: number, sun: THREE.DirectionalLight | null) {
    const perMeter = height / 2 / Math.tan((camera.fov * Math.PI) / 360);
    this.now = seconds;
    const show = { red: this.strength("red"), blue: this.strength("blue") };
    this.uniforms.show.value.set(show.red, show.blue);
    const age = seconds - this.pulseStart;
    this.pulse.value.z = 3.1 * age;
    this.pulse.value.w = age < 1.6 ? 0.75 * Math.exp(-1.9 * age) * Math.min(1, (1.6 - age) * 3) : 0;
    this.sky.update(seconds, Math.max(1, height / 900));
    this.ground.update(seconds, sun);
    this.air?.update(perMeter, seconds);
    this.shop.update(seconds);
    this.lamps?.update(seconds, camera, perMeter, show);
  }

  /** How bright an alliance's show is right now. */
  private strength(alliance: Alliance): number {
    const { start, long } = this.shows[alliance];
    const age = this.now - start;
    if (age < 0 || age > long || this.lamps === null) return 0;
    if (long === TIP_SECONDS)
      return 3 * Math.exp(-1.7 * age) * (0.7 + 0.3 * Math.cos(age * 24)) * Math.min(1, (long - age) * 3);
    return 2.6 * (0.55 + 0.45 * Math.sin(age * 7)) * Math.min(1, age * 4, (long - age) * 1.5);
  }

  /** A HIVE tipped: `at` = the mouth of the CELL that came down, `out` = which way that faces. Light only, no sound. */
  hiveTipped(alliance: Alliance, at: THREE.Vector3, out: THREE.Vector3) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    this.shows[alliance] = { start: this.now, long: TIP_SECONDS };
    this.pulse.value.set(at.x, at.y, 0, 0);
    this.pulseColor.value.copy(COLOR[alliance]);
    this.pulseStart = this.now;
    this.air?.puff(at, out, COLOR[alliance], this.now);
  }

  /** A match is over (both after a tie). */
  matchOver(winners: Alliance[]) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const alliance of winners) this.shows[alliance] = { start: this.now, long: WIN_SECONDS };
  }

  /** Lends the bare sky for the picture that shiny things mirror (surfaces.ts). */
  lendSky(use: (sky: THREE.Object3D) => void) {
    const { dome } = this.sky;
    const home = dome.parent;
    use(dome);
    home?.add(dome);
  }

  dispose() {
    this.ground.dispose();
    this.heaven.dispose();
  }
}
