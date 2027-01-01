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
            "input,select{width:7em}",
            "table{border-collapse:collapse;margin:12px 0}td,th{border:1px solid #444;padding:4px 10px;text-align:right}",
            "pre{background:#000;padding:8px;overflow:auto;max-height:300px}",
            "</style>",
            "<h2>Simulated Limelight</h2>",
            "<p id=state>Connecting</p>",
            "<p>Pipeline <select id=pipe></select></p>",
            "<img id=view width=640 height=480 style='width:100%;max-width:640px;height:auto;border:1px solid #444'>",
            "<p>Only these tag IDs <input id=ids placeholder='all, or 42,43'></p>",
            "<p>Crosshair x <input id=offsetX type=number step=0.5> y <input id=offsetY type=number step=0.5> degrees</p>",
            "<p>Area % from <input id=minArea type=number step=0.1> to <input id=maxArea type=number step=0.1></p>",
            "<p>Main target <select id=sort><option>largest<option>smallest<option>leftmost<option>crosshair</select></p>",
            "<table><thead><tr><th>Tag</th><th>tx</th><th>ty</th><th>Area %</th><th>Distance (m)</th></tr></thead>",
            "<tbody id=tags></tbody></table>",
            "<details><summary>JSON from /results</summary><pre id=raw></pre></details>",
            "<script>",
            "const $ = (id) => document.getElementById(id);",
            "const keys = ['ids', 'offsetX', 'offsetY', 'minArea', 'maxArea', 'sort'];",
            "$('view').src = 'http://' + location.hostname + ':5800/';",
            "for (let i = 0; i < 10; i++) $('pipe').add(new Option(i));",
            "let shown = -1;",
            "async function settings(i, extra = '') {",
            "  const s = await (await fetch('/sim-settings?index=' + i + extra)).json();",
            "  for (const k of keys) $(k).value = s[k];",
            "}",
            "$('pipe').onchange = () => fetch('/pipeline-switch?index=' + $('pipe').value);",
            "for (const k of keys) $(k).onchange = () => settings(shown, '&' + k + '=' + encodeURIComponent($(k).value));",
            "async function update() {",
            "  try {",
            "    const r = await (await fetch('/results')).json();",
            "    const s = await (await fetch('/status')).json();",
            "    const tags = r.Fiducial || [];",
            "    $('state').textContent = 'Pipeline ' + s.pipelineIndex + ', ' + tags.length + ' tag(s) in view';",
            "    if (s.pipelineIndex !== shown) { shown = s.pipelineIndex; $('pipe').value = shown; await settings(shown); }",
            "    $('tags').replaceChildren();",
            "    for (const t of tags) {",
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
