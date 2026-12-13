package dev.dragclient.core.discord;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/** Address normalisation, privacy checks and friendly server names. */
public final class ServerNames {
    private ServerNames() {}

    public static Map<String, String> builtIn() {
        Map<String, String> names = new LinkedHashMap<String, String>();
        names.put("hypixel.net", "Hypixel");
        names.put("mc.hypixel.net", "Hypixel");
        names.put("play.cubecraft.net", "CubeCraft");
        names.put("play.pika-network.net", "Pika Network");
        return names;
    }

    public static String normalize(String raw) {
        if (raw == null) return null;
        String value = raw.trim().toLowerCase(java.util.Locale.ROOT);
        if (value.isEmpty()) return null;
        if (value.startsWith("minecraft://")) value = value.substring("minecraft://".length());
        int slash = value.indexOf('/');
        if (slash >= 0) value = value.substring(0, slash);

        if (value.startsWith("[")) {
            int end = value.indexOf(']');
            if (end > 0) value = value.substring(1, end);
        } else {
            int first = value.indexOf(':');
            if (first > 0 && value.indexOf(':', first + 1) < 0) {
                String port = value.substring(first + 1);
                if (allDigits(port)) value = value.substring(0, first);
            }
        }
        while (value.endsWith(".")) value = value.substring(0, value.length() - 1);
        return value.isEmpty() ? null : value;
    }

    static boolean isPrivate(String host) {
        if (host == null) return true;
        if (host.equals("localhost") || host.endsWith(".localhost")) return true;
        if (host.endsWith(".local") || host.endsWith(".lan") || host.endsWith(".internal")
                || host.endsWith(".home.arpa")) return true;

        String v4 = host;
        if (v4.startsWith("::ffff:")) v4 = v4.substring("::ffff:".length());
        int[] ip = ipv4(v4);
        if (ip != null) {
            return ip[0] == 0 || ip[0] == 10 || ip[0] == 127
                    || (ip[0] == 100 && ip[1] >= 64 && ip[1] <= 127)
                    || (ip[0] == 169 && ip[1] == 254)
                    || (ip[0] == 172 && ip[1] >= 16 && ip[1] <= 31)
                    || (ip[0] == 192 && ip[1] == 168);
        }

        if (host.equals("::1") || host.equals("0:0:0:0:0:0:0:1")) return true;
        if (host.startsWith("fc") || host.startsWith("fd")) return true; // fc00::/7
        if (host.startsWith("fe8") || host.startsWith("fe9")
                || host.startsWith("fea") || host.startsWith("feb")) return true; // fe80::/10
        return false;
    }

    static boolean blocked(String host, Set<String> blocked) {
        if (host == null || blocked == null) return false;
        for (String entry : blocked) {
            if (host.equals(entry) || host.endsWith("." + entry)) return true;
        }
        return false;
    }

    static boolean matches(String host, String domain) {
        return host != null && (host.equals(domain) || host.endsWith("." + domain));
    }

    static String friendly(Map<String, String> names, String host) {
        if (host == null || names == null) return null;
        String exact = names.get(host);
        if (exact != null && !exact.trim().isEmpty()) return exact.trim();
        for (Map.Entry<String, String> entry : names.entrySet()) {
            String key = entry.getKey();
            String value = entry.getValue();
            if (key == null || value == null || value.trim().isEmpty()) continue;
            if (host.endsWith("." + key)) return value.trim();
        }
        return null;
    }

    private static boolean allDigits(String value) {
        if (value.isEmpty()) return false;
        for (int i = 0; i < value.length(); i++) {
            if (!Character.isDigit(value.charAt(i))) return false;
        }
        return true;
    }

    private static int[] ipv4(String value) {
        String[] parts = value.split("\\.", -1);
        if (parts.length != 4) return null;
        int[] out = new int[4];
        for (int i = 0; i < 4; i++) {
            if (parts[i].isEmpty() || parts[i].length() > 3) return null;
            for (int j = 0; j < parts[i].length(); j++) {
                if (!Character.isDigit(parts[i].charAt(j))) return null;
            }
            int number = Integer.parseInt(parts[i]);
            if (number > 255) return null;
            out[i] = number;
        }
        return out;
    }
}
