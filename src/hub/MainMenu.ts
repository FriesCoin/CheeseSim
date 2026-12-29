// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The main menu, a place of its own: your robot on a wheel of cheese out in space, and next to it what to play, your robot, the
 * tools, the settings. It decides nothing itself. Its choices are the side panel's own, shown a second time (`data-like`), and its buttons press the panel's.
 * Mouse, arrow keys and a controller all work.
 */

import { savedEvent } from "../shared/physics/robotsim/TeamEvent";
import type DriveSim from "./DriveSim";
import type FieldView from "./FieldView";
import { pastRuns } from "./runHistory";

type Page = "main" | "match" | "practice" | "tools" | "settings";

const START_KEY = "cheesescope.menuAtStart";
/** How often it looks at the panel again (ms). */
const REFRESH_MS = 150;
/** Nobody touched anything for this long: the picture stands still (ms). */
const REST_AFTER_MS = 150000;
/** A stick or arrow held down goes on after this long, then this often (ms). */
const REPEAT_AFTER_MS = 380;
const REPEAT_MS = 130;

type Key = "up" | "down" | "left" | "right" | "press" | "back";
const KEYS: Record<string, Key> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Escape: "back"
};

export default class MainMenu {
  private root = document.getElementById("menu")!;
  private side = document.getElementById("side")!;
  private page: Page = "main";
  private isUp = false;
  private refreshedAt = 0;
  private touchedAt = performance.now();
  private resting = false;
  /** What the controllers hold down, and when that counts again. */
  private held = new Map<Key, number>();
  /** The item each page was left at. */
  private last = new Map<Page, HTMLElement>();

  constructor(
    private sim: DriveSim,
    private field: FieldView
  ) {
    this.root.querySelectorAll<HTMLElement>("[data-go]").forEach((item) => {
      item.addEventListener("click", () => this.go(item.dataset.go!));
      // The mouse and the arrow keys move the same mark
      item.addEventListener("pointermove", () => {
        if (document.activeElement !== item) item.focus({ preventScroll: true });
      });
    });
    this.root.querySelectorAll<HTMLSelectElement>("select[data-like]").forEach((copy) =>
      copy.addEventListener("change", () => {
        const own = this.own<HTMLSelectElement>(copy);
        own.value = copy.value;
        own.dispatchEvent(new Event("change"));
        this.refresh();
      })
    );
    this.root.querySelectorAll<HTMLElement>("button[data-like]").forEach((copy) =>
      copy.addEventListener("click", () => {
        this.own<HTMLButtonElement>(copy).click();
        this.refresh();
      })
    );
    this.connectSettings();
    window.addEventListener("keydown", (event) => this.onKey(event));
    for (const type of ["pointermove", "pointerdown", "keydown"]) {
      window.addEventListener(type, () => (this.touchedAt = performance.now()), true);
    }
  }

  isOpen(): boolean {
    return this.isUp;
  }

  /** Whether the app starts with it. */
  static atStart(): boolean {
    return localStorage.getItem(START_KEY) !== "no";
  }

  open(page: Page = "main") {
    if (this.sim.isBusy()) return;
    if (!this.isUp) {
      this.isUp = true;
      this.touchedAt = performance.now();
      this.sim.setMenu(true);
      // From the field its scene fades in, else from the opening screen's sky
      document.body.classList.toggle("menu-ready", this.field.isReady());
      document.body.classList.add("at-menu");
      this.root.getAnimations().forEach((animation) => animation.cancel());
      this.root.hidden = false;
      window.host.send("at-menu", true);
    }
    this.show(page);
  }

  /** Back to the field. */
  close() {
    if (!this.isUp) return;
    this.isUp = false;
    document.body.classList.remove("at-menu");
    // It fades with its scene, over the field
    const fade = this.root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250 });
    fade.onfinish = () => (this.root.hidden = !this.isUp);
    window.host.send("at-menu", false);
    this.sim.setMenu(false);
    this.field.rest(false);
    this.field.setMenu(null);
    this.field.focus();
  }

  // -------------------------------------------------------------------------------------------- Pages

  private show(page: Page) {
    const { activeElement } = document;
    if (activeElement instanceof HTMLElement && this.root.contains(activeElement))
      this.last.set(this.page, activeElement);
    this.page = page;
    this.field.setMenu(page, this.aside());
    this.root.querySelectorAll<HTMLElement>("[data-menu]").forEach((p) => (p.hidden = p.dataset.menu !== page));
    (document.activeElement as HTMLElement | null)?.blur();
    const best = Math.max(0, ...pastRuns().map((run) => run.points));
    this.text("match", best > 0 ? "Your best: " + best + " points" : "Autonomous, then TeleOp");
    this.text("event", eventNote());
    this.refresh();
  }

  /** Something is always picked: where you left the main page, else the page's green button. */
  private mark() {
    const stops = this.stops();
    const again = this.last.get(this.page);
    const main = (selector: string) => stops.find((stop) => stop.matches(selector));
    (this.page === "main"
      ? again !== undefined && stops.includes(again)
        ? again
        : stops[0]
      : main(".menu-page .primary") ??
        (["match", "practice"].includes(this.page) ? main(".menu-code .primary") : undefined) ??
        stops[0]
    )?.focus({ preventScroll: true });
  }

  /** How much of the window the menu covers, from the left (0 to 1). In a narrow one it lies over the robot. */
  private aside(): number {
    const { right } = this.root.querySelector(".menu-column")!.getBoundingClientRect();
    return window.innerWidth < 820 ? 0 : right / window.innerWidth;
  }

  private go(to: string) {
    switch (to) {
      case "event":
        this.panel("[data-playing=event]").click();
        return this.leaveTo("drive");
      case "robot":
        return this.leaveTo("hardware");
      case "match":
      case "practice":
      case "tools":
      case "settings":
      case "main":
        return this.show(to);
      case "repeat":
      case "shots":
      case "spots":
        this.leaveTo("drive");
        return this.unfold(to);
      case "angles":
      case "drive":
        return this.leaveTo(to);
      case "play":
        this.close();
        return this.panel("[data-el=play]").click();
      case "practiceNow":
        this.close();
        return this.sim.startNow();
      case "pick":
        return this.sim.chooseProject();
      case "build":
        return this.panel("[data-el=build]").click();
      case "guide":
        return window.host.send("guide", null);
      case "quit":
        return window.host.send("quit", null);
    }
  }

  /** Closes the menu and opens a page of the panel. */
  private leaveTo(page: "drive" | "hardware" | "angles") {
    this.close();
    document.body.classList.remove("no-panel");
    this.panel("[data-page=" + page + "]").click();
  }

  /** Opens one of the panel's tools and brings it into view. */
  private unfold(tool: string) {
    const fold = this.panel("[data-el=" + tool + "]").closest("details");
    if (fold === null) return;
    fold.open = true;
    fold.scrollIntoView({ block: "start" });
    fold.querySelector("summary")?.focus({ preventScroll: true });
  }

  private back() {
    if (this.page === "main") this.close();
    else this.show("main");
  }

  // -------------------------------------------------------------------------------------------- The panel's own controls

  private panel(selector: string): HTMLElement {
    return this.side.querySelector<HTMLElement>(selector)!;
  }

  private own<T extends HTMLElement>(copy: HTMLElement): T {
    return document.querySelector<T>(copy.dataset.like!)!;
  }

  private text(name: string, text: string) {
    const element = this.root.querySelector<HTMLElement>("[data-text=" + name + "]")!;
    if (element.textContent !== text) element.textContent = text;
  }

  /** Shows what the panel shows. */
  private refresh() {
    this.refreshedAt = performance.now();
    // What these two pages play. (A robot that is just stopping keeps the panel's buttons locked for a moment)
    const playing = { match: "match", practice: "single" }[this.page as string];
    if (playing !== undefined) {
      const button = this.panel("[data-playing=" + playing + "]") as HTMLButtonElement;
      if (!button.disabled && !button.classList.contains("active")) button.click();
    }
    this.root.querySelectorAll<HTMLElement>("[data-like]").forEach((copy) => {
      const own = this.own<HTMLElement>(copy);
      const { hidden } = own.closest<HTMLElement>(".form-row") ?? own;
      const row = copy.closest<HTMLElement>(".menu-row") ?? copy;
      if (row.hidden !== hidden) row.hidden = hidden;
      if (copy instanceof HTMLSelectElement && own instanceof HTMLSelectElement) {
        const { key = "" } = own.dataset;
        if (copy.dataset.key !== key || copy.options.length !== own.options.length) {
          copy.dataset.key = key;
          copy.innerHTML = own.innerHTML;
        }
        if (copy.value !== own.value) copy.value = own.value;
        if (copy.disabled !== own.disabled) copy.disabled = own.disabled;
      } else copy.classList.toggle("active", own.classList.contains("active"));
    });

    const status = this.panel("[data-el=status]");
    const project = this.panel("[data-el=project]").textContent ?? "";
    const has = this.sim.hasProject();
    const state = /ok|warn|busy/.exec(status.className)?.[0] ?? "";
    const code = this.root.querySelector<HTMLElement>(".menu-code")!;
    code.className = "menu-code " + (has ? state : "none");
    this.text("project", has ? project : "Which robot do you want to drive?");
    this.text(
      "status",
      has ? status.textContent ?? "" : "Choose the project you open in Android Studio, or drop its folder here."
    );
    const shown = (name: string, on: boolean) => {
      const button = this.root.querySelector<HTMLElement>("[data-code=" + name + "]")!;
      if (button.hidden === on) button.hidden = !on;
    };
    shown("pick", !has);
    shown("build", has && state !== "busy" && state !== "ok");
    shown("error", has && state === "warn");

    const why = this.panel("[data-el=why]").textContent ?? "";
    for (const [name, button] of [
      ["play", "[data-el=play]"],
      ["practiceNow", "[data-el=init]"]
    ]) {
      const own = this.panel(button) as HTMLButtonElement;
      const copy = this.root.querySelector<HTMLButtonElement>("[data-go=" + name + "]")!;
      if (copy.disabled !== own.disabled) copy.disabled = own.disabled;
      this.text(name, own.disabled ? why : "");
    }

    if (!this.root.contains(document.activeElement)) this.mark();
  }

  // -------------------------------------------------------------------------------------------- Settings

  private connectSettings() {
    this.root.querySelectorAll<HTMLElement>("[data-set]").forEach((button) =>
      button.addEventListener("click", () => {
        const { set, value } = button.dataset;
        window.host.send("set-preferences", { [set!]: value });
      })
    );
    const send = (name: string, run: () => void) =>
      this.root.querySelector("[data-do=" + name + "]")!.addEventListener("click", run);
    send("robot-cad", () => window.host.send("import-cad", null));
    send("field-cad", () => window.host.send("import-field", null));
    const volume = this.root.querySelector<HTMLInputElement>("[data-is=volume]")!;
    const own = document.querySelector<HTMLInputElement>("[data-tool=volume]")!;
    volume.value = own.value;
    volume.addEventListener("input", () => {
      own.value = volume.value;
      own.dispatchEvent(new Event("input"));
    });
    const box = (name: string, on: boolean, changed: (on: boolean) => void) => {
      const input = this.root.querySelector<HTMLInputElement>("[data-is=" + name + "]")!;
      input.checked = on;
      input.addEventListener("change", () => changed(input.checked));
      return input;
    };
    box("menuAtStart", MainMenu.atStart(), (on) => localStorage.setItem(START_KEY, on ? "yes" : "no"));
    box("frameRate", this.field.showsSpeed(), () => this.field.toggleSpeed());
    box("fullScreen", false, (on) => window.host.send("full-screen", on));
  }

  /** The app's settings changed, here or in its menus. */
  showSettings() {
    const { preferences } = window;
    this.root.querySelectorAll<HTMLElement>("[data-set]").forEach((button) => {
      const now = preferences?.[button.dataset.set as "theme" | "graphics"];
      button.classList.toggle("active", now === button.dataset.value);
    });
    const is = (name: string) => this.root.querySelector<HTMLInputElement>("[data-is=" + name + "]")!;
    is("fullScreen").checked = document.body.classList.contains("fullscreen");
    is("frameRate").checked = this.field.showsSpeed();
    is("volume").value = document.querySelector<HTMLInputElement>("[data-tool=volume]")!.value;
  }

  showVersion(version: string) {
    this.text("version", version);
  }

  // -------------------------------------------------------------------------------------------- Keys and controllers

  /** What the arrow keys go through: one stop for each row. */
  private stops(): HTMLElement[] {
    const page = this.root.querySelector<HTMLElement>('[data-menu="' + this.page + '"]')!;
    const all = [
      ...page.querySelectorAll<HTMLElement>("button, select, input"),
      ...this.root.querySelectorAll<HTMLElement>(".menu-code button")
    ];
    return all.filter((element) => {
      if ((element as HTMLButtonElement).disabled || element.offsetParent === null) return false;
      const row = element.closest(".segmented");
      return row === null || element === (row.querySelector("button.active") ?? row.querySelector("button"));
    });
  }

  private onKey(event: KeyboardEvent) {
    if (!this.isUp) {
      // STOP comes first, and so does closing what is open over the field
      const open = document.querySelector(".dialog-backdrop, .run-report, .replay-bar:not([hidden])") !== null;
      const typing = (event.target as HTMLElement | null)?.closest?.("input, select, textarea") != null;
      if (event.key === "Escape" && !event.defaultPrevented && !open && !typing) this.open();
      return;
    }
    // (Enter presses buttons by itself. A list has its next choice)
    const key = event.key === "Enter" && event.target instanceof HTMLSelectElement ? "press" : KEYS[event.code];
    if (key === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
    if (this.press(key)) event.preventDefault();
  }

  /** @returns whether that did something */
  private press(key: Key): boolean {
    if (key === "back") {
      this.back();
      return true;
    }
    const stops = this.stops();
    const active = document.activeElement as HTMLElement | null;
    const row = active?.closest(".segmented") ?? null;
    const at = stops.findIndex((stop) => stop === active || (row !== null && row.contains(stop)));
    if (key === "up" || key === "down") {
      const next = at < 0 ? 0 : (at + (key === "down" ? 1 : stops.length - 1)) % stops.length;
      stops[next]?.focus();
      return true;
    }
    if (key === "press") {
      if (active instanceof HTMLSelectElement) turn(active, 1, true);
      else active?.click();
      return true;
    }
    const step = key === "right" ? 1 : -1;
    if (active instanceof HTMLSelectElement) turn(active, step, false);
    else if (row !== null) {
      const choices = [...row.querySelectorAll<HTMLElement>("button")];
      const next = choices[choices.indexOf(active!) + step];
      next?.click();
      next?.focus();
    } else return false;
    return true;
  }

  /** The controllers: D-pad or left stick, A and B. */
  private readPads(now: number) {
    const down = new Set<Key>();
    if (document.hasFocus())
      for (const pad of navigator.getGamepads()) {
        if (pad === null || !pad.connected) continue;
        const on = (button: number) => pad.buttons[button]?.pressed ?? false;
        const [x = 0, y = 0] = pad.axes;
        if (on(12) || y < -0.6) down.add("up");
        if (on(13) || y > 0.6) down.add("down");
        if (on(14) || x < -0.6) down.add("left");
        if (on(15) || x > 0.6) down.add("right");
        // (With Start it says which gamepad this one is)
        if (on(0) && !on(9)) down.add("press");
        if (on(1) && !on(9)) down.add("back");
      }
    for (const key of [...this.held.keys()]) if (!down.has(key)) this.held.delete(key);
    for (const key of down) {
      this.touchedAt = now;
      const due = this.held.get(key);
      if (due !== undefined && now < due) continue;
      const once = key === "press" || key === "back";
      this.held.set(key, once ? Infinity : now + (due === undefined ? REPEAT_AFTER_MS : REPEAT_MS));
      this.press(key);
      if (!this.isUp) return;
    }
  }

  /** Every frame. */
  update(now: number) {
    if (!this.isUp) return;
    this.readPads(now);
    if (!this.isUp) return;
    const resting = now - this.touchedAt > REST_AFTER_MS || !document.hasFocus();
    if (resting !== this.resting) {
      this.resting = resting;
      this.field.rest(resting);
    }
    if (now - this.refreshedAt < REFRESH_MS) return;
    this.refresh();
    this.field.setMenu(this.page, this.aside());
    // (Other graphics start all over)
    document.body.classList.toggle("menu-ready", this.field.isReady());
  }
}

/** The next choice of a list, or the one before. */
function turn(select: HTMLSelectElement, step: number, around: boolean) {
  const { length } = select.options;
  const next = select.selectedIndex + step;
  if (length === 0 || (!around && (next < 0 || next >= length))) return;
  select.selectedIndex = (next + length) % length;
  select.dispatchEvent(new Event("change"));
}

function eventNote(): string {
  try {
    const title = savedEvent(JSON.parse(localStorage.getItem("cheesescope.event") ?? "null"))?.title() ?? "";
    if (title !== "") return title;
  } catch {
    // None yet
  }
  return "12 teams, one winner";
}
