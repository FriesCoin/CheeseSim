// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * The dashboards that your robot code starts (FTC Dashboard, Panels), beside or instead of the field. They are the real
 * pages, served by the code itself on this computer; the simulator only says where they are.
 */

export type DashboardPage = { name: string; url: string };
type Layout = "field" | "both" | "dashboard";

const LAYOUT_KEY = "cheesescope.layout";
const WIDTH_KEY = "cheesescope.dashboardWidth";
const PAGE_KEY = "cheesescope.dashboard";

export default class Dashboards {
  private switch = document.getElementById("layout")!;
  private pane = document.getElementById("dashboards")!;
  private tabs = this.pane.querySelector<HTMLElement>(".segmented")!;
  private frames = this.pane.querySelector<HTMLElement>(".frames")!;
  private pages: DashboardPage[] = [];
  private layout: Layout = (localStorage.getItem(LAYOUT_KEY) as Layout | null) ?? "field";
  private shown = localStorage.getItem(PAGE_KEY) ?? "";

  constructor() {
    this.switch.querySelectorAll<HTMLElement>("[data-layout]").forEach((button) =>
      button.addEventListener("click", () => {
        this.layout = button.dataset.layout as Layout;
        localStorage.setItem(LAYOUT_KEY, this.layout);
        this.refresh();
      })
    );
    this.pane.querySelector(".reload")!.addEventListener("click", () => {
      const frame = this.frame();
      if (frame !== undefined) frame.src = frame.src;
    });
    this.pane.querySelector(".outside")!.addEventListener("click", () => window.open(this.page()?.url));
    this.resizer();
    this.refresh();
  }

  /** The code was loaded (again), or stopped: an empty list takes its pages away. */
  set(pages: DashboardPage[]) {
    // A page belongs to the run that served it: one that is back needs loading again
    for (const frame of this.frames.querySelectorAll("iframe")) {
      if (!pages.some((page) => page.url === frame.dataset.url && this.pages.includes(page))) frame.remove();
    }
    this.pages = pages;
    this.refresh();
  }

  private page(): DashboardPage | undefined {
    return this.pages.find((page) => page.name === this.shown) ?? this.pages[0];
  }

  private frame(): HTMLIFrameElement | undefined {
    return [...this.frames.querySelectorAll("iframe")].find((frame) => frame.dataset.url === this.page()?.url);
  }

  private refresh() {
    const any = this.pages.length > 0;
    const layout = any ? this.layout : "field";
    this.switch.hidden = !any;
    this.switch
      .querySelectorAll<HTMLElement>("[data-layout]")
      .forEach((button) => button.classList.toggle("active", button.dataset.layout === layout));
    document.body.dataset.layout = layout;
    this.pane.hidden = layout === "field";

    const page = this.page();
    this.tabs.replaceChildren(
      ...this.pages.map(({ name }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = name;
        button.classList.toggle("active", name === page?.name);
        button.addEventListener("click", () => {
          this.shown = name;
          localStorage.setItem(PAGE_KEY, name);
          this.refresh();
        });
        return button;
      })
    );
    // Loaded when first looked at, then kept, so going back and forth loses nothing
    if (layout !== "field" && page !== undefined && this.frame() === undefined) {
      const frame = document.createElement("iframe");
      frame.title = page.name;
      // Their Copy buttons. Not the controllers: those already reach the code through the Driver Station
      frame.allow = "clipboard-write";
      frame.dataset.url = page.url;
      frame.src = page.url;
      this.frames.appendChild(frame);
    }
    for (const frame of this.frames.querySelectorAll("iframe")) frame.hidden = frame.dataset.url !== page?.url;
  }

  /** The line between the field and the dashboard can be dragged. */
  private resizer() {
    const line = this.pane.querySelector<HTMLElement>(".divider")!;
    const set = (share: number) => this.pane.style.setProperty("--share", Math.max(25, Math.min(75, share)) + "%");
    set(Number(localStorage.getItem(WIDTH_KEY) ?? 50));
    line.addEventListener("pointerdown", (down) => {
      line.setPointerCapture(down.pointerId);
      document.body.classList.add("resizing");
      const area = this.pane.parentElement!.getBoundingClientRect();
      let share = 50;
      const move = (event: PointerEvent) => set((share = ((area.right - event.clientX) / area.width) * 100));
      line.addEventListener("pointermove", move);
      line.addEventListener(
        "lostpointercapture",
        () => {
          line.removeEventListener("pointermove", move);
          document.body.classList.remove("resizing");
          localStorage.setItem(WIDTH_KEY, String(share));
        },
        { once: true }
      );
    });
  }
}
