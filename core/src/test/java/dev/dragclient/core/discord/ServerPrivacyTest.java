package dev.dragclient.core.discord;

import org.junit.Test;

import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

/** Address normalisation and the privacy rules that always apply. */
public class ServerPrivacyTest {
    @Test
    public void normalisesHosts() {
        assertEquals("mc.hypixel.net", ServerNames.normalize(" MC.Hypixel.NET:25565 "));
        assertEquals("mc.hypixel.net", ServerNames.normalize("mc.hypixel.net."));
        assertEquals("mc.hypixel.net", ServerNames.normalize("minecraft://mc.hypixel.net"));
        assertEquals("mc.hypixel.net", ServerNames.normalize("mc.hypixel.net/?c=1"));
        assertEquals("2001:db8::1", ServerNames.normalize("[2001:DB8::1]:25565"));
        assertNull(ServerNames.normalize(""));
        assertNull(ServerNames.normalize("   "));
        assertNull(ServerNames.normalize(null));
    }

    @Test
    public void hidesLocalAndPrivateAddresses() {
        String[] hidden = {
                "localhost", "mc.localhost", "my.server.local", "box.lan", "nas.internal",
                "router.home.arpa", "0.0.0.0", "10.0.0.1", "10.255.255.254", "127.0.0.1",
                "127.9.9.9", "100.64.0.1", "100.127.255.255", "169.254.10.10",
                "172.16.0.1", "172.31.255.255", "192.168.0.1", "192.168.255.255",
                "::1", "0:0:0:0:0:0:0:1", "fe80::1", "fc00::1", "fd12:3456::1",
        };
        for (String host : hidden) assertTrue(host, ServerNames.isPrivate(host));

        String[] shown = {
                "hypixel.net", "mc.hypixel.net", "8.8.8.8", "172.32.0.1",
                "100.128.0.1", "192.169.0.1", "2001:db8::1",
        };
        for (String host : shown) assertFalse(host, ServerNames.isPrivate(host));
        assertTrue(ServerNames.isPrivate(null));
    }

    @Test
    public void blockListMatchesSubdomains() {
        Set<String> blocked = new LinkedHashSet<String>();
        blocked.add("example.net");
        assertTrue(ServerNames.blocked("example.net", blocked));
        assertTrue(ServerNames.blocked("play.example.net", blocked));
        assertFalse(ServerNames.blocked("example.net.evil.com", blocked));
        assertFalse(ServerNames.blocked("notexample.net", blocked));
    }

    @Test
    public void friendlyNamesPreferExactMatchesThenSuffixes() {
        Map<String, String> names = new LinkedHashMap<String, String>();
        names.put("hypixel.net", "Hypixel");
        names.put("play.example.net", "Example");
        assertEquals("Hypixel", ServerNames.friendly(names, "hypixel.net"));
        assertEquals("Hypixel", ServerNames.friendly(names, "mc.hypixel.net"));
        assertEquals("Example", ServerNames.friendly(names, "play.example.net"));
        assertEquals("Example", ServerNames.friendly(names, "eu.play.example.net"));
        assertNull(ServerNames.friendly(names, "unknown.net"));
        assertEquals("Hypixel", ServerNames.builtIn().get("mc.hypixel.net"));
    }
}
