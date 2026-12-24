package dev.dragclient.core.tools;

import dev.dragclient.core.cosmetic.Cosmetic;
import dev.dragclient.core.cosmetic.CosmeticCatalog;
import dev.dragclient.core.cosmetic.CosmeticContext;
import dev.dragclient.core.cosmetic.CosmeticType;
import dev.dragclient.core.cosmetic.Rarity;
import dev.dragclient.core.cosmetic.Season;
import dev.dragclient.core.cosmetic.Unlock;
import dev.dragclient.core.cosmetic.cape.CapeCosmetic;
import dev.dragclient.core.cosmetic.cape.CapeTextures;
import dev.dragclient.core.json.Json;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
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
    /** S3: capes are a vertical sprite strip of 88 x 68 crops covering the vanilla cape layout. */
    public static final int CAPE_WIDTH = 88;
    public static final int CAPE_HEIGHT = 68;
    public static final int CAPE_FRAMES = 24;
    public static final int CAPE_FPS = 15;
    public static final int CAPE_FACE_WIDTH = 80;
    public static final int CAPE_FACE_HEIGHT = 128;
    public static final String GENERATED_BY =
            "core/src/main/java/dev/dragclient/core/tools/CosmeticExporter.java";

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
        List<Cosmetic> all = CosmeticCatalog.all();
        List<Cosmetic> meshCosmetics = new ArrayList<Cosmetic>();
        List<Cosmetic> capeCosmetics = new ArrayList<Cosmetic>();
        for (Cosmetic c : all) {
            if (c.type == CosmeticType.CAPE) capeCosmetics.add(c);
            else meshCosmetics.add(c);
        }

        List<ExportedMesh> meshes = new ArrayList<ExportedMesh>();
        for (Cosmetic c : meshCosmetics) {
            meshes.add(planMesh(c));
        }
        List<ExportedCape> capes = new ArrayList<ExportedCape>();
        for (Cosmetic c : capeCosmetics) {
            capes.add(planCape((CapeCosmetic) c, CAPE_FRAMES, (float) CAPE_FPS));
        }

        // D2: all generated files together must stay under 6 MB. Lower the frame count/rate of
        // the largest animated output step by step (meshes keep quads and their span, capes keep
        // their duration) until the meshes, capes and catalog fit.
        byte[] catalogBytes;
        long total;
        while (true) {
            catalogBytes = buildCatalog(all, meshes, capes);
            total = totalBytes(meshes, capes, catalogBytes.length);
            if (total <= BUDGET_BYTES) break;
            boolean reduced = false;
            long largest = -1;
            boolean capeTarget = false;
            int target = -1;
            for (int i = 0; i < meshes.size(); i++) {
                ExportedMesh m = meshes.get(i);
                if (m.animated && m.frames() > 2 && m.byteSize() > largest) {
                    largest = m.byteSize();
                    capeTarget = false;
                    target = i;
                }
            }
            for (int i = 0; i < capes.size(); i++) {
                ExportedCape c = capes.get(i);
                if (c.frames > 2 && c.byteSize() > largest) {
                    largest = c.byteSize();
                    capeTarget = true;
                    target = i;
                }
            }
            if (target >= 0) {
                if (capeTarget) {
                    ExportedCape current = capes.get(target);
                    int nextFrames = Math.max(2, current.frames / 2);
                    float nextFps = nextFrames / (current.frames / current.fps);
                    ExportedCape smaller = planCape(current.cosmetic, nextFrames, nextFps);
                    if (smaller.byteSize() < current.byteSize() && smaller.frames < current.frames) {
                        capes.set(target, smaller);
                        reduced = true;
                    }
                } else {
                    ExportedMesh current = meshes.get(target);
                    ExportedMesh smaller = planMesh(current.cosmetic, current.loopLength, current.pingPongSpan,
                            current.fps / 2f, current.animated);
                    if (smaller.byteSize() < current.byteSize() && smaller.frames() < current.frames()) {
                        meshes.set(target, smaller);
                        reduced = true;
                    }
                }
            }
            if (!reduced) break;
        }

        Path meshDir = outputDir.resolve("meshes");
        Files.createDirectories(meshDir);
        Path capeDir = outputDir.resolve("capes");
        Files.createDirectories(capeDir);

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
        cleanupDir(meshDir, expected);

        if (log != null) {
            log.printf(Locale.ROOT, "%-20s %13s %9s%n", "cape", "frames", "bytes");
        }
        Set<String> expectedCapes = new HashSet<String>();
        for (ExportedCape c : capes) {
            String stripName = c.cosmetic.id + ".png";
            String faceName = c.cosmetic.id + ".face.png";
            Files.write(capeDir.resolve(stripName), c.stripBytes);
            Files.write(capeDir.resolve(faceName), c.faceBytes);
            expectedCapes.add(stripName);
            expectedCapes.add(faceName);
            written += 2;
            if (log != null) {
                log.printf(Locale.ROOT, "%-20s %13d %9d%n", c.cosmetic.id, c.frames, c.byteSize());
            }
        }
        cleanupDir(capeDir, expectedCapes);

        Files.write(outputDir.resolve("catalog.json"), catalogBytes);
        written++;
        if (log != null) {
            log.printf(Locale.ROOT, "%-20s %13s %9d%n", "catalog.json", "-", catalogBytes.length);
            log.printf(Locale.ROOT, "TOTAL %d bytes (budget %d bytes)%n", total, BUDGET_BYTES);
        }
        return written;
    }

    private static void cleanupDir(Path dir, Set<String> expected) throws IOException {
        if (!Files.isDirectory(dir)) return;
        List<Path> existing = new ArrayList<Path>();
        try (Stream<Path> list = Files.list(dir)) {
            list.filter(Files::isRegularFile).forEach(existing::add);
        }
        for (Path p : existing) {
            if (!expected.contains(p.getFileName().toString())) Files.deleteIfExists(p);
        }
    }

    private static long totalBytes(List<ExportedMesh> meshes, List<ExportedCape> capes, long catalogBytes) {
        long total = catalogBytes;
        for (ExportedMesh m : meshes) total += m.byteSize();
        for (ExportedCape c : capes) total += c.byteSize();
        return total;
    }

    // ------------------------------------------------------------------ capes and catalog

    private static ExportedCape planCape(CapeCosmetic c, int frames, float fps) {
        byte[] strip = encodeCapeStrip(c, frames, fps);
        byte[] face = encodeCapeFace(c);
        return new ExportedCape(c, frames, fps, strip, face);
    }

    /** Vertical strip: each 88 x 68 frame is the top-left crop of the painted 256 x 128 cape texture. */
    private static byte[] encodeCapeStrip(CapeCosmetic c, int frames, float fps) {
        BufferedImage strip = new BufferedImage(CAPE_WIDTH, CAPE_HEIGHT * frames, BufferedImage.TYPE_INT_ARGB);
        int[] painted = new int[CapeTextures.WIDTH * CapeTextures.HEIGHT];
        int[] row = new int[CAPE_WIDTH];
        for (int frame = 0; frame < frames; frame++) {
            float time = frame / fps;
            CapeTextures.paint(painted, c.style, time, c.defaultColor);
            for (int y = 0; y < CAPE_HEIGHT; y++) {
                System.arraycopy(painted, y * CapeTextures.WIDTH, row, 0, CAPE_WIDTH);
                strip.setRGB(0, frame * CAPE_HEIGHT + y, CAPE_WIDTH, 1, row, 0, CAPE_WIDTH);
            }
        }
        return writePng(strip, c.id + " cape strip");
    }

    /** Still outer face at 8x resolution (10 x 16 model pixels), sampled via CapeStyle.sample. */
    private static byte[] encodeCapeFace(CapeCosmetic c) {
        BufferedImage face = new BufferedImage(CAPE_FACE_WIDTH, CAPE_FACE_HEIGHT, BufferedImage.TYPE_INT_ARGB);
        int[] row = new int[CAPE_FACE_WIDTH];
        for (int y = 0; y < CAPE_FACE_HEIGHT; y++) {
            float v = (y + 0.5f) / CAPE_FACE_HEIGHT;
            for (int x = 0; x < CAPE_FACE_WIDTH; x++) {
                float u = (x + 0.5f) / CAPE_FACE_WIDTH;
                row[x] = c.style.sample(u, v, 1f, c.defaultColor) | 0xFF000000;
            }
            face.setRGB(0, y, CAPE_FACE_WIDTH, 1, row, 0, CAPE_FACE_WIDTH);
        }
        return writePng(face, c.id + " cape face");
    }

    private static byte[] writePng(BufferedImage image, String what) {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            if (!ImageIO.write(image, "png", out)) throw new IOException("No PNG writer available");
            return out.toByteArray();
        } catch (IOException e) {
            throw new IllegalStateException("Failed to encode " + what, e);
        }
    }

    private static byte[] buildCatalog(List<Cosmetic> all, List<ExportedMesh> meshes, List<ExportedCape> capes) {
        Map<String, ExportedMesh> meshById = new LinkedHashMap<String, ExportedMesh>();
        for (ExportedMesh m : meshes) meshById.put(m.cosmetic.id, m);
        Map<String, ExportedCape> capeById = new LinkedHashMap<String, ExportedCape>();
        for (ExportedCape c : capes) capeById.put(c.cosmetic.id, c);

        List<Object> items = new ArrayList<Object>();
        for (Cosmetic c : all) {
            Map<String, Object> item = new LinkedHashMap<String, Object>();
            item.put("id", c.id);
            item.put("name", c.name);
            item.put("description", c.description);
            item.put("type", c.type.name());
            item.put("category", c.type.displayName.toLowerCase(Locale.ROOT));
            item.put("group", groupOf(c.type));
            item.put("rarity", c.rarity.name());
            item.put("rarityName", c.rarity.displayName);
            item.put("rarityColor", hexColor(c.rarity.color));
            item.put("unlock", c.unlock.name());
            item.put("unlockName", c.unlock.displayName);
            item.put("unlockColor", hexColor(c.unlock.color));
            item.put("defaultColor", hexColor(c.defaultColor));
            item.put("tintable", c.tintable);
            item.put("animated", c.animated);
            Season season = c.season();
            if (season == null) {
                item.put("season", null);
            } else {
                Map<String, Object> seasonMap = new LinkedHashMap<String, Object>();
                seasonMap.put("id", season.id);
                seasonMap.put("name", season.displayName);
                seasonMap.put("color", hexColor(season.color));
                seasonMap.put("from", season.fromKey());
                seasonMap.put("to", season.toKey());
                seasonMap.put("chip", season.chip());
                item.put("season", seasonMap);
            }

            ExportedCape cape = capeById.get(c.id);
            if (cape != null) {
                Map<String, Object> capeMap = new LinkedHashMap<String, Object>();
                Map<String, Object> strip = fileRef("capes/" + c.id + ".png", cape.stripBytes);
                strip.put("width", CAPE_WIDTH);
                strip.put("height", CAPE_HEIGHT);
                strip.put("frames", cape.frames);
                strip.put("fps", (double) cape.fps);
                capeMap.put("strip", strip);
                Map<String, Object> face = fileRef("capes/" + c.id + ".face.png", cape.faceBytes);
                face.put("width", CAPE_FACE_WIDTH);
                face.put("height", CAPE_FACE_HEIGHT);
                capeMap.put("face", face);
                item.put("cape", capeMap);
            } else {
                ExportedMesh mesh = meshById.get(c.id);
                if (mesh == null) throw new IllegalStateException("No exported asset for " + c.id);
                item.put("mesh", fileRef("meshes/" + c.id + ".bin.gz", mesh.meshBytes));
                if (mesh.animBytes != null) {
                    item.put("anim", fileRef("meshes/" + c.id + ".anim.bin.gz", mesh.animBytes));
                }
            }
            items.add(item);
        }

        Map<String, Object> root = new LinkedHashMap<String, Object>();
        root.put("version", 1);
        root.put("generatedBy", GENERATED_BY);
        root.put("items", items);
        return (Json.pretty(root) + "\n").getBytes(StandardCharsets.UTF_8);
    }

    private static String groupOf(CosmeticType type) {
        switch (type) {
            case CAPE:
                return "capes";
            case WINGS:
                return "wings";
            case HAT:
            case HALO:
            case BANDANA:
                return "head";
            case AURA:
                return "auras";
            default:
                return type.name().toLowerCase(Locale.ROOT);
        }
    }

    private static String hexColor(int argb) {
        return String.format(Locale.ROOT, "#%06X", argb & 0xFFFFFF);
    }

    private static Map<String, Object> fileRef(String path, byte[] bytes) {
        Map<String, Object> ref = new LinkedHashMap<String, Object>();
        ref.put("path", path);
        ref.put("sha256", sha256(bytes));
        return ref;
    }

    private static String sha256(byte[] data) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(data);
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) sb.append(String.format(Locale.ROOT, "%02x", b & 0xFF));
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is unavailable", e);
        }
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

    private static final class ExportedCape {
        final CapeCosmetic cosmetic;
        final int frames;
        final float fps;
        final byte[] stripBytes;
        final byte[] faceBytes;

        ExportedCape(CapeCosmetic cosmetic, int frames, float fps, byte[] stripBytes, byte[] faceBytes) {
            this.cosmetic = cosmetic;
            this.frames = frames;
            this.fps = fps;
            this.stripBytes = stripBytes;
            this.faceBytes = faceBytes;
        }

        long byteSize() {
            return stripBytes.length + faceBytes.length;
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
