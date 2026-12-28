// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

import { BrowserWindow } from "electron";
import type { ToWindow } from "../../shared/WindowMessages";

export function send<K extends keyof ToWindow>(window: BrowserWindow, name: K, data: ToWindow[K]) {
  if (!window.isDestroyed()) window.webContents.send("to-window", { name, data });
}
