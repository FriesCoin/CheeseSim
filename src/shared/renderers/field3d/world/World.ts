// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * CheeseSim's world: the field stands on a moon made of cheese, under a violet night sky. A chopped cheese the size of a planet
 * rises behind it, with a ring of lettuce and one of red onion.
 *
 *  - far away: pictures on a dome (heaven.ts, Sky.ts), painted ahead of time by tools/world
 *  - up to 66 m: real ground, with holes and pools of molten cheese (Ground.ts), what lies on it (Stones.ts, Shop.ts, Pit.ts), and
 *    who has walked there (Marks.ts)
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
import Marks from "./Marks";
import { makePit } from "./Pit";
import Shop from "./Shop";
import Sky from "./Sky";
import Stones from "./Stones";
import { loadHeaven, setAfloat } from "./heaven";

type Alliance = "red" | "blue";
/** How long the lamps go on after a match (s). */
const WIN_SECONDS = 6;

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
    crumbs: 320,
    drifting: 16,
    air: [160, 16]
  },
  cinematic: {
    stars: 5200,
    ground: { near: 2048, far: 1536, around: 480, rings: 200 },
    crumbs: 620,
    drifting: 24,
    air: [360, 36]
  }
};

export default class World {
  readonly group = new THREE.Group();
  /** The sky, the ground and what is in the air: what casts no shadow on the field. */
  readonly backdrop = new THREE.Group();
  readonly lamps: Lamps | null = null;
  /** What a shader needs to see the sky (heaven.ts). */
  readonly uniforms: Record<string, THREE.IUniform>;
  /** Done when the painted pictures are there and the ground is worked out. */
  readonly ready: Promise<void>;
  private sky: Sky;
  private ground: Ground;
  private air: Air | null = null;
  private shop: Shop;
  private heaven;
  private now = 0;
  private away = false;
  /** When each alliance last won. */
  private won = { red: -100, blue: -100 };

  constructor(renderer: THREE.WebGLRenderer, mode: GraphicsMode) {
    const quality = QUALITY[mode];
    this.heaven = loadHeaven(renderer);
    this.uniforms = this.heaven.uniforms;
    this.sky = new Sky(this.heaven, quality.stars);
    this.ground = new Ground(renderer, this.heaven, quality.ground, Stones.shadows);
    const stones = new Stones(this.ground.uniforms, quality.crumbs, quality.drifting);
    this.shop = new Shop(mode);
    this.ready = Promise.all([this.heaven.ready, this.ground.ready, this.shop.ready]).then(() => {});
    this.backdrop.add(this.sky.group, this.ground.group, stones.group, new Marks(this.ground.uniforms).mesh);
    this.group.add(this.backdrop, this.shop.group, makePit(this.shop.painted, this.shop.lit));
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
   * @param air How much steam and dust there is, and light of the lamps in it (0 = none, 1 = all).
   */
  update(
    seconds: number,
    camera: THREE.PerspectiveCamera,
    height: number,
    sun: THREE.DirectionalLight | null,
    air = 1
  ) {
    if (this.air !== null) this.air.strength = this.away ? 0 : air;
    this.lamps?.showBeams(air);
    const perMeter = height / 2 / Math.tan((camera.fov * Math.PI) / 360);
    this.now = seconds;
    this.group.worldToLocal(camera.getWorldPosition(this.uniforms.viewer.value));
    const show = { red: this.strength("red"), blue: this.strength("blue") };
    this.uniforms.show.value.set(show.red, show.blue);
    this.sky.update(seconds, Math.max(1, height / 900));
    this.ground.update(seconds, sun);
    this.air?.update(perMeter);
    this.shop.update(seconds);
    this.lamps?.update(seconds, camera, perMeter, show);
  }

  /** How bright an alliance's show is right now. */
  private strength(alliance: Alliance): number {
    const age = this.now - this.won[alliance];
    if (age < 0 || age > WIN_SECONDS || this.lamps === null) return 0;
    return 2.6 * (0.55 + 0.45 * Math.sin(age * 7)) * Math.min(1, age * 4, (WIN_SECONDS - age) * 1.5);
  }

  /** A match is over (both after a tie). */
  matchOver(winners: Alliance[]) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const alliance of winners) this.won[alliance] = this.now;
  }

  /** For the main menu: away from the moon, only its sky is left. */
  leave(away: boolean) {
    this.away = away;
    for (const thing of [...this.backdrop.children, ...this.group.children])
      if (thing !== this.sky.group && thing !== this.backdrop) thing.visible = !away;
    setAfloat(this.uniforms, away);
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
