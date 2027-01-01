// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesesim.sim.rt;

/** The simulated Limelight's web page: what it sees, its pipeline and its answer. Not Limelight's own software. */
final class LimelightPage {
    private LimelightPage() {}

    static final String HTML = String.join("\n",
            "<!doctype html><meta charset=utf-8><title>Simulated Limelight</title>",
            "<meta name=viewport content='width=device-width,initial-scale=1'>",
            "<style>",
            "body{margin:0;padding:16px;background:#111;color:#eee;font:14px system-ui,sans-serif}",
            "canvas{width:100%;max-width:640px;background:#000;border:1px solid #444;display:block}",
            "table{border-collapse:collapse;margin:12px 0}td,th{border:1px solid #444;padding:4px 10px;text-align:right}",
            "pre{background:#000;padding:8px;overflow:auto;max-height:300px}",
            "</style>",
            "<h2>Simulated Limelight</h2>",
            "<p id=state>Connecting</p>",
            "<p>Pipeline <input id=pipe type=number min=0 max=9 value=0> <button id=go>Switch</button></p>",
            "<canvas id=view width=640 height=480></canvas>",
            "<table><thead><tr><th>Tag</th><th>tx</th><th>ty</th><th>Area %</th><th>Distance (m)</th></tr></thead>",
            "<tbody id=tags></tbody></table>",
            "<details><summary>JSON from /results</summary><pre id=raw></pre></details>",
            "<script>",
            "const $ = (id) => document.getElementById(id);",
            "const ctx = $('view').getContext('2d');",
            "$('go').onclick = () => fetch('/pipeline-switch?index=' + (parseInt($('pipe').value, 10) || 0));",
            "async function update() {",
            "  try {",
            "    const r = await (await fetch('/results')).json();",
            "    const s = await (await fetch('/status')).json();",
            "    const tags = r.Fiducial || [];",
            "    $('state').textContent = 'Pipeline ' + s.pipelineIndex + ', ' + tags.length + ' tag(s) in view';",
            "    ctx.clearRect(0, 0, 640, 480);",
            "    ctx.strokeStyle = '#555';",
            "    ctx.beginPath(); ctx.moveTo(320, 0); ctx.lineTo(320, 480); ctx.moveTo(0, 240); ctx.lineTo(640, 240); ctx.stroke();",
            "    $('tags').replaceChildren();",
            "    for (const t of tags) {",
            "      const side = Math.max(8, Math.sqrt(t.ta * 640 * 480));",
            "      ctx.strokeStyle = ctx.fillStyle = '#3f3';",
            "      ctx.strokeRect(t.txp - side / 2, t.typ - side / 2, side, side);",
            "      ctx.fillText('ID ' + t.fID, t.txp - side / 2, t.typ - side / 2 - 4);",
            "      const p = t.t6t_cs;",
            "      const row = $('tags').insertRow();",
            "      for (const v of [t.fID, t.tx.toFixed(1), t.ty.toFixed(1), (t.ta * 100).toFixed(2), Math.hypot(p[0], p[1], p[2]).toFixed(2)])",
            "        row.insertCell().textContent = v;",
            "    }",
            "    $('raw').textContent = JSON.stringify(r, null, 2);",
            "  } catch (e) {",
            "    $('state').textContent = 'No answer. Is the robot code still running?';",
            "  }",
            "  setTimeout(update, 200);",
            "}",
            "update();",
            "</script>");
}
