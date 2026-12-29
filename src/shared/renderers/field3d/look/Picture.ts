// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import * as THREE from "three";
import { FILM_GLSL, SQUEEZE_GLSL, squeezeInto } from "./film";

const VERTEX = "varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";

/** What every pass that looks at distances needs. */
const DISTANCE_GLSL = `
  uniform sampler2D depths;
  uniform vec2 range;
  /** How far away what is here is, straight ahead (m). */
  float distanceAt(vec2 p) {
    return range.x * range.y / (range.y - textureLod(depths, p, 0.0).x * (range.y - range.x));
  }
`;

/**
 * Corners and places where things touch get less light from around them. For each pixel: how much of the half dome over it is
 * free, looked up along a few directions in the picture (after "Practical Realtime Strategies for Accurate Indirect Occlusion",
 * Jimenez et al.). Drawn at half size: red = how free, green = how far away.
 */
const corners = (directions: number, steps: number) => `
  varying vec2 at;
  uniform vec2 view;
  uniform vec2 texel;
  ${DISTANCE_GLSL}
  const float REACH = 0.34;
  vec3 placeAt(vec2 p) { float z = distanceAt(p); return vec3((p * 2.0 - 1.0) * view * z, -z); }
  void main() {
    vec3 p = placeAt(at);
    if (-p.z > 60.0) { gl_FragColor = vec4(1.0, -p.z, 0.0, 1.0); return; }
    vec3 l = placeAt(at - vec2(texel.x, 0.0)), r = placeAt(at + vec2(texel.x, 0.0));
    vec3 d = placeAt(at - vec2(0.0, texel.y)), u = placeAt(at + vec2(0.0, texel.y));
    vec3 dx = abs(l.z - p.z) < abs(r.z - p.z) ? p - l : r - p;
    vec3 dy = abs(d.z - p.z) < abs(u.z - p.z) ? p - d : u - p;
    vec3 n = normalize(cross(dx, dy)), v = normalize(-p);
    // Farther away it looks farther, or it would be too small to see
    float reach = REACH * max(1.0, -p.z / 5.0);
    vec2 wide = min(reach / (2.0 * view * -p.z), vec2(0.16));
    float spin = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float start = fract(spin * 7.0 + 0.5 * mod(gl_FragCoord.x + gl_FragCoord.y, 2.0));
    float open = 0.0;
    for (int i = 0; i < ${directions}; i++) {
      float turn = (float(i) + spin) * 3.14159265 / ${directions.toFixed(1)};
      vec3 along = vec3(cos(turn), sin(turn), 0.0);
      vec3 across = along - dot(along, v) * v, axis = normalize(cross(across, v));
      vec3 flat_ = n - axis * dot(n, axis);
      float size = max(length(flat_), 1e-4), lean = clamp(dot(flat_, v) / size, 0.0, 1.0);
      float g = sign(dot(across, flat_)) * acos(lean);
      float low1 = cos(g + 1.5707963), low2 = cos(g - 1.5707963), h1 = low1, h2 = low2;
      for (int k = 0; k < ${steps}; k++) {
        float s = (float(k) + start) / ${steps.toFixed(1)};
        vec2 off = along.xy * wide * max(s * s, 0.004);
        vec3 a = placeAt(at + off) - p, b = placeAt(at - off) - p;
        float la = length(a), lb = length(b);
        h1 = max(h1, mix(low1, dot(a, v) / la, clamp(1.6 - 1.6 * la / reach, 0.0, 1.0)));
        h2 = max(h2, mix(low2, dot(b, v) / lb, clamp(1.6 - 1.6 * lb / reach, 0.0, 1.0)));
      }
      float a1 = acos(clamp(h1, -1.0, 1.0)), a2 = -acos(clamp(h2, -1.0, 1.0)), sine = 2.0 * sin(g);
      open += size * 0.25 * ((lean + a1 * sine - cos(2.0 * a1 - g)) + (lean + a2 * sine - cos(2.0 * a2 - g)));
    }
    open = clamp(open / ${directions.toFixed(1)}, 0.03, 1.0);
    gl_FragColor = vec4(mix(open, 1.0, smoothstep(35.0, 60.0, -p.z)), -p.z, 0.0, 1.0);
  }
`;

/** Evens out the grain, but not over an edge. */
const SMOOTH = `
  varying vec2 at;
  uniform sampler2D picture;
  uniform vec2 step_;
  void main() {
    vec2 here = textureLod(picture, at, 0.0).xy;
    float sum = here.x, all = 1.0;
    for (int i = 1; i <= 3; i++) {
      for (int k = -1; k <= 1; k += 2) {
        vec2 there = textureLod(picture, at + step_ * float(i * k), 0.0).xy;
        float w = exp(-abs(there.y - here.y) / here.y * 90.0) * (1.0 - float(i) * 0.22);
        sum += there.x * w;
        all += w;
      }
    }
    gl_FragColor = vec4(sum / all, here.y, 0.0, 1.0);
  }
`;

/** Only what is brighter than white glows. */
const GLOWING = `
  varying vec2 at;
  uniform sampler2D picture;
  uniform vec2 texel;
  uniform float exposure;
  ${SQUEEZE_GLSL}
  vec4 bright(vec2 p) {
    vec3 c = min(stretched(textureLod(picture, p, 0.0).rgb) * exposure, vec3(24.0));
    float most = max(c.r, max(c.g, c.b));
    c *= max(most - 0.95, 0.0) / max(most, 1e-4);
    // A single bright dot counts for less, or it would flicker
    return vec4(c, 1.0) / (1.0 + most);
  }
  void main() {
    vec4 sum = bright(at) * 2.0;
    sum += bright(at + texel * vec2(1.0, 1.0)) + bright(at + texel * vec2(-1.0, 1.0));
    sum += bright(at + texel * vec2(1.0, -1.0)) + bright(at + texel * vec2(-1.0, -1.0));
    gl_FragColor = vec4(sum.rgb / sum.a, 1.0);
  }
`;
const SHRINK = `
  varying vec2 at;
  uniform sampler2D picture;
  uniform vec2 texel;
  void main() {
    vec3 sum = texture2D(picture, at).rgb * 4.0;
    sum += texture2D(picture, at + texel * vec2(1.0, 1.0)).rgb + texture2D(picture, at + texel * vec2(-1.0, 1.0)).rgb;
    sum += texture2D(picture, at + texel * vec2(1.0, -1.0)).rgb + texture2D(picture, at + texel * vec2(-1.0, -1.0)).rgb;
    gl_FragColor = vec4(sum / 8.0, 1.0);
  }
`;
const GROW = `
  varying vec2 at;
  uniform sampler2D picture;
  uniform vec2 texel;
  uniform float share;
  void main() {
    vec3 sum = texture2D(picture, at + texel * vec2(-2.0, 0.0)).rgb + texture2D(picture, at + texel * vec2(2.0, 0.0)).rgb;
    sum += texture2D(picture, at + texel * vec2(0.0, -2.0)).rgb + texture2D(picture, at + texel * vec2(0.0, 2.0)).rgb;
    sum += 2.0 * (texture2D(picture, at + texel).rgb + texture2D(picture, at - texel).rgb);
    sum += 2.0 * (texture2D(picture, at + texel * vec2(-1.0, 1.0)).rgb + texture2D(picture, at + texel * vec2(1.0, -1.0)).rgb);
    gl_FragColor = vec4(sum / 12.0 * share, 1.0);
  }
`;

const DEVELOP = `
  varying vec2 at;
  uniform sampler2D picture;
  uniform sampler2D open;
  uniform sampler2D glow;
  uniform vec2 texel;
  uniform vec2 small;
  uniform float exposure;
  uniform float cornerAmount;
  uniform float glowAmount;
  uniform float seed;
  ${DISTANCE_GLSL}
  ${SQUEEZE_GLSL}
  ${FILM_GLSL}
  float freeAt(vec2 p) {
    // The half-size picture, but only from what is as far away as this
    float z = distanceAt(p);
    vec2 f = p / small - 0.5, base = (floor(f) + 0.5) * small;
    f = fract(f);
    float sum = 0.0, all = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(float(i & 1), float(i >> 1));
      vec2 s = textureLod(open, base + o * small, 0.0).xy;
      float w = mix(1.0 - f.x, f.x, o.x) * mix(1.0 - f.y, f.y, o.y) / (0.002 + abs(s.y - z) / z) + 1e-5;
      sum += s.x * w;
      all += w;
    }
    return sum / all;
  }
  void main() {
    vec3 c = stretched(textureLod(picture, at, 0.0).rgb);
    if (cornerAmount > 0.0) {
      float free_ = mix(1.0, freeAt(at), cornerAmount);
      // Bright things light their own corners
      vec3 own = clamp(c * exposure, 0.0, 1.0);
      c *= mix(vec3(free_), vec3(1.0), own * 0.45);
    }
    c *= exposure;
    c += textureLod(glow, at, 0.0).rgb * glowAmount;
    vec2 off = at - 0.5;
    c *= 1.0 - 0.30 * smoothstep(0.18, 0.95, dot(off, off) * 2.0);
    c = film(c);
    c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    // A grain finer than one step of color, so the dark sky has no bands
    vec3 g = fract(sin(dot(gl_FragCoord.xy + seed, vec2(12.9898, 78.233)) + vec3(0.0, 1.7, 3.1)) * 43758.5453);
    vec3 h = fract(sin(dot(gl_FragCoord.xy + seed, vec2(39.3468, 11.135)) + vec3(2.3, 0.4, 5.2)) * 24634.6345);
    gl_FragColor = vec4(c + (g + h - 1.0) / 255.0, 1.0);
  }
`;

/**
 * The scene was drawn smaller than the window: a smooth curve through the dots around here (Catmull-Rom) and not a line between
 * two, a little sharper than it was.
 */
const ENLARGE = `
  varying vec2 at;
  uniform sampler2D picture;
  uniform vec2 texel;
  vec3 dots(vec2 p) { return textureLod(picture, p, 0.0).rgb; }
  void main() {
    vec2 dot_ = at / texel, mid = floor(dot_ - 0.5) + 0.5, f = dot_ - mid;
    vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
    vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f)), both = 1.0 - w0 - w3;
    vec2 a = (mid - 1.0) * texel, b = (mid + w2 / both) * texel, d = (mid + 2.0) * texel;
    vec3 middle = dots(b), up = dots(vec2(b.x, d.y)), down = dots(vec2(b.x, a.y)), left = dots(vec2(a.x, b.y)), right = dots(vec2(d.x, b.y));
    vec4 sum = vec4(middle, 1.0) * both.x * both.y + vec4(up, 1.0) * both.x * w3.y + vec4(down, 1.0) * both.x * w0.y
      + vec4(left, 1.0) * w0.x * both.y + vec4(right, 1.0) * w3.x * both.y;
    vec3 c = sum.rgb / sum.a, low = min(middle, min(min(up, down), min(left, right))), high = max(middle, max(max(up, down), max(left, right)));
    c += (c - 0.25 * (up + down + left + right)) * 0.45;
    gl_FragColor = vec4(clamp(c, low, high), 1.0);
  }
`;

export type PictureQuality = {
  /** Samples for smooth edges. */
  samples: number;
  /** Directions and steps to look for corners in (null = don't). */
  corners: [number, number] | null;
  exposure: number;
};

/** Light takes four bytes for a dot instead of eight: there is nothing behind it that would need the rest. */
const LIGHT = { type: THREE.HalfFloatType, format: THREE.RGBFormat, internalFormat: "R11F_G11F_B10F" } as const;

/** Steps the glow is spread over, each half as large as the one before. The first is a quarter of the picture's size. */
const GLOW_STEPS = 4;

/**
 * Takes the picture in Standard and Cinematic. The scene is drawn with its full range of light, a lamp a hundred times as bright
 * as a shadow. Then corners get darker, bright things glow, and it is developed like film into colors a screen has.
 */
export default class Picture {
  private raw: THREE.WebGLRenderTarget;
  private open: THREE.WebGLRenderTarget[] = [];
  private glow: THREE.WebGLRenderTarget[] = [];
  /** The developed picture, when it is smaller than the window. */
  private finished = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
  private isSmaller = false;
  private stage = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private passes: Record<
    "corners" | "smooth" | "glowing" | "shrink" | "grow" | "develop" | "enlarge",
    THREE.ShaderMaterial
  >;
  private frame = 0;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private quality: PictureQuality
  ) {
    const depth = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.raw = new THREE.WebGLRenderTarget(4, 4, {
      ...LIGHT,
      samples: quality.samples,
      depthTexture: depth
    });
    squeezeInto(this.raw);
    const small = { ...LIGHT, depthBuffer: false };
    for (let i = 0; i < 2; i++)
      this.open.push(
        new THREE.WebGLRenderTarget(4, 4, {
          type: THREE.HalfFloatType,
          depthBuffer: false,
          format: THREE.RGFormat,
          minFilter: THREE.NearestFilter,
          magFilter: THREE.NearestFilter
        })
      );
    for (let i = 0; i < GLOW_STEPS; i++) this.glow.push(new THREE.WebGLRenderTarget(4, 4, small));

    const pass = (
      fragmentShader: string,
      uniforms: Record<string, unknown>,
      blending: THREE.Blending = THREE.NoBlending
    ) =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader,
        uniforms: Object.fromEntries(Object.entries(uniforms).map(([name, value]) => [name, { value }])),
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        fog: false,
        blending
      });
    const two = () => new THREE.Vector2();
    const distances = { depths: depth, range: two() };
    const [directions, steps] = quality.corners ?? [1, 1];
    const { exposure } = quality;
    this.passes = {
      corners: pass(corners(directions, steps), { ...distances, view: two(), texel: two() }),
      smooth: pass(SMOOTH, { picture: null, step_: two() }),
      glowing: pass(GLOWING, { picture: this.raw.texture, texel: two(), exposure }),
      shrink: pass(SHRINK, { picture: null, texel: two() }),
      grow: pass(GROW, { picture: null, texel: two(), share: 0.9 }, THREE.AdditiveBlending),
      develop: pass(DEVELOP, {
        ...distances,
        range: two(),
        picture: this.raw.texture,
        open: this.open[0].texture,
        glow: this.glow[0].texture,
        texel: two(),
        small: two(),
        exposure,
        cornerAmount: 0,
        glowAmount: 0.38,
        seed: 0
      }),
      enlarge: pass(ENLARGE, { picture: this.finished.texture, texel: two() })
    };
    // One triangle over everything
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    triangle.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(triangle, this.passes.develop);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  /** @param share How much smaller than the canvas the scene is drawn (1 = the same). */
  private setSize(share: number) {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const width = Math.max(8, Math.round(size.x * share));
    const height = Math.max(8, Math.round(size.y * share));
    this.isSmaller = share < 0.99;
    if (width === this.raw.width && height === this.raw.height) return;
    this.raw.setSize(width, height);
    this.finished.setSize(width, height);
    this.open.forEach((target) => target.setSize(Math.ceil(width / 2), Math.ceil(height / 2)));
    this.glow.forEach((target, i) =>
      target.setSize(Math.max(2, Math.ceil(width / 2 ** (i + 2))), Math.max(2, Math.ceil(height / 2 ** (i + 2))))
    );
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    // What was there doesn't matter: a chip that draws in tiles (Apple's) needn't fetch it
    if (material.blending === THREE.NoBlending) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      gl.invalidateFramebuffer(gl.FRAMEBUFFER, [target === null ? gl.COLOR : gl.COLOR_ATTACHMENT0]);
    }
    this.renderer.render(this.stage, this.camera);
  }

  /** Gets the shaders of something ready, all at once and without making the page wait. */
  prepare(thing: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene): Promise<unknown> {
    // They depend on what is drawn on
    const before = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.raw);
    const ready = this.renderer.compileAsync(thing, camera, scene);
    this.renderer.setRenderTarget(before);
    return ready;
  }

  /**
   * @param darkness How dark corners get: 0 = not at all (and it costs nothing), 1 = as they should.
   * @param samples Fewer than the quality's: a slow computer.
   */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, share: number, darkness: number, samples: number) {
    const { renderer, passes } = this;
    const smooth = Math.min(samples, this.quality.samples);
    if (smooth !== this.raw.samples) {
      this.raw.samples = smooth;
      this.raw.dispose(); // Made again with the next picture
    }
    this.setSize(share);
    const looks = darkness > 0.02 && this.quality.corners !== null;
    this.raw.resolveDepthBuffer = looks; // Only corners need the distances
    renderer.setRenderTarget(this.raw);
    renderer.render(scene, camera);

    // The passes don't clear, cast shadows or sort anything
    const shadows = renderer.shadowMap.enabled;
    const clear = renderer.autoClear;
    renderer.shadowMap.enabled = false;
    renderer.autoClear = false;
    const texel = (target: THREE.WebGLRenderTarget) => new THREE.Vector2(1 / target.width, 1 / target.height);
    for (const material of [passes.corners, passes.develop]) material.uniforms.range.value.set(camera.near, camera.far);

    passes.develop.uniforms.cornerAmount.value = looks ? 0.92 * darkness : 0;
    if (looks) {
      const high = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
      passes.corners.uniforms.view.value.set(high * camera.aspect, high);
      passes.corners.uniforms.texel.value.copy(texel(this.raw));
      this.draw(passes.corners, this.open[0]);
      const { x, y } = texel(this.open[0]);
      passes.smooth.uniforms.picture.value = this.open[0].texture;
      passes.smooth.uniforms.step_.value.set(x, 0);
      this.draw(passes.smooth, this.open[1]);
      passes.smooth.uniforms.picture.value = this.open[1].texture;
      passes.smooth.uniforms.step_.value.set(0, y);
      this.draw(passes.smooth, this.open[0]);
    }

    passes.glowing.uniforms.texel.value.copy(texel(this.raw));
    this.draw(passes.glowing, this.glow[0]);
    for (let i = 1; i < GLOW_STEPS; i++) {
      passes.shrink.uniforms.picture.value = this.glow[i - 1].texture;
      passes.shrink.uniforms.texel.value.copy(texel(this.glow[i - 1]));
      this.draw(passes.shrink, this.glow[i]);
    }
    for (let i = GLOW_STEPS - 1; i > 0; i--) {
      passes.grow.uniforms.picture.value = this.glow[i].texture;
      passes.grow.uniforms.texel.value.copy(texel(this.glow[i])).multiplyScalar(0.5);
      this.draw(passes.grow, this.glow[i - 1]);
    }

    passes.develop.uniforms.texel.value.copy(texel(this.raw));
    passes.develop.uniforms.small.value.copy(texel(this.open[0]));
    passes.develop.uniforms.seed.value = (this.frame++ % 64) * 1.37;
    this.draw(passes.develop, this.isSmaller ? this.finished : null);
    if (this.isSmaller) {
      passes.enlarge.uniforms.texel.value.copy(texel(this.finished));
      this.draw(passes.enlarge, null);
    }
    renderer.shadowMap.enabled = shadows;
    renderer.autoClear = clear;
  }
}
