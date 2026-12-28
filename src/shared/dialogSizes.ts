// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Sizes of the small settings windows, for the desktop app and Lite. They match www/prompts.css: one row per option, a
 * taller one per heading, and the buttons below.
 */

const ROW = 38;
const HEADING = 74;
/** Space above the rows, and the row of buttons under them. */
const FRAME = 14 + 62;

export function promptHeight(rows: number, headings = 0): number {
  return rows * ROW + headings * HEADING + FRAME;
}

export const PROMPT_WIDTH = 350;
export const PREFERENCES_WIDTH = 450;
