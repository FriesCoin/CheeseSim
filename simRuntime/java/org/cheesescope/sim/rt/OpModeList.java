// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.rt;

import com.qualcomm.robotcore.eventloop.opmode.*;
import java.util.*;
import java.util.concurrent.Callable;
import org.firstinspires.ftc.robotcore.internal.opmode.OpModeMeta;

/** Takes the OpModes that code registers itself (@OpModeRegistrar), Road Runner's tuning ones for example. */
final class OpModeList implements OpModeManager {
    @Override
    public void register(String name, Class<? extends OpMode> type) {
        add(name, "", false, () -> type.getDeclaredConstructor().newInstance());
    }

    @Override
    public void register(OpModeMeta meta, Class<? extends OpMode> type) {
        add(meta.name, meta.group, auto(meta), () -> type.getDeclaredConstructor().newInstance());
    }

    @Override
    public void register(String name, OpMode opMode) {
        add(name, "", false, () -> opMode);
    }

    @Override
    public void register(OpModeMeta meta, OpMode opMode) {
        // A dashboard switched off here could only be switched on again on this page
        if (meta.name.startsWith("Enable/Disable ")) return;
        add(meta.name, meta.group, auto(meta), () -> opMode);
    }

    private static boolean auto(OpModeMeta meta) {
        return meta.flavor == OpModeMeta.Flavor.AUTONOMOUS;
    }

    private static void add(String name, String group, boolean auto, Callable<OpMode> make) {
        ClassScan.OpModeEntry entry = new ClassScan.OpModeEntry();
        entry.key = "registered:" + name;
        entry.name = name;
        entry.group = group == null ? "" : group;
        entry.auto = auto;
        entry.make = make;
        ClassScan.opModes.add(entry);
    }

    /** The list as the SDK describes it. */
    static List<OpModeMeta> describe() {
        List<OpModeMeta> all = new ArrayList<>();
        for (ClassScan.OpModeEntry o : ClassScan.opModes) {
            OpModeMeta.Builder meta = new OpModeMeta.Builder().setName(o.name)
                    .setFlavor(o.auto ? OpModeMeta.Flavor.AUTONOMOUS : OpModeMeta.Flavor.TELEOP);
            if (!o.group.isEmpty()) meta.setGroup(o.group);
            if (!o.transition.isEmpty()) meta.setTransitionTarget(o.transition);
            all.add(meta.build());
        }
        return all;
    }
}
