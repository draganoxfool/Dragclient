package dev.dragclient.core.modules.hud;

import dev.dragclient.core.DragClient;
import dev.dragclient.core.api.GuiRenderer;
import dev.dragclient.core.event.Events;
import dev.dragclient.core.font.FontRenderer;
import dev.dragclient.core.font.Fonts;
import dev.dragclient.core.gui.Notifications;
import dev.dragclient.core.hud.HudElement;
import dev.dragclient.core.render.Colors;
import dev.dragclient.core.render.Draw;
import dev.dragclient.core.render.Scissor;
import dev.dragclient.core.setting.BoolSetting;
import dev.dragclient.core.setting.ColorSetting;
import dev.dragclient.core.setting.KeySetting;
import dev.dragclient.core.setting.NumberSetting;
import dev.dragclient.core.setting.TextSetting;
import dev.dragclient.core.spotify.SpotifyAuth;
import dev.dragclient.core.spotify.SpotifyClient;
import dev.dragclient.core.spotify.SpotifyPlayback;
import dev.dragclient.core.util.Keys;
import dev.dragclient.core.util.MathUtil;
import dev.dragclient.core.util.Scheduler;
import dev.dragclient.core.util.Time;

import javax.imageio.ImageIO;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;

/**
 * Spotify HUD: compact glass panel with album art, scrolling title, artist, progress and
 * playback controls. All network work happens on background threads; this class only reads the
 * latest snapshot and registers textures on the render thread.
 */
public final class SpotifyHud extends HudElement {
    private static final float W = 176f;
    private static final float PAD = 8f;
    private static final float ART = 38f;

    public final TextSetting clientId = add(new TextSetting("Spotify Client ID", "", 64)
            .describe("Client ID from your Spotify developer app. No client secret is needed."));
    private final BoolSetting showArt = add(new BoolSetting("Show Album Art", true));
    private final BoolSetting showProgress = add(new BoolSetting("Show Progress Bar", true));
    private final BoolSetting showControls = add(new BoolSetting("Show Controls", true)
            .describe("Buttons on the card. In the HUD editor hold Shift and click to use them."));
    private final ColorSetting accentColor = add(new ColorSetting("Accent Color", 0xFFFFFFFF));
    private final NumberSetting backgroundOpacity = add(new NumberSetting("Background Opacity", 65, 0, 100, 5).suffix("%"));
    private final BoolSetting blur = add(new BoolSetting("Blur Behind", true)
            .describe("Frosted glass: blurs the world behind the card"));

    private final KeySetting playPauseKey = add(new KeySetting("Play Pause Key", Keys.F6));
    private final KeySetting nextKey = add(new KeySetting("Next Track Key", Keys.F8));
    private final KeySetting previousKey = add(new KeySetting("Previous Track Key", Keys.F7));
    private final KeySetting volumeDownKey = add(new KeySetting("Volume Down Key", Keys.F9));
    private final KeySetting volumeUpKey = add(new KeySetting("Volume Up Key", Keys.F10));
    private final KeySetting shuffleKey = add(new KeySetting("Shuffle Key", Keys.HOME));
    private final KeySetting repeatKey = add(new KeySetting("Repeat Key", Keys.END));

    private final SpotifyClient client;
    private final List<Hit> hits = new ArrayList<Hit>();

    // Album art: downloaded and decoded on a worker, uploaded on the render thread.
    private volatile int[] artPixels;
    private volatile int artW, artH;
    private volatile String artPixelsUrl = "";
    private volatile int artGeneration;
    private String requestedUrl = "";
    private String uploadedUrl = "";
    private int artHandle;

    private boolean hintedThisSession;

    private static final class Hit {
        final float x, y, w, h;
        final Runnable action;

        Hit(float x, float y, float w, float h, Runnable action) {
            this.x = x;
            this.y = y;
            this.w = w;
            this.h = h;
            this.action = action;
        }
    }

    private static final class ArtData {
        final int[] pixels;
        final int w, h;

        ArtData(int[] pixels, int w, int h) {
            this.pixels = pixels;
            this.w = w;
            this.h = h;
        }
    }

    public SpotifyHud() {
        super("Spotify", "See and control Spotify in game: album art, track info, progress bar and keybinds.");
        defaultPosition(Anchor.TOP_RIGHT, -4, 118);
        client = new SpotifyClient(DragClient.get().config().dir(), clientId.get());
        clientId.onChange(() -> client.setClientId(clientId.get()));
        on(Events.Key.class, e -> onKey(e.key, e.pressed));
    }

    @Override
    public List<Action> actions() {
        List<Action> list = new ArrayList<Action>();
        list.add(new Action("Log in with browser", new Runnable() {
            @Override
            public void run() {
                client.login();
            }
        }));
        list.add(new Action("Log out / Unlink", new Runnable() {
            @Override
            public void run() {
                client.logout();
            }
        }));
        return list;
    }

    @Override
    protected void onEnable() {
        client.setClientId(clientId.get());
        client.start();
        if (clientId.get().trim().isEmpty()) {
            notice("Spotify", "Add your Spotify Client ID in the module settings, then log in.", true);
            chat("§7[§fSpotify§7] Set your Client ID in the module settings. Redirect URI: §f" + SpotifyAuth.REDIRECT_URI);
        } else if (!client.linked() && !hintedThisSession) {
            hintedThisSession = true;
            notice("Spotify", "Not linked yet. Open the Spotify module settings and press Log in.", false);
        }
    }

    @Override
    protected void onDisable() {
        client.stop();
        releaseArt();
        requestedUrl = "";
        artGeneration++;
        artPixels = null;
        artPixelsUrl = "";
    }

    /** Called on client shutdown so the polling thread and callback server stop. */
    public void shutdown() {
        client.stop();
    }

    private void notice(String title, String message, boolean error) {
        DragClient.get().notifications().post(title, message,
                error ? Notifications.Level.WARNING : Notifications.Level.INFO);
    }

    private void chat(String message) {
        if (game().inWorld()) {
            try {
                platform().showChat(message);
            } catch (Throwable ignored) {
            }
        }
    }

    // ------------------------------------------------------------------ keys

    private void onKey(int key, boolean pressed) {
        if (!pressed || key == Keys.NONE) return;
        if (platform().anyScreenOpen()) return;
        if (key == keybind.key()) return;
        if (matches(playPauseKey, key)) client.togglePlayPause();
        else if (matches(nextKey, key)) client.next();
        else if (matches(previousKey, key)) client.previous();
        else if (matches(volumeDownKey, key)) client.volumeDown();
        else if (matches(volumeUpKey, key)) client.volumeUp();
        else if (matches(shuffleKey, key)) client.toggleShuffle();
        else if (matches(repeatKey, key)) client.cycleRepeat();
    }

    private static boolean matches(KeySetting setting, int key) {
        return setting.bound() && setting.key() == key;
    }

    // ------------------------------------------------------------------ drawing

    @Override
    protected void draw(GuiRenderer r, boolean editing) {
        hits.clear();
        SpotifyPlayback p = client.playback();
        boolean preview = editing && !p.hasTrack() && p.status == SpotifyPlayback.Status.NOT_LINKED;
        boolean track = p.hasTrack() || preview;

        String title;
        String sub;
        boolean playing = p.playing;
        float progress = p.progress();
        long posMs = p.positionMs();
        long durMs = p.durationMs;
        if (preview) {
            title = "Song Title";
            sub = "Artist";
            playing = true;
            progress = 0.42f;
            posMs = 84_000;
            durMs = 200_000;
        } else if (p.hasTrack()) {
            title = p.title;
            sub = p.artists;
        } else {
            title = "Spotify";
            sub = statusLine(p);
            progress = 0f;
            posMs = 0;
            durMs = 0;
        }

        boolean artShown = showArt.on();
        float colX = PAD + (artShown ? ART + 8f : 0f);
        float textW = W - PAD - colX;
        boolean progressShown = showProgress.on() && track;
        boolean controlsShown = showControls.on() && track;
        float titleH = 12f;
        float subH = 10f;
        float progressH = progressShown ? 17f : 0f;
        float controlsH = controlsShown ? 16f : 0f;
        float textH = titleH + subH + progressH + controlsH;
        float h = Math.max(PAD * 2 + textH, PAD * 2 + (artShown ? ART : 0f));
        size(W, h);

        int bgAlpha = Math.round(255 * backgroundOpacity.f() / 100f);
        int bg = Colors.withAlpha(0xFF000000, bgAlpha);
        if (blur.on()) Draw.glass(r, 0, 0, W, h, 6, bg, 1f);
        else Draw.rounded(r, 0, 0, W, h, 6, bg);
        Draw.roundedOutline(r, 0, 0, W, h, 6, 0.75f, Colors.withAlpha(0xFFFFFFFF, 26));

        int accent = accentColor.color();

        // Album art.
        if (artShown) {
            String url = (!preview && p.hasTrack()) ? p.artUrl : "";
            syncArt(url);
            if (artHandle != 0 && !url.isEmpty()) {
                Draw.rounded(r, PAD, PAD, ART, ART, 5, 0xFF121212);
                Draw.texture(r, artHandle, PAD, PAD, ART, ART, 0f, 0f, 1f, 1f, 0xFFFFFFFF, true);
            } else {
                Draw.roundedGradient(r, PAD, PAD, ART, ART, 5, 0xFF1E1E1E, 0xFF0B0B0B, true);
                Draw.roundedOutline(r, PAD, PAD, ART, ART, 5, 0.75f, Colors.withAlpha(accent, 70));
                drawNote(r, PAD + ART / 2f, PAD + ART / 2f, Colors.withAlpha(0xFFFFFFFF, 150), accent);
            }
        }

        FontRenderer titleF = Fonts.get(9.5f);
        FontRenderer subF = Fonts.small();
        float y = PAD;
        drawMarquee(r, titleF, title, colX, y + 0.5f, textW, 0xFFFFFFFF, true);
        y += titleH;
        subF.draw(r, subF.trim(sub, textW), colX, y, Colors.withAlpha(0xFFFFFFFF, 150), true);
        y += subH;

        if (progressShown) {
            float barH = 3f;
            float barY = y + 2f;
            Draw.rounded(r, colX, barY, textW, barH, 1.5f, Colors.withAlpha(0xFFFFFFFF, 46));
            float frac = MathUtil.clamp(progress, 0f, 1f);
            if (durMs > 0) frac = MathUtil.clamp(posMs / (float) durMs, 0f, 1f);
            if (frac > 0f) {
                float fw = Math.max(barH, textW * frac);
                Draw.rounded(r, colX, barY, Math.min(textW, fw), barH, 1.5f, accent);
            }
            FontRenderer timeF = Fonts.get(6.5f);
            timeF.draw(r, format(posMs), colX, y + 7f, Colors.withAlpha(0xFFFFFFFF, 140), false);
            timeF.drawRight(r, format(durMs), colX + textW, y + 7f, Colors.withAlpha(0xFFFFFFFF, 140), false);
            y += progressH;
        }

        if (controlsShown) {
            drawControls(r, colX, y, textW, p, preview, playing, accent);
        }
    }

    private static String statusLine(SpotifyPlayback p) {
        if (p.message != null && !p.message.isEmpty()) return p.message;
        switch (p.status) {
            case NOT_LINKED: return "Not linked - open settings to log in";
            case NO_DEVICE: return "Open Spotify on a device";
            case RATE_LIMITED: return "Rate limited - waiting";
            case PREMIUM: return "Spotify Premium is required";
            case ERROR: return "Spotify is not reachable";
            case READY: return "Nothing playing";
            default: return "Waiting for Spotify";
        }
    }

    private void drawMarquee(GuiRenderer r, FontRenderer f, String text, float x, float y, float w, int color, boolean shadow) {
        if (text == null || text.isEmpty()) return;
        float tw = f.width(text);
        if (tw <= w) {
            f.draw(r, text, x, y, color, shadow);
            return;
        }
        Scissor.push(r, x, y - 1f, w, f.height() + 2f);
        float gap = 18f;
        float range = tw + gap;
        float off = (float) ((Time.seconds() * 22.0) % range);
        f.draw(r, text, x - off, y, color, shadow);
        f.draw(r, text, x - off + range, y, color, shadow);
        Scissor.pop(r);
    }

    private void drawControls(GuiRenderer r, float x, float y, float w, final SpotifyPlayback p,
                              boolean preview, boolean playing, int accent) {
        float bw = 18f, bh = 14f, gap = 2f;
        float total = bw * 5 + gap * 4;
        float sx = x + Math.max(0f, (w - total) / 2f);
        int idle = Colors.withAlpha(0xFFFFFFFF, 175);
        for (int i = 0; i < 5; i++) {
            final float bx = sx + i * (bw + gap), by = y;
            Draw.rounded(r, bx, by, bw, bh, 3.5f, Colors.withAlpha(0xFFFFFF, 20));
            float cx = bx + bw / 2f, cy = by + bh / 2f;
            int c = idle;
            switch (i) {
                case 0:
                    Draw.rect(r, cx - 4.5f, cy - 3.5f, 1.5f, 7f, c);
                    Draw.triangle(r, cx + 3.5f, cy - 3.5f, cx + 3.5f, cy + 3.5f, cx - 2.5f, cy, c);
                    hits.add(new Hit(bx, by, bw, bh, new Runnable() {
                        @Override
                        public void run() {
                            client.previous();
                        }
                    }));
                    break;
                case 1:
                    if (playing && !preview) {
                        Draw.rect(r, cx - 3.5f, cy - 4f, 2.4f, 8f, accent);
                        Draw.rect(r, cx + 1.1f, cy - 4f, 2.4f, 8f, accent);
                    } else {
                        Draw.triangle(r, cx - 2.5f, cy - 4f, cx - 2.5f, cy + 4f, cx + 4f, cy, accent);
                    }
                    hits.add(new Hit(bx, by, bw, bh, new Runnable() {
                        @Override
                        public void run() {
                            client.togglePlayPause();
                        }
                    }));
                    break;
                case 2:
                    Draw.triangle(r, cx - 3.5f, cy - 3.5f, cx - 3.5f, cy + 3.5f, cx + 2.5f, cy, c);
                    Draw.rect(r, cx + 2.5f, cy - 3.5f, 1.5f, 7f, c);
                    hits.add(new Hit(bx, by, bw, bh, new Runnable() {
                        @Override
                        public void run() {
                            client.next();
                        }
                    }));
                    break;
                case 3: {
                    int sc = p.shuffle && !preview ? accent : idle;
                    Draw.line(r, cx - 4f, cy - 3f, cx + 4f, cy + 3f, 1.2f, sc);
                    Draw.line(r, cx - 4f, cy + 3f, cx + 4f, cy - 3f, 1.2f, sc);
                    Draw.triangle(r, cx + 4.5f, cy + 3.5f, cx + 1.5f, cy + 3f, cx + 4f, cy + 1f, sc);
                    Draw.triangle(r, cx + 4.5f, cy - 3.5f, cx + 1.5f, cy - 3f, cx + 4f, cy - 1f, sc);
                    hits.add(new Hit(bx, by, bw, bh, new Runnable() {
                        @Override
                        public void run() {
                            client.toggleShuffle();
                        }
                    }));
                    break;
                }
                case 4: {
                    boolean on = p.repeat != null && !"off".equals(p.repeat) && !preview;
                    int rc = on ? accent : idle;
                    Draw.arc(r, cx, cy, 4f, 1.3f, 40, 280, rc);
                    Draw.triangle(r, cx + 2.6f, cy - 3.1f, cx + 4.6f, cy - 1.2f, cx + 1.9f, cy - 0.7f, rc);
                    hits.add(new Hit(bx, by, bw, bh, new Runnable() {
                        @Override
                        public void run() {
                            client.cycleRepeat();
                        }
                    }));
                    break;
                }
                default:
                    break;
            }
        }
    }

    private void drawNote(GuiRenderer r, float cx, float cy, int note, int accent) {
        float s = 9f;
        Draw.rounded(r, cx - s * 0.55f, cy - s * 0.5f, s * 0.35f, s * 0.9f, 1.2f, accent);
        Draw.rounded(r, cx + s * 0.1f, cy - s * 0.5f, s * 0.35f, s * 0.9f, 1.2f, accent);
        Draw.line(r, cx - s * 0.38f, cy - s * 0.45f, cx + s * 0.28f, cy - s * 0.6f, 1.6f, accent);
        Draw.circle(r, cx - s * 0.38f, cy + s * 0.42f, s * 0.26f, accent);
        Draw.circle(r, cx + s * 0.28f, cy + s * 0.32f, s * 0.26f, accent);
    }

    private static String format(long ms) {
        long total = Math.max(0, ms / 1000L);
        long h = total / 3600L, m = (total % 3600L) / 60L, s = total % 60L;
        if (h > 0) return h + ":" + (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
        return m + ":" + (s < 10 ? "0" : "") + s;
    }

    // ------------------------------------------------------------------ clickable controls (HUD editor, Shift + click)

    @Override
    public boolean click(float localX, float localY, int button) {
        if (button != 0) return false;
        for (int i = hits.size() - 1; i >= 0; i--) {
            Hit hit = hits.get(i);
            if (MathUtil.inside(localX, localY, hit.x, hit.y, hit.w, hit.h)) {
                hit.action.run();
                return true;
            }
        }
        return false;
    }

    // ------------------------------------------------------------------ album art cache

    private void syncArt(String url) {
        if (artHandle != 0 && (url == null || url.isEmpty() || !url.equals(uploadedUrl))) releaseArt();
        if (url == null || url.isEmpty() || url.equals(uploadedUrl)) {
            if (url == null || url.isEmpty()) requestedUrl = "";
            return;
        }
        if (url.equals(artPixelsUrl) && artPixels != null) {
            try {
                artHandle = platform().textures().create("spotify/art", artW, artH, artPixels, true);
                uploadedUrl = url;
            } catch (Throwable ignored) {
                artHandle = 0;
            }
        } else if (!url.equals(requestedUrl)) {
            requestArt(url);
        }
    }

    private void releaseArt() {
        if (artHandle != 0) {
            try {
                platform().textures().delete(artHandle);
            } catch (Throwable ignored) {
            }
            artHandle = 0;
        }
        uploadedUrl = "";
    }

    private void requestArt(final String url) {
        requestedUrl = url;
        final int gen = ++artGeneration;
        Scheduler.async(new Runnable() {
            @Override
            public void run() {
                ArtData data = loadArt(url);
                if (data == null || gen != artGeneration || !isEnabled()) return;
                artPixels = data.pixels;
                artW = data.w;
                artH = data.h;
                artPixelsUrl = url;
            }
        });
    }

    private ArtData loadArt(String url) {
        try {
            File dir = new File(DragClient.get().config().dir(), "cache/spotify");
            File cached = new File(dir, sha1(url) + ".img");
            byte[] bytes = null;
            if (cached.isFile() && cached.length() > 0 && cached.length() < (2 << 20)) {
                bytes = Files.readAllBytes(cached.toPath());
            }
            if (bytes == null || bytes.length == 0) {
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(4000);
                c.setReadTimeout(6000);
                c.setRequestProperty("User-Agent", "DragClient/" + DragClient.VERSION);
                if (c.getResponseCode() != 200) return null;
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                InputStream in = c.getInputStream();
                try {
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) > 0 && out.size() < (2 << 20)) out.write(buf, 0, n);
                } finally {
                    in.close();
                }
                c.disconnect();
                bytes = out.toByteArray();
                if (bytes.length == 0) return null;
                try {
                    dir.mkdirs();
                    Files.write(cached.toPath(), bytes);
                } catch (Exception ignored) {
                }
            }
            BufferedImage img = ImageIO.read(new ByteArrayInputStream(bytes));
            if (img == null || img.getWidth() < 1 || img.getHeight() < 1) return null;
            int tw = img.getWidth(), th = img.getHeight();
            double scale = Math.min(1.0, 64.0 / Math.max(tw, th));
            if (scale < 1.0) {
                tw = Math.max(1, (int) Math.round(tw * scale));
                th = Math.max(1, (int) Math.round(th * scale));
                BufferedImage scaled = new BufferedImage(tw, th, BufferedImage.TYPE_INT_ARGB);
                Graphics2D g = scaled.createGraphics();
                g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
                g.drawImage(img, 0, 0, tw, th, null);
                g.dispose();
                img = scaled;
            }
            int[] px = img.getRGB(0, 0, tw, th, null, 0, tw);
            return new ArtData(px, tw, th);
        } catch (Exception e) {
            return null;
        }
    }

    private static String sha1(String s) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] d = md.digest(s.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(d.length * 2);
            for (byte b : d) sb.append(String.format("%02x", b & 0xFF));
            return sb.toString();
        } catch (Exception e) {
            return Integer.toHexString(s.hashCode());
        }
    }
}
