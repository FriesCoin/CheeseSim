// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.rt;

import java.lang.reflect.Method;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Rumble and lights: gamepad1.rumble(...) and setLedColor(...) leave an effect in a queue on the Gamepad, which the Robot
 * Controller app sends to the Driver Station. Here it goes to CheeseScope. Read through reflection, so an SDK without these
 * (before 7.1) still compiles and runs.
 */
final class PadEffects {
    private boolean works = true;

    /** Passes on what the code asked of this controller since the last turn. */
    void poll(Object gamepad, int user) {
        if (!works) return;
        try {
            pass(gamepad, user, "rumbleQueue", "rumble", "large", "small", "duration");
            pass(gamepad, user, "ledQueue", "led", "r", "g", "b", "duration");
        } catch (ReflectiveOperationException | RuntimeException e) {
            works = false; // This SDK has none, or has them somewhere else
        }
    }

    private static void pass(Object gamepad, int user, String queueName, String type, String... numbers) throws ReflectiveOperationException {
        Object queue = gamepad.getClass().getField(queueName).get(gamepad);
        Method poll = queue.getClass().getMethod("poll");
        Object effect = poll.invoke(queue);
        if (effect == null) return;
        JSONArray steps = new JSONArray();
        for (Object step : (List<?>) effect.getClass().getField("steps").get(effect)) {
            JSONArray values = new JSONArray();
            for (String name : numbers) values.put(step.getClass().getField(name).getInt(step));
            steps.put(values);
        }
        Link.send(new JSONObject().put("t", type).put("user", user).put("steps", steps));
    }
}
