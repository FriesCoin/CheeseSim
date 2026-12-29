// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.rt;

import java.lang.reflect.*;
import java.util.*;
import org.cheesescope.sim.boot.Boot;

/**
 * Newer libraries don't look for the team's classes themselves: Sinister (part of Sloth) shows each class to everything that is
 * a "Scanner". Panels finds its @Configurable classes that way. Sinister isn't started here, so this shows them the classes.
 */
final class Scanners {
    private Scanners() {}

    static void run() {
        if (ClassScan.scanners.isEmpty()) return;
        List<Class<?>> classes = new ArrayList<>();
        for (String name : ClassScan.classNames) {
            try {
                classes.add(Class.forName(name, false, Boot.loader));
            } catch (Throwable e) {
                // It needs a library that isn't in the build: nothing can use it
            }
        }
        for (String name : ClassScan.scanners) {
            try {
                Class<?> type = Class.forName("dev.frozenmilk.sinister.Scanner", false, Boot.loader);
                for (Object scanner : instances(Class.forName(name, true, Boot.loader), type)) show(scanner, type, classes);
            } catch (Throwable e) {
                Dashboards.warn(name + " couldn't look through the code", cause(e));
            }
        }
    }

    /** The ones that its class keeps, as Sinister finds them (a Kotlin object keeps itself). */
    private static Set<Object> instances(Class<?> owner, Class<?> type) throws IllegalAccessException {
        Set<Object> found = Collections.newSetFromMap(new IdentityHashMap<>());
        for (Field f : owner.getDeclaredFields()) {
            if (!Modifier.isStatic(f.getModifiers()) || !type.isAssignableFrom(f.getType())) continue;
            f.setAccessible(true);
            Object value = f.get(null);
            if (value != null) found.add(value);
        }
        return found;
    }

    private static void show(Object scanner, Class<?> type, List<Class<?>> classes) throws ReflectiveOperationException {
        Object targets = type.getMethod("getTargets").invoke(scanner);
        Method wants = targets.getClass().getMethod("determineInclusion", String.class);
        Method scan = type.getMethod("scan", ClassLoader.class, Class.class);
        type.getMethod("beforeScan", ClassLoader.class).invoke(scanner, Boot.loader);
        for (Class<?> c : classes) {
            if (!(Boolean) wants.invoke(targets, c.getName())) continue;
            try {
                scan.invoke(scanner, Boot.loader, c);
            } catch (InvocationTargetException e) {
                Dashboards.warn(scanner.getClass().getName() + " can't use " + c.getName(), e.getCause());
            }
        }
        type.getMethod("afterScan", ClassLoader.class).invoke(scanner, Boot.loader);
    }

    private static Throwable cause(Throwable e) {
        return e instanceof InvocationTargetException ? e.getCause() : e;
    }
}
