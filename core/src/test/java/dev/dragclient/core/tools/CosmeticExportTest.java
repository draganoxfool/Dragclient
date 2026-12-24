package dev.dragclient.core.tools;

import dev.dragclient.core.cosmetic.Cosmetic;
import dev.dragclient.core.cosmetic.CosmeticCatalog;
import dev.dragclient.core.cosmetic.CosmeticType;
import dev.dragclient.core.cosmetic.Season;
import dev.dragclient.core.cosmetic.cape.CapeCosmetic;
import dev.dragclient.core.cosmetic.cape.CapeTextures;
import dev.dragclient.core.json.Json;
import org.junit.Test;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.stream.Stream;
import java.util.zip.GZIPInputStream;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

/** S2 checks: deterministic generation, decoders, quad/frame counts and size budget. */
public class CosmeticExportTest {
    private static final float SCALE = 64f;

    @Test
    public void exportIsDeterministic() throws Exception {
        Path a = Files.createTempDirectory("drag-cosmetics-a-");
        Path b = Files.createTempDirectory("drag-cosmetics-b-");
        try {
            int countA = CosmeticExporter.export(a, null);
            int countB = CosmeticExporter.export(b, null);
            assertTrue("export writes files", countA > 0);
            assertEquals(countA, countB);
            Map<String, String> hashesA = sha256ByRelativePath(a);
            Map<String, String> hashesB = sha256ByRelativePath(b);
            assertEquals("same file set", hashesA.keySet(), hashesB.keySet());
            for (String name : hashesA.keySet()) {
                assertEquals("hash of " + name, hashesA.get(name), hashesB.get(name));
            }
            assertEquals("export runs are byte-identical", hashesA, hashesB);
        } finally {
            deleteTree(a);
            deleteTree(b);
        }
    }

    @Test
    public void exportedMeshesDecodeAndFitBudget() throws Exception {
        Path out = Files.createTempDirectory("drag-cosmetics-decode-");
        try {
            CosmeticExporter.export(out, null);
            Path meshDir = out.resolve("meshes");
            List<Cosmetic> expected = new ArrayList<Cosmetic>();
            for (Cosmetic c : CosmeticCatalog.all()) {
                if (c.type != CosmeticType.CAPE) expected.add(c);
            }
            assertFalse("has mesh cosmetics", expected.isEmpty());

            Set<String> expectedNames = new TreeSet<String>();
            long total = 0;
            int staticCount = 0, animatedCount = 0;
            System.out.printf(Locale.ROOT, "%-20s %6s %6s %9s%n", "id", "quads", "frames", "bytes");

            for (Cosmetic c : expected) {
                String meshName = c.id + ".bin.gz";
                Path meshPath = meshDir.resolve(meshName);
                assertTrue("missing mesh " + meshName, Files.isRegularFile(meshPath));
                expectedNames.add(meshName);

                DecodedMesh mesh = decodeMesh(meshPath);
                assertEquals("magic of " + c.id, "DCM1", mesh.magic);
                assertEquals("animated flag of " + c.id, c.animated, (mesh.flags & 1) != 0);
                assertTrue("frameCount of " + c.id, mesh.frameCount >= 1);
                assertEquals("headroom of " + c.id, c.headroom(), mesh.headroom, 1e-6f);
                if (!c.animated) {
                    assertEquals("static frame count " + c.id, 1, mesh.frameCount);
                    assertEquals("static fps " + c.id, 0f, mesh.fps, 0f);
                    assertEquals("static loop mode " + c.id, 0, mesh.loopMode);
                } else {
                    assertTrue("animated fps " + c.id, mesh.fps > 0f);
                    assertTrue("animated frame count " + c.id, mesh.frameCount > 1);
                    assertTrue("loop mode " + c.id, mesh.loopMode == 0 || mesh.loopMode == 1);
                }

                List<DecodedFrame> frames = new ArrayList<DecodedFrame>();
                frames.add(mesh.frame0);
                Path animPath = meshDir.resolve(c.id + ".anim.bin.gz");
                if (c.animated) {
                    assertTrue("missing anim " + c.id, Files.isRegularFile(animPath));
                    expectedNames.add(c.id + ".anim.bin.gz");
                    DecodedAnim anim = decodeAnim(animPath);
                    assertEquals("anim magic of " + c.id, "DCA1", anim.magic);
                    frames.addAll(anim.frames);
                    animatedCount++;
                } else {
                    assertFalse("unexpected anim file for " + c.id, Files.exists(animPath));
                    staticCount++;
                }
                assertEquals("decoded frame count " + c.id, mesh.frameCount, frames.size());

                // Re-render each frame directly and compare every quad, vertex and colour.
                float minX = Float.POSITIVE_INFINITY, minY = Float.POSITIVE_INFINITY, minZ = Float.POSITIVE_INFINITY;
                float maxX = Float.NEGATIVE_INFINITY, maxY = Float.NEGATIVE_INFINITY, maxZ = Float.NEGATIVE_INFINITY;
                int maxQuads = 0;
                for (int i = 0; i < frames.size(); i++) {
                    float time = c.animated ? i / mesh.fps : 0f;
                    CosmeticExporter.Frame direct = CosmeticExporter.capture(c, time);
                    DecodedFrame decoded = frames.get(i);
                    assertFrameMatches(c.id + " frame " + i, direct, decoded);
                    maxQuads = Math.max(maxQuads, direct.quadCount);
                    minX = Math.min(minX, direct.minX);
                    minY = Math.min(minY, direct.minY);
                    minZ = Math.min(minZ, direct.minZ);
                    maxX = Math.max(maxX, direct.maxX);
                    maxY = Math.max(maxY, direct.maxY);
                    maxZ = Math.max(maxZ, direct.maxZ);
                }
                float[] expectedBounds = {minX, minY, minZ, maxX, maxY, maxZ};
                for (int b = 0; b < 6; b++) {
                    assertEquals("bounds[" + b + "] of " + c.id, expectedBounds[b], mesh.bounds[b], 0.001f);
                }

                long bytes = Files.size(meshPath);
                if (c.animated) bytes += Files.size(animPath);
                total += bytes;
                System.out.printf(Locale.ROOT, "%-20s %6d %6d %9d%n", c.id, maxQuads, frames.size(), bytes);
            }
            System.out.printf(Locale.ROOT, "TOTAL %d bytes (budget %d bytes)%n", total, CosmeticExporter.BUDGET_BYTES);
            assertTrue("total mesh bytes " + total + " exceed D2 budget " + CosmeticExporter.BUDGET_BYTES,
                    total <= CosmeticExporter.BUDGET_BYTES);

            try (Stream<Path> list = Files.list(meshDir)) {
                Set<String> actualNames = new TreeSet<String>();
                list.filter(Files::isRegularFile).forEach(p -> actualNames.add(p.getFileName().toString()));
                assertEquals("exactly the expected mesh files", expectedNames, actualNames);
            }
            assertEquals("all non-cape cosmetics exported", expected.size(), staticCount + animatedCount);
        } finally {
            deleteTree(out);
        }
    }

    @Test
    @SuppressWarnings("unchecked")
    public void exportedCapesAndCatalogAreValid() throws Exception {
        Path out = Files.createTempDirectory("drag-cosmetics-capes-");
        try {
            CosmeticExporter.export(out, null);
            Path catalogPath = out.resolve("catalog.json");
            assertTrue("catalog.json exists", Files.isRegularFile(catalogPath));
            Map<String, Object> root = Json.parseObject(
                    new String(Files.readAllBytes(catalogPath), StandardCharsets.UTF_8));
            assertEquals(1, ((Number) root.get("version")).intValue());
            assertTrue(root.get("generatedBy") instanceof String);
            assertFalse(((String) root.get("generatedBy")).isEmpty());
            List<Object> items = (List<Object>) root.get("items");
            assertNotNull(items);
            List<Cosmetic> expected = CosmeticCatalog.all();
            assertEquals("catalog items", expected.size(), items.size());

            Set<String> referenced = new TreeSet<String>();
            referenced.add("catalog.json");
            long capeBytes = 0;
            int capeCount = 0;
            for (int i = 0; i < expected.size(); i++) {
                Cosmetic c = expected.get(i);
                Map<String, Object> item = (Map<String, Object>) items.get(i);
                assertEquals("id", c.id, item.get("id"));
                assertEquals("name of " + c.id, c.name, item.get("name"));
                assertEquals("description of " + c.id, c.description, item.get("description"));
                assertEquals("type of " + c.id, c.type.name(), item.get("type"));
                assertEquals("category of " + c.id, c.type.displayName.toLowerCase(Locale.ROOT), item.get("category"));
                assertEquals("rarity of " + c.id, c.rarity.name(), item.get("rarity"));
                assertEquals("rarity name of " + c.id, c.rarity.displayName, item.get("rarityName"));
                assertEquals("rarity colour of " + c.id, hex(c.rarity.color), item.get("rarityColor"));
                assertEquals("unlock of " + c.id, c.unlock.name(), item.get("unlock"));
                assertEquals("default colour of " + c.id, hex(c.defaultColor), item.get("defaultColor"));
                assertEquals("tintable of " + c.id, c.tintable, item.get("tintable"));
                assertEquals("animated of " + c.id, c.animated, item.get("animated"));

                Season season = c.season();
                if (season == null) {
                    assertNull("season of " + c.id, item.get("season"));
                } else {
                    Map<String, Object> sm = (Map<String, Object>) item.get("season");
                    assertNotNull("season of " + c.id, sm);
                    assertEquals("season id of " + c.id, season.id, sm.get("id"));
                    assertEquals("season name of " + c.id, season.displayName, sm.get("name"));
                    assertEquals("season colour of " + c.id, hex(season.color), sm.get("color"));
                    assertEquals("season from of " + c.id, season.fromKey(), sm.get("from"));
                    assertEquals("season to of " + c.id, season.toKey(), sm.get("to"));
                }

                if (c.type == CosmeticType.CAPE) {
                    assertFalse("mesh on cape " + c.id, item.containsKey("mesh"));
                    assertFalse("anim on cape " + c.id, item.containsKey("anim"));
                    Map<String, Object> cape = (Map<String, Object>) item.get("cape");
                    assertNotNull("cape block of " + c.id, cape);
                    Map<String, Object> strip = (Map<String, Object>) cape.get("strip");
                    Map<String, Object> face = (Map<String, Object>) cape.get("face");
                    assertNotNull(strip);
                    assertNotNull(face);
                    assertEquals("strip width", 88, ((Number) strip.get("width")).intValue());
                    assertEquals("strip frame height", 68, ((Number) strip.get("height")).intValue());
                    int frames = ((Number) strip.get("frames")).intValue();
                    double fps = ((Number) strip.get("fps")).doubleValue();
                    assertTrue("cape frames", frames >= 2);
                    assertTrue("cape fps", fps > 0);
                    if (!c.animated) assertEquals("still cape frames", 1, frames);

                    byte[] stripBytes = verifyFile(out, referenced, strip);
                    BufferedImage stripImg = ImageIO.read(new ByteArrayInputStream(stripBytes));
                    assertNotNull("strip PNG decodes for " + c.id, stripImg);
                    assertEquals("strip PNG width " + c.id, 88, stripImg.getWidth());
                    assertEquals("strip PNG height " + c.id, 68 * frames, stripImg.getHeight());
                    assertStripFramesMatch(c, stripImg, frames, (float) fps);

                    assertEquals("face width", 80, ((Number) face.get("width")).intValue());
                    assertEquals("face height", 128, ((Number) face.get("height")).intValue());
                    byte[] faceBytes = verifyFile(out, referenced, face);
                    BufferedImage faceImg = ImageIO.read(new ByteArrayInputStream(faceBytes));
                    assertNotNull("face PNG decodes for " + c.id, faceImg);
                    assertEquals("face PNG width " + c.id, 80, faceImg.getWidth());
                    assertEquals("face PNG height " + c.id, 128, faceImg.getHeight());
                    assertFaceMatches((CapeCosmetic) c, faceImg);

                    capeBytes += stripBytes.length + faceBytes.length;
                    capeCount++;
                } else {
                    assertFalse("cape on mesh " + c.id, item.containsKey("cape"));
                    Map<String, Object> mesh = (Map<String, Object>) item.get("mesh");
                    assertNotNull("mesh block of " + c.id, mesh);
                    assertEquals("meshes/" + c.id + ".bin.gz", mesh.get("path"));
                    verifyFile(out, referenced, mesh);
                    Map<String, Object> anim = (Map<String, Object>) item.get("anim");
                    if (c.animated) {
                        assertNotNull("anim block of " + c.id, anim);
                        assertEquals("meshes/" + c.id + ".anim.bin.gz", anim.get("path"));
                        verifyFile(out, referenced, anim);
                    } else {
                        assertNull("anim block on static " + c.id, anim);
                    }
                }
            }

            Set<String> actual = new TreeSet<String>();
            long total = 0;
            try (Stream<Path> walk = Files.walk(out)) {
                List<Path> files = new ArrayList<Path>();
                walk.filter(Files::isRegularFile).forEach(files::add);
                for (Path p : files) {
                    actual.add(out.relativize(p).toString().replace('\\', '/'));
                    total += Files.size(p);
                }
            }
            assertEquals("all exported files are referenced by the catalog", referenced, actual);
            assertTrue("all generated files " + total + " exceed D2 budget " + CosmeticExporter.BUDGET_BYTES,
                    total <= CosmeticExporter.BUDGET_BYTES);
            System.out.printf(Locale.ROOT, "CAPES %d files %d bytes, catalog.json %d bytes, TOTAL %d bytes (budget %d)%n",
                    capeCount, capeBytes, Files.size(catalogPath), total, CosmeticExporter.BUDGET_BYTES);
        } finally {
            deleteTree(out);
        }
    }

    private static byte[] verifyFile(Path root, Set<String> referenced, Map<String, Object> ref) throws Exception {
        String path = (String) ref.get("path");
        String expectedHash = (String) ref.get("sha256");
        assertNotNull(path);
        assertNotNull(expectedHash);
        assertTrue("file " + path + " exists", Files.isRegularFile(root.resolve(path)));
        assertTrue("path is relative " + path, !path.contains("..") && !path.startsWith("/"));
        assertTrue("catalog lists " + path + " once", referenced.add(path));
        byte[] data = Files.readAllBytes(root.resolve(path));
        assertEquals("sha256 of " + path, sha256(data), expectedHash);
        return data;
    }

    private static void assertStripFramesMatch(Cosmetic c, BufferedImage strip, int frames, float fps) {
        int[] painted = new int[CapeTextures.WIDTH * CapeTextures.HEIGHT];
        int[] probes = frames == 1 ? new int[]{0} : new int[]{0, frames / 2, frames - 1};
        for (int frame : probes) {
            CapeTextures.paint(painted, ((CapeCosmetic) c).style, frame / fps, c.defaultColor);
            for (int y = 0; y < 68; y++) {
                for (int x = 0; x < 88; x++) {
                    int expected = painted[y * CapeTextures.WIDTH + x];
                    int actual = strip.getRGB(x, frame * 68 + y);
                    if (expected != actual) {
                        assertEquals(c.id + " strip frame " + frame + " at " + x + "," + y, expected, actual);
                    }
                }
            }
        }
    }

    private static void assertFaceMatches(CapeCosmetic c, BufferedImage face) {
        for (int y = 0; y < 128; y++) {
            float v = (y + 0.5f) / 128f;
            for (int x = 0; x < 80; x++) {
                float u = (x + 0.5f) / 80f;
                int expected = c.style.sample(u, v, 1f, c.defaultColor) | 0xFF000000;
                int actual = face.getRGB(x, y);
                if (expected != actual) {
                    assertEquals(c.id + " face at " + x + "," + y, expected, actual);
                }
            }
        }
    }

    private static String hex(int argb) {
        return String.format(Locale.ROOT, "#%06X", argb & 0xFFFFFF);
    }

    private static String sha256(byte[] data) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] hash = digest.digest(data);
        StringBuilder sb = new StringBuilder();
        for (byte b : hash) sb.append(String.format(Locale.ROOT, "%02x", b & 0xFF));
        return sb.toString();
    }

    private static void assertFrameMatches(String where, CosmeticExporter.Frame direct, DecodedFrame decoded) {
        assertEquals(where + " quad count", direct.quadCount, decoded.quadCount);
        for (int q = 0; q < direct.quadCount; q++) {
            assertEquals(where + " emissive of quad " + q, direct.emissive[q], decoded.emissive[q]);
            for (int v = 0; v < 4; v++) {
                int vertex = q * 4 + v;
                int p = vertex * 3;
                float x = direct.pos[p], y = direct.pos[p + 1], z = direct.pos[p + 2];
                assertTrue(where + " |x| < 500", Math.abs(x) < 500f);
                assertTrue(where + " |y| < 500", Math.abs(y) < 500f);
                assertTrue(where + " |z| < 500", Math.abs(z) < 500f);
                assertEquals(where + " x of vertex " + vertex, Math.round(x * SCALE), decoded.xs[vertex]);
                assertEquals(where + " y of vertex " + vertex, Math.round(y * SCALE), decoded.ys[vertex]);
                assertEquals(where + " z of vertex " + vertex, Math.round(z * SCALE), decoded.zs[vertex]);
                assertEquals(where + " colour of vertex " + vertex, direct.colors[vertex], decoded.argb[vertex]);
            }
        }
    }

    // ------------------------------------------------------------------ decoder used by the checks

    private static final class DecodedMesh {
        String magic;
        int flags;
        int loopMode;
        int frameCount;
        float fps;
        float[] bounds;
        float headroom;
        DecodedFrame frame0;
    }

    private static final class DecodedAnim {
        String magic;
        final List<DecodedFrame> frames = new ArrayList<DecodedFrame>();
    }

    private static final class DecodedFrame {
        int quadCount;
        boolean[] emissive;
        short[] xs, ys, zs;
        int[] argb;
    }

    private static DecodedMesh decodeMesh(Path path) throws IOException {
        ByteBuffer buf = ByteBuffer.wrap(gunzip(path)).order(ByteOrder.LITTLE_ENDIAN);
        DecodedMesh mesh = new DecodedMesh();
        mesh.magic = readMagic(buf);
        assertEquals("DCM1", mesh.magic);
        mesh.flags = buf.get() & 0xFF;
        mesh.loopMode = buf.get() & 0xFF;
        mesh.frameCount = buf.getShort() & 0xFFFF;
        mesh.fps = buf.getFloat();
        mesh.bounds = new float[6];
        for (int i = 0; i < 6; i++) mesh.bounds[i] = buf.getFloat();
        mesh.headroom = buf.getFloat();
        mesh.frame0 = readFrame(buf);
        assertEquals("no trailing bytes in mesh file " + path.getFileName(), 0, buf.remaining());
        return mesh;
    }

    private static DecodedAnim decodeAnim(Path path) throws IOException {
        ByteBuffer buf = ByteBuffer.wrap(gunzip(path)).order(ByteOrder.LITTLE_ENDIAN);
        DecodedAnim anim = new DecodedAnim();
        anim.magic = readMagic(buf);
        assertEquals("DCA1", anim.magic);
        while (buf.hasRemaining()) anim.frames.add(readFrame(buf));
        return anim;
    }

    private static DecodedFrame readFrame(ByteBuffer buf) {
        DecodedFrame f = new DecodedFrame();
        f.quadCount = buf.getShort() & 0xFFFF;
        f.emissive = new boolean[f.quadCount];
        int vertices = f.quadCount * 4;
        f.xs = new short[vertices];
        f.ys = new short[vertices];
        f.zs = new short[vertices];
        f.argb = new int[vertices];
        for (int q = 0; q < f.quadCount; q++) {
            int flags = buf.get() & 0xFF;
            f.emissive[q] = (flags & 1) != 0;
            for (int v = 0; v < 4; v++) {
                int i = q * 4 + v;
                f.xs[i] = buf.getShort();
                f.ys[i] = buf.getShort();
                f.zs[i] = buf.getShort();
                f.argb[i] = buf.getInt();
            }
        }
        return f;
    }

    private static String readMagic(ByteBuffer buf) {
        byte[] magic = new byte[4];
        buf.get(magic);
        return new String(magic, StandardCharsets.US_ASCII);
    }

    private static byte[] gunzip(Path path) throws IOException {
        InputStream in = new GZIPInputStream(new ByteArrayInputStream(Files.readAllBytes(path)));
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int n;
            while ((n = in.read(buffer)) >= 0) out.write(buffer, 0, n);
            return out.toByteArray();
        } finally {
            in.close();
        }
    }

    // ------------------------------------------------------------------ helpers

    private static Map<String, String> sha256ByRelativePath(Path root) throws Exception {
        Map<String, String> hashes = new TreeMap<String, String>();
        try (Stream<Path> walk = Files.walk(root)) {
            List<Path> files = new ArrayList<Path>();
            walk.filter(Files::isRegularFile).forEach(files::add);
            Collections.sort(files);
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            for (Path p : files) {
                String rel = root.relativize(p).toString().replace('\\', '/');
                byte[] hash = digest.digest(Files.readAllBytes(p));
                StringBuilder sb = new StringBuilder();
                for (byte b : hash) sb.append(String.format(Locale.ROOT, "%02x", b & 0xFF));
                hashes.put(rel, sb.toString());
            }
        }
        return hashes;
    }

    private static void deleteTree(Path root) throws IOException {
        if (!Files.exists(root)) return;
        try (Stream<Path> walk = Files.walk(root)) {
            Object[] paths = walk.sorted(Collections.reverseOrder()).toArray();
            for (Object p : paths) Files.deleteIfExists((Path) p);
        }
    }
}
