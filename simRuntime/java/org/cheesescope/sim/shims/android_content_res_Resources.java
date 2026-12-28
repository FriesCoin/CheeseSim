// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.shims;

import android.content.res.*;

public final class android_content_res_Resources {
    public static AssetManager getAssets(Resources r) { return org.cheesescope.sim.rt.Fakes.make(AssetManager.class); }
    public static String getString(Resources r, int id) { return org.cheesescope.sim.boot.SimClassLoader.resourceName(id); }
    public static String getString(Resources r, int id, Object[] args) {
        return org.cheesescope.sim.boot.SimClassLoader.resourceName(id) + " " + java.util.Arrays.toString(args);
    }
    public static String getResourceEntryName(Resources r, int id) { return ""; }
}
