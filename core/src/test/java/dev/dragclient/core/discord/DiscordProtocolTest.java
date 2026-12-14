package dev.dragclient.core.discord;

import dev.dragclient.core.json.Json;

import org.junit.Test;

import java.nio.charset.StandardCharsets;
import java.util.Map;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

/** Wire format, application-id validation and the SET_ACTIVITY payload. */
public class DiscordProtocolTest {
    @Test
    public void framesAreLittleEndianOpcodeAndLength() {
        byte[] bytes = Frame.encode(Frame.FRAME, "{\"a\":1}");
        assertEquals(1, bytes[0]);
        assertEquals(0, bytes[1]);
        assertEquals(0, bytes[2]);
        assertEquals(0, bytes[3]);
        assertEquals(7, bytes[4]);
        assertEquals(0, bytes[5]);
        assertEquals(0, bytes[6]);
        assertEquals(0, bytes[7]);
        Frame.Header header = Frame.header(bytes);
        assertEquals(Frame.FRAME, header.opcode);
        assertEquals(7, header.length);
        assertEquals("{\"a\":1}", new String(bytes, 8, 7, StandardCharsets.UTF_8));
    }

    @Test
    public void applicationIdMustBe17To20Digits() {
        assertTrue(DiscordConfig.validApplicationId("1581612258440781967"));
        assertTrue(DiscordConfig.validApplicationId("12345678901234567"));
        assertTrue(DiscordConfig.validApplicationId("12345678901234567890"));
        assertTrue(DiscordConfig.validApplicationId(" 1581612258440781967 "));
        assertFalse(DiscordConfig.validApplicationId("1234567890123456"));
        assertFalse(DiscordConfig.validApplicationId("123456789012345678901"));
        assertFalse(DiscordConfig.validApplicationId("158161225844078196a"));
        assertFalse(DiscordConfig.validApplicationId(""));
        assertFalse(DiscordConfig.validApplicationId(null));
    }

    @Test
    public void setActivityContainsOnlyTheAllowedFields() {
        Presence presence = new Presence("Playing 1.8.9", "Playing on Hypixel", "drag_logo",
                "drag_v189", "1.8.9", 1700000000L, 1234, 20000);
        Map<String, Object> root = Json.parseObject(presence.toSetActivity(42L, "n1"));
        assertEquals("SET_ACTIVITY", root.get("cmd"));
        assertEquals("n1", root.get("nonce"));
        assertEquals(42.0, ((Number) args(root).get("pid")).doubleValue(), 0.0);

        Map<String, Object> activity = Json.obj(args(root), "activity");
        assertEquals("Playing 1.8.9", activity.get("details"));
        assertEquals("Playing on Hypixel", activity.get("state"));
        assertEquals(1700000000.0,
                ((Number) Json.obj(activity, "timestamps").get("start")).doubleValue(), 0.0);
        assertEquals("drag_logo", Json.obj(activity, "assets").get("large_image"));
        assertEquals("drag_v189", Json.obj(activity, "assets").get("small_image"));
        Object size = Json.obj(activity, "party").get("size");
        assertEquals(2, ((java.util.List<?>) size).size());

        // Nothing outside the documented fields is ever sent.
        assertEquals(5, activity.size());
    }

    @Test
    public void clearSendsNullActivity() {
        Map<String, Object> root = Json.parseObject(Presence.clear(42L, "n2"));
        assertEquals("SET_ACTIVITY", root.get("cmd"));
        assertNull(args(root).get("activity"));
    }

    @Test
    public void shortAndLongTextIsSanitised() {
        Presence tooShort = new Presence("x", "y", "", "", "", 0L, -1, -1);
        Map<String, Object> activity = Json.obj(Json.obj(Json.parseObject(tooShort.toSetActivity(1L, "n3")), "args"), "activity");
        assertNull(activity.get("details"));
        assertNull(activity.get("state"));
        assertNull(activity.get("timestamps"));
        assertNull(activity.get("assets"));
        assertNull(activity.get("party"));

        StringBuilder huge = new StringBuilder();
        for (int i = 0; i < 200; i++) huge.append('a');
        Presence longText = new Presence(huge.toString(), huge.toString(), null, null, null, 0L, -1, -1);
        Map<String, Object> trimmed = Json.obj(Json.obj(Json.parseObject(longText.toSetActivity(1L, "n4")), "args"), "activity");
        assertEquals(128, String.valueOf(trimmed.get("details")).length());
        assertEquals(128, String.valueOf(trimmed.get("state")).length());
    }

    private static Map<String, Object> args(Map<String, Object> root) {
        return Json.obj(root, "args");
    }
}
