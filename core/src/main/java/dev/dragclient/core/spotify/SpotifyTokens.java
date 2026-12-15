package dev.dragclient.core.spotify;

import dev.dragclient.core.config.ConfigManager;
import dev.dragclient.core.json.Json;

import java.io.File;
import java.nio.file.Files;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Spotify OAuth tokens. Kept in the client config folder (never in a profile, a log or the repo)
 * and readable only by the current user where the file system supports it.
 */
public final class SpotifyTokens {
    public static final String FILE_NAME = "spotify-tokens.json";

    public volatile String accessToken = "";
    public volatile String refreshToken = "";
    /** Epoch milliseconds when the access token stops working. */
    public volatile long expiresAt;
    public volatile String scope = "";

    public boolean linked() { return !refreshToken.isEmpty() || !accessToken.isEmpty(); }

    public static File file(File dir) { return new File(dir, FILE_NAME); }

    public static SpotifyTokens load(File dir) {
        SpotifyTokens t = new SpotifyTokens();
        Map<String, Object> m = ConfigManager.readJson(file(dir));
        if (m == null) return t;
        t.accessToken = Json.str(m, "accessToken", "");
        t.refreshToken = Json.str(m, "refreshToken", "");
        t.expiresAt = (long) Json.num(m, "expiresAt", 0);
        t.scope = Json.str(m, "scope", "");
        return t;
    }

    public void save(File dir) {
        Map<String, Object> m = new LinkedHashMap<String, Object>();
        m.put("accessToken", accessToken);
        m.put("refreshToken", refreshToken);
        m.put("expiresAt", expiresAt);
        m.put("scope", scope);
        File f = file(dir);
        ConfigManager.write(f, Json.pretty(m));
        restrict(f);
    }

    public void clear(File dir) {
        accessToken = "";
        refreshToken = "";
        expiresAt = 0;
        scope = "";
        File f = file(dir);
        if (f.exists()) f.delete();
    }

    private static void restrict(File f) {
        try {
            Files.setPosixFilePermissions(f.toPath(), PosixFilePermissions.fromString("rw-------"));
        } catch (Exception ignored) {
            // Windows and other file systems without POSIX permissions.
        }
    }
}
