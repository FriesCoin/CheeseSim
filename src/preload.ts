// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** The page's only way out: messages to and from the main process (src/shared/WindowMessages.ts). */

import { contextBridge, ipcRenderer, webUtils } from "electron";

contextBridge.exposeInMainWorld("host", {
  platform: process.platform,
  send: (name: string, data: unknown) => ipcRenderer.send("to-main", { name, data }),
  receive: (handler: (message: unknown) => void) => {
    ipcRenderer.on("to-window", (_, message) => handler(message));
    ipcRenderer.send("ready");
  },
  filePath: (file: File) => webUtils.getPathForFile(file)
});
