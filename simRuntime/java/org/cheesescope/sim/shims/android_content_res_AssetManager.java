// Copyright (c) 2021-2026 Littleton Robotics & FTC Team 23511 Seattle Solvers
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.shims;

import android.content.res.AssetManager;
import java.io.*;
import java.util.*;
import org.cheesescope.sim.boot.Boot;

/** The app's assets are those of the project (src/main/assets) and of its libraries: several folders that act as one. */
public final class android_content_res_AssetManager {
    public static InputStream open(AssetManager a, String name) throws IOException {
        for (String folder : Boot.list("ASSETS")) {
            File file = new File(folder, name);
            if (file.isFile()) return new FileInputStream(file);
        }
        throw new FileNotFoundException(name);
    }
    public static InputStream open(AssetManager a, String name, int mode) throws IOException { return open(a, name); }
    public static String[] list(AssetManager a, String name) {
        TreeSet<String> files = new TreeSet<>();
        for (String folder : Boot.list("ASSETS")) {
            String[] found = new File(folder, name).list();
            if (found != null) files.addAll(Arrays.asList(found));
        }
        return files.toArray(new String[0]);
    }
}
