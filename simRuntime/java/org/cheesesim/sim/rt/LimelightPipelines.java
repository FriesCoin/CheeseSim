// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesesim.sim.rt;

import java.util.*;
import org.json.*;

/** The simulated Limelight's ten pipelines, all AprilTag ones. Their settings change the camera's answer, and last until the code stops. */
final class LimelightPipelines {
    private static final JSONObject[] settings = new JSONObject[10];
    static volatile int active = 0;

    static {
        for (int i = 0; i < 10; i++) settings[i] = new JSONObject().put("ids", "").put("offsetX", 0).put("offsetY", 0)
                .put("minArea", 0).put("maxArea", 100).put("sort", "largest");
    }

    private LimelightPipelines() {}

    static synchronized String get(int i) { return settings[i].toString(); }

    static synchronized void set(int i, Map<String, String> q) {
        for (String key : new String[] {"ids", "sort"}) if (q.containsKey(key)) settings[i].put(key, q.get(key));
        for (String key : new String[] {"offsetX", "offsetY", "minArea", "maxArea"}) {
            try {
                if (q.containsKey(key)) settings[i].put(key, Double.parseDouble(q.get(key)));
            } catch (NumberFormatException | JSONException e) {
                // Not a number: the old one stays
            }
        }
    }

    /** The camera's answer as the active pipeline gives it: filtered, sorted, and measured from its crosshair. */
    static synchronized String apply(String raw) {
        JSONObject r = new JSONObject(raw), s = settings[active];
        if (!r.has("Fiducial")) return raw;
        Set<String> ids = new HashSet<>(Arrays.asList(s.getString("ids").split("[, ]+")));
        ids.remove("");
        List<JSONObject> tags = new ArrayList<>();
        JSONArray all = r.getJSONArray("Fiducial");
        for (int i = 0; i < all.length(); i++) {
            JSONObject t = all.getJSONObject(i);
            double area = t.getDouble("ta") * 100;
            if (!ids.isEmpty() && !ids.contains(String.valueOf(t.getInt("fID")))) continue;
            if (area < s.getDouble("minArea") || area > s.getDouble("maxArea")) continue;
            t.put("tx", t.getDouble("tx_nocross") - s.getDouble("offsetX"));
            t.put("ty", t.getDouble("ty_nocross") - s.getDouble("offsetY"));
            tags.add(t);
        }
        Comparator<JSONObject> largest = Comparator.comparingDouble(t -> -t.getDouble("ta"));
        switch (s.getString("sort")) {
            case "smallest": tags.sort(largest.reversed()); break;
            case "leftmost": tags.sort(Comparator.comparingDouble(t -> t.getDouble("tx"))); break;
            case "crosshair": tags.sort(Comparator.comparingDouble(t -> Math.hypot(t.getDouble("tx"), t.getDouble("ty")))); break;
            default: tags.sort(largest);
        }
        JSONObject best = tags.isEmpty() ? null : tags.get(0);
        r.put("pID", active).put("v", best == null ? 0 : 1).put("Fiducial", new JSONArray(tags));
        r.put("tx", best == null ? 0 : best.getDouble("tx")).put("ty", best == null ? 0 : best.getDouble("ty"));
        r.put("txnc", best == null ? 0 : best.getDouble("tx_nocross")).put("tync", best == null ? 0 : best.getDouble("ty_nocross"));
        r.put("ta", best == null ? 0 : best.getDouble("ta") * 100);
        return r.toString();
    }
}
