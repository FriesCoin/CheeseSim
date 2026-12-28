// Copyright (c) 2026 FTC Team 11997 Chopped Cheese in Space
//
// Use of this source code is governed by a BSD
// license that can be found in the LICENSE file
// at the root directory of this project.

package org.cheesescope.sim.shims;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

public final class android_util_Base64 {
    private static final int NO_PADDING = 1, NO_WRAP = 2, CRLF = 4, URL_SAFE = 8;

    public static byte[] encode(byte[] data, int flags) {
        String end = (flags & CRLF) != 0 ? "\r\n" : "\n";
        Base64.Encoder encoder = (flags & URL_SAFE) != 0 ? Base64.getUrlEncoder() : Base64.getEncoder();
        String text = new String(((flags & NO_PADDING) != 0 ? encoder.withoutPadding() : encoder).encode(data), StandardCharsets.US_ASCII);
        if ((flags & NO_WRAP) == 0 && !text.isEmpty()) text = text.replaceAll("(.{76})(?!$)", "$1" + end) + end;
        return text.getBytes(StandardCharsets.US_ASCII);
    }
    public static byte[] encode(byte[] data, int from, int length, int flags) {
        return encode(java.util.Arrays.copyOfRange(data, from, from + length), flags);
    }
    public static String encodeToString(byte[] data, int flags) { return new String(encode(data, flags), StandardCharsets.US_ASCII); }
    public static String encodeToString(byte[] data, int from, int length, int flags) {
        return new String(encode(data, from, length, flags), StandardCharsets.US_ASCII);
    }
    public static byte[] decode(String text, int flags) {
        // The MIME decoder skips line ends; it doesn't know the URL alphabet
        return Base64.getMimeDecoder().decode(text.replace('-', '+').replace('_', '/'));
    }
    public static byte[] decode(byte[] text, int flags) { return decode(new String(text, StandardCharsets.US_ASCII), flags); }
}
