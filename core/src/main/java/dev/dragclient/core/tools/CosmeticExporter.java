package dev.dragclient.core.tools;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Stream;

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
                    export(temp);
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
        Files.createDirectories(outputDir);
        int written = 0;
        return written;
    }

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
