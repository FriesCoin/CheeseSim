// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Paints the far world's pictures into www/textures/world: `npm run paint:world`, or one of them: `npm run paint:world -- planet`.
 * Change what is on them in the .frag files next to this, and look at it with `-- planet --preview`: small, and not saved over
 * the real one. On a computer with a graphics card a picture takes seconds.
 *
 * They are painted ahead of time because they take far too long to work out while you play: every pixel is a light ray that
 * walks through a landscape, many times over.
 */

const { app, BrowserWindow } = require("electron");
const fs = require("fs");
const os = require("os");
const path = require("path");

/** `most` has to match the shader that shows them (world/heaven.ts): 2 for the sky, 4 for the others. */
const PICTURES = {
  planet: { width: 2048, height: 1152, samples: 12, most: 4, alpha: true, quality: 0.88 },
  land: { width: 8192, height: 576, samples: 6, most: 4, alpha: true, quality: 0.86 },
  sky: { width: 4096, height: 1184, samples: 7, most: 2, quality: 0.86 }
};
const preview = process.argv.includes("--preview");
const OUT = preview ? os.tmpdir() : path.join(__dirname, "../../www/textures/world");
const asked = process.argv.slice(2).filter((arg) => arg in PICTURES);
app.commandLine.appendSwitch("allow-file-access-from-files"); // The page reads the .frag files
void app.whenReady().then(async () => {
  const window = new BrowserWindow({ show: false });
  await window.loadFile(path.join(__dirname, "page.html"));
  let failed = false;
  for (const name of asked.length > 0 ? asked : Object.keys(PICTURES)) {
    const start = Date.now();
    try {
      const { width, height, samples, ...rest } = PICTURES[name];
      const size = preview ? { width: width / 4, height: height / 4, samples: 2 } : { width, height, samples };
      const job = JSON.stringify({ shader: name, ...size, ...rest });
      const picture = Buffer.from(await window.webContents.executeJavaScript(`window.paint(${job})`), "base64");
      fs.mkdirSync(OUT, { recursive: true });
      const file = path.join(OUT, name + (preview ? "-preview" : "") + ".webp");
      fs.writeFileSync(file, picture);
      console.log(`${file}: ${Math.round(picture.length / 1024)} KB, ${((Date.now() - start) / 1000).toFixed(1)} s`);
    } catch (error) {
      failed = true;
      console.error(`${name} didn't work: ${error}`);
    }
  }
  app.exit(failed ? 1 : 0);
});
