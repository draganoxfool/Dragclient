package dev.dragclient.core.tools;

import dev.dragclient.core.cosmetic.Cosmetic;
import dev.dragclient.core.cosmetic.CosmeticCatalog;
import dev.dragclient.core.cosmetic.CosmeticContext;
import dev.dragclient.core.cosmetic.CosmeticType;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Stream;
import java.util.zip.GZIPOutputStream;

/**
 * Exports everything the launcher needs to draw the real cosmetics into static files under
 * {@code launcher-app/renderer/cosmetics}.
 *
 * <p>Usage: {@code CosmeticExporter [--check] [outputDir]}. With {@code --check} the export is
 * written to a temporary folder and compared byte for byte with the committed output; any
 * difference exits with code 1.
 */
public final class CosmeticExporter {
    public static final String DEFAULT_OUTPUT = "launcher-app/renderer/cosmetics";
    /** D2: all generated files together must stay under 6 MB. */
    public static final long BUDGET_BYTES = 6L * 1024 * 1024;
    public static final int BASE_FPS = 12;
    public static final int BASE_FRAMES = 24;
    public static final int HIGH_QUAD_FPS = 10;
    public static final int HIGH_QUAD_FRAMES = 16;
    public static final int HIGH_QUAD_THRESHOLD = 900;

    private static final float COORD_SCALE = 64f;
    private static final float MAX_COORD = 500f;
    private static final int LOOP_START_STEP = 10;   // 0.50 s
    private static final int LOOP_END_STEP = 120;    // 6.00 s
    private static final float LOOP_STEP = 0.05f;
    /** Position difference (as a fraction of the mesh diagonal) still considered "near zero". */
    private static final float LOOP_POSITION_TOLERANCE = 0.004f;
    private static final int LOOP_COLOR_TOLERANCE = 3;

    private CosmeticExporter() {}

    public static void main(String[] args) {
        boolean check = false;
        Path output = Paths.get(DEFAULT_OUTPUT);
        for (String arg : args) {
            if ("--check".equals(arg)) {
                check = true;
            } else if (arg.startsWith("--")) {
                System.err.println("Unknown option: " + arg);
                System.err.println("Usage: CosmeticExporter [--check] [outputDir]");
                System.exit(2);
                return;
            } else {
                output = Paths.get(arg);
            }
        }
        try {
            if (check) {
                Path temp = Files.createTempDirectory("drag-cosmetics-check-");
                try {
                    export(temp, null);
                    List<String> differences = compare(output, temp);
                    if (!differences.isEmpty()) {
                        for (String d : differences) System.err.println(d);
                        System.err.println("Cosmetics export differs from committed files ("
                                + differences.size() + " difference(s))");
                        System.exit(1);
                        return;
                    }
                    System.out.println("Cosmetics export matches committed files ("
                            + countFiles(temp) + " file(s))");
                } finally {
                    deleteTree(temp);
                }
            } else {
                int count = export(output);
                System.out.println("Exported " + count + " file(s) to " + output);
            }
        } catch (Exception e) {
            System.err.println("Cosmetics export failed: " + e);
            e.printStackTrace();
            System.exit(1);
        }
    }

    /**
     * Writes every generated file into {@code outputDir} and returns how many were written.
     * S2 adds mesh and animation files; S3 adds capes and catalog.json.
     */
    public static int export(Path outputDir) throws IOException {
        return export(outputDir, System.out);
    }

    static int export(Path outputDir, PrintStream log) throws IOException {
        Files.createDirectories(outputDir);
        List<Cosmetic> meshCosmetics = new ArrayList<Cosmetic>();
        for (Cosmetic c : CosmeticCatalog.all()) {
            if (c.type != CosmeticType.CAPE) meshCosmetics.add(c);
        }

        List<ExportedMesh> meshes = new ArrayList<ExportedMesh>();
        for (Cosmetic c : meshCosmetics) {
            meshes.add(planMesh(c));
        }

        // D2: if the meshes alone exceed the budget, lower the frame rate/count of the largest
        // animated meshes step by step. Quads are never dropped.
        long total = totalMeshBytes(meshes);
        while (total > BUDGET_BYTES) {
            // Try the largest animated mesh first; if halving its rate cannot shrink it
            // (it is already at two frames), move on to the next largest.
            List<Integer> order = new ArrayList<Integer>();
            for (int i = 0; i < meshes.size(); i++) order.add(i);
            Collections.sort(order, (a, b) -> Long.compare(meshes.get(b).byteSize(), meshes.get(a).byteSize()));
            boolean reduced = false;
            for (int index : order) {
                ExportedMesh current = meshes.get(index);
                if (!current.animated || current.frames() <= 2) continue;
                ExportedMesh smaller = planMesh(current.cosmetic, current.loopLength, current.pingPongSpan,
                        current.fps / 2f, current.animated);
                if (smaller.byteSize() < current.byteSize() && smaller.frames() < current.frames()) {
                    meshes.set(index, smaller);
                    reduced = true;
                    break;
                }
            }
            if (!reduced) break;
            total = totalMeshBytes(meshes);
        }

        Path meshDir = outputDir.resolve("meshes");
        Files.createDirectories(meshDir);

        if (log != null) {
            log.printf(Locale.ROOT, "%-20s %6s %6s %9s%n", "id", "quads", "frames", "bytes");
        }
        int written = 0;
        Set<String> expected = new HashSet<String>();
        for (ExportedMesh m : meshes) {
            String staticName = m.cosmetic.id + ".bin.gz";
            Path staticPath = meshDir.resolve(staticName);
            Files.write(staticPath, m.meshBytes);
            expected.add(staticName);
            written++;
            if (m.animBytes != null) {
                String animName = m.cosmetic.id + ".anim.bin.gz";
                Files.write(meshDir.resolve(animName), m.animBytes);
                expected.add(animName);
                written++;
            }
            if (log != null) {
                log.printf(Locale.ROOT, "%-20s %6d %6d %9d%n", m.cosmetic.id, m.maxQuads, m.frames(), m.byteSize());
            }
        }
        // Remove stale mesh files from earlier exports so regenerating stays clean.
        if (Files.isDirectory(meshDir)) {
            List<Path> existing = new ArrayList<Path>();
            try (Stream<Path> list = Files.list(meshDir)) {
                list.filter(Files::isRegularFile).forEach(existing::add);
            }
            for (Path p : existing) {
                if (!expected.contains(p.getFileName().toString())) Files.deleteIfExists(p);
            }
        }
        if (log != null) {
            long budget = BUDGET_BYTES;
            log.printf(Locale.ROOT, "TOTAL %d bytes (budget %d bytes)%n", total, budget);
        }
        return written;
    }

    private static long totalMeshBytes(List<ExportedMesh> meshes) {
        long total = 0;
        for (ExportedMesh m : meshes) total += m.byteSize();
        return total;
    }

    // ------------------------------------------------------------------ mesh planning

    private static ExportedMesh planMesh(Cosmetic c) {
        if (!c.animated) {
            return planMesh(c, -1f, -1f, 0f, false);
        }
        Frame first = capture(c, 0f);
        float meshSize = first.diagonal();
        float loopLength = findLoop(c, first, meshSize);
        if (loopLength > 0f) {
            float fps = first.quadCount > HIGH_QUAD_THRESHOLD ? HIGH_QUAD_FPS : BASE_FPS;
            return planMesh(c, loopLength, -1f, fps, true);
        }
        float fps = first.quadCount > HIGH_QUAD_THRESHOLD ? HIGH_QUAD_FPS : BASE_FPS;
        int baseFrames = first.quadCount > HIGH_QUAD_THRESHOLD ? HIGH_QUAD_FRAMES : BASE_FRAMES;
        return planMesh(c, -1f, baseFrames / fps, fps, true);
    }

    /**
     * Builds the sampled frames and encoded files for a cosmetic. For an animated mesh, either
     * {@code loopLength > 0} (loop mode 0) or {@code pingPongSpan > 0} (pingpong mode 1) is used.
     */
    private static ExportedMesh planMesh(Cosmetic c, float loopLength, float pingPongSpan, float fps, boolean animated) {
        int loopMode;
        int frameCount;
        if (!animated) {
            loopMode = 0;
            frameCount = 1;
            fps = 0f;
        } else if (loopLength > 0f) {
            loopMode = 0;
            frameCount = Math.max(2, Math.round(loopLength * fps));
        } else {
            loopMode = 1;
            frameCount = Math.max(2, Math.round(pingPongSpan * fps));
        }

        List<Frame> frames = new ArrayList<Frame>(frameCount);
        for (int i = 0; i < frameCount; i++) {
            float time = animated ? i / fps : 0f;
            frames.add(capture(c, time));
        }

        int maxQuads = 0;
        float minX = Float.POSITIVE_INFINITY, minY = Float.POSITIVE_INFINITY, minZ = Float.POSITIVE_INFINITY;
        float maxX = Float.NEGATIVE_INFINITY, maxY = Float.NEGATIVE_INFINITY, maxZ = Float.NEGATIVE_INFINITY;
        for (Frame f : frames) {
            if (f.quadCount > maxQuads) maxQuads = f.quadCount;
            minX = Math.min(minX, f.minX);
            minY = Math.min(minY, f.minY);
            minZ = Math.min(minZ, f.minZ);
            maxX = Math.max(maxX, f.maxX);
            maxY = Math.max(maxY, f.maxY);
            maxZ = Math.max(maxZ, f.maxZ);
        }
        float[] bounds = {minX, minY, minZ, maxX, maxY, maxZ};

        try {
            byte[] frame0 = encodeFrame(frames.get(0));

            ByteArrayOutputStream raw = new ByteArrayOutputStream();
            raw.write("DCM1".getBytes(StandardCharsets.US_ASCII));
            raw.write(animated ? 1 : 0); // flags: bit0 animated
            raw.write(loopMode);
            writeU16(raw, frameCount);
            writeF32(raw, fps);
            for (float b : bounds) writeF32(raw, b);
            writeF32(raw, c.headroom());
            raw.write(frame0);
            byte[] meshBytes = gzip(raw.toByteArray());

            byte[] animBytes = null;
            if (animated && frameCount > 1) {
                ByteArrayOutputStream animRaw = new ByteArrayOutputStream();
                animRaw.write("DCA1".getBytes(StandardCharsets.US_ASCII));
                for (int i = 1; i < frameCount; i++) animRaw.write(encodeFrame(frames.get(i)));
                animBytes = gzip(animRaw.toByteArray());
            }
            return new ExportedMesh(c, frames, fps, loopMode, animated, loopLength, pingPongSpan,
                    maxQuads, bounds, meshBytes, animBytes);
        } catch (IOException e) {
            throw new IllegalStateException("Failed to encode " + c.id, e);
        }
    }

    private static float findLoop(Cosmetic c, Frame first, float meshSize) {
        for (int step = LOOP_START_STEP; step <= LOOP_END_STEP; step++) {
            float length = step * LOOP_STEP;
            Frame probe = capture(c, length);
            if (probe.quadCount != first.quadCount) continue;
            if (matches(first, probe, meshSize)) return length;
        }
        return -1f;
    }

    private static boolean matches(Frame a, Frame b, float meshSize) {
        if (a.quadCount != b.quadCount) return false;
        float tolerance = Math.max(1e-4f, meshSize * LOOP_POSITION_TOLERANCE);
        float toleranceSq = tolerance * tolerance;
        for (int q = 0; q < a.quadCount; q++) {
            if (a.emissive[q] != b.emissive[q]) return false;
        }
        for (int i = 0; i < a.pos.length; i += 3) {
            float dx = a.pos[i] - b.pos[i];
            float dy = a.pos[i + 1] - b.pos[i + 1];
            float dz = a.pos[i + 2] - b.pos[i + 2];
            if (dx * dx + dy * dy + dz * dz > toleranceSq) return false;
        }
        for (int i = 0; i < a.colors.length; i++) {
            if (!colorMatches(a.colors[i], b.colors[i])) return false;
        }
        return true;
    }

    private static boolean colorMatches(int a, int b) {
        if (a == b) return true;
        for (int shift = 0; shift < 32; shift += 8) {
            int ca = (a >>> shift) & 0xFF;
            int cb = (b >>> shift) & 0xFF;
            if (Math.abs(ca - cb) > LOOP_COLOR_TOLERANCE) return false;
        }
        return true;
    }

    // ------------------------------------------------------------------ capturing

    static final class Frame {
        final int quadCount;
        final boolean[] emissive;
        final float[] pos;
        final int[] colors;
        final float minX, minY, minZ, maxX, maxY, maxZ;

        Frame(int quadCount, boolean[] emissive, float[] pos, int[] colors,
              float minX, float minY, float minZ, float maxX, float maxY, float maxZ) {
            this.quadCount = quadCount;
            this.emissive = emissive;
            this.pos = pos;
            this.colors = colors;
            this.minX = minX;
            this.minY = minY;
            this.minZ = minZ;
            this.maxX = maxX;
            this.maxY = maxY;
            this.maxZ = maxZ;
        }

        float diagonal() {
            float dx = maxX - minX, dy = maxY - minY, dz = maxZ - minZ;
            float d = (float) Math.sqrt(dx * dx + dy * dy + dz * dz);
            return Math.max(d, 0.001f);
        }
    }

    static Frame capture(Cosmetic c, float seconds) {
        RecordingModelRenderer recorder = new RecordingModelRenderer();
        CosmeticContext ctx = new CosmeticContext();
        ctx.white = 1;
        ctx.self = true;
        ctx.age = seconds * 20f;
        c.render(recorder, ctx, c.defaultColor);

        List<RecordingModelRenderer.Quad> quads = recorder.quads();
        int count = quads.size();
        boolean[] emissive = new boolean[count];
        float[] pos = new float[count * 12];
        int[] colors = new int[count * 4];
        float minX = Float.POSITIVE_INFINITY, minY = Float.POSITIVE_INFINITY, minZ = Float.POSITIVE_INFINITY;
        float maxX = Float.NEGATIVE_INFINITY, maxY = Float.NEGATIVE_INFINITY, maxZ = Float.NEGATIVE_INFINITY;
        for (int q = 0; q < count; q++) {
            RecordingModelRenderer.Quad quad = quads.get(q);
            emissive[q] = quad.emissive;
            for (int v = 0; v < 4; v++) {
                RecordingModelRenderer.Vertex vertex = quad.vertices[v];
                int p = (q * 4 + v) * 3;
                pos[p] = vertex.x;
                pos[p + 1] = vertex.y;
                pos[p + 2] = vertex.z;
                colors[q * 4 + v] = vertex.argb;
                if (vertex.x < minX) minX = vertex.x;
                if (vertex.y < minY) minY = vertex.y;
                if (vertex.z < minZ) minZ = vertex.z;
                if (vertex.x > maxX) maxX = vertex.x;
                if (vertex.y > maxY) maxY = vertex.y;
                if (vertex.z > maxZ) maxZ = vertex.z;
            }
        }
        if (count == 0) {
            minX = minY = minZ = maxX = maxY = maxZ = 0f;
        }
        return new Frame(count, emissive, pos, colors, minX, minY, minZ, maxX, maxY, maxZ);
    }

    // ------------------------------------------------------------------ encoding

    private static byte[] encodeFrame(Frame f) {
        ByteArrayOutputStream out = new ByteArrayOutputStream(2 + f.quadCount * (1 + 4 * 8));
        writeU16(out, f.quadCount);
        for (int q = 0; q < f.quadCount; q++) {
            out.write(f.emissive[q] ? 1 : 0);
            for (int v = 0; v < 4; v++) {
                int p = (q * 4 + v) * 3;
                writeI16(out, quantize(f.pos[p]));
                writeI16(out, quantize(f.pos[p + 1]));
                writeI16(out, quantize(f.pos[p + 2]));
                writeU32(out, f.colors[q * 4 + v]);
            }
        }
        return out.toByteArray();
    }

    private static int quantize(float coordinate) {
        if (!(Math.abs(coordinate) < MAX_COORD)) {
            throw new IllegalArgumentException("Cosmetic coordinate " + coordinate + " is out of range");
        }
        return Math.round(coordinate * COORD_SCALE);
    }

    private static byte[] gzip(byte[] data) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        GZIPOutputStream gz = new GZIPOutputStream(out);
        try {
            gz.write(data);
            gz.finish();
        } finally {
            gz.close();
        }
        return out.toByteArray();
    }

    private static void writeU16(ByteArrayOutputStream out, int value) {
        out.write(value & 0xFF);
        out.write((value >>> 8) & 0xFF);
    }

    private static void writeI16(ByteArrayOutputStream out, int value) {
        if (value < Short.MIN_VALUE || value > Short.MAX_VALUE) {
            throw new IllegalArgumentException("Vertex coordinate out of i16 range: " + value);
        }
        out.write(value & 0xFF);
        out.write((value >>> 8) & 0xFF);
    }

    private static void writeU32(ByteArrayOutputStream out, int value) {
        out.write(value & 0xFF);
        out.write((value >>> 8) & 0xFF);
        out.write((value >>> 16) & 0xFF);
        out.write((value >>> 24) & 0xFF);
    }

    private static void writeF32(ByteArrayOutputStream out, float value) {
        writeU32(out, Float.floatToIntBits(value));
    }

    private static final class ExportedMesh {
        final Cosmetic cosmetic;
        final List<Frame> frames;
        final float fps;
        final int loopMode;
        final boolean animated;
        final float loopLength;
        final float pingPongSpan;
        final int maxQuads;
        final float[] bounds;
        final byte[] meshBytes;
        final byte[] animBytes;

        ExportedMesh(Cosmetic cosmetic, List<Frame> frames, float fps, int loopMode, boolean animated,
                     float loopLength, float pingPongSpan, int maxQuads, float[] bounds,
                     byte[] meshBytes, byte[] animBytes) {
            this.cosmetic = cosmetic;
            this.frames = frames;
            this.fps = fps;
            this.loopMode = loopMode;
            this.animated = animated;
            this.loopLength = loopLength;
            this.pingPongSpan = pingPongSpan;
            this.maxQuads = maxQuads;
            this.bounds = bounds;
            this.meshBytes = meshBytes;
            this.animBytes = animBytes;
        }

        int frames() {
            return frames.size();
        }

        long byteSize() {
            return meshBytes.length + (animBytes == null ? 0 : animBytes.length);
        }
    }

    // ------------------------------------------------------------------ compare / cleanup helpers

    /** Compares two export folders; returns one message per missing, extra or changed file. */
    static List<String> compare(Path committed, Path generated) throws IOException {
        Map<String, Path> expected = listFiles(committed);
        Map<String, Path> actual = listFiles(generated);
        List<String> differences = new ArrayList<String>();
        List<String> names = new ArrayList<String>(expected.keySet());
        for (String name : actual.keySet()) {
            if (!expected.containsKey(name)) names.add(name);
        }
        Collections.sort(names);
        for (String name : names) {
            Path a = expected.get(name);
            Path b = actual.get(name);
            if (a == null) {
                differences.add("missing: " + name);
            } else if (b == null) {
                differences.add("extra: " + name);
            } else if (!Arrays.equals(Files.readAllBytes(a), Files.readAllBytes(b))) {
                differences.add("changed: " + name);
            }
        }
        return differences;
    }

    private static Map<String, Path> listFiles(Path root) throws IOException {
        Map<String, Path> files = new TreeMap<String, Path>();
        if (!Files.isDirectory(root)) return files;
        Stream<Path> walk = Files.walk(root);
        try {
            walk.filter(Files::isRegularFile).forEach(p -> {
                String rel = root.relativize(p).toString().replace('\\', '/');
                files.put(rel, p);
            });
        } finally {
            walk.close();
        }
        return files;
    }

    private static int countFiles(Path root) throws IOException {
        return listFiles(root).size();
    }

    private static void deleteTree(Path root) throws IOException {
        if (!Files.exists(root)) return;
        Stream<Path> walk = Files.walk(root);
        try {
            Object[] paths = walk.sorted(Collections.reverseOrder()).toArray();
            for (Object p : paths) Files.deleteIfExists((Path) p);
        } finally {
            walk.close();
        }
    }
}
