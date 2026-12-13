package dev.dragclient.core.discord;

import java.io.Closeable;
import java.io.EOFException;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.lang.reflect.InvocationTargetException;
import java.nio.channels.Channels;
import java.nio.channels.ReadableByteChannel;
import java.nio.channels.WritableByteChannel;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Opens the Discord desktop app's local IPC endpoint.
 *
 * <p>Windows named pipes are available through {@link RandomAccessFile} on every Java version.
 * Unix domain sockets only exist in Java 16+, so they are created through reflection to keep the
 * core Java 8 compatible. On Java 8 for Linux/macOS the integration reports that it is unavailable
 * rather than shipping a native library.</p>
 */
final class IpcTransport {
    private IpcTransport() {}

    static IpcPipe open(String override, int index) throws IOException {
        String path = override == null ? "" : override.trim();
        if (!path.isEmpty()) {
            String resolved = path.replace("{n}", Integer.toString(index));
            return openPath(resolved);
        }
        if (isWindows()) return openWindows("\\\\.\\pipe\\discord-ipc-" + index);
        IOException last = null;
        for (String base : unixBases()) {
            try {
                return openUnix(new File(base, "discord-ipc-" + index).getPath());
            } catch (IOException e) {
                last = e;
            }
        }
        if (last != null) throw last;
        throw new IOException("No Discord IPC endpoint found");
    }

    static boolean usesAllIndices(String override) {
        return override != null && override.contains("{n}");
    }

    static boolean isWindows() {
        return System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("win");
    }

    private static IpcPipe openPath(String path) throws IOException {
        return isWindows() ? openWindows(path) : openUnix(path);
    }

    private static IpcPipe openWindows(String path) throws IOException {
        return new WindowsPipe(new RandomAccessFile(path, "rw"));
    }

    private static IpcPipe openUnix(String path) throws IOException {
        try {
            Class<?> addressClass = Class.forName("java.net.UnixDomainSocketAddress");
            Object address = addressClass.getMethod("of", String.class).invoke(null, path);

            Class<?> familyClass = Class.forName("java.net.StandardProtocolFamily");
            Object family = null;
            Object[] constants = familyClass.getEnumConstants();
            if (constants != null) {
                for (Object constant : constants) {
                    if ("UNIX".equals(String.valueOf(constant))) {
                        family = constant;
                        break;
                    }
                }
            }
            if (family == null) throw new IOException("Unix domain sockets are not available");

            Class<?> channelClass = Class.forName("java.nio.channels.SocketChannel");
            Object channel = channelClass.getMethod("open", familyClass).invoke(null, family);
            try {
                channelClass.getMethod("connect", Class.forName("java.net.SocketAddress"))
                        .invoke(channel, address);
            } catch (InvocationTargetException e) {
                closeQuietly((Closeable) channel);
                throw unwrap(e);
            }
            InputStream in = Channels.newInputStream((ReadableByteChannel) channel);
            OutputStream out = Channels.newOutputStream((WritableByteChannel) channel);
            return new StreamPipe(in, out, (Closeable) channel);
        } catch (ClassNotFoundException e) {
            throw new IOException("Discord IPC on Unix needs Java 16 or newer", e);
        } catch (InvocationTargetException e) {
            throw unwrap(e);
        } catch (ReflectiveOperationException e) {
            throw new IOException("Could not open the Unix Discord IPC socket", e);
        }
    }

    private static IOException unwrap(InvocationTargetException e) {
        Throwable cause = e.getCause();
        if (cause instanceof IOException) return (IOException) cause;
        return new IOException(cause == null ? e.toString() : cause.toString(), cause);
    }

    private static List<String> unixBases() {
        Set<String> bases = new LinkedHashSet<String>();
        add(bases, System.getenv("XDG_RUNTIME_DIR"));
        add(bases, System.getenv("TMPDIR"));
        add(bases, System.getenv("TMP"));
        add(bases, System.getenv("TEMP"));
        add(bases, "/tmp");

        String xdg = System.getenv("XDG_RUNTIME_DIR");
        if (xdg != null && !xdg.isEmpty()) {
            add(bases, new File(xdg, "snap.discord").getPath());
            add(bases, new File(xdg, "app/com.discordapp.Discord").getPath());
            add(bases, new File(xdg, "app/com.discordapp.DiscordCanary").getPath());
            add(bases, new File(xdg, "app/com.discordapp.DiscordPTB").getPath());
        }
        return new ArrayList<String>(bases);
    }

    private static void add(Set<String> bases, String value) {
        if (value != null && !value.isEmpty()) bases.add(value);
    }

    private static void closeQuietly(Closeable closeable) {
        try {
            closeable.close();
        } catch (IOException ignored) {
        }
    }

    private static final class WindowsPipe implements IpcPipe {
        private final RandomAccessFile file;

        WindowsPipe(RandomAccessFile file) {
            this.file = file;
        }

        @Override
        public void write(byte[] bytes) throws IOException {
            file.write(bytes);
        }

        @Override
        public void readFully(byte[] bytes) throws IOException {
            file.readFully(bytes);
        }

        @Override
        public void close() throws IOException {
            file.close();
        }
    }

    private static final class StreamPipe implements IpcPipe {
        private final InputStream in;
        private final OutputStream out;
        private final Closeable channel;

        StreamPipe(InputStream in, OutputStream out, Closeable channel) {
            this.in = in;
            this.out = out;
            this.channel = channel;
        }

        @Override
        public void write(byte[] bytes) throws IOException {
            out.write(bytes);
            out.flush();
        }

        @Override
        public void readFully(byte[] bytes) throws IOException {
            int offset = 0;
            while (offset < bytes.length) {
                int read = in.read(bytes, offset, bytes.length - offset);
                if (read < 0) throw new EOFException("Discord closed the IPC socket");
                offset += read;
            }
        }

        @Override
        public void close() throws IOException {
            try {
                channel.close();
            } finally {
                try {
                    in.close();
                } finally {
                    out.close();
                }
            }
        }
    }
}
