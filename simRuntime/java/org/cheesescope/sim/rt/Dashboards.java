// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.rt;

import android.content.Context;
import com.qualcomm.ftccommon.FtcEventLoop;
import com.qualcomm.robotcore.eventloop.opmode.*;
import com.qualcomm.robotcore.util.*;
import fi.iki.elonen.NanoHTTPD;
import java.io.IOException;
import java.lang.reflect.*;
import java.net.BindException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.firstinspires.ftc.robotcore.internal.webserver.WebHandler;
import org.json.*;
import org.cheesescope.sim.boot.Boot;

/**
 * Starts the dashboards in the robot code (FTC Dashboard, Panels) as the Robot Controller app does: by calling the methods
 * they marked with the SDK's annotations. Then tells CheeseScope where their pages are.
 */
final class Dashboards {
    /** Their classes, their names, and their pages. FTC Dashboard's is served by the app's own web server (8080 on a robot). */
    private static final String[][] KNOWN = {
        {"com.acmerobotics.dashboard.FtcDashboard", "FTC Dashboard", null, "/dash"},
        {"com.bylazar.panels.Panels", "Panels", "8001", "/"}
    };
    private static final Map<String, WebHandler> pages = new ConcurrentHashMap<>();
    /** What ended a dashboard's thread before its page was up, by package. */
    private static final Map<String, Throwable> stopped = new ConcurrentHashMap<>();

    private Dashboards() {}

    /** Before the hardware is set up: libraries' own start-up, and the OpModes that code registers itself. */
    static void create(Context context) {
        boolean muted = Boot.arg("NO_DASHBOARD") != null;
        if (!muted) {
            Scanners.run();
            call("OnCreate", context);
        }
        String dashboard = KNOWN[0][0];
        if (!muted && ClassScan.classNames.contains(dashboard)) {
            try {
                if (Class.forName(dashboard, true, Boot.loader).getMethod("getInstance").invoke(null) == null) Runner.startWithoutDashboard();
            } catch (Throwable e) {
                Runner.startWithoutDashboard();
            }
        }
        call("OpModeRegistrar", new OpModeList());
        ClassScan.opModes.sort(Comparator.comparing(o -> o.name));
    }

    /** Once the robot is ready to run. */
    static void connect(Context context, OpModeManagerImpl manager) {
        if (ClassScan.hooks.isEmpty() || Boot.arg("NO_DASHBOARD") != null) return;
        try {
            FtcEventLoop loop = Fakes.allocate(FtcEventLoop.class);
            for (Class<?> c = FtcEventLoop.class; c != null; c = c.getSuperclass()) {
                for (Field f : c.getDeclaredFields()) {
                    if (f.getType() != OpModeManagerImpl.class) continue;
                    f.setAccessible(true);
                    f.set(loop, manager);
                }
            }
            call("OnCreateEventLoop", context, loop);
        } catch (Throwable e) {
            warn("The dashboards can't start OpModes", e);
        }
        int port = 0;
        try {
            call("WebHandlerRegistrar", context, webServer(WebHandlerManager.class));
            if (!pages.isEmpty()) port = serve();
        } catch (Throwable e) {
            warn("FTC Dashboard's page couldn't start", e);
        }
        int web = port;
        Thread announce = new Thread(() -> announce(web), "dashboards");
        announce.setDaemon(true);
        announce.start();
    }

    private static void call(String annotation, Object... args) {
        for (ClassScan.Hook hook : ClassScan.hooks) {
            if (!hook.annotation.equals(annotation)) continue;
            try {
                for (Method m : Class.forName(hook.className, true, Boot.loader).getDeclaredMethods()) {
                    if (!m.getName().equals(hook.method) || m.getParameterCount() != args.length || !Modifier.isStatic(m.getModifiers())) continue;
                    m.setAccessible(true);
                    m.invoke(null, args);
                }
            } catch (Throwable e) {
                warn(hook.className + "." + hook.method + " failed", e instanceof InvocationTargetException ? e.getCause() : e);
            }
        }
    }

    static void threadStopped(Throwable e) {
        for (String[] known : KNOWN) {
            String code = known[0].substring(0, known[0].lastIndexOf('.') + 1);
            for (StackTraceElement at : e.getStackTrace()) if (at.getClassName().startsWith(code)) stopped.putIfAbsent(known[0], e);
        }
    }

    static void warn(String what, Throwable e) {
        Link.log(5, "Drive Sim", what + ": " + e);
        Link.log(3, "Drive Sim", Runner.trace(e));
    }

    /** The SDK's web server, as far as pages register themselves with it. */
    private static <T> T webServer(Class<T> type) {
        return type.cast(Proxy.newProxyInstance(Boot.loader, new Class<?>[] {type}, (proxy, method, args) -> {
            switch (method.getName()) {
                case "getWebHandlerManager": return webServer(WebHandlerManager.class);
                case "getWebServer": return webServer(WebServer.class);
                case "register": pages.put((String) args[0], (WebHandler) args[1]); return null;
                case "getRegistered": return pages.get((String) args[0]);
                case "wasStarted": return true;
                case "hashCode": return 1;
                case "equals": return proxy == args[0];
                case "toString": return "web server";
                default: return null;
            }
        }));
    }

    private static int serve() throws IOException {
        // The port it has on a robot, unless something else on this computer uses it
        for (int port : new int[] {8080, 0}) {
            NanoHTTPD server = new NanoHTTPD(port) {
                @Override
                public Response serve(IHTTPSession session) {
                    WebHandler page = pages.get(session.getUri());
                    if (page == null) return newFixedLengthResponse(Response.Status.NOT_FOUND, MIME_PLAINTEXT, "Not found");
                    try {
                        return page.getResponse(session);
                    } catch (IOException | ResponseException e) {
                        return newFixedLengthResponse(Response.Status.INTERNAL_ERROR, MIME_PLAINTEXT, String.valueOf(e));
                    }
                }
            };
            try {
                server.start(NanoHTTPD.SOCKET_READ_TIMEOUT, true);
                return server.getListeningPort();
            } catch (BindException e) {
                if (port == 0) throw e;
            }
        }
        throw new IOException("no free port");
    }

    /** Waits for each page to answer (Panels takes a few seconds), then tells CheeseScope about it. */
    private static void announce(int web) {
        JSONArray ready = new JSONArray();
        for (String[] known : KNOWN) {
            if (!ClassScan.classNames.contains(known[0])) continue;
            String port = known[2] == null ? String.valueOf(web) : known[2];
            String url = "http://127.0.0.1:" + port + known[3];
            if (port.equals("0") || !answers(url, known[0])) {
                Throwable reason = stopped.get(known[0]);
                Link.log(5, "Drive Sim", known[1] + " is in your code but its page didn't start. " + (reason == null
                        ? "Is port " + port + " used by another program?" : "It stopped with " + reason + " (more in the lines above)."));
                continue;
            }
            ready.put(new JSONObject().put("name", known[1]).put("url", url));
            Link.send(new JSONObject().put("t", "dash").put("list", ready));
        }
    }

    private static boolean answers(String url, String dashboard) {
        for (int i = 0; i < 100 && !stopped.containsKey(dashboard); i++) {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection(java.net.Proxy.NO_PROXY);
                c.setConnectTimeout(1000);
                c.setReadTimeout(2000);
                String body = new String(c.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
                if (!body.contains("has not started yet")) return true;
            } catch (IOException e) {
                // Not up yet
            }
            try {
                Thread.sleep(200);
            } catch (InterruptedException e) {
                return false;
            }
        }
        return false;
    }
}
