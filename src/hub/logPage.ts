// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** The Log page: what the robot code writes, and what goes wrong in it. A click on a line copies it, to ask somebody about it. */

/** Older ones go. */
const MOST = 400;
/** How long it says that something was copied (ms). */
const COPIED_MS = 1200;

export default class LogPage {
  private lines: { tag: string; text: string; bad: boolean }[] = [];
  /** How many of them aren't on the page yet. */
  private fresh = 0;

  constructor(
    private box: HTMLElement,
    private all: HTMLButtonElement
  ) {
    box.addEventListener("click", (event) => {
      const row = (event.target as HTMLElement).closest<HTMLElement>(".line");
      // Marking a few words ends with a click too
      if (row === null || !window.getSelection()!.isCollapsed) return;
      void this.copy(row.textContent!, (done) => {
        row.classList.toggle("copied", done);
        setTimeout(() => row.classList.remove("copied"), COPIED_MS);
      });
    });
    all.disabled = true;
    all.addEventListener("click", () =>
      this.copy(this.lines.map(say).join("\n"), (done) => {
        const { textContent } = all;
        all.textContent = done ? "Copied" : "Couldn't copy";
        all.disabled = true;
        setTimeout(() => {
          all.textContent = textContent;
          all.disabled = false;
        }, COPIED_MS);
      })
    );
  }

  /** @param tag Which part of the code it is from ("" = nobody says). */
  add(text: string, bad: boolean, tag = "") {
    this.lines.push({ tag, text, bad });
    if (this.lines.length > MOST) this.lines.shift();
    this.fresh = Math.min(MOST, this.fresh + 1);
  }

  /** Adds what is new. (Nothing else is touched: what you marked stays marked) */
  draw() {
    if (this.fresh === 0) return;
    const { box } = this;
    const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 20;
    const rows = this.lines.slice(-this.fresh).map((line) => {
      const row = document.createElement("div");
      row.className = line.bad ? "line bad" : "line";
      if (line.tag !== "") {
        const tag = document.createElement("b");
        tag.textContent = line.tag;
        row.append(tag, ": ");
      }
      row.append(line.text);
      return row;
    });
    this.fresh = 0;
    box.append(...rows);
    while (box.childElementCount > MOST) box.firstElementChild!.remove();
    this.all.disabled = false;
    if (atEnd) box.scrollTop = box.scrollHeight;
  }

  private async copy(text: string, then: (done: boolean) => void) {
    try {
      await navigator.clipboard.writeText(text);
      then(true);
    } catch {
      then(false);
    }
  }
}

const say = ({ tag, text }: { tag: string; text: string }) => (tag === "" ? "" : tag + ": ") + text;
