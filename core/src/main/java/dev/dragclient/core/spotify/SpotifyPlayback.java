package dev.dragclient.core.spotify;

import dev.dragclient.core.util.Time;

/** Immutable snapshot of what Spotify is doing, filled by the background poll thread. */
public final class SpotifyPlayback {
    public enum Status {
        NOT_LINKED, LOADING, READY, NO_DEVICE, RATE_LIMITED, PREMIUM, ERROR
    }

    public final Status status;
    public final String message;
    public final String title;
    public final String artists;
    public final String album;
    public final String trackId;
    public final String artUrl;
    public final String device;
    public final long progressMs;
    public final long durationMs;
    public final long fetchedAtMs;
    public final boolean playing;
    public final boolean shuffle;
    public final String repeat;
    public final int volume;
    public final boolean supportsVolume;

    public SpotifyPlayback(Status status, String message, String title, String artists, String album,
                           String trackId, String artUrl, String device, long progressMs, long durationMs,
                           boolean playing, boolean shuffle, String repeat, int volume, boolean supportsVolume) {
        this.status = status;
        this.message = message == null ? "" : message;
        this.title = title == null ? "" : title;
        this.artists = artists == null ? "" : artists;
        this.album = album == null ? "" : album;
        this.trackId = trackId == null ? "" : trackId;
        this.artUrl = artUrl == null ? "" : artUrl;
        this.device = device == null ? "" : device;
        this.progressMs = Math.max(0, progressMs);
        this.durationMs = Math.max(0, durationMs);
        this.fetchedAtMs = Time.millis();
        this.playing = playing;
        this.shuffle = shuffle;
        this.repeat = repeat == null ? "off" : repeat;
        this.volume = volume;
        this.supportsVolume = supportsVolume;
    }

    public boolean hasTrack() {
        return status == Status.READY && !title.isEmpty();
    }

    public static SpotifyPlayback status(Status status, String message) {
        return new SpotifyPlayback(status, message, "", "", "", "", "", "", 0, 0, false, false, "off", -1, false);
    }

    /** Progress between polls, eased forward while playing. */
    public long positionMs() {
        long p = progressMs;
        if (playing) p += Math.max(0, Time.millis() - fetchedAtMs);
        if (durationMs > 0) p = Math.min(p, durationMs);
        return Math.max(0, p);
    }

    public float progress() {
        if (durationMs <= 0) return 0f;
        return Math.max(0f, Math.min(1f, positionMs() / (float) durationMs));
    }
}
