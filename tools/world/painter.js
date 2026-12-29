// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Draws one of the world's pictures: runs a shader over every pixel, a tile at a time and many times over with the ray moved a
 * little (so edges are smooth), and adds it all up in full precision. See paint.cjs.
 */

const VERTEX =
  "#version 300 es\nvoid main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }";
const TILE = 128;

const text = async (url) => (await fetch(url)).text();

function program(gl, fragment) {
  const make = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      const line = Number(/ERROR: 0:(\d+)/.exec(log)?.[1] ?? 0);
      throw new Error(
        log +
          "\n" +
          source
            .split("\n")
            .slice(Math.max(0, line - 3), line + 2)
            .join("\n")
      );
    }
    return shader;
  };
  const result = gl.createProgram();
  gl.attachShader(result, make(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(result, make(gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(result);
  if (!gl.getProgramParameter(result, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(result));
  return result;
}

/** How a picture stores light: more steps for the dark, and room for things brighter than white. `most` = the brightest. */
const store = (light, most) => Math.sqrt(Math.min(Math.max(light / most, 0), 1)) * 255;

/**
 * @param job { shader, width, height, samples, most, quality, alpha, crop: [x, y, width, height] }
 * @returns The picture as a base64 WebP.
 */
window.paint = async ({ shader, width, height, samples, most = 1, quality = 0.9, alpha = false, crop = null }) => {
  const source = (await text(shader + ".frag")).replace(/#include "(.+?)"/g, "@@$1@@");
  const parts = [...source.matchAll(/@@(.+?)@@/g)].map((m) => m[1]);
  let whole = source;
  for (const part of parts) whole = whole.replace("@@" + part + "@@", await text(part));

  const gl = document.createElement("canvas").getContext("webgl2");
  gl.getExtension("EXT_color_buffer_float");
  const draw = program(gl, "#version 300 es\nprecision highp float;\nprecision highp int;\n" + whole);
  gl.useProgram(draw);
  gl.bindVertexArray(gl.createVertexArray());
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, TILE, TILE);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    gl.getParameter(gl.TEXTURE_BINDING_2D),
    0
  );
  gl.viewport(0, 0, TILE, TILE);
  gl.uniform2f(gl.getUniformLocation(draw, "size"), width, height);
  const corner = gl.getUniformLocation(draw, "corner");
  const shift = gl.getUniformLocation(draw, "shift");
  const turn = gl.getUniformLocation(draw, "turn");

  const [left, bottom, wide, high] = crop ?? [0, 0, width, height];
  const canvas = new OffscreenCanvas(wide, high);
  const context = canvas.getContext("2d");
  const picture = context.createImageData(wide, high);
  const pixels = new Float32Array(TILE * TILE * 4);
  for (let y = 0; y < high; y += TILE)
    for (let x = 0; x < wide; x += TILE) {
      const sum = new Float32Array(TILE * TILE * 4);
      gl.uniform2f(corner, left + x, bottom + y);
      for (let i = 0; i < samples; i++) {
        // Spread evenly over the pixel (the R2 sequence)
        gl.uniform2f(shift, (0.5 + i * 0.7548776662) % 1, (0.5 + i * 0.569840291) % 1);
        gl.uniform1f(turn, i);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.readPixels(0, 0, TILE, TILE, gl.RGBA, gl.FLOAT, pixels);
        for (let k = 0; k < pixels.length; k++) sum[k] += pixels[k];
      }
      for (let ty = 0; ty < Math.min(TILE, high - y); ty++)
        for (let tx = 0; tx < Math.min(TILE, wide - x); tx++) {
          const from = (ty * TILE + tx) * 4;
          const to = ((high - 1 - y - ty) * wide + x + tx) * 4;
          const solid = alpha ? sum[from + 3] / samples : 1;
          for (let k = 0; k < 3; k++) {
            // The shader gives light already multiplied by how solid it is
            const light = sum[from + k] / samples / Math.max(solid, 1e-4);
            // Half a step of noise, so smooth skies don't show steps
            picture.data[to + k] = store(light, most) + Math.random();
          }
          picture.data[to + 3] = Math.round(solid * 255);
        }
      await new Promise((done) => setTimeout(done));
    }
  context.putImageData(picture, 0, 0);
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/webp", quality })).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary);
};
