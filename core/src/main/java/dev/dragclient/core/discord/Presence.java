package dev.dragclient.core.discord;

import dev.dragclient.core.json.Json;

import java.util.LinkedHashMap;
import java.util.Map;

/** Immutable activity card sent to Discord. */
public final class Presence {
    private final String details;
    private final String state;
    private final String largeImage;
    private final String smallImage;
    private final String smallText;
    private final long startEpochSeconds;
    private final int partyCurrent;
    private final int partyMax;

    public Presence(String details, String state, String largeImage, String smallImage, String smallText,
             long startEpochSeconds, int partyCurrent, int partyMax) {
        this.details = clean(details, 128);
        this.state = clean(state, 128);
        this.largeImage = emptyToNull(largeImage);
        this.smallImage = emptyToNull(smallImage);
        this.smallText = clean(smallText, 128);
        this.startEpochSeconds = startEpochSeconds;
        this.partyCurrent = partyCurrent;
        this.partyMax = partyMax;
    }

    public String toSetActivity(long pid, String nonce) {
        Map<String, Object> root = new LinkedHashMap<String, Object>();
        root.put("cmd", "SET_ACTIVITY");
        Map<String, Object> args = new LinkedHashMap<String, Object>();
        args.put("pid", pid);
        args.put("activity", activity());
        root.put("args", args);
        root.put("nonce", nonce);
        return Json.stringify(root);
    }

    public static String clear(long pid, String nonce) {
        Map<String, Object> root = new LinkedHashMap<String, Object>();
        root.put("cmd", "SET_ACTIVITY");
        Map<String, Object> args = new LinkedHashMap<String, Object>();
        args.put("pid", pid);
        args.put("activity", null);
        root.put("args", args);
        root.put("nonce", nonce);
        return Json.stringify(root);
    }

    private Map<String, Object> activity() {
        Map<String, Object> activity = new LinkedHashMap<String, Object>();
        if (details != null) activity.put("details", details);
        if (state != null) activity.put("state", state);
        if (startEpochSeconds > 0L) {
            Map<String, Object> timestamps = new LinkedHashMap<String, Object>();
            timestamps.put("start", startEpochSeconds);
            activity.put("timestamps", timestamps);
        }
        if (largeImage != null || smallImage != null) {
            Map<String, Object> assets = new LinkedHashMap<String, Object>();
            if (largeImage != null) {
                assets.put("large_image", largeImage);
                assets.put("large_text", "Drag Client");
            }
            if (smallImage != null) {
                assets.put("small_image", smallImage);
                if (smallText != null) assets.put("small_text", smallText);
            }
            activity.put("assets", assets);
        }
        if (partyCurrent > 0 && partyMax > 0) {
            Map<String, Object> party = new LinkedHashMap<String, Object>();
            party.put("size", new int[]{partyCurrent, partyMax});
            activity.put("party", party);
        }
        return activity;
    }

    private static String clean(String value, int max) {
        if (value == null) return null;
        String text = value.trim();
        if (text.length() > max) text = text.substring(0, max).trim();
        // Discord rejects one-character details/state fields.
        return text.length() >= 2 ? text : null;
    }

    private static String emptyToNull(String value) {
        if (value == null) return null;
        String text = value.trim();
        return text.isEmpty() ? null : text;
    }
}
