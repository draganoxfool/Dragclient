package dev.dragclient.core.spotify;

import dev.dragclient.core.json.Json;
import dev.dragclient.core.util.Log;

import java.io.File;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Spotify Web API client. All methods are blocking and must be called from a background thread.
 * Handles token refresh, 401 retry, 429 Retry-After, 403 Premium-only and 204 no active device.
 */
public final class SpotifyApi {
    private static final String BASE = "https://api.spotify.com/v1/me/player";
    private static final long REFRESH_MARGIN_MS = 60_000L;

    public enum Kind { OK, NO_DEVICE, PREMIUM, RATE_LIMITED, NOT_LINKED, AUTH_ERROR, ERROR }

    public static final class Result {
        public final Kind kind;
        public final SpotifyPlayback playback;
        public final String message;
        public final long retryAfterMs;

        Result(Kind kind, SpotifyPlayback playback, String message, long retryAfterMs) {
            this.kind = kind;
            this.playback = playback;
            this.message = message == null ? "" : message;
            this.retryAfterMs = retryAfterMs;
        }

        static Result of(Kind kind, String message) {
            return new Result(kind, null, message, 0);
        }
    }

    private final File dir;
    private volatile String clientId;
    private SpotifyTokens tokens;
    private long rateLimitedUntil;

    public SpotifyApi(File dir, String clientId) {
        this.dir = dir;
        this.clientId = clientId == null ? "" : clientId.trim();
        this.tokens = SpotifyTokens.load(dir);
    }

    public void setClientId(String id) {
        this.clientId = id == null ? "" : id.trim();
    }

    public String clientId() { return clientId; }

    public synchronized void reloadTokens() {
        tokens = SpotifyTokens.load(dir);
        rateLimitedUntil = 0;
    }

    public synchronized boolean linked() {
        return tokens != null && tokens.linked();
    }

    public synchronized void clearTokens() {
        tokens = new SpotifyTokens();
        tokens.clear(dir);
        rateLimitedUntil = 0;
    }

    // ------------------------------------------------------------------ player state

    public synchronized Result state() {
        if (!linked()) return Result.of(Kind.NOT_LINKED, "Spotify is not linked.");
        long now = System.currentTimeMillis();
        if (rateLimitedUntil > now) {
            return new Result(Kind.RATE_LIMITED, null, "Spotify rate limit reached. Waiting...", rateLimitedUntil - now);
        }
        if (!ensureFresh()) return Result.of(Kind.AUTH_ERROR, "Spotify session expired. Log in again.");
        try {
            SpotifyHttp.Response r = authorized("GET", BASE, null);
            if (r.code == 401) return Result.of(Kind.AUTH_ERROR, "Spotify session expired. Log in again.");
            if (r.code == 204 || r.code == 404) {
                return new Result(Kind.NO_DEVICE, SpotifyPlayback.status(SpotifyPlayback.Status.NO_DEVICE,
                        "Open Spotify on a device to start playing."), "", 0);
            }
            if (r.code == 429) return rateLimited(r);
            if (r.code == 403) return Result.of(Kind.PREMIUM, "Spotify refused this request.");
            if (r.code != 200) return Result.of(Kind.ERROR, "Spotify error (" + r.code + ").");
            SpotifyPlayback p = parse(r.body);
            if (p == null) {
                return new Result(Kind.NO_DEVICE, SpotifyPlayback.status(SpotifyPlayback.Status.NO_DEVICE,
                        "Open Spotify on a device to start playing."), "", 0);
            }
            return new Result(Kind.OK, p, "", 0);
        } catch (IOException e) {
            return Result.of(Kind.ERROR, "Could not reach Spotify.");
        } catch (RuntimeException e) {
            Log.warn("Spotify state parse failed: " + e.getClass().getSimpleName());
            return Result.of(Kind.ERROR, "Spotify sent an unexpected response.");
        }
    }

    private Result rateLimited(SpotifyHttp.Response r) {
        long now = System.currentTimeMillis();
        rateLimitedUntil = now + Math.max(1000L, r.retryAfterMs);
        return new Result(Kind.RATE_LIMITED, null, "Spotify rate limit reached. Waiting...", rateLimitedUntil - now);
    }

    private static SpotifyPlayback parse(String body) {
        if (body == null || body.trim().isEmpty()) return null;
        Map<String, Object> m = Json.parseObject(body);
        Map<String, Object> item = Json.obj(m, "item");
        Map<String, Object> device = Json.obj(m, "device");
        boolean playing = Json.bool(m, "is_playing", false);
        boolean shuffle = Json.bool(m, "shuffle_state", false);
        String repeat = Json.str(m, "repeat_state", "off");
        long progress = (long) Json.num(m, "progress_ms", 0);
        String deviceName = Json.str(device, "name", "");
        double vol = Json.num(device, "volume_percent", -1);
        boolean supportsVolume = vol >= 0 && Json.bool(device, "supports_volume", true);
        if (item == null) {
            if (playing) {
                return new SpotifyPlayback(SpotifyPlayback.Status.READY, "", "Advertisement", "Spotify", "",
                        "", "", deviceName, progress, 0, true, shuffle, repeat, (int) vol, supportsVolume);
            }
            return new SpotifyPlayback(SpotifyPlayback.Status.READY, "Nothing playing", "", "", "", "", "",
                    deviceName, 0, 0, false, shuffle, repeat, (int) vol, supportsVolume);
        }
        String title = Json.str(item, "name", "");
        String artists = artistNames(item);
        Map<String, Object> album = Json.obj(item, "album");
        String albumName = album != null ? Json.str(album, "name", "") : "";
        String artUrl = pickImage(album != null ? Json.arr(album, "images") : Json.arr(item, "images"));
        long duration = (long) Json.num(item, "duration_ms", 0);
        String id = Json.str(item, "id", "");
        return new SpotifyPlayback(SpotifyPlayback.Status.READY, "", title, artists, albumName, id, artUrl,
                deviceName, progress, duration, playing, shuffle, repeat, (int) vol, supportsVolume);
    }

    private static String artistNames(Map<String, Object> item) {
        List<Object> artists = Json.arr(item, "artists");
        StringBuilder sb = new StringBuilder();
        if (artists != null) {
            for (Object o : artists) {
                if (!(o instanceof Map)) continue;
                @SuppressWarnings("unchecked")
                Map<String, Object> a = (Map<String, Object>) o;
                String name = Json.str(a, "name", "");
                if (name.isEmpty()) continue;
                if (sb.length() > 0) sb.append(", ");
                sb.append(name);
            }
        }
        if (sb.length() == 0) {
            Map<String, Object> show = Json.obj(item, "show");
            if (show != null) sb.append(Json.str(show, "name", ""));
            if (sb.length() == 0) {
                Map<String, Object> album = Json.obj(item, "album");
                if (album != null) sb.append(Json.str(album, "name", ""));
            }
        }
        return sb.toString();
    }

    private static String pickImage(List<Object> images) {
        if (images == null) return "";
        String best = "";
        double bestScore = Double.MAX_VALUE;
        for (Object o : images) {
            if (!(o instanceof Map)) continue;
            @SuppressWarnings("unchecked")
            Map<String, Object> img = (Map<String, Object>) o;
            String url = Json.str(img, "url", "");
            if (url.isEmpty()) continue;
            double w = Json.num(img, "width", 300);
            double score = Math.abs(w - 64);
            if (score < bestScore) {
                bestScore = score;
                best = url;
            }
        }
        return best;
    }

    // ------------------------------------------------------------------ controls

    public synchronized Result play() { return command("PUT", BASE + "/play", null); }

    public synchronized Result pause() { return command("PUT", BASE + "/pause", null); }

    public synchronized Result next() { return command("POST", BASE + "/next", null); }

    public synchronized Result previous() { return command("POST", BASE + "/previous", null); }

    public synchronized Result setVolume(int percent) {
        int v = Math.max(0, Math.min(100, percent));
        return command("PUT", BASE + "/volume?volume_percent=" + v, null);
    }

    public synchronized Result setShuffle(boolean on) {
        return command("PUT", BASE + "/shuffle?state=" + (on ? "true" : "false"), null);
    }

    public synchronized Result setRepeat(String state) {
        String s = "track".equals(state) ? "track" : ("context".equals(state) ? "context" : "off");
        return command("PUT", BASE + "/repeat?state=" + s, null);
    }

    private Result command(String method, String url, String body) {
        if (!linked()) return Result.of(Kind.NOT_LINKED, "Spotify is not linked.");
        long now = System.currentTimeMillis();
        if (rateLimitedUntil > now) {
            return new Result(Kind.RATE_LIMITED, null, "Spotify rate limit reached. Waiting...", rateLimitedUntil - now);
        }
        if (!ensureFresh()) return Result.of(Kind.AUTH_ERROR, "Spotify session expired. Log in again.");
        try {
            SpotifyHttp.Response r = authorized(method, url, body);
            if (r.code == 200 || r.code == 204) return Result.of(Kind.OK, "");
            if (r.code == 401) return Result.of(Kind.AUTH_ERROR, "Spotify session expired. Log in again.");
            if (r.code == 403) return Result.of(Kind.PREMIUM, "Spotify Premium is required for playback controls.");
            if (r.code == 404) return Result.of(Kind.NO_DEVICE, "Open Spotify on a device first.");
            if (r.code == 429) return rateLimited(r);
            return Result.of(Kind.ERROR, "Spotify could not do that (" + r.code + ").");
        } catch (IOException e) {
            return Result.of(Kind.ERROR, "Could not reach Spotify.");
        }
    }

    // ------------------------------------------------------------------ HTTP + token refresh

    private SpotifyHttp.Response authorized(String method, String url, String body) throws IOException {
        Map<String, String> headers = new LinkedHashMap<String, String>();
        headers.put("Authorization", "Bearer " + tokens.accessToken);
        headers.put("Accept", "application/json");
        if (body != null) headers.put("Content-Type", "application/json");
        SpotifyHttp.Response r = SpotifyHttp.send(method, url, headers, body);
        if (r.code == 401 && refresh()) {
            headers.put("Authorization", "Bearer " + tokens.accessToken);
            r = SpotifyHttp.send(method, url, headers, body);
        }
        return r;
    }

    private boolean ensureFresh() {
        if (tokens == null || tokens.accessToken.isEmpty()) return refresh();
        if (tokens.expiresAt > 0 && tokens.expiresAt - System.currentTimeMillis() < REFRESH_MARGIN_MS) {
            return refresh();
        }
        return true;
    }

    private boolean refresh() {
        if (tokens == null || tokens.refreshToken.isEmpty() || clientId.isEmpty()) return false;
        try {
            Map<String, String> t = SpotifyAuth.refresh(clientId, tokens.refreshToken);
            if (t == null) return false;
            String access = t.get("access_token");
            if (access == null || access.isEmpty()) return false;
            tokens.accessToken = access;
            if (t.get("refresh_token") != null && !t.get("refresh_token").isEmpty()) {
                tokens.refreshToken = t.get("refresh_token");
            }
            long expiresIn = 3600;
            try {
                expiresIn = Long.parseLong(t.get("expires_in"));
            } catch (Exception ignored) {
            }
            tokens.expiresAt = System.currentTimeMillis() + expiresIn * 1000L;
            if (t.get("scope") != null) tokens.scope = t.get("scope");
            tokens.save(dir);
            return true;
        } catch (IOException e) {
            return false;
        } catch (RuntimeException e) {
            return false;
        }
    }

}
