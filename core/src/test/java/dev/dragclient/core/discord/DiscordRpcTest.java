package dev.dragclient.core.discord;

import dev.dragclient.core.json.Json;

import org.junit.Test;

import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.PipedInputStream;
import java.io.PipedOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

/** Drives the production connection worker through an in-memory pipe. */
public class DiscordRpcTest {
    @Test
    public void handshakesAndSendsTheCardThenClearsOnStop() throws Exception {
        FakePipe pipe = new FakePipe();
        DiscordRpc rpc = new DiscordRpc((override, index) -> pipe);
        try {
            rpc.start(DiscordConfig.APPLICATION_ID, "");

            FakePipe.Record hello = await(pipe, 0, "client_id", 5000);
            Map<String, Object> handshake = Json.parseObject(hello.json);
            assertEquals(1, ((Number) handshake.get("v")).intValue());
            assertEquals(DiscordConfig.APPLICATION_ID, handshake.get("client_id"));

            pipe.server(Frame.FRAME, "{\"cmd\":\"DISPATCH\",\"evt\":\"READY\",\"nonce\":null}");

            Presence presence = new Presence("Playing 1.8.9", "Singleplayer", "drag_logo", null, null,
                    1700000000L, -1, -1);
            rpc.update(presence);

            FakePipe.Record activity = await(pipe, 1, "SET_ACTIVITY", 5000);
            Map<String, Object> root = Json.parseObject(activity.json);
            Map<String, Object> card = Json.obj(Json.obj(root, "args"), "activity");
            assertEquals("Playing 1.8.9", card.get("details"));
            assertEquals("Singleplayer", card.get("state"));
            assertEquals("drag_logo", Json.obj(card, "assets").get("large_image"));
        } finally {
            rpc.stop();
        }

        FakePipe.Record cleared = await(pipe, 2, "\"activity\":null", 3000);
        Map<String, Object> root = Json.parseObject(cleared.json);
        assertEquals("SET_ACTIVITY", root.get("cmd"));
    }

    @Test
    public void reconnectsWhenDiscordRestartsAndSendsTheCardAgain() throws Exception {
        final FakePipe first = new FakePipe();
        final FakePipe second = new FakePipe();
        DiscordRpc rpc = new DiscordRpc(new Connector() {
            private int calls;

            @Override
            public IpcPipe open(String override, int index) throws IOException {
                int call = calls++;
                if (call == 0) return first;
                if (call == 1) return second;
                throw new IOException("not running");
            }
        });
        try {
            rpc.start(DiscordConfig.APPLICATION_ID, "");
            first.server(Frame.FRAME, "{\"evt\":\"READY\"}");
            assertNotNull(await(first, 0, "client_id", 5000));

            rpc.update(new Presence("Playing 1.21.4", "In menu", "drag_logo", null, null, 0L, -1, -1));
            assertNotNull(await(first, 1, "SET_ACTIVITY", 5000));

            // Discord quits: the reader throws and the worker backs off, then reconnects on its own.
            first.server(Frame.CLOSE, "{\"code\":1000,\"message\":\"closed\"}");
            assertNotNull(await(second, 0, "client_id", 8000));
            second.server(Frame.FRAME, "{\"evt\":\"READY\"}");
            assertNotNull(await(second, 1, "SET_ACTIVITY", 5000));
            assertTrue(second.frames().size() >= 2);
        } finally {
            rpc.stop();
        }
    }

    @Test
    public void sendsAnUnchangedCardOnlyOnce() throws Exception {
        FakePipe pipe = new FakePipe();
        DiscordRpc rpc = new DiscordRpc((override, index) -> pipe);
        try {
            rpc.start(DiscordConfig.APPLICATION_ID, "");
            assertNotNull(await(pipe, 0, "client_id", 5000));
            pipe.server(Frame.FRAME, "{\"cmd\":\"DISPATCH\",\"evt\":\"READY\"}");

            Presence presence = new Presence("Playing 1.8.9", "Singleplayer", "drag_logo", null, null,
                    1700000000L, -1, -1);
            rpc.update(presence);
            assertNotNull(await(pipe, 1, "SET_ACTIVITY", 5000));

            // Wait past the rate limit, then repeat the same card: it must not be sent again.
            Thread.sleep(2500L);
            rpc.update(presence);
            Thread.sleep(2500L);

            int sends = 0;
            for (FakePipe.Record record : pipe.frames()) {
                if (record.json.contains("SET_ACTIVITY") && record.json.contains("Playing 1.8.9")) sends++;
            }
            assertEquals(1, sends);
        } finally {
            rpc.stop();
        }
    }

    /** Waits for a frame from {@code from} on that contains {@code token}. */
    private static FakePipe.Record await(FakePipe pipe, int from, String token, long timeout)
            throws InterruptedException {
        long deadline = System.currentTimeMillis() + timeout;
        while (System.currentTimeMillis() < deadline) {
            List<FakePipe.Record> frames = pipe.frames();
            for (int i = from; i < frames.size(); i++) {
                if (frames.get(i).json.contains(token)) return frames.get(i);
            }
            Thread.sleep(20L);
        }
        fail("timed out waiting for " + token);
        return null;
    }

    /** Client end of an in-memory Discord pipe. */
    static final class FakePipe implements IpcPipe {
        static final class Record {
            final int op;
            final String json;

            Record(int op, String json) {
                this.op = op;
                this.json = json;
            }
        }

        private final PipedInputStream in = new PipedInputStream(1 << 16);
        private final PipedOutputStream serverOut = new PipedOutputStream();
        private final ByteArrayOutputStream staging = new ByteArrayOutputStream();
        private final List<Record> frames = new ArrayList<Record>();
        private boolean closed;

        FakePipe() {
            try {
                serverOut.connect(in);
            } catch (IOException e) {
                throw new IllegalStateException("could not connect the fake pipe", e);
            }
        }

        void server(int op, String json) throws IOException {
            serverOut.write(Frame.encode(op, json));
            serverOut.flush();
        }

        synchronized List<Record> frames() {
            return new ArrayList<Record>(frames);
        }

        @Override
        public synchronized void write(byte[] bytes) throws IOException {
            if (closed) throw new IOException("pipe is closed");
            staging.write(bytes, 0, bytes.length);
            byte[] all = staging.toByteArray();
            int pos = 0;
            while (all.length - pos >= 8) {
                ByteBuffer header = ByteBuffer.wrap(all, pos, 8).order(ByteOrder.LITTLE_ENDIAN);
                int op = header.getInt();
                int length = header.getInt();
                if (length < 0 || length > Frame.MAX_PAYLOAD) throw new IOException("bad frame length");
                if (all.length - pos - 8 < length) break;
                frames.add(new Record(op, new String(all, pos + 8, length, StandardCharsets.UTF_8)));
                pos += 8 + length;
            }
            staging.reset();
            if (pos < all.length) staging.write(all, pos, all.length - pos);
        }

        @Override
        public void readFully(byte[] bytes) throws IOException {
            int offset = 0;
            while (offset < bytes.length) {
                int read = in.read(bytes, offset, bytes.length - offset);
                if (read < 0) throw new EOFException("peer closed");
                offset += read;
            }
        }

        @Override
        public void close() throws IOException {
            closed = true;
            try {
                in.close();
            } finally {
                serverOut.close();
            }
        }
    }
}
