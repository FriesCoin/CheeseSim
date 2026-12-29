// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.rt;

import com.qualcomm.robotcore.eventloop.opmode.OpMode;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.Callable;
import java.util.stream.*;
import java.util.zip.*;
import org.objectweb.asm.*;
import org.cheesescope.sim.boot.Boot;

/**
 * Finds what the Robot Controller app looks for in the code when it starts: OpModes, hardware device types, and the methods that
 * libraries ask it to call (how a dashboard starts itself).
 */
final class ClassScan {
    static final class OpModeEntry {
        /** `key` tells them apart: the class's name, or for one that code registered itself, a name of ours. */
        String key, name = "", group = "", transition = "";
        boolean auto;
        /** Makes the OpMode. */
        Callable<OpMode> make;
    }

    /** A static method with one of the SDK's "call me" annotations. */
    static final class Hook {
        final String annotation, className, method;

        Hook(String annotation, String className, String method) {
            this.annotation = annotation;
            this.className = className;
            this.method = method;
        }
    }

    static final List<OpModeEntry> opModes = new ArrayList<>();
    static final List<String> deviceTypes = new ArrayList<>();
    static final List<Hook> hooks = new ArrayList<>();
    /** Classes of libraries that wait for Sinister to show them every class (see Scanners). */
    static final List<String> scanners = new ArrayList<>();
    /** Every class of the team's code and of the libraries that aren't Android's or the SDK's. */
    static final List<String> classNames = new ArrayList<>();
    private static final Set<String> HOOKS = new HashSet<>(Arrays.asList("Lorg/firstinspires/ftc/ftccommon/external/OnCreate;",
            "Lorg/firstinspires/ftc/ftccommon/external/OnCreateEventLoop;", "Lorg/firstinspires/ftc/ftccommon/external/WebHandlerRegistrar;",
            "Lcom/qualcomm/robotcore/eventloop/opmode/OpModeRegistrar;"));
    private static final String[] SKIP = {"kotlin", "androidx", "appcompat", "opencv", "r8-", "zxing", "jackson", "ejml", "nanohttpd",
            "threeten", "fragment", "lifecycle", "gson", "jsr305", "annotation"};

    private ClassScan() {}

    static void run() throws IOException {
        for (String folder : Boot.list("CLASSES")) {
            Path root = Paths.get(folder);
            if (!Files.isDirectory(root)) continue;
            try (Stream<Path> files = Files.walk(root)) {
                for (Path f : files.filter(p -> p.toString().endsWith(".class")).collect(Collectors.toList())) look(Files.readAllBytes(f));
            }
        }
        for (String jar : Boot.list("JAR")) {
            String file = new File(jar).getName();
            if (Arrays.stream(SKIP).anyMatch(file::startsWith) || !new File(jar).exists()) continue;
            try (ZipFile zip = new ZipFile(jar)) {
                for (ZipEntry e : Collections.list(zip.entries())) {
                    if (e.getName().endsWith(".class") && !e.getName().startsWith("META-INF/")) {
                        try (InputStream in = zip.getInputStream(e)) {
                            look(in.readAllBytes());
                        }
                    }
                }
            }
        }
        opModes.sort(Comparator.comparing(o -> o.name));
    }

    private static void look(byte[] bytes) {
        ClassReader reader = new ClassReader(bytes);
        OpModeEntry entry = new OpModeEntry();
        boolean[] is = new boolean[3]; // OpMode, disabled, device type
        String name = reader.getClassName().replace('/', '.');
        boolean sdk = name.startsWith("com.qualcomm.")
                || (name.startsWith("org.firstinspires.") && !name.startsWith("org.firstinspires.ftc.teamcode."));
        reader.accept(new ClassVisitor(Opcodes.ASM9) {
            @Override
            public AnnotationVisitor visitAnnotation(String desc, boolean visible) {
                if (desc.endsWith("/eventloop/opmode/Disabled;")) is[1] = true;
                if (desc.contains("/hardware/configuration/")) is[2] = true;
                boolean auto = desc.endsWith("/eventloop/opmode/Autonomous;");
                if (!auto && !desc.endsWith("/eventloop/opmode/TeleOp;") && !desc.endsWith("/eventloop/opmode/Utility;")) return null;
                is[0] = true;
                entry.auto = auto;
                return new AnnotationVisitor(Opcodes.ASM9) {
                    @Override
                    public void visit(String key, Object value) {
                        if (key.equals("name")) entry.name = value.toString();
                        if (key.equals("group")) entry.group = value.toString();
                        if (key.equals("preselectTeleOp")) entry.transition = value.toString();
                    }
                };
            }

            @Override
            public MethodVisitor visitMethod(int access, String method, String methodDesc, String sig, String[] ex) {
                // The SDK's own aren't for a computer, and Sinister would take over loading the code
                if (sdk || name.startsWith("dev.frozenmilk.sinister.") || (access & Opcodes.ACC_STATIC) == 0) return null;
                return new MethodVisitor(Opcodes.ASM9) {
                    @Override
                    public AnnotationVisitor visitAnnotation(String desc, boolean visible) {
                        if (HOOKS.contains(desc)) hooks.add(new Hook(desc.substring(desc.lastIndexOf('/') + 1, desc.length() - 1), name, method));
                        return null;
                    }
                };
            }
        }, ClassReader.SKIP_CODE | ClassReader.SKIP_DEBUG | ClassReader.SKIP_FRAMES);
        // Libraries that look through the names also start the classes: Sinister's would take over (and they aren't needed here)
        if (!sdk && !name.endsWith("module-info") && !name.startsWith("dev.frozenmilk.sinister.")) classNames.add(name);
        if (Arrays.asList(reader.getInterfaces()).contains("dev/frozenmilk/sinister/Scanner") && !name.startsWith("dev.frozenmilk.sinister.")
                && (reader.getAccess() & (Opcodes.ACC_ABSTRACT | Opcodes.ACC_INTERFACE)) == 0) {
            scanners.add(name);
        }
        if (is[2]) deviceTypes.add(name);
        if (is[0] && !is[1]) {
            entry.key = name;
            entry.make = () -> (OpMode) Class.forName(name, true, Boot.loader).getDeclaredConstructor().newInstance();
            if (entry.name.isEmpty()) entry.name = name.substring(Math.max(name.lastIndexOf('.'), name.lastIndexOf('$')) + 1);
            opModes.add(entry);
        }
    }
}
