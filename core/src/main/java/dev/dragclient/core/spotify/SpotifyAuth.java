package dev.dragclient.core.spotify;

import dev.dragclient.core.DragClient;
import dev.dragclient.core.json.Json;
import dev.dragclient.core.util.Log;
import dev.dragclient.core.util.Scheduler;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.UnsupportedEncodingException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Spotify Authorization Code flow with PKCE. No client secret is used or stored: only the
 * public client ID, a random verifier and a loopback callback on 127.0.0.1.
 */
public final class SpotifyAuth {
    /** Register this exact redirect URI in the Spotify developer app. */
    public static final int PORT = 24816;
    public static final String REDIRECT_URI = "http://127.0.0.1:" + PORT + "/callback";
    public static final String SCOPES =
            "user-read-playback-state user-modify-playback-state user-read-currently-playing";
    public static final String SETUP_URL = "https://developer.spotify.com/documentation/web-api/concepts/apps";
    private static final long TIMEOUT_MS = 5 * 60_000L;

    public interface Listener {
        /** Called on the game thread after the browser was asked to open the login page. */
        void onBrowser(boolean opened);

        /** Called on the game thread when the flow ends (success or failure). */
        void onResult(boolean ok, String message);
    }

    private volatile ServerSocket server;
    private volatile int flowId;
    private Thread thread;

    public boolean running() {
        return thread != null && thread.isAlive();
    }

    public void authorize(final String clientId, final File dir, final Listener listener) {
        cancel();
        final int id = ++flowId;
        thread = new Thread(new Runnable() {
            @Override
            public void run() {
                runFlow(id, clientId, dir, listener);
            }
        }, "Drag Client Spotify Auth");
        thread.setDaemon(true);
        thread.start();
    }

    /** Stops a pending login and closes the temporary local server. */
    public void cancel() {
        flowId++;
        ServerSocket s = server;
        server = null;
        if (s != null) {
            try {
                s.close();
            } catch (IOException ignored) {
            }
        }
    }

    private void runFlow(final int id, final String clientId, final File dir, final Listener listener) {
        final ServerSocket ss;
        try {
            ss = new ServerSocket(PORT, 1, InetAddress.getByName("127.0.0.1"));
            ss.setSoTimeout(1000);
        } catch (IOException e) {
            result(listener, false, "Port " + PORT + " is busy. Close the other login window and try again.");
            return;
        }
        server = ss;
        try {
            final String verifier = randomToken(64);
            final String state = randomToken(24);
            final String url = "https://accounts.spotify.com/authorize"
                    + "?client_id=" + encode(clientId)
                    + "&response_type=code"
                    + "&redirect_uri=" + encode(REDIRECT_URI)
                    + "&code_challenge_method=S256"
                    + "&code_challenge=" + encode(challenge(verifier))
                    + "&state=" + encode(state)
                    + "&scope=" + encode(SCOPES);

            Scheduler.main(new Runnable() {
                @Override
                public void run() {
                    boolean opened = false;
                    try {
                        DragClient.get().platform().setClipboard(url);
                    } catch (Throwable ignored) {
                    }
                    try {
                        DragClient.get().platform().openUrl(url);
                        opened = true;
                    } catch (Throwable t) {
                        opened = false;
                    }
                    try {
                        listener.onBrowser(opened);
                    } catch (Throwable t) {
                        Log.warn("Spotify login notification failed");
                    }
                }
            });

            String code = null;
            String error = null;
            long deadline = System.currentTimeMillis() + TIMEOUT_MS;
            while (id == flowId && System.currentTimeMillis() < deadline) {
                Socket socket;
                try {
                    socket = ss.accept();
                } catch (SocketTimeoutException e) {
                    continue;
                } catch (SocketException e) {
                    break;
                }
                try {
                    BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
                    String request = in.readLine();
                    String line;
                    while ((line = in.readLine()) != null && !line.isEmpty()) {
                        // Drain the request headers.
                    }
                    String target = "";
                    if (request != null) {
                        String[] parts = request.split(" ");
                        if (parts.length >= 2) target = parts[1];
                    }
                    int q = target.indexOf('?');
                    String path = q < 0 ? target : target.substring(0, q);
                    if (!"/callback".equals(path)) {
                        respond(socket, 404, "Not found");
                        continue;
                    }
                    Map<String, String> params = parseQuery(q < 0 ? "" : target.substring(q + 1));
                    if (params.containsKey("error")) {
                        error = params.get("error");
                        respond(socket, 200, page("Spotify login was cancelled. You can close this tab."));
                        break;
                    }
                    if (!state.equals(params.get("state"))) {
                        error = "state mismatch";
                        respond(socket, 400, page("Login failed: state mismatch. You can close this tab."));
                        break;
                    }
                    code = params.get("code");
                    respond(socket, 200, page("Drag Client is linked to Spotify. You can close this tab."));
                    break;
                } finally {
                    try {
                        socket.close();
                    } catch (IOException ignored) {
                    }
                }
            }

            if (id != flowId) return;
            if (code == null || code.isEmpty()) {
                result(listener, false, error != null
                        ? "Spotify login failed (" + error + ")."
                        : "Spotify login timed out. Try again.");
                return;
            }

            Map<String, String> token = exchangeCode(clientId, code, verifier);
            if (token == null) {
                result(listener, false, "Spotify did not return a token. Check the Client ID and redirect URI.");
                return;
            }
            SpotifyTokens tokens = SpotifyTokens.load(dir);
            tokens.accessToken = token.get("access_token");
            if (token.get("refresh_token") != null) tokens.refreshToken = token.get("refresh_token");
            long expiresIn = 3600;
            try {
                expiresIn = Long.parseLong(token.get("expires_in"));
            } catch (Exception ignored) {
            }
            tokens.expiresAt = System.currentTimeMillis() + expiresIn * 1000L;
            if (token.get("scope") != null) tokens.scope = token.get("scope");
            tokens.save(dir);
            result(listener, true, "Spotify linked.");
        } catch (IOException e) {
            result(listener, false, "Could not reach Spotify. Check your connection and try again.");
        } catch (Throwable t) {
            Log.error("Spotify login failed", t);
            result(listener, false, "Spotify login failed.");
        } finally {
            if (server == ss) server = null;
            try {
                ss.close();
            } catch (IOException ignored) {
            }
        }
    }

    private static void result(final Listener listener, final boolean ok, final String message) {
        Scheduler.main(new Runnable() {
            @Override
            public void run() {
                try {
                    listener.onResult(ok, message);
                } catch (Throwable t) {
                    Log.warn("Spotify login callback failed");
                }
            }
        });
    }

    private static void respond(Socket socket, int code, String html) throws IOException {
        byte[] body = html.getBytes(StandardCharsets.UTF_8);
        String head = "HTTP/1.1 " + code + (code == 200 ? " OK" : " Error") + "\r\n"
                + "Content-Type: text/html; charset=utf-8\r\n"
                + "Content-Length: " + body.length + "\r\n"
                + "Connection: close\r\n\r\n";
        OutputStream out = socket.getOutputStream();
        out.write(head.getBytes(StandardCharsets.UTF_8));
        out.write(body);
        out.flush();
    }

    private static String page(String message) {
        return "<!doctype html><html><head><meta charset=\"utf-8\"><title>Drag Client</title>"
                + "<style>body{background:#000;color:#fff;font:15px sans-serif;display:flex;"
                + "align-items:center;justify-content:center;height:100vh;margin:0}</style></head>"
                + "<body><p>" + message + "</p></body></html>";
    }

    private static Map<String, String> parseQuery(String query) {
        Map<String, String> out = new LinkedHashMap<String, String>();
        if (query == null || query.isEmpty()) return out;
        for (String pair : query.split("&")) {
            int eq = pair.indexOf('=');
            try {
                String k = eq < 0 ? pair : pair.substring(0, eq);
                String v = eq < 0 ? "" : pair.substring(eq + 1);
                out.put(URLDecoder.decode(k, "UTF-8"), URLDecoder.decode(v, "UTF-8"));
            } catch (UnsupportedEncodingException ignored) {
            }
        }
        return out;
    }

    // ------------------------------------------------------------------ token endpoints

    static Map<String, String> exchangeCode(String clientId, String code, String verifier) throws IOException {
        String form = "grant_type=authorization_code"
                + "&code=" + encode(code)
                + "&redirect_uri=" + encode(REDIRECT_URI)
                + "&client_id=" + encode(clientId)
                + "&code_verifier=" + encode(verifier);
        return postToken(form);
    }

    static Map<String, String> refresh(String clientId, String refreshToken) throws IOException {
        String form = "grant_type=refresh_token"
                + "&refresh_token=" + encode(refreshToken)
                + "&client_id=" + encode(clientId);
        return postToken(form);
    }

    private static Map<String, String> postToken(String form) throws IOException {
        Map<String, String> headers = new LinkedHashMap<String, String>();
        headers.put("Content-Type", "application/x-www-form-urlencoded");
        SpotifyHttp.Response r = SpotifyHttp.send("POST", "https://accounts.spotify.com/api/token", headers, form);
        if (r.code != 200) return null;
        try {
            Map<String, Object> m = Json.parseObject(r.body);
            if (!(m.get("access_token") instanceof String)) return null;
            Map<String, String> out = new LinkedHashMap<String, String>();
            for (Map.Entry<String, Object> e : m.entrySet()) {
                if (e.getValue() != null) out.put(e.getKey(), String.valueOf(e.getValue()));
            }
            return out;
        } catch (RuntimeException e) {
            return null;
        }
    }

    // ------------------------------------------------------------------ PKCE helpers

    public static String randomToken(int bytes) {
        byte[] b = new byte[bytes];
        new SecureRandom().nextBytes(b);
        return base64Url(b);
    }

    public static String challenge(String verifier) {
        try {
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            return base64Url(sha.digest(verifier.getBytes(StandardCharsets.US_ASCII)));
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }

    private static String base64Url(byte[] data) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(data);
    }

    private static String encode(String s) {
        try {
            return URLEncoder.encode(s, "UTF-8");
        } catch (UnsupportedEncodingException e) {
            return s;
        }
    }
}
