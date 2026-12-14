package dev.dragclient.core.discord;

import java.lang.management.ManagementFactory;

/** Constants and small helpers for the Discord Rich Presence integration. */
public final class DiscordConfig {
    /**
     * Discord application used for the card. It is a public identifier, not a secret or a bot
     * token. Replace it with your own application id if you fork Drag Client.
     */
    public static final String APPLICATION_ID = "1581612258440781967";

    public static final String LARGE_IMAGE = "drag_logo";
    public static final String SMALL_IMAGE_189 = "drag_v189";
    public static final String SMALL_IMAGE_1214 = "drag_v1214";

    private static final long START_SECONDS = readStartSeconds();
    private static final long PID = readPid();

    private DiscordConfig() {}

    /** Discord application ids are snowflakes: 17 to 20 decimal digits. */
    public static boolean validApplicationId(String id) {
        if (id == null) return false;
        String value = id.trim();
        if (value.length() < 17 || value.length() > 20) return false;
        for (int i = 0; i < value.length(); i++) {
            if (!Character.isDigit(value.charAt(i))) return false;
        }
        return true;
    }

    /** Unix seconds when the game process started, used for the elapsed timer. */
    public static long startEpochSeconds() {
        return START_SECONDS;
    }

    public static long processId() {
        return PID;
    }

    public static String smallImageFor(String version) {
        if (version == null) return null;
        if (version.startsWith("1.8")) return SMALL_IMAGE_189;
        if (version.startsWith("1.21")) return SMALL_IMAGE_1214;
        return null;
    }

    private static long readStartSeconds() {
        try {
            long started = ManagementFactory.getRuntimeMXBean().getStartTime();
            if (started > 0L) return started / 1000L;
        } catch (Throwable ignored) {
            // Some restricted runtimes do not expose the runtime bean.
        }
        return System.currentTimeMillis() / 1000L;
    }

    private static long readPid() {
        try {
            String name = ManagementFactory.getRuntimeMXBean().getName();
            int at = name.indexOf('@');
            return Long.parseLong(at > 0 ? name.substring(0, at) : name);
        } catch (Throwable ignored) {
            return 0L;
        }
    }
}
