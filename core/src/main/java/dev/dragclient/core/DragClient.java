package dev.dragclient.core;

import dev.dragclient.core.api.GuiRenderer;
import dev.dragclient.core.api.Platform;
import dev.dragclient.core.config.ConfigManager;
import dev.dragclient.core.cosmetic.CosmeticsManager;
import dev.dragclient.core.event.EventBus;
import dev.dragclient.core.event.Events;
import dev.dragclient.core.gui.Notifications;
import dev.dragclient.core.gui.UIScreen;
import dev.dragclient.core.gui.screen.HudEditorScreen;
import dev.dragclient.core.hud.HudManager;
import dev.dragclient.core.module.ModuleManager;
import dev.dragclient.core.modules.Modules;
import dev.dragclient.core.modules.client.ClientSettings;
import dev.dragclient.core.modules.hud.SpotifyHud;
import dev.dragclient.core.modules.social.DiscordRichPresence;
import dev.dragclient.core.net.ServerRules;
import dev.dragclient.core.render.Scissor;
import dev.dragclient.core.util.CpsTracker;
import dev.dragclient.core.util.Keys;
import dev.dragclient.core.util.Log;
import dev.dragclient.core.util.Scheduler;
import dev.dragclient.core.util.Time;
import dev.dragclient.core.waypoint.WaypointManager;

/**
 * The client. Platforms call {@link #init} once and then forward game hooks to the
 * {@code on*} methods below; everything else is version-independent.
 */
public final class DragClient {
    public static final String NAME = "Drag Client";
    public static final String VERSION = "1.26.10";
    /** Public source repository (shown on the welcome screen). */
    public static final String SOURCE_URL = "https://github.com/XonistReal/coolclient";

    private static DragClient instance;

    private final Platform platform;
    private final EventBus events = new EventBus();
    private final ModuleManager modules = new ModuleManager();
    private final HudManager hud = new HudManager();
    private final Notifications notifications = new Notifications();
    private final ServerRules serverRules = new ServerRules();
    private final CpsTracker leftCps = new CpsTracker();
    private final CpsTracker rightCps = new CpsTracker();
    private ConfigManager config;
    private CosmeticsManager cosmetics;
    private WaypointManager waypoints;
    private ClientSettings client;
    private GuiRenderer lastRenderer;
    private String server;
    private boolean inWorld;
    private long worldJoinTime;

    private DragClient(Platform platform) {
        this.platform = platform;
    }

    public static DragClient get() {
        return instance;
    }

    public static void init(Platform platform) {
        if (instance != null) return;
        long start = System.currentTimeMillis();
        instance = new DragClient(platform);
        instance.start();
        Log.info(NAME + " " + VERSION + " ready on Minecraft " + platform.minecraftVersion() + " ("
                + instance.modules.all().size() + " modules, " + (System.currentTimeMillis() - start) + " ms)");
    }

    private void start() {
        config = new ConfigManager(platform.gameDir());
        Modules.registerAll(modules);
        client = modules.get(ClientSettings.class);
        hud.collect();
        config.load();
        cosmetics = new CosmeticsManager(config.dir());
        cosmetics.load();
        waypoints = new WaypointManager(config.dir());
        waypoints.load();
        client.apply();
    }

    // ================================================================== accessors

    public Platform platform() { return platform; }

    public EventBus events() { return events; }

    public ModuleManager modules() { return modules; }

    public HudManager hud() { return hud; }

    public ConfigManager config() { return config; }

    public Notifications notifications() { return notifications; }

    public CosmeticsManager cosmetics() { return cosmetics; }

    public WaypointManager waypoints() { return waypoints; }

    public ClientSettings client() { return client; }

    public ServerRules serverRules() { return serverRules; }

    public CpsTracker leftCps() { return leftCps; }

    public CpsTracker rightCps() { return rightCps; }

    /** The renderer of the most recent frame (for text measuring outside of draw calls). */
    public GuiRenderer lastRenderer() { return lastRenderer; }

    public String server() { return server; }

    public boolean inWorld() { return inWorld; }

    public long worldJoinTime() { return worldJoinTime; }

    // ================================================================== platform hooks

    /** Start of every rendered frame. */
    public void onFrame() {
        Time.frame();
        SelfTest.frame();
    }

    /** End of every client tick. */
    public void onTick() {
        Scheduler.runMainTasks();
        events.post(Events.Tick.INSTANCE);
        config.tick();
        cosmetics.tick();
    }

    /** After the vanilla HUD has rendered. */
    public void onRenderHud(GuiRenderer r, float partialTicks) {
        lastRenderer = r;
        Scissor.reset(r);
        boolean editing = platform.currentScreen() instanceof HudEditorScreen;
        if (!platform.game().hudHidden() && !editing) {
            hud.render(r);
            events.post(new Events.RenderHud(r, partialTicks));
        }
        if (platform.currentScreen() == null) notifications.render(r);
    }

    /** Renders a core screen; called by the platform's screen wrapper. */
    public void renderScreen(UIScreen screen, GuiRenderer r, float mx, float my, float delta) {
        lastRenderer = r;
        Scissor.reset(r);
        try {
            screen.render(r, mx, my, delta);
        } catch (Throwable t) {
            Log.error("Screen " + screen.getClass().getSimpleName() + " crashed while rendering", t);
            Scissor.reset(r);
            platform.openScreen(null);
        }
        notifications.render(r);
    }

    /**
     * Key press/release while no screen is open. Returns true to swallow the key.
     */
    public boolean onKey(int key, boolean pressed) {
        Events.Key ev = events.post(new Events.Key(key, pressed));
        if (pressed) {
            if (client.menuKey.bound() && key == client.menuKey.key()) {
                openMenu();
                return true;
            }
            modules.onBindPressed(key);
        }
        return ev.isCancelled();
    }

    /** Mouse button in game (no screen). */
    public void onMouseButton(int button, boolean pressed) {
        if (pressed) {
            if (button == 0) leftCps.click();
            else if (button == 1) rightCps.click();
            modules.onBindPressed(Keys.mouse(button));
        }
        events.post(new Events.MouseButton(button, pressed));
    }

    /** Mouse wheel in game; returns true to cancel hotbar scrolling. */
    public boolean onScroll(double amount) {
        return events.post(new Events.Scroll(amount)).isCancelled();
    }

    public void onAttack(int targetId, String targetName, boolean isPlayer, double distance) {
        events.post(new Events.Attack(targetId, targetName, isPlayer, distance));
    }

    public void onSelfHurt() {
        events.post(Events.SelfHurt.INSTANCE);
    }

    public void onChat(String plain) {
        events.post(new Events.ChatReceived(plain));
    }

    public void onTotemPop(String name, boolean self) {
        events.post(new Events.TotemPop(name, self));
    }

    public void onPlayerDeath(String name) {
        events.post(new Events.PlayerDeath(name));
    }

    public void onWorldJoin(String serverAddress) {
        server = serverAddress;
        inWorld = true;
        worldJoinTime = Time.millis();
        serverRules.apply(serverAddress);
        waypoints.setContext(serverAddress, platform.game().dimension());
        events.post(new Events.WorldJoin(serverAddress));
        cosmetics.onWorldJoin();
    }

    public void onWorldLeave() {
        if (!inWorld) return;
        inWorld = false;
        server = null;
        serverRules.apply(null);
        events.post(Events.WorldLeave.INSTANCE);
    }

    public void onShutdown() {
        try {
            DiscordRichPresence discord = modules.get(DiscordRichPresence.class);
            if (discord != null) discord.shutdown();
            SpotifyHud spotify = modules.get(SpotifyHud.class);
            if (spotify != null) spotify.shutdown();
            config.saveNow();
            cosmetics.saveNow();
            waypoints.saveNow();
        } catch (Throwable t) {
            Log.error("Failed to save on shutdown", t);
        }
    }

    public void openMenu() {
        if (platform.anyScreenOpen()) return;
        platform.openScreen(new HudEditorScreen(null));
    }
}
