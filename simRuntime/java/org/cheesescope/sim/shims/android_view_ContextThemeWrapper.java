// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.shims;

import android.content.res.*;
import android.view.ContextThemeWrapper;
import org.cheesescope.sim.rt.Fakes;

public final class android_view_ContextThemeWrapper {
    public static AssetManager getAssets(ContextThemeWrapper c) { return Fakes.make(AssetManager.class); }
    public static Resources getResources(ContextThemeWrapper c) { return Fakes.make(Resources.class); }
    public static Object getSystemService(ContextThemeWrapper c, String name) { return android_content_ContextWrapper.getSystemService(c, name); }
}
