package dev.dragclient.core.spotify;

import dev.dragclient.core.DragClient;
import dev.dragclient.core.gui.Notifications;
import dev.dragclient.core.util.Log;
import dev.dragclient.core.util.Scheduler;

import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadFactory;

/**
 * Owns the Spotify background work: one poll thread for playback state, one worker for
 * controls and the temporary loopback server for the PKCE login. The game thread only reads
 * the latest immutable {@link SpotifyPlayback} snapshot.
 */
public final class SpotifyClient {
    private static final long POLL_MS = 1000L;

    private final File dir;
    private final SpotifyApi api;
    private final SpotifyAuth auth = new SpotifyAuth();
    private final Object pollLock = new Object();
    private volatile SpotifyPlayback playback = SpotifyPlayback.status(SpotifyPlayback.Status.NOT_LINKED, "");
    private volatile boolean running;
    private volatile boolean readOnly;
    private volatile boolean pollSoon;
    private Thread pollThread;
    private ExecutorService controlExecutor;
    private long lastNoticeAt;
    private String lastNotice = "";
    private SpotifyPlayback.Status lastStatus;
    private boolean lastLinked;

    public SpotifyClient(File dir, String clientId) {
        this.dir = dir;
        this.api = new SpotifyApi(dir, clientId);
    }

    public void setClientId(String clientId) {
        api.setClientId(clientId);
    }

    public synchronized void start() {
        if (running) return;
        running = true;
        readOnly = false;
        api.reloadTokens();
        lastStatus = null;
        lastLinked = api.linked();
        if (!lastLinked) playback = SpotifyPlayback.status(SpotifyPlayback.Status.NOT_LINKED, "");
        controlExecutor = Executors.newSingleThreadExecutor(new ThreadFactory() {
            @Override
            public Thread newThread(Runnable r) {
                Thread t = new Thread(r, "Drag Client Spotify Control");
                t.setDaemon(true);
                return t;
            }
        });
        pollThread = new Thread(new Runnable() {
            @Override
            public void run() {
                pollLoop();
            }
        }, "Drag Client Spotify Poll");
        pollThread.setDaemon(true);
        pollThread.start();
    }

    public synchronized void stop() {
        running = false;
        auth.cancel();
        if (controlExecutor != null) {
            controlExecutor.shutdownNow();
            controlExecutor = null;
        }
        synchronized (pollLock) {
            pollLock.notifyAll();
        }
        if (pollThread != null) {
            pollThread.interrupt();
            pollThread = null;
        }
    }

    public boolean running() { return running; }

    public SpotifyPlayback playback() { return playback; }

    public boolean linked() { return api.linked(); }

    public boolean readOnly() { return readOnly; }

    // ------------------------------------------------------------------ auth

    public void login() {
        final String clientId = api.clientId();
        if (clientId.isEmpty()) {
            notice("Spotify", "Add your Spotify Client ID in the module settings first.", true);
            return;
        }
        if (clientId.contains(" ")) {
            notice("Spotify", "The Spotify Client ID must not contain spaces.", true);
            return;
        }
        if (auth.running()) return;
        auth.authorize(clientId, dir, new SpotifyAuth.Listener() {
            @Override
            public void onBrowser(boolean opened) {
                notice("Spotify", opened
                        ? "Continue in your browser. The login link is also in your clipboard."
                        : "The browser did not open. The login link is in your clipboard.", !opened);
            }

            @Override
            public void onResult(boolean ok, String message) {
                if (ok) {
                    api.reloadTokens();
                    readOnly = false;
                    lastLinked = true;
                    wakePoll();
                    notice("Spotify", "Spotify linked. Use the HUD or the keybinds to control playback.", false);
                } else {
                    notice("Spotify", message, true);
                }
            }
        });
    }

    public void logout() {
        auth.cancel();
        api.clearTokens();
        readOnly = false;
        lastLinked = false;
        playback = SpotifyPlayback.status(SpotifyPlayback.Status.NOT_LINKED, "");
        wakePoll();
        notice("Spotify", "Logged out. Local tokens were removed.", false);
    }

    // ------------------------------------------------------------------ controls

    public void togglePlayPause() {
        runControl("play/pause", new ControlTask() {
            @Override
            public SpotifyApi.Result run() {
                return playback.playing ? api.pause() : api.play();
            }
        });
    }

    public void next() {
        runControl("next", new ControlTask() {
            @Override
            public SpotifyApi.Result run() {
                return api.next();
            }
        });
    }

    public void previous() {
        runControl("previous", new ControlTask() {
            @Override
            public SpotifyApi.Result run() {
                return api.previous();
            }
        });
    }

    public void volumeUp() { volume(10); }

    public void volumeDown() { volume(-10); }

    private void volume(final int delta) {
        runControl("volume", new ControlTask() {
            @Override
            public SpotifyApi.Result run() {
                SpotifyPlayback p = playback;
                int cur = p.volume;
                if (cur < 0) {
                    SpotifyApi.Result s = api.state();
                    if (s.playback == null || s.playback.volume < 0) return s.kind == SpotifyApi.Kind.OK
                            ? SpotifyApi.Result.of(SpotifyApi.Kind.ERROR, "This device does not report its volume.")
                            : s;
                    cur = s.playback.volume;
                }
                return api.setVolume(cur + delta);
            }
        });
    }

    public void toggleShuffle() {
        runControl("shuffle", new ControlTask() {
            @Override
            public SpotifyApi.Result run() {
                return api.setShuffle(!playback.shuffle);
            }
        });
    }

    public void cycleRepeat() {
        runControl("repeat", new ControlTask() {
            @Override
            public SpotifyApi.Result run() {
                String r = playback.repeat;
                String next = "off".equals(r) ? "context" : ("context".equals(r) ? "track" : "off");
                return api.setRepeat(next);
            }
        });
    }

    private interface ControlTask {
        SpotifyApi.Result run();
    }

    private void runControl(final String label, final ControlTask task) {
        if (readOnly) {
            notice("Spotify", "Spotify Premium is required for playback controls.", true);
            return;
        }
        final ExecutorService ex = controlExecutor;
        if (!running || ex == null || ex.isShutdown()) return;
        try {
            ex.execute(new Runnable() {
                @Override
                public void run() {
                    try {
                        handleControl(task.run());
                    } catch (Throwable t) {
                        Log.warn("Spotify control " + label + " failed: " + t.getClass().getSimpleName());
                        notice("Spotify", "Spotify is not reachable right now.", true);
                    }
                }
            });
        } catch (RuntimeException ignored) {
            // Executor shut down while the module was disabling.
        }
    }

    private void handleControl(SpotifyApi.Result r) {
        switch (r.kind) {
            case OK:
                wakePoll();
                break;
            case PREMIUM:
                readOnly = true;
                notice("Spotify", "Spotify Premium is required for playback controls. Display stays read-only.", true);
                break;
            case NO_DEVICE:
                notice("Spotify", "Open Spotify on a device first.", false);
                break;
            case RATE_LIMITED:
                notice("Spotify", "Spotify rate limit reached. Try again in a moment.", true);
                break;
            case NOT_LINKED:
                notice("Spotify", "Spotify is not linked. Add your Client ID and log in.", true);
                break;
            case AUTH_ERROR:
                notice("Spotify", "Spotify session expired. Log in again.", true);
                break;
            default:
                notice("Spotify", r.message.isEmpty() ? "Spotify could not do that." : r.message, true);
                break;
        }
    }

    // ------------------------------------------------------------------ polling

    private void wakePoll() {
        synchronized (pollLock) {
            pollSoon = true;
            pollLock.notifyAll();
        }
    }

    private void pollLoop() {
        while (running) {
            long sleepMs = POLL_MS;
            try {
                boolean linked = api.linked();
                if (!linked) {
                    readOnly = false;
                    playback = SpotifyPlayback.status(SpotifyPlayback.Status.NOT_LINKED, "");
                    lastStatus = null;
                } else {
                    if (!lastLinked) {
                        lastLinked = true;
                        lastStatus = null;
                    }
                    SpotifyApi.Result r = api.state();
                    sleepMs = apply(r);
                }
            } catch (Throwable t) {
                Log.warn("Spotify poll failed: " + t.getClass().getSimpleName());
                playback = SpotifyPlayback.status(SpotifyPlayback.Status.ERROR, "Spotify is not reachable.");
            }
            synchronized (pollLock) {
                if (running && !pollSoon) {
                    try {
                        pollLock.wait(sleepMs);
                    } catch (InterruptedException e) {
                        break;
                    }
                }
                pollSoon = false;
            }
        }
    }

    private long apply(SpotifyApi.Result r) {
        switch (r.kind) {
            case OK:
                lastStatus = SpotifyPlayback.Status.READY;
                playback = r.playback;
                return POLL_MS;
            case NO_DEVICE:
                playback = r.playback;
                lastStatus = SpotifyPlayback.Status.NO_DEVICE;
                return POLL_MS;
            case RATE_LIMITED:
                if (lastStatus != SpotifyPlayback.Status.RATE_LIMITED) {
                    notice("Spotify", "Spotify rate limit reached. Pausing updates for a moment.", false);
                }
                lastStatus = SpotifyPlayback.Status.RATE_LIMITED;
                playback = SpotifyPlayback.status(SpotifyPlayback.Status.RATE_LIMITED,
                        "Spotify rate limit reached. Waiting...");
                return Math.max(POLL_MS, Math.min(30_000L, r.retryAfterMs));
            case PREMIUM:
                lastStatus = SpotifyPlayback.Status.PREMIUM;
                playback = SpotifyPlayback.status(SpotifyPlayback.Status.PREMIUM, "Spotify Premium is required.");
                return POLL_MS;
            case AUTH_ERROR:
                if (lastStatus != SpotifyPlayback.Status.NOT_LINKED || lastLinked) {
                    notice("Spotify", "Spotify session expired. Log in again.", true);
                }
                lastLinked = false;
                lastStatus = SpotifyPlayback.Status.NOT_LINKED;
                playback = SpotifyPlayback.status(SpotifyPlayback.Status.NOT_LINKED, "Session expired. Log in again.");
                return 5000L;
            case NOT_LINKED:
                lastLinked = false;
                lastStatus = SpotifyPlayback.Status.NOT_LINKED;
                playback = SpotifyPlayback.status(SpotifyPlayback.Status.NOT_LINKED, "");
                return POLL_MS;
            default:
                if (lastStatus != SpotifyPlayback.Status.ERROR) {
                    notice("Spotify", r.message.isEmpty() ? "Spotify is not reachable." : r.message, true);
                }
                lastStatus = SpotifyPlayback.Status.ERROR;
                playback = SpotifyPlayback.status(SpotifyPlayback.Status.ERROR,
                        r.message.isEmpty() ? "Spotify is not reachable." : r.message);
                return 3000L;
        }
    }

    // ------------------------------------------------------------------ notifications

    private void notice(final String title, final String message, final boolean error) {
        long now = System.currentTimeMillis();
        synchronized (this) {
            if (message.equals(lastNotice) && now - lastNoticeAt < 4000L) return;
            lastNotice = message;
            lastNoticeAt = now;
        }
        Scheduler.main(new Runnable() {
            @Override
            public void run() {
                try {
                    DragClient.get().notifications().post(title, message,
                            error ? Notifications.Level.ERROR : Notifications.Level.INFO);
                } catch (Throwable t) {
                    Log.warn("Spotify notification failed");
                }
            }
        });
    }
}
