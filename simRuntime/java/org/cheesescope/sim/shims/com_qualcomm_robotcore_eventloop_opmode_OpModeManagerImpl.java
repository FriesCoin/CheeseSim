// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.shims;

import com.qualcomm.robotcore.eventloop.opmode.OpModeManagerImpl;
import org.cheesescope.sim.rt.Runner;

/** INIT, START and STOP from a dashboard: the simulator's own Driver Station does them. */
public final class com_qualcomm_robotcore_eventloop_opmode_OpModeManagerImpl {
    public static void initOpMode(OpModeManagerImpl m, String name) { Runner.requestInit(name); }
    public static void initOpMode(OpModeManagerImpl m, String name, boolean onlyIfStopped) { Runner.requestInit(name); }
    public static void startActiveOpMode(OpModeManagerImpl m) { Runner.requestStart(); }
    public static void stopActiveOpMode(OpModeManagerImpl m) { Runner.requestStop(null); }
}
