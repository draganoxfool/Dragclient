package dev.dragclient.core.discord;

import java.util.List;

/** Recognises the Bed Wars sidebar on Hypixel. Only the mode name is exposed. */
final class HypixelBedwars implements GameModeParser {
    @Override
    public String parse(String host, List<String> sidebar) {
        if (!ServerNames.matches(host, "hypixel.net") || sidebar == null || sidebar.isEmpty()) return null;
        for (String raw : sidebar) {
            String line = strip(raw);
            if (line.equalsIgnoreCase("BED WARS") || line.equalsIgnoreCase("BEDWARS")) {
                return "Bedwars";
            }
        }
        return null;
    }

    static String strip(String raw) {
        if (raw == null) return "";
        StringBuilder out = new StringBuilder(raw.length());
        boolean colourCode = false;
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            if (colourCode) {
                colourCode = false;
                continue;
            }
            if (c == '\u00a7' || c == '\u00A7') {
                colourCode = true;
                continue;
            }
            if (c == '\u00a0') c = ' ';
            if (c >= 0x20) out.append(c);
        }
        return out.toString().trim().replaceAll("\\s+", " ");
    }
}
