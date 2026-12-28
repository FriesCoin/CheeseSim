// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.shims;

import java.util.List;
import org.cheesescope.sim.rt.Fakes;
import org.cheesescope.sim.rt.Runner;
import org.firstinspires.ftc.robotcore.internal.opmode.OpModeMeta;
import org.firstinspires.ftc.robotcore.internal.opmode.RegisteredOpModes;

/** The list of OpModes, for a dashboard's own menu. */
public final class org_firstinspires_ftc_robotcore_internal_opmode_RegisteredOpModes {
    public static RegisteredOpModes getInstance() { return Fakes.make(RegisteredOpModes.class); }
    public static void waitOpModesRegistered(RegisteredOpModes r) {}
    public static List<OpModeMeta> getOpModes(RegisteredOpModes r) { return Runner.opModes(); }
    public static OpModeMeta getOpModeMetadata(RegisteredOpModes r, String name) {
        for (OpModeMeta meta : Runner.opModes()) if (meta.name.equals(name)) return meta;
        return null;
    }
}
