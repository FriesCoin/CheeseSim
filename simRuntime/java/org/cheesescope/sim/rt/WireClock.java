// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.rt;

import java.util.concurrent.locks.LockSupport;

/**
 * Time on the wire to the hubs, where each command takes as long as on the robot. A computer wakes up too late from every wait, by a
 * tenth of a millisecond or by fifteen. What one wait took too long comes off the next ones, so that on average it is right. Nothing
 * runs in circles until its time has come: that would keep a whole core busy.
 */
final class WireClock {
    /** Not worth going to sleep for (ns). */
    private static final long SHORT = 200_000L;
    /** The most it makes up for (ns). After more than that, the computer was busy with something else. */
    private static final long MOST = 40_000_000L;
    /** How much too late the last wait ended (ns). Less than 0 = too early. */
    private volatile long late = 0;

    /**
     * On Windows a wait only ends when the system's clock ticks, 64 times a second, unless the program asks for more. Java does that for
     * as long as one of its threads sleeps for a time that isn't a multiple of 10 ms: so one does, all the time.
     */
    static void tickFaster() {
        Thread sleeper = new Thread(() -> {
            try {
                while (true) Thread.sleep(Integer.MAX_VALUE);
            } catch (InterruptedException e) {
                // Nobody does
            }
        }, "clock");
        sleeper.setDaemon(true);
        sleeper.start();
    }

    /** The process that plays the robot has the same trouble there, and no way to ask: a line from here wakes it up in time. */
    static void wakeRobot() {
        if (!System.getProperty("os.name", "").startsWith("Windows")) return;
        Thread waker = new Thread(() -> {
            try {
                while (true) {
                    Thread.sleep(3);
                    Link.send("k");
                }
            } catch (InterruptedException e) {
                // Nobody does
            }
        }, "wake robot");
        waker.setDaemon(true);
        waker.start();
    }

    /** When the command that is sent now would have been sent if every wait had ended in time (System.nanoTime). */
    long now() {
        long now = System.nanoTime() - late;
        late = 0;
        return now;
    }

    void waitUntil(long nanos) throws InterruptedException {
        long left;
        while ((left = nanos - System.nanoTime()) > 0) {
            if (Thread.interrupted()) throw new InterruptedException();
            if (left < SHORT) break;
            LockSupport.parkNanos(left);
        }
        late = Math.min(MOST, System.nanoTime() - nanos);
    }
}
