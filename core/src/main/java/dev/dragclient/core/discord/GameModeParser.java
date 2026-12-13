package dev.dragclient.core.discord;

import java.util.List;

/** Reads a game mode from the sidebar. Parsers are independent so more servers can be added. */
public interface GameModeParser {
    /**
     * @param host    normalised multiplayer host, never private or blocked
     * @param sidebar sidebar lines, top to bottom
     * @return a short mode name, or null when this parser does not recognise the layout
     */
    String parse(String host, List<String> sidebar);
}
