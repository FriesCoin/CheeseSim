// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesesim.sim.rt;

import com.sun.net.httpserver.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** The simulated Limelight's ports, as on the camera: 5800 video, 5801 web page, 5807 the API the SDK's Limelight3A driver uses. */
final class LimelightServer {
    static volatile String results = "{}";
    private static boolean started = false;

    private LimelightServer() {}

    static synchronized void start() {
        if (started) return;
        started = true;
        System.setProperty("java.awt.headless", "true");
        listen(5800, LimelightStream::answer);
        listen(5801, LimelightServer::answer);
        listen(5807, LimelightServer::answer);
    }

    private static void listen(int port, HttpHandler handler) {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getByAddress(new byte[] {127, 0, 0, 1}), port), 0);
            server.setExecutor(Executors.newCachedThreadPool(r -> {
                Thread t = new Thread(r, "limelight");
                t.setDaemon(true);
                return t;
            }));
            server.createContext("/", handler);
            server.start();
        } catch (IOException e) {
            Link.log(5, "CheeseSim", "The simulated Limelight couldn't start port " + port + " (is it in use?): " + e.getMessage());
        }
    }

    private static void answer(HttpExchange x) throws IOException {
        x.getRequestBody().readAllBytes();
        String path = x.getRequestURI().getPath(), query = x.getRequestURI().getQuery();
        Map<String, String> q = new HashMap<>();
        if (query != null) for (String pair : query.split("&")) {
            String[] kv = pair.split("=", 2);
            if (kv.length == 2) q.put(kv[0], kv[1]);
        }
        int index = LimelightPipelines.active;
        String asked = q.getOrDefault("index", "");
        if (asked.matches("[0-9]")) index = Integer.parseInt(asked);
        String body = "{}";
        String type = "application/json";
        if (path.equals("/")) {
            body = LimelightPage.HTML;
            type = "text/html; charset=utf-8";
        } else if (path.equals("/results")) {
            body = LimelightPipelines.apply(results);
        } else if (path.equals("/status")) {
            body = new JSONObject().put("cid", 0).put("cpu", 20).put("fps", 25).put("name", "limelight")
                    .put("pipelineIndex", LimelightPipelines.active).put("pipelineType", "pipe_fiducial").put("temp", 45).toString();
        } else if (path.equals("/pipeline-switch")) {
            LimelightPipelines.active = index;
            Link.send(new JSONObject().put("t", "pipeline").put("i", index));
        } else if (path.equals("/sim-settings")) {
            // Not part of the camera's API: this page's own
            LimelightPipelines.set(index, q);
            body = LimelightPipelines.get(index);
        } else if (path.equals("/update-robotorientation")) {
            body = "";
        }
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        x.getResponseHeaders().set("Content-Type", type);
        x.sendResponseHeaders(200, bytes.length == 0 ? -1 : bytes.length);
        if (bytes.length > 0) x.getResponseBody().write(bytes);
        x.close();
    }
}
