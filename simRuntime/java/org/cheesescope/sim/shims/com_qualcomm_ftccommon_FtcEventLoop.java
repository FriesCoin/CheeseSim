// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.shims;

import com.qualcomm.ftccommon.FtcEventLoop;
import com.qualcomm.robotcore.eventloop.opmode.OpMode;
import org.cheesescope.sim.rt.Runner;

public final class com_qualcomm_ftccommon_FtcEventLoop {
    public static void requestOpModeStop(FtcEventLoop loop, OpMode opMode) { Runner.requestStop(opMode); }
}
