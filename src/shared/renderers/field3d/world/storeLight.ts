// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import { FRONT } from "./layout";

const number = (v: number) => v.toFixed(3);
const between = ([a, b]: [number, number]) =>
  `(smoothstep(${number(a)} - soft, ${number(a)} + soft, u) - smoothstep(${number(b)} - soft, ${number(b)} + soft, u))`;
const [big] = FRONT.windows;

/** What falls out of the store's windows and its door onto the street. The store and the ground share it. */
export const STORE_LIGHT_GLSL = `
  /** @param at To the right along the front, and how far in front of it (m). */
  float storeLight(vec2 at) {
    float away = max(at.y, 0.0), soft = 0.035 + 0.11 * away, u = at.x / (1.0 + 0.27 * away);
    // Each opening lays a patch on the street that gets wider and softer. The bar in the big window leaves a stripe
    float bar = (u - ${number((big[0] + big[1]) / 2)}) / (0.03 + 0.5 * soft);
    float windows = ${FRONT.windows.map(between).join(" + ")};
    windows *= (1.0 - 0.55 * exp(-bar * bar) / (1.0 + 3.0 * away)) * smoothstep(0.0, 0.45, away);
    return max(windows + ${between(FRONT.door)}, 0.0) * exp(-away * 0.36);
  }
`;
