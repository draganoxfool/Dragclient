package dev.dragclient.core.tools;

import dev.dragclient.core.cosmetic.Cosmetic;
import dev.dragclient.core.cosmetic.CosmeticCatalog;
import dev.dragclient.core.cosmetic.CosmeticType;
import org.junit.Test;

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
