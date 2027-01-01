// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesesim.sim.rt;

import com.sun.net.httpserver.HttpExchange;
import java.awt.*;
import java.awt.image.BufferedImage;
import java.io.*;
import javax.imageio.ImageIO;
import org.json.*;

/** The video stream: a drawing of where the tags are in the picture (not a rendered camera view), as MJPEG. */
final class LimelightStream {
    private LimelightStream() {}

    static void answer(HttpExchange x) throws IOException {
        x.getResponseHeaders().set("Content-Type", "multipart/x-mixed-replace; boundary=frame");
        x.sendResponseHeaders(200, 0);
        try (OutputStream out = x.getResponseBody()) {
            while (true) {
                ByteArrayOutputStream jpg = new ByteArrayOutputStream();
                ImageIO.write(draw(), "jpg", jpg);
                out.write(("--frame\r\nContent-Type: image/jpeg\r\nContent-Length: " + jpg.size() + "\r\n\r\n").getBytes());
                jpg.writeTo(out);
                out.write("\r\n".getBytes());
                out.flush();
                Thread.sleep(66);
            }
        } catch (IOException | InterruptedException e) {
            // The viewer left
        }
    }

    private static BufferedImage draw() {
        BufferedImage image = new BufferedImage(640, 480, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = image.createGraphics();
        JSONObject r = new JSONObject(LimelightPipelines.apply(LimelightServer.results));
        JSONArray tags = r.optJSONArray("Fiducial");
        for (int i = 0; tags != null && i < tags.length(); i++) {
            JSONObject t = tags.getJSONObject(i);
            JSONArray pts = t.getJSONArray("pts");
            Polygon p = new Polygon();
            for (int k = 0; k < pts.length(); k++) {
                p.addPoint((int) pts.getJSONArray(k).getDouble(0), (int) pts.getJSONArray(k).getDouble(1));
            }
            g.setColor(Color.LIGHT_GRAY);
            g.fillPolygon(p);
            g.setColor(i == 0 ? Color.YELLOW : Color.GREEN);
            g.setStroke(new BasicStroke(2));
            g.drawPolygon(p);
            g.drawString("ID " + t.getInt("fID"), p.getBounds().x, p.getBounds().y - 4);
        }
        // The crosshair, moved by the pipeline's offset (54.5 x 42 degrees across the picture)
        JSONObject s = new JSONObject(LimelightPipelines.get(LimelightPipelines.active));
        int cx = (int) (320 + 320 * Math.tan(Math.toRadians(s.getDouble("offsetX"))) / Math.tan(Math.toRadians(27.25)));
        int cy = (int) (240 - 240 * Math.tan(Math.toRadians(s.getDouble("offsetY"))) / Math.tan(Math.toRadians(21)));
        g.setColor(Color.WHITE);
        g.drawLine(cx - 15, cy, cx + 15, cy);
        g.drawLine(cx, cy - 15, cx, cy + 15);
        g.dispose();
        return image;
    }
}
