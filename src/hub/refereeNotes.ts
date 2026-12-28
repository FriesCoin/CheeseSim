// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** The referee's notes under the Driver Station: what a referee would have said about this match. */

import type { RuleNote } from "../shared/physics/robotsim/Referee";

const LEVELS = { foul: "Likely a foul", warning: "Warning", info: "For your information" };

export function showNotes(box: HTMLElement, notes: RuleNote[]) {
  const key = JSON.stringify(notes.map((n) => [n.id, n.level, n.text, n.count]));
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.hidden = notes.length === 0;
  const title = document.createElement("h2");
  title.textContent = "Referee's notes";
  box.replaceChildren(
    title,
    ...notes.map((note) => {
      const row = document.createElement("div");
      row.className = "rule " + note.level;
      const rule = document.createElement("b");
      rule.textContent = note.rule;
      rule.title = LEVELS[note.level];
      const text = document.createElement("span");
      text.textContent = note.text + (note.count > 1 ? " (" + note.count + " times)" : "");
      row.append(rule, text);
      return row;
    })
  );
}
