// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * How bright light becomes a color on the screen, and a few changes to the shaders Three.js comes with. They are made once,
 * before anything is drawn, and count for every material.
 */

import * as THREE from "three";
import type { GraphicsMode } from "../../../Preferences";

/**
 * The color grade, on the developed picture: a little more contrast, cool shadows against warm highlights, and more color
 * where there is little. Black stays black, and colors that are strong already (the alliances') are barely pushed.
 * Change the look here. All zeros and ones = no grade.
 */
const GRADE_GLSL = `
  const float GRADE_CONTRAST = 0.22;
  const float GRADE_VIBRANCE = 0.20;
  const vec3 GRADE_SHADOWS = vec3(0.93, 0.99, 1.07);
  const vec3 GRADE_HIGHLIGHTS = vec3(1.045, 1.0, 0.93);
  vec3 grade(vec3 color) {
    // Worked out on the numbers a screen gets, so that equal steps look equal
    vec3 c = pow(color, vec3(1.0 / 2.2));
    c = mix(c, c * c * (3.0 - 2.0 * c), GRADE_CONTRAST);
    float gray = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float strength = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
    c = mix(vec3(gray), c, 1.0 + GRADE_VIBRANCE * (1.0 - strength));
    c *= mix(GRADE_SHADOWS, vec3(1.0), smoothstep(0.0, 0.5, gray));
    c *= mix(vec3(1.0), GRADE_HIGHLIGHTS, smoothstep(0.5, 1.0, gray));
    return pow(clamp(c, 0.0, 1.0), vec3(2.2));
  }
`;

/** The film: soft shoulders for bright light, a little more contrast, and colors that stay themselves until they glow. */
export const FILM_GLSL = `
  ${GRADE_GLSL}
  vec3 film(vec3 light) {
    // ACES (Stephen Hill's fit)
    const mat3 into = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
    const mat3 back = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
    vec3 v = into * light * 1.12;
    vec3 aces = clamp(back * ((v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081)), 0.0, 1.0);
    // On its own it turns blue into purple and red into orange: half of it goes by brightness alone
    float bright = max(light.r, max(light.g, light.b)), curved = 1.0 - exp(-bright * 1.12);
    vec3 plain = light / max(bright, 1e-4) * curved;
    plain = mix(plain, vec3(curved), smoothstep(0.80, 1.0, curved) * 0.75);
    vec3 c = mix(aces, plain, 0.38);
    float gray = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = max(mix(vec3(gray), c, 1.10), 0.0);
    // Shadows lean to violet, highlights to gold
    c *= mix(vec3(0.965, 0.955, 1.07), vec3(1.018, 1.0, 0.965), smoothstep(0.0, 0.62, gray));
    return grade(clamp(c, 0.0, 1.0));
  }
`;

/**
 * Pictures that are worked on further store light squeezed between 0 and 1. The dots along an edge are averaged that way: next to
 * a lamp a hundred times as bright, one of four dots would already look like the lamp itself, and every edge would be jagged.
 */
export const SQUEEZE_GLSL = `
  vec3 squeezed(vec3 light) { return light / (1.0 + max(light.r, max(light.g, light.b))); }
  vec3 stretched(vec3 light) { return light / max(1.0 - max(light.r, max(light.g, light.b)), 0.03); }
`;

/** Makes a render target one that gets squeezed light. */
export function squeezeInto(target: THREE.WebGLRenderTarget) {
  // Three only applies a tone mapping to the canvas and to a headset's picture. Ours does the squeezing
  (target as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
  target.texture.colorSpace = THREE.LinearSRGBColorSpace;
}

/**
 * Nothing but a lamp is brighter than this: a glint a thousand times brighter than white would flash and leave jagged edges. And
 * with much more than white (1), a whole aluminum bar in the sun glows like a lamp.
 */
const BRIGHTEST = 1.7;

/**
 * Shadows that are sharp where something touches the floor and soften the higher it is. `radius` = how quickly.
 *
 * It looks around in a spiral. The four pixels of every 2 x 2 block look in between each other's places and share what they
 * found, so it looks as smooth as four times as many. But not where a shadow's edge is only a few pixels wide, like far away:
 * there every pixel looks for itself, or the edge would be made of blocks.
 */
const softShadow = (find: number, look: number) => `
  vec2 side = 0.5 - mod(floor(gl_FragCoord.xy), 2.0);
  float mine = (dot(0.5 - side, vec2(1.0, 2.0)) + 0.5) / 4.0, pixel = max(length(fwidth(shadowCoord.xy)), 1e-6);
  float reach = 0.022;
  vec2 found = vec2(0.0);
  for (int i = 0; i < ${find}; i++) {
    float k = float(i) + mine, a = k * 4.0 * 2.3999632;
    vec2 at = shadowCoord.xy + vec2(cos(a), sin(a)) * sqrt(k / ${find.toFixed(1)}) * reach;
    float d = unpackRGBAToDepth(textureLod(shadowMap, at, 0.0));
    if (d < shadowCoord.z - 0.0004) found += vec2(1.0, d);
  }
  found += dFdx(found) * side.x;
  found += dFdy(found) * side.y;
  if (found.x > ${(find - 0.1).toFixed(1)}) {
    shadow = 0.0; // In the middle of a shadow there is nothing to soften
  } else if (found.x > 0.1) {
    float soft = clamp((shadowCoord.z - found.y / found.x) * shadowRadius, max(1.2 / shadowMapSize.x, 0.75 * pixel), reach);
    shadowShare = step(6.0, soft / pixel);
    if (shadowShare < 0.5) mine = 0.5;
    shadow = 0.0;
    for (int i = 0; i < ${look}; i++) {
      float k = float(i) + mine, a = k * 4.0 * 2.3999632;
      vec2 at = shadowCoord.xy + vec2(cos(a), sin(a)) * sqrt(k / ${look.toFixed(1)}) * soft;
      shadow += step(shadowCoord.z - soft * 0.018, unpackRGBAToDepth(textureLod(shadowMap, at, 0.0)));
    }
    shadow *= 1.0 / ${look.toFixed(1)};
  }
`;
const SHARE_IN_BLOCK = `
  #ifdef SHADOWMAP_TYPE_PCF_SOFT
    vec2 side = 0.5 - mod(floor(gl_FragCoord.xy), 2.0);
    float alone = shadow;
    shadow += dFdx(shadow) * side.x;
    shadow = mix(alone, clamp(shadow + dFdy(shadow) * side.y, 0.0, 1.0), shadowShare);
  #endif
`;

/**
 * A lamp without a shadow, worked out the way phones do it: a third of the work of Three's own, and next to the sun it looks the same.
 * (After "Optimizing PBR for Mobile", Brian Karis and others.)
 */
const LAMP_GLSL = `
  void lampLight(const in IncidentLight lamp, const in vec3 facing, const in vec3 toEye, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
    vec3 light = lamp.color * (max(dot(facing, lamp.direction), 0.0) * RECIPROCAL_PI);
    vec3 middle = normalize(lamp.direction + toEye);
    float nh = max(dot(facing, middle), 0.0), lh = max(dot(lamp.direction, middle), 0.0);
    float rough = material.roughness * material.roughness, rough2 = rough * rough, d = nh * nh * (rough2 - 1.0) + 1.0;
    reflectedLight.directDiffuse += light * material.diffuseColor;
    reflectedLight.directSpecular += light * material.specularColor * min(rough2 / (d * d * max(0.1, lh * lh) * (rough * 4.0 + 2.0)), 60.0);
  }
`;
const ALL_LIGHT =
  "RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );";
const LAMP = "( UNROLLED_LOOP_INDEX >= NUM_DIR_LIGHT_SHADOWS )";
const LAMP_LIGHT = "lampLight( directLight, geometryNormal, geometryViewDir, material, reflectedLight );";

/**
 * The fourth number of a corner's color is how much light from all around gets there (workers/daylight.ts). Lamps that cast no shadow
 * would shine right through a robot's walls: they are dimmed like the sky.
 */
const DAYLIGHT = `
  #ifdef USE_COLOR_ALPHA
    reflectedLight.indirectDiffuse *= vColor.a;
    reflectedLight.indirectSpecular *= vColor.a;
    #ifdef USE_CLEARCOAT
      clearcoatSpecularIndirect *= vColor.a;
    #endif
  #endif
`;

/** Only the sun gets all of the work, and its shadows are only looked up where it shines. */
function lighterLights(chunk: string): string {
  const [first, sunlight] = chunk.split("DirectionalLight directionalLight;");
  const either = (lamp: string, light = lamp) => `
    #if defined( USE_COLOR_ALPHA ) && ${lamp}
      directLight.color *= vColor.a;
    #endif
    #if defined( STANDARD ) && ${light}
      ${LAMP_LIGHT}
    #else
      ${ALL_LIGHT}
    #endif`;
  return [
    first.replaceAll(ALL_LIGHT, either("1")),
    sunlight
      .replace(ALL_LIGHT, either(LAMP, LAMP + " && NUM_DIR_LIGHT_SHADOWS > 0"))
      .replace(
        "( directLight.visible && receiveShadow ) ? getShadow(",
        "( directLight.visible && receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 ) ? getShadow("
      )
  ].join("DirectionalLight directionalLight;");
}

const original = { ...THREE.ShaderChunk };

/** Far things fade into the glow over the horizon. `fogNear` = where that starts, `fogFar` = how gradual it is (m). */
const FOG = `
  #ifdef USE_FOG
    float fogFactor = (1.0 - exp(-max(vFogDepth - fogNear, 0.0) / fogFar)) * 0.62;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
  #endif
`;

export function loadFilm(mode: GraphicsMode) {
  const chunks = THREE.ShaderChunk as Record<string, string>;
  chunks.tonemapping_pars_fragment = original.tonemapping_pars_fragment.replace(
    "vec3 CustomToneMapping( vec3 color ) { return color; }",
    // Low power draws straight on the canvas. The others develop the film later (Picture.ts)
    mode === "low-power"
      ? FILM_GLSL + "vec3 CustomToneMapping(vec3 color) { return film(color * toneMappingExposure); }"
      : SQUEEZE_GLSL + "vec3 CustomToneMapping(vec3 color) { return squeezed(color); }"
  );
  chunks.opaque_fragment = `
    #ifdef STANDARD
      if (!(outgoingLight.r + outgoingLight.g + outgoingLight.b >= 0.0)) outgoingLight = vec3(0.0);
      outgoingLight = min(outgoingLight, vec3(${BRIGHTEST.toFixed(1)}));
    #endif
    ${original.opaque_fragment}`;
  chunks.fog_fragment = FOG;
  chunks.lights_physical_pars_fragment = original.lights_physical_pars_fragment + LAMP_GLSL;
  chunks.lights_fragment_begin = lighterLights(original.lights_fragment_begin);
  chunks.aomap_fragment = DAYLIGHT + original.aomap_fragment;
  const start = original.shadowmap_pars_fragment.indexOf("#elif defined( SHADOWMAP_TYPE_PCF_SOFT )");
  const end = original.shadowmap_pars_fragment.indexOf("#elif defined( SHADOWMAP_TYPE_VSM )", start);
  chunks.shadowmap_pars_fragment =
    // (Not outside the function: a Mac's graphics chip is slow with variables there)
    original.shadowmap_pars_fragment
      .slice(0, start)
      .replaceAll("float shadow = 1.0;", "float shadow = 1.0, shadowShare = 1.0;") +
    "#elif defined( SHADOWMAP_TYPE_PCF_SOFT )\n" +
    (mode === "cinematic" ? softShadow(10, 16) : softShadow(5, 9)) +
    original.shadowmap_pars_fragment
      .slice(end)
      .replace("return mix( 1.0, shadow,", SHARE_IN_BLOCK + "return mix( 1.0, shadow,");
}
