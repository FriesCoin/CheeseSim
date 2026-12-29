// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

/** Asks the graphics chip how long it works on a frame, now and then: asking takes a little time too. */
export default class ChipTimer {
  /** How long the last one took (ms, null = it doesn't say). */
  ms: number | null = null;
  private asks: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private question: WebGLQuery | null = null;
  private open = false;
  private frame = 0;

  constructor(private gl: WebGL2RenderingContext) {
    this.asks = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  }

  begin() {
    const { gl, asks } = this;
    if (asks === null || this.open) return;
    if (this.question !== null) {
      if (!gl.getQueryParameter(this.question, gl.QUERY_RESULT_AVAILABLE)) return;
      const ms = gl.getQueryParameter(this.question, gl.QUERY_RESULT) / 1e6;
      if (!gl.getParameter(asks.GPU_DISJOINT_EXT)) this.ms = this.ms === null ? ms : this.ms + (ms - this.ms) * 0.3;
      gl.deleteQuery(this.question);
      this.question = null;
    }
    if (this.frame++ % 12 !== 0) return;
    this.question = gl.createQuery();
    if (this.question === null) return;
    gl.beginQuery(asks.TIME_ELAPSED_EXT, this.question);
    this.open = true;
  }

  end() {
    if (!this.open) return;
    this.gl.endQuery(this.asks!.TIME_ELAPSED_EXT);
    this.open = false;
  }
}
