package dev.dragclient.core.discord;

import dev.dragclient.core.json.Json;

import org.junit.Test;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

/** The settings and the live game state map to exactly one card. */
public class PresenceBuilderTest {
    private static final long START = 1700000000L;

    private static PresenceBuilder.Options options() {
        PresenceBuilder.Options o = new PresenceBuilder.Options();
        o.version = "1.8.9";
        o.startEpochSeconds = START;
        return o;
    }

    private static Map<String, Object> activity(Presence presence) {
        return Json.obj(Json.obj(Json.parseObject(presence.toSetActivity(1L, "nonce")), "args"), "activity");
    }

    private static String json(Presence presence) {
        return presence.toSetActivity(1L, "nonce");
    }

    @Test
    public void menuState() {
        Map<String, Object> a = activity(PresenceBuilder.build(options(), false, null, null));
        assertEquals("Playing 1.8.9", a.get("details"));
        assertEquals("In menu", a.get("state"));
        assertEquals(START, ((Number) Json.obj(a, "timestamps").get("start")).longValue());
    }

    @Test
    public void singleplayerIsNeverAServer() {
        Map<String, Object> a = activity(PresenceBuilder.build(options(), true, null, null));
        assertEquals("Singleplayer", a.get("state"));
    }

    @Test
    public void multiplayerWithTheServerHidden() {
        Map<String, Object> a = activity(PresenceBuilder.build(options(), true, "mc.hypixel.net", null));
        assertEquals("Multiplayer", a.get("state"));
        assertFalse(json(PresenceBuilder.build(options(), true, "mc.hypixel.net", null)).contains("hypixel"));
    }

    @Test
    public void serverCanShowNameAddressOrStayHidden() {
        PresenceBuilder.Options o = options();
        o.showServer = true;
        assertEquals("Playing on Hypixel",
                activity(PresenceBuilder.build(o, true, "MC.Hypixel.net:25565", null)).get("state"));

        o.serverDisplay = "Server Address";
        assertEquals("Playing on mc.hypixel.net",
                activity(PresenceBuilder.build(o, true, "MC.Hypixel.net:25565", null)).get("state"));

        o.serverDisplay = "Hidden";
        assertEquals("Multiplayer",
                activity(PresenceBuilder.build(o, true, "mc.hypixel.net", null)).get("state"));
    }

    @Test
    public void privateAndBlockedServersAreAlwaysHidden() {
        PresenceBuilder.Options o = options();
        o.showServer = true;
        o.serverDisplay = "Server Address";

        for (String host : Arrays.asList("localhost", "127.0.0.1", "192.168.1.5", "10.0.0.2",
                "172.20.0.1", "my.world.lan", "[fe80::1]")) {
            Presence p = PresenceBuilder.build(o, true, host, null);
            assertEquals(host, "Multiplayer", activity(p).get("state"));
            assertFalse(host, json(p).contains("127.0.0.1"));
            assertFalse(host, json(p).contains("192.168"));
            assertFalse(host, json(p).contains("localhost"));
        }

        o.blockedServers = Collections.singleton("example.net");
        assertEquals("Multiplayer",
                activity(PresenceBuilder.build(o, true, "play.example.net", null)).get("state"));
    }

    @Test
    public void gameModeComesFromAParserAndFallsBackSilently() {
        PresenceBuilder.Options o = options();
        o.showGameMode = true;
        o.parsers = Collections.<GameModeParser>singletonList(new GameModeParser() {
            @Override
            public String parse(String host, List<String> sidebar) {
                return "SkyWars";
            }
        });
        assertEquals("SkyWars", activity(PresenceBuilder.build(o, true, "mc.hypixel.net", null)).get("details"));

        o.parsers = Collections.<GameModeParser>singletonList(new GameModeParser() {
            @Override
            public String parse(String host, List<String> sidebar) {
                throw new IllegalStateException("broken parser");
            }
        });
        assertEquals("Playing 1.8.9", activity(PresenceBuilder.build(o, true, "mc.hypixel.net", null)).get("details"));

        o.showGameMode = false;
        o.parsers = Collections.<GameModeParser>singletonList(new GameModeParser() {
            @Override
            public String parse(String host, List<String> sidebar) {
                return "SkyWars";
            }
        });
        assertEquals("Playing 1.8.9", activity(PresenceBuilder.build(o, true, "mc.hypixel.net", null)).get("details"));
    }

    @Test
    public void modeIsNotParsedForPrivateHosts() {
        PresenceBuilder.Options o = options();
        o.showGameMode = true;
        o.parsers = Collections.<GameModeParser>singletonList(new GameModeParser() {
            @Override
            public String parse(String host, List<String> sidebar) {
                return "Bedwars";
            }
        });
        assertEquals("Playing 1.8.9",
                activity(PresenceBuilder.build(o, true, "192.168.1.5", null)).get("details"));
    }

    @Test
    public void versionTimeStateAndCustomTextCanBeTurnedOff() {
        PresenceBuilder.Options o = options();
        o.showVersion = false;
        o.showElapsed = false;
        o.showState = false;
        Map<String, Object> a = activity(PresenceBuilder.build(o, true, null, null));
        assertEquals("Drag Client", a.get("details"));
        assertNull(a.get("state"));
        assertNull(a.get("timestamps"));

        o.customStatus = "hello";
        assertEquals("hello", activity(PresenceBuilder.build(o, true, null, null)).get("details"));

        o.showVersion = true;
        assertEquals("Playing 1.8.9 \u00b7 hello",
                activity(PresenceBuilder.build(o, true, null, null)).get("details"));
    }

    @Test
    public void playerCountIsClampedAndOptional() {
        PresenceBuilder.Options o = options();
        o.showPlayerCount = true;
        o.playerCount = 1234;
        o.maxPlayers = 20000;
        List<?> size = (List<?>) Json.obj(activity(PresenceBuilder.build(o, true, null, null)), "party").get("size");
        assertEquals(1234, ((Number) size.get(0)).intValue());
        assertEquals(20000, ((Number) size.get(1)).intValue());

        o.playerCount = 30000;
        size = (List<?>) Json.obj(activity(PresenceBuilder.build(o, true, null, null)), "party").get("size");
        assertEquals(20000, ((Number) size.get(0)).intValue());

        o.showPlayerCount = false;
        assertNull(activity(PresenceBuilder.build(o, true, null, null)).get("party"));
    }

    @Test
    public void bedwarsSidebarIsRecognisedOnlyOnHypixel() {
        HypixelBedwars parser = new HypixelBedwars();
        assertEquals("Bedwars", parser.parse("mc.hypixel.net",
                Arrays.asList("\u00a77  BED WARS", "\u00a7aKills: 1")));
        assertEquals("Bedwars", parser.parse("hypixel.net", Collections.singletonList("\u00a7lBEDWARS")));
        assertNull(parser.parse("example.net", Collections.singletonList("BED WARS")));
        assertNull(parser.parse("mc.hypixel.net", Collections.emptyList()));
        assertNull(parser.parse("mc.hypixel.net", Collections.singletonList("SKY WARS")));
        assertEquals("BED WARS", HypixelBedwars.strip("\u00a77  BED\u00a7f WARS "));
    }
}
