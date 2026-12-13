package dev.dragclient.core.render;

import dev.dragclient.core.render.gpu.Backgrounds;
import dev.dragclient.core.util.Time;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * UI palette. The colours below are the active {@link Preset}'s and change when the theme
 * does; accent colours are user-configurable through the Client module.
 */
public final class Theme {
    public static int accentA = 0xFFFFFFFF;
    public static int accentB = 0xFF9AA0AA;
    public static boolean animatedAccent = true;
    public static float uiOpacity = 0.92f;
    /** Frosted-glass panels (blur what's behind) where the GPU supports it. */
    public static boolean glass = true;
    /** Glass blur strength as a mip level (2 = light, 5 = heavy). */
    public static float blur = 3.5f;
    /** Animated menu background. */
    public static Backgrounds.Style background = Backgrounds.Style.MINIMAL;
    /** True for light themes (dark text on light surfaces). */
    public static boolean light;

    public static int BACKDROP = 0x99060912;
    public static int PANEL = 0xF20E121D;
    public static int PANEL_LIGHT = 0xFF141A28;
    public static int SURFACE = 0xFF19202F;
    public static int SURFACE_HOVER = 0xFF212A3D;
    public static int SURFACE_ACTIVE = 0xFF2A3550;
    public static int BORDER = 0x22FFFFFF;
    public static int BORDER_STRONG = 0x40FFFFFF;
    public static int TEXT = 0xFFEDF1FA;
    public static int TEXT_DIM = 0xFF8D97B0;
    public static int TEXT_FAINT = 0xFF5B6680;
    /** Hover/selection wash: white on dark themes, black on light ones (use with low alpha). */
    public static int HIGHLIGHT = 0xFFFFFFFF;
    /** Text drawn on top of the accent gradient. */
    public static int ON_ACCENT = 0xFF0A0E18;
    public static int SUCCESS = 0xFF34D399;
    public static int DANGER = 0xFFFF5470;
    public static int WARNING = 0xFFFFB547;

    private static final List<Preset> PRESETS = new ArrayList<Preset>();
    private static Preset current;

    /** A complete palette plus the background it looks best on. */
    public static final class Preset {
        public final String name;
        public final boolean light;
        public final int accentA, accentB;
        public final Backgrounds.Style background;
        public final int backdrop, panel, panelLight, surface, surfaceHover, surfaceActive;
        public final int border, borderStrong, text, textDim, textFaint;

        Preset(String name, boolean light, int accentA, int accentB, Backgrounds.Style background,
               int backdrop, int panel, int panelLight, int surface, int surfaceHover, int surfaceActive,
               int border, int borderStrong, int text, int textDim, int textFaint) {
            this.name = name;
            this.light = light;
            this.accentA = accentA;
            this.accentB = accentB;
            this.background = background;
            this.backdrop = backdrop;
            this.panel = panel;
            this.panelLight = panelLight;
            this.surface = surface;
            this.surfaceHover = surfaceHover;
            this.surfaceActive = surfaceActive;
            this.border = border;
            this.borderStrong = borderStrong;
            this.text = text;
            this.textDim = textDim;
            this.textFaint = textFaint;
        }
    }

    static {
        // Drag Client themes: true black glass with one accent colour each.
        add(new Preset("White", false, 0xFFFFFFFF, 0xFF9AA0AA, Backgrounds.Style.MINIMAL,
                0xB3000000, 0xF0000000, 0xFF0A0A0A, 0xFF121212, 0xFF1A1A1A, 0xFF242424,
                0x1FFFFFFF, 0x3DFFFFFF, 0xFFFFFFFF, 0xFFA3A3A3, 0xFF6B6B6B));
        add(new Preset("Silver", false, 0xFFC9CED6, 0xFF7C828C, Backgrounds.Style.MINIMAL,
                0xB3000000, 0xF0000000, 0xFF0A0A0A, 0xFF121212, 0xFF1A1A1A, 0xFF242424,
                0x1FC9CED6, 0x3DC9CED6, 0xFFFFFFFF, 0xFFA3A3A3, 0xFF6B6B6B));
        add(new Preset("Crimson", false, 0xFFFF3B4E, 0xFF9E1B2A, Backgrounds.Style.MINIMAL,
                0xB3000000, 0xF0000000, 0xFF0A0A0A, 0xFF121212, 0xFF1A1A1A, 0xFF242424,
                0x1FFF3B4E, 0x3DFF3B4E, 0xFFFFFFFF, 0xFFA3A3A3, 0xFF6B6B6B));
        add(new Preset("Ember", false, 0xFFFF8A3D, 0xFFB34A12, Backgrounds.Style.MINIMAL,
                0xB3000000, 0xF0000000, 0xFF0A0A0A, 0xFF121212, 0xFF1A1A1A, 0xFF242424,
                0x1FFF8A3D, 0x3DFF8A3D, 0xFFFFFFFF, 0xFFA3A3A3, 0xFF6B6B6B));
        add(new Preset("Lime", false, 0xFFB6F23C, 0xFF6E9E1F, Backgrounds.Style.MINIMAL,
                0xB3000000, 0xF0000000, 0xFF0A0A0A, 0xFF121212, 0xFF1A1A1A, 0xFF242424,
                0x1FB6F23C, 0x3DB6F23C, 0xFFFFFFFF, 0xFFA3A3A3, 0xFF6B6B6B));
        add(new Preset("Ice", false, 0xFF7DD3FC, 0xFF2D7CFF, Backgrounds.Style.MINIMAL,
                0xB3000000, 0xF0000000, 0xFF0A0A0A, 0xFF121212, 0xFF1A1A1A, 0xFF242424,
                0x1F7DD3FC, 0x3D7DD3FC, 0xFFFFFFFF, 0xFFA3A3A3, 0xFF6B6B6B));
        add(new Preset("Violet", false, 0xFFA78BFA, 0xFF6D4AE0, Backgrounds.Style.MINIMAL,
                0xB3000000, 0xF0000000, 0xFF0A0A0A, 0xFF121212, 0xFF1A1A1A, 0xFF242424,
                0x1FA78BFA, 0x3DA78BFA, 0xFFFFFFFF, 0xFFA3A3A3, 0xFF6B6B6B));
        current = PRESETS.get(0);
    }

    private Theme() {}

    private static void add(Preset p) { PRESETS.add(p); }

    public static List<Preset> presets() { return Collections.unmodifiableList(PRESETS); }

    public static String[] presetNames() {
        String[] out = new String[PRESETS.size()];
        for (int i = 0; i < out.length; i++) out[i] = PRESETS.get(i).name;
        return out;
    }

    public static Preset preset(String name) {
        for (Preset p : PRESETS) if (p.name.equalsIgnoreCase(name)) return p;
        return PRESETS.get(0);
    }

    public static Preset current() { return current; }

    /** Switches every palette colour (accents are applied separately by the Client module). */
    public static void apply(Preset p) {
        current = p;
        light = p.light;
        BACKDROP = p.backdrop;
        PANEL = p.panel;
        PANEL_LIGHT = p.panelLight;
        SURFACE = p.surface;
        SURFACE_HOVER = p.surfaceHover;
        SURFACE_ACTIVE = p.surfaceActive;
        BORDER = p.border;
        BORDER_STRONG = p.borderStrong;
        TEXT = p.text;
        TEXT_DIM = p.textDim;
        TEXT_FAINT = p.textFaint;
        HIGHLIGHT = p.light ? 0xFF000000 : 0xFFFFFFFF;
        ON_ACCENT = p.light ? 0xFFFFFFFF : 0xFF0A0E18;
    }

    /** Accent gradient sample at t (0..1), gently animated when enabled. */
    public static int accent(float t) {
        if (animatedAccent) {
            t = t + (float) (Math.sin(Time.seconds() * 0.8) * 0.25);
        }
        t = Math.max(0f, Math.min(1f, t));
        return Colors.lerp(accentA, accentB, t);
    }

    public static int accent() { return accent(0f); }

    public static int panel() { return Colors.fade(PANEL, uiOpacity); }

    /** Hover wash of the given strength (0..255 alpha). */
    public static int highlight(int alpha) { return Colors.withAlpha(HIGHLIGHT, alpha); }
}
