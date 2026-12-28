// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.shims;

import android.content.pm.*;

public final class android_content_pm_PackageManager {
    public static PackageInfo getPackageInfo(PackageManager p, String name, int flags) {
        PackageInfo info = new PackageInfo();
        info.packageName = name;
        info.versionName = "Drive Sim";
        return info;
    }
}
