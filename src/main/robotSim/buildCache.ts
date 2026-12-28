// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/**
 * Remembers what the last build of a project gave, so that loading code that hasn't changed (a port was renamed, the app was
 * opened again) doesn't wait for Gradle.
 */

import crypto from "crypto";
import fs from "fs";
import path from "path";

/** Folders that builds and editors write to: they say nothing about the code. */
const NOT_CODE = new Set(["build", ".gradle", ".git", ".idea", ".kotlin", ".cxx", ".externalNativeBuild", "captures"]);
/** A project with more files than this isn't one: don't look through somebody's whole disk. */
const MOST_FILES = 20000;
/** What a build file says when it uses code from somewhere else, which could change without anything here changing. */
const FROM_OUTSIDE = /includeBuild|mavenLocal|SNAPSHOT|\.\.[/\\]\.\.|:[\d.]*\+['"]/;

/** Changes whenever a file of the project does (null = it can't be told for this project). */
export function fingerprint(root: string, buildScript: string): string | null {
  const hash = crypto.createHash("sha256").update(fs.readFileSync(buildScript));
  let count = 0;
  const walk = (dir: string): boolean => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const at = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!NOT_CODE.has(entry.name) && !walk(at)) return false;
        continue;
      }
      if (++count > MOST_FILES || entry.isSymbolicLink()) return false;
      if (/\.(gradle|kts|toml)$/.test(entry.name) && FROM_OUTSIDE.test(fs.readFileSync(at, "utf-8"))) return false;
      const { size, mtimeMs } = fs.statSync(at);
      hash.update(at + "|" + size + "|" + mtimeMs + "\n");
    }
    return true;
  };
  try {
    return walk(root) ? hash.digest("hex") : null;
  } catch {
    return null;
  }
}

export default class BuildCache {
  private file: string;

  constructor(cacheDir: string, root: string) {
    this.file = path.join(
      cacheDir,
      "build-" + crypto.createHash("sha256").update(root).digest("hex").slice(0, 16) + ".json"
    );
  }

  /** The build's result if this is still the code it was made from, and it is still there. */
  get(key: string | null): string[] | null {
    if (key === null) return null;
    try {
      const saved: { key: string; classpath: string[] } = JSON.parse(fs.readFileSync(this.file, "utf-8"));
      if (saved.key !== key) return null;
      const files = saved.classpath.map((line) => ({
        classes: line.startsWith("CLASSES "),
        at: line.slice(line.indexOf(" ") + 1)
      }));
      // Java and Kotlin have a folder of classes each: a project may use only one
      const compiled = files.some((f) => f.classes && fs.existsSync(f.at) && fs.readdirSync(f.at).length > 0);
      return compiled && files.every((f) => f.classes || fs.existsSync(f.at)) ? saved.classpath : null;
    } catch {
      return null;
    }
  }

  set(key: string | null, classpath: string[]) {
    if (key === null) return this.forget();
    fs.writeFileSync(this.file, JSON.stringify({ key, classpath }));
  }

  forget() {
    fs.rmSync(this.file, { force: true });
  }
}
