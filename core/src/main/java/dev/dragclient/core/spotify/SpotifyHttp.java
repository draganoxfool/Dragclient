package dev.dragclient.core.spotify;

import dev.dragclient.core.DragClient;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/** Tiny blocking HTTP helper for the Spotify Web API. Never logs headers or bodies. */
final class SpotifyHttp {
    static final class Response {
        final int code;
        final String body;
        final long retryAfterMs;

        Response(int code, String body, long retryAfterMs) {
            this.code = code;
            this.body = body;
            this.retryAfterMs = retryAfterMs;
        }
    }

    private SpotifyHttp() {}

    static Response send(String method, String url, Map<String, String> headers, String body) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setRequestMethod(method);
        c.setConnectTimeout(5000);
        c.setReadTimeout(8000);
        c.setInstanceFollowRedirects(false);
        c.setRequestProperty("User-Agent", "DragClient/" + DragClient.VERSION);
        if (headers != null) {
            for (Map.Entry<String, String> e : headers.entrySet()) c.setRequestProperty(e.getKey(), e.getValue());
        }
        if (body != null) {
            byte[] data = body.getBytes(StandardCharsets.UTF_8);
            c.setDoOutput(true);
            c.setFixedLengthStreamingMode(data.length);
            OutputStream out = c.getOutputStream();
            try {
                out.write(data);
            } finally {
                out.close();
            }
        }
        int code = c.getResponseCode();
        InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
        String text = read(in);
        long retryMs = 0;
        if (code == 429) {
            String ra = c.getHeaderField("Retry-After");
            if (ra != null) {
                try {
                    retryMs = Math.round(Double.parseDouble(ra.trim()) * 1000.0);
                } catch (NumberFormatException ignored) {
                }
            }
            if (retryMs <= 0) retryMs = 2000;
        }
        c.disconnect();
        return new Response(code, text, retryMs);
    }

    private static String read(InputStream in) throws IOException {
        if (in == null) return "";
        try {
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0 && out.size() < (1 << 20)) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            in.close();
        }
    }
}
