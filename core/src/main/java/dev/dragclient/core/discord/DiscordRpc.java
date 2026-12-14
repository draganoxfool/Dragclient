package dev.dragclient.core.discord;

import dev.dragclient.core.json.Json;
import dev.dragclient.core.util.Log;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * Background Discord IPC connection.
 *
 * <p>One daemon thread owns connect/handshake/updates and one reader thread handles READY, PING
 * and CLOSE. Everything is best-effort: Discord being absent or closing is normal and only causes
 * a quiet backoff. No game thread is ever blocked by this class.</p>
 */
public final class DiscordRpc {
    private static final long MIN_UPDATE_INTERVAL_MS = 2000L;
    private static final int MAX_BACKOFF_MS = 30000;
    private static final int HANDSHAKE_TIMEOUT_SECONDS = 5;
    /** Stable request ids: the JSON comparison below only detects changes when the nonce is fixed. */
    private static final String PRESENCE_NONCE = "drag-presence";
    private static final String CLEAR_NONCE = "drag-clear";

    private final Object lock = new Object();
    private final Object writeLock = new Object();
    private final Object lifecycle = new Object();
    private final Connector connector;

    public DiscordRpc() {
        this(IpcTransport::open);
    }

    DiscordRpc(Connector connector) {
        this.connector = connector;
    }

    private volatile boolean running;
    private volatile String appId = "";
    private volatile String ipcPath = "";
    private volatile Presence desired;
    private volatile IpcPipe pipe;
    private volatile boolean ready;
    private volatile CountDownLatch readyLatch;

    private Thread worker;
    private Thread reader;
    private boolean announced;
    private String lastSent;
    private long lastSentAt;

    public synchronized void start(String applicationId, String path) {
        if (running) stop();
        appId = applicationId;
        ipcPath = path == null ? "" : path;
        running = true;
        announced = false;
        lastSent = null;
        lastSentAt = 0L;
        worker = new Thread(this::run, "drag-discord-rpc");
        worker.setDaemon(true);
        worker.start();
    }

    public synchronized void stop() {
        running = false;
        CountDownLatch latch = readyLatch;
        if (latch != null) latch.countDown();
        synchronized (lock) {
            lock.notifyAll();
        }
        // The worker defers pipe cleanup while stopping, so this clear always wins the race.
        synchronized (lifecycle) {
            IpcPipe current = pipe;
            if (current != null) {
                if (ready) {
                    try {
                        write(current, Frame.encode(Frame.FRAME,
                                Presence.clear(DiscordConfig.processId(), CLEAR_NONCE)));
                    } catch (IOException ignored) {
                    }
                }
                close(current);
            }
            pipe = null;
            ready = false;
        }
        Thread w = worker;
        worker = null;
        if (w != null && w != Thread.currentThread()) join(w, 900L);
        Thread r = reader;
        reader = null;
        if (r != null && r != Thread.currentThread()) join(r, 300L);
        desired = null;
        lastSent = null;
    }

    public void update(Presence presence) {
        desired = presence;
        synchronized (lock) {
            lock.notifyAll();
        }
    }

    private void run() {
        int backoff = 1000;
        while (running) {
            IpcPipe current = null;
            boolean connected = false;
            try {
                current = connect();
                if (!running) break;
                pipe = current;
                readyLatch = new CountDownLatch(1);
                ready = false;
                write(current, Frame.encode(Frame.HANDSHAKE, handshake()));
                startReader(current, readyLatch);
                if (!readyLatch.await(HANDSHAKE_TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
                    throw new IOException("Discord did not answer the handshake");
                }
                if (!running) break;
                connected = true;
                ready = true;
                backoff = 1000;
                lastSent = null;
                lastSentAt = 0L;
                if (!announced) {
                    Log.info("Discord Rich Presence connected");
                    announced = true;
                }
                while (running && pipe == current && ready) {
                    Presence want = desired;
                    if (want != null) sendIfChanged(current, want);
                    synchronized (lock) {
                        lock.wait(500L);
                    }
                }
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            } catch (Throwable t) {
                if (connected) {
                    Log.warn("Discord Rich Presence disconnected: " + message(t));
                    announced = false;
                }
            } finally {
                // When stop() asked for the shutdown it owns the pipe, so the clear frame can be
                // written before the socket closes. Otherwise this is a normal reconnect.
                if (running) {
                    synchronized (lifecycle) {
                        close(current);
                        if (pipe == current) {
                            pipe = null;
                            ready = false;
                        }
                    }
                }
                Thread r = reader;
                reader = null;
                if (r != null && r != Thread.currentThread()) join(r, 250L);
            }
            if (!running) break;

            long until = System.currentTimeMillis() + backoff;
            backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
            synchronized (lock) {
                while (running) {
                    long left = until - System.currentTimeMillis();
                    if (left <= 0L) break;
                    try {
                        lock.wait(Math.min(left, 500L));
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                        return;
                    }
                }
            }
        }
    }

    private IpcPipe connect() throws IOException {
        IOException last = null;
        int lastIndex = IpcTransport.usesAllIndices(ipcPath) || ipcPath.isEmpty() ? 9 : 0;
        for (int i = 0; i <= lastIndex; i++) {
            try {
                return connector.open(ipcPath, i);
            } catch (IOException e) {
                last = e;
            }
        }
        throw last == null ? new IOException("No Discord IPC endpoint found") : last;
    }

    private void startReader(final IpcPipe current, final CountDownLatch latch) {
        Thread thread = new Thread(() -> readLoop(current, latch), "drag-discord-rpc-reader");
        thread.setDaemon(true);
        reader = thread;
        thread.start();
    }

    private void readLoop(IpcPipe current, CountDownLatch latch) {
        try {
            while (running && pipe == current) {
                byte[] header = new byte[8];
                current.readFully(header);
                Frame.Header frame = Frame.header(header);
                if (frame.length < 0 || frame.length > Frame.MAX_PAYLOAD) {
                    throw new IOException("Discord sent an invalid frame");
                }
                byte[] payload = new byte[frame.length];
                current.readFully(payload);
                String text = new String(payload, StandardCharsets.UTF_8);

                if (frame.opcode == Frame.PING) {
                    write(current, Frame.encode(Frame.PONG, text));
                    continue;
                }
                if (frame.opcode == Frame.CLOSE) throw new IOException("Discord closed the activity");
                if (frame.opcode != Frame.FRAME) continue;

                Map<String, Object> message;
                try {
                    message = Json.parseObject(text);
                } catch (RuntimeException ignored) {
                    continue;
                }
                String event = Json.str(message, "evt", "");
                if ("READY".equals(event)) {
                    latch.countDown();
                } else if ("ERROR".equals(event)) {
                    throw new IOException("Discord rejected the activity");
                }
            }
        } catch (Throwable t) {
            close(current);
            latch.countDown();
            ready = false;
            synchronized (lock) {
                lock.notifyAll();
            }
        }
    }

    private void sendIfChanged(IpcPipe current, Presence want) throws IOException {
        String json = want.toSetActivity(DiscordConfig.processId(), PRESENCE_NONCE);
        if (json.equals(lastSent)) return;
        long now = System.currentTimeMillis();
        long wait = lastSentAt + MIN_UPDATE_INTERVAL_MS - now;
        if (wait > 0L) {
            try {
                Thread.sleep(wait);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            }
        }
        if (!running || pipe != current || !ready || desired != want) return;
        write(current, Frame.encode(Frame.FRAME, json));
        lastSent = json;
        lastSentAt = System.currentTimeMillis();
    }

    private String handshake() {
        Map<String, Object> root = new LinkedHashMap<String, Object>();
        root.put("v", 1);
        root.put("client_id", appId);
        return Json.stringify(root);
    }

    private void write(IpcPipe current, byte[] bytes) throws IOException {
        synchronized (writeLock) {
            current.write(bytes);
        }
    }

    private static void close(IpcPipe current) {
        if (current == null) return;
        try {
            current.close();
        } catch (IOException ignored) {
        }
    }

    private static void join(Thread thread, long millis) {
        try {
            thread.join(millis);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private static String message(Throwable t) {
        String text = t.getMessage();
        if (text == null || text.isEmpty()) return t.getClass().getSimpleName();
        return text;
    }
}
