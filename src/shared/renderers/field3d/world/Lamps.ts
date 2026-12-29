// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Light around the field: a mast on each corner with a lamp that shines on it, strings of bulbs between them, and a strip along
 * the foot of each wall. The ends are red and blue, like the alliance that stands there. Z up, field center at the origin.
 */

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GROUND_Z } from "./layout";

const POST_X = 4.9;
const POST_Y = 3.7;
const HIGH = 2.95;
/** Where the strings of bulbs are tied. */
const TIE = 2.55;
/** How far the middle of a string hangs, per meter of its length. */
const SAG = 0.055;
const BULBS_PER_METER = 1.9;
/** The strips lie just outside the field's walls (m from the middle). */
const STRIP = 1.905;

const END = { red: new THREE.Color(3.3, 0.14, 0.09), blue: new THREE.Color(0.1, 0.5, 3.6) };
const BULB = new THREE.Color(9.0, 4.9, 1.75);
const SIDE = new THREE.Color(1.5, 0.8, 0.22);

function sagPoint(a: THREE.Vector3, b: THREE.Vector3, t: number): THREE.Vector3 {
  const p = new THREE.Vector3().lerpVectors(a, b, t);
  p.z -= SAG * a.distanceTo(b) * 4 * t * (1 - t);
  return p;
}

function rod(from: THREE.Vector3, to: THREE.Vector3, radius: number, sides = 6): THREE.BufferGeometry {
  const along = to.clone().sub(from);
  const geometry = new THREE.CylinderGeometry(radius, radius, along.length(), sides, 1, true);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize()));
  const middle = from.clone().add(to).multiplyScalar(0.5);
  return geometry.translate(middle.x, middle.y, middle.z);
}

/** One side: its mast and string, hidden while the camera is out past it so they never block the view. */
type Side = { group: THREE.Group; normal: THREE.Vector2; reach: number };

export default class Lamps {
  readonly group = new THREE.Group();
  private sides: Side[] = [];
  private camera = new THREE.Vector3();
  private time = { value: 0 };
  /** What the bulbs flash in, and the lights of each end. */
  private flash = { value: new THREE.Color(0, 0, 0) };
  private ends = { red: [] as THREE.MeshBasicMaterial[], blue: [] as THREE.MeshBasicMaterial[] };

  private pixels = { value: 1 };
  private beams: THREE.Mesh[] = [];
  private much = { value: 1 };

  constructor() {
    const metal = new THREE.MeshStandardMaterial({ color: 0x8d8f9c, metalness: 0.9, roughness: 0.38 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x15141c, metalness: 0.4, roughness: 0.5 });
    const glowing = (color: THREE.Color) => new THREE.MeshBasicMaterial({ color, fog: false });
    const looks = { metal, dark, bulb: this.bulb(), red: glowing(END.red), blue: glowing(END.blue) };
    this.ends.red.push(looks.red);
    this.ends.blue.push(looks.blue);
    const [x, y] = [POST_X, POST_Y];
    this.addSide(new THREE.Vector2(0, -1), [-x, -y], [x, -y], looks);
    this.addSide(new THREE.Vector2(1, 0), [x, -y], [x, y], looks);
    this.addSide(new THREE.Vector2(0, 1), [x, y], [-x, y], looks);
    this.addSide(new THREE.Vector2(-1, 0), [-x, y], [-x, -y], looks);

    // Strips along the walls
    const strip = (long: number, turned: boolean, at: [number, number], material: THREE.Material) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(turned ? 0.012 : long, turned ? long : 0.012, 0.01), material);
      mesh.position.set(at[0], at[1], GROUND_Z + 0.012);
      this.group.add(mesh);
    };
    const side = glowing(SIDE);
    strip(2 * STRIP, false, [0, -STRIP], side);
    strip(2 * STRIP, false, [0, STRIP], side);
    strip(2 * STRIP, true, [-STRIP, 0], looks.red);
    strip(2 * STRIP, true, [STRIP, 0], looks.blue);
  }

  /**
   * Hides the sides between the camera and the field.
   * @param pixels How large something 1 m wide looks from 1 m away (dots).
   * @param show How much brighter each end is than usual.
   */
  update(seconds: number, camera: THREE.Camera, pixels: number, show: { red: number; blue: number }) {
    this.time.value = seconds;
    this.pixels.value = pixels;
    for (const end of ["red", "blue"] as const)
      for (const material of this.ends[end]) material.color.copy(END[end]).multiplyScalar(0.8 + show[end]);
    const { red, blue } = END;
    this.flash.value.setRGB(
      red.r * show.red + blue.r * show.blue,
      red.g * show.red + blue.g * show.blue,
      red.b * show.red + blue.b * show.blue
    );
    camera.getWorldPosition(this.camera);
    this.group.worldToLocal(this.camera);
    for (const { group, normal, reach } of this.sides) {
      group.visible = this.camera.x * normal.x + this.camera.y * normal.y < reach - 1;
    }
  }

  /** @param much 0 = none, 1 = all. */
  showBeams(much: number) {
    this.much.value = much;
    for (const beam of this.beams) beam.visible = much > 0.01;
  }

  private addSide(
    normal: THREE.Vector2,
    from: [number, number],
    to: [number, number],
    looks: Record<"metal" | "dark" | "bulb" | "red" | "blue", THREE.Material>
  ) {
    const group = new THREE.Group();
    const end = from[0] < 0 ? looks.red : looks.blue;
    const color = from[0] < 0 ? END.red : END.blue;

    // The mast: three rods with braces between them
    const metal: THREE.BufferGeometry[] = [];
    const dark: THREE.BufferGeometry[] = [];
    const feet = [0, 1, 2].map((i) => {
      const a = Math.atan2(-from[1], -from[0]) + ((i + 0.5) / 3) * Math.PI * 2;
      return new THREE.Vector3(from[0] + 0.095 * Math.cos(a), from[1] + 0.095 * Math.sin(a), 0);
    });
    const up = (p: THREE.Vector3, z: number) => p.clone().setZ(z);
    const STEPS = 11;
    feet.forEach((foot, i) => {
      const next = feet[(i + 1) % 3];
      metal.push(rod(up(foot, GROUND_Z), up(foot, HIGH), 0.013, 8));
      for (let k = 0; k < STEPS; k++) {
        const [a, b] = [0.1 + (k / STEPS) * (HIGH - 0.15), 0.1 + ((k + 1) / STEPS) * (HIGH - 0.15)];
        metal.push(rod(up(k % 2 ? next : foot, a), up(k % 2 ? foot : next, b), 0.0055, 5));
      }
    });
    dark.push(new THREE.CylinderGeometry(0.21, 0.24, 0.05, 28).rotateX(Math.PI / 2).translate(from[0], from[1], 0));
    dark.push(
      new THREE.CylinderGeometry(0.115, 0.115, 0.03, 20).rotateX(Math.PI / 2).translate(from[0], from[1], HIGH)
    );

    // The lamp on top looks at the middle of the field
    const head = new THREE.Vector3(from[0], from[1], HIGH + 0.1);
    const aim = new THREE.Vector3(from[0] * 0.1, from[1] * 0.1, 0.25).sub(head).normalize();
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), aim);
    const place = (geometry: THREE.BufferGeometry, along: number) =>
      geometry.translate(0, along, 0).applyQuaternion(turn).translate(head.x, head.y, head.z);
    dark.push(place(new THREE.CylinderGeometry(0.105, 0.075, 0.2, 24), 0));
    dark.push(place(new THREE.CylinderGeometry(0.118, 0.118, 0.035, 24, 1, true), 0.11));
    const add = (parts: THREE.BufferGeometry[], material: THREE.Material) => {
      const mesh = new THREE.Mesh(
        mergeGeometries(parts.map((g) => (g.index === null ? g : g.toNonIndexed())))!,
        material
      );
      parts.forEach((g) => g.dispose());
      group.add(mesh);
      return mesh;
    };
    add(
      [place(new THREE.CircleGeometry(0.095, 24).rotateX(-Math.PI / 2), 0.115)],
      new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 6, 5), side: THREE.DoubleSide, fog: false })
    );
    // A strip in the alliance's color runs up the inside of the mast
    add(
      [
        new THREE.CylinderGeometry(0.011, 0.011, HIGH - 0.35, 8)
          .rotateX(Math.PI / 2)
          .translate(from[0], from[1], HIGH / 2 + 0.02)
      ],
      end
    );
    const lens = head.clone().addScaledVector(aim, 0.13);
    const beam = this.beam(lens, aim, color);
    this.beams.push(beam);
    group.add(beam, this.flare(lens, aim));

    // The string of bulbs
    const wire: THREE.Vector3[] = [];
    const bulbs: THREE.BufferGeometry[] = [];
    const a = new THREE.Vector3(...from, TIE);
    const b = new THREE.Vector3(...to, TIE);
    const count = Math.round(a.distanceTo(b) * BULBS_PER_METER);
    for (let k = 0; k < count; k++) {
      const p = sagPoint(a, b, k / count);
      wire.push(p, sagPoint(a, b, (k + 1) / count));
      if (k === 0) continue;
      dark.push(new THREE.CylinderGeometry(0.01, 0.013, 0.03, 8).rotateX(Math.PI / 2).translate(p.x, p.y, p.z - 0.014));
      bulbs.push(new THREE.SphereGeometry(0.021, 10, 8).scale(1, 1, 1.2).translate(p.x, p.y, p.z - 0.05));
    }
    group.add(
      new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints(wire),
        new THREE.LineBasicMaterial({ color: 0x0c0914 })
      )
    );
    add(bulbs, looks.bulb);
    add(metal, looks.metal);
    add(dark, looks.dark);

    this.group.add(group);
    this.sides.push({ group, normal, reach: Math.abs(normal.x) > 0 ? POST_X : POST_Y });
  }

  /** Warm bulbs. At a show their other color runs along the strings. */
  private bulb(): THREE.Material {
    return new THREE.ShaderMaterial({
      fog: false,
      uniforms: { time: this.time, flash: this.flash, warm: { value: BULB } },
      vertexShader:
        "varying vec3 vAt; void main() { vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `
        uniform float time;
        uniform vec3 flash;
        uniform vec3 warm;
        varying vec3 vAt;
        void main() {
          float strong = min(max(flash.r, max(flash.g, flash.b)) * 0.35, 1.0);
          float run = 0.5 + 0.5 * sin((abs(vAt.x) + abs(vAt.y)) * 3.2 - time * 15.0);
          gl_FragColor = vec4(mix(warm, flash * 1.6 + 0.2, strong * run), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    });
  }

  /** What you see when you look into a lamp: rays, and a faint ring. */
  private flare(lens: THREE.Vector3, aim: THREE.Vector3): THREE.Points {
    const points = new THREE.Points(
      new THREE.BufferGeometry().setFromPoints([lens]),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        blending: THREE.AdditiveBlending,
        uniforms: { pixels: this.pixels, aim: { value: aim } },
        vertexShader: `
          uniform float pixels;
          uniform vec3 aim;
          varying float vShow;
          void main() {
            vec3 eye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
            vec4 seen = modelViewMatrix * vec4(position, 1.0);
            vShow = pow(max(dot(normalize(eye - position), aim), 0.0), 2.5) * smoothstep(0.8, 2.5, -seen.z);
            gl_Position = projectionMatrix * seen;
            // Partly as large as it looks in the lens, wherever it is
            gl_PointSize = vShow > 0.01 ? clamp((0.55 / -seen.z + 0.10) * pixels, 8.0, 400.0) : 0.0;
          }`,
        fragmentShader: `
          varying float vShow;
          void main() {
            vec2 p = gl_PointCoord * 2.0 - 1.0, q = vec2(p.x + p.y, p.y - p.x) * 0.7071;
            float r = length(p), rays = 0.0;
            rays += exp(-abs(p.y) * 60.0) * exp(-abs(p.x) * 3.2) + 0.55 * exp(-abs(p.x) * 70.0) * exp(-abs(p.y) * 5.0);
            rays += 0.30 * (exp(-abs(q.x) * 70.0) * exp(-abs(q.y) * 6.0) + exp(-abs(q.y) * 70.0) * exp(-abs(q.x) * 6.0));
            float ring = exp(-pow((r - 0.62) * 22.0, 2.0));
            vec3 c = vec3(1.0, 0.86, 0.66) * (rays * 0.55 + exp(-r * 7.0) * 0.55) + vec3(0.30, 0.16, 0.55) * ring * 0.10;
            gl_FragColor = vec4(c * vShow * (1.0 - smoothstep(0.75, 1.0, r)), 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`
      })
    );
    points.frustumCulled = false;
    points.renderOrder = 9;
    return points;
  }

  /** The lamp's light in the dusty air: brightest at the lamp, gone before it reaches the floor. */
  private beam(from: THREE.Vector3, aim: THREE.Vector3, color: THREE.Color): THREE.Mesh {
    const LONG = 3.9;
    const geometry = new THREE.CylinderGeometry(0.95, 0.085, LONG, 40, 12, true).translate(0, LONG / 2, 0);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), aim));
    geometry.translate(from.x, from.y, from.z);
    const tint = color
      .clone()
      .multiplyScalar(0.1)
      .add(new THREE.Color(0.95, 0.8, 0.62));
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        forceSinglePass: true,
        fog: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          time: this.time,
          much: this.much,
          tint: { value: tint },
          start: { value: from },
          aim: { value: aim }
        },
        vertexShader: `
          varying vec3 vSeen;
          varying vec3 vOut;
          varying vec3 vAt;
          void main() {
            vec4 seen = modelViewMatrix * vec4(position, 1.0);
            vSeen = seen.xyz;
            vOut = normalMatrix * normal;
            vAt = position;
            gl_Position = projectionMatrix * seen;
          }`,
        fragmentShader: `
          uniform float time;
          uniform float much;
          uniform vec3 tint;
          uniform vec3 start;
          uniform vec3 aim;
          varying vec3 vSeen;
          varying vec3 vOut;
          varying vec3 vAt;
          void main() {
            float along = dot(vAt - start, aim) / ${LONG.toFixed(2)};
            // Through the middle you look through more of it than at the edge
            float thick = pow(abs(dot(normalize(vOut), normalize(vSeen))), 2.2);
            float drift = 0.80 + 0.20 * sin(vAt.x * 5.0 + time * 0.5) * sin(vAt.y * 4.0 - time * 0.4) * sin(vAt.z * 6.0 + time * 0.3);
            float show = thick * drift * pow(clamp(1.0 - along, 0.0, 1.0), 2.4) * 0.26 / (0.35 + along * 2.4) * smoothstep(0.6, 2.2, -vSeen.z);
            gl_FragColor = vec4(tint * show * much, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`
      })
    );
    mesh.renderOrder = 7;
    return mesh;
  }
}
