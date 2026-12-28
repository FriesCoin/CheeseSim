// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.shims;

import android.app.Activity;
import android.os.Handler;
import android.view.View;
import android.widget.LinearLayout;
import org.cheesescope.sim.rt.Fakes;

/** The app's screen, which nobody sees: dashboards put a line of text on it. */
public final class android_app_Activity {
    public static View findViewById(Activity a, int id) { return Fakes.make(LinearLayout.class); }
    public static void runOnUiThread(Activity a, Runnable r) { new Handler().post(r); }
    public static Object getSystemService(Activity a, String name) { return android_content_ContextWrapper.getSystemService(a, name); }
}
