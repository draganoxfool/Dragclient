package dev.dragclient.core.modules.social;

import dev.dragclient.core.DragClient;
import dev.dragclient.core.api.GameState;
import dev.dragclient.core.discord.DiscordConfig;
import dev.dragclient.core.discord.DiscordRpc;
import dev.dragclient.core.discord.DiscordServerConfig;
import dev.dragclient.core.discord.Presence;
import dev.dragclient.core.discord.PresenceBuilder;
import dev.dragclient.core.discord.ServerNames;
import dev.dragclient.core.event.Events;
import dev.dragclient.core.module.Category;
import dev.dragclient.core.module.Module;
import dev.dragclient.core.setting.BoolSetting;
import dev.dragclient.core.setting.ModeSetting;
import dev.dragclient.core.setting.TextSetting;
import dev.dragclient.core.util.Log;
import dev.dragclient.core.util.Time;

import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Opt-in Discord Rich Presence over the desktop app's local IPC socket.
 *
 * <p>Only the values listed in the settings are sent. No bot, token, HTTP request or server of
 * ours is involved.</p>
 */
public final class DiscordRichPresence extends Module {
    private static final long REFRESH_MS = 1000L;
    private static final long CONFIG_CHECK_MS = 10000L;

    public final BoolSetting showVersion = add(new BoolSetting("Show Game Version", true)
            .describe("Plays 1.8.9 / 1.21.4 in the first line."));
    public final BoolSetting showState = add(new BoolSetting("Show State", true)
            .describe("In menu, Singleplayer or Multiplayer."));
    public final BoolSetting showElapsed = add(new BoolSetting("Show Elapsed Time", true)
            .describe("Time since the game was launched."));
    public final BoolSetting showServer = add(new BoolSetting("Show Server", false)
            .describe("Off: just Multiplayer. On: the server name or address you choose below."));
    public final ModeSetting serverDisplay = add(new ModeSetting("Server Display", "Server Name",
            "Server Name", "Server Address", "Hidden")
            .visibleWhen(showServer::on)
            .describe("Name uses discord-servers.json; Address shows the raw host (never localhost or LAN)."));
    public final BoolSetting showGameMode = add(new BoolSetting("Show Game Mode", false)
            .describe("Shows the mode when the scoreboard can be read, e.g. Bedwars on Hypixel. Falls back silently."));
    public final BoolSetting showPlayerCount = add(new BoolSetting("Show Player Count", false)
            .describe("Uses the tab-list count and the server's player limit when both are available."));
    public final TextSetting customStatus = add(new TextSetting("Custom Status", "", 64)
            .describe("Optional extra text, appended to the first line. Empty by default."));
    public final TextSetting blockedServers = add(new TextSetting("Blocked Servers", "", 512)
            .describe("Comma-separated hosts that never appear. Localhost, LAN and private IPs are always hidden."));
    public final TextSetting applicationId = add(new TextSetting("Application ID", DiscordConfig.APPLICATION_ID, 20)
            .describe("Advanced: the Discord application behind the card. The default is Drag Client's."));
    public final TextSetting ipcPath = add(new TextSetting("IPC Path Override", "", 512)
            .describe("Advanced: full named-pipe/socket path. Use {n} for discord-ipc-0..9. Leave empty normally."));

    private final DiscordRpc rpc = new DiscordRpc();
    private final PresenceBuilder.Options options = new PresenceBuilder.Options();
    private DiscordServerConfig serverConfig;
    private boolean invalidApplicationId;
    private String lastWarnedId;
    private long lastRefresh;
    private long lastConfigCheck;

    public DiscordRichPresence() {
        super("Discord Rich Presence", "Show Drag Client on your Discord profile. Local IPC only: no bot, token or web request.", Category.SOCIAL);
        on(Events.Tick.class, e -> tick());
        on(Events.WorldJoin.class, e -> refresh(true));
        on(Events.WorldLeave.class, e -> refresh(true));

        Runnable update = () -> refresh(true);
        showVersion.onChange(update);
        showState.onChange(update);
        showElapsed.onChange(update);
        showServer.onChange(update);
        serverDisplay.onChange(update);
        showGameMode.onChange(update);
        showPlayerCount.onChange(update);
        customStatus.onChange(update);
        blockedServers.onChange(update);
        applicationId.onChange(this::applicationIdChanged);
        ipcPath.onChange(() -> {
            if (isEnabled() && !invalidApplicationId) {
                rpc.stop();
                rpc.start(applicationId.get().trim(), ipcPath.get());
                refresh(true);
            }
        });
    }

    @Override
    public void setEnabled(boolean on) {
        if (!on && invalidApplicationId) {
            invalidApplicationId = false;
            setBlocked(false, null);
        }
        super.setEnabled(on);
    }

    @Override
    protected void onEnable() {
        if (!acceptApplicationId(applicationId.get())) {
            setBlocked(true, "Invalid Discord Application ID");
            return;
        }
        DiscordServerConfig.ensureDefault(DragClient.get().config().dir());
        serverConfig = DiscordServerConfig.load(DragClient.get().config().dir(), null);
        lastConfigCheck = Time.millis();
        rpc.start(applicationId.get().trim(), ipcPath.get());
        refresh(true);
    }

    @Override
    protected void onDisable() {
        rpc.stop();
    }

    /** Called from shutdown so a clean exit clears the card. */
    public void shutdown() {
        rpc.stop();
    }

    private void applicationIdChanged() {
        if (!isEnabled() && !invalidApplicationId) return;
        rpc.stop();
        if (!acceptApplicationId(applicationId.get())) {
            setBlocked(true, "Invalid Discord Application ID");
            return;
        }
        if (isBlocked()) setBlocked(false, null);
        refresh(true);
    }

    /** Validates an id and warns once per distinct bad value, without spamming on each keypress. */
    private boolean acceptApplicationId(String id) {
        boolean valid = DiscordConfig.validApplicationId(id);
        invalidApplicationId = !valid;
        if (!valid && !id.equals(lastWarnedId)) {
            lastWarnedId = id;
            Log.warn("Discord Rich Presence is off: the Application ID must be 17-20 digits.");
        }
        return valid;
    }

    private void tick() {
        long now = Time.millis();
        if (now - lastRefresh < REFRESH_MS) return;
        refresh(false);
    }

    private void refresh(boolean force) {
        if (!isEnabled() || invalidApplicationId) return;
        long now = Time.millis();
        if (!force && now - lastRefresh < REFRESH_MS) return;
        lastRefresh = now;

        if (serverConfig == null || now - lastConfigCheck >= CONFIG_CHECK_MS) {
            serverConfig = DiscordServerConfig.load(DragClient.get().config().dir(), serverConfig);
            lastConfigCheck = now;
        }

        GameState game = game();
        options.showVersion = showVersion.on();
        options.showState = showState.on();
        options.showElapsed = showElapsed.on();
        options.showServer = showServer.on();
        options.showGameMode = showGameMode.on();
        options.showPlayerCount = showPlayerCount.on();
        options.serverDisplay = serverDisplay.get();
        options.customStatus = customStatus.get();
        options.version = platform().minecraftVersion();
        options.startEpochSeconds = DiscordConfig.startEpochSeconds();
        options.serverNames = serverConfig == null ? ServerNames.builtIn() : serverConfig.names;
        options.blockedServers = blockedHosts(serverConfig);
        options.playerCount = showPlayerCount.on() ? game.playerCount() : -1;
        options.maxPlayers = showPlayerCount.on() ? game.maxPlayers() : -1;

        List<String> sidebar = showGameMode.on() ? game.sidebarLines() : Collections.<String>emptyList();
        Presence presence = PresenceBuilder.build(options, game.inWorld(), game.serverAddress(), sidebar);
        rpc.update(presence);
    }

    private Set<String> blockedHosts(DiscordServerConfig config) {
        Set<String> blocked = new LinkedHashSet<String>();
        if (config != null) blocked.addAll(config.blocked);
        String text = blockedServers.get();
        if (text != null) {
            for (String part : text.split("[,;\\n]")) {
                String host = ServerNames.normalize(part);
                if (host != null) blocked.add(host);
            }
        }
        return blocked;
    }
}
