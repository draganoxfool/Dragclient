package dev.dragclient.core;

import dev.dragclient.core.config.ConfigManager;
import dev.dragclient.core.json.Json;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Map;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

public class ConfigManagerTest {
    @Rule
    public TemporaryFolder tmp = new TemporaryFolder();

    @Test
    public void profileWriteAndReadRoundTrips() throws Exception {
        File profile = new File(tmp.getRoot(), "profiles/default.json");
        ConfigManager.write(profile,
                "{\"version\":1,\"modules\":{\"fps\":{\"enabled\":true},\"zoom\":{\"enabled\":false}}}");

        Map<String, Object> data = ConfigManager.readJson(profile);
        assertNotNull(data);
        assertEquals(1, Json.num(data, "version", 0), 0.0001);
        Map<String, Object> modules = Json.obj(data, "modules");
        assertNotNull(modules);
        assertTrue(Json.bool(Json.obj(modules, "fps"), "enabled", false));
        assertFalse(Json.bool(Json.obj(modules, "zoom"), "enabled", true));
    }

    @Test
    public void writeReplacesAtomicallyAndLeavesNoTempFile() throws Exception {
        File config = new File(tmp.getRoot(), "client.json");
        ConfigManager.write(config, "{\"profile\":\"first\"}");
        ConfigManager.write(config, "{\"profile\":\"second\"}");

        Map<String, Object> data = ConfigManager.readJson(config);
        assertNotNull(data);
        assertEquals("second", Json.str(data, "profile", ""));
        assertEquals(0, tmp.getRoot().listFiles((dir, name) -> name.endsWith(".tmp")).length);
        assertFalse(new File(tmp.getRoot(), "client.json.tmp").exists());
    }

    @Test
    public void corruptConfigIsMovedAsideNotDeleted() throws Exception {
        File config = new File(tmp.getRoot(), "client.json");
        Files.write(config.toPath(), "{ not valid json".getBytes(StandardCharsets.UTF_8));

        assertNull(ConfigManager.readJson(config));
        assertFalse(config.exists());
        File broken = new File(tmp.getRoot(), "client.json.broken");
        assertTrue(broken.isFile());
        assertEquals("{ not valid json", new String(Files.readAllBytes(broken.toPath()), StandardCharsets.UTF_8));
    }

    @Test
    public void dataDirPropertyOverridesTheGameFolder() throws Exception {
        File override = tmp.newFolder("shared-data");
        File gameDir = tmp.newFolder("game");
        String old = System.getProperty("dragclient.dataDir");
        System.setProperty("dragclient.dataDir", override.getAbsolutePath());
        try {
            ConfigManager manager = new ConfigManager(gameDir);
            assertEquals(override.getAbsolutePath(), manager.dir().getAbsolutePath());
            assertTrue(new File(override, "profiles").isDirectory());
            assertEquals("default", manager.activeProfile());
        } finally {
            if (old == null) System.clearProperty("dragclient.dataDir");
            else System.setProperty("dragclient.dataDir", old);
        }
    }

    @Test
    public void missingFileReadsAsNull() throws Exception {
        assertNull(ConfigManager.readJson(new File(tmp.getRoot(), "does-not-exist.json")));
    }
}
