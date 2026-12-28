// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The app's colors and type for canvas and WebGL code: the same values as the CSS (www/tokens.css), so a graph or a
 * field looks like the window around it. Falls back when the stylesheet isn't loaded (e.g. the XR client).
 */

const UI_FAMILY = "'Rubik Variable', ui-sans-serif, system-ui, -apple-system, sans-serif";
const DISPLAY_FAMILY = "'Bagel Fat One', 'Rubik Variable', ui-sans-serif, system-ui, sans-serif";

/** Text in canvases, as a CSS font string: `uiFont(12)`, `uiFont(13, 600)`. */
export function uiFont(px: number, weight = 400): string {
  return weight + " " + px + "px " + UI_FAMILY;
}

/** The chunky title face: names and big signs only. */
export function displayFont(px: number): string {
  return "400 " + px + "px " + DISPLAY_FAMILY;
}

/** "#7ed56f" -> "rgba(126,213,111,0.3)". Anything that isn't #rrggbb comes back unchanged. */
export function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (m === null) return color;
  const n = parseInt(m[1], 16);
  return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + alpha + ")";
}

/** Graphs that only redraw on a change add this to what they compare, so they redraw once the typeface has loaded. */
export const typeface = { loaded: false };
if (typeof document !== "undefined" && document.fonts !== undefined) {
  document.fonts.load(uiFont(12)).then(
    () => (typeface.loaded = true),
    () => {}
  );
}

const cache = new Map<string, string>();
let cacheDark: boolean | null = null;

export function themeColor(name: string, fallback: string): string {
  if (typeof window === "undefined" || typeof document === "undefined") return fallback;
  const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  if (dark !== cacheDark) {
    cache.clear();
    cacheDark = dark;
  }
  const cached = cache.get(name);
  if (cached !== undefined) return cached;
  let value = fallback;
  try {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (raw.length > 0) value = raw;
  } catch {}
  cache.set(name, value);
  return value;
}
