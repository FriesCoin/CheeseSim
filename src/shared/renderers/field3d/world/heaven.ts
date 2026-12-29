// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Everything far away, as one function of where you are and which way you look: the night sky, the chopped cheese planet and the
 * hills of cheese on the horizon. They are pictures (tools/world paints them), so they can be as detailed as they like. The sky
 * uses it, and so does whatever mirrors the sky.
 *
 * Frame: the field's, Z up, its middle at the origin, +Y away from the audience, meters.
 */

import * as THREE from "three";

/** Where the sun is, low over the audience's left. FieldLook's light comes from the same side. */
export const SUN = new THREE.Vector3(-0.8, -0.5, 0.5).normalize();
/** Where the planet is. */
const PLANET = new THREE.Vector3(0.355, 1, 0.075).normalize();
/** The same behind the main menu: next to the robot, and so far away that all of it is in the picture. */
const PLANET_AFLOAT = new THREE.Vector3(0.105, 1, 0.012).normalize();
/** The glow over the horizon: far things fade into it. */
export const HAZE = new THREE.Color(0.19, 0.06, 0.18);

const FOLDER = "textures/world/";

export type Heaven = {
  uniforms: Record<string, THREE.IUniform>;
  /** Done when the pictures are there. */
  ready: Promise<void>;
  dispose: () => void;
};

/** Unpacked away from the page, which would stand still for that long, and let go once the graphics card has it. */
async function load(texture: THREE.Texture, file: string) {
  const { premultiplyAlpha } = texture;
  try {
    const image = await createImageBitmap(await (await fetch(file)).blob(), {
      imageOrientation: "flipY",
      premultiplyAlpha: premultiplyAlpha ? "premultiply" : "none",
      colorSpaceConversion: "none"
    });
    // (An ImageBitmap is turned and multiplied already)
    texture.flipY = texture.premultiplyAlpha = false;
    texture.image = image;
    texture.onUpdate = () => image.close();
  } catch {
    texture.image = await new THREE.ImageLoader().loadAsync(file);
  }
  texture.needsUpdate = true;
}

export function loadHeaven(renderer: THREE.WebGLRenderer): Heaven {
  const waiting: Promise<void>[] = [];
  const picture = (name: string, change: (texture: THREE.Texture) => void) => {
    const texture = new THREE.Texture();
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    change(texture);
    waiting.push(load(texture, FOLDER + name + ".webp").catch(() => {})); // The sky does without it
    return texture;
  };
  const cutOut = (texture: THREE.Texture) => {
    texture.premultiplyAlpha = true;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
  };
  const around = (texture: THREE.Texture) => (texture.wrapS = THREE.RepeatWrapping);
  const uniforms = {
    skyPicture: { value: picture("sky", around) },
    planetPicture: { value: picture("planet", cutOut) },
    landPicture: {
      value: picture("land", (texture) => {
        cutOut(texture);
        around(texture);
      })
    },
    planetDirection: { value: PLANET },
    sunDirection: { value: SUN },
    /** Where the picture is taken from, in the field's frame (World.update). Until then: where shiny things mirror from (surfaces.ts). */
    viewer: { value: new THREE.Vector3(0, 0, 1.2) },
    show: { value: new THREE.Vector2(0, 0) },
    /** 1 = out in space (World.leave): no hills, and sky all around. */
    afloat: { value: 0 }
  };
  return {
    uniforms,
    ready: Promise.all(waiting).then(() => {
      // Hand them to the graphics card now, not in the middle of the first frame
      for (const { value } of [uniforms.skyPicture, uniforms.planetPicture, uniforms.landPicture])
        if (value.image) renderer.initTexture(value);
    }),
    dispose: () => {
      for (const { value } of [uniforms.skyPicture, uniforms.planetPicture, uniforms.landPicture]) value.dispose();
    }
  };
}

/** Out in space, or back on the moon. */
export function setAfloat(uniforms: Heaven["uniforms"], on: boolean) {
  uniforms.afloat.value = on ? 1 : 0;
  uniforms.planetDirection.value = on ? PLANET_AFLOAT : PLANET;
}

export const HEAVEN_GLSL = `
  uniform sampler2D skyPicture;
  uniform sampler2D planetPicture;
  uniform sampler2D landPicture;
  uniform vec3 planetDirection;
  uniform vec3 sunDirection;
  /** How much brighter the lamps at the red and the blue end are than usual (Lamps.ts). */
  uniform vec2 show;
  uniform float afloat;

  const float AROUND = 6.2831853;

  /** The color far things fade into, this way. */
  vec3 haze(vec3 v) {
    vec2 flat_ = normalize(v.xy + 1e-5);
    float toPlanet = max(dot(flat_, normalize(planetDirection.xy)), 0.0), toSun = max(dot(flat_, normalize(sunDirection.xy)), 0.0);
    return vec3(${HAZE.r.toFixed(3)}, ${HAZE.g.toFixed(3)}, ${HAZE.b.toFixed(3)})
      + vec3(0.17, 0.055, 0.13) * pow(toPlanet, 12.0) + vec3(0.24, 0.09, 0.06) * pow(toSun, 5.0);
  }

  /** Where on the planet that is: its middle is at 0, its edge 1 from there. (Only for what is about ahead) */
  vec2 onPlanet(vec3 v) {
    vec3 right = normalize(cross(planetDirection, vec3(0.0, 0.0, 1.0)));
    return vec2(dot(v, right), dot(v, cross(right, planetDirection))) / dot(v, planetDirection) * mix(6.0, 7.1, afloat);
  }

  /** @param blur 0 = sharp, 1 = twice as coarse, and so on. */
  vec3 heaven(vec3 eye, vec3 v, float blur) {
    // The sky's own light: violet over the horizon, almost black overhead
    float up = v.z + 0.07;
    vec3 c = mix(vec3(0.050, 0.019, 0.092), vec3(0.014, 0.007, 0.040), smoothstep(0.0, 0.30, up));
    c = mix(c, vec3(0.0045, 0.0028, 0.015), smoothstep(0.2, 0.8, up));
    vec3 around = haze(v);
    c += around * 0.85 * exp(-max(up, 0.0) * 13.0) * (1.0 - afloat);

    // Clouds of gas (the picture starts 14 degrees under the horizon. Under that it goes on as in a mirror)
    vec2 at = vec2(atan(v.y, v.x) / AROUND, abs(asin(clamp(v.z, -1.0, 1.0)) + 0.2443461) / 1.8151424);
    vec3 gas = textureLod(skyPicture, at, 0.0).rgb;
    c += gas * gas * 2.0 * 0.95;

    // The sun
    float toSun = dot(v, sunDirection);
    if (toSun > 0.92) c += vec3(1.0, 0.86, 0.66) * (pow(toSun, 9000.0) * 90.0 + pow(toSun, 900.0) * 1.6 + pow(toSun, 60.0) * 0.12);

    // The planet, in its own light
    if (dot(v, planetDirection) > 0.8) {
      vec2 q = onPlanet(v);
      float r = length(q);
      float lit = 0.30 + 0.70 * smoothstep(-0.9, 0.9, dot(q / max(r, 1e-3), vec2(-0.80, 0.60)));
      c += vec3(0.30, 0.15, 0.52) * lit * (exp(-max(r - 1.0, 0.0) * 7.0) * 0.55 + exp(-max(r - 1.0, 0.0) * 1.5) * 0.16);
      vec2 p = q / vec2(2.36, 1.3275) * 0.5 + 0.5;
      if (p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0) {
        vec4 s = textureLod(planetPicture, p, blur);
        vec3 light = s.rgb / max(s.a, 1e-3);
        // Down by the horizon it sinks into the glow
        light = mix(light * light * 4.0, around * 0.9, 0.45 * (1.0 - afloat) * (1.0 - smoothstep(-0.07, 0.10, v.z)));
        c = mix(c, light, s.a);
      }
    }

    // The hills: a picture on the inside of a wide cylinder, so they shift a little when you move
    float a = dot(v.xy, v.xy), b = dot(eye.xy, v.xy);
    if (afloat > 0.5 || v.z > 0.45 * sqrt(a)) return c; // Over all of them
    float t = (-b + sqrt(max(b * b - a * (dot(eye.xy, eye.xy) - 16900.0), 0.0))) / max(a, 1e-6);
    vec3 hit = eye + v * t;
    float high = ((hit.z - 1.8) / 130.0 + 0.12) / 0.442;
    if (high < 1.0) {
      vec4 s = textureLod(landPicture, vec2(atan(hit.y, hit.x) / AROUND, max(high, 0.004)), blur);
      vec3 light = s.rgb / max(s.a, 1e-3);
      c = mix(c, light * light * 4.0, s.a);
    }
    return c;
  }
`;
