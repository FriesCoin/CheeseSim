// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Finds the team's own line in what Java, Kotlin and Gradle say about an error. */

/** Everything a stack trace goes through on the way to the team's code. */
const NOT_THEIRS =
  /^(java|javax|jdk|sun|kotlin|kotlinx|android|com\.(qualcomm|acmerobotics|bylazar|google|pedropathing|seattlesolvers)|org\.(cheesesim|firstinspires\.ftc\.(?!teamcode)))\b/;

export type CodeLine = { file: string; line: number };

export function fileName({ file }: CodeLine): string {
  return file.split(/[\\/]/).pop()!;
}

/** Where in the team's code an OpMode crashed. */
export function crashLine(stack: string): CodeLine | null {
  for (const [, method, file, line] of stack.matchAll(
    /^\s*at (?:[\w.]+\/)?([\w.$<>]+)\(([\w$]+\.(?:java|kt)):(\d+)\)/gm
  )) {
    if (!NOT_THEIRS.test(method)) return { file, line: Number(line) };
  }
  return null;
}

/** "java.lang.NullPointerException: x" says no more than "NullPointerException: x". */
export function shortError(error: string): string {
  return error.split("\n")[0].replace(/^(?:[a-z_][\w]*\.)+(?=[A-Z])/, "");
}

/** A build's complaints without the long way to every file: "Shooter.java, line 42: cannot find symbol". */
export function shortBuild(output: string): string {
  return output
    .replace(/^(?:.*[\\/])?([^\\/\n]+\.java):(\d+): error: /gm, "$1, line $2: ")
    .replace(/^e: .*[\\/]([^\\/\n]+\.kt)[: (]+(\d+)[:, \d)]*/gm, "$1, line $2: ");
}

/** The hardware the code asked for that isn't in the configuration (null = the error is about something else). */
export function missingDevice(error: string): string | null {
  return /hardware device with (?:the )?name "([^"]+)"/.exec(error)?.[1] ?? null;
}

/** The first file and line that a failed build complains about (`file` is its whole path). */
export function buildLine(output: string): CodeLine | null {
  const java = /^(.+\.java):(\d+): error:/m.exec(output);
  const kotlin = /^e: (?:file:\/\/)?(.+\.kt)[: (]+(\d+)/m.exec(output);
  const found = java ?? kotlin;
  return found === null ? null : { file: found[1], line: Number(found[2]) };
}
