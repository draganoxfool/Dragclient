package dev.dragclient.core.discord;

import java.util.List;
import java.util.Map;
import java.util.Set;

/** Turns the live game state and the user's settings into one Discord activity. */
public final class PresenceBuilder {
    private PresenceBuilder() {}

    public static final class Options {
        public boolean showVersion = true;
        public boolean showState = true;
        public boolean showElapsed = true;
        public boolean showServer;
        public boolean showGameMode;
        public boolean showPlayerCount;
        public String serverDisplay = "Server Name";
        public String customStatus = "";
        public String version = "1.8.9";
        public long startEpochSeconds;
        public int playerCount = -1;
        public int maxPlayers = -1;
        public Map<String, String> serverNames = ServerNames.builtIn();
        public Set<String> blockedServers = java.util.Collections.emptySet();
        public List<GameModeParser> parsers = java.util.Collections.<GameModeParser>singletonList(new HypixelBedwars());
    }

    public static Presence build(Options options, boolean inWorld, String rawAddress, List<String> sidebar) {
        String host = ServerNames.normalize(rawAddress);
        boolean menu = !inWorld;
        boolean singleplayer = inWorld && host == null;
        boolean hidden = !options.showServer || "Hidden".equalsIgnoreCase(options.serverDisplay);
        boolean privateHost = host != null && ServerNames.isPrivate(host);
        boolean blockedHost = host != null && ServerNames.blocked(host, options.blockedServers);
        boolean showAddress = "Server Address".equalsIgnoreCase(options.serverDisplay);

        String mode = null;
        if (options.showGameMode && !menu && !singleplayer && !privateHost && !blockedHost) {
            for (GameModeParser parser : options.parsers) {
                try {
                    mode = parser.parse(host, sidebar);
                } catch (Throwable ignored) {
                    mode = null;
                }
                if (mode != null) break;
            }
        }

        String state;
        if (menu) {
            state = options.showState ? "In menu" : null;
        } else if (singleplayer) {
            state = options.showState ? "Singleplayer" : null;
        } else if (hidden || privateHost || blockedHost) {
            state = options.showState ? "Multiplayer" : null;
        } else {
            String shown = showAddress ? host : ServerNames.friendly(options.serverNames, host);
            if (shown == null) {
                state = options.showState ? "Multiplayer" : null;
            } else {
                state = "Playing on " + shown;
            }
        }

        String custom = options.customStatus == null ? "" : options.customStatus.trim();
        String details;
        if (mode != null) {
            details = mode;
        } else if (options.showVersion) {
            details = "Playing " + options.version;
        } else if (!custom.isEmpty()) {
            details = custom;
            custom = "";
        } else {
            // The Discord application name already fills the first card line.
            details = null;
        }
        if (!custom.isEmpty() && details != null) {
            details = details + " \u00b7 " + custom;
            if (details.length() > 128) details = details.substring(0, 128).trim();
        }

        int partyCurrent = -1;
        int partyMax = -1;
        if (options.showPlayerCount && options.playerCount > 0 && options.maxPlayers > 0) {
            partyMax = options.maxPlayers;
            partyCurrent = Math.min(options.playerCount, partyMax);
        }

        return new Presence(details, state, DiscordConfig.LARGE_IMAGE,
                DiscordConfig.smallImageFor(options.version), options.version,
                options.showElapsed ? options.startEpochSeconds : 0L, partyCurrent, partyMax);
    }
}
