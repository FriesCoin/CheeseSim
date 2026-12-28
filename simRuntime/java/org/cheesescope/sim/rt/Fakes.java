// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.rt;

import android.content.SharedPreferences;
import java.awt.image.BufferedImage;
import java.io.*;
import java.lang.reflect.*;
import java.net.URL;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.zip.*;
import javax.imageio.ImageIO;
import org.firstinspires.ftc.robotcore.external.Telemetry;
import org.cheesescope.sim.boot.Boot;

/** Stand-ins for the parts of the phone/Control Hub app that don't exist on a computer. */
public final class Fakes {
    private static final Map<Class<?>, Object> made = new ConcurrentHashMap<>();
    private static final Map<String, Object> saved = new ConcurrentHashMap<>();
    private static final sun.misc.Unsafe UNSAFE;
    private static boolean apkWritten = false;

    static {
        try {
            Field f = sun.misc.Unsafe.class.getDeclaredField("theUnsafe");
            f.setAccessible(true);
            UNSAFE = (sun.misc.Unsafe) f.get(null);
        } catch (ReflectiveOperationException e) {
            throw new RuntimeException(e);
        }
    }

    /** An object of a class without running its constructor. */
    public static <T> T allocate(Class<T> type) {
        try {
            return type.cast(UNSAFE.allocateInstance(type));
        } catch (InstantiationException e) {
            throw new RuntimeException(e);
        }
    }

    /** Fills in what android.os.Build says about the device, as a Control Hub's Android 7.1. */
    static void describeDevice() throws ReflectiveOperationException {
        for (Class<?> type : new Class<?>[] {android.os.Build.class, android.os.Build.VERSION.class}) {
            Class.forName(type.getName(), true, Boot.loader);
            for (Field f : type.getFields()) {
                if (f.getType() == String.class) putStatic(f, f.getName().equals("RELEASE") ? "7.1.2" : "Drive Sim");
                if (f.getName().equals("SDK_INT")) UNSAFE.putInt(UNSAFE.staticFieldBase(f), UNSAFE.staticFieldOffset(f), 25);
            }
        }
    }

    private static void putStatic(Field f, Object value) {
        UNSAFE.putObject(UNSAFE.staticFieldBase(f), UNSAFE.staticFieldOffset(f), value);
    }

    public static <T> T make(Class<T> type) {
        return type.cast(made.computeIfAbsent(type, Fakes::allocate));
    }

    public static File folder(String name) {
        File f = new File(Boot.arg("STORAGE"), name);
        f.mkdirs();
        return f;
    }

    public static List<String> classNames() {
        return ClassScan.classNames;
    }

    /** An app file that holds nothing but the list of its classes, for libraries that read that from the file (Panels). */
    public static synchronized File apk() {
        File file = new File(Boot.arg("STORAGE"), "base.apk");
        if (apkWritten) return file;
        List<byte[]> names = new ArrayList<>();
        for (String name : new TreeSet<>(classNames())) names.add(("L" + name.replace('.', '/') + ";").getBytes(StandardCharsets.UTF_8));
        int header = 0x70, count = names.size(), at = header + count * 8;
        ByteArrayOutputStream text = new ByteArrayOutputStream();
        ByteBuffer dex = ByteBuffer.allocate(at).order(ByteOrder.LITTLE_ENDIAN);
        dex.position(header);
        for (byte[] name : names) {
            dex.putInt(at + text.size());
            for (int n = name.length; ; n >>>= 7) {
                text.write(n > 0x7F ? (n & 0x7F) | 0x80 : n);
                if (n <= 0x7F) break;
            }
            text.write(name, 0, name.length);
            text.write(0);
        }
        for (int i = 0; i < count; i++) dex.putInt(i); // Type i is text i
        dex.position(0);
        dex.put("dex\n035\0".getBytes(StandardCharsets.UTF_8));
        dex.putInt(32, at + text.size()).putInt(36, header).putInt(40, 0x12345678);
        dex.putInt(56, count).putInt(60, header).putInt(64, count).putInt(68, header + count * 4);
        try (ZipOutputStream zip = new ZipOutputStream(new FileOutputStream(file))) {
            zip.putNextEntry(new ZipEntry("classes.dex"));
            zip.write(dex.array());
            text.writeTo(zip);
            zip.closeEntry();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        apkWritten = true;
        return file;
    }

    /** One of Panels' field pictures: its own, or a plain field of tiles if the library's file isn't here. */
    public static URL picture(ClassLoader loader, String name) {
        URL found = loader.getResource(name);
        if (found != null) return found;
        Link.log(5, "Drive Sim", "Panels' picture " + name + " isn't in your build, so its field shows plain tiles.");
        boolean light = name.contains("light");
        int size = 720, tile = size / 6;
        BufferedImage image = new BufferedImage(size, size, BufferedImage.TYPE_INT_RGB);
        for (int y = 0; y < size; y++) {
            for (int x = 0; x < size; x++) {
                boolean seam = x % tile < 2 || y % tile < 2 || x >= size - 2 || y >= size - 2;
                image.setRGB(x, y, seam ? (light ? 0x9A9A9A : 0x5A5A5A) : (light ? 0xD5D5D5 : 0x2B2B2B));
            }
        }
        try {
            File file = new File(folder("pictures"), light ? "tiles-light.png" : "tiles-dark.png");
            ImageIO.write(image, "png", file);
            return file.toURI().toURL();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** A plugin of Panels threw while it started: the rest goes on without it. */
    public static void pluginFailed(Object plugin, Throwable e) {
        Link.log(5, "Drive Sim", "Panels runs without its plugin " + plugin.getClass().getPackageName() + ", which couldn't start: " + e);
        Link.log(3, "Drive Sim", Runner.trace(e));
    }

    public static Object dashboard() throws ClassNotFoundException {
        return make(Class.forName("com.acmerobotics.dashboard.FtcDashboard", false, Boot.loader));
    }

    /** A Telemetry that shows nothing. */
    public static Object telemetry() {
        return made.computeIfAbsent(Telemetry.class, Fakes::silent);
    }

    private static Object silent(Class<?> type) {
        return Proxy.newProxyInstance(Boot.loader, new Class<?>[] {type}, (proxy, method, args) -> {
            Class<?> r = method.getReturnType();
            if (method.getName().equals("equals")) return proxy == args[0];
            if (r == boolean.class) return true;
            if (r == int.class) return 0;
            if (r == String.class) return "";
            if (r.isInstance(proxy)) return proxy;
            return r.isInterface() ? silent(r) : null;
        });
    }

    /** Saved settings, kept in memory while the sim runs. */
    public static SharedPreferences preferences() {
        return (SharedPreferences) Proxy.newProxyInstance(Boot.loader, new Class<?>[] {SharedPreferences.class}, (p, method, args) -> {
            switch (method.getName()) {
                case "contains": return saved.containsKey((String) args[0]);
                case "getAll": return new HashMap<>(saved);
                case "edit": return editor();
                case "toString": return "preferences";
                case "hashCode": return 1;
                case "equals": return p == args[0];
                default:
                    if (method.getName().startsWith("get")) {
                        Object v = saved.get((String) args[0]);
                        return v == null ? args[1] : v;
                    }
                    return null;
            }
        });
    }

    private static SharedPreferences.Editor editor() {
        return (SharedPreferences.Editor) Proxy.newProxyInstance(Boot.loader, new Class<?>[] {SharedPreferences.Editor.class}, (p, method, args) -> {
            String n = method.getName();
            if (n.equals("commit")) return true;
            if (n.equals("apply")) return null;
            if (n.equals("clear")) saved.clear();
            else if (n.equals("remove") || (n.startsWith("put") && args[1] == null)) saved.remove((String) args[0]);
            else if (n.startsWith("put")) saved.put((String) args[0], args[1]);
            return p;
        });
    }
}
