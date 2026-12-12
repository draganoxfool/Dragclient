package dev.dragclient.core.modules.client;

import dev.dragclient.core.font.Fonts;
import dev.dragclient.core.module.Category;
import dev.dragclient.core.module.Module;
import dev.dragclient.core.render.Theme;
import dev.dragclient.core.render.gpu.Backgrounds;
import dev.dragclient.core.render.gpu.GpuDraw;
import dev.dragclient.core.setting.BoolSetting;
import dev.dragclient.core.setting.ColorSetting;
import dev.dragclient.core.setting.KeySetting;
import dev.dragclient.core.setting.ModeSetting;
import dev.dragclient.core.setting.NumberSetting;
import dev.dragclient.core.setting.TextSetting;
import dev.dragclient.core.util.Keys;

/** Global client preferences (always on). */
public final class ClientSettings extends Module {
    public final KeySetting menuKey = add(new KeySetting("Menu Key", Keys.RIGHT_SHIFT));
    public final ModeSetting theme = add(new ModeSetting("Theme", "Aurora", Theme.presetNames())
            .describe("Colours for every menu; also sets the accents below"));
    public final ModeSetting menuBackground = add(new ModeSetting("Menu Background", THEME_DEFAULT, backgroundModes())
            .describe("Animated shader behind the main menu and launcher"));
    public final BoolSetting glassPanels = add(new BoolSetting("Glass Panels", true)
            .describe("Frosted glass that blurs whatever is behind menus"));
    public final NumberSetting glassBlur = add(new NumberSetting("Glass Blur", 60, 0, 100, 5).suffix("%")
            .visibleWhen(glassPanels::on));
    public final BoolSetting shaderUi = add(new BoolSetting("Shader Rendering", true)
            .describe("Draw the UI with GPU shaders; turn off if menus look broken"));
    public final ColorSetting accentA = add(new ColorSetting("Accent Primary", 0xFF2DE2C1, false));
    public final ColorSetting accentB = add(new ColorSetting("Accent Secondary", 0xFF8A5CFF, false));
    public final BoolSetting animatedAccent = add(new BoolSetting("Animated Accent", true));
    public final NumberSetting uiOpacity = add(new NumberSetting("Menu Opacity", 92, 50, 100, 1).suffix("%"));
    public final ModeSetting uiFont = add(new ModeSetting("Interface Font", "Segoe UI",
            "Segoe UI", "Inter", "Arial", "Verdana", "Tahoma", "Trebuchet MS", "Calibri", "SansSerif"));
    public final BoolSetting customMainMenu = add(new BoolSetting("Custom Main Menu", true));
    public final ModeSetting mainMenuLayout = add(new ModeSetting("Main Menu Layout", "Centered", "Centered", "Showcase")
            .describe("Showcase: buttons on the left, the current cosmetic drop on the right"));
    public final ModeSetting showcaseSpotlight = add(new ModeSetting("Showcase Spotlight", "New Drops", "New Drops", "Your Skin")
            .describe("What the Showcase title screen shows on the right"));
    public final ModeSetting menuLayout = add(new ModeSetting("Mod Menu Layout", "Sidebar", "Sidebar", "Tabs", "Compact")
            .describe("Sidebar: categories down the side. Tabs: big tiles and favourites. Compact: a list"));
    /** Mod names marked with a heart in the Tabs layout (comma-separated; not shown as a setting). */
    public final TextSetting favouriteMods = add(new TextSetting("Favourite Mods", "", 4096).visibleWhen(() -> false));
    public final BoolSetting hudSnapping = add(new BoolSetting("HUD Snapping", true));
    public final BoolSetting showBadges = add(new BoolSetting("Client User Badges", true)
            .describe("Show the Drag Client icon next to other Drag Client users"));
    public final BoolSetting notifications = add(new BoolSetting("Notifications", true));
    public final BoolSetting windowTitle = add(new BoolSetting("Branded Window Title", true));

    private static final String THEME_DEFAULT = "Theme Default";

    private static String[] backgroundModes() {
        java.util.List<String> l = new java.util.ArrayList<String>();
        l.add(THEME_DEFAULT);
        l.addAll(Backgrounds.names());
        return l.toArray(new String[0]);
    }

    public ClientSettings() {
        super("Client", "Drag Client's global settings: theme, menu key and notifications.", Category.CLIENT);
        Runnable apply = this::apply;
        theme.onChange(() -> {
            // A new theme brings its own accents; they stay editable afterwards.
            Theme.Preset p = Theme.preset(theme.get());
            accentA.set(p.accentA);
            accentB.set(p.accentB);
            apply();
        });
        menuBackground.onChange(apply);
        glassPanels.onChange(apply);
        glassBlur.onChange(apply);
        shaderUi.onChange(apply);
        accentA.onChange(apply);
        accentB.onChange(apply);
        animatedAccent.onChange(apply);
        uiOpacity.onChange(apply);
        uiFont.onChange(apply);
    }

    @Override
    public boolean toggleable() { return false; }

    @Override
    public boolean bindable() { return false; }

    public void apply() {
        Theme.Preset preset = Theme.preset(theme.get());
        Theme.apply(preset);
        Backgrounds.Style bg = Backgrounds.byName(menuBackground.get());
        Theme.background = bg != null ? bg : preset.background;
        Theme.glass = glassPanels.on();
        Theme.blur = 2f + glassBlur.f() / 100f * 3f;
        GpuDraw.setEnabled(shaderUi.on());
        Theme.accentA = accentA.get();
        Theme.accentB = accentB.get();
        Theme.animatedAccent = animatedAccent.on();
        Theme.uiOpacity = uiOpacity.f() / 100f;
        Fonts.setFamily(uiFont.get());
    }
}
