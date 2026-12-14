package dev.dragclient.core.discord;

import dev.dragclient.core.config.ConfigManager;
import dev.dragclient.core.json.Json;
import dev.dragclient.core.util.Log;

import java.io.File;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

/**
 * Optional {@code discord-servers.json}:
 * <pre>
 * { "names": { "hypixel.net": "Hypixel" }, "blocked": ["example.net"] }
 * </pre>
 * The file replaces the built-in friendly names when it exists. Delete it to go back to the
 * built-in list. Missing or damaged files never break the feature.
 */
public final class DiscordServerConfig {
    private static final String FILE = "discord-servers.json";

    public final Map<String, String> names;
    public final Set<String> blocked;
    private final long modified;

    private DiscordServerConfig(Map<String, String> names, Set<String> blocked, long modified) {
        this.names = names;
        this.blocked = blocked;
        this.modified = modified;
    }

    public static DiscordServerConfig load(File dir, DiscordServerConfig previous) {
        File file = new File(dir, FILE);
        if (!file.isFile()) return builtIn(-1L);
        long modified = file.lastModified();
        if (previous != null && previous.modified == modified) return previous;
        try {
            Map<String, Object> root = Json.parseObject(new String(java.nio.file.Files.readAllBytes(file.toPath()),
                    java.nio.charset.StandardCharsets.UTF_8));
            Map<String, String> names = new LinkedHashMap<String, String>();
            Map<String, Object> rawNames = Json.obj(root, "names");
            if (rawNames != null) {
                for (Map.Entry<String, Object> entry : rawNames.entrySet()) {
                    if (entry.getValue() instanceof String) {
                        String key = ServerNames.normalize(entry.getKey());
                        String value = ((String) entry.getValue()).trim();
                        if (key != null && !value.isEmpty()) names.put(key, value);
                    }
                }
            }
            Set<String> blocked = new LinkedHashSet<String>();
            for (Object entry : Json.arr(root, "blocked") == null
                    ? Collections.emptyList() : Json.arr(root, "blocked")) {
                if (entry instanceof String) {
                    String host = ServerNames.normalize((String) entry);
                    if (host != null) blocked.add(host);
                }
            }
            if (names.isEmpty()) names = ServerNames.builtIn();
            return new DiscordServerConfig(names, blocked, modified);
        } catch (Exception e) {
            Log.warn("Could not read " + file + ": " + e.getMessage());
            return builtIn(modified);
        }
    }

    public static void ensureDefault(File dir) {
        File file = new File(dir, FILE);
        if (file.isFile()) return;
        Map<String, Object> root = new LinkedHashMap<String, Object>();
        root.put("names", ServerNames.builtIn());
        root.put("blocked", Collections.emptyList());
        ConfigManager.write(file, Json.pretty(root));
    }

    private static DiscordServerConfig builtIn(long modified) {
        return new DiscordServerConfig(ServerNames.builtIn(), Collections.<String>emptySet(), modified);
    }
}
