// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.shims;

import dalvik.system.DexFile;
import java.util.Collections;
import java.util.Enumeration;
import org.cheesescope.sim.rt.Fakes;

/** The list of classes in the app: libraries look through it for the team's settings. */
public final class dalvik_system_DexFile {
    public static Enumeration<String> entries(DexFile f) { return Collections.enumeration(Fakes.classNames()); }
}
